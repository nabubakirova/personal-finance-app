import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

const factorName = 'Our Finance authenticator';
type Setup = { id: string; qr: string };

export function MfaEnrollmentDialog({ client, onClose }: {
  client: SupabaseClient;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const mfa = client.auth.mfa;
  const [linked, setLinked] = useState<boolean>();
  const [setup, setSetup] = useState<Setup>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    void mfa.listFactors().then(({ data, error }) => {
      if (!active) return;
      if (error) setError('Could not check your authenticator. Close and try again.');
      else setLinked(data.totp.length > 0);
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
      if (factors.data.totp.length) return setLinked(true);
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

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !setup) return;
    const code = String(new FormData(event.currentTarget).get('code') ?? '').trim();
    if (!/^[0-9]{6}$/.test(code)) return setError('Enter all six digits.');
    event.currentTarget.reset();
    setPending(true);
    setError('');
    try {
      const { error } = await mfa.challengeAndVerify({ factorId: setup.id, code });
      if (!error) {
        setSetup(undefined);
        setLinked(true);
      } else if (error.status === 429) {
        setError('Too many attempts. Wait a few minutes before trying again.');
      } else if (error.code === 'mfa_verification_failed' || error.code === 'mfa_verification_rejected') {
        setError('That code is incorrect or expired. Try the latest code from your app.');
      } else {
        setError('Could not verify the code. Close and restart setup.');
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
        {linked === undefined ? (!error && <p role="status">Checking your authenticator…</p>) : linked ? (
          <p role="status">Authenticator linked and verified.</p>
        ) : setup ? <>
          <p>Scan this QR code in your authenticator app. Keep it private.</p>
          <img className="mfa-qr" src={setup.qr} alt="Scan with your authenticator app" />
          <label>Six-digit code
            <input name="code" type="text" inputMode="numeric" autoComplete="one-time-code"
              required maxLength={6} disabled={pending} onChange={() => setError('')} />
          </label>
        </> : <p>Link an authenticator app, such as Google Authenticator, to generate six-digit codes.</p>}
        {error && <p role="alert">{error}</p>}
        {linked === false && (setup
          ? <button className="save-expense" type="submit" disabled={pending}>{pending ? 'Please wait…' : 'Verify code'}</button>
          : <button className="save-expense" type="button" disabled={pending} onClick={start}>{pending ? 'Starting…' : 'Set up authenticator'}</button>)}
        <button className="account-signout" type="button" disabled={pending} onClick={close}>{linked ? 'Done' : 'Cancel'}</button>
      </form>
    </dialog>
  );
}
