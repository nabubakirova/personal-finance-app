-- Add expense categories to the existing BKNA Fam household.
insert into public.categories (household_id, kind, name)
select household.id, 'expense', category.name
from public.households as household
cross join (values ('Groceries'), ('Bills'), ('Dining'), ('Shopping'), ('Transport'), ('Other')) as category(name)
where household.id = '00000000-0000-4000-8000-000000000001'
-- Keep any matching category and its existing transaction links.
on conflict (household_id, kind, name) do nothing;

-- Add store choices to the same household.
insert into public.merchants (household_id, name)
select household.id, merchant.name
from public.households as household
cross join (values ('Amazon'), ('Costco'), ('Trader Joe''s')) as merchant(name)
where household.id = '00000000-0000-4000-8000-000000000001'
  and not exists (
    -- Reuse existing names such as Costco Wholesale or Trader Joe’s.
    select 1
    from public.merchants as existing
    where existing.household_id = household.id
      and (
        lower(replace(existing.name, '’', '''')) = lower(merchant.name)
        or (merchant.name = 'Costco' and lower(existing.name) = 'costco wholesale')
      )
  )
on conflict (household_id, name) do nothing;
