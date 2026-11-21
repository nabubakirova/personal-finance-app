from uuid import uuid4

import pytest

from app import plaid_sync
from app.plaid_sandbox import PlaidSandboxError
from app.sync_plaid_transactions import record_status, required_identifier


def response(cursor, added=None, has_more=False):
    return {'added': added or [], 'modified': [], 'removed': [], 'next_cursor': cursor, 'has_more': has_more}


def test_sync_uses_saved_cursor_and_collects_all_pages(monkeypatch):
    responses = iter([response('page-two', [{'transaction_id': 'first'}], True), response('done', [{'transaction_id': 'second'}])])
    cursors = []

    def post(client, endpoint, payload):
        cursors.append(payload['cursor'])
        return next(responses)

    monkeypatch.setattr(plaid_sync, 'plaid_post', post)
    changes = plaid_sync.fetch_transaction_changes(None, 'test-token', 'saved')
    assert cursors == ['saved', 'page-two']
    assert changes.next_cursor == 'done'
    assert [row['transaction_id'] for row in changes.added] == ['first', 'second']


def test_sync_restarts_from_saved_cursor_after_mutation(monkeypatch):
    cursors = []

    def post(client, endpoint, payload):
        cursors.append(payload['cursor'])
        if len(cursors) == 1:
            return response('partial', [{'transaction_id': 'discarded'}], True)
        if len(cursors) == 2:
            raise PlaidSandboxError('Retry', 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION')
        return response('complete', [{'transaction_id': 'fresh'}])

    monkeypatch.setattr(plaid_sync, 'plaid_post', post)
    changes = plaid_sync.fetch_transaction_changes(None, 'test-token', 'original')
    assert cursors == ['original', 'partial', 'original']
    assert changes.added == [{'transaction_id': 'fresh'}]


def test_empty_incremental_sync_preserves_next_position(monkeypatch):
    monkeypatch.setattr(plaid_sync, 'plaid_post', lambda *args: response('same-cursor'))
    changes = plaid_sync.fetch_transaction_changes(None, 'test-token', 'same-cursor')
    assert changes.added == []
    assert changes.modified == []
    assert changes.removed == []
    assert changes.next_cursor == 'same-cursor'


def test_initial_history_not_ready_is_allowed(monkeypatch):
    monkeypatch.setattr(plaid_sync, 'plaid_post', lambda *args: response(''))
    assert plaid_sync.fetch_transaction_changes(None, 'test-token', '').next_cursor == ''


def test_stalled_pagination_is_rejected(monkeypatch):
    monkeypatch.setattr(plaid_sync, 'plaid_post', lambda *args: response('saved', has_more=True))
    with pytest.raises(ValueError, match='did not advance'):
        plaid_sync.fetch_transaction_changes(None, 'test-token', 'saved')


@pytest.mark.parametrize(('record', 'mapped', 'status'), [
    ({'pending': True}, True, 'pending'),
    ({'pending': True}, False, 'unsupported'),
    ({'pending': False}, True, 'review'),
    ({'personal_finance_category': {'primary': 'TRANSFER_IN'}}, True, 'transfer_review'),
    ({'personal_finance_category': {'primary': 'TRANSFER_OUT'}}, True, 'transfer_review'),
    ({'personal_finance_category': {'primary': 'LOAN_PAYMENTS'}}, True, 'transfer_review'),
])
def test_source_classification_keeps_pending_and_transfers_out_of_reports(record, mapped, status):
    assert record_status(record, uuid4() if mapped else None) == status


@pytest.mark.parametrize('record', [{}, {'transaction_id': None}, {'transaction_id': ''}, {'transaction_id': ' '}])
def test_missing_provider_identifier_fails_explicitly(record):
    with pytest.raises(ValueError, match='transaction_id'):
        required_identifier(record, 'transaction_id')
