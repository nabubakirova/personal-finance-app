-- A manual starting balance is independent of bank-synced snapshots.
alter table public.credit_cards
  add column manual_opening_balance_cents bigint,
  add constraint manual_card_balance_source_check check (
    manual_opening_balance_cents is null or (
      current_balance_cents is null and balance_synced_at is null
      and manual_opening_balance_cents between -9007199254740991 and 9007199254740991
    )
  );

-- The existing composite foreign key enforces membership in the selected household.
create function public.create_manual_credit_card(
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

revoke all on function public.create_manual_credit_card(uuid, text, text, bigint, date, date)
  from public, anon, authenticated;
grant execute on function public.create_manual_credit_card(uuid, text, text, bigint, date, date)
  to authenticated;
