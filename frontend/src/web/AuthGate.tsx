import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { SupabaseClient, User } from '@supabase/supabase-js';

import { supabase } from './supabase';

export type WorkspaceAccount = {
  userId: string;
  displayName: string;
  household: string | null;
  householdId: string | null;
  signOut: () => Promise<string | null>;
};

function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="fintech auth-page">
      <main className="glass auth-card">
        <div className="brand-web"><img className="owl-logo" src="./icons/owl-logo.png" alt="" /><strong>Our Finance</strong></div>
        <h1>{title}</h1>
        {children}
      </main>
    </div>
  );
}

function SignIn({ client }: { client: SupabaseClient }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError('');
    try {
      const result = await client.auth.signInWithPassword({
        email: String(data.get('email') ?? '').trim(),
        password: String(data.get('password') ?? ''),
      });
      if (result.error) {
        setError(result.error.code === 'invalid_credentials'
          ? 'That email and password did not match. Try again.'
          : 'Sign-in is unavailable. Check that local Supabase is running and try again.');
      }
    } catch {
      setError('Sign-in is unavailable. Check that local Supabase is running and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthCard title="Sign in">
      <p>Use one of the accounts you created in Supabase Studio.</p>
      <form className="expense-form auth-form" onSubmit={submit}>
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p role="alert">{error}</p>}
        <button className="save-expense" type="submit" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </AuthCard>
  );
}

function AccountWorkspace({ client, user, children }: {
  client: SupabaseClient;
  user: User;
  children: (account: WorkspaceAccount) => ReactNode;
}) {
  const [data, setData] = useState<Omit<WorkspaceAccount, 'signOut'>>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  async function signOut() {
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      return error ? 'Could not sign out. Try again.' : null;
    } catch {
      return 'Could not sign out. Try again.';
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    async function loadAccount() {
      try {
        // These reads use the current session and the policies from the database migration.
        const [profile, household] = await Promise.all([
          client.from('profiles').select('display_name').eq('id', user.id).abortSignal(controller.signal).maybeSingle(),
          client.from('households').select('id, name').order('name').order('id').limit(1).abortSignal(controller.signal).maybeSingle(),
        ]);
        if (controller.signal.aborted) return;
        if (profile.error || household.error) throw new Error('Workspace data is unavailable');
        if (!profile.data) {
          setError('This login has no app profile yet. Add its profile in Supabase Studio, then retry.');
          return;
        }
        setData({
          userId: user.id,
          displayName: profile.data.display_name,
          household: household.data?.name ?? null,
          householdId: household.data?.id ?? null,
        });
      } catch {
        if (!controller.signal.aborted) setError('Could not load your workspace. Check that Supabase is running, then retry.');
      }
    }

    void loadAccount();
    return () => controller.abort();
  }, [client, user.id, attempt]);

  if (data) return children({ ...data, signOut });
  return (
    <AuthCard title={error ? 'Workspace unavailable' : 'Loading workspace'}>
      {error ? <>
        <p role="alert">{error}</p>
        <div className="auth-actions">
          <button type="button" onClick={() => { setError(''); setAttempt((value) => value + 1); }}>Retry</button>
          <button type="button" onClick={async () => { const problem = await signOut(); if (problem) setError(problem); }}>Sign out</button>
        </div>
      </> : <p role="status">Checking your profile and household access…</p>}
    </AuthCard>
  );
}

export function AuthGate({ children }: { children: (account: WorkspaceAccount) => ReactNode }) {
  const [user, setUser] = useState<User | null>();
  useEffect(() => {
    if (!__DEV__ && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch((error) => console.warn('Offline setup failed', error));
    }
    // Supabase restores the stored session and reports subsequent sign-ins and sign-outs.
    const subscription = supabase?.auth.onAuthStateChange((_event, session) => setUser(session?.user ?? null));
    return () => subscription?.data.subscription.unsubscribe();
  }, []);

  if (!supabase) return <AuthCard title="Connect Supabase"><p>Set the local API URL and publishable key in frontend/.env.local, then restart Expo.</p></AuthCard>;
  if (user === undefined) return <AuthCard title="Our Finance"><p role="status">Checking your sign-in…</p></AuthCard>;
  if (!user) return <SignIn client={supabase} />;
  return <AccountWorkspace key={user.id} client={supabase} user={user}>{children}</AccountWorkspace>;
}
