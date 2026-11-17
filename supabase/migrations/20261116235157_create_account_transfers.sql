create table public.account_transfers (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  source_account_id uuid not null,
  destination_account_id uuid not null,
  amount_cents bigint not null check (amount_cents > 0),
  occurred_on date not null,
  created_at timestamptz not null default now(),

  check (source_account_id <> destination_account_id),
  foreign key (household_id, source_account_id)
    references public.accounts (household_id, id),
  foreign key (household_id, destination_account_id)
    references public.accounts (household_id, id)
);

alter table public.account_transfers enable row level security;
grant select, insert on public.account_transfers to authenticated;

create policy "Members can read household transfers"
on public.account_transfers
for select
to authenticated
using (household_id in (select id from public.households));

create policy "Owners can record transfers from their accounts"
on public.account_transfers
for insert
to authenticated
with check (
  exists (
    select 1
    from public.accounts as account
    where account.id = account_transfers.source_account_id
      and account.household_id = account_transfers.household_id
      and account.owner_profile_id = (select auth.uid())
  )
);
