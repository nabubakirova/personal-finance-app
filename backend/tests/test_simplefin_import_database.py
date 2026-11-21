"""Local database exercises; all records roll back using the shared fixture."""

import os
from uuid import uuid4

import pytest

from test_bank_posting_database import workspace
from test_simplefin_adapter import POSTED
from app.simplefin_adapter import account_key, transaction_key
from app.simplefin_import import apply_snapshot


pytestmark = pytest.mark.skipif(os.getenv('RUN_BANK_DB_TESTS') != '1', reason='Local database tests are opt-in.')


def data(**changes):
    return {'accounts': [{'conn_id': 'demo', 'id': 'account', 'currency': 'USD', 'transactions': [{
        'id': 't1', 'amount': '-12.34', 'posted': POSTED, 'description': 'Test shop', **changes,
    }]}], 'errlist': []}


@pytest.fixture
def simple_workspace(workspace):
    database, connection, household, owner, account = workspace
    database.execute("update public.banking_connections set provider = 'simplefin' where id = %s", (connection,))
    database.execute('update public.bank_account_links set provider_account_id = %s where connection_id = %s',
                     (account_key(data()['accounts'][0]), connection))
    return workspace


def apply(workspace, snapshot=None, decisions=None, owner=None):
    database, connection, household, actual_owner, _ = workspace
    return apply_snapshot(database, connection, household, owner or actual_owner,
                          snapshot or data(), POSTED - 86400, POSTED + 86400, decisions)


def decision(snapshot=None, kind='expense'):
    account = (snapshot or data())['accounts'][0]
    return {transaction_key(account, account['transactions'][0]): kind}


def totals(workspace):
    database, _, household, _, _ = workspace
    return database.execute('select kind, amount_cents from public.transactions where household_id = %s order by amount_cents', (household,)).fetchall()


def test_repeat_import_and_reviewer_category_are_preserved(simple_workspace):
    assert apply(simple_workspace, decisions=decision())['posting']['counts']['created'] == 1
    database, connection, household, _, _ = simple_workspace
    category = database.execute("insert into public.categories (household_id, kind, name) values (%s, 'expense', 'Chosen') returning id", (household,)).fetchone()[0]
    database.execute('update public.transactions set category_id = %s where household_id = %s', (category, household))
    assert apply(simple_workspace)['posting']['counts']['unchanged'] == 1
    assert totals(simple_workspace) == [('expense', 1234)]
    assert database.execute('select category_id from public.transactions where household_id = %s', (household,)).fetchone()[0] == category


def test_changed_amount_requires_fresh_review_and_removes_old_report(simple_workspace):
    apply(simple_workspace, decisions=decision())
    apply(simple_workspace, data(amount='-20.00'))
    assert totals(simple_workspace) == []
    assert apply(simple_workspace, data(amount='-20.00'), decision())['posting']['counts']['created'] == 1
    assert totals(simple_workspace) == [('expense', 2000)]


def test_dates_are_filtered_locally_and_absence_does_not_delete(simple_workspace):
    apply(simple_workspace, decisions=decision())
    outside = data(id='outside', posted=POSTED + 86400)
    assert apply(simple_workspace, outside)['source']['outside_window'] == 1
    apply(simple_workspace, {'accounts': [], 'errlist': []})
    assert totals(simple_workspace) == [('expense', 1234)]


def test_pending_then_posted_creates_one_copy(simple_workspace):
    apply(simple_workspace, data(pending=True, posted=0), decision())
    assert totals(simple_workspace) == []
    apply(simple_workspace, decisions=decision())
    apply(simple_workspace)
    assert totals(simple_workspace) == [('expense', 1234)]


def test_deposit_refund_transfer_and_unknown_are_separate(simple_workspace):
    deposit = data(amount='100.00')
    apply(simple_workspace, deposit)
    assert totals(simple_workspace) == []
    apply(simple_workspace, deposit, decision(deposit, 'income'))
    assert totals(simple_workspace) == [('income', 10000)]
    apply(simple_workspace, deposit, decision(deposit, 'transfer'))
    assert totals(simple_workspace) == []
    apply(simple_workspace, deposit, decision(deposit, 'refund'))
    assert totals(simple_workspace) == []


def test_partial_errors_and_wrong_owner_do_not_write(simple_workspace):
    partial = data()
    partial['errlist'] = [{'code': 'act.missingdata'}]
    with pytest.raises(ValueError, match='incomplete'):
        apply(simple_workspace, partial, decision())
    with pytest.raises(ValueError, match='belongs'):
        apply(simple_workspace, owner=uuid4())
    assert totals(simple_workspace) == []


def test_duplicate_in_batch_rolls_back_every_write(simple_workspace):
    snapshot = data()
    snapshot['accounts'][0]['transactions'] *= 2
    with pytest.raises(ValueError, match='Duplicate'):
        apply(simple_workspace, snapshot, decision())
    database, connection, _, _, _ = simple_workspace
    assert database.execute('select count(*) from private.bank_transaction_imports where connection_id = %s', (connection,)).fetchone()[0] == 0


def test_same_transaction_id_on_two_accounts_is_not_a_duplicate(simple_workspace):
    database, connection, household, owner, _ = simple_workspace
    snapshot = data()
    other = {**snapshot['accounts'][0], 'id': 'second'}
    snapshot['accounts'].append(other)
    account_id = database.execute("insert into public.accounts (household_id, owner_profile_id, name, kind) values (%s, %s, 'Second', 'savings') returning id", (household, owner)).fetchone()[0]
    database.execute('''insert into public.bank_account_links (connection_id, provider_account_id, household_id, owner_profile_id, account_id)
                        values (%s, %s, %s, %s, %s)''', (connection, account_key(other), household, owner, account_id))
    decisions = {transaction_key(a, a['transactions'][0]): 'expense' for a in snapshot['accounts']}
    apply(simple_workspace, snapshot, decisions)
    assert totals(simple_workspace) == [('expense', 1234), ('expense', 1234)]


def test_start_is_inclusive_and_end_is_exclusive(simple_workspace):
    database, connection, household, owner, _ = simple_workspace
    snapshot = data()
    snapshot['accounts'][0]['transactions'].append({**snapshot['accounts'][0]['transactions'][0], 'id': 'at-end', 'posted': POSTED + 1})
    decisions = {transaction_key(snapshot['accounts'][0], t): 'expense' for t in snapshot['accounts'][0]['transactions']}
    result = apply_snapshot(database, connection, household, owner, snapshot, POSTED, POSTED + 1, decisions)
    assert result['source'] == {'received': 1, 'outside_window': 1, 'unlinked': 0}
    assert totals(simple_workspace) == [('expense', 1234)]


def test_unlinked_account_is_not_attached_to_another_account(simple_workspace):
    snapshot = data()
    snapshot['accounts'][0]['id'] = 'unknown'
    result = apply(simple_workspace, snapshot, decision(snapshot))
    assert result['source']['unlinked'] == 1
    assert totals(simple_workspace) == []


def test_unsupported_currency_cannot_enter_reports(simple_workspace):
    snapshot = data()
    snapshot['accounts'][0]['currency'] = 'EUR'
    apply(simple_workspace, snapshot, decision(snapshot))
    assert totals(simple_workspace) == []
