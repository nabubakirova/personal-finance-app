import { useState } from 'react';
import type { FormEvent, RefObject } from 'react';
import { budgets } from './sample';
import type { Person, Transaction } from './sample';

export function QuickExpense({ dialog, date, individual, onSave }: {
  dialog: RefObject<HTMLDialogElement | null>;
  date: string;
  individual: boolean;
  onSave: (expense: Pick<Transaction, 'merchant' | 'category' | 'amount' | 'person'>) => boolean;
}) {
  const [error, setError] = useState('');
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const merchant = String(data.get('merchant') ?? '').trim();
    const input = String(data.get('amount') ?? '').trim().replace(',', '.');
    const amount = Number(input);
    const category = budgets.find((budget) => budget.name === data.get('category'));
    const person: Person = !individual && data.get('person') === 'Partner' ? 'Partner' : 'You';

    if (!merchant || !/^\d+(\.\d{1,2})?$/.test(input) || amount <= 0 || amount > 999999 || !category) {
      setError('Enter a merchant and an amount from $0.01 to $999,999, with up to two decimal places.');
      return;
    }
    if (onSave({ merchant, category: category.name, amount: -amount, person })) {
      dialog.current?.close();
    } else {
      setError('This browser could not save the expense. Check that local storage is available.');
    }
  }

  return (
    <dialog className="glass mobile-dialog" ref={dialog} aria-labelledby="expense-title" onClose={() => { setError(''); dialog.current?.querySelector('form')?.reset(); }}>
      <div className="dialog-heading"><div><h2 id="expense-title">Add expense</h2><p>{date} · Saved on this device</p></div><button type="button" aria-label="Close add expense" onClick={() => dialog.current?.close()}>×</button></div>
      <form className="expense-form" onSubmit={submit}>
        <label>Merchant<input name="merchant" placeholder="e.g. Trader Joe’s" maxLength={60} required /></label>
        <label>Amount (USD)<input name="amount" inputMode="decimal" placeholder="0.00" required /></label>
        <label>Category<select name="category">{budgets.map((budget) => <option key={budget.name}>{budget.name}</option>)}</select></label>
        <label>Paid by<select name="person" disabled={individual}><option>You</option>{!individual && <option>Partner</option>}</select></label>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="save-expense">Save expense</button>
      </form>
    </dialog>
  );
}
