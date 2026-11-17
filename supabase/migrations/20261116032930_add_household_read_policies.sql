-- Let each signed-in user read their own profile.
create policy "Users can read their own profile"
on public.profiles
for select
to authenticated
using (id = (select auth.uid()));

-- A signed-in user can read their own membership rows.
create policy "Users can read their own memberships"
on public.household_members
for select
to authenticated
using (profile_id = (select auth.uid()));

-- A signed-in user can read households they belong to.
create policy "Members can read their households"
on public.households
for select
to authenticated
using (
  exists (
    select 1
    from public.household_members as member
    where member.household_id = households.id
      and member.profile_id = (select auth.uid())
  )
);