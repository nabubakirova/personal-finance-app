alter table public.credit_cards
  alter column last_four drop not null,
  add column current_balance_cents bigint,
  add column balance_synced_at timestamptz,
  add constraint credit_cards_balance_snapshot_check
    check (current_balance_cents is null or balance_synced_at is not null);
