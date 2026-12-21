-- Read enrollment from Auth, so a password-only session issued before enrollment
-- loses access as soon as the first factor is verified. Unknown levels fail closed.
create function private.session_meets_mfa_requirement()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select auth.uid() is not null and case auth.jwt() ->> 'aal'
    when 'aal2' then true
    when 'aal1' then not exists (
      select 1 from auth.mfa_factors
      where user_id = auth.uid() and status = 'verified'
    )
    else false
  end;
$$;

revoke all on function private.session_meets_mfa_requirement() from public, anon;
grant execute on function private.session_meets_mfa_requirement() to authenticated;

-- Restrictive policies supplement the existing ownership and membership checks.
-- The manual_card_balances view inherits these policies via security_invoker.
do $$
declare
  target text;
begin
  foreach target in array array[
    'profiles', 'households', 'household_members', 'accounts', 'credit_cards',
    'categories', 'merchants', 'transactions', 'account_transfers', 'monthly_budgets',
    'savings_goals', 'banking_connections', 'bank_account_links'
  ] loop
    execute format(
      'create policy "Require MFA when enrolled" on public.%I
       as restrictive for all to authenticated
       using ((select private.session_meets_mfa_requirement()))
       with check ((select private.session_meets_mfa_requirement()))',
      target
    );
  end loop;
end;
$$;

-- This RPC runs as its owner, so it needs the same check before either insert.
create or replace function public.create_manual_credit_card(
  p_household_id uuid,
  p_name text,
  p_last_four text,
  p_opening_balance_cents bigint,
  p_due_date date default null,
  p_statement_closing_date date default null
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  card_id uuid;
  owner_id uuid := auth.uid();
begin
  if not private.session_meets_mfa_requirement() then
    raise exception 'MFA verification required' using errcode = '42501';
  end if;

  if owner_id is null or not exists (
    select 1 from public.household_members
    where household_id = p_household_id and profile_id = owner_id
  ) then
    raise exception 'Household access required' using errcode = '42501';
  end if;

  if p_name is null or btrim(p_name) = '' or p_opening_balance_cents is null then
    raise exception 'Card name and opening balance are required' using errcode = '22023';
  end if;

  insert into public.accounts (
    household_id, owner_profile_id, name, kind, manual_due_date, statement_closing_date
  ) values (
    p_household_id, owner_id, btrim(p_name), 'credit_card', p_due_date, p_statement_closing_date
  ) returning id into card_id;

  insert into public.credit_cards (account_id, last_four, manual_opening_balance_cents)
  values (card_id, nullif(btrim(p_last_four), ''), p_opening_balance_cents);

  return card_id;
end;
$$;
