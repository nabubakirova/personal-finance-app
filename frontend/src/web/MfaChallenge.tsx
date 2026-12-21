import { useState } from 'react';
import type { FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { signOutSession } from './SessionGuard';

type Factor = { id: string; friendly_name?: string };

export function MfaChallenge({ client, factors, retry }: {
  client: SupabaseClient;
  factors: Factor[];
  retry: () => void;
}) {
  const [factorId, setFactorId] = useState(factors[0]?.id);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !factorId) return;
    const code = String(new FormData(event.currentTarget).get('code') ?? '').trim();
    if (!/^[0-9]{6}$/.test(code)) return setError('Enter all six digits.');
    event.currentTarget.reset();
    setError('');
    setPending(true);
    try {
      const result = await client.auth.mfa.challengeAndVerify({ factorId, code });
      // AuthGate checks the new session before it can render the workspace.
      if (!result.error) return;
      if (result.error.status === 429) {
        setError('Too many attempts. Wait a few minutes before trying again.');
      } else if (['mfa_verification_failed', 'mfa_verification_rejected', 'mfa_challenge_expired'].includes(result.error.code ?? '')) {
        setError('That code is incorrect or expired. Try the latest code from your app.');
      } else {
        setError('Could not verify your code. Please try again or sign out.');
      }
    } catch {
      setError('Could not reach the authentication service. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="expense-form auth-form" onSubmit={verify}>
      {factors.length ? <>
        <p>Enter the current code from your authenticator app to finish signing in.</p>
        {factors.length > 1 && <label>Authenticator
          <select disabled={pending} value={factorId} onChange={event => setFactorId(event.target.value)}>
            {factors.map((factor, index) => <option key={factor.id} value={factor.id}>
              {factor.friendly_name || `Authenticator ${index + 1}`}
            </option>)}
          </select>
        </label>}
        <label>Six-digit code
          <input name="code" type="text" inputMode="numeric" autoComplete="one-time-code"
            required maxLength={6} disabled={pending} onChange={() => setError('')} />
        </label>
        <button className="save-expense" type="submit" disabled={pending}>{pending ? 'Please wait…' : 'Verify code'}</button>
      </> : <>
        <p role="alert">We couldn’t confirm your sign-in. Check your connection and try again.</p>
        <button className="save-expense" type="button" disabled={pending} onClick={retry}>Retry</button>
      </>}
      {error && <p role="alert">{error}</p>}
      <button className="auth-switch" type="button" disabled={pending} onClick={async () => {
        setPending(true);
        setError(await signOutSession(client, 'local') ?? '');
        setPending(false);
      }}>Sign out</button>
    </form>
  );
}
