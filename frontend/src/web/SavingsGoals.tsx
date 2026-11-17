import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { money } from './sample';
import { supabase } from './supabase';

type Goal = { id: string; name: string; target_cents: number; saved_cents: number };

export function SavingsGoals({ householdId, ownerId, editable = false }: {
  householdId: string;
  ownerId: string | null;
  editable?: boolean;
}) {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [saved, setSaved] = useState('0.00');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  // Reuse the ID if a save succeeds but its network response is lost.
  const newId = useRef(crypto.randomUUID());

  useEffect(() => {
    const request = new AbortController();
    async function load() {
      setLoading(true);
      setFailed(false);
      try {
        if (!supabase) throw new Error('Supabase is not configured.');
        const query = supabase.from('savings_goals').select('id, name, target_cents, saved_cents')
          .eq('household_id', householdId).order('created_at').order('id');
        if (ownerId) query.eq('owner_profile_id', ownerId);
        else query.is('owner_profile_id', null);
        const result = await query.abortSignal(request.signal);
        if (result.error) throw result.error;
        if (!request.signal.aborted) setGoals(result.data ?? []);
      } catch {
        if (!request.signal.aborted) setFailed(true);
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => request.abort();
  }, [householdId, ownerId, attempt]);

  function resetForm() {
    setEditingId(null);
    setName('');
    setTarget('');
    setSaved('0.00');
    setError('');
    newId.current = crypto.randomUUID();
  }

  function edit(goal: Goal) {
    setEditingId(goal.id);
    setName(goal.name);
    setTarget((goal.target_cents / 100).toFixed(2));
    setSaved((goal.saved_cents / 100).toFixed(2));
    setError('');
    setMessage('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    const targetCents = Math.round(Number(target) * 100);
    const savedCents = Math.round(Number(saved) * 100);
    const validAmount = (value: string, cents: number) => /^\d+(\.\d{1,2})?$/.test(value.trim()) && Number.isSafeInteger(cents);
    if (!name.trim() || name.trim().length > 100 || !validAmount(target, targetCents)
      || targetCents <= 0 || !validAmount(saved, savedCents) || savedCents < 0) {
      setError('Enter a name, a target greater than zero, and a saved amount of zero or more. Use up to two decimal places.');
      return;
    }
    setSaving(true);
    try {
      if (!supabase) throw new Error('Supabase is not configured.');
      const result = await supabase.from('savings_goals').upsert({
        id: editingId ?? newId.current,
        household_id: householdId,
        owner_profile_id: ownerId,
        name: name.trim(),
        target_cents: targetCents,
        saved_cents: savedCents,
      }, { onConflict: 'id' }).select('id, name, target_cents, saved_cents').single();
      if (result.error) throw result.error;
      setGoals((current) => {
        const exists = current.some((goal) => goal.id === result.data.id);
        return exists ? current.map((goal) => goal.id === result.data.id ? result.data : goal) : [...current, result.data];
      });
      resetForm();
      setMessage('Goal saved.');
    } catch {
      setError('Could not save your goal. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p role="status">Loading savings goals…</p>;
  if (failed) return <div><p role="alert">Could not load savings goals.</p><button className="text-btn" type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button></div>;

  return <>
    {editable && <>
      <p className="budget-description">{ownerId ? 'Your savings goals' : 'Shared household savings goals'}. Enter the total saved so far when updating progress.</p>
      <form className="budget-form" onSubmit={save}>
        <label>Goal name<input required maxLength={100} value={name} disabled={saving} onChange={(event) => setName(event.target.value)} placeholder="Emergency fund" /></label>
        <label>Target (USD)<input required inputMode="decimal" value={target} disabled={saving} onChange={(event) => setTarget(event.target.value)} placeholder="1000.00" /></label>
        <label>Already saved (USD)<input required inputMode="decimal" value={saved} disabled={saving} onChange={(event) => setSaved(event.target.value)} /></label>
        <button className="save-expense" type="submit" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Add goal'}</button>
        {editingId && <button className="text-btn" type="button" disabled={saving} onClick={resetForm}>Cancel editing</button>}
      </form>
      {error && <p role="alert">{error}</p>}
      <p role="status">{message}</p>
    </>}
    {!goals.length && <p className="budget-description">No savings goals yet for this view.</p>}
    <ul className="spending-web report-list">
      {goals.map((goal) => {
        const percent = goal.saved_cents / goal.target_cents * 100;
        return <li key={goal.id}>
          <div className="spend-top"><strong>{goal.name}</strong>{editable && <button className="text-btn" type="button" disabled={saving} aria-label={`Edit ${goal.name}`} onClick={() => edit(goal)}>Edit</button>}</div>
          {editable && <div className="spend-top"><span>{money(goal.saved_cents / 100)} of {money(goal.target_cents / 100)}</span><span>{percent.toFixed(1)}%</span></div>}
          <progress className="budget-progress" max={goal.target_cents} value={Math.min(goal.saved_cents, goal.target_cents)} aria-label={`${goal.name} savings progress`} />
          <p className="budget-description">{goal.saved_cents >= goal.target_cents ? 'Goal reached' : `${money((goal.target_cents - goal.saved_cents) / 100)} to go`}{!editable && ` · ${percent.toFixed(1)}% saved`}</p>
        </li>;
      })}
    </ul>
  </>;
}
