"""Apply eligible saved Sandbox records with python -m app.post_bank_transactions."""

import argparse
from uuid import UUID

import psycopg

from app.bank_transaction_posting import post_connection_records
from app.database import connect_database


def main() -> int:
    parser = argparse.ArgumentParser(description='Apply eligible saved Sandbox transactions to financial reports.')
    parser.add_argument('--connection-id', type=UUID, required=True)
    parser.add_argument('--household-id', type=UUID, required=True)
    parser.add_argument('--owner-id', type=UUID, required=True)
    args = parser.parse_args()
    try:
        with connect_database() as database:
            connection = database.execute(
                '''select id from public.banking_connections
                   where id = %s and household_id = %s and owner_profile_id = %s
                     and provider = 'plaid' and environment = 'sandbox' for update''',
                (args.connection_id, args.household_id, args.owner_id),
            ).fetchone()
            if not connection:
                raise ValueError('No Sandbox connection found for this household and owner.')
            result = post_connection_records(database, args.connection_id, args.household_id, args.owner_id)
            statuses = dict(database.execute(
                '''select status, count(*) from private.bank_transaction_imports
                   where connection_id = %s group by status''', (args.connection_id,),
            ).fetchall())
    except ValueError as error:
        print(error)
        return 1
    except psycopg.Error:
        print('Could not apply bank transactions. Check the database connection and migrations, then retry.')
        return 1

    print(f"Report transactions created: {result['counts']['created']}")
    print(f"Report transactions updated: {result['counts']['updated']}")
    print(f"Existing report transactions unchanged: {result['counts']['unchanged']}")
    for reason, count in sorted(result['held'].items()):
        print(f'Held for review: {count} — {reason}')
    print('Stored bank record statuses:')
    for status, count in sorted(statuses.items()):
        print(f'  {status}: {count}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
