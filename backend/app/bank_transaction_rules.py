"""Translate eligible Plaid records into the app's income and expense model."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Any


EXPENSE_CATEGORIES = {
    'BANK_FEES': 'Bills',
    'ENTERTAINMENT': 'Entertainment',
    'FOOD_AND_DRINK': 'Dining',
    'GENERAL_MERCHANDISE': 'Shopping',
    'GENERAL_SERVICES': 'Other',
    'GOVERNMENT_AND_NON_PROFIT': 'Other',
    'HOME_IMPROVEMENT': 'Home & Maintenance',
    'MEDICAL': 'Healthcare',
    'PERSONAL_CARE': 'Personal Care',
    'RENT_AND_UTILITIES': 'Bills',
    'TRANSPORTATION': 'Transport',
    'TRAVEL': 'Travel',
}


@dataclass(frozen=True)
class ReportableTransaction:
    kind: str
    amount_cents: int
    occurred_on: date
    category_name: str
    merchant_name: str | None


def prepare_transaction(record: dict[str, Any]) -> tuple[ReportableTransaction | None, str, str]:
    if record.get('pending') is True:
        return None, 'pending', 'Pending transaction'
    category = record.get('personal_finance_category') or {}
    if not isinstance(category, dict):
        return None, 'review', 'Missing finance category'
    primary = category.get('primary')
    if primary in ('TRANSFER_IN', 'TRANSFER_OUT', 'LOAN_PAYMENTS'):
        return None, 'transfer_review', 'Transfer or payment'
    if record.get('iso_currency_code') != 'USD':
        return None, 'unsupported', 'Currency is not USD'

    # Decimal avoids introducing floating-point rounding into whole-cent amounts.
    try:
        signed_cents = Decimal(str(record['amount'])) * 100
        if not signed_cents.is_finite() or signed_cents != signed_cents.to_integral_value():
            raise ValueError('Amount does not represent whole cents.')
        if not 0 < abs(signed_cents) <= 9007199254740991:
            raise ValueError('Amount is outside the app reporting range.')
        raw_date = record['date']
        if not isinstance(raw_date, str) or len(raw_date) != 10:
            raise ValueError('Invalid date.')
        occurred_on = date.fromisoformat(raw_date)
    except (InvalidOperation, ValueError, KeyError, TypeError):
        return None, 'review', 'Invalid amount or date'

    if signed_cents < 0:
        if primary != 'INCOME':
            return None, 'review', 'Refund or unclassified inflow'
        kind = 'income'
        category_name = 'Income'
    else:
        if not isinstance(primary, str) or primary not in EXPENSE_CATEGORIES:
            return None, 'review', 'Unclassified outflow'
        kind = 'expense'
        category_name = EXPENSE_CATEGORIES[primary]
        if category.get('detailed') == 'FOOD_AND_DRINK_GROCERIES':
            category_name = 'Groceries'

    merchant = record.get('merchant_name') or record.get('name')
    merchant_name = merchant.strip() if isinstance(merchant, str) and merchant.strip() else None
    return ReportableTransaction(kind, int(abs(signed_cents)), occurred_on, category_name, merchant_name), 'imported', ''
