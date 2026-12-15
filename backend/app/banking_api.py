"""Authenticated banking endpoints for the web dashboard."""

from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

import psycopg
from cryptography.fernet import InvalidToken
from fastapi import APIRouter, Depends, HTTPException
from psycopg.rows import dict_row
from pydantic import BaseModel, Field

from app.auth import require_user
from app.card_payment_status import load_statuses, verify_payment
from app.database import connect_database
from app.plaid_sandbox import PlaidSandboxError
from app.sync_plaid_transactions import sync_transactions

router = APIRouter(prefix='/api/v1/banking', tags=['Banking'])
SignedInUser = Annotated[UUID, Depends(require_user)]


class BankingConnection(BaseModel):
    id: UUID
    household_id: UUID
    provider: str
    environment: str
    institution_name: str
    created_at: datetime
    account_count: int
    imported_count: int
    review_count: int


class SyncResult(BaseModel):
    new_records: int
    modified_records: int
    removed_records: int
    created_transactions: int
    updated_transactions: int
    imported_records: int
    review_records: int
    pending_records: int
    ready: bool


@router.get('/connections', response_model=list[BankingConnection])
def list_connections(user_id: SignedInUser):
    try:
        with connect_database() as database, database.cursor(row_factory=dict_row) as cursor:
            cursor.execute(
                '''select connection.id, connection.household_id, connection.provider,
                          connection.environment, connection.institution_name, connection.created_at,
                          (select count(*) from public.bank_account_links as link
                           where link.connection_id = connection.id) as account_count,
                          (select count(*) from private.bank_transaction_imports as record
                           where record.connection_id = connection.id and record.status = 'imported') as imported_count,
                          (select count(*) from private.bank_transaction_imports as record
                           where record.connection_id = connection.id
                             and record.status in ('review', 'transfer_review', 'unsupported')
                             and not (connection.provider = 'simplefin'
                               and coalesce(record.source_data->>'classification', '') = 'transfer')) as review_count
                   from public.banking_connections as connection
                   where connection.owner_profile_id = %s
                   order by connection.created_at, connection.id''',
                (user_id,),
            )
            return cursor.fetchall()
    except (psycopg.Error, ValueError):
        raise HTTPException(status_code=503, detail='Bank connections are temporarily unavailable.') from None


@router.post('/connections/{connection_id}/sync', response_model=SyncResult)
def sync_connection(connection_id: UUID, user_id: SignedInUser):
    try:
        with connect_database() as database:
            connection = database.execute(
                '''select household_id from public.banking_connections
                   where id = %s and owner_profile_id = %s
                     and provider = 'plaid' and environment = 'sandbox' ''',
                (connection_id, user_id),
            ).fetchone()
        if not connection:
            raise HTTPException(status_code=404, detail='Bank connection not found.')
        # Owner identity comes from verified Supabase Auth, never from a request body.
        result = sync_transactions(connection_id, connection[0], user_id)
    except PlaidSandboxError:
        raise HTTPException(status_code=502, detail='The bank sync could not complete. Please try again.') from None
    except (psycopg.Error, ValueError, InvalidToken, UnicodeError, KeyError, TypeError):
        raise HTTPException(status_code=503, detail='Bank synchronization is temporarily unavailable.') from None

    counts = result['counts']
    return SyncResult(
        new_records=result['added'], modified_records=result['modified'], removed_records=result['removed'],
        created_transactions=result['posting']['created'], updated_transactions=result['posting']['updated'],
        imported_records=counts.get('imported', 0),
        review_records=sum(counts.get(status, 0) for status in ('review', 'transfer_review', 'unsupported')),
        pending_records=counts.get('pending', 0), ready=result['ready'],
    )


class MatchedPaymentStatus(BaseModel):
    id: UUID
    revision: str
    status: Literal['detected', 'verified']
    can_verify: bool


class PendingPayment(BaseModel):
    id: UUID
    account_name: str
    owner_id: UUID
    amount_cents: int
    occurred_on: date


class PaymentStatuses(BaseModel):
    matched: list[MatchedPaymentStatus]
    pending: list[PendingPayment]


class PaymentVerification(BaseModel):
    revision: str = Field(pattern=r'^[a-f0-9]{32}$')


@router.get('/households/{household_id}/card-payment-statuses', response_model=PaymentStatuses)
def list_payment_statuses(household_id: UUID, first_day: date, last_day: date, user_id: SignedInUser):
    if not 0 <= (last_day - first_day).days <= 31:
        raise HTTPException(422, 'Select a single reporting month.')
    try:
        with connect_database() as database:
            return load_statuses(database, household_id, user_id, first_day, last_day)
    except (psycopg.Error, ValueError):
        raise HTTPException(503, 'Card payment statuses are temporarily unavailable.') from None


@router.post('/card-payments/{transfer_id}/verify')
def verify_card_payment(transfer_id: UUID, body: PaymentVerification, user_id: SignedInUser):
    try:
        with connect_database() as database:
            verify_payment(database, transfer_id, user_id, body.revision)
    except (psycopg.Error, ValueError):
        raise HTTPException(503, 'Card payment verification is temporarily unavailable.') from None
    return {'status': 'verified'}
