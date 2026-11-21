"""Shared configuration and HTTPS requests for local Plaid Sandbox exercises."""

import os
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv


class PlaidSandboxError(Exception):
    """A safe error message that can be displayed without exposing credentials."""

    def __init__(self, message: str, code: str | None = None):
        super().__init__(message)
        self.code = code


def create_sandbox_client() -> httpx.Client:
    # Read the backend's .env while allowing explicitly set environment variables.
    load_dotenv(Path(__file__).resolve().parents[1] / '.env')
    client_id = os.getenv('PLAID_CLIENT_ID', '').strip()
    secret = os.getenv('PLAID_SECRET', '').strip()
    if os.getenv('PLAID_ENV', '').strip() != 'sandbox':
        raise PlaidSandboxError('Set PLAID_ENV=sandbox in backend/.env.')
    if not client_id or not secret:
        raise PlaidSandboxError('Fill in PLAID_CLIENT_ID and PLAID_SECRET in backend/.env.')

    # Pin these exercises to the Sandbox host and send credentials over HTTPS.
    return httpx.Client(
        base_url='https://sandbox.plaid.com',
        headers={
            'PLAID-CLIENT-ID': client_id,
            'PLAID-SECRET': secret,
            'Plaid-Version': '2020-09-14',
        },
        timeout=30.0,
        follow_redirects=False,
    )


def plaid_post(client: httpx.Client, endpoint: str, payload: dict[str, Any]) -> dict[str, Any]:
    try:
        response = client.post(endpoint, json=payload)
    except httpx.RequestError:
        raise PlaidSandboxError('Could not reach Plaid Sandbox. Check your connection and retry.') from None

    try:
        data = response.json()
        if not isinstance(data, dict):
            raise ValueError('Expected a JSON object.')
    except ValueError:
        raise PlaidSandboxError('Plaid returned an unexpected response. Please retry.') from None

    if not response.is_success:
        code = data.get('error_code')
        # Only these known error codes are needed by the retry logic and messages.
        if code == 'INVALID_API_KEYS':
            raise PlaidSandboxError('Check your client ID and Sandbox secret in backend/.env.', code)
        if code == 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION':
            raise PlaidSandboxError('Transaction history changed while loading. Restarting the preview.', code)
        raise PlaidSandboxError(f'Plaid Sandbox returned HTTP {response.status_code}. Please retry.')

    return data
