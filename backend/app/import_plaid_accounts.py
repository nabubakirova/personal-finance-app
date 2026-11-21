"""Import Sandbox accounts for an explicitly selected local household member."""

import argparse
from uuid import UUID

import httpx
import psycopg
from cryptography.fernet import Fernet, InvalidToken

from app.bank_accounts import BankAccount, normalize_plaid_account
from app.bank_encryption import load_bank_cipher
from app.database import connect_database
from app.plaid_sandbox import PlaidSandboxError, create_sandbox_client, plaid_post


def get_connection(client: httpx.Client, cipher: Fernet, household_id: UUID, owner_id: UUID) -> tuple[UUID, str, bool]:
    # Serialize connection creation for this person's Sandbox exercise.
    with connect_database() as database:
        database.execute('select pg_advisory_xact_lock(hashtextextended(%s, 0))', (f'plaid-sandbox:{household_id}:{owner_id}',))
        membership = database.execute(
            'select 1 from public.household_members where household_id = %s and profile_id = %s for key share',
            (household_id, owner_id),
        ).fetchone()
        if not membership:
            raise ValueError('The selected owner is not a member of this household.')

        existing = database.execute(
            '''select connection.id, credentials.access_token_ciphertext
               from public.banking_connections as connection
               left join private.banking_credentials as credentials on credentials.connection_id = connection.id
               where connection.household_id = %s and connection.owner_profile_id = %s
                 and connection.provider = 'plaid' and connection.environment = 'sandbox'
                 and connection.institution_name = 'First Platypus Bank'
               order by connection.created_at''',
            (household_id, owner_id),
        ).fetchall()
        if len(existing) > 1:
            raise ValueError('Multiple Sandbox connections found for this owner. Review the connections before importing.')
        if existing:
            connection_id, encrypted_token = existing[0]
            if not encrypted_token:
                raise ValueError('This connection has no saved credentials. Review its setup before importing.')
            token = cipher.decrypt(encrypted_token.encode('ascii')).decode('utf-8')
            return connection_id, token, False

        # Create the permanent test Item for this exercise using simulated credentials.
        created = plaid_post(client, '/sandbox/public_token/create', {
            'institution_id': 'ins_109508', 'initial_products': ['transactions'],
            'options': {'override_username': 'user_good', 'override_password': 'pass_good'},
        })
        exchanged = plaid_post(client, '/item/public_token/exchange', {'public_token': created['public_token']})
        token = exchanged['access_token']
        encrypted_token = cipher.encrypt(token.encode('utf-8')).decode('ascii')
        connection_id = database.execute(
            '''insert into public.banking_connections
               (household_id, owner_profile_id, provider, environment, provider_connection_id, institution_name)
               values (%s, %s, 'plaid', 'sandbox', %s, 'First Platypus Bank') returning id''',
            (household_id, owner_id, exchanged['item_id']),
        ).fetchone()[0]
        database.execute(
            'insert into private.banking_credentials (connection_id, access_token_ciphertext) values (%s, %s)',
            (connection_id, encrypted_token),
        )
        # Exiting the context commits both metadata and encrypted credentials together.
        return connection_id, token, True


def save_accounts(connection_id: UUID, household_id: UUID, owner_id: UUID, accounts: list[BankAccount]) -> tuple[int, int]:
    created_count = 0
    updated_count = 0
    # A single transaction keeps account rows and their provider links consistent.
    with connect_database() as database:
        connection = database.execute(
            '''select id from public.banking_connections
               where id = %s and household_id = %s and owner_profile_id = %s
                 and provider = 'plaid' and environment = 'sandbox' for update''',
            (connection_id, household_id, owner_id),
        ).fetchone()
        if not connection:
            raise ValueError('The banking connection does not belong to the selected household member.')
        for account in accounts:
            linked = database.execute(
                'select account_id from public.bank_account_links where connection_id = %s and provider_account_id = %s',
                (connection_id, account.provider_id),
            ).fetchone()
            if linked:
                account_id = linked[0]
                database.execute('update public.accounts set name = %s, kind = %s where id = %s', (account.name, account.kind, account_id))
                updated_count += 1
            else:
                account_id = database.execute(
                    'insert into public.accounts (household_id, owner_profile_id, name, kind) values (%s, %s, %s, %s) returning id',
                    (household_id, owner_id, account.name, account.kind),
                ).fetchone()[0]
                database.execute(
                    '''insert into public.bank_account_links
                       (connection_id, provider_account_id, household_id, owner_profile_id, account_id)
                       values (%s, %s, %s, %s, %s)''',
                    (connection_id, account.provider_id, household_id, owner_id, account_id),
                )
                created_count += 1
            if account.kind == 'credit_card' and account.last_four:
                database.execute(
                    '''insert into public.credit_cards (account_id, last_four) values (%s, %s)
                       on conflict (account_id) do update set last_four = excluded.last_four''',
                    (account_id, account.last_four),
                )
    return created_count, updated_count


def main() -> int:
    parser = argparse.ArgumentParser(description='Save Plaid Sandbox accounts for a local household member.')
    parser.add_argument('--household-id', type=UUID, required=True)
    parser.add_argument('--owner-id', type=UUID, required=True)
    args = parser.parse_args()
    try:
        cipher = load_bank_cipher()
        with create_sandbox_client() as client:
            connection_id, access_token, created = get_connection(client, cipher, args.household_id, args.owner_id)
            print('Sandbox connection saved with encrypted credentials.' if created else 'Reusing the saved Sandbox connection.')
            response = plaid_post(client, '/accounts/get', {'access_token': access_token})
            accounts = []
            skipped = 0
            for raw_account in response['accounts']:
                account = normalize_plaid_account(raw_account)
                if account is None:
                    skipped += 1
                else:
                    accounts.append(account)
            created_count, updated_count = save_accounts(connection_id, args.household_id, args.owner_id, accounts)
    except InvalidToken:
        print('Could not decrypt the saved banking credentials. Check that the original encryption key is configured.')
        return 1
    except (PlaidSandboxError, ValueError) as error:
        print(error)
        return 1
    except psycopg.Error:
        print('Could not save banking data. Check the database connection and applied migrations, then retry.')
        return 1
    except (KeyError, TypeError, UnicodeError):
        print('Banking data had an unexpected format. Please review the connection before retrying.')
        return 1

    print(f'Accounts created: {created_count}')
    print(f'Existing accounts updated: {updated_count}')
    print(f'Unsupported account types or currencies skipped: {skipped}')
    print(f'Banking connection ID: {connection_id}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
