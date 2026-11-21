"""Mocked edge cases complement the small official live demo."""

import base64

import httpx
import pytest

from app.preview_simplefin import (
    SimplefinDemoError, access_endpoint, cents, demo_claim_url, fetch_accounts, records,
)


ACCESS = 'https://demo:demo-password@beta-bridge.simplefin.org/simplefin'


def token(url):
    return base64.b64encode(url.encode()).decode()


@pytest.mark.parametrize('url', [
    'http://beta-bridge.simplefin.org/simplefin/claim/DEMO-v2-123',
    'https://example.com/simplefin/claim/DEMO-v2-123',
    'https://127.0.0.1/simplefin/claim/DEMO-v2-123',
    'https://beta-bridge.simplefin.org:444/simplefin/claim/DEMO-v2-123',
    'https://beta-bridge.simplefin.org/simplefin/claim/real-user-token',
    'https://beta-bridge.simplefin.org/simplefin/claim/DEMO-v2-123?secret=yes',
    'https://user:password@beta-bridge.simplefin.org/simplefin/claim/DEMO-v2-123',
])
def test_demo_rejects_unapproved_or_real_claim_urls(url):
    with pytest.raises(SimplefinDemoError):
        demo_claim_url(token(url))


def test_valid_demo_token():
    url = 'https://beta-bridge.simplefin.org/simplefin/claim/DEMO-v2-123'
    assert demo_claim_url(token(url)) == url


def test_invalid_base64():
    with pytest.raises(SimplefinDemoError):
        demo_claim_url('not base64!')


@pytest.mark.parametrize(('value', 'expected'), [('12.34', 1234), ('-12.34', -1234), ('0', 0)])
def test_exact_cents_and_opposite_provider_signs(value, expected):
    assert cents(value) == expected


@pytest.mark.parametrize('value', ['NaN', 'Infinity', '0.001', '9007199254740992', 1.2, None])
def test_invalid_amounts(value):
    with pytest.raises(SimplefinDemoError):
        cents(value)


def test_basic_auth_and_filters_are_sent_without_url_credentials():
    def handler(request):
        assert request.url.username == ''
        assert request.headers['authorization'].startswith('Basic ')
        assert dict(request.url.params) == {'version': '2', 'pending': '1', 'start-date': '123'}
        return httpx.Response(200, json={'accounts': [], 'connections': [], 'errlist': []})
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        fetch_accounts(client, ACCESS, pending=1, **{'start-date': 123})


@pytest.mark.parametrize('status', [302, 402, 403, 429, 500])
def test_http_errors_and_redirects_do_not_expose_secrets(status):
    def handler(request):
        return httpx.Response(status, text=ACCESS, headers={'Location': 'https://example.com'})
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(SimplefinDemoError) as error:
            fetch_accounts(client, ACCESS)
    assert str(status) in str(error.value)
    assert 'demo-password' not in str(error.value)


def test_partial_provider_errors_are_preserved_even_with_http_200():
    data = {'accounts': [], 'connections': [], 'errlist': [{'code': 'act.missingdata', 'msg': 'Incomplete'}]}
    with httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, json=data))) as client:
        assert fetch_accounts(client, ACCESS)['errlist'] == data['errlist']


@pytest.mark.parametrize('data', [{}, [], {'accounts': [None], 'connections': [], 'errlist': []}])
def test_malformed_response(data):
    with httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, json=data))) as client:
        with pytest.raises(SimplefinDemoError):
            fetch_accounts(client, ACCESS)


def test_transaction_identity_includes_connection_and_account():
    row = {'id': 'same-id', 'amount': '-1.25'}
    data = {'accounts': [
        {'conn_id': 'c1', 'id': 'a1', 'transactions': [row]},
        {'conn_id': 'c1', 'id': 'a2', 'transactions': [row]},
        {'conn_id': 'c2', 'id': 'a1', 'transactions': [row]},
    ]}
    assert len(records(data)) == 3
    data['accounts'][0]['transactions'] = [row, row]
    with pytest.raises(SimplefinDemoError, match='Duplicate'):
        records(data)


def test_missing_optional_transactions_is_valid():
    assert records({'accounts': [{'conn_id': 'c', 'id': 'a'}]}) == {}


def test_access_url_requires_credentials():
    with pytest.raises(SimplefinDemoError):
        access_endpoint('https://beta-bridge.simplefin.org/simplefin')


def test_network_failure_is_sanitized():
    def handler(request):
        raise httpx.ConnectError(ACCESS, request=request)
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(SimplefinDemoError) as error:
            fetch_accounts(client, ACCESS)
    assert 'demo-password' not in str(error.value)
