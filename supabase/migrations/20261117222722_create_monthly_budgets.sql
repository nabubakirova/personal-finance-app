-- Each row sets one category's budget for a calendar month and view.
create table public.monthly_budgets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  category_id uuid not null,

  -- NULL means a shared household budget. A profile ID means an individual budget.
  owner_profile_id uuid,

  -- Store the first day of the month, such as 2026-11-01.
  month date not null check (extract(day from month) = 1),

  -- Keep money in whole cents, just like transactions. $500 is 50000 cents.
  amount_cents bigint not null check (amount_cents > 0),
  created_at timestamptz not null default now(),

  -- Only expense categories in this household can receive a budget.
  category_kind text generated always as ('expense'::text) stored,
  foreign key (household_id, category_id, category_kind)
    references public.categories (household_id, id, kind),

  -- An individual budget's owner must belong to the same household.
  foreign key (household_id, owner_profile_id)
    references public.household_members (household_id, profile_id),

  -- Prevent duplicate budgets, including duplicate shared budgets with a NULL owner.
  unique nulls not distinct (household_id, month, category_id, owner_profile_id)
);

alter table public.monthly_budgets enable row level security;

-- Members can read shared budgets and their own individual budgets.
create policy "Members can read shared and own budgets"
on public.monthly_budgets
for select to authenticated
using (
  household_id in (select id from public.households)
  and (owner_profile_id is null or owner_profile_id = (select auth.uid()))
);

-- Either household member can create a shared budget or their own individual budget.
create policy "Members can add shared and own budgets"
on public.monthly_budgets
for insert to authenticated
with check (
  household_id in (select id from public.households)
  and (owner_profile_id is null or owner_profile_id = (select auth.uid()))
);

-- Check both the existing row and the updated row when editing a budget.
create policy "Members can edit shared and own budgets"
on public.monthly_budgets
for update to authenticated
using (
  household_id in (select id from public.households)
  and (owner_profile_id is null or owner_profile_id = (select auth.uid()))
)
with check (
  household_id in (select id from public.households)
  and (owner_profile_id is null or owner_profile_id = (select auth.uid()))
);

create policy "Members can delete shared and own budgets"
on public.monthly_budgets
for delete to authenticated
using (
  household_id in (select id from public.households)
  and (owner_profile_id is null or owner_profile_id = (select auth.uid()))
);
