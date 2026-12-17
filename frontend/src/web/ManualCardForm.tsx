import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Icon } from './Icon';
import { supabase } from './supabase';

function openingCents(value: string) {
  if (!/^-?\d+(\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  const cents = Number(whole + fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

export function ManualCardForm({ householdId, onSaved }: {
  householdId: string;
  onSaved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name')).trim();
    const cents = openingCents(String(data.get('balance')).trim());
    if (!name || /(?:\d[ -]?){12,}/.test(name)) {
      setError('Enter a card nickname without a full card number.');
      return;
    }
    if (cents === null) {
      setError('Enter a dollar amount with up to two decimal places, such as 125.50.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      if (!supabase) throw new Error('Supabase unavailable');
      const result = await supabase.rpc('create_manual_credit_card', {
        p_household_id: householdId,
        p_name: name,
        p_last_four: data.get('lastFour') || null,
        p_opening_balance_cents: cents,
        p_due_date: data.get('dueDate') || null,
        p_statement_closing_date: data.get('closingDate') || null,
      });
      if (result.error) throw result.error;
      dialog.current?.close();
      onSaved();
    } catch {
      setError('Could not confirm the save. Check your card list before trying again.');
    } finally {
      setSaving(false);
    }
  }

  return <>
    <button type="button" className="primary-action" aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()}>
      <Icon name="Plus" />Add credit card
    </button>
    <dialog className="glass mobile-dialog" ref={dialog} aria-labelledby="manual-card-title"
      onCancel={(event) => { if (saving) event.preventDefault(); }}
      onClose={() => { dialog.current?.querySelector('form')?.reset(); setError(''); }}>
      <div className="dialog-heading">
        <h2 id="manual-card-title">Add credit card</h2>
        <button type="button" disabled={saving} aria-label="Close add credit card"
          onClick={() => dialog.current?.close()}>×</button>
      </div>
      <form className="expense-form" onSubmit={submit} autoComplete="off">
        <label>Card nickname
          <input name="name" placeholder="Apple Card" maxLength={80} required readOnly={saving} />
        </label>
        <label>Last four digits (optional)
          <input name="lastFour" inputMode="numeric" pattern="[0-9]{4}" placeholder="1234"
            title="Enter exactly four digits" readOnly={saving} />
        </label>
        <label>Opening balance (USD)
          <input name="balance" inputMode="decimal" placeholder="0.00" required readOnly={saving} />
        </label>
        <label>Payment due date (optional)
          <input name="dueDate" type="date" min="0001-01-01" max="9999-12-31" readOnly={saving} />
        </label>
        <label>Statement closing date (optional)
          <input name="closingDate" type="date" min="0001-01-01" max="9999-12-31" readOnly={saving} />
        </label>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="save-expense" disabled={saving}>
          {saving ? 'Saving…' : 'Save card'}
        </button>
      </form>
    </dialog>
  </>;
}
