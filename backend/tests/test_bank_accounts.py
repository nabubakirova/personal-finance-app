import pytest

from app.bank_accounts import normalize_plaid_account


def account_data(**changes):
    return {
        'account_id': 'sample-account',
        'name': 'Sample Checking',
        'type': 'depository',
        'subtype': 'checking',
        'mask': '1234',
        'balances': {'iso_currency_code': 'USD'},
        **changes,
    }


@pytest.mark.parametrize(('account_type', 'subtype', 'expected'), [
    ('depository', 'checking', 'checking'),
    ('depository', 'savings', 'savings'),
    ('depository', 'money market', 'savings'),
    ('credit', 'credit card', 'credit_card'),
    ('investment', 'ira', 'investment'),
])
def test_provider_accounts_use_app_account_kinds(account_type, subtype, expected):
    result = normalize_plaid_account(account_data(type=account_type, subtype=subtype))
    assert result.kind == expected
    assert result.provider_id == 'sample-account'


@pytest.mark.parametrize('data', [
    account_data(type='loan'),
    account_data(balances={'iso_currency_code': 'EUR'}),
    account_data(balances={'iso_currency_code': None}),
])
def test_unsupported_accounts_are_skipped(data):
    assert normalize_plaid_account(data) is None


@pytest.mark.parametrize('mask', [None, '123', '12345', 'abcd', '１２３４'])
def test_invalid_card_masks_are_not_used_as_last_four(mask):
    result = normalize_plaid_account(account_data(type='credit', mask=mask))
    assert result.last_four is None


@pytest.mark.parametrize('changes', [{'account_id': ''}, {'name': '   '}])
def test_invalid_provider_records_fail_before_saving(changes):
    with pytest.raises(ValueError, match='valid ID or name'):
        normalize_plaid_account(account_data(**changes))


@pytest.mark.parametrize(('current', 'expected'), [(0, 0), (-3.45, -345), (12.34, 1234), (None, None), (12.345, None)])
def test_card_balance_is_saved_as_signed_whole_cents(current, expected):
    normalized = normalize_plaid_account(account_data(
        type='credit', mask=None, balances={'iso_currency_code': 'USD', 'current': current},
    ))
    assert normalized.current_balance_cents == expected
