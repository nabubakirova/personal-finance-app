import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { TransactionRow } from './expenses';
import { supabase } from './supabase';

export function ExpenseCategoryForm({ householdId, row, onSaved, onClose }: {
  householdId: string;
  row: TransactionRow;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [categories, setCategories] = useState<{ id: string; name: string }[]>();
  const [categoryId, setCategoryId] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    setError('');
    supabase?.from('categories').select('id, name').eq('household_id', householdId)
      .eq('kind', 'expense').order('name').abortSignal(request.signal)
      .then(({ data, error }) => {
        if (request.signal.aborted) return;
        if (error) setError('Could not load categories. Try again.');
        else setCategories(data ?? []);
      });
    return () => request.abort();
  }, [householdId, attempt]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !categories?.some((category) => category.id === categoryId)) return;
    setSaving(true);
    setError('');
    try {
      const result = await supabase.from('transactions').update({ category_id: categoryId })
        .eq('id', row.id).eq('household_id', householdId).eq('kind', 'expense').select('id').single();
      if (result.error) throw result.error;
      onSaved();
    } catch {
      setError('Could not update the category. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return <div className="category-editor">
    <h3>Assign category · {row.merchants?.name ?? row.accounts.name}</h3>
    {error && <p role="alert">{error}</p>}
    {!categories ? <button className="text-btn" type="button" onClick={() => setAttempt((value) => value + 1)}>{error ? 'Try again' : 'Loading categories…'}</button> : <form className="budget-form" onSubmit={save}>
      <label>Category<select required autoFocus value={categoryId} disabled={saving} onChange={(event) => setCategoryId(event.target.value)}>
        <option value="">Choose a category</option>
        {categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}
      </select></label>
      <button className="save-expense" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save category'}</button>
    </form>}
    <button className="text-btn" type="button" onClick={onClose} disabled={saving}>Cancel</button>
  </div>;
}
