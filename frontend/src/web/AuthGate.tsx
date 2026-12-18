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

function AuthForm({ client }: { client: SupabaseClient }) {
  // Supabase enforces signup access. The UI only offers it on opted-in builds.
  const signupEnabled = process.env.EXPO_PUBLIC_ENABLE_SIGNUP === 'true';
  const [showRegistration, setShowRegistration] = useState(false);
  const registering = signupEnabled && showRegistration;
  const [confirmationEmail, setConfirmationEmail] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  function switchMode() {
    setError('');
    setConfirmationEmail('');
    setShowRegistration(!registering);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get('email') ?? '').trim();
    const password = String(fields.get('password') ?? '');
    const name = String(fields.get('name') ?? '').trim();
    if (registering) {
      if (!name) return setError('Enter your full name.');
      if (password.length < 8) return setError('Use at least 8 characters for your password.');
      if (password !== fields.get('confirmPassword')) return setError('The passwords do not match. Please try again.');
    }

    setPending(true);
    setError('');
    try {
      if (registering) {
        const { data, error } = await client.auth.signUp({
          email, password,
          options: {
            data: { display_name: name },
            emailRedirectTo: window.location.origin + '/',
          },
        });
        // AuthGate handles a session immediately or when the verification link opens.
        if (error?.code === 'weak_password') {
          setError('Choose a stronger password and try again.');
        } else if (error?.status === 429) {
          setError('Too many attempts. Please wait a few minutes and try again.');
        } else if (error && error.code !== 'user_already_exists') {
          setError('Could not create your account. Check your email address and try again.');
        } else if (!data.session) {
          setConfirmationEmail(email);
        }
        return;
      }

      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error?.code === 'email_not_confirmed') {
        setError('Open the verification link in your email before signing in.');
      } else if (error) {
        setError(error.code === 'invalid_credentials'
          ? 'That email and password did not match. Try again.'
          : 'Sign-in is unavailable. Please try again later.');
      }
    } catch {
      setError('Could not connect. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  if (signupEnabled && confirmationEmail) {
    return (
      <AuthCard title="Check your email">
        <p role="status">Look for a verification email at <strong>{confirmationEmail}</strong>. Open the link to finish setting up your private dashboard.</p>
        <p>Already have an account? Sign in with your existing password.</p>
        <button type="button" className="auth-switch" onClick={switchMode}>Back to sign in</button>
      </AuthCard>
    );
  }

  const title = registering ? 'Create account' : 'Sign in';
  return (
    <AuthCard title={title}>
      <p>{registering ? 'Set up your private finance dashboard.' : 'Sign in with your Our Finance account.'}</p>
      <form key={title} className="expense-form auth-form" onSubmit={submit}>
        {registering && <label>Full name<input name="name" autoComplete="name" maxLength={80} required /></label>}
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password
          <input name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'}
            aria-describedby={registering ? 'password-help' : undefined} required />
        </label>
        {registering && <>
          <small id="password-help">Use at least 8 characters.</small>
          <label>Confirm password<input name="confirmPassword" type="password" autoComplete="new-password" required /></label>
        </>}
        {error && <p role="alert">{error}</p>}
        <button className="save-expense" type="submit" disabled={pending}>
          {pending ? (registering ? 'Creating account…' : 'Signing in…') : title}
        </button>
      </form>
      {signupEnabled && (
        <button className="auth-switch" type="button" disabled={pending} onClick={switchMode}>
          {registering ? 'Back to sign in' : 'Create account'}
        </button>
      )}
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
  if (!user) return <AuthForm client={supabase} />;
  return <AccountWorkspace key={user.id} client={supabase} user={user}>{children}</AccountWorkspace>;
}
