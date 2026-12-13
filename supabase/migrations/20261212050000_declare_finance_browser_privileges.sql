-- Declare the browser privileges required by the dashboard on hosted Supabase.
revoke all on table
  public.profiles, public.households, public.household_members,
  public.accounts, public.credit_cards, public.categories, public.merchants,
  public.transactions, public.account_transfers, public.monthly_budgets,
  public.savings_goals
from public, anon, authenticated;

grant select on table
  public.profiles, public.households, public.household_members,
  public.accounts, public.credit_cards, public.categories, public.merchants,
  public.transactions, public.account_transfers, public.monthly_budgets,
  public.savings_goals
to authenticated;

grant insert on table public.transactions, public.account_transfers to authenticated;
grant select, insert, update, delete on table public.monthly_budgets, public.savings_goals
to authenticated;

-- The only browser edit to an existing transaction is expense categorization.
-- The owner policy still controls which expense rows can be changed.
grant update (category_id) on public.transactions to authenticated;
