"""Apply bank source records to reportable transactions in the same database transaction."""

from collections import Counter
from uuid import UUID

import psycopg

from app.bank_transaction_rules import prepare_transaction


def detach_transaction(database: psycopg.Connection, connection_id: UUID, provider_id: str) -> None:
    existing = database.execute(
        '''select transaction_id from private.bank_transaction_imports
           where connection_id = %s and provider_transaction_id = %s for update''',
        (connection_id, provider_id),
    ).fetchone()
    if existing and existing[0]:
        transaction_id = existing[0]
        database.execute(
            '''update private.bank_transaction_imports set transaction_id = null, status = 'review'
               where connection_id = %s and provider_transaction_id = %s''',
            (connection_id, provider_id),
        )
        database.execute('delete from public.transactions where id = %s', (transaction_id,))


def category_id_for(database: psycopg.Connection, household_id: UUID, kind: str, name: str) -> UUID:
    existing = database.execute(
        '''select id from public.categories where household_id = %s and kind = %s
           and lower(trim(name)) = lower(%s) order by id limit 1''',
        (household_id, kind, name),
    ).fetchone()
    if existing:
        return existing[0]
    return database.execute(
        '''insert into public.categories (household_id, kind, name) values (%s, %s, %s)
           on conflict (household_id, kind, name) do update set name = excluded.name returning id''',
        (household_id, kind, name),
    ).fetchone()[0]


def merchant_id_for(database: psycopg.Connection, household_id: UUID, name: str | None) -> UUID | None:
    if not name:
        return None
    existing = database.execute(
        '''select id from public.merchants where household_id = %s
           and lower(trim(name)) = lower(%s) order by id limit 1''',
        (household_id, name),
    ).fetchone()
    if existing:
        return existing[0]
    return database.execute(
        '''insert into public.merchants (household_id, name) values (%s, %s)
           on conflict (household_id, name) do update set name = excluded.name returning id''',
        (household_id, name),
    ).fetchone()[0]


def post_connection_records(database: psycopg.Connection, connection_id: UUID, household_id: UUID, owner_id: UUID) -> dict:
    # Callers hold a lock on the banking connection before applying its records.
    from app.simplefin_adapter import prepare_simplefin

    connection = database.execute(
        '''select provider from public.banking_connections
           where id = %s and household_id = %s and owner_profile_id = %s''',
        (connection_id, household_id, owner_id),
    ).fetchone()
    if not connection or connection[0] not in {'plaid', 'simplefin'}:
        raise ValueError('No supported banking connection belongs to this household member.')
    prepare = prepare_simplefin if connection[0] == 'simplefin' else prepare_transaction
    records = database.execute(
        '''select provider_transaction_id, account_id, source_data, transaction_id
           from private.bank_transaction_imports
           where connection_id = %s and household_id = %s and owner_profile_id = %s
             and status in ('review', 'imported')
           order by provider_transaction_id for update''',
        (connection_id, household_id, owner_id),
    ).fetchall()
    counts = Counter(created=0, updated=0, unchanged=0)
    held = Counter()
    for provider_id, account_id, source, transaction_id in records:
        prepared, status, reason = prepare(source)
        if not account_id:
            prepared, status, reason = None, 'unsupported', 'Account has no import link'
        if not prepared:
            detach_transaction(database, connection_id, provider_id)
            database.execute(
                '''update private.bank_transaction_imports set status = %s, transaction_id = null
                   where connection_id = %s and provider_transaction_id = %s''',
                (status, connection_id, provider_id),
            )
            held[reason] += 1
            continue

        merchant_id = merchant_id_for(database, household_id, prepared.merchant_name)
        if transaction_id:
            existing = database.execute(
                'select kind, category_id from public.transactions where id = %s', (transaction_id,),
            ).fetchone()
            if not existing:
                raise ValueError('An imported record is missing its linked report transaction.')
            # Preserve a category the user assigned, including an explicit empty category.
            category_id = existing[1] if existing[0] == prepared.kind else category_id_for(database, household_id, prepared.kind, prepared.category_name)
            updated = database.execute(
                '''update public.transactions set kind = %s, amount_cents = %s, occurred_on = %s,
                   category_id = %s, merchant_id = %s
                   where id = %s and household_id = %s and account_id = %s
                   and (kind, amount_cents, occurred_on, category_id, merchant_id)
                       is distinct from (%s, %s, %s, %s, %s) returning id''',
                (prepared.kind, prepared.amount_cents, prepared.occurred_on, category_id, merchant_id,
                 transaction_id, household_id, account_id,
                 prepared.kind, prepared.amount_cents, prepared.occurred_on, category_id, merchant_id),
            ).fetchone()
            counts['updated' if updated else 'unchanged'] += 1
        else:
            category_id = category_id_for(database, household_id, prepared.kind, prepared.category_name)
            transaction_id = database.execute(
                '''insert into public.transactions
                   (household_id, account_id, kind, amount_cents, occurred_on, category_id, merchant_id)
                   values (%s, %s, %s, %s, %s, %s, %s) returning id''',
                (household_id, account_id, prepared.kind, prepared.amount_cents,
                 prepared.occurred_on, category_id, merchant_id),
            ).fetchone()[0]
            counts['created'] += 1
        database.execute(
            '''update private.bank_transaction_imports set status = 'imported', transaction_id = %s
               where connection_id = %s and provider_transaction_id = %s''',
            (transaction_id, connection_id, provider_id),
        )
    return {'counts': dict(counts), 'held': dict(held)}
