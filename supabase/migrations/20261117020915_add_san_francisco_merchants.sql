-- Add store choices for BKNA Fam. Each brand gets one entry for all its locations.
insert into public.merchants (household_id, name)
select household.id, merchant.name
from public.households as household
cross join (values
  ('Target'),
  ('Safeway'),
  ('Whole Foods Market'),
  ('Grocery Outlet'),
  ('Bi-Rite Market'),
  ('Rainbow Grocery'),
  ('Andronico''s Community Markets')
) as merchant(name)
where household.id = '00000000-0000-4000-8000-000000000001'
  and not exists (
    -- Keep existing store entries and the transactions linked to them.
    select 1
    from public.merchants as existing
    where existing.household_id = household.id
      and (
        lower(replace(existing.name, '’', '''')) = lower(merchant.name)
        or (merchant.name = 'Whole Foods Market' and lower(existing.name) = 'whole foods')
        or (merchant.name = 'Andronico''s Community Markets'
          and lower(replace(existing.name, '’', '''')) = 'andronico''s')
      )
  )
on conflict (household_id, name) do nothing;
