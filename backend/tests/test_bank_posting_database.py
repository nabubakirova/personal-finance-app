"""Run against local PostgreSQL with RUN_BANK_DB_TESTS=1 python -m pytest -q.

All test fixtures and changes are rolled back at the end of each test.
"""

import os
from datetime import date
from contextlib import contextmanager
from uuid import uuid4

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi import HTTPException
from psycopg.types.json import Jsonb

from app import sync_plaid_transactions as sync
from app.bank_transaction_posting import post_connection_records
from app.card_payment_status import load_statuses, verify_payment
from app.database import connect_database
from app.plaid_sync import TransactionChanges

pytestmark = pytest.mark.skipif(os.getenv('RUN_BANK_DB_TESTS') != '1', reason='Local database tests are opt-in.')


@pytest.fixture
def workspace(monkeypatch):
    with connect_database() as database, database.transaction(force_rollback=True):
        owner_id, household_id, connection_id, account_id = [uuid4() for _ in range(4)]
        database.execute('insert into auth.users (id) values (%s)', (owner_id,))
        database.execute('insert into public.profiles (id, display_name) values (%s, %s)', (owner_id, 'Import test owner'))
        database.execute('insert into public.households (id, name) values (%s, %s)', (household_id, 'Import test household'))
        database.execute('insert into public.household_members (household_id, profile_id) values (%s, %s)', (household_id, owner_id))
        database.execute(
            "insert into public.accounts (id, household_id, owner_profile_id, name, kind) values (%s, %s, %s, 'Test account', 'checking')",
            (account_id, household_id, owner_id),
        )
        database.execute(
            '''insert into public.banking_connections
               (id, household_id, owner_profile_id, provider, environment, provider_connection_id, institution_name)
               values (%s, %s, %s, 'plaid', 'sandbox', %s, 'Test bank')''',
            (connection_id, household_id, owner_id, str(uuid4())),
        )
        database.execute(
            '''insert into public.bank_account_links
               (connection_id, provider_account_id, household_id, owner_profile_id, account_id)
               values (%s, 'provider-account', %s, %s, %s)''',
            (connection_id, household_id, owner_id, account_id),
        )
        cipher = Fernet(Fernet.generate_key())
        database.execute(
            'insert into private.banking_credentials (connection_id, access_token_ciphertext, sync_cursor) values (%s, %s, %s)',
            (connection_id, cipher.encrypt(b'test-token').decode(), 'starting-cursor'),
        )

        @contextmanager
        def test_database():
            # Each sync gets a savepoint inside the fixture's rollback transaction.
            with database.transaction():
                yield database

        monkeypatch.setattr(sync, 'connect_database', test_database)
        monkeypatch.setattr(sync, 'load_bank_cipher', lambda: cipher)
        monkeypatch.setattr(sync, 'create_sandbox_client', lambda: httpx.Client())
        yield database, connection_id, household_id, owner_id, account_id


def record(**changes):
    return {
        'transaction_id': 'provider-transaction', 'account_id': 'provider-account',
        'pending': False, 'pending_transaction_id': None,
        'amount': 12.34, 'date': '2026-11-19', 'iso_currency_code': 'USD', 'merchant_name': 'Test shop',
        'personal_finance_category': {'primary': 'FOOD_AND_DRINK', 'detailed': 'FOOD_AND_DRINK_GROCERIES'},
        **changes,
    }


def test_repeat_posting_and_sync_preserve_transaction_and_user_category(workspace, monkeypatch):
    database, connection_id, household_id, owner_id, account_id = workspace
    monkeypatch.setattr(sync, 'fetch_transaction_changes', lambda *args: TransactionChanges([record()], [], [], 'first-cursor'))
    result = sync.sync_transactions(connection_id, household_id, owner_id)
    assert result['posting']['created'] == 1
    transaction_id = database.execute('select transaction_id from private.bank_transaction_imports where connection_id = %s', (connection_id,)).fetchone()[0]
    repeated = post_connection_records(database, connection_id, household_id, owner_id)
    assert repeated['counts'] == {'created': 0, 'updated': 0, 'unchanged': 1}

    chosen_category = database.execute(
        "insert into public.categories (household_id, kind, name) values (%s, 'expense', 'My category') returning id", (household_id,),
    ).fetchone()[0]
    database.execute('update public.transactions set category_id = %s where id = %s', (chosen_category, transaction_id))
    monkeypatch.setattr(sync, 'fetch_transaction_changes', lambda *args: TransactionChanges([], [record(amount=18.99)], [], 'second-cursor'))
    updated = sync.sync_transactions(connection_id, household_id, owner_id)
    assert updated['posting']['updated'] == 1
    stored = database.execute('select id, category_id, amount_cents from public.transactions where household_id = %s', (household_id,)).fetchall()
    assert stored == [(transaction_id, chosen_category, 1899)]


