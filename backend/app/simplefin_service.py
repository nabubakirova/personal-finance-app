"""Owner-scoped SimpleFIN demo setup, account linking, sync and review."""

from datetime import datetime, timezone
import hashlib
import json
import re

import httpx
from psycopg.types.json import Jsonb

from app.bank_encryption import load_bank_cipher
from app.bank_transaction_posting import detach_transaction, post_connection_records
from app.database import connect_database
from app.preview_simplefin import GUIDE, SimplefinDemoError, access_endpoint, cents, demo_claim_url, fetch_accounts, request
from app.simplefin_adapter import account_key, normalize_account, prepare_simplefin
from app.simplefin_import import apply_snapshot


class SimplefinActionError(ValueError):
    """Only fixed, safe messages may be shown in the browser."""


def owned(database, connection_id, owner_id):
    row = database.execute(
        '''select household_id from public.banking_connections
           where id = %s and owner_profile_id = %s and provider = 'simplefin'
             and environment = 'sandbox' for update''', (connection_id, owner_id),
    ).fetchone()
    if not row:
        raise SimplefinActionError('SimpleFIN demo connection not found for your account.')
    return row[0]


def clean_snapshot(snapshot):
    if snapshot.get('errlist') or snapshot.get('errors'):
        raise SimplefinActionError('SimpleFIN reported incomplete data. Please try again later.')
    keys = [account_key(a) for a in snapshot['accounts']]
    if len(set(keys)) != len(keys):
        raise SimplefinActionError('SimpleFIN returned duplicate accounts. Please try again later.')
    for account in snapshot['accounts']:
        if not isinstance(account.get('name'), str) or not isinstance(account.get('currency'), str):
            raise SimplefinActionError('SimpleFIN returned incomplete account details.')
        cents(account.get('balance'))
        transactions = account.get('transactions', [])
        if not isinstance(transactions, list):
            raise SimplefinActionError('SimpleFIN returned incomplete transaction details.')
        for row in transactions:
            if (not isinstance(row, dict) or not isinstance(row.get('id'), str)
                    or not row['id'].strip() or not isinstance(row.get('description'), str)
                    or not isinstance(row.get('posted'), int) or isinstance(row.get('posted'), bool)
                    or ('pending' in row and not isinstance(row['pending'], bool))):
                raise SimplefinActionError('SimpleFIN returned incomplete transaction details.')
            cents(row.get('amount'))
    return snapshot


def connect_demo(household_id, owner_id, setup_token=None):
    cipher = load_bank_cipher()
    with connect_database() as database:
        database.execute('select pg_advisory_xact_lock(hashtextextended(%s, 0))', (f'simplefin-demo:{household_id}:{owner_id}',))
        if not database.execute('select 1 from public.household_members where household_id = %s and profile_id = %s for key share',
                                (household_id, owner_id)).fetchone():
            raise SimplefinActionError('You are not a member of this household.')
        external_id = f'demo:{household_id}:{owner_id}'
        existing = database.execute(
            "select id from public.banking_connections where provider = 'simplefin' and environment = 'sandbox' and provider_connection_id = %s",
            (external_id,),
        ).fetchone()
        if existing:
            return {'connection_id': existing[0], 'reused': True}
        with httpx.Client(timeout=45, follow_redirects=False) as client:
            if setup_token:
                claim = demo_claim_url(setup_token.strip())
            else:
                page = request(client, 'GET', GUIDE).text
                claim = None
                for candidate in re.findall(r'[A-Za-z0-9+/]{60,}={0,2}', page):
                    try:
                        claim = demo_claim_url(candidate)
                        break
                    except SimplefinDemoError:
                        continue
                if claim is None:
                    raise SimplefinActionError('No fresh official demo token is available. Please try again later.')
            access = request(client, 'POST', claim, content=b'').text.strip()
            access_endpoint(access)  # Validate before encrypting or fetching.
            snapshot = clean_snapshot(fetch_accounts(client, access, pending=1))
        connection_id = database.execute(
            '''insert into public.banking_connections
               (household_id, owner_profile_id, provider, environment, provider_connection_id, institution_name)
               values (%s, %s, 'simplefin', 'sandbox', %s, 'SimpleFIN Demo') returning id''',
            (household_id, owner_id, external_id),
        ).fetchone()[0]
        database.execute('insert into private.banking_credentials (connection_id, access_token_ciphertext) values (%s, %s)',
                         (connection_id, cipher.encrypt(access.encode()).decode()))
        database.execute('insert into private.simplefin_snapshots (connection_id, snapshot) values (%s, %s)',
                         (connection_id, Jsonb(snapshot)))
        return {'connection_id': connection_id, 'reused': False}


