-- Keep the profile ID and creation timestamp read-only for browser clients.
grant update (display_name) on public.profiles to authenticated;

-- Validate edits without changing existing names or the signup trigger.
create policy "Users can update their own display name"
on public.profiles
for update
to authenticated
using (id = (select auth.uid()))
with check (
  id = (select auth.uid())
  and char_length(display_name) between 1 and 80
  and display_name ~ '[^[:space:]]'
);
