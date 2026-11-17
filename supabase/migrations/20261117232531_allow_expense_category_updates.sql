-- Owners can categorize expenses on accounts they own.
create policy "Owners can update expenses on their accounts"
on public.transactions
for update to authenticated
using (
  kind = 'expense'
  and exists (
    select 1 from public.accounts as account
    where account.id = transactions.account_id
      and account.household_id = transactions.household_id
      and account.owner_profile_id = (select auth.uid())
  )
)
with check (
  kind = 'expense'
  and exists (
    select 1 from public.accounts as account
    where account.id = transactions.account_id
      and account.household_id = transactions.household_id
      and account.owner_profile_id = (select auth.uid())
  )
);
