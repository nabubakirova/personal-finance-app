"""Check the local banking tables with python -m app.check_database."""

import psycopg

from app.database import connect_database


def main() -> int:
    required_tables = [
        'public.banking_connections',
        'public.bank_account_links',
        'private.banking_credentials',
    ]
    try:
        with connect_database() as connection:
            # This check reads the database catalog.
            connection.execute('set transaction read only')
            results = connection.execute(
                'select name, to_regclass(name) is not null from unnest(%s::text[]) as name',
                (required_tables,),
            ).fetchall()
    except ValueError as error:
        print(error)
        return 1
    except psycopg.Error:
        # Database exceptions can contain connection details, so use a safe message.
        print('Could not connect to PostgreSQL. Check that Docker and Supabase are running, and review DATABASE_URL.')
        return 1

    missing = [name for name, exists in results if not exists]
    if missing:
        print('Some banking tables are missing. Run npx supabase migration up from the project root.')
        return 1

    print('PostgreSQL connection successful.')
    print('Banking connections, account links, and private credential tables verified.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
