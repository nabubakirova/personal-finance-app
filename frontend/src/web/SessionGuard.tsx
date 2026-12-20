import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

const minutes = Number(process.env.EXPO_PUBLIC_SESSION_TIMEOUT_MINUTES);
const timeout = (Number.isFinite(minutes) && minutes >= 1 ? minutes : 15) * 60_000;
const warning = Math.min(60_000, timeout / 2);

export async function signOutSession(client: SupabaseClient, scope: 'local' | 'global') {
  try {
    const { error } = await client.auth.signOut({ scope });
    if (!error) return null;
  } catch {
    // Keep network errors out of the UI.
  }
  return scope === 'global'
    ? 'Could not sign out from all devices. Please try again.'
    : 'Could not sign out. Try again.';
}

export function SessionGuard({ client, sessionKey, children }: {
  client: SupabaseClient;
  sessionKey: string;
  children: ReactNode;
}) {
  const [seconds, setSeconds] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const stay = useRef(() => {});
  const leave = useRef(() => {});

  useEffect(() => {
    const key = 'our-finance-activity:' + sessionKey;
    let last = 0;
    let locked = false;
    let timer: number;

    function record(time: number) {
      last = time;
      try { localStorage.setItem(key, String(time)); } catch { /* Tab-only fallback. */ }
    }

    function lock() {
      if (locked) return;
      locked = true;
      window.clearTimeout(timer);
      record(Date.now() - timeout);
      setSeconds(0);
      void signOutSession(client, 'local').then(setError);
    }

    // Check the actual deadline before accepting input, including after sleep.
    function check(action: 'activity' | 'stay' | 'check' = 'check') {
      if (locked) return;
      const now = Date.now();
      try {
        const shared = Number(localStorage.getItem(key));
        if (shared > 0 && shared <= now) last = shared;
      } catch { /* Use the timestamp held in this tab. */ }
      if (!last) record(now);
      let remaining = last + timeout - now;
      if (remaining <= 0) return lock();
      if (action === 'stay' || (action === 'activity' && remaining > warning)) {
        record(now);
        remaining = timeout;
      }
      const prompt = remaining <= warning;
      setSeconds(prompt ? Math.ceil(remaining / 1000) : null);
      window.clearTimeout(timer);
      timer = window.setTimeout(check, prompt ? Math.min(1000, remaining) : remaining - warning);
    }

    const sync = () => check();
    const activity = () => check('activity');
    const storage = (event: StorageEvent) => { if (event.key === key) sync(); };
    stay.current = () => check('stay');
    leave.current = lock;
    const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'];
    for (const event of events) window.addEventListener(event, activity, { passive: true });
    window.addEventListener('storage', storage);
    window.addEventListener('pageshow', sync);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      window.clearTimeout(timer);
      for (const event of events) window.removeEventListener(event, activity);
      window.removeEventListener('storage', storage);
      window.removeEventListener('pageshow', sync);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [client, sessionKey]);

  const showing = seconds !== null && seconds > 0;
  useEffect(() => {
    if (showing) dialog.current?.showModal();
    else dialog.current?.close();
  }, [showing]);

  if (seconds === 0) return (
    <div className="fintech auth-page">
      <main className="glass auth-card">
        <h1>Session locked</h1>
        {error ? <>
          <p role="alert">{error}</p>
          <button className="account-signout" onClick={() => {
            setError(null);
            void signOutSession(client, 'local').then(setError);
          }}>Retry sign out</button>
        </> : <p role="status">Signing out…</p>}
      </main>
    </div>
  );

  return <>
    {children}
    <div className="fintech" style={{ display: 'contents' }}>
      <dialog ref={dialog} className="glass mobile-dialog" aria-labelledby="idle-title"
        aria-describedby="idle-description" onCancel={event => event.preventDefault()}>
        <div className="expense-form">
          <h2 id="idle-title">Still there?</h2>
          <p id="idle-description">For your privacy, you’ll be signed out in <strong role="timer">{seconds} {seconds === 1 ? 'second' : 'seconds'}</strong>.</p>
          <button className="save-expense" onClick={() => stay.current()}>Stay signed in</button>
          <button className="account-signout" onClick={() => leave.current()}>Sign out now</button>
        </div>
      </dialog>
    </div>
  </>;
}
