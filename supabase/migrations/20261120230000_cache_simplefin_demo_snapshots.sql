-- Keep downloaded demo data private, alongside encrypted banking credentials.
create table private.simplefin_snapshots (
  connection_id uuid primary key references public.banking_connections (id) on delete cascade,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  fetched_at timestamptz not null default now()
);
alter table private.simplefin_snapshots enable row level security;
revoke all on private.simplefin_snapshots from public, anon, authenticated;
grant all on private.simplefin_snapshots to service_role;
