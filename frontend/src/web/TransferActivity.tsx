import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { bankingRequest } from './banking';
import { money } from './sample';
import { loadTransferAccounts, loadTransfers, saveTransfer } from './transfers';
import type { TransferAccount } from './transfers';

type PaymentStatuses = {
  matched: { id: string; revision: string; status: 'detected' | 'verified'; can_verify: boolean }[];
  pending: { id: string; account_name: string; owner_id: string; amount_cents: number; occurred_on: string }[];
};

type Period = { firstDay: string; lastDay: string; defaultDay: string };

function TransferForm({ householdId, userId, firstDay, lastDay, defaultDay, onClose, onSaved }: Period & {
  householdId: string;
  userId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const saveAttempt = useRef<{ key: string; id: string } | null>(null);
  const [accounts, setAccounts] = useState<TransferAccount[]>();
  const [sourceId, setSourceId] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const request = new AbortController();
    loadTransferAccounts(householdId, request.signal)
      .then((data) => {
        if (request.signal.aborted) return;
        setAccounts(data);
        setSourceId(data.find((account) => account.owner_profile_id === userId)?.id ?? '');
      })
      .catch(() => { if (!request.signal.aborted) setError('Could not load your accounts. Close and reopen this form to retry.'); });
    return () => request.abort();
  }, [householdId, userId]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !accounts) return;

    const data = new FormData(event.currentTarget);
    const destinationId = String(data.get('destination') ?? '');
    const input = String(data.get('amount') ?? '').trim().replace(',', '.');
    const amount = Number(input);
    const date = String(data.get('date') ?? '');
    const validSource = accounts.some((account) => account.id === sourceId && account.owner_profile_id === userId);
    const validDestination = accounts.some((account) => account.id === destinationId && account.id !== sourceId);
    if (!validSource || !validDestination || !/^\d+(\.\d{1,2})?$/.test(input)
      || amount <= 0 || amount > 999999 || date < firstDay || date > lastDay) {
      setError('Choose two different accounts and a date, and enter a valid amount.');
      return;
    }

    const transfer = {
      source_account_id: sourceId,
      destination_account_id: destinationId,
      amount_cents: Math.round(amount * 100),
      occurred_on: date,
    };
    const key = JSON.stringify(transfer);
    if (saveAttempt.current?.key !== key) saveAttempt.current = { key, id: crypto.randomUUID() };

    setError('');
    setSaving(true);
    try {
      await saveTransfer(householdId, { ...transfer, id: saveAttempt.current.id });
    } catch {
      setError('Could not save the transfer. Try again.');
      setSaving(false);
      return;
    }
    onSaved();
    onClose();
  }

  return (
    <dialog className="glass mobile-dialog" ref={dialog} aria-labelledby="transfer-title"
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}>
      <div className="dialog-heading">
        <h2 id="transfer-title">Record transfer</h2>
        <button type="button" aria-label="Close transfer form" disabled={saving} onClick={onClose}>×</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!accounts ? !error && <p role="status">Loading accounts…</p>
        : !sourceId || accounts.length < 2 ? <p>You need an account you own and another household account to record a transfer.</p>
        : <form className="expense-form" onSubmit={submit}>
          <label>From account<select value={sourceId} disabled={saving} onChange={(event) => setSourceId(event.target.value)}>
            {accounts.filter((account) => account.owner_profile_id === userId).map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select></label>
          <label>To account<select key={sourceId} name="destination" disabled={saving} required>
            <option value="">Choose an account</option>
            {accounts.filter((account) => account.id !== sourceId).map((account) => (
              <option key={account.id} value={account.id}>{account.name}{account.kind === 'credit_card' ? ' (credit card)' : ''}</option>
            ))}
          </select></label>
          <label>Amount (USD)<input name="amount" inputMode="decimal" placeholder="0.00" readOnly={saving} required /></label>
          <label>Date<input type="date" name="date" defaultValue={defaultDay} min={firstDay} max={lastDay} readOnly={saving} required /></label>
          <button type="submit" className="save-expense" disabled={saving}>{saving ? 'Saving…' : 'Save transfer'}</button>
        </form>}
    </dialog>
  );
}

