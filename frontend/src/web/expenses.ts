import { supabase } from './supabase';

export async function loadTransactions(
  householdId: string,
  firstDay: string,
  lastDay: string,
  ownerId: string | null,
  signal: AbortSignal,
  kind?: TransactionRow['kind'],
) {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const query = supabase
    .from('transactions')
    .select('id, kind, amount_cents, occurred_on, account_id, merchant_id, category_id, accounts!inner(name, owner_profile_id), categories(name), merchants(name)')
    .eq('household_id', householdId)
    .gte('occurred_on', firstDay)
    .lte('occurred_on', lastDay)
    .order('occurred_on', { ascending: false })
    .order('id')
    .abortSignal(signal);

  if (kind) query.eq('kind', kind);

  if (ownerId) {
    query.eq('accounts.owner_profile_id', ownerId);
  }

  const rows: TransactionRow[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await query
      .range(offset, offset + pageSize - 1)
      .returns<TransactionRow[]>();
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

export type TransactionRow = {
  kind: 'income' | 'expense';
  id: string;
  amount_cents: number;
  occurred_on: string;
  account_id: string;
  merchant_id: string | null;
  category_id: string | null;
  accounts: { name: string; owner_profile_id: string };
  categories: { name: string } | null;
  merchants: { name: string } | null;
};

export async function loadTransactionOptions(householdId: string, ownerId: string, kind: TransactionRow['kind'], signal: AbortSignal) {
  if (!supabase) throw new Error('Supabase is not configured.');

  const [accounts, categories, merchants] = await Promise.all([
    supabase.from('accounts').select('id, name').eq('household_id', householdId)
      .eq('owner_profile_id', ownerId).order('name').abortSignal(signal),
    supabase.from('categories').select('id, name').eq('household_id', householdId)
      .eq('kind', kind).order('name').abortSignal(signal),
    supabase.from('merchants').select('id, name').eq('household_id', householdId)
      .order('name').abortSignal(signal),
  ]);

  const error = accounts.error ?? categories.error ?? merchants.error;
  if (error) throw error;

  return {
    accounts: accounts.data ?? [],
    categories: categories.data ?? [],
    merchants: merchants.data ?? [],
  };
}

export async function addTransaction(householdId: string, transaction: {
  kind: TransactionRow['kind'];
  id: string;
  account_id: string;
  category_id: string | null;
  merchant_id: string | null;
  amount_cents: number;
  occurred_on: string;
}) {
  if (!supabase) throw new Error('Supabase is not configured.');

  // Keep the same ID when retrying a save whose response may have been lost.
  const { error } = await supabase.from('transactions').upsert(
    { ...transaction, household_id: householdId },
    { onConflict: 'id', ignoreDuplicates: true },
  );

  if (error) throw error;
}
