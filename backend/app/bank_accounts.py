"""Convert provider accounts into the account kinds used by Our Finance."""

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class BankAccount:
    provider_id: str
    name: str
    kind: str
    last_four: str | None


def normalize_plaid_account(account: dict[str, Any]) -> BankAccount | None:
    # Our current reports use USD. Preserve that currency boundary during import.
    balances = account.get('balances') or {}
    if balances.get('iso_currency_code') != 'USD':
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
    return BankAccount(provider_id=provider_id, name=name.strip(), kind=kind, last_four=last_four)