def test_removed_record_removes_report_copy(workspace, monkeypatch):
    database, connection_id, household_id, owner_id, account_id = workspace
    monkeypatch.setattr(sync, 'fetch_transaction_changes', lambda *args: TransactionChanges([record()], [], [], 'first'))
    sync.sync_transactions(connection_id, household_id, owner_id)
    monkeypatch.setattr(sync, 'fetch_transaction_changes', lambda *args: TransactionChanges([], [], [{'transaction_id': 'provider-transaction'}], 'removed'))
    result = sync.sync_transactions(connection_id, household_id, owner_id)
    assert result['counts'] == {'removed': 1}
    assert database.execute('select count(*) from public.transactions where household_id = %s', (household_id,)).fetchone()[0] == 0


def test_pending_replacement_produces_one_report_transaction(workspace, monkeypatch):
    database, connection_id, household_id, owner_id, account_id = workspace
    monkeypatch.setattr(sync, 'fetch_transaction_changes', lambda *args: TransactionChanges([record(transaction_id='pending-id', pending=True)], [], [], 'pending'))
    result = sync.sync_transactions(connection_id, household_id, owner_id)
    assert result['counts'] == {'pending': 1}
    monkeypatch.setattr(sync, 'fetch_transaction_changes', lambda *args: TransactionChanges([record(pending_transaction_id='pending-id')], [], [{'transaction_id': 'pending-id'}], 'posted'))
    result = sync.sync_transactions(connection_id, household_id, owner_id)
    assert result['counts'] == {'removed': 1, 'imported': 1}
    assert database.execute('select count(*) from public.transactions where household_id = %s', (household_id,)).fetchone()[0] == 1


def test_failed_posting_rolls_back_source_records_and_cursor(workspace, monkeypatch):
    database, connection_id, household_id, owner_id, account_id = workspace
    monkeypatch.setattr(sync, 'fetch_transaction_changes', lambda *args: TransactionChanges([record()], [], [], 'would-advance'))

    def fail_posting(*args):
        raise ValueError('Simulated posting failure')

    monkeypatch.setattr(sync, 'post_connection_records', fail_posting)
    with pytest.raises(ValueError, match='Simulated posting failure'):
        sync.sync_transactions(connection_id, household_id, owner_id)
    assert database.execute('select count(*) from private.bank_transaction_imports where connection_id = %s', (connection_id,)).fetchone()[0] == 0
    assert database.execute('select sync_cursor from private.banking_credentials where connection_id = %s', (connection_id,)).fetchone()[0] == 'starting-cursor'


def test_wrong_owner_is_rejected_before_fetch(workspace, monkeypatch):
    database, connection_id, household_id, owner_id, account_id = workspace

    def unexpected_fetch(*args):
        pytest.fail('Provider should not be called for another owner.')

    monkeypatch.setattr(sync, 'fetch_transaction_changes', unexpected_fetch)
    with pytest.raises(ValueError, match='No saved Sandbox connection'):
        sync.sync_transactions(connection_id, household_id, uuid4())


