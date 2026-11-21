"""List household members for the local banking import exercise."""

import psycopg

from app.database import connect_database


def main() -> int:
    try:
        with connect_database() as connection:
            # Read names and IDs so the user can choose an owner explicitly.
            connection.execute('set transaction read only')
            members = connection.execute(
                '''
                select household.name, profile.display_name,
                       member.household_id, member.profile_id
                from public.household_members as member
                join public.households as household on household.id = member.household_id
                join public.profiles as profile on profile.id = member.profile_id
                order by household.name, profile.display_name, member.profile_id
                '''
            ).fetchall()
    except ValueError as error:
        print(error)
        return 1
    except psycopg.Error:
        print('Could not load household members. Check your local database connection.')
        return 1

    if not members:
        print('No household members found. Create a household and member profiles before importing accounts.')
        return 1

    for household, member, household_id, profile_id in members:
        print(f'Household: {household}')
        print(f'Member: {member}')
        print(f'Household ID: {household_id}')
        print(f'Owner profile ID: {profile_id}')
        print()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
