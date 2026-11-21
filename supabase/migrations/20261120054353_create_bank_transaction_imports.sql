-- These composite keys let imports reference the exact linked account
-- and the exact application transaction in the same household.
alter table public.bank_account_links
  add unique (connection_id, provider_account_id, account_id);

alter table public.transactions
  add unique (household_id, account_id, id);

-- Store received banking records separately from the transactions used in reports.
-- The backend will classify each record and create a reportable transaction when ready.
create table private.bank_transaction_imports (
  connection_id uuid not null,
  provider_transaction_id text not null check (length(trim(provider_transaction_id)) > 0),
  household_id uuid not null,
  owner_profile_id uuid not null,

  -- Removed-record notifications can contain only the provider transaction ID.
  provider_account_id text check (length(trim(provider_account_id)) > 0),
  account_id uuid,

  -- Plaid may give a posted transaction a new ID and reference its earlier pending ID.
  pending_provider_transaction_id text check (length(trim(pending_provider_transaction_id)) > 0),

  -- Keep the received data for later processing of updates and provider-specific fields.
  source_data jsonb not null default '{}'::jsonb check (jsonb_typeof(source_data) = 'object'),
  status text not null default 'review' check (
    status in ('review', 'pending', 'imported', 'transfer_review', 'removed', 'unsupported')
  ),

  -- Only imported records link to a transaction included in financial reports.
  transaction_id uuid,
  created_at timestamptz not null default now(),
  last_received_at timestamptz not null default now(),

  -- Repeated syncs identify a provider transaction by this same pair of IDs.
  primary key (connection_id, provider_transaction_id),

  -- The connection and its owner must belong to the recorded household.
  foreign key (household_id, connection_id, owner_profile_id)
    references public.banking_connections (household_id, id, owner_profile_id),

  -- A mapped account must belong to the same person and household.
  foreign key (household_id, account_id, owner_profile_id)
    references public.accounts (household_id, id, owner_profile_id),
  foreign key (connection_id, provider_account_id, account_id)
    references public.bank_account_links (connection_id, provider_account_id, account_id),

  -- A reportable transaction must use this import's household and app account.
  foreign key (household_id, account_id, transaction_id)
    references public.transactions (household_id, account_id, id),

  check (provider_account_id is not null or status = 'removed'),
  check (transaction_id is null or account_id is not null),
  check ((status = 'imported') = (transaction_id is not null))
);

-- Imported source data is accessed through backend database connections.
alter table private.bank_transaction_imports enable row level security;
revoke all on private.bank_transaction_imports from public, anon, authenticated;
grant all on private.bank_transaction_imports to service_role;

-- The existing private.banking_credentials.sync_cursor will record the provider's
-- sync position. The importer must save it in the same transaction as the updates.
