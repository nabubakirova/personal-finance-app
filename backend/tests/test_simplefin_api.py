from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.auth import require_user
from app.main import app
from app import simplefin_service as service
from app.preview_simplefin import SimplefinDemoError


@pytest.fixture
def client():
    with TestClient(app) as client:
        yield client
    app.dependency_overrides.clear()


@pytest.mark.parametrize(('method', 'path'), [
    ('POST', '/connect'), ('GET', f'/{uuid4()}/accounts'), ('POST', f'/{uuid4()}/link'),
    ('POST', f'/{uuid4()}/sync'), ('GET', f'/{uuid4()}/review'), ('POST', f'/{uuid4()}/review'),
])
def test_all_simplefin_actions_require_authentication(client, method, path):
    assert client.request(method, '/api/v1/banking/simplefin' + path).status_code == 401


def test_connect_uses_verified_owner_and_does_not_return_credentials(client, monkeypatch):
    owner, household, connection = uuid4(), uuid4(), uuid4()
    app.dependency_overrides[require_user] = lambda: owner

    def connect(actual_household, actual_owner, token):
        assert (actual_household, actual_owner, token) == (household, owner, 'demo-token')
        return {'connection_id': connection, 'reused': False}

    monkeypatch.setattr(service, 'connect_demo', connect)
    response = client.post('/api/v1/banking/simplefin/connect', json={
        'household_id': str(household), 'owner_id': str(uuid4()), 'setup_token': 'demo-token',
    })
    assert response.status_code == 200
    assert response.json() == {'connection_id': str(connection), 'reused': False}
    assert 'demo-token' not in response.text


def test_oversized_token_is_not_echoed_by_validation(client):
    app.dependency_overrides[require_user] = uuid4
    response = client.post('/api/v1/banking/simplefin/connect', json={'household_id': str(uuid4()), 'setup_token': 'private-secret-' * 500})
    assert response.status_code == 422
    assert 'private-secret' not in response.text


@pytest.mark.parametrize('error', [SimplefinDemoError('sensitive-test-token'), ValueError('sensitive-test-token')])
def test_provider_and_internal_errors_are_sanitized(client, monkeypatch, error):
    app.dependency_overrides[require_user] = uuid4
    def fail(*args):
        raise error
    monkeypatch.setattr(service, 'connect_demo', fail)
    response = client.post('/api/v1/banking/simplefin/connect', json={'household_id': str(uuid4())})
    assert response.status_code in (502, 503)
    assert 'sensitive-test-token' not in response.text


def test_review_uses_verified_owner_and_checks_request_schema(client, monkeypatch):
    owner, connection = uuid4(), uuid4()
    app.dependency_overrides[require_user] = lambda: owner
    def classify(actual_connection, actual_owner, key, version, kind):
        assert (actual_connection, actual_owner, key, version, kind) == (connection, owner, 'key', 'a' * 64, 'expense')
        return {'status': 'imported', 'message': 'Added to reports.'}
    monkeypatch.setattr(service, 'classify', classify)
    path = f'/api/v1/banking/simplefin/{connection}/review'
    assert client.post(path, json={'key': 'key', 'revision': 'a' * 64, 'classification': 'expense', 'owner_id': str(uuid4())}).status_code == 200
    assert client.post(path, json={'key': 'key', 'revision': 'a' * 64, 'classification': 'arbitrary'}).status_code == 422
