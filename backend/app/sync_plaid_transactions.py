"""Save Sandbox transaction source records with python -m app.sync_plaid_transactions."""

import argparse
from typing import Any
from uuid import UUID

import psycopg
from cryptography.fernet import InvalidToken
from psycopg.types.json import Jsonb

from app.bank_accounts import normalize_plaid_account, save_card_snapshot
from app.bank_encryption import load_bank_cipher
from app.bank_transaction_posting import detach_transaction, post_connection_records
from app.card_payment_matching import reconcile_card_payments
from app.database import connect_database
from app.plaid_sandbox import PlaidSandboxError, create_sandbox_client
from app.plaid_sync import fetch_transaction_changes


def required_identifier(record: dict[str, Any], field: str) -> str:
    value = record.get(field)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f'A bank record is missing its {field}. Please retry the sync.')
    return value


def record_status(record: dict[str, Any], account_id: UUID | None) -> str:
    if account_id is None:
        return 'unsupported'
    if record.get('pending') is True:
        return 'pending'
    category = record.get('personal_finance_category') or {}
    if not isinstance(category, dict):
        raise ValueError('A bank record has an invalid finance category.')
    if category.get('primary') in ('TRANSFER_IN', 'TRANSFER_OUT', 'LOAN_PAYMENTS'):
        return 'transfer_review'
    return 'review'


def mark_removed(database: psycopg.Connection, connection_id: UUID, household_id: UUID, owner_id: UUID, provider_id: str) -> None:
    detach_transaction(database, connection_id, provider_id)
    database.execute(
        '''insert into private.bank_transaction_imports
           (connection_id, provider_transaction_id, household_id, owner_profile_id, status, source_data)
           values (%s, %s, %s, %s, 'removed', %s)
           on conflict (connection_id, provider_transaction_id) do update
           set status = 'removed', transaction_id = null, last_received_at = now()''',
        (connection_id, provider_id, household_id, owner_id, Jsonb({'transaction_id': provider_id})),
    )


def sync_transactions(connection_id: UUID, household_id: UUID, owner_id: UUID) -> dict[str, Any]:
    cipher = load_bank_cipher()
    with create_sandbox_client() as client, connect_database() as database:
        # Lock this connection so two syncs cannot advance its cursor independently.
        connection = database.execute(
            '''select connection.id, credentials.access_token_ciphertext, credentials.sync_cursor
               from public.banking_connections as connection
               join private.banking_credentials as credentials on credentials.connection_id = connection.id
               where connection.id = %s and connection.household_id = %s and connection.owner_profile_id = %s
                 and connection.provider = 'plaid' and connection.environment = 'sandbox'
               for update of connection, credentials''',
            (connection_id, household_id, owner_id),
        ).fetchone()
        if not connection:
            raise ValueError('No saved Sandbox connection found for this household and owner.')
        access_token = cipher.decrypt(connection[1].encode('ascii')).decode('utf-8')
        changes = fetch_transaction_changes(client, access_token, connection[2] or '')
        account_links = dict(database.execute(
            '''select provider_account_id, account_id from public.bank_account_links
               where connection_id = %s and household_id = %s and owner_profile_id = %s''',
            (connection_id, household_id, owner_id),
        ).fetchall())
        for raw_account in changes.accounts:
            account_id = account_links.get(raw_account['account_id'])
            if account_id is None or raw_account.get('type') != 'credit':
                continue
            account = normalize_plaid_account(raw_account)
            if account is not None:
                save_card_snapshot(database, account_id, account)
        pending_predecessors = set()
        for record in changes.added + changes.modified:
            provider_id = required_identifier(record, 'transaction_id')
            provider_account_id = required_identifier(record, 'account_id')
            predecessor = record.get('pending_transaction_id')
            if predecessor is not None:
                if not isinstance(predecessor, str) or not predecessor.strip() or predecessor == provider_id:
                    raise ValueError('A bank record has an invalid pending transaction reference.')
                pending_predecessors.add(predecessor)
            account_id = account_links.get(provider_account_id)
            status = record_status(record, account_id)
            existing = database.execute(
                '''select transaction_id, account_id from private.bank_transaction_imports
                   where connection_id = %s and provider_transaction_id = %s for update''',
                (connection_id, provider_id),
            ).fetchone()
            transaction_id = existing[0] if existing else None
            if transaction_id and (status != 'review' or existing[1] != account_id):
                detach_transaction(database, connection_id, provider_id)
                transaction_id = None
            if transaction_id:
                # Retain the report row and user category while applying provider changes.
                status = 'imported'
            database.execute(
                '''insert into private.bank_transaction_imports
                   (connection_id, provider_transaction_id, household_id, owner_profile_id,
                    provider_account_id, account_id, pending_provider_transaction_id, source_data, status, transaction_id)
                   values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                   on conflict (connection_id, provider_transaction_id) do update
                   set provider_account_id = excluded.provider_account_id, account_id = excluded.account_id,
                       pending_provider_transaction_id = excluded.pending_provider_transaction_id,
                       source_data = excluded.source_data, status = excluded.status,
                       transaction_id = excluded.transaction_id, last_received_at = now()''',
                (connection_id, provider_id, household_id, owner_id, provider_account_id,
                 account_id, predecessor, Jsonb(record), status, transaction_id),
            )
        removed_ids = {required_identifier(record, 'transaction_id') for record in changes.removed}
        # Retire pending predecessors after processing the full batch to avoid duplicates.
        for provider_id in removed_ids | pending_predecessors:
            mark_removed(database, connection_id, household_id, owner_id, provider_id)
        posting = post_connection_records(database, connection_id, household_id, owner_id)
        reconcile_card_payments(database, connection_id, household_id)
        if changes.next_cursor:
            # Commit the received records and sync position together.
            database.execute(
                'update private.banking_credentials set sync_cursor = %s where connection_id = %s',
                (changes.next_cursor, connection_id),
            )
        counts = dict(database.execute(
            '''select status, count(*) from private.bank_transaction_imports
               where connection_id = %s group by status''', (connection_id,),
        ).fetchall())
    return {
        'added': len(changes.added), 'modified': len(changes.modified), 'removed': len(changes.removed),
        'counts': counts, 'ready': bool(changes.next_cursor), 'posting': posting['counts'],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description='Synchronize Plaid Sandbox transaction source records.')
    parser.add_argument('--connection-id', type=UUID, required=True)
    parser.add_argument('--household-id', type=UUID, required=True)
    parser.add_argument('--owner-id', type=UUID, required=True)
    args = parser.parse_args()
    try:
        result = sync_transactions(args.connection_id, args.household_id, args.owner_id)
    except InvalidToken:
        print('Could not decrypt banking credentials. Check that the original encryption key is configured.')
        return 1
    except (PlaidSandboxError, ValueError) as error:
        print(error)
        return 1
    except psycopg.Error:
        print('Transaction sync could not be saved. Check the database and applied migrations, then retry.')
        return 1
    except (KeyError, TypeError, UnicodeError):
        print('A bank response had an unexpected format. Please retry the sync.')
        return 1

    print(f"New records received: {result['added']}")
    print(f"Modified records received: {result['modified']}")
    print(f"Removal notifications received: {result['removed']}")
    print(f"Total stored source records: {sum(result['counts'].values())}")
    print(f"Report transactions created: {result['posting']['created']}")
    print(f"Report transactions updated: {result['posting']['updated']}")
    for status, count in sorted(result['counts'].items()):
        print(f'  {status}: {count}')
    print('Synchronization position saved.' if result['ready'] else 'Sandbox history is still preparing. Run this command again shortly.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
