from datetime import datetime, timezone

import pytest

from app.simplefin_adapter import account_key, normalize_account, prepare_simplefin, transaction_key


POSTED = int(datetime(2026, 11, 19, tzinfo=timezone.utc).timestamp())


def source(**changes):
    return {'currency': 'USD', 'classification': 'expense', 'record': {
        'id': 't1', 'posted': POSTED, 'amount': '-12.34', 'description': 'Test purchase', 'payee': 'Test shop', **changes,
    }}


def test_expense_uses_exact_cents_and_utc_date():
    prepared, status, _ = prepare_simplefin(source())
    assert status == 'imported'
    assert prepared.amount_cents == 1234
    assert str(prepared.occurred_on) == '2026-11-19'
    assert prepared.kind == 'expense'


def test_confirmed_deposit_becomes_income():
    data = source(amount='1250.10')
    data['classification'] = 'income'
    prepared, _, _ = prepare_simplefin(data)
    assert (prepared.kind, prepared.amount_cents) == ('income', 125010)


@pytest.mark.parametrize(('amount', 'classification', 'status'), [
    ('10.00', None, 'review'), ('-10.00', None, 'review'),
    ('10.00', 'refund', 'review'), ('-10.00', 'transfer', 'transfer_review'),
    ('10.00', 'transfer', 'transfer_review'), ('10.00', 'expense', 'review'),
    ('-10.00', 'income', 'review'), ('0', 'expense', 'review'),
    ('-0.001', 'expense', 'review'), ('NaN', 'expense', 'review'),
])
def test_uncertain_or_invalid_records_stay_out_of_reports(amount, classification, status):
    data = source(amount=amount)
    data['classification'] = classification
    prepared, actual, _ = prepare_simplefin(data)
    assert prepared is None
    assert actual == status


@pytest.mark.parametrize('changes', [{'pending': True}, {'posted': 0}])
def test_pending_is_never_posted(changes):
    assert prepare_simplefin(source(**changes))[1] == 'pending'


@pytest.mark.parametrize('posted', [True, -1, '123', 10**100])
def test_bad_timestamp_is_held(posted):
    assert prepare_simplefin(source(posted=posted))[1] == 'review'


def test_provider_cannot_self_approve_using_optional_fields():
    data = source(extra={'classification': 'income'}, amount='100.00')
    data['classification'] = None
    assert prepare_simplefin(data)[1] == 'review'


def test_account_type_requires_explicit_confirmation():
    account = {'conn_id': 'c', 'id': 'a', 'name': 'Credit card maybe?', 'balance': '10.00', 'currency': 'USD'}
    with pytest.raises(ValueError, match='Confirm'):
        normalize_account(account, None)
    assert normalize_account(account, 'checking').kind == 'checking'
    account['currency'] = 'EUR'
    with pytest.raises(ValueError, match='USD'):
        normalize_account(account, 'checking')


def test_scoped_identities_are_unambiguous():
    first = {'conn_id': 'c:a', 'id': 'b'}
    second = {'conn_id': 'c', 'id': 'a:b'}
    assert account_key(first) != account_key(second)
    assert transaction_key(first, {'id': 't'}) != transaction_key(second, {'id': 't'})
