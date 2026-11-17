import { supabase } from './supabase';

export type TransferAccount = { id: string; name: string; kind: string; owner_profile_id: string };
type TransferAccountDetails = Omit<TransferAccount, 'id'>;

type TransferInput = {
  id: string;
  source_account_id: string;
  destination_account_id: string;
  amount_cents: number;
  occurred_on: string;
};

type Transfer = Pick<TransferInput, 'id' | 'amount_cents' | 'occurred_on'> & {
  source: TransferAccountDetails;
  destination: TransferAccountDetails;
};

export async function loadTransferAccounts(householdId: string, signal: AbortSignal) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.from('accounts')
    .select('id, name, kind, owner_profile_id')
    .eq('household_id', householdId)
    .order('name')
    .abortSignal(signal)
    .returns<TransferAccount[]>();
  if (error) throw error;
  return data;
}

export async function loadTransfers(householdId: string, firstDay: string, lastDay: string, signal: AbortSignal) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const query = supabase.from('account_transfers')
    .select('id, amount_cents, occurred_on, source:accounts!account_transfers_household_id_source_account_id_fkey(name, kind, owner_profile_id), destination:accounts!account_transfers_household_id_destination_account_id_fkey(name, kind, owner_profile_id)')
    .eq('household_id', householdId)
    .gte('occurred_on', firstDay)
    .lte('occurred_on', lastDay)
    .order('occurred_on', { ascending: false })
    .order('id')
    .abortSignal(signal);

  const rows: Transfer[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await query.range(offset, offset + pageSize - 1).returns<Transfer[]>();
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

export async function saveTransfer(householdId: string, transfer: TransferInput) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('account_transfers').upsert(
    { ...transfer, household_id: householdId },
    { onConflict: 'id', ignoreDuplicates: true },
  );
  if (error) throw error;
}
