-- Expand the expense and budget category choices for BKNA Fam.
insert into public.categories (household_id, kind, name)
select household.id, 'expense', category.name
from public.households as household
cross join (values
  ('Healthcare'),
  ('Insurance'),
  ('Personal Care'),
  ('Fitness'),
  ('Entertainment'),
  ('Travel'),
  ('Education'),
  ('Gifts & Donations'),
  ('Pets'),
  ('Home & Maintenance')
) as category(name)
where household.id = '00000000-0000-4000-8000-000000000001'
  and not exists (
    -- Reuse a matching category even if its capitalization differs.
    select 1
    from public.categories as existing
    where existing.household_id = household.id
      and existing.kind = 'expense'
      and lower(trim(existing.name)) = lower(category.name)
  )
on conflict (household_id, kind, name) do nothing;
