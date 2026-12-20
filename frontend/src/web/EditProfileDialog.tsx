import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { WorkspaceAccount } from './AuthGate';

export function EditProfileDialog({ account, onClose }: {
  account: WorkspaceAccount;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(account.displayName);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const trimmed = name.trim();
    if (!trimmed || Array.from(trimmed).length > 80) {
      setError('Enter a display name between 1 and 80 characters.');
      return;
    }
    setPending(true);
    setError('');
    try {
      await account.updateDisplayName(trimmed);
      setSaved(true);
    } catch {
      setError('Could not save your profile. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog ref={dialog} className="glass mobile-dialog" aria-labelledby="profile-title"
      onCancel={event => { if (pending) event.preventDefault(); }} onClose={onClose}>
      <div className="dialog-heading">
        <h2 id="profile-title">Edit profile</h2>
        <button type="button" aria-label="Close" disabled={pending} onClick={() => dialog.current?.close()}>×</button>
      </div>
      {saved ? <div className="expense-form">
        <p role="status">Profile saved.</p>
        <button className="save-expense" type="button" onClick={() => dialog.current?.close()}>Done</button>
      </div> : (
        <form className="expense-form auth-form" onSubmit={submit}>
          <label>Display name
            <input autoComplete="nickname" value={name} disabled={pending} required
              aria-describedby="name-help" onChange={event => { setName(event.target.value); setError(''); }} />
          </label>
          <small id="name-help">Use 1–80 characters.</small>
          <label>Email<input type="email" value={account.email} readOnly /></label>
          {error && <p role="alert">{error}</p>}
          <button className="save-expense" type="submit" disabled={pending}>{pending ? 'Saving…' : 'Save changes'}</button>
          <button className="account-signout" type="button" disabled={pending} onClick={() => dialog.current?.close()}>Cancel</button>
        </form>
      )}
    </dialog>
  );
}