export function TransferActivity({ householdId, userId, individual, firstDay, lastDay, defaultDay, onTransferSaved }: Period & {
  onTransferSaved: () => void;
  householdId: string;
  userId: string;
  individual: boolean;
}) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof loadTransfers>>>();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState(false);
  const [payments, setPayments] = useState<PaymentStatuses>();
  const [paymentError, setPaymentError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    loadTransfers(householdId, firstDay, lastDay, request.signal)
      .then((data) => { if (!request.signal.aborted) setRows(data); })
      .catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [householdId, firstDay, lastDay, revision]);

  useEffect(() => {
    const request = new AbortController();
    const params = new URLSearchParams({ first_day: firstDay, last_day: lastDay });
    bankingRequest<PaymentStatuses>(
      `/households/${householdId}/card-payment-statuses?${params}`, userId, request.signal,
    ).then((data) => {
      if (!request.signal.aborted) setPayments(data);
    }).catch(() => {
      if (!request.signal.aborted) {
        setPayments(undefined);
        setPaymentError('Could not load card payment statuses.');
      }
    });
    return () => request.abort();
  }, [householdId, userId, firstDay, lastDay, revision]);

  async function verify(payment: PaymentStatuses['matched'][number]) {
    setVerifying(true);
    setVerified(false);
    setPaymentError('');
    try {
      await bankingRequest(`/card-payments/${payment.id}/verify`, userId, new AbortController().signal,
        'POST', { revision: payment.revision });
      setVerified(true);
    } catch {
      setPaymentError('Could not verify the payment. Review the latest details and try again.');
    } finally {
      setRevision((value) => value + 1);
      setVerifying(false);
    }
  }

  const pending = payments?.pending.filter((payment) => !individual || payment.owner_id === userId);
  const paymentById = new Map(payments?.matched.map((payment) => [payment.id, payment]));
  const visible = rows?.filter((row) => !individual
    || row.source.owner_profile_id === userId || row.destination.owner_profile_id === userId);

  return (
    <section className="glass panel">
      <div className="panel-head">
        <h2>Transfers and card payments</h2>
        <button type="button" className="text-btn" onClick={() => { setSaved(false); setOpen(true); }}>Record transfer</button>
      </div>
      {saved && <p role="status">Transfer saved.</p>}
      {verified && <p role="status">Card payment verified.</p>}
      {paymentError && <div>
        <p role="alert">{paymentError}</p>
        <button type="button" className="text-btn" onClick={() => {
          setPaymentError('');
          setRevision((value) => value + 1);
        }}>Refresh card payments</button>
      </div>}
      {!!pending?.length && <ul className="investment-list" aria-label="Pending card payments">
        {pending.map((payment) => (
          <li key={payment.id}>
            <div><strong>{payment.account_name}</strong><span>{payment.occurred_on}</span></div>
            <span>Pending card payment</span>
            <strong className="mono">{money(payment.amount_cents / 100)}</strong>
          </li>
        ))}
      </ul>}
      {failed ? <div className="empty">
        <p role="alert">Could not load transfers.</p>
        <button className="text-btn" type="button" onClick={() => { setFailed(false); setRevision((value) => value + 1); }}>Try again</button>
      </div> : !visible ? <p role="status">Loading transfers…</p>
        : !visible.length ? (!pending?.length && <p>No transfers for this month and view.</p>)
        : <ul className="investment-list">
          {visible.map((row) => {
            const payment = paymentById.get(row.id);
            const label = payment?.status === 'verified' ? 'Verified card payment'
              : payment?.status === 'detected' ? 'Detected card payment'
              : row.destination.kind === 'credit_card' ? 'Card payment' : 'Transfer';
            return (
              <li key={row.id}>
                <div><strong>{row.source.name} → {row.destination.name}</strong><span>{row.occurred_on}</span></div>
                <div>
                  <span>{label}</span>
                  {payment?.can_verify && <button type="button" className="text-btn" disabled={verifying}
                    onClick={() => void verify(payment)}>Verify payment</button>}
                </div>
                <strong className="mono">{money(row.amount_cents / 100)}</strong>
              </li>
            );
          })}
        </ul>}
      {open && <TransferForm
        householdId={householdId} userId={userId} firstDay={firstDay} lastDay={lastDay} defaultDay={defaultDay}
        onClose={() => setOpen(false)}
        onSaved={() => {
          setSaved(true);
          setFailed(false);
          setRevision((value) => value + 1);
          onTransferSaved();
        }}
      />}
    </section>
  );
}
