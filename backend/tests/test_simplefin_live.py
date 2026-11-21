"""Opt-in official-demo API exercise; local test records are rolled back.

RUN_BANK_DB_TESTS=1 RUN_SIMPLEFIN_LIVE_TESTS=1 python -m pytest -q tests/test_simplefin_live.py
"""

from contextlib import contextmanager
import os

from fastapi.testclient import TestClient
import pytest

from test_bank_posting_database import workspace
from app import simplefin_service as service
from app.auth import require_user
from app.main import app


pytestmark = pytest.mark.skipif(
    os.getenv('RUN_BANK_DB_TESTS') != '1' or os.getenv('RUN_SIMPLEFIN_LIVE_TESTS') != '1',
    reason='Official demo and local database access are explicitly opt-in.',
)


def test_official_demo_connect_link_sync_review_and_repeat(workspace, monkeypatch):
    database, _, household, owner, _ = workspace
    @contextmanager
    def test_database():
        with database.transaction():
            yield database
    monkeypatch.setattr(service, 'connect_database', test_database)
    app.dependency_overrides[require_user] = lambda: owner
    try:
        with TestClient(app) as client:
            connected = client.post('/api/v1/banking/simplefin/connect', json={'household_id': str(household)})
            assert connected.status_code == 200, connected.text
            connection = connected.json()['connection_id']
            base = f'/api/v1/banking/simplefin/{connection}'
            accounts = client.get(base + '/accounts')
            assert accounts.status_code == 200
            assert accounts.json()['accounts']
            for account in accounts.json()['accounts']:
                if account['currency'] == 'USD':
                    # A placeholder kind for isolated machinery tests only.
                    # The actual dashboard requires the owner to choose the type.
                    linked = client.post(base + '/link', json={'provider_key': account['key'], 'kind': 'checking'})
                    assert linked.status_code == 200, linked.text
            synced = client.post(base + '/sync')
            assert synced.status_code == 200, synced.text
            assert synced.json()['review_records'] > 0
            rows = client.get(base + '/review').json()
            candidate = next(row for row in rows if float(row['amount']) < 0 and row['status'] == 'review')
            approved = client.post(base + '/review', json={
                'key': candidate['key'], 'revision': candidate['revision'], 'classification': 'expense',
            })
            assert approved.status_code == 200, approved.text
            repeated = client.post(base + '/sync')
            assert repeated.status_code == 200
            assert repeated.json()['cached'] is True
            assert repeated.json()['imported_records'] == 1
            assert database.execute('select count(*) from public.transactions where household_id = %s', (household,)).fetchone()[0] == 1
            assert 'access_token' not in accounts.text and 'ciphertext' not in accounts.text
            print(f"Official demo verified: {len(accounts.json()['accounts'])} accounts, {synced.json()['received_records']} source records, one approved report transaction, no duplicates on repeat. Test records rolled back.")
    finally:
        app.dependency_overrides.clear()
