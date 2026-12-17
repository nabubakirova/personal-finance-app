-- A confirmed email and a recorded sign-in are both required. Supabase Auth
-- serializes writes to the same user row, including simultaneous sign-ins.
create function private.provision_private_workspace()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  workspace_id uuid;
begin
  -- Keep existing profiles and memberships, including the seeded demo users.
  if exists (
    select 1 from public.household_members where profile_id = new.id
  ) then
    return new;
  end if;

  -- Metadata is used only for display. Never accept a workspace or owner ID
  -- from the client. A partially provisioned profile keeps its existing name.
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(left(btrim(new.raw_user_meta_data ->> 'display_name'), 80), ''), 'Member')
  )
  on conflict (id) do nothing;

  insert into public.households (name)
  values ('My workspace')
  returning id into workspace_id;

  insert into public.household_members (household_id, profile_id)
  values (workspace_id, new.id);

  return new;
end;
$$;

revoke all on function private.provision_private_workspace() from public, anon, authenticated;

create trigger provision_private_workspace_on_sign_in
after insert or update of last_sign_in_at, email_confirmed_at on auth.users
for each row
when (new.email_confirmed_at is not null and new.last_sign_in_at is not null)
execute function private.provision_private_workspace();
