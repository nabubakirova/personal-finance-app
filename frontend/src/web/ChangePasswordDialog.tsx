import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { supabase } from './supabase';

export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !supabase) return;
    const fields = new FormData(event.currentTarget);
    const current = String(fields.get('current') ?? '');
    const password = String(fields.get('password') ?? '');
    if (!current) return setError('Enter your current password.');
    if (password.length < 8) return setError('Use at least 8 characters.');
    if (password !== fields.get('confirm')) return setError('The passwords do not match.');
    if (password === current) return setError('Choose a different password.');

    setPending(true);
    setError('');
    try {
      const { error } = await supabase.auth.updateUser({ current_password: current, password });
      if (!error) setDone(true);
      else if (error.status === 429) setError('Too many attempts. Wait a few minutes and try again.');
      else if (error.code === 'weak_password') setError('Choose a stronger password.');
      else if (error.code === 'same_password') setError('Choose a different password.');
      else if (error.code === 'reauthentication_needed' || error.status === 401) {
        setError('Sign in again before changing your password.');
      } else setError('Could not change your password. Check your current password and try again.');
    } catch {
      setError('Could not connect. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog ref={dialog} className="glass mobile-dialog" aria-labelledby="change-password-title"
      onCancel={event => { if (pending) event.preventDefault(); }} onClose={onClose}>
      <div className="dialog-heading">
        <h2 id="change-password-title">Change password</h2>
        <button type="button" aria-label="Close" disabled={pending} onClick={() => dialog.current?.close()}>×</button>
      </div>
      {done ? <div className="expense-form">
        <p role="status">Password changed. Use your new password next time you sign in.</p>
        <button className="save-expense" type="button" onClick={() => dialog.current?.close()}>Done</button>
      </div> : (
        <form className="expense-form auth-form" onSubmit={submit}>
          <label>Current password<input name="current" type="password" autoComplete="current-password" required /></label>
          <label>New password<input name="password" type="password" autoComplete="new-password"
            aria-describedby="new-password-help" required /></label>
          <small id="new-password-help">Use at least 8 characters.</small>
          <label>Confirm new password<input name="confirm" type="password" autoComplete="new-password" required /></label>
          {error && <p role="alert">{error}</p>}
          <button className="save-expense" type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save password'}</button>
        </form>
      )}
    </dialog>
  );
}
