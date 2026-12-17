create view public.manual_card_balances
with (security_invoker = true)
as
select
  c.account_id,
  c.manual_opening_balance_cents as opening_balance_cents,
  c.manual_opening_balance_cents
  + coalesce((
      select sum(
        case when t.kind = 'expense'
          then t.amount_cents
          else -t.amount_cents
        end
      )
      from public.transactions t
      where t.account_id = c.account_id
    ), 0)
  + coalesce((
      select sum(tr.amount_cents)
      from public.account_transfers tr
      where tr.source_account_id = c.account_id
    ), 0)
  - coalesce((
      select sum(tr.amount_cents)
      from public.account_transfers tr
      where tr.destination_account_id = c.account_id
    ), 0)
  as current_balance_cents
from public.credit_cards c
where c.manual_opening_balance_cents is not null;

revoke all on public.manual_card_balances from public, anon;
grant select on public.manual_card_balances to authenticated;
