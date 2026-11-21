"""Normalize SimpleFIN data without guessing account types or money categories."""

import json
from datetime import datetime, timezone

from app.bank_accounts import BankAccount
from app.bank_transaction_rules import ReportableTransaction
from app.preview_simplefin import SimplefinDemoError, cents


def identifier(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError('SimpleFIN record is missing a valid identifier.')
    return value


def account_key(account):
    # Account IDs are unique within a provider connection, not across institutions.
    return json.dumps([identifier(account.get('conn_id')), identifier(account.get('id'))], separators=(',', ':'))


def transaction_key(account, transaction):
    return json.dumps([identifier(account.get('conn_id')), identifier(account.get('id')),
                       identifier(transaction.get('id'))], separators=(',', ':'))


def normalize_account(account, kind):
    # SimpleFIN does not guarantee a checking/savings/card type field.
    # The caller must supply a type confirmed by the owner; never infer from names.
    if account.get('currency') != 'USD':
        raise ValueError('Only USD accounts are supported by current reports.')
    if kind not in {'checking', 'savings', 'credit_card', 'investment'}:
        raise ValueError('Confirm a supported account type before importing.')
    name = identifier(account.get('name')).strip()
    cents(account.get('balance'))
    return BankAccount(account_key(account), name, kind, None)


def posted_timestamp(transaction):
    value = transaction.get('posted')
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise ValueError('SimpleFIN record has no valid posted timestamp.')
    try:
        datetime.fromtimestamp(value, timezone.utc)
    except (ValueError, OSError, OverflowError):
        raise ValueError('SimpleFIN posted timestamp is outside the supported range.') from None
    return value


def prepare_simplefin(source):
    """Classifications come from a trusted reviewer, never provider extra fields.

    A positive amount may be salary, a refund or a transfer. A negative amount
    may be a purchase or a card payment. Hold both directions unless confirmed.
    """
    row = source['record']
    if source.get('currency') != 'USD':
        return None, 'unsupported', 'Currency is not USD'
    if row.get('pending') is True or row.get('posted') == 0:
        return None, 'pending', 'Pending transaction'
    try:
        amount = cents(row.get('amount'))
        occurred_on = datetime.fromtimestamp(posted_timestamp(row), timezone.utc).date()
        if not amount:
            raise ValueError
    except (SimplefinDemoError, ValueError):
        return None, 'review', 'Invalid amount or date'
    decision = source.get('classification')
    if decision == 'transfer':
        return None, 'transfer_review', 'Transfer or card payment'
    if decision == 'refund':
        return None, 'review', 'Refund requires reconciliation'
    if decision not in {'income', 'expense'}:
        return None, 'review', 'Confirm income, purchase, refund or transfer'
    if (decision == 'income' and amount < 0) or (decision == 'expense' and amount > 0):
        return None, 'review', 'Classification conflicts with the amount sign'
    # Keep the original description for review. Do not manufacture merchant names
    # from bank descriptions or guess expense categories from optional metadata.
    merchant = row.get('payee')
    merchant = merchant.strip() if isinstance(merchant, str) and merchant.strip() else None
    category = 'Income' if decision == 'income' else 'Other'
    return ReportableTransaction(decision, abs(amount), occurred_on, category, merchant), 'imported', ''
