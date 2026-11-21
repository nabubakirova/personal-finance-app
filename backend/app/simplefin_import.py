"""Apply an already downloaded SimpleFIN snapshot inside a caller's transaction.

This module does not claim credentials or make network calls. Connections and
account links must be explicitly set up for the selected household member.
"""

from collections import Counter

from psycopg.types.json import Jsonb

from app.bank_transaction_posting import detach_transaction, post_connection_records
from app.simplefin_adapter import account_key, posted_timestamp, prepare_simplefin, transaction_key


def apply_snapshot(database, connection_id, household_id, owner_id, snapshot, start, end, classifications=None):
    if isinstance(start, bool) or isinstance(end, bool) or not isinstance(start, int) or not isinstance(end, int) or not 0 < start < end:
        raise ValueError('Supply a positive start timestamp and an exclusive end timestamp.')
    if end - start > 90 * 86400:
        raise ValueError('SimpleFIN import windows must be 90 days or less.')
    classifications = classifications or {}
    # The savepoint rolls back a failed batch even if a caller catches the error.
    with database.transaction():
        connection = database.execute(
            '''select id from public.banking_connections where id = %s and household_id = %s
               and owner_profile_id = %s and provider = 'simplefin' and environment = 'sandbox'
               for update''', (connection_id, household_id, owner_id),
        ).fetchone()
        if not connection:
            raise ValueError('No SimpleFIN demo connection belongs to this household and owner.')
        # An incomplete account set must not silently change report totals.
        if not isinstance(snapshot, dict) or snapshot.get('errlist') != [] or not isinstance(snapshot.get('accounts'), list):
            raise ValueError('SimpleFIN snapshot is incomplete or contains provider errors. No changes saved.')
        links = dict(database.execute(
            '''select provider_account_id, account_id from public.bank_account_links
               where connection_id = %s and household_id = %s and owner_profile_id = %s''',
            (connection_id, household_id, owner_id),
        ).fetchall())
        seen = set()
        counts = Counter(received=0, outside_window=0, unlinked=0)
        for account in snapshot['accounts']:
            key = account_key(account)
            account_id = links.get(key)
            rows = account.get('transactions', [])
            if not isinstance(rows, list):
                raise ValueError('SimpleFIN transactions must be a list.')
            for row in rows:
                provider_id = transaction_key(account, row)
                if provider_id in seen:
                    raise ValueError('Duplicate transaction identity in SimpleFIN snapshot.')
                seen.add(provider_id)
                # Pending records can lack a date; retain them privately for review.
                pending = row.get('pending') is True or row.get('posted') == 0
                if not pending and not start <= posted_timestamp(row) < end:
                    counts['outside_window'] += 1
                    continue
                if not account_id:
                    counts['unlinked'] += 1
                    continue
                existing = database.execute(
                    '''select source_data, transaction_id, account_id from private.bank_transaction_imports
                       where connection_id = %s and provider_transaction_id = %s for update''',
                    (connection_id, provider_id),
                ).fetchone()
                classification = classifications.get(provider_id)
                if provider_id not in classifications and existing:
                    old = existing[0]
                    # A reviewer decision applies only to the reviewed financial facts.
                    fields = ('amount', 'posted', 'description', 'payee', 'pending')
                    if all(old['record'].get(f) == row.get(f) for f in fields) and old.get('currency') == account.get('currency'):
                        classification = old.get('classification')
                if classification not in {None, 'income', 'expense', 'transfer', 'refund'}:
                    raise ValueError('Unknown SimpleFIN review classification.')
                source = {'record': row, 'currency': account.get('currency'), 'classification': classification}
                prepared, status, _ = prepare_simplefin(source)
                transaction_id = existing[1] if existing else None
                if transaction_id and (not prepared or existing[2] != account_id):
                    detach_transaction(database, connection_id, provider_id)
                    transaction_id = None
                # The database requires imported status and a report ID together.
                status = 'imported' if transaction_id else ('review' if prepared else status)
                database.execute(
                    '''insert into private.bank_transaction_imports
                       (connection_id, provider_transaction_id, household_id, owner_profile_id,
                        provider_account_id, account_id, source_data, status, transaction_id)
                       values (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                       on conflict (connection_id, provider_transaction_id) do update
                       set source_data = excluded.source_data, status = excluded.status,
                           transaction_id = excluded.transaction_id, account_id = excluded.account_id,
                           last_received_at = now()''',
                    (connection_id, provider_id, household_id, owner_id, key, account_id, Jsonb(source), status, transaction_id),
                )
                counts['received'] += 1
        posting = post_connection_records(database, connection_id, household_id, owner_id)
        # SimpleFIN snapshots have no deletion feed: absence is NOT a removal.
        return {'source': dict(counts), 'posting': posting}
