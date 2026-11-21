"""Setup, linking and review use isolated fixtures rolled back after each test."""

from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import os
from uuid import uuid4

from cryptography.fernet import Fernet
import httpx
import pytest

from test_bank_posting_database import workspace
from test_simplefin_adapter import POSTED
from app import simplefin_service as service

pytestmark = pytest.mark.skipif(os.getenv('RUN_BANK_DB_TESTS') != '1', reason='Local database tests are opt-in.')
ACCESS = 'https://demo:private-test-password@beta-bridge.simplefin.org/simplefin'


def snapshot():
    return {'errlist': [], 'connections': [], 'accounts': [{
        'conn_id': 'c', 'id': 'a', 'name': 'Demo Checking', 'currency': 'USD', 'balance': '123.45',
        'transactions': [{'id': 't', 'amount': '-12.34', 'posted': POSTED, 'description': 'Test shop'}],
    }]}


@pytest.fixture
def configured(workspace, monkeypatch):
    database, _, household, owner, _ = workspace
    cipher = Fernet(Fernet.generate_key())
    @contextmanager
    def test_database():
        with database.transaction():
            yield database
    monkeypatch.setattr(service, 'connect_database', test_database)
    monkeypatch.setattr(service, 'load_bank_cipher', lambda: cipher)
    monkeypatch.setattr(service, 'demo_claim_url', lambda token: 'https://beta-bridge.simplefin.org/simplefin/claim/DEMO-v2-test')
    monkeypatch.setattr(service, 'request', lambda *args, **kwargs: httpx.Response(200, text=ACCESS))
    monkeypatch.setattr(service, 'fetch_accounts', lambda *args, **kwargs: snapshot())
    connection = service.connect_demo(household, owner, 'test-demo')['connection_id']
    return workspace, connection, cipher


def test_setup_encrypts_access_and_reuses_connection(configured, monkeypatch):
    (database, _, household, owner, _), connection, cipher = configured
    ciphertext = database.execute('select access_token_ciphertext from private.banking_credentials where connection_id = %s', (connection,)).fetchone()[0]
    assert ACCESS not in ciphertext
    assert cipher.decrypt(ciphertext.encode()).decode() == ACCESS
    def unexpected(*args, **kwargs):
        pytest.fail('A repeated connect must not consume another setup token.')
    monkeypatch.setattr(service, 'request', unexpected)
    assert service.connect_demo(household, owner, 'test-demo') == {'connection_id': connection, 'reused': True}


def test_create_link_sync_classify_and_repeat(configured):
    (database, _, household, owner, _), connection, _ = configured
    source = service.accounts(connection, owner)['accounts'][0]
    linked = service.link_account(connection, owner, source['key'], 'checking')
    assert service.link_account(connection, owner, source['key'], 'checking')['reused'] is True
    assert service.sync_demo(connection, owner)['review_records'] == 1
    row = service.review_records(connection, owner)[0]
    assert service.classify(connection, owner, row['key'], row['revision'], 'expense')['status'] == 'imported'
    assert service.sync_demo(connection, owner)['imported_records'] == 1
    assert database.execute('select account_id, amount_cents from public.transactions where household_id = %s', (household,)).fetchall() == [(linked['account_id'], 1234)]


def test_existing_account_and_cross_provider_duplicate_protection(configured):
    (database, _, household, owner, existing), connection, _ = configured
    key = service.accounts(connection, owner)['accounts'][0]['key']
    with pytest.raises(service.SimplefinActionError, match='already has'):
        service.link_account(connection, owner, key, 'checking', existing)
    target = database.execute("insert into public.accounts (household_id, owner_profile_id, name, kind) values (%s, %s, 'Unlinked', 'checking') returning id", (household, owner)).fetchone()[0]
    assert service.link_account(connection, owner, key, 'checking', target)['account_id'] == target


def test_other_owner_cannot_read_link_sync_or_review(configured):
    (_, _, household, owner, _), connection, _ = configured
    wrong = uuid4()
    for action, args in [(service.accounts, (connection, wrong)), (service.link_account, (connection, wrong, 'key', 'checking')),
                         (service.sync_demo, (connection, wrong)), (service.review_records, (connection, wrong)),
                         (service.classify, (connection, wrong, 'key', 'a' * 64, 'income')),
                         (service.connect_demo, (household, wrong, 'test-demo'))]:
        with pytest.raises(service.SimplefinActionError):
            action(*args)


def test_review_rejects_stale_versions_and_sign_conflicts(configured):
    (_, _, _, owner, _), connection, _ = configured
    key = service.accounts(connection, owner)['accounts'][0]['key']
    service.link_account(connection, owner, key, 'checking')
    service.sync_demo(connection, owner)
    row = service.review_records(connection, owner)[0]
    with pytest.raises(service.SimplefinActionError, match='match'):
        service.classify(connection, owner, row['key'], row['revision'], 'income')
    service.classify(connection, owner, row['key'], row['revision'], 'expense')
    with pytest.raises(service.SimplefinActionError, match='changed'):
        service.classify(connection, owner, row['key'], row['revision'], 'transfer')
    current = service.review_records(connection, owner)[0]
    service.classify(connection, owner, current['key'], current['revision'], 'transfer')
    result = service.sync_demo(connection, owner)
    assert result['imported_records'] == 0
    assert result['review_records'] == 0


def test_hourly_cache_and_failed_refresh_preserve_snapshot(configured, monkeypatch):
    (database, _, _, owner, _), connection, _ = configured
    def unexpected(*args, **kwargs):
        pytest.fail('Repeated sync must use the private cache.')
    monkeypatch.setattr(service, 'fetch_accounts', unexpected)
    assert service.sync_demo(connection, owner)['cached'] is True
    old_time = datetime.now(timezone.utc) - timedelta(hours=2)
    database.execute('update private.simplefin_snapshots set fetched_at = %s where connection_id = %s', (old_time, connection))
    monkeypatch.setattr(service, 'fetch_accounts', lambda *args, **kwargs: {**snapshot(), 'errlist': [{'code': 'act.missingdata'}]})
    with pytest.raises(service.SimplefinActionError, match='incomplete'):
        service.sync_demo(connection, owner)
    assert database.execute('select fetched_at from private.simplefin_snapshots where connection_id = %s', (connection,)).fetchone()[0] == old_time


def test_other_owner_account_cannot_be_linked(configured):
    (_, _, _, owner, _), connection, _ = configured
    key = service.accounts(connection, owner)['accounts'][0]['key']
    with pytest.raises(service.SimplefinActionError, match='own accounts'):
        service.link_account(connection, owner, key, 'checking', uuid4())
