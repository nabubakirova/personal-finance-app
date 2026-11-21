import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { bankingRequest } from './banking';

type Kind = 'checking' | 'savings' | 'credit_card' | 'investment';
type SourceAccount = { key: string; name: string; currency: string; linked_account_id: string | null };
type Accounts = {
  accounts: SourceAccount[];
  existing_accounts: { id: string; name: string; kind: Kind }[];
  fetched_at: string;
};
type Review = {
  key: string; revision: string; description: string; account: string; amount: string;
  currency: string; posted: number; status: string; classification: string | null;
};
type Sync = { received_records: number; unlinked_records: number; review_records: number; pending_records: number; cached: boolean };
const kinds: { value: Kind; label: string }[] = [
  { value: 'checking', label: 'Checking' }, { value: 'savings', label: 'Savings' },
  { value: 'credit_card', label: 'Credit card' }, { value: 'investment', label: 'Investment' },
];

export function SimplefinConnect({ userId, householdId, onConnected }: {
  userId: string; householdId: string; onConnected: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function connect(event: FormEvent) {
    event.preventDefault();
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError('');
    try {
      await bankingRequest('/simplefin/connect', userId, controller.signal, 'POST', {
        household_id: householdId, ...(token.trim() ? { setup_token: token.trim() } : {}),
      });
      if (!controller.signal.aborted) { setToken(''); setOpen(false); onConnected(); }
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Could not connect.');
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="simplefin-setup">
    <button className="text-btn" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Connect SimpleFIN demo</button>
    {open && <form className="expense-form" onSubmit={connect} aria-busy={busy}>
      <p>Try fictional bank data. Leave the token blank to use the official demo automatically. Real bank setup tokens are not accepted yet.</p>
      <label>Official demo setup token (optional)
        <input type="password" autoComplete="off" spellCheck={false} maxLength={4096} value={token} disabled={busy} onChange={(e) => setToken(e.target.value)} />
      </label>
      <p>Saved access credentials are encrypted on the backend. Reconnecting reuses your existing demo connection.</p>
      {error && <p role="alert">{error}</p>}
      <button className="primary-action" disabled={busy} type="submit">{busy ? 'Connecting…' : 'Connect demo'}</button>
    </form>}
  </div>;
}

function LinkAccount({ account, choices, disabled, onLink }: {
  account: SourceAccount; choices: Accounts['existing_accounts']; disabled: boolean;
  onLink: (key: string, kind: Kind, target: string) => Promise<void>;
}) {
  const [kind, setKind] = useState<Kind | ''>('');
  const [target, setTarget] = useState('');
  return <form className="simplefin-account" onSubmit={(event) => {
    event.preventDefault();
    if (kind) void onLink(account.key, kind, target);
  }}>
    <div><strong>{account.name}</strong><span>{account.currency}{account.linked_account_id ? ' · Linked' : ''}</span></div>
    {!account.linked_account_id && account.currency === 'USD' && <>
      <label>App account<select value={target} disabled={disabled} onChange={(event) => {
        setTarget(event.target.value);
        const chosen = choices.find((a) => a.id === event.target.value);
        setKind(chosen?.kind ?? '');
      }}><option value="">Create a new account</option>{choices.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      <label>Confirm account type<select required value={kind} disabled={disabled || Boolean(target)} onChange={(e) => setKind(e.target.value as Kind)}>
        <option value="">Choose type</option>{kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
      </select></label>
      <button type="submit" className="primary-action" disabled={disabled || !kind}>Link account</button>
    </>}
    {account.currency !== 'USD' && <p>Only USD accounts are supported.</p>}
  </form>;
}

function ReviewRow({ row, busy, onSave }: { row: Review; busy: boolean; onSave: (row: Review, decision: string) => Promise<void> }) {
  const [decision, setDecision] = useState(row.classification || 'unreviewed');
  useEffect(() => setDecision(row.classification || 'unreviewed'), [row.revision, row.classification]);
  const amount = Number(row.amount);
  const pending = row.status === 'pending';
  return <form className="simplefin-review-row" onSubmit={(e) => { e.preventDefault(); void onSave(row, decision); }}>
    <div><strong>{row.description}</strong><span>{row.account} · {row.posted > 0 ? new Date(row.posted * 1000).toLocaleDateString('en-US', { timeZone: 'UTC' }) : 'Not posted'}</span>
      <span>{row.status === 'imported' ? 'In reports' : row.classification === 'refund' ? 'Refund held for reconciliation' : row.classification === 'transfer' ? 'Transfer excluded from reports' : row.status.replaceAll('_', ' ')}</span>
    </div>
    <strong className="simplefin-amount">{Number.isFinite(amount) ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', signDisplay: 'always' }).format(amount) : 'Invalid amount'} {row.currency}</strong>
    <label>Classification<select aria-label={`Classification for ${row.description}`} value={decision} disabled={busy || pending || row.currency !== 'USD'} onChange={(e) => setDecision(e.target.value)}>
      <option value="unreviewed">Needs review</option>
      <option value="expense" disabled={amount >= 0}>Purchase / expense</option>
      <option value="income" disabled={amount <= 0}>Confirmed income</option>
      <option value="transfer">Transfer / card payment</option>
      <option value="refund">Refund — keep for review</option>
    </select></label>
    <button type="submit" className="primary-action" disabled={busy || pending || row.currency !== 'USD' || decision === (row.classification || 'unreviewed')}>Save classification</button>
  </form>;
}

export function SimplefinConnection({ connectionId, userId, onChanged }: {
  connectionId: string; userId: string; onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState<Accounts>();
  const [rows, setRows] = useState<Review[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const base = `/simplefin/${connectionId}`;

  async function load(signal: AbortSignal) {
    const [nextAccounts, nextRows] = await Promise.all([
      bankingRequest<Accounts>(`${base}/accounts`, userId, signal),
      bankingRequest<Review[]>(`${base}/review`, userId, signal),
    ]);
    if (!signal.aborted) { setAccounts(nextAccounts); setRows(nextRows); }
  }

  async function action(path?: string, body?: unknown) {
    if (request.current) return;
    const controller = new AbortController(); request.current = controller;
    setBusy(true); setError(''); setMessage('');
    try {
      if (path) {
        const result = await bankingRequest<Sync & { message?: string }>(`${base}/${path}`, userId, controller.signal, 'POST', body);
        if (controller.signal.aborted) return;
        setMessage(path === 'sync' ? `Demo sync complete. ${result.received_records} records received; ${result.review_records} need review; ${result.pending_records} pending. ${result.unlinked_records} skipped because their accounts are not linked.${result.cached ? ' Using cached demo data.' : ''}` : result.message || 'Account linked. Use Sync demo to download its transactions.');
        onChanged();
      }
      await load(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Could not complete this action.');
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="simplefin-manage">
    <button className="text-btn" type="button" aria-expanded={open} onClick={() => {
      setOpen(!open); if (!open) void action();
    }}>Accounts & transaction review</button>
    {open && <div className="simplefin-panel" aria-busy={busy}>
      <p>1. Link accounts. 2. Sync demo data. 3. Review money movements before adding them to reports.</p>
      <p>Demo data may have older dates. Repeated syncs use cached data for up to one hour.</p>
      {accounts?.accounts.map((account) => <LinkAccount key={account.key} account={account} choices={accounts.existing_accounts} disabled={busy}
        onLink={(key, kind, target) => action('link', { provider_key: key, kind, account_id: target || null })} />)}
      {accounts && !accounts.accounts.length && <p>No accounts were supplied by the demo.</p>}
      {accounts && <button className="primary-action" type="button" disabled={busy || !accounts.accounts.some((a) => a.linked_account_id)} onClick={() => void action('sync')}>{busy ? 'Working…' : 'Sync demo'}</button>}
      {accounts && <p className="simplefin-meta">Last demo download: {new Date(accounts.fetched_at).toLocaleString()}</p>}
      <h3>Transaction review</h3>
      <p>Positive amounts are money in; they may be income, refunds or transfers. Transfers and refunds stay out of reports. Refund reconciliation comes later.</p>
      {rows?.map((row) => <ReviewRow key={row.key} row={row} busy={busy} onSave={(record, classification) => action('review', { key: record.key, revision: record.revision, classification })} />)}
      {rows?.length === 0 && <p>No transactions yet. Link an account, then sync the demo.</p>}
      {rows?.length === 100 && <p>Showing the most recent 100 bank records.</p>}
      {busy && <p role="status">Working with your demo connection…</p>}
      {error && <><p role="alert">{error}</p><button className="text-btn" disabled={busy} type="button" onClick={() => void action()}>Refresh details</button></>}
      <p role="status">{message}</p>
    </div>}
  </div>;
}
