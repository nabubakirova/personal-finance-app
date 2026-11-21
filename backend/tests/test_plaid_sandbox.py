import httpx
import pytest

from app import preview_plaid
from app.plaid_sandbox import PlaidSandboxError, plaid_post


def transaction(identifier, date='2026-11-19'):
    return {'transaction_id': identifier, 'date': date, 'name': 'Test store', 'amount': 12.34}


def test_preview_applies_all_pages_and_transaction_changes(monkeypatch):
    responses = iter([
        {'added': [transaction('a'), transaction('b')], 'modified': [], 'removed': [], 'next_cursor': 'first', 'has_more': True},
        {'added': [], 'modified': [transaction('a', '2026-11-18')], 'removed': [{'transaction_id': 'b'}], 'next_cursor': 'last', 'has_more': False},
    ])
    cursors = []

    def post(client, endpoint, payload):
        cursors.append(payload['cursor'])
        return next(responses)

    monkeypatch.setattr(preview_plaid, 'plaid_post', post)
    assert preview_plaid.load_preview_transactions(None, 'test-token') == [transaction('a', '2026-11-18')]
    assert cursors == ['', 'first']


def test_pagination_mutation_discards_partial_history(monkeypatch):
    cursors = []

    def post(client, endpoint, payload):
        cursors.append(payload['cursor'])
        if len(cursors) == 1:
            return {'added': [transaction('discarded')], 'modified': [], 'removed': [], 'next_cursor': 'partial', 'has_more': True}
        if len(cursors) == 2:
            raise PlaidSandboxError('Retry', 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION')
        return {'added': [transaction('fresh')], 'modified': [], 'removed': [], 'next_cursor': 'done', 'has_more': False}

    monkeypatch.setattr(preview_plaid, 'plaid_post', post)
    monkeypatch.setattr(preview_plaid.time, 'sleep', lambda seconds: None)
    assert preview_plaid.load_preview_transactions(None, 'test-token') == [transaction('fresh')]
    assert cursors == ['', 'partial', '']


def test_preview_waits_for_initial_history(monkeypatch):
    responses = iter([
        {'added': [], 'modified': [], 'removed': [], 'next_cursor': '', 'has_more': False},
        {'added': [transaction('ready')], 'modified': [], 'removed': [], 'next_cursor': 'ready', 'has_more': False},
    ])
    monkeypatch.setattr(preview_plaid, 'plaid_post', lambda *args: next(responses))
    monkeypatch.setattr(preview_plaid.time, 'sleep', lambda seconds: None)
    assert preview_plaid.load_preview_transactions(None, 'test-token') == [transaction('ready')]


def test_preview_removes_connection_when_account_loading_fails(monkeypatch):
    endpoints = []

    def post(client, endpoint, payload):
        endpoints.append(endpoint)
        if endpoint == '/sandbox/public_token/create':
            return {'public_token': 'test-public-token'}
        if endpoint == '/item/public_token/exchange':
            return {'access_token': 'test-access-token'}
        if endpoint == '/accounts/get':
            raise PlaidSandboxError('Simulated network failure')
        assert endpoint == '/item/remove'
        return {}

    monkeypatch.setattr(preview_plaid, 'plaid_post', post)
    with pytest.raises(PlaidSandboxError, match='Simulated network failure'):
        preview_plaid.preview(None)
    assert endpoints[-1] == '/item/remove'


def test_api_error_keeps_raw_response_private():
    transport = httpx.MockTransport(lambda request: httpx.Response(
        400, json={'error_code': 'INVALID_API_KEYS', 'error_message': 'sensitive-test-value'},
    ))
    with httpx.Client(transport=transport, base_url='https://sandbox.plaid.com') as client:
        with pytest.raises(PlaidSandboxError) as result:
            plaid_post(client, '/institutions/get_by_id', {})
    assert 'sensitive-test-value' not in str(result.value)
    assert result.value.code == 'INVALID_API_KEYS'
