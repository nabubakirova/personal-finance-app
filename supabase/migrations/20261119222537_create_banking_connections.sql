-- A connection represents one person's bank link through a provider.
create table public.banking_connections (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  owner_profile_id uuid not null,
  provider text not null check (provider in ('plaid', 'simplefin')),
  environment text not null check (environment in ('sandbox', 'production')),

  -- For Plaid, this is the Item ID. Store credentials separately below.
  -- A SimpleFIN connection can use an opaque generated ID here.
  provider_connection_id text not null check (length(trim(provider_connection_id)) > 0),
  institution_name text not null check (length(trim(institution_name)) > 0),
  created_at timestamptz not null default now(),

  foreign key (household_id, owner_profile_id)
    references public.household_members (household_id, profile_id),

  -- A provider connection can only be registered once in this application.
  unique (provider, environment, provider_connection_id),
  unique (household_id, id, owner_profile_id)
);

-- Composite keys let PostgreSQL check that the bank link and app account
-- both belong to the same household and the same person.
alter table public.accounts
  add unique (household_id, id, owner_profile_id);

create table public.bank_account_links (
  connection_id uuid not null,
  provider_account_id text not null check (length(trim(provider_account_id)) > 0),
  household_id uuid not null,
  owner_profile_id uuid not null,
  account_id uuid not null,
  created_at timestamptz not null default now(),

  -- Re-importing the same external account must reuse this link.
  primary key (connection_id, provider_account_id),
  unique (connection_id, account_id),
  foreign key (household_id, connection_id, owner_profile_id)
    references public.banking_connections (household_id, id, owner_profile_id)
    on delete cascade,
  foreign key (household_id, account_id, owner_profile_id)
    references public.accounts (household_id, id, owner_profile_id)
);

alter table public.banking_connections enable row level security;
alter table public.bank_account_links enable row level security;

-- Signed-in people can view metadata for their own connections.
-- The backend will create and modify links after verifying the signed-in user.
revoke all on public.banking_connections, public.bank_account_links from public, anon, authenticated;
grant select on public.banking_connections, public.bank_account_links to authenticated;
grant all on public.banking_connections, public.bank_account_links to service_role;

create policy "Owners can read their banking connections"
on public.banking_connections
for select to authenticated
using (
  owner_profile_id = (select auth.uid())
  and household_id in (select id from public.households)
);

create policy "Owners can read their bank account links"
on public.bank_account_links
for select to authenticated
using (
  owner_profile_id = (select auth.uid())
  and household_id in (select id from public.households)
);

-- Keep token storage in a private schema for backend database access.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table private.banking_credentials (
  connection_id uuid primary key references public.banking_connections (id) on delete cascade,

  -- The backend must encrypt the access token before writing this value.
  -- The encryption key will live in the backend environment configuration.
  access_token_ciphertext text not null check (length(trim(access_token_ciphertext)) > 0),
  sync_cursor text,
  created_at timestamptz not null default now()
);

alter table private.banking_credentials enable row level security;
revoke all on private.banking_credentials from public, anon, authenticated;
grant all on private.banking_credentials to service_role;
