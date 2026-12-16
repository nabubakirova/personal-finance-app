"""Fetch a complete set of Plaid transaction changes before saving a sync cursor."""

from dataclasses import dataclass, field
from typing import Any

import httpx

from app.plaid_sandbox import PlaidSandboxError, plaid_post


@dataclass
class TransactionChanges:
    added: list[dict[str, Any]]
    modified: list[dict[str, Any]]
    removed: list[dict[str, Any]]
    next_cursor: str
    accounts: list[dict[str, Any]] = field(default_factory=list)


def fetch_transaction_changes(client: httpx.Client, access_token: str, starting_cursor: str) -> TransactionChanges:
    for _ in range(3):
        cursor = starting_cursor
        added = []
        modified = []
        removed = []
        accounts = {}
        try:
            for _ in range(100):
                data = plaid_post(client, '/transactions/sync', {
                    'access_token': access_token, 'cursor': cursor, 'count': 500,
                })
                for field in ('added', 'modified', 'removed'):
                    if not isinstance(data.get(field), list) or not all(isinstance(row, dict) for row in data[field]):
                        raise ValueError('Plaid returned an invalid transaction change list.')
                page_accounts = data.get('accounts', [])
                if isinstance(page_accounts, list):
                    for account in page_accounts:
                        if isinstance(account, dict) and isinstance(account.get('account_id'), str):
                            accounts[account['account_id']] = account
                next_cursor = data.get('next_cursor')
                if not isinstance(next_cursor, str) or not isinstance(data.get('has_more'), bool):
                    raise ValueError('Plaid returned an invalid sync position.')
                added.extend(data['added'])
                modified.extend(data['modified'])
                removed.extend(data['removed'])
                if not data['has_more']:
                    if not next_cursor and (added or modified or removed or starting_cursor):
                        raise ValueError('Plaid returned changes without a usable sync position.')
                    return TransactionChanges(added, modified, removed, next_cursor, list(accounts.values()))
                if not next_cursor or next_cursor == cursor:
                    raise ValueError('Plaid transaction pagination did not advance.')
                cursor = next_cursor
            raise PlaidSandboxError('Transaction sync exceeded its page limit. Please retry.')
        except PlaidSandboxError as error:
            if error.code != 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION':
                raise
            # Restart all pages from the original saved position after a mutation.
    raise PlaidSandboxError('Transaction history kept changing during sync. Please retry shortly.')
