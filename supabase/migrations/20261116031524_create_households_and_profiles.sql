-- Create the application's profiles table in the public schema.
create table public.profiles (
  -- Use the same ID that Supabase Auth assigns to the person's login.
  -- A primary key makes that ID unique, so each login has one profile at most.
  -- If the login is deleted, PostgreSQL also deletes its profile.
  id uuid primary key references auth.users (id) on delete cascade,

  -- Store the name shown in the app. NOT NULL makes the field required.
  display_name text not null,

  -- Record when the profile row was created.
  created_at timestamptz not null default now()
);

-- Turn on row-level security. We'll add rules for who can read rows later.
alter table public.profiles enable row level security;

-- Each row is one shared household.
create table public.households (
  -- PostgreSQL generates a unique ID for each new household.
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

-- Each row connects one profile to one household.
create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),

  -- The same person can only join the same household once.
  primary key (household_id, profile_id)
);

-- Turn on row-level security before we add access rules.
alter table public.households enable row level security;
alter table public.household_members enable row level security;