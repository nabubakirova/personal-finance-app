"""Seed and smoke-test the disposable local Our Finance Supabase stack."""

import json
import os
from pathlib import Path
import secrets
import sys
from urllib.parse import urlsplit
from uuid import NAMESPACE_URL, uuid4, uuid5

import httpx
import psycopg


API_URL = 'http://127.0.0.1:56321'
PROJECT_ID = 'our-finance-demo'
DEMO_MONTH = '2026-12'
PEOPLE = ('Avery', 'Jordan')


def demo_id(label):
    return str(uuid5(NAMESPACE_URL, f'our-finance-demo/{label}'))


def request(client, method, path, expected, **kwargs):
    response = client.request(method, path, **kwargs)
    if response.status_code != expected:
        raise RuntimeError(f'{method} {path.split("?")[0]} returned HTTP {response.status_code}, expected {expected}.')
    return response.json() if response.content else None


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def seed(database, admin, credentials):
    users = request(admin, 'GET', '/auth/v1/admin/users', 200)['users']
    user_ids = {}
    for name, login in credentials.items():
        existing = next((user for user in users if user['email'] == login['email']), None)
        if existing is None:
            user = request(admin, 'POST', '/auth/v1/admin/users', 200,
                           json={**login, 'email_confirm': True})
        else:
            user = request(admin, 'PUT', f'/auth/v1/admin/users/{existing["id"]}', 200,
                           json={'password': login['password'], 'email_confirm': True})
        user_ids[name] = user['id']

    household = demo_id('household')
    accounts = {name: demo_id(name) for name in PEOPLE}
    category = demo_id('groceries')
    merchant = demo_id('market')
    savings = demo_id('savings')
    with database.transaction():
        database.execute('insert into households (id, name) values (%s, %s) on conflict do nothing',
                         (household, 'Cedar Demo Household'))
        for name, user_id in user_ids.items():
            database.execute('insert into profiles (id, display_name) values (%s, %s) on conflict do nothing',
                             (user_id, name))
            database.execute('insert into household_members (household_id, profile_id) values (%s, %s) on conflict do nothing',
                             (household, user_id))
            database.execute('''
                insert into accounts (id, household_id, owner_profile_id, kind, name)
                values (%s, %s, %s, 'checking', %s) on conflict do nothing
            ''', (accounts[name], household, user_id, f'{name} Checking'))
        database.execute('''
            insert into accounts (id, household_id, owner_profile_id, kind, name)
            values (%s, %s, %s, 'savings', 'Avery Savings') on conflict do nothing
        ''', (savings, household, user_ids['Avery']))
        database.execute('''
            insert into categories (id, household_id, kind, name)
            values (%s, %s, 'expense', 'Groceries'), (%s, %s, 'income', 'Paycheck') on conflict do nothing
        ''', (category, household, demo_id('paycheck'), household))
        database.execute('''
            insert into merchants (id, household_id, name)
            values (%s, %s, 'Cedar Corner Market') on conflict do nothing
        ''', (merchant, household))
        for name, income, expense in [('Avery', 320000, 7650), ('Jordan', 280000, 5425)]:
            for kind, amount, category_id in [('income', income, demo_id('paycheck')), ('expense', expense, category)]:
                database.execute('''
                    insert into transactions
                        (id, household_id, account_id, kind, amount_cents, occurred_on, category_id, merchant_id)
                    values (%s, %s, %s, %s, %s, %s, %s, %s) on conflict do nothing
                ''', (demo_id(f'{name}/{kind}'), household, accounts[name], kind, amount,
                      f'{DEMO_MONTH}-04', category_id, merchant if kind == 'expense' else None))
    return household, accounts, category, savings


def sign_in(key, login):
    headers = {'apikey': key}
    with httpx.Client(base_url=API_URL, headers=headers, trust_env=False) as auth:
        session = request(auth, 'POST', '/auth/v1/token?grant_type=password', 200, json=login)
    return httpx.Client(base_url=API_URL, headers={
        **headers, 'Authorization': f'Bearer {session["access_token"]}',
    }, trust_env=False)


def totals(client, household):
    rows = request(client, 'GET', '/rest/v1/transactions', 200, params={
        'select': 'kind,amount_cents',
        'household_id': f'eq.{household}',
        'occurred_on': [f'gte.{DEMO_MONTH}-01', 'lt.2027-01-01'],
    })
    return tuple(sum(row['amount_cents'] for row in rows if row['kind'] == kind)
                 for kind in ('income', 'expense'))


