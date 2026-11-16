create table public.accounts (
  -- Give each account its own ID.
  id uuid primary key default gen_random_uuid(),

  -- Record which household the account belongs to and who owns it.
  household_id uuid not null references public.households (id) on delete cascade,
  owner_profile_id uuid not null,

  -- Store a label like "Everyday Checking" and the kind of account.
  name text not null,
  kind text not null check (
    kind in ('checking', 'savings', 'credit_card', 'investment', 'cash')
  ),

  created_at timestamptz not null default now(),

  -- The owner must be a member of the account's household.
  foreign key (household_id, owner_profile_id)
    references public.household_members (household_id, profile_id)
);

-- Access rules will determine who can read each account.
alter table public.accounts enable row level security;

-- A category groups income or expenses, such as Salary or Groceries.
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('income', 'expense')),

  -- Each household can use a category name once per kind.
  unique (household_id, kind, name)
);

-- A merchant is a business that can appear on a transaction.
create table public.merchants (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name text not null,

  -- Each household can have one merchant row with a given name.
  unique (household_id, name)
);

alter table public.categories enable row level security;
alter table public.merchants enable row level security;