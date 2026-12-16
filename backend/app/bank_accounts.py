"""Convert provider accounts into the account kinds used by Our Finance."""

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID

import psycopg


@dataclass(frozen=True)
class BankAccount:
    provider_id: str
    name: str
    kind: str
    last_four: str | None
    current_balance_cents: int | None = None


def normalize_plaid_account(account: dict[str, Any]) -> BankAccount | None:
    # Our current reports use USD. Preserve that currency boundary during import.
    balances = account.get('balances') or {}
    if not isinstance(balances, dict) or balances.get('iso_currency_code') != 'USD':
        return None

    account_type = account.get('type')
    if account_type == 'depository':
        kind = 'checking' if account.get('subtype') == 'checking' else 'savings'
    elif account_type == 'credit':
        kind = 'credit_card'
    elif account_type == 'investment':
        kind = 'investment'
    else:
        # The app's account model does not yet have a loan kind.
        return None

    provider_id = account.get('account_id')
    name = account.get('name')
    if not isinstance(provider_id, str) or not provider_id.strip() or not isinstance(name, str) or not name.strip():
        raise ValueError('Plaid returned an account without a valid ID or name.')
    mask = account.get('mask')
    last_four = mask if isinstance(mask, str) and len(mask) == 4 and mask.isascii() and mask.isdigit() else None
    cents = card_balance_cents(balances.get('current')) if kind == 'credit_card' else None
    return BankAccount(provider_id=provider_id, name=name.strip(), kind=kind,
                       last_four=last_four, current_balance_cents=cents)


def card_balance_cents(amount: Any) -> int | None:
    try:
        cents = Decimal(str(amount)) * 100
        if cents.is_finite() and abs(cents) <= (2**53 - 1) and cents == cents.to_integral_value():
            return int(cents)
    except (InvalidOperation, ValueError):
        pass
    return None


def save_card_snapshot(database: psycopg.Connection, account_id: UUID, account: BankAccount) -> None:
    database.execute(
        """insert into public.credit_cards (account_id, last_four, current_balance_cents, balance_synced_at)
           select id, %s, %s, now() from public.accounts where id = %s and kind = 'credit_card'
           on conflict (account_id) do update set
             last_four = coalesce(excluded.last_four, credit_cards.last_four),
             current_balance_cents = excluded.current_balance_cents,
             balance_synced_at = excluded.balance_synced_at""",
        (account.last_four, account.current_balance_cents, account_id),
    )
