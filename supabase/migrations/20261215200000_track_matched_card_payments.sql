alter table private.bank_transaction_imports
  drop constraint bank_transaction_imports_status_check,
  add constraint bank_transaction_imports_status_check
    check (status in ('review', 'pending', 'imported', 'transfer_review',
                      'payment_matched', 'removed', 'unsupported'));

-- Track only transfers created by the matcher so reconciliation never deletes manual entries.
create table private.matched_card_payments (
  connection_id uuid not null,
  withdrawal_id text not null,
  credit_id text not null,
  transfer_id uuid not null unique references public.account_transfers (id) on delete cascade,
  primary key (connection_id, withdrawal_id),
  unique (connection_id, credit_id),
  check (withdrawal_id <> credit_id),
  foreign key (connection_id, withdrawal_id)
    references private.bank_transaction_imports (connection_id, provider_transaction_id),
  foreign key (connection_id, credit_id)
    references private.bank_transaction_imports (connection_id, provider_transaction_id)
);

alter table private.matched_card_payments enable row level security;
revoke all on private.matched_card_payments from public, anon, authenticated;
grant all on private.matched_card_payments to service_role;
