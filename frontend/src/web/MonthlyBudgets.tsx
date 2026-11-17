import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { TransactionRow } from './expenses';
import { money } from './sample';
import { supabase } from './supabase';

type Category = { id: string; name: string };
type Budget = { category_id: string; amount_cents: number };

export function MonthlyBudgets({ householdId, ownerId, month, rows }: {
  householdId: string;
  ownerId: string | null;
  month: string;
  rows: TransactionRow[];
}) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const request = new AbortController();
    async function load() {
      setLoading(true);
      setLoadError(false);
      try {
        if (!supabase) throw new Error('Supabase is not configured.');
        const query = supabase.from('monthly_budgets').select('category_id, amount_cents')
          .eq('household_id', householdId).eq('month', month + '-01');
        if (ownerId) query.eq('owner_profile_id', ownerId);
        else query.is('owner_profile_id', null);
        const [categoryResult, budgetResult] = await Promise.all([
          supabase.from('categories').select('id, name').eq('household_id', householdId)
            .eq('kind', 'expense').order('name').abortSignal(request.signal),
          query.abortSignal(request.signal),
        ]);
        if (categoryResult.error || budgetResult.error) throw new Error('Could not load budgets.');
        if (!request.signal.aborted) {
          setCategories(categoryResult.data ?? []);
          setBudgets(budgetResult.data ?? []);
        }
      } catch {
        if (!request.signal.aborted) setLoadError(true);
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => request.abort();
  }, [householdId, ownerId, month, attempt]);

  function chooseCategory(id: string) {
    setCategoryId(id);
    const budget = budgets.find((item) => item.category_id === id);
    setAmount(budget ? (budget.amount_cents / 100).toFixed(2) : '');
    setMessage('');
    setError('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setError('');
    const value = amount.trim();
    const cents = Math.round(Number(value) * 100);
    if (!categories.some((category) => category.id === categoryId)
      || !/^\d+(\.\d{1,2})?$/.test(value) || !Number.isSafeInteger(cents) || cents <= 0) {
      setError('Choose a category and enter an amount greater than zero, with up to two decimal places.');
      return;
    }
    setSaving(true);
    try {
      if (!supabase) throw new Error('Supabase is not configured.');
      // The unique database constraint also protects against duplicate saves.
      const result = await supabase.from('monthly_budgets').upsert({
        household_id: householdId,
        owner_profile_id: ownerId,
        month: month + '-01',
        category_id: categoryId,
        amount_cents: cents,
      }, { onConflict: 'household_id,month,category_id,owner_profile_id' })
        .select('category_id, amount_cents').single();
      if (result.error) throw result.error;
      setBudgets((current) => [...current.filter((item) => item.category_id !== categoryId), result.data]);
      setMessage('Budget saved.');
    } catch {
      setError('Could not save the budget. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p role="status">Loading budgets…</p>;
  if (loadError) return <div><p role="alert">Could not load budgets.</p><button type="button" className="text-btn" onClick={() => setAttempt((value) => value + 1)}>Try again</button></div>;

  return <>
    <details className="budget-manager">
    <summary>Manage budgets</summary>
    <p className="budget-description">{ownerId ? 'Your category limits' : 'Shared household category limits'} for {month}. Choose a saved category to change its budget.</p>
    <form className="budget-form" onSubmit={save}>
      <label>Category<select value={categoryId} required disabled={saving} onChange={(event) => chooseCategory(event.target.value)}>
        <option value="">Choose a category</option>
        {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
      </select></label>
      <label>Monthly limit (USD)<input inputMode="decimal" required value={amount} disabled={saving} placeholder="500.00" onChange={(event) => setAmount(event.target.value)} /></label>
      <button type="submit" className="save-expense" disabled={saving || !categories.length}>{saving ? 'Saving…' : 'Save budget'}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    <p role="status">{message}</p>
    </details>
    {!budgets.length && <p className="budget-description">No budgets saved for this month and view.</p>}
    <ul className="spending-web report-list">
      {categories.filter((category) => budgets.some((budget) => budget.category_id === category.id)).map((category) => {
        const budget = budgets.find((item) => item.category_id === category.id)!;
        const spent = rows.filter((row) => row.kind === 'expense' && row.category_id === category.id)
          .reduce((total, row) => total + row.amount_cents, 0);
        const remaining = budget.amount_cents - spent;
        const percent = spent / budget.amount_cents * 100;
        return <li key={category.id}>
          <div className="spend-top"><strong>{category.name}</strong><span>{money(spent / 100)} of {money(budget.amount_cents / 100)}</span></div>
          <progress className="budget-progress" max={budget.amount_cents} value={Math.min(spent, budget.amount_cents)} aria-label={`${category.name} budget used`} />
          <div className="report-detail"><span>{remaining < 0 ? `${money(-remaining / 100)} over budget` : `${money(remaining / 100)} remaining`}</span><span>{percent.toFixed(1)}% used</span></div>
        </li>;
      })}
    </ul>
  </>;
}
