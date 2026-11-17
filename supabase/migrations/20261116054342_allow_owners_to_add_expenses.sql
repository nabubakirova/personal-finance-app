grant insert on public.transactions to authenticated;

create policy "Owners can add expenses to their accounts"
on public.transactions
for insert
to authenticated
with check (
  kind = 'expense'
  and exists (
    select 1
    from public.accounts as account
    where account.id = transactions.account_id
      and account.household_id = transactions.household_id
      and account.owner_profile_id = (select auth.uid())
  )
);
