alter table public.accounts
  add column manual_due_date date,
  add constraint accounts_manual_due_date_check
    check (
      manual_due_date is null or (
        kind = 'credit_card' and owner_profile_id is not null
        and manual_due_date between date '0001-01-01' and date '9999-12-31'
      )
    );

grant update (manual_due_date) on public.accounts to authenticated;

create policy "Owners can update their card due dates"
on public.accounts
for update to authenticated
using (
  kind = 'credit_card'
  and owner_profile_id = (select auth.uid())
  and household_id in (select id from public.households)
)
with check (
  kind = 'credit_card'
  and owner_profile_id = (select auth.uid())
  and household_id in (select id from public.households)
);