def snapshot_for(database, connection_id):
    row = database.execute('select snapshot, fetched_at from private.simplefin_snapshots where connection_id = %s', (connection_id,)).fetchone()
    if not row:
        raise SimplefinActionError('Download the demo data before linking accounts.')
    return row


def accounts(connection_id, owner_id):
    with connect_database() as database:
        household_id = owned(database, connection_id, owner_id)
        snapshot, fetched_at = snapshot_for(database, connection_id)
        links = dict(database.execute('select provider_account_id, account_id from public.bank_account_links where connection_id = %s', (connection_id,)).fetchall())
        choices = database.execute(
            '''select account.id, account.name, account.kind from public.accounts as account
               where account.household_id = %s and account.owner_profile_id = %s
                 and not exists (select 1 from public.bank_account_links as link where link.account_id = account.id)
               order by account.name, account.id''', (household_id, owner_id),
        ).fetchall()
        return {'accounts': [{'key': account_key(a), 'name': a['name'], 'currency': a['currency'],
                              'linked_account_id': links.get(account_key(a))} for a in snapshot['accounts']],
                'existing_accounts': [{'id': a[0], 'name': a[1], 'kind': a[2]} for a in choices], 'fetched_at': fetched_at}


def link_account(connection_id, owner_id, provider_key, kind, target_id=None):
    with connect_database() as database:
        household_id = owned(database, connection_id, owner_id)
        snapshot, _ = snapshot_for(database, connection_id)
        matches = [a for a in snapshot['accounts'] if account_key(a) == provider_key]
        if len(matches) != 1:
            raise SimplefinActionError('Select an account from this connection.')
        normalized = normalize_account(matches[0], kind)
        current = database.execute('select account_id from public.bank_account_links where connection_id = %s and provider_account_id = %s', (connection_id, provider_key)).fetchone()
        if current:
            if target_id and current[0] != target_id:
                raise SimplefinActionError('This bank account is already linked. Its link cannot be replaced here.')
            return {'account_id': current[0], 'reused': True}
        if target_id:
            target = database.execute(
                '''select kind from public.accounts where id = %s and household_id = %s
                   and owner_profile_id = %s for update''', (target_id, household_id, owner_id),
            ).fetchone()
            if not target or target[0] != kind:
                raise SimplefinActionError('Choose one of your own accounts with the matching account type.')
            if database.execute('select 1 from public.bank_account_links where account_id = %s', (target_id,)).fetchone():
                raise SimplefinActionError('That account already has a banking link. Choose another account.')
            account_id = target_id
        else:
            account_id = database.execute(
                'insert into public.accounts (household_id, owner_profile_id, name, kind) values (%s, %s, %s, %s) returning id',
                (household_id, owner_id, normalized.name, kind),
            ).fetchone()[0]
        database.execute(
            '''insert into public.bank_account_links (connection_id, provider_account_id, household_id, owner_profile_id, account_id)
               values (%s, %s, %s, %s, %s)''', (connection_id, provider_key, household_id, owner_id, account_id),
        )
        return {'account_id': account_id, 'reused': False}