def smoke(database, key, credentials, household, accounts, category, savings):
    expense_ids = {name: str(uuid4()) for name in PEOPLE}
    transfer_id = str(uuid4())
    retry_headers = {'Prefer': 'resolution=ignore-duplicates,return=minimal'}
    try:
        with sign_in(key, credentials['Avery']) as avery, sign_in(key, credentials['Jordan']) as jordan:
            expected = {}
            for name, client in zip(PEOPLE, (avery, jordan), strict=True):
                income, expenses = totals(client, household)
                expected[name] = (income, expenses + 500)

            for name, client in zip(PEOPLE, (avery, jordan), strict=True):
                other_name = next(person for person in PEOPLE if person != name)
                for table, filters in [('accounts', {'id': f'eq.{accounts[other_name]}'}),
                                       ('transactions', {'account_id': f'eq.{accounts[other_name]}'})]:
                    hidden = request(client, 'GET', f'/rest/v1/{table}', 200, params=filters)
                    check(hidden == [], f'{name} could read another member’s {table}.')
            for name, client in zip(PEOPLE, (avery, jordan), strict=True):
                households = request(client, 'GET', '/rest/v1/households', 200, params={'select': 'id'})
                check(households == [{'id': household}], f'{name} cannot see the demo household.')
                expense = dict(id=expense_ids[name], household_id=household, account_id=accounts[name],
                               kind='expense', amount_cents=500, occurred_on=f'{DEMO_MONTH}-05')
                for _ in range(2):
                    request(client, 'POST', '/rest/v1/transactions?on_conflict=id', 201,
                            json=expense, headers=retry_headers)
                other = jordan if name == 'Avery' else avery
                selector = f'/rest/v1/transactions?id=eq.{expense_ids[name]}'
                headers = {'Prefer': 'return=representation'}
                denied = request(other, 'PATCH', selector, 200, json={'category_id': category}, headers=headers)
                check(denied == [], 'A household member edited another member’s expense.')
                updated = request(client, 'PATCH', selector, 200, json={'category_id': category}, headers=headers)
                check(len(updated) == 1 and updated[0]['category_id'] == category,
                      f'{name} could not categorize their expense.')
                request(client, 'PATCH', selector, 403, json={'amount_cents': 999})
                request(other, 'POST', '/rest/v1/transactions', 403, json={**expense, 'id': str(uuid4())})
            for name, client in zip(PEOPLE, (avery, jordan), strict=True):
                check(totals(client, household) == expected[name],
                      f'{name} has incorrect totals after saving and retrying an expense.')
            transfer = dict(id=transfer_id, household_id=household, source_account_id=accounts['Avery'],
                            destination_account_id=savings, amount_cents=2500, occurred_on=f'{DEMO_MONTH}-06')
            request(avery, 'POST', '/rest/v1/account_transfers?on_conflict=id', 201, json=transfer, headers=retry_headers)
            request(avery, 'POST', '/rest/v1/account_transfers?on_conflict=id', 403,
                    json={**transfer, 'destination_account_id': accounts['Jordan']}, headers=retry_headers)
            own_transfer = request(avery, 'GET', f'/rest/v1/account_transfers?id=eq.{transfer_id}', 200)
            hidden_transfer = request(jordan, 'GET', f'/rest/v1/account_transfers?id=eq.{transfer_id}', 200)
            check(len(own_transfer) == 1 and hidden_transfer == [], 'Transfer visibility did not follow account ownership.')
            for name, client in zip(PEOPLE, (avery, jordan), strict=True):
                check(totals(client, household) == expected[name], f'The transfer changed {name}’s totals.')
    finally:
        with database.transaction():
            database.execute('delete from account_transfers where id = %s', (transfer_id,))
            for expense_id in expense_ids.values():
                database.execute('delete from transactions where id = %s', (expense_id,))


def main():
    directory = Path(sys.argv[1]).resolve()
    config = (directory / 'supabase' / 'config.toml').read_text()
    check(f'project_id = "{PROJECT_ID}"' in config.splitlines(), 'Use the isolated demo workspace.')
    status = json.load(sys.stdin)
    api = urlsplit(status['API_URL'])
    db_url = urlsplit(status['DB_URL'])
    check(api.scheme == 'http' and api.hostname in ('127.0.0.1', 'localhost') and api.port == 56321
          and db_url.hostname in ('127.0.0.1', 'localhost') and db_url.port == 56322,
          'Use the isolated demo ports 56321 and 56322.')

    login_file = directory / 'demo-logins.json'
    if not login_file.exists():
        descriptor = os.open(login_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(descriptor, 'w') as file:
            json.dump({name: {'email': f'{name.lower()}@example.test', 'password': secrets.token_urlsafe(24)}
                       for name in PEOPLE}, file, indent=2)
    credentials = json.loads(login_file.read_text())
    key = status['PUBLISHABLE_KEY']
    admin_key = status['SERVICE_ROLE_KEY']
    with psycopg.connect(status['DB_URL'], autocommit=True, connect_timeout=5) as database, httpx.Client(
        base_url=API_URL, headers={'apikey': admin_key, 'Authorization': f'Bearer {admin_key}'}, trust_env=False,
    ) as admin:
        household, accounts, category, savings = seed(database, admin, credentials)
        smoke(database, key, credentials, household, accounts, category, savings)
    print('Seeded two demo users and four fictional transactions for December 2026.')
    print('Passed: sign-in, owner-only writes, categorization, retry deduplication, private totals, and transfer isolation.')


if __name__ == '__main__':
    try:
        main()
    except (IndexError, KeyError, OSError, ValueError, RuntimeError, psycopg.Error, httpx.HTTPError) as error:
        print(str(error) if type(error) is RuntimeError else f'Demo setup failed ({type(error).__name__}).',
              file=sys.stderr)
        raise SystemExit(1) from None
