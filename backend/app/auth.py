"""Verify browser login tokens with Supabase before accessing banking data."""

import os
from typing import Annotated
from uuid import UUID

import httpx
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

bearer = HTTPBearer(auto_error=False)


def require_user(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]) -> UUID:
    if not credentials:
        raise HTTPException(status_code=401, detail='Sign in to access your bank connections.', headers={'WWW-Authenticate': 'Bearer'})
    url = os.getenv('SUPABASE_URL', '').strip().rstrip('/')
    key = os.getenv('SUPABASE_PUBLISHABLE_KEY', '').strip()
    if not url or not key:
        raise HTTPException(status_code=503, detail='Sign-in verification is temporarily unavailable.')
    try:
        response = httpx.get(
            f'{url}/auth/v1/user',
            headers={'apikey': key, 'Authorization': f'Bearer {credentials.credentials}'},
            timeout=10.0, follow_redirects=False,
        )
    except httpx.RequestError:
        raise HTTPException(status_code=503, detail='Sign-in verification is temporarily unavailable.') from None
    if response.status_code in (401, 403):
        raise HTTPException(status_code=401, detail='Your session expired. Please sign in again.', headers={'WWW-Authenticate': 'Bearer'})
    if not response.is_success:
        raise HTTPException(status_code=503, detail='Sign-in verification is temporarily unavailable.')
    try:
        return UUID(response.json()['id'])
    except (ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(status_code=401, detail='Please sign in again.') from None