def sync_demo(connection_id, owner_id):
    with connect_database() as database:
        household_id = owned(database, connection_id, owner_id)
        snapshot, fetched_at = snapshot_for(database, connection_id)
        # Respect Bridge's daily-use model. Repeated clicks use a private hourly cache.
        cached = (datetime.now(timezone.utc) - fetched_at).total_seconds() < 3600
        if not cached:
            encrypted = database.execute('select access_token_ciphertext from private.banking_credentials where connection_id = %s', (connection_id,)).fetchone()[0]
            access = load_bank_cipher().decrypt(encrypted.encode()).decode()
            with httpx.Client(timeout=45, follow_redirects=False) as client:
                snapshot = clean_snapshot(fetch_accounts(client, access, pending=1))
            database.execute('update private.simplefin_snapshots set snapshot = %s, fetched_at = now() where connection_id = %s', (Jsonb(snapshot), connection_id))
        # Official demo fixtures may be old. Cover their latest 90-day period;
        # this demo-specific window must not be used for production sync scheduling.
        dates = [t['posted'] for a in snapshot['accounts'] for t in a.get('transactions', [])
                 if isinstance(t.get('posted'), int) and not isinstance(t['posted'], bool) and t['posted'] > 0]
        end = max(dates, default=int(datetime.now(timezone.utc).timestamp())) + 1
        result = apply_snapshot(database, connection_id, household_id, owner_id, snapshot, max(1, end - 90 * 86400), end)
        counts = dict(database.execute('select status, count(*) from private.bank_transaction_imports where connection_id = %s group by status', (connection_id,)).fetchall())
        review_count = database.execute(
            '''select count(*) from private.bank_transaction_imports where connection_id = %s
               and status in ('review', 'transfer_review', 'unsupported')
               and coalesce(source_data->>'classification', '') <> 'transfer' ''', (connection_id,),
        ).fetchone()[0]
        return {'received_records': result['source']['received'], 'unlinked_records': result['source']['unlinked'],
                'created_transactions': result['posting']['counts']['created'], 'imported_records': counts.get('imported', 0),
                'review_records': review_count,
                'pending_records': counts.get('pending', 0), 'cached': cached}


def revision(source):
    return hashlib.sha256(json.dumps(source, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def review_records(connection_id, owner_id):
    with connect_database() as database:
        owned(database, connection_id, owner_id)
        rows = database.execute(
            '''select record.provider_transaction_id, record.source_data, record.status, account.name
               from private.bank_transaction_imports as record
               join public.accounts as account on account.id = record.account_id
               where record.connection_id = %s and record.status <> 'removed'
               order by record.last_received_at desc, record.provider_transaction_id limit 100''', (connection_id,),
        ).fetchall()
        return [{'key': key, 'revision': revision(source), 'description': source['record'].get('description', 'Bank transaction'),
                 'amount': source['record'].get('amount'), 'currency': source.get('currency'), 'posted': source['record'].get('posted'),
                 'account': name, 'status': status, 'classification': source.get('classification')} for key, source, status, name in rows]


def classify(connection_id, owner_id, key, expected_revision, classification):
    with connect_database() as database:
        household_id = owned(database, connection_id, owner_id)
        row = database.execute(
            '''select source_data from private.bank_transaction_imports
               where connection_id = %s and provider_transaction_id = %s for update''', (connection_id, key),
        ).fetchone()
        if not row:
            raise SimplefinActionError('Transaction not found. Refresh the review list.')
        source = row[0]
        if revision(source) != expected_revision:
            raise SimplefinActionError('This transaction changed. Refresh and review its latest details.')
        if classification not in {'income', 'expense', 'refund', 'transfer', 'unreviewed'}:
            raise SimplefinActionError('Choose a supported classification.')
        source['classification'] = None if classification == 'unreviewed' else classification
        prepared, status, reason = prepare_simplefin(source)
        if classification in {'income', 'expense'} and not prepared:
            raise SimplefinActionError('This classification does not match the amount, currency or posted status.')
        if not prepared:
            detach_transaction(database, connection_id, key)
        database.execute(
            '''update private.bank_transaction_imports set source_data = %s,
               status = case when transaction_id is not null then 'imported' else %s end
               where connection_id = %s and provider_transaction_id = %s''',
            (Jsonb(source), 'review' if prepared else status, connection_id, key),
        )
        post_connection_records(database, connection_id, household_id, owner_id)
        return {'status': status, 'message': 'Added to reports.' if prepared else reason}
