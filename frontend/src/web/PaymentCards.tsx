import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { money } from './sample';
import { supabase } from './supabase';

type CardSnapshot = {
  last_four: string | null;
  current_balance_cents: number | null;
  balance_synced_at: string | null;
};

type Card = {
  id: string;
  name: string;
  manual_due_date: string | null;
  credit_cards: CardSnapshot | CardSnapshot[] | null;
};

type LoadedCard = Omit<Card, 'credit_cards'> & { credit_cards: CardSnapshot | null };

const dueDateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });

// Compare calendar dates in UTC to keep daylight saving changes out of the day count.
const millisecondsPerDay = 86_400_000;

function localCalendarDay() {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

function CardDueDate({ card, today, onSave }: {
  card: LoadedCard;
  today: number;
  onSave?: (dueDate: string | null) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onSave || saving) return;
    const value = new FormData(event.currentTarget).get('dueDate');
    setFailed(false);
    setSaving(true);
    try {
      await onSave(typeof value === 'string' && value ? value : null);
      setEditing(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  const dueDate = card.manual_due_date ? new Date(card.manual_due_date + 'T00:00:00Z') : null;
  const daysUntilDue = dueDate ? (dueDate.getTime() - today) / millisecondsPerDay : null;

  return <div className="card-due-date">
    <span>Payment due {dueDate ? dueDateFormat.format(dueDate) : 'date not set'}</span>
    {daysUntilDue === 0 && <strong>Due today</strong>}
    {daysUntilDue !== null && daysUntilDue >= 1 && daysUntilDue <= 7 && <strong>Due soon</strong>}
    {onSave && (editing
      ? <form className="expense-form" onSubmit={submit}>
        <label>Due date for {card.name}
          <input type="date" name="dueDate" min="0001-01-01" max="9999-12-31"
            defaultValue={card.manual_due_date ?? ''} readOnly={saving} />
        </label>
        <span>Leave the date blank to clear it.</span>
        {failed && <p role="alert">Could not save the due date. Try again.</p>}
        <div className="card-due-date-actions">
          <button type="submit" className="save-expense" disabled={saving}>
            {saving ? 'Saving…' : 'Save due date'}
          </button>
          <button type="button" className="text-btn" disabled={saving} onClick={() => setEditing(false)}>Cancel</button>
        </div>
      </form>
      : <button type="button" className="text-btn" aria-label={'Edit due date for ' + card.name}
        onClick={() => { setFailed(false); setEditing(true); }}>Edit due date</button>)}
  </div>;
}

const syncTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function PaymentCards({ householdId, userId, revision, editable = false }: {
  householdId: string;
  userId: string;
  revision: number;
  editable?: boolean;
}) {
  const [cards, setCards] = useState<LoadedCard[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [today, setToday] = useState(localCalendarDay);

  useEffect(() => {
    const refreshToday = () => setToday(localCalendarDay());
    const timer = window.setInterval(refreshToday, 30_000);
    window.addEventListener('focus', refreshToday);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshToday);
    };
  }, []);

  useEffect(() => {
    const request = new AbortController();
    async function loadCards() {
      if (!supabase) throw new Error('Supabase is unavailable.');
      const { data, error } = await supabase.from('accounts')
        .select('id, name, manual_due_date, credit_cards(last_four, current_balance_cents, balance_synced_at)')
        .eq('household_id', householdId).eq('owner_profile_id', userId).eq('kind', 'credit_card')
        .order('name').order('id').abortSignal(request.signal).returns<Card[]>();
      if (error) throw error;
      if (!request.signal.aborted) {
        setCards(data.map((card) => ({
          ...card,
          credit_cards: Array.isArray(card.credit_cards) ? card.credit_cards[0] ?? null : card.credit_cards,
        })));
        setFailed(false);
      }
    }
    loadCards().catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [householdId, userId, revision, attempt]);

  async function saveDueDate(id: string, dueDate: string | null) {
    if (!supabase) throw new Error('Supabase is unavailable.');
    const { data, error } = await supabase.from('accounts')
      .update({ manual_due_date: dueDate })
      .eq('id', id).eq('household_id', householdId).eq('owner_profile_id', userId).eq('kind', 'credit_card')
      .select('manual_due_date').single();
    if (error) throw error;
    setCards((current) => current?.map((card) => card.id === id
      ? { ...card, manual_due_date: data.manual_due_date }
      : card));
  }

  if (failed) return <div>
    <p role="alert">Could not load your cards.</p>
    <button type="button" className="text-btn" onClick={() => {
      setFailed(false);
      setAttempt((value) => value + 1);
    }}>Try again</button>
  </div>;
  if (!cards) return <p role="status">Loading your cards…</p>;
  if (cards.length === 0) return <p>No credit cards are set up for your account.</p>;

  return <ul className="investment-list payment-card-list" aria-label="Your credit cards">
    {cards.map((card) => (
      <li key={card.id}>
        <div>
          <strong>{card.name}</strong>
          {card.credit_cards?.last_four && <span>Ending in {card.credit_cards.last_four}</span>}
          <span>{card.credit_cards?.balance_synced_at
            ? 'Last synced ' + syncTime.format(new Date(card.credit_cards.balance_synced_at))
            : 'Balance hasn’t synced yet'}</span>
        </div>
        <div>
          <span>Current balance</span>
          <strong className="mono">{card.credit_cards?.current_balance_cents == null
            ? 'Unavailable' : money(card.credit_cards.current_balance_cents / 100)}</strong>
        </div>
        <CardDueDate card={card} today={today} onSave={editable ? (date) => saveDueDate(card.id, date) : undefined} />
      </li>
    ))}
  </ul>;
}
