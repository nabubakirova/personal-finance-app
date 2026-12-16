-- The workspace still supplies membership and category definitions. Financial rows
-- belong to the account owner, even when two profiles belong to the same workspace.
alter policy "Members can read household accounts" on public.accounts
using (
  owner_profile_id = (select auth.uid())
  and household_id in (select id from public.households)
);

-- Card and transaction read policies already depend on account visibility.
alter policy "Members can read household transfers" on public.account_transfers
using (
  source_account_id in (select id from public.accounts)
  and destination_account_id in (select id from public.accounts)
);

alter policy "Owners can record transfers from their accounts" on public.account_transfers
with check (
  source_account_id in (select id from public.accounts)
  and destination_account_id in (select id from public.accounts)
);

-- Merchant names can be created by imports. Never expose another owner's merchant
-- history through the dashboard's merchant picker or through direct API requests.
alter policy "Members can read household merchants" on public.merchants
using (
  id in (select merchant_id from public.transactions where merchant_id is not null)
);

-- Require ownership in addition to the existing membership rules for every operation.
-- Legacy shared rows have no owner and remain available for an explicit migration.
create policy "Budgets require a personal owner"
on public.monthly_budgets as restrictive for all to authenticated
using (owner_profile_id = (select auth.uid()))
with check (owner_profile_id = (select auth.uid()));

create policy "Goals require a personal owner"
on public.savings_goals as restrictive for all to authenticated
using (owner_profile_id = (select auth.uid()))
with check (owner_profile_id = (select auth.uid()));
