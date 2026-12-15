"""Reconcile unambiguous, same-day card payments within one Plaid connection."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation
from uuid import UUID

import psycopg


@dataclass(frozen=True)
class PaymentLeg:
    provider_id: str
    account_id: UUID
    cents: int
    posted_on: date


def payment_leg(provider_id, account_id, kind, source, *, pending=False):
    if (source.get('pending') is True) != pending or source.get('iso_currency_code') != 'USD':
        return None
    try:
        cents = Decimal(str(source['amount'])) * 100
        posted_on = date.fromisoformat(source['date'])
        if (not cents.is_finite() or cents != cents.to_integral_value()
                or not 0 < abs(cents) <= 9007199254740991):
            return None
    except (InvalidOperation, ValueError, KeyError, TypeError):
        return None

    category = source.get('personal_finance_category') or {}
    if not isinstance(category, dict):
        return None
    if kind == 'checking' and cents > 0 and category.get('detailed') == 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT':
        direction = 'withdrawal'
    elif kind == 'credit_card' and cents < 0 and (
        category.get('primary') == 'TRANSFER_IN' or category.get('detailed') == 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT'
    ):
        direction = 'credit'
    else:
        return None
    return direction, PaymentLeg(provider_id, account_id, int(abs(cents)), posted_on)


def reconcile_card_payments(database: psycopg.Connection, connection_id: UUID, household_id: UUID) -> None:
    # The sync caller holds the connection lock for this entire reconciliation.
    buckets = defaultdict(lambda: {'withdrawal': [], 'credit': []})
    records = database.execute(
        """select record.provider_transaction_id, record.account_id, account.kind, record.source_data
           from private.bank_transaction_imports as record
           join public.accounts as account on account.id = record.account_id
           where record.connection_id = %s and record.status in ('transfer_review', 'payment_matched')""",
        (connection_id,),
    )
    for record in records:
        candidate = payment_leg(*record)
        if candidate:
            direction, leg = candidate
            buckets[leg.posted_on, leg.cents][direction].append(leg)

    pairs = {}
    for group in buckets.values():
        if len(group['withdrawal']) == len(group['credit']) == 1:
            withdrawal, credit = group['withdrawal'][0], group['credit'][0]
            pairs[withdrawal.provider_id, credit.provider_id] = (
                withdrawal.account_id, credit.account_id, withdrawal.cents, withdrawal.posted_on,
            )

    stored = dict(
        ((withdrawal_id, credit_id), transfer_id)
        for withdrawal_id, credit_id, transfer_id in database.execute(
            """select withdrawal_id, credit_id, transfer_id from private.matched_card_payments
               where connection_id = %s""", (connection_id,),
        )
    )
    for pair in stored.keys() - pairs.keys():
        database.execute('delete from public.account_transfers where id = %s', (stored[pair],))

    matched_ids = []
    for pair, facts in pairs.items():
        if pair in stored:
            changed = database.execute(
                """update public.account_transfers
                   set source_account_id = %s, destination_account_id = %s, amount_cents = %s, occurred_on = %s
                   where id = %s and (source_account_id, destination_account_id, amount_cents, occurred_on)
                       is distinct from (%s, %s, %s, %s)
                   returning id""", (*facts, stored[pair], *facts),
            ).fetchone()
            if changed:
                database.execute(
                    'update private.matched_card_payments set verified_at = null where transfer_id = %s',
                    (changed[0],),
                )
        else:
            transfer = database.execute(
                """insert into public.account_transfers
                     (household_id, source_account_id, destination_account_id, amount_cents, occurred_on)
                   select %s, %s, %s, %s, %s
                   where not exists (
                     select 1 from public.account_transfers where household_id = %s and source_account_id = %s
                       and destination_account_id = %s and amount_cents = %s and occurred_on = %s
                   )
                   returning id""", (household_id, *facts, household_id, *facts),
            ).fetchone()
            if transfer is None:
                # A pre-existing entry may be manual. Leave the source records for review.
                continue
            database.execute(
                """insert into private.matched_card_payments
                     (connection_id, withdrawal_id, credit_id, transfer_id)
                   values (%s, %s, %s, %s)""", (connection_id, *pair, transfer[0]),
            )
        matched_ids.extend(pair)

    database.execute(
        """update private.bank_transaction_imports
           set status = 'transfer_review'
           where connection_id = %s and status = 'payment_matched'
             and not (provider_transaction_id = any(%s::text[]))""", (connection_id, matched_ids),
    )
    database.execute(
        """update private.bank_transaction_imports
           set status = 'payment_matched'
           where connection_id = %s and status = 'transfer_review'
             and provider_transaction_id = any(%s::text[])""", (connection_id, matched_ids),
    )
