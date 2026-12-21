import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Factor, Session, SupabaseClient, User } from '@supabase/supabase-js';

import { MfaChallenge } from './MfaChallenge';
import { SessionGuard, signOutSession } from './SessionGuard';
import { linkError, recoveryEnabled, recoveryLink, supabase } from './supabase';

export type WorkspaceAccount = {
  userId: string;
  displayName: string;
  email: string;
  updateDisplayName: (name: string) => Promise<void>;
  household: string | null;
  householdId: string | null;
  signOut: (scope: 'local' | 'global') => Promise<string | null>;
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

function RecoveryForm({ client, reset, onBack }: {
  client: SupabaseClient;
  reset: boolean;
  onBack: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get('password') ?? '');
    if (reset && password.length < 8) return setError('Use at least 8 characters.');
    if (reset && password !== fields.get('confirmPassword')) return setError('The passwords do not match.');

    setPending(true);
    setError('');
    try {
      const { error } = reset
        ? await client.auth.updateUser({ password })
        : await client.auth.resetPasswordForEmail(String(fields.get('email') ?? '').trim(), {
            redirectTo: window.location.origin + '/',
          });
      if (error?.status === 429) return setError('Too many attempts. Please wait a few minutes and try again.');
      if (reset && error) {
        if (error.code === 'same_password') return setError('Choose a different password.');
        if (error.code === 'weak_password') return setError('Choose a stronger password.');
        return setError('Could not update your password. Request a new link and try again.');
      }
      if (error && error.code !== 'user_not_found') {
        return setError('Could not request a reset link. Please try again later.');
      }
      setDone(true);
      if (reset) await client.auth.signOut({ scope: 'local' }).catch(() => {});
    } catch {
      setError('Could not connect. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  const title = reset ? 'Choose a new password' : 'Forgot password?';
  return (
    <AuthCard title={done ? (reset ? 'Password updated' : 'Check your email') : title}>
      {done ? <p role="status">{reset
        ? 'Sign in with your new password.'
        : 'If an account exists for that email, you’ll receive a password reset link.'}</p> : (
        <form className="expense-form auth-form" onSubmit={submit}>
          {reset ? <>
            <label>New password<input name="password" type="password" autoComplete="new-password" required /></label>
            <small>Use at least 8 characters.</small>
            <label>Confirm new password<input name="confirmPassword" type="password" autoComplete="new-password" required /></label>
          </> : <label>Email<input name="email" type="email" autoComplete="email" required /></label>}
          {error && <p role="alert">{error}</p>}
          <button className="save-expense" type="submit" disabled={pending}>
            {pending ? 'Please wait…' : reset ? 'Update password' : 'Send reset link'}
          </button>
        </form>
      )}
      <button type="button" className="auth-switch" disabled={pending} onClick={onBack}>Back to sign in</button>
    </AuthCard>
  );
}

function AuthForm({ client }: { client: SupabaseClient }) {
  // Supabase enforces signup access. The UI only offers it on opted-in builds.
  const signupEnabled = process.env.EXPO_PUBLIC_ENABLE_SIGNUP === 'true';
  const [requestingReset, setRequestingReset] = useState(false);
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

  if (recoveryEnabled && requestingReset) {
    return <RecoveryForm client={client} reset={false} onBack={() => setRequestingReset(false)} />;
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
      {recoveryEnabled && !registering && (
        <button className="auth-switch" type="button" disabled={pending}
          onClick={() => { setError(''); setRequestingReset(true); }}>Forgot password?</button>
      )}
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
  const [data, setData] = useState<Omit<WorkspaceAccount, 'signOut' | 'email' | 'updateDisplayName'>>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const signOut = (scope: 'local' | 'global') => signOutSession(client, scope);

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

  async function updateDisplayName(name: string) {
    const { data: profile, error } = await client.from('profiles')
      .update({ display_name: name })
      .eq('id', user.id)
      .select('display_name')
      .single();
    if (error || !profile) throw new Error('Profile update failed');
    setData(previous => previous && { ...previous, displayName: profile.display_name });
  }

  if (data) return children({ ...data, email: user.email ?? '', updateDisplayName, signOut });
  return (
    <AuthCard title={error ? 'Workspace unavailable' : 'Loading workspace'}>
      {error ? <>
        <p role="alert">{error}</p>
        <div className="auth-actions">
          <button type="button" onClick={() => { setError(''); setAttempt((value) => value + 1); }}>Retry</button>
          <button type="button" onClick={async () => { const problem = await signOut('local'); if (problem) setError(problem); }}>Sign out</button>
        </div>
      </> : <p role="status">Checking your profile and household access…</p>}
    </AuthCard>
  );
}

// Only a checked session may mount AccountWorkspace and start financial data reads.
type Access = 'checking' | 'allowed' | 'unavailable' | Factor[];

async function checkAccess(client: SupabaseClient, token: string): Promise<Access> {
  // Passing the token asks Auth for current enrollment information on reload, too.
  const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel(token);
  if (error) return 'unavailable';
  if (data.currentLevel === 'aal2') return 'allowed';
  if (data.currentLevel !== 'aal1') return 'unavailable';
  if (data.nextLevel === 'aal1') return 'allowed';
  if (data.nextLevel !== 'aal2') return 'unavailable';
  const factors = await client.auth.mfa.listFactors();
  return factors.data?.totp.length ? factors.data.totp : 'unavailable';
}

export function AuthGate({ children }: { children: (account: WorkspaceAccount) => ReactNode }) {
  const [auth, setAuth] = useState<{ session: Session; access: Access } | null>();
  useEffect(() => {
    if (!__DEV__ && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch((error) => console.warn('Offline setup failed', error));
    }
    if (recoveryLink || linkError) return;
    const subscription = supabase?.auth.onAuthStateChange((event, session) => {
      setAuth(previous => {
        if (!session) return null;
        if (previous?.session.access_token === session.access_token) return { ...previous, session };
        // Keep the enrollment confirmation open for a user already in the dashboard.
        if (event === 'MFA_CHALLENGE_VERIFIED' && previous?.access === 'allowed' &&
            previous.session.user.id === session.user.id) return { session, access: 'allowed' };
        return { session, access: 'checking' };
      });
    });
    return () => subscription?.data.subscription.unsubscribe();
  }, []);

  const tokenToCheck = auth?.access === 'checking' ? auth.session.access_token : null;
  useEffect(() => {
    if (!supabase || !tokenToCheck) return;
    let active = true;
    function finish(access: Access) {
      if (!active) return;
      setAuth(current => current?.session.access_token === tokenToCheck ? { ...current, access } : current);
    }
    void checkAccess(supabase, tokenToCheck).then(finish).catch(() => finish('unavailable'));
    return () => { active = false; };
  }, [tokenToCheck]);

  if (!supabase) return <AuthCard title="Connect Supabase"><p>Set the local API URL and publishable key in frontend/.env.local, then restart Expo.</p></AuthCard>;
  if (linkError || (recoveryLink && !recoveryEnabled)) return <InvalidLink />;
  if (recoveryLink) return <RecoveryCallback client={supabase} />;
  if (auth === undefined) return <AuthCard title="Our Finance"><p role="status">Checking your sign-in…</p></AuthCard>;
  if (!auth) return <AuthForm client={supabase} />;
  const { session: { user }, access } = auth;
  const sessionKey = user.id + ':' + (user.last_sign_in_at ?? '');
  return (
    <SessionGuard key={user.id} client={supabase} sessionKey={sessionKey}>
      {access === 'allowed' ? <AccountWorkspace client={supabase} user={user}>{children}</AccountWorkspace>
        : access === 'checking' ? <AuthCard title="Our Finance"><p role="status">Checking your sign-in…</p></AuthCard>
        : <AuthCard title={access === 'unavailable' ? 'Sign-in unavailable' : 'Verify your sign-in'}>
          <MfaChallenge client={supabase} factors={access === 'unavailable' ? [] : access}
            retry={() => setAuth(current => current && { ...current, access: 'checking' })} />
        </AuthCard>}
    </SessionGuard>
  );
}

function backToSignIn() {
  window.location.replace(window.location.pathname);
}

function InvalidLink() {
  return (
    <AuthCard title="Link unavailable">
      <p role="alert">This link is invalid or expired. Return to sign in and request a new link.</p>
      <button className="auth-switch" type="button" onClick={backToSignIn}>Back to sign in</button>
    </AuthCard>
  );
}

function RecoveryCallback({ client }: { client: SupabaseClient }) {
  const [valid, setValid] = useState<boolean>();
  useEffect(() => {
    let active = true;
    // Validate the in-memory session even if PASSWORD_RECOVERY fired before React mounted.
    client.auth.getUser().then(({ data, error }) => {
      if (active) setValid(!error && !!data.user);
    }).catch(() => { if (active) setValid(false); });
    return () => { active = false; };
  }, [client]);

  if (valid === undefined) return <AuthCard title="Reset password"><p role="status">Checking your link…</p></AuthCard>;
  if (!valid) return <InvalidLink />;
  return <RecoveryForm client={client} reset onBack={backToSignIn} />;
}
