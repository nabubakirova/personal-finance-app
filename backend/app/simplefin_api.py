"""Authenticated routes for the official SimpleFIN demo only."""

from typing import Annotated, Literal
from uuid import UUID

from cryptography.fernet import InvalidToken
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, SecretStr
import psycopg

from app.auth import require_user
from app.preview_simplefin import SimplefinDemoError
from app import simplefin_service as service


router = APIRouter(prefix='/api/v1/banking/simplefin', tags=['SimpleFIN Demo'])
User = Annotated[UUID, Depends(require_user)]


class Setup(BaseModel):
    household_id: UUID
    setup_token: SecretStr | None = Field(default=None, max_length=4096)


class Link(BaseModel):
    provider_key: str = Field(min_length=1, max_length=2048)
    kind: Literal['checking', 'savings', 'credit_card', 'investment']
    account_id: UUID | None = None


class Review(BaseModel):
    key: str = Field(min_length=1, max_length=4096)
    revision: str = Field(pattern='^[a-f0-9]{64}$')
    classification: Literal['income', 'expense', 'refund', 'transfer', 'unreviewed']


def perform(action, *args):
    try:
        return action(*args)
    except service.SimplefinActionError as error:
        raise HTTPException(400, detail=str(error)) from None
    except SimplefinDemoError:
        raise HTTPException(502, detail='The official demo could not complete. Retry later or use a fresh demo token.') from None
    except (psycopg.Error, ValueError, KeyError, TypeError, InvalidToken, UnicodeError):
        raise HTTPException(503, detail='SimpleFIN is temporarily unavailable. Check the local service and try again.') from None


@router.post('/connect')
def connect(body: Setup, user_id: User):
    return perform(service.connect_demo, body.household_id, user_id,
                   body.setup_token.get_secret_value() if body.setup_token else None)


@router.get('/{connection_id}/accounts')
def accounts(connection_id: UUID, user_id: User):
    return perform(service.accounts, connection_id, user_id)


@router.post('/{connection_id}/link')
def link(connection_id: UUID, body: Link, user_id: User):
    return perform(service.link_account, connection_id, user_id, body.provider_key, body.kind, body.account_id)


@router.post('/{connection_id}/sync')
def sync(connection_id: UUID, user_id: User):
    return perform(service.sync_demo, connection_id, user_id)


@router.get('/{connection_id}/review')
def review(connection_id: UUID, user_id: User):
    return perform(service.review_records, connection_id, user_id)


@router.post('/{connection_id}/review')
def classify(connection_id: UUID, body: Review, user_id: User):
    return perform(service.classify, connection_id, user_id, body.key, body.revision, body.classification)
