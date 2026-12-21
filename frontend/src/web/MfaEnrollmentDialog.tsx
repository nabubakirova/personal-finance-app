import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

const factorName = 'Our Finance authenticator';
type Authenticator = { id: string; friendly_name?: string };
type Setup = { id: string; qr: string };

export function MfaEnrollmentDialog({ client, onClose, onRemoved }: {
  client: SupabaseClient;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const mfa = client.auth.mfa;
  const [factors, setFactors] = useState<Authenticator[]>();
  const [removing, setRemoving] = useState<Authenticator>();
  const [removed, setRemoved] = useState(false);
  const [setup, setSetup] = useState<Setup>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    void mfa.listFactors().then(({ data, error }) => {
      if (!active) return;
      if (error) setError('Could not check your authenticator. Close and try again.');
      else setFactors(data.totp);
    }).catch(() => {
      if (active) setError('Could not check your authenticator. Close and try again.');
    });
    return () => { active = false; };
  }, [mfa]);

  async function start() {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      // A reload during setup can leave our unverified factor behind.
      const factors = await mfa.listFactors();
      if (factors.error) throw factors.error;
      if (factors.data.totp.length) return setFactors(factors.data.totp);
      const unfinished = factors.data.all.find(f => f.factor_type === 'totp' &&
        f.status === 'unverified' && f.friendly_name === factorName);
      if (unfinished) {
        const result = await mfa.unenroll({ factorId: unfinished.id });
        if (result.error) throw result.error;
      }
      const { data, error } = await mfa.enroll({ factorType: 'totp', friendlyName: factorName, issuer: 'Our Finance' });
      if (error) throw error;
      setSetup({ id: data.id, qr: data.totp.qr_code });
    } catch {
      setError('Could not start setup. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  async function removeVerified(factorId: string) {
    try {
      const result = await mfa.unenroll({ factorId });
      if (result.error) throw result.error;
    } catch {
      setError('Could not confirm removal. Close and reopen this dialog to check your authenticator.');
      return;
    }

    // A session refresh can remount the dashboard while AuthGate rechecks access.
    setRemoved(true);
    setRemoving(undefined);
    try {
      const result = await client.auth.refreshSession();
      if (result.error || !result.data.session) throw new Error('Session unavailable');
      onRemoved();
      onClose();
    } catch {
      setError('Authenticator removed. Sign out and sign back in to refresh your session.');
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = removing ?? setup;
    if (pending || !target) return;
    const code = String(new FormData(event.currentTarget).get('code') ?? '').trim();
    if (!/^[0-9]{6}$/.test(code)) return setError('Enter all six digits.');
    event.currentTarget.reset();
    setPending(true);
    setError('');
    try {
      const { error } = await mfa.challengeAndVerify({ factorId: target.id, code });
      if (!error) {
        if (removing) {
          await removeVerified(removing.id);
        } else {
          setSetup(undefined);
          setFactors([{ id: target.id, friendly_name: factorName }]);
        }
      } else if (error.status === 429) {
        setError('Too many attempts. Wait a few minutes before trying again.');
      } else if (error.code === 'mfa_verification_failed' || error.code === 'mfa_verification_rejected') {
        setError('That code is incorrect or expired. Try the latest code from your app.');
      } else {
        setError('Could not verify the code. Close and try again.');
      }
    } catch {
      setError('Could not reach the authentication service. Try again.');
    } finally {
      setPending(false);
    }
  }

  async function close() {
    if (pending) return;
    if (setup) {
      setPending(true);
      try {
        const factors = await mfa.listFactors();
        if (factors.data?.all.some(f => f.id === setup.id && f.status === 'unverified')) {
          await mfa.unenroll({ factorId: setup.id });
        }
      } catch {
        // The next setup can clean up an interrupted enrollment.
      }
    }
    dialog.current?.close();
  }

  return (
    <dialog ref={dialog} className="glass mobile-dialog" aria-labelledby="mfa-title"
      onCancel={event => { event.preventDefault(); void close(); }} onClose={onClose}>
      <div className="dialog-heading">
        <h2 id="mfa-title">Two-factor authentication</h2>
        <button type="button" aria-label="Close" disabled={pending} onClick={close}>×</button>
      </div>
      <form className="expense-form auth-form" onSubmit={verify}>
        {removed ? (pending && <p role="status">Authenticator removed. Refreshing your session…</p>)
          : removing ? <>
            <p>Remove {removing.friendly_name || 'this authenticator'}? You won’t be able to use it to sign in.</p>
            <p>If this is your last sign-in factor, your password alone will be enough to sign in.
              Enter a new code from this authenticator to confirm.</p>
          </> : setup ? <>
            <p>Scan this QR code in your authenticator app. Keep it private.</p>
            <img className="mfa-qr" src={setup.qr} alt="Scan with your authenticator app" />
          </> : !factors ? (!error && <p role="status">Checking your authenticator…</p>)
          : factors.length ? <>
            <p role="status">Authenticator linked and verified.</p>
            {factors.map((factor, index) => (
              <button key={factor.id} className="account-signout" type="button" disabled={pending}
                onClick={() => { setError(''); setRemoving(factor); }}>
                Remove authenticator{factors.length > 1 && ` — ${factor.friendly_name || 'Device'} (#${index + 1})`}
              </button>
            ))}
          </> : <>
            <p>Link an authenticator app, such as Google Authenticator, to generate six-digit codes.</p>
            <button className="save-expense" type="button" disabled={pending} onClick={start}>
              {pending ? 'Starting…' : 'Set up authenticator'}
            </button>
          </>}
        {(setup || removing) && <label>Six-digit code
          <input name="code" type="text" inputMode="numeric" autoComplete="one-time-code"
            required maxLength={6} disabled={pending} onChange={() => setError('')} />
        </label>}
        {error && <p role="alert">{error}</p>}
        {(setup || removing) && <button className="save-expense" type="submit" disabled={pending}>
          {pending ? 'Please wait…' : removing ? 'Confirm removal' : 'Verify code'}
        </button>}
        <button className="account-signout" type="button" disabled={pending} onClick={close}>
          {removed || (factors?.length && !removing) ? 'Done' : 'Cancel'}
        </button>
      </form>
    </dialog>
  );
}
