import { supabase } from './supabase';

export type BankingConnection = {
  id: string;
  household_id: string;
  provider: string;
  environment: string;
  institution_name: string;
  account_count: number;
  imported_count: number;
  review_count: number;
};

export type BankSyncResult = {
  new_records: number;
  modified_records: number;
  removed_records: number;
  created_transactions: number;
  updated_transactions: number;
  imported_records: number;
  review_records: number;
  pending_records: number;
  ready: boolean;
};

const apiUrl = (process.env.EXPO_PUBLIC_API_URL?.trim() || 'http://127.0.0.1:8000').replace(/\/$/, '');

export async function bankingRequest<T>(path: string, userId: string, signal: AbortSignal, method = 'GET', body?: unknown): Promise<T> {
  if (!supabase) throw new Error('Please sign in to access your bank connections.');
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session || data.session.user.id !== userId) {
    throw new Error('Your session expired. Please sign in again.');
  }
  let response: Response;
  try {
    response = await fetch(`${apiUrl}/api/v1/banking${path}`, {
      method,
      headers: { Authorization: `Bearer ${data.session.access_token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit', signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error('Could not reach the banking service. Please try again.');
  }
  if (response.status === 401) throw new Error('Your session expired. Please sign in again.');
  if (!response.ok) {
    // Only show fixed messages from the SimpleFIN action routes, never raw bodies.
    if (response.status === 400 && path.startsWith('/simplefin/')) {
      const data = await response.json().catch(() => null);
      if (typeof data?.detail === 'string') throw new Error(data.detail);
    }
    throw new Error('The banking request could not complete. Please try again.');
  }
  return response.json();
}
