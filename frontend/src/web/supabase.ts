import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

// Keep enrollment on the development stack until sign-in and data access enforce MFA.
export const localMfaEnrollment = __DEV__ && /^http:\/\/(localhost|127\.0\.0\.1):54321\/?$/.test(url ?? '');

export const recoveryEnabled = process.env.EXPO_PUBLIC_ENABLE_PASSWORD_RECOVERY === 'true';

// Capture the implicit callback before Supabase removes the fragment. A recovery
// session must never replace the dashboard session or sign in another tab.
const fragment = new URLSearchParams(window.location.hash.slice(1));
export const recoveryLink = fragment.get('type') === 'recovery';
export const linkError = fragment.has('error') || fragment.has('error_code');
if (linkError || (recoveryLink && !recoveryEnabled)) {
  window.history.replaceState(null, '', window.location.pathname);
}

export const supabase = url && key?.startsWith('sb_publishable_')
  ? createClient(url, key, recoveryLink ? {
      auth: {
        storageKey: 'our-finance-recovery',
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: recoveryEnabled && !linkError,
      },
    } : undefined)
  : null;
