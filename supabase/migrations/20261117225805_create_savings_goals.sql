-- A goal tracks a target amount and the amount recorded as saved so far.
create table public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,

  -- NULL means a shared goal. A profile ID means an individual goal.
  owner_profile_id uuid,
  name text not null check (length(trim(name)) between 1 and 100),

  -- Store dollars as whole cents, consistent with transactions and budgets.
  target_cents bigint not null check (target_cents > 0),
  saved_cents bigint not null default 0 check (saved_cents >= 0),
  created_at timestamptz not null default now(),

  -- The owner of an individual goal must belong to its household.
  foreign key (household_id, owner_profile_id)
    references public.household_members (household_id, profile_id)
);

alter table public.savings_goals enable row level security;

-- Members can see shared goals and their own individual goals.
create policy "Members can read shared and own goals"
on public.savings_goals
for select to authenticated
using (
  household_id in (select id from public.households)
  and (owner_profile_id is null or owner_profile_id = (select auth.uid()))
);

-- Either household member can create a shared goal or an individual goal for themselves.
create policy "Members can add shared and own goals"
on public.savings_goals
for insert to authenticated
with check (
  household_id in (select id from public.households)
  and (owner_profile_id is null or owner_profile_id = (select auth.uid()))
);

-- Validate access to both the existing goal and the proposed changes.
create policy "Members can edit shared and own goals"
on public.savings_goals
for update to authenticated
using (
  household_id in (select id from public.households)
  and (owner_profile_id is null or owner_profile_id = (select auth.uid()))
)
with check (
  household_id in (select id from public.households)
  and (owner_profile_id is null or owner_profile_id = (select auth.uid()))
);

create policy "Members can delete shared and own goals"
on public.savings_goals
for delete to authenticated
using (
  household_id in (select id from public.households)
  and (owner_profile_id is null or owner_profile_id = (select auth.uid()))
);
