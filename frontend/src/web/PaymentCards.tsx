import { useEffect, useState } from 'react';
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
  credit_cards: CardSnapshot | CardSnapshot[] | null;
};

const syncTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function PaymentCards({ householdId, userId, revision }: {
  householdId: string;
  userId: string;
  revision: number;
}) {
  const [cards, setCards] = useState<Array<Omit<Card, "credit_cards"> & { credit_cards: CardSnapshot | null }>>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    async function loadCards() {
      if (!supabase) throw new Error('Supabase is unavailable.');
      const { data, error } = await supabase.from('accounts')
        .select('id, name, credit_cards(last_four, current_balance_cents, balance_synced_at)')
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

  if (failed) return <div>
    <p role="alert">Could not load your cards.</p>
    <button type="button" className="text-btn" onClick={() => {
      setFailed(false);
      setAttempt((value) => value + 1);
    }}>Try again</button>
  </div>;
  if (!cards) return <p role="status">Loading your cards…</p>;
  if (cards.length === 0) return <p>No credit cards are set up for your account.</p>;

  return <ul className="investment-list" aria-label="Your credit cards">
    {cards.map(({ id, name, credit_cards: snapshot }) => (
      <li key={id}>
        <div>
          <strong>{name}</strong>
          {snapshot?.last_four && <span>Ending in {snapshot.last_four}</span>}
          <span>{snapshot?.balance_synced_at
            ? 'Last synced ' + syncTime.format(new Date(snapshot.balance_synced_at))
            : 'Balance hasn’t synced yet'}</span>
        </div>
        <div>
          <span>Current balance</span>
          <strong className="mono">{snapshot?.current_balance_cents == null
            ? 'Unavailable' : money(snapshot.current_balance_cents / 100)}</strong>
        </div>
      </li>
    ))}
  </ul>;
}
