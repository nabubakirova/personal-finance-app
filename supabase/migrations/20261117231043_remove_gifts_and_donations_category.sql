-- Remove the unwanted expense category from BKNA Fam.
delete from public.categories
where household_id = '00000000-0000-4000-8000-000000000001'
  and kind = 'expense'
  and lower(trim(name)) = 'gifts & donations';
