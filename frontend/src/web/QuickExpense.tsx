import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { addExpense, loadExpenseOptions } from './expenses';

export function QuickExpense({ householdId, ownerId, firstDay, lastDay, defaultDay, onSaved, onClose }: {
  householdId: string;
  ownerId: string;
  firstDay: string;
  lastDay: string;
  defaultDay: string;
  onSaved: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const saveAttempt = useRef<{ key: string; id: string } | null>(null);
  const [options, setOptions] = useState<Awaited<ReturnType<typeof loadExpenseOptions>>>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  useEffect(() => {
    const request = new AbortController();
    loadExpenseOptions(householdId, ownerId, request.signal)
      .then((data) => { if (!request.signal.aborted) setOptions(data); })
      .catch(() => { if (!request.signal.aborted) setLoadFailed(true); });
    return () => request.abort();
  }, [householdId, ownerId, attempt]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !options) return;

    const data = new FormData(event.currentTarget);
    const input = String(data.get('amount') ?? '').trim().replace(',', '.');
    const amount = Number(input);
    const date = String(data.get('date') ?? '');
    const account = options.accounts.find((item) => item.id === data.get('account'));
    if (!account || !/^\d+(\.\d{1,2})?$/.test(input) || amount <= 0 || amount > 999999 || date < firstDay || date > lastDay) {
      setError('Choose an account and date, and enter an amount from $0.01 to $999,999 with up to two decimal places.');
      return;
    }

    const expense = {
      account_id: account.id,
      category_id: options.categories.find((item) => item.id === data.get('category'))?.id ?? null,
      merchant_id: options.merchants.find((item) => item.id === data.get('merchant'))?.id ?? null,
      amount_cents: Math.round(amount * 100),
      occurred_on: date,
    };
    const key = JSON.stringify(expense);
    if (saveAttempt.current?.key !== key) {
      saveAttempt.current = { key, id: crypto.randomUUID() };
    }

    setError('');
    setSaving(true);
    try {
      await addExpense(householdId, { ...expense, id: saveAttempt.current.id });
    } catch {
      setError('Could not save the expense. Try again.');
      setSaving(false);
      return;
    }
    onSaved();
    onClose();
  }

  return (
    <dialog className="glass mobile-dialog" ref={dialog} aria-labelledby="expense-title"
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}>
      <div className="dialog-heading">
        <h2 id="expense-title">Add expense</h2>
        <button type="button" aria-label="Close add expense" disabled={saving} onClick={onClose}>×</button>
      </div>
      {loadFailed ? <div className="empty">
        <p role="alert">Could not load your accounts.</p>
        <button type="button" className="text-btn" onClick={() => { setLoadFailed(false); setAttempt((value) => value + 1); }}>Try again</button>
      </div> : !options ? <p role="status">Loading your accounts…</p>
        : !options.accounts.length ? <p>You need an account in this household to add an expense.</p>
        : <form className="expense-form" onSubmit={submit}>
          <label>Account<select name="account">{options.accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Amount (USD)<input name="amount" inputMode="decimal" placeholder="0.00" required /></label>
          <label>Date<input type="date" name="date" defaultValue={defaultDay} min={firstDay} max={lastDay} required /></label>
          <label>Category<select name="category"><option value="">Uncategorized</option>{options.categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Merchant<select name="merchant"><option value="">No merchant</option>{options.merchants.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="save-expense" disabled={saving}>{saving ? 'Saving…' : 'Save expense'}</button>
        </form>}
    </dialog>
  );
}
