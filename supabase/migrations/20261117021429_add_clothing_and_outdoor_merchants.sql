-- Add clothing and outdoor stores to BKNA Fam's merchant list.
insert into public.merchants (household_id, name)
select household.id, merchant.name
from public.households as household
cross join (values
  ('Zara'),
  ('Macy''s'),
  ('Patagonia'),
  ('Uniqlo'),
  ('Nordstrom Rack'),
  ('Gap'),
  ('H&M'),
  ('REI')
) as merchant(name)
where household.id = '00000000-0000-4000-8000-000000000001'
  and not exists (
    -- Preserve existing entries even if their capitalization or apostrophes differ.
    select 1
    from public.merchants as existing
    where existing.household_id = household.id
      and lower(replace(existing.name, '’', '''')) = lower(merchant.name)
  )
on conflict (household_id, name) do nothing;
