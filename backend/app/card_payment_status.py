"""Read household card payment statuses and verify a match as its owner."""

from datetime import date
from uuid import NAMESPACE_URL, UUID, uuid5

import psycopg
from fastapi import HTTPException
from psycopg.rows import dict_row

from app.card_payment_matching import payment_leg

# The revision ties verification to the amount, date, and accounts on screen.
TRANSFER_REVISION = """md5(concat_ws('|', transfer.source_account_id, transfer.destination_account_id,
                                       transfer.amount_cents, transfer.occurred_on))"""


def load_statuses(database: psycopg.Connection, household_id: UUID, user_id: UUID,
                  first_day: date, last_day: date) -> dict:
    membership = database.execute(
        'select 1 from public.household_members where household_id = %s and profile_id = %s',
        (household_id, user_id),
    ).fetchone()
    if not membership:
        raise HTTPException(404, 'Household not found.')
    with database.cursor(row_factory=dict_row) as cursor:
        matched = cursor.execute(
            f"""select transfer.id, {TRANSFER_REVISION} as revision,
                       case when match.verified_at is null then 'detected' else 'verified' end as status,
                       match.verified_at is null as can_verify
                from private.matched_card_payments as match
                join public.banking_connections as connection on connection.id = match.connection_id
                join public.account_transfers as transfer on transfer.id = match.transfer_id
                where connection.household_id = %s and connection.owner_profile_id = %s
                  and transfer.occurred_on between %s and %s""",
            (household_id, user_id, first_day, last_day),
        ).fetchall()

    pending = []
    for connection_id, provider_id, account_id, name, owner_id, source in database.execute(
        """select connection.id, record.provider_transaction_id, account.id, account.name,
                  connection.owner_profile_id, record.source_data
           from private.bank_transaction_imports as record
           join public.banking_connections as connection on connection.id = record.connection_id
           join public.accounts as account on account.id = record.account_id
           where connection.household_id = %s and connection.owner_profile_id = %s
             and connection.provider = 'plaid'
             and connection.environment = 'sandbox' and record.status = 'pending'
             and account.kind = 'checking'
             and record.source_data->>'date' between %s and %s
           order by record.source_data->>'date' desc, connection.id, record.provider_transaction_id""",
        (household_id, user_id, first_day.isoformat(), last_day.isoformat()),
    ):
        # Show only clearly identified withdrawals to avoid showing two pending rows for one payment.
        candidate = payment_leg(provider_id, account_id, 'checking', source, pending=True)
        if candidate:
            _, leg = candidate
            pending.append({
                'id': uuid5(NAMESPACE_URL, f'our-finance/pending-card-payment/{connection_id}/{provider_id}'),
                'account_name': name, 'owner_id': owner_id, 'amount_cents': leg.cents,
                'occurred_on': leg.posted_on,
            })
    return {'matched': matched, 'pending': pending}


def verify_payment(database: psycopg.Connection, transfer_id: UUID, user_id: UUID, revision: str) -> None:
    # Lock the same connection row as sync. Read the transfer again after acquiring the lock.
    connection = database.execute(
        """select connection.id from public.banking_connections as connection
           join private.matched_card_payments as match on match.connection_id = connection.id
           join public.household_members as member
             on member.household_id = connection.household_id and member.profile_id = connection.owner_profile_id
           where match.transfer_id = %s and connection.owner_profile_id = %s
           for update of connection""", (transfer_id, user_id),
    ).fetchone()
    if connection is None:
        raise HTTPException(404, 'Card payment not found.')

    updated = database.execute(
        f"""update private.matched_card_payments as match
            set verified_at = coalesce(match.verified_at, now())
            from public.account_transfers as transfer
            where match.transfer_id = transfer.id and match.transfer_id = %s
              and match.connection_id = %s and {TRANSFER_REVISION} = %s
            returning match.transfer_id""", (transfer_id, connection[0], revision),
    ).fetchone()
    if updated is None:
        raise HTTPException(409, 'Card payment changed. Refresh and review it again.')
