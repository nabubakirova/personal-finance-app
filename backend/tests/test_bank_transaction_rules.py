from datetime import date

import pytest

from app.bank_transaction_rules import prepare_transaction


def bank_record(**changes):
    return {
        'amount': 12.34,
        'date': '2026-11-19',
        'pending': False,
        'iso_currency_code': 'USD',
        'merchant_name': 'Test Market',
        'personal_finance_category': {'primary': 'FOOD_AND_DRINK', 'detailed': 'FOOD_AND_DRINK_GROCERIES'},
        **changes,
    }


def test_purchase_maps_exact_cents_date_and_category():
    prepared, status, reason = prepare_transaction(bank_record())
    assert status == 'imported'
    assert prepared.amount_cents == 1234
    assert prepared.kind == 'expense'
    assert prepared.occurred_on == date(2026, 11, 19)
    assert prepared.category_name == 'Groceries'
    assert prepared.merchant_name == 'Test Market'


def test_income_reverses_provider_sign():
    prepared, status, reason = prepare_transaction(bank_record(amount=-123.45, personal_finance_category={'primary': 'INCOME'}))
    assert prepared.kind == 'income'
    assert prepared.amount_cents == 12345


@pytest.mark.parametrize(('changes', 'expected_status'), [
    ({'pending': True}, 'pending'),
    ({'personal_finance_category': {'primary': 'TRANSFER_IN'}}, 'transfer_review'),
    ({'personal_finance_category': {'primary': 'TRANSFER_OUT'}}, 'transfer_review'),
    ({'personal_finance_category': {'primary': 'LOAN_PAYMENTS'}}, 'transfer_review'),
    ({'amount': -12.34}, 'review'),
    ({'personal_finance_category': None}, 'review'),
    ({'iso_currency_code': 'EUR'}, 'unsupported'),
    ({'iso_currency_code': None}, 'unsupported'),
    ({'amount': 0}, 'review'),
    ({'amount': 'NaN'}, 'review'),
    ({'amount': 'Infinity'}, 'review'),
    ({'amount': 1.005}, 'review'),
    ({'date': '2026-02-30'}, 'review'),
    ({'amount': 12.34, 'personal_finance_category': {'primary': 'INCOME'}}, 'review'),
])
def test_records_needing_other_handling_are_not_reported(changes, expected_status):
    prepared, status, reason = prepare_transaction(bank_record(**changes))
    assert prepared is None
    assert status == expected_status
    assert reason


def test_whole_cent_decimal_is_not_rounded_through_a_float():
    prepared, status, reason = prepare_transaction(bank_record(amount='0.29'))
    assert prepared.amount_cents == 29
