-- Rename the existing household in place so its linked records keep the same ID.
update public.households
set name = 'BKNA Fam'
where id = '00000000-0000-4000-8000-000000000001'
  and name = 'The Smith Household';
