import { useEffect, useRef, useState } from 'react';
import { bankingRequest } from './banking';
import type { BankingConnection, BankSyncResult } from './banking';
import { Icon } from './Icon';
import { SimplefinConnect, SimplefinConnection } from './SimplefinConnection';

export function BankConnections({ householdId, userId, onSynced }: {
  householdId: string;
  userId: string;
  onSynced: () => void;
}) {
  const [connections, setConnections] = useState<BankingConnection[]>();
  const [loadError, setLoadError] = useState('');
  const [syncError, setSyncError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const syncRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    const request = new AbortController();
    setLoadError('');
    bankingRequest<BankingConnection[]>('/connections', userId, request.signal)
      .then((data) => {
        if (!Array.isArray(data)) throw new Error('Could not load bank connections.');
        if (!request.signal.aborted) setConnections(data.filter((connection) => connection.household_id === householdId));
      })
      .catch((error) => { if (!request.signal.aborted) setLoadError(error.message); });
    return () => request.abort();
  }, [householdId, userId, attempt]);

  useEffect(() => () => syncRequest.current?.abort(), []);

  async function sync(connection: BankingConnection) {
    // Guard against duplicate clicks before React has rendered the disabled button.
    if (syncRequest.current) return;
    const request = new AbortController();
    syncRequest.current = request;
    setSyncing(connection.id);
    setSyncError('');
    setMessage('');
    try {
      const result = await bankingRequest<BankSyncResult>(`/connections/${connection.id}/sync`, userId, request.signal, 'POST');
      if (request.signal.aborted) return;
      setConnections((current) => current?.map((item) => item.id === connection.id ? {
        ...item, imported_count: result.imported_records, review_count: result.review_records,
      } : item));
      setMessage(result.ready
        ? `Sync complete. ${result.created_transactions} transactions added, ${result.updated_transactions} updated. ${result.review_records} bank records need review.`
        : 'Your bank is preparing its transaction history. Try syncing again shortly.');
      onSynced();
    } catch (error) {
      if (!request.signal.aborted) setSyncError(error instanceof Error ? error.message : 'Sync could not complete. Please try again.');
    } finally {
      syncRequest.current = null;
      if (!request.signal.aborted) setSyncing(null);
    }
  }

  if (loadError) return <div><p role="alert">{loadError}</p><button className="text-btn" type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button></div>;
  if (!connections) return <p role="status">Loading bank connections…</p>;

  return <>
    {!connections.length && <p className="budget-description">No bank connections saved for you in this household yet.</p>}
    <ul className="bank-connections">
      {connections.map((connection) => <li key={connection.id} aria-busy={syncing === connection.id}>
        <span className="bank-connection-mark"><Icon name="Bank" /></span>
        <div className="bank-connection-copy">
          <strong>{connection.institution_name}</strong>
          <span>{connection.provider === 'plaid' ? 'Plaid' : 'SimpleFIN'} · {connection.environment === 'sandbox' ? 'Sandbox' : 'Connected'}</span>
          <span>{connection.account_count} accounts · {connection.imported_count} imported transactions · {connection.review_count} need review</span>
        </div>
        {connection.provider === 'plaid' && connection.environment === 'sandbox' && <button
          className="primary-action" type="button" disabled={syncing !== null}
          aria-label={`Sync ${connection.institution_name}`} onClick={() => sync(connection)}
        >{syncing === connection.id ? 'Syncing…' : 'Sync'}</button>}
        {connection.provider === 'simplefin' && <SimplefinConnection connectionId={connection.id} userId={userId}
          onChanged={() => { setAttempt((value) => value + 1); onSynced(); }} />}
      </li>)}
    </ul>
    {syncError && <p className="bank-sync-status" role="alert">{syncError}</p>}
    <p className="bank-sync-status" role="status">{message}</p>
    {!connections.some((connection) => connection.provider === 'simplefin') && <SimplefinConnect userId={userId} householdId={householdId}
      onConnected={() => setAttempt((value) => value + 1)} />}
  </>;
}
