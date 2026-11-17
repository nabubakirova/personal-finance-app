alter policy "Owners can add expenses to their accounts"
on public.transactions rename to "Owners can add transactions to their accounts";

alter policy "Owners can add transactions to their accounts"
on public.transactions
with check (
  kind in ('income', 'expense')
  and exists (
    select 1
    from public.accounts as account
    where account.id = transactions.account_id
      and account.household_id = transactions.household_id
      and account.owner_profile_id = (select auth.uid())
  )
);
