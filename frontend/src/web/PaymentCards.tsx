import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { money } from './sample';
import { supabase } from './supabase';

type CardSnapshot = {
  last_four: string | null;
  manual_opening_balance_cents: number | null;
  current_balance_cents: number | null;
  balance_synced_at: string | null;
};

type Card = {
  id: string;
  name: string;
  manual_due_date: string | null;
  statement_closing_date: string | null;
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

type DateField = 'manual_due_date' | 'statement_closing_date';

function CardDate({ card, field, today, onSave }: {
  field: DateField;
  card: LoadedCard;
  today: number;
  onSave?: (dueDate: string | null) => Promise<void>;
}) {
  const isPayment = field === 'manual_due_date';
  const label = isPayment ? 'Due date' : 'Statement closing date';
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save(value: string | null) {
    if (!onSave || saving) return;
    setFailed(false);
    setSaving(true);
    try {
      await onSave(value);
      setEditing(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get(field);
    if (typeof value === 'string') void save(value || null);
  }

  const date = card[field] ? new Date(card[field] + 'T00:00:00Z') : null;
  const daysUntilDue = isPayment && date ? (date.getTime() - today) / millisecondsPerDay : null;

  return <div className="card-due-date">
    <span>{date
      ? (isPayment ? 'Payment due ' : 'Statement closes ') + dueDateFormat.format(date)
      : (isPayment ? 'Payment due date not set' : 'Statement closing date not set')}</span>
    {daysUntilDue === 0 && <strong>Due today</strong>}
    {daysUntilDue !== null && daysUntilDue >= 1 && daysUntilDue <= 7 && <strong>Due soon</strong>}
    {onSave && (editing
      ? <form className="expense-form" onSubmit={submit}>
        <label>{label} for {card.name}
          <input type="date" name={field} min="0001-01-01" max="9999-12-31"
            defaultValue={card[field] ?? ''} readOnly={saving} />
        </label>
        <span>Leave the date blank to clear it.</span>
        {failed && <p role="alert">Could not save the {label.toLowerCase()}. Try again.</p>}
        <div className="card-due-date-actions">
          <button type="submit" className="save-expense" disabled={saving}>
            {saving ? 'Saving…' : 'Save ' + label.toLowerCase()}
          </button>
          {date && <button type="button" className="text-btn" disabled={saving}
            aria-label={'Clear ' + label.toLowerCase() + ' for ' + card.name}
            onClick={() => void save(null)}>Clear</button>}
          <button type="button" className="text-btn" disabled={saving} onClick={() => setEditing(false)}>Cancel</button>
        </div>
      </form>
      : <button type="button" className="text-btn" aria-label={'Edit ' + label.toLowerCase() + ' for ' + card.name}
        onClick={() => { setFailed(false); setEditing(true); }}>Edit {label.toLowerCase()}</button>)}
  </div>;
}

const syncTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function CardBalance({ snapshot }: { snapshot: CardSnapshot | null }) {
  const opening = snapshot?.manual_opening_balance_cents;
  const cents = snapshot?.current_balance_cents;
  return <div>
    <span>Current balance</span>
    <strong className="mono">{cents == null ? 'Unavailable' : money(cents / 100)}</strong>
    <span>{opening != null ? 'Opening balance ' + money(opening / 100) : snapshot?.balance_synced_at
      ? 'Last synced ' + syncTime.format(new Date(snapshot.balance_synced_at))
      : 'Balance hasn’t synced yet'}</span>
  </div>;
}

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
        .select('id, name, manual_due_date, statement_closing_date, credit_cards(last_four, manual_opening_balance_cents, current_balance_cents, balance_synced_at)')
        .eq('household_id', householdId).eq('owner_profile_id', userId).eq('kind', 'credit_card')
        .order('name').order('id').abortSignal(request.signal).returns<Card[]>();
      if (error) throw error;
      const loaded = data.map((card) => ({
        ...card,
        credit_cards: Array.isArray(card.credit_cards) ? card.credit_cards[0] ?? null : card.credit_cards,
      }));
      const manualCards = loaded.filter((card) => card.credit_cards?.manual_opening_balance_cents != null);
      if (manualCards.length) {
        const balances = await supabase.from('manual_card_balances')
          .select('account_id, current_balance_cents')
          .in('account_id', manualCards.map((card) => card.id))
          .abortSignal(request.signal)
          .returns<{ account_id: string; current_balance_cents: number }[]>();
        if (balances.error) throw balances.error;
        const byId = new Map(balances.data.map((row) => [row.account_id, row.current_balance_cents]));
        for (const card of manualCards) {
          if (card.credit_cards) card.credit_cards.current_balance_cents = byId.get(card.id) ?? null;
        }
      }
      if (!request.signal.aborted) {
        setCards(loaded);
        setFailed(false);
      }
    }
    loadCards().catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [householdId, userId, revision, attempt]);

  async function saveCardDate(id: string, field: DateField, value: string | null) {
    if (!supabase) throw new Error('Supabase is unavailable.');
    const { data, error } = await supabase.from('accounts')
      .update({ [field]: value })
      .eq('id', id).eq('household_id', householdId).eq('owner_profile_id', userId).eq('kind', 'credit_card')
      .select(field).single();
    if (error) throw error;
    setCards((current) => current?.map((card) => card.id === id
      ? { ...card, ...data }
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
        </div>
        <CardBalance snapshot={card.credit_cards} />
        <CardDate card={card} field="manual_due_date" today={today}
          onSave={editable ? (date) => saveCardDate(card.id, 'manual_due_date', date) : undefined} />
        <CardDate card={card} field="statement_closing_date" today={today}
          onSave={editable ? (date) => saveCardDate(card.id, 'statement_closing_date', date) : undefined} />
      </li>
    ))}
  </ul>;
}
