import base64
import json
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from app import auth, banking_api
from app.auth import require_user
from app.main import app


@pytest.fixture
def client():
    with TestClient(app) as client:
        yield client
    app.dependency_overrides.clear()


@pytest.mark.parametrize(('method', 'path'), [
    ('GET', '/api/v1/banking/connections'),
    ('GET', f'/api/v1/banking/households/{uuid4()}/card-payment-statuses?first_day=2026-12-01&last_day=2026-12-31'),
    ('POST', f'/api/v1/banking/card-payments/{uuid4()}/verify'),
    ('POST', f'/api/v1/banking/connections/{uuid4()}/sync'),
])
def test_banking_requires_login(client, method, path):
    response = client.request(method, path)
    assert response.status_code == 401


def test_invalid_login_token_is_rejected(client, monkeypatch):
    monkeypatch.setenv('SUPABASE_URL', 'http://supabase.test')
    monkeypatch.setenv('SUPABASE_PUBLISHABLE_KEY', 'test-publishable-key')
    monkeypatch.setattr(auth.httpx, 'get', lambda *args, **kwargs: httpx.Response(401, json={'message': 'sensitive-test-message'}))
    response = client.get('/api/v1/banking/connections', headers={'Authorization': 'Bearer invalid-test-token'})
    assert response.status_code == 401
    assert 'sensitive-test-message' not in response.text


def test_auth_service_failure_has_safe_message(client, monkeypatch):
    monkeypatch.setenv('SUPABASE_URL', 'http://supabase.test')
    monkeypatch.setenv('SUPABASE_PUBLISHABLE_KEY', 'test-publishable-key')

    def fail_auth(*args, **kwargs):
        raise httpx.ConnectError('sensitive-test-message')

    monkeypatch.setattr(auth.httpx, 'get', fail_auth)
    response = client.get('/api/v1/banking/connections', headers={'Authorization': 'Bearer test-token'})
    assert response.status_code == 503
    assert 'sensitive-test-message' not in response.text


class DatabaseResult:
    def __init__(self, row):
        self.row = row

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def execute(self, statement, parameters):
        self.parameters = parameters
        return self

    def fetchone(self):
        return self.row


def test_connection_unavailable_to_other_owner(client, monkeypatch):
    user_id = uuid4()
    connection_id = uuid4()
    app.dependency_overrides[require_user] = lambda: user_id
    database = DatabaseResult(None)
    monkeypatch.setattr(banking_api, 'connect_database', lambda: database)

    def forbidden_sync(*args):
        pytest.fail('The sync must not run for an unavailable connection.')

    monkeypatch.setattr(banking_api, 'sync_transactions', forbidden_sync)
    response = client.post(f'/api/v1/banking/connections/{connection_id}/sync')
    assert response.status_code == 404
    assert database.parameters == (connection_id, user_id)


def mock_session(user_id, aal):
    # Used only with a mocked Supabase Auth response.
    payload = json.dumps({'sub': str(user_id), 'aal': aal}).encode()
    return 'test.' + base64.urlsafe_b64encode(payload).decode().rstrip('=') + '.test'


@pytest.mark.parametrize(('aal', 'factors', 'expected'), [
    ('aal1', [], 200),
    ('aal1', [{'status': 'unverified'}], 200),
    ('aal1', [{'status': 'unverified'}, {'status': 'verified'}], 403),
    ('aal2', [{'status': 'verified'}], 200),
    (None, [], 401),
    ('unknown', [], 401),
    ('aal1', [None], 503),
])
def test_session_assurance(client, monkeypatch, aal, factors, expected):
    user_id = uuid4()
    monkeypatch.setenv('SUPABASE_URL', 'http://supabase.test')
    monkeypatch.setenv('SUPABASE_PUBLISHABLE_KEY', 'test-publishable-key')
    monkeypatch.setattr(auth.httpx, 'get', lambda *a, **kw: httpx.Response(
        200, json={'id': str(user_id), 'factors': factors},
    ))
    headers = {'Authorization': 'Bearer ' + mock_session(user_id, aal)}
    if expected == 200:
        assert require_user(auth.HTTPAuthorizationCredentials(scheme='Bearer', credentials=mock_session(user_id, aal))) == user_id
        return
    monkeypatch.setattr(banking_api, 'connect_database', lambda: pytest.fail('Access before MFA'))
    for path in ['/api/v1/banking/connections', f'/api/v1/banking/simplefin/{uuid4()}/accounts']:
        response = client.get(path, headers=headers)
        assert response.status_code == expected


def test_sync_uses_verified_identity_and_returns_safe_counts(client, monkeypatch):
    user_id, household_id, connection_id = uuid4(), uuid4(), uuid4()
    monkeypatch.setenv('SUPABASE_URL', 'http://supabase.test')
    monkeypatch.setenv('SUPABASE_PUBLISHABLE_KEY', 'test-publishable-key')

    token = mock_session(user_id, 'aal1')

    def verify(url, **kwargs):
        assert url == 'http://supabase.test/auth/v1/user'
        assert kwargs['headers']['Authorization'] == f'Bearer {token}'
        return httpx.Response(200, json={'id': str(user_id)})

    monkeypatch.setattr(auth.httpx, 'get', verify)
    monkeypatch.setattr(banking_api, 'connect_database', lambda: DatabaseResult((household_id,)))

    def perform_sync(actual_connection, actual_household, actual_user):
        assert (actual_connection, actual_household, actual_user) == (connection_id, household_id, user_id)
        return {
            'added': 2, 'modified': 1, 'removed': 0,
            'posting': {'created': 2, 'updated': 1},
            'counts': {'imported': 32, 'review': 3, 'transfer_review': 16}, 'ready': True,
            'private_test_value': 'never-return-this',
        }

    monkeypatch.setattr(banking_api, 'sync_transactions', perform_sync)
    response = client.post(
        f'/api/v1/banking/connections/{connection_id}/sync',
        headers={'Authorization': f'Bearer {token}'},
        json={'owner_id': str(uuid4())},
    )
    assert response.status_code == 200
    assert response.json()['review_records'] == 19
    assert response.json()['created_transactions'] == 2
    assert 'never-return-this' not in response.text


def test_cors_accepts_local_frontend(client):
    response = client.options('/api/v1/banking/connections', headers={
        'Origin': 'http://localhost:8081',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'authorization',
    })
    assert response.status_code == 200
    assert response.headers['access-control-allow-origin'] == 'http://localhost:8081'
