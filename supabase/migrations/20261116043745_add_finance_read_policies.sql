-- A card is visible when its linked account is visible.
create policy "Members can read household cards"
on public.credit_cards
for select
to authenticated
using (account_id in (select id from public.accounts));

-- Categories and merchants are visible in households the user can read.
create policy "Members can read household categories"
on public.categories
for select
to authenticated
using (household_id in (select id from public.households));

create policy "Members can read household merchants"
on public.merchants
for select
to authenticated
using (household_id in (select id from public.households));

-- A transaction is visible when its linked account is visible.
create policy "Members can read household transactions"
on public.transactions
for select
to authenticated
using (account_id in (select id from public.accounts));

-- Let signed-in members read accounts in their own households.
create policy "Members can read household accounts"
on public.accounts
for select
to authenticated
using (
  exists (
    select 1
    from public.household_members as member
    where member.household_id = accounts.household_id
      and member.profile_id = (select auth.uid())
  )
);