alter table public.accounts
  add unique (id, kind);

-- Give credit card accounts a place to store card-specific details.
create table public.credit_cards (
  -- Using account_id as the primary key allows one details row per account.
  account_id uuid primary key,
  account_kind text generated always as ('credit_card'::text) stored,
  foreign key (account_id, account_kind) references public.accounts (id, kind) on delete cascade,

  -- Store only the four digits used to identify the card in the app.
  last_four text not null check (last_four ~ '^[0-9]{4}$')
);

alter table public.credit_cards enable row level security;

-- Make each pair or group available for foreign keys to reference.
alter table public.accounts add unique (household_id, id);
alter table public.categories add unique (household_id, id, kind);
alter table public.merchants add unique (household_id, id);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  account_id uuid not null,
  category_id uuid,
  merchant_id uuid,
  kind text not null check (kind in ('income', 'expense')),

  -- Store amounts as whole cents. For example, $12.34 is 1234.
  amount_cents bigint not null check (amount_cents > 0),
  occurred_on date not null,
  created_at timestamptz not null default now(),

  -- Check the household on every link and the kind on the category link.
  foreign key (household_id, account_id)
    references public.accounts (household_id, id),
  foreign key (household_id, category_id, kind)
    references public.categories (household_id, id, kind),
  foreign key (household_id, merchant_id)
    references public.merchants (household_id, id)
);

alter table public.transactions enable row level security;