def test_card_payment_match_replay_and_ambiguity(workspace, monkeypatch):
    database, connection, household, owner, checking = workspace
    card = uuid4()
    database.execute(
        """insert into public.accounts (id, household_id, owner_profile_id, name, kind)
           values (%s, %s, %s, 'Fictional card', 'credit_card')""",
        (card, household, owner),
    )
    database.execute(
        """insert into public.bank_account_links
             (connection_id, provider_account_id, household_id, owner_profile_id, account_id)
           values (%s, 'card', %s, %s, %s)""",
        (connection, household, owner, card),
    )
    withdrawal = record(transaction_id='withdrawal', amount=100,
                        personal_finance_category={'primary': 'LOAN_PAYMENTS', 'detailed': 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT'})
    credit = record(transaction_id='credit', account_id='card', amount=-100,
                    personal_finance_category={'primary': 'TRANSFER_IN'})
    baseline = record(transaction_id='purchase', amount=12.34)
    member = uuid4()
    database.execute('insert into auth.users (id) values (%s)', (member,))
    database.execute("insert into public.profiles (id, display_name) values (%s, 'Other member')", (member,))
    database.execute(
        'insert into public.household_members (household_id, profile_id) values (%s, %s)', (household, member),
    )
    first_day, last_day = date(2026, 11, 1), date(2026, 11, 30)
    pending = {**withdrawal, 'transaction_id': 'pending-withdrawal', 'pending': True}
    monkeypatch.setattr(sync, 'fetch_transaction_changes',
                        lambda *args: TransactionChanges([pending], [], [], 'pending'))
    sync.sync_transactions(connection, household, owner)
    pending_statuses = load_statuses(database, household, owner, first_day, last_day)
    assert not pending_statuses['matched']
    assert not load_statuses(database, household, member, first_day, last_day)['pending']
    assert [row['amount_cents'] for row in pending_statuses['pending']] == [10000]
    withdrawal['pending_transaction_id'] = pending['transaction_id']

    saved_transfer_id = None
    for cursor in ('first', 'replay'):
        monkeypatch.setattr(sync, 'fetch_transaction_changes',
                            lambda *args: TransactionChanges([baseline, withdrawal, credit], [], [], cursor))
        result = sync.sync_transactions(connection, household, owner)
        transfers = database.execute(
            '''select id, source_account_id, destination_account_id, amount_cents
               from public.account_transfers where household_id = %s''', (household,),
        ).fetchall()
        expenses = database.execute("select count(*), sum(amount_cents) from public.transactions where household_id=%s and kind='expense'", (household,)).fetchone()
        [(transfer_id, source_account, destination_account, amount_cents)] = transfers
        assert (source_account, destination_account, amount_cents) == (checking, card, 10000)
        assert saved_transfer_id is None or transfer_id == saved_transfer_id
        saved_transfer_id = transfer_id
        assert expenses == (1, 1234)
        assert result['counts']['payment_matched'] == 2
        statuses = load_statuses(database, household, owner, first_day, last_day)
        assert not statuses['pending']
        [payment] = statuses['matched']
        assert payment['id'] == transfer_id
        if cursor == 'first':
            assert payment['status'] == 'detected' and payment['can_verify']
            assert load_statuses(database, household, member, first_day, last_day) == {
                'matched': [], 'pending': [],
            }
            with pytest.raises(HTTPException) as denied:
                verify_payment(database, transfer_id, member, payment['revision'])
            assert denied.value.status_code == 404
            verify_payment(database, transfer_id, owner, payment['revision'])
        else:
            assert payment['status'] == 'verified' and not payment['can_verify']

    modified = [{**withdrawal, 'amount': 125}, {**credit, 'amount': -125}]
    monkeypatch.setattr(sync, 'fetch_transaction_changes',
                        lambda *args: TransactionChanges([], modified, [], 'changed'))
    sync.sync_transactions(connection, household, owner)
    [changed] = load_statuses(database, household, owner, first_day, last_day)['matched']
    assert changed['id'] == saved_transfer_id and changed['status'] == 'detected'
    with pytest.raises(HTTPException) as stale:
        verify_payment(database, changed['id'], owner, payment['revision'])
    assert stale.value.status_code == 409

    credit = modified[1]
    competing_credit = {**credit, 'transaction_id': 'second-credit'}
    monkeypatch.setattr(sync, 'fetch_transaction_changes',
                        lambda *args: TransactionChanges([competing_credit], [], [], 'ambiguous'))
    result = sync.sync_transactions(connection, household, owner)
    assert result['counts']['transfer_review'] == 3
    assert database.execute('select count(*) from public.account_transfers where household_id=%s', (household,)).fetchone()[0] == 0


def test_plaid_sync_updates_linked_card_snapshot(workspace, monkeypatch):
    database, connection, household, owner, account_id = workspace
    database.execute("update public.accounts set kind = 'credit_card' where id = %s", (account_id,))
    card = {'type': 'credit', 'account_id': 'provider-account', 'name': 'Sandbox card', 'mask': '1234',
            'balances': {'iso_currency_code': 'USD', 'current': 246.80}}
    for balance, expected in [(246.80, 24680), (None, None), (0, 0)]:
        card['balances']['current'] = balance
        monkeypatch.setattr(sync, 'fetch_transaction_changes',
                            lambda *args: TransactionChanges([], [], [], 'cursor', [card]))
        sync.sync_transactions(connection, household, owner)
        cents, last_four, synced_at = database.execute(
            'select current_balance_cents, last_four, balance_synced_at from public.credit_cards where account_id = %s',
            (account_id,),
        ).fetchone()
        assert cents == expected
        assert last_four == '1234' and synced_at is not None
