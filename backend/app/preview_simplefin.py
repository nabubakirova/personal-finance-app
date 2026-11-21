"""Read the official SimpleFIN demo without changing household data.

Run from backend/: python -m app.preview_simplefin
The demo credentials remain in memory and are never printed or saved.
"""

import base64
import binascii
from collections import Counter
from decimal import Decimal, InvalidOperation
import json
import re
from urllib.parse import unquote, urlsplit, urlunsplit

import httpx


GUIDE = 'https://beta-bridge.simplefin.org/info/developers'
HOSTS = {'beta-bridge.simplefin.org', 'bridge.simplefin.org'}


class SimplefinDemoError(ValueError):
    """A safe error that excludes credentials and provider response bodies."""


def checked_url(value: str):
    try:
        url = urlsplit(value)
        if (url.scheme != 'https' or url.hostname not in HOSTS
                or url.port not in (None, 443) or url.query or url.fragment):
            raise ValueError
        return url
    except ValueError:
        raise SimplefinDemoError('Demo URL is not an approved HTTPS endpoint.') from None


def demo_claim_url(token: str) -> str:
    try:
        value = base64.b64decode(token, validate=True).decode('ascii')
    except (ValueError, UnicodeError, binascii.Error):
        raise SimplefinDemoError('Invalid demo Setup Token.') from None
    url = checked_url(value)
    if url.username or url.password or not re.fullmatch(r'/simplefin/claim/DEMO-v2-[A-Za-z0-9]+', url.path):
        raise SimplefinDemoError('Only official v2 demo Setup Tokens are accepted.')
    return value


def access_endpoint(value: str):
    url = checked_url(value)
    if not url.username or not url.password or url.path.rstrip('/') != '/simplefin':
        raise SimplefinDemoError('Invalid demo Access URL.')
    endpoint = urlunsplit(('https', url.hostname, '/simplefin/accounts', '', ''))
    return endpoint, httpx.BasicAuth(unquote(url.username), unquote(url.password))


def request(client, method, url, **kwargs):
    try:
        response = client.request(method, url, **kwargs)
    except httpx.HTTPError:
        raise SimplefinDemoError('SimpleFIN network request failed; credentials were withheld.') from None
    if response.status_code != 200:
        raise SimplefinDemoError(f'SimpleFIN returned HTTP {response.status_code}; response body withheld.')
    return response


def fetch_accounts(client, access_url, **filters):
    endpoint, auth = access_endpoint(access_url)
    response = request(client, 'GET', endpoint, auth=auth, params={'version': '2', **filters})
    try:
        data = response.json()
        if (not isinstance(data, dict) or not isinstance(data.get('accounts'), list)
                or not isinstance(data.get('errlist'), list)
                or not isinstance(data.get('connections'), list)):
            raise ValueError
        if not all(isinstance(row, dict) for key in ('accounts', 'errlist', 'connections') for row in data[key]):
            raise ValueError
    except ValueError:
        raise SimplefinDemoError('SimpleFIN returned an invalid v2 account response.') from None
    return data


def cents(value):
    # Decimal preserves cents exactly; signed amounts are NOT yet income/expense labels.
    try:
        if not isinstance(value, str):
            raise ValueError
        amount = Decimal(value) * 100
        if not amount.is_finite() or amount != amount.to_integral_value() or abs(amount) > 2**53 - 1:
            raise ValueError
        return int(amount)
    except (ValueError, InvalidOperation):
        raise SimplefinDemoError('Invalid or unsupported monetary amount.') from None


def records(data):
    result = {}
    for account in data['accounts']:
        # SimpleFIN transaction IDs are scoped to an account, not globally unique.
        scope = (account['conn_id'], account['id'])
        for transaction in account.get('transactions', []):
            key = (*scope, transaction['id'])
            if key in result:
                raise SimplefinDemoError('Duplicate transaction identity in one response.')
            cents(transaction['amount'])
            result[key] = transaction
    return result


def main():
    with httpx.Client(timeout=45, follow_redirects=False) as client:
        page = request(client, 'GET', GUIDE).text
        claim = None
        for token in re.findall(r'[A-Za-z0-9+/]{60,}={0,2}', page):
            try:
                claim = demo_claim_url(token)
                break
            except SimplefinDemoError:
                continue
        if claim is None:
            raise SimplefinDemoError('No fresh official demo token found in the developer guide.')
        access = request(client, 'POST', claim, content=b'').text.strip()
        first = fetch_accounts(client, access)
        second = fetch_accounts(client, access)
        initial = records(first)
        repeated = records(second)
        accounts = first['accounts']
        for account in accounts:
            cents(account['balance'])
        posted = [row['posted'] for row in initial.values() if row.get('posted', 0) > 0]
        filtered = fetch_accounts(client, access, **{'start-date': min(posted), 'end-date': max(posted)}) if posted else None
        outside = fetch_accounts(client, access, **{'start-date': max(posted) + 1, 'end-date': max(posted) + 86400}) if posted else None
        pending = fetch_accounts(client, access, pending=1)
        balances = fetch_accounts(client, access, **{'balances-only': 1})
        report = {
            'connections': len(first['connections']),
            'accounts': len(accounts),
            'currencies': dict(Counter(a.get('currency') for a in accounts)),
            'transactions': len(initial),
            'repeat_identical': initial == repeated,
            'new_identities_on_repeat': len(set(repeated) - set(initial)),
            'negative_amounts': sum(cents(t['amount']) < 0 for t in initial.values()),
            'positive_amounts': sum(cents(t['amount']) > 0 for t in initial.values()),
            'account_field_names': sorted({k for a in accounts for k in a}),
            'transaction_field_names': sorted({k for t in initial.values() for k in t}),
            'date_filter_respected': all(min(posted) <= t['posted'] < max(posted) for t in records(filtered).values()) if filtered else None,
            'date_filtered_transactions': len(records(filtered)) if filtered else None,
            'outside_date_range_transactions': len(records(outside)) if outside else None,
            'pending_request_transactions': len(records(pending)),
            'pending_records': sum(t.get('pending', False) is True for t in records(pending).values()),
            'balances_only_transactions': len(records(balances)),
            'provider_error_codes': [[e.get('code', 'unknown') for e in d['errlist']] for d in (first, second, pending, balances, *([filtered, outside] if filtered else []))],
        }
        print(json.dumps(report, indent=2))


if __name__ == '__main__':
    try:
        main()
    except (SimplefinDemoError, KeyError, TypeError):
        # Avoid tracebacks, which can include authenticated URLs from HTTP clients.
        print('SimpleFIN demo could not complete. Check network access and the official demo service; credentials withheld.')
        raise SystemExit(1) from None
