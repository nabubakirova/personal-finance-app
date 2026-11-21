"""Preview simulated accounts and transactions with python -m app.preview_plaid."""

import time
from typing import Any

import httpx

from app.plaid_sandbox import PlaidSandboxError, create_sandbox_client, plaid_post


def load_preview_transactions(client: httpx.Client, access_token: str) -> list[dict[str, Any]]:
    # A newly created Sandbox connection may need a short time to prepare its history.
    for attempt in range(12):
        cursor = ''
        transactions: dict[str, dict[str, Any]] = {}
        try:
            for _ in range(100):
                data = plaid_post(client, '/transactions/sync', {
                    'access_token': access_token, 'cursor': cursor, 'count': 500,
                })
                for transaction in data['added'] + data['modified']:
                    transactions[transaction['transaction_id']] = transaction
                for transaction in data['removed']:
                    transactions.pop(transaction['transaction_id'], None)
                cursor = data['next_cursor']
                if not data['has_more']:
                    break
            else:
                raise PlaidSandboxError('The preview exceeded its transaction page limit.')

            if transactions:
                return sorted(transactions.values(), key=lambda row: row['date'], reverse=True)
        except PlaidSandboxError as error:
            if error.code != 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION':
                raise
            # Discard the partial result and restart from the original empty cursor.

        if attempt < 11:
            print('Waiting for Sandbox transaction history…')
            time.sleep(2)

    raise PlaidSandboxError('Sandbox history is still preparing. Please run this preview again shortly.')


def preview(client: httpx.Client) -> None:
    # Create a temporary connection to First Platypus Bank using Plaid's test user.
    created = plaid_post(client, '/sandbox/public_token/create', {
        'institution_id': 'ins_109508',
        'initial_products': ['transactions'],
        'options': {'override_username': 'user_good', 'override_password': 'pass_good'},
    })
    exchanged = plaid_post(client, '/item/public_token/exchange', {
        'public_token': created['public_token'],
    })
    access_token = exchanged['access_token']

    try:
        accounts = plaid_post(client, '/accounts/get', {'access_token': access_token})['accounts']
        print(f'Sample accounts received: {len(accounts)}')
        for account in accounts:
            print(f"  {account['name']} ({account['type']})")

        transactions = load_preview_transactions(client, access_token)
        print(f'Sample transactions received: {len(transactions)}')
        print('Five most recent sample transactions:')
        for transaction in transactions[:5]:
            currency = transaction.get('iso_currency_code') or transaction.get('unofficial_currency_code') or 'unknown currency'
            print(f"  {transaction['date']} | {transaction['name']} | {transaction['amount']:.2f} {currency}")
        print('Plaid amounts: positive means money out, negative means money in.')
    finally:
        # Tokens stay in memory. Remove the temporary connection after this exercise.
        try:
            plaid_post(client, '/item/remove', {'access_token': access_token})
        except PlaidSandboxError:
            raise PlaidSandboxError(
                'Could not remove the temporary Sandbox connection. '
                'Review the test connection in your Plaid Dashboard.'
            ) from None
        print('Temporary Sandbox connection removed.')


def main() -> int:
    try:
        with create_sandbox_client() as client:
            preview(client)
    except PlaidSandboxError as error:
        print(error)
        return 1
    except (KeyError, TypeError, ValueError):
        print('The Sandbox response was incomplete. Please retry the preview.')
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
