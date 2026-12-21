begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(54);

-- Share one workspace deliberately: membership alone must not reveal finances.
create temporary table actors as
with workspace as (select gen_random_uuid() as home, gen_random_uuid() as category)
select name, home, category, gen_random_uuid() as uid, gen_random_uuid() as checking,
       gen_random_uuid() as card, gen_random_uuid() as merchant
from workspace cross join (values ('Avery'), ('Jordan')) as names(name);
grant select on actors to authenticated;

insert into auth.users (id) select uid from actors;
insert into public.profiles (id, display_name) select uid, name from actors;
insert into public.households (id, name) select distinct home, 'Privacy test' from actors;
insert into public.household_members (household_id, profile_id) select home, uid from actors;
insert into public.categories (id, household_id, name, kind)
select distinct category, home, 'Food', 'expense' from actors;
insert into public.accounts (id, household_id, owner_profile_id, name, kind)
select checking, home, uid, 'Checking', 'checking' from actors
union all select card, home, uid, 'Card', 'credit_card' from actors;
insert into public.credit_cards (account_id, last_four) select card, '1234' from actors;
insert into public.merchants (id, household_id, name) select merchant, home, name from actors;
insert into public.transactions (household_id, account_id, merchant_id, kind, amount_cents, occurred_on)
select home, card, merchant, 'expense', 500, current_date from actors;
insert into public.account_transfers (household_id, source_account_id, destination_account_id, amount_cents, occurred_on)
select home, checking, card, 500, current_date from actors;
insert into public.monthly_budgets (household_id, owner_profile_id, category_id, month, amount_cents)
select home, uid, category, date '2026-12-01', 10000 from actors;
insert into public.savings_goals (household_id, owner_profile_id, name, target_cents)
select home, uid, 'Trip', 20000 from actors;

-- Run as the browser role, never as the database owner. Compare exact visible IDs.
create function pg_temp.check_owner(person text) returns setof text
language plpgsql security invoker as $$
declare
  me actors%rowtype;
  other_user actors%rowtype;
  changed integer;
begin
  select * into strict me from actors where name = person;
  select * into strict other_user from actors where name <> person;
  perform set_config('request.jwt.claim.sub', me.uid::text, true);

  return next is((select array_agg(id) from public.profiles), array[me.uid], person || ': own profile only');
  return next set_eq('select id from public.accounts', array[me.checking, me.card], person || ': own accounts only');
  return next is((select array_agg(account_id) from public.credit_cards), array[me.card], person || ': own card only');
  return next is((select array_agg(account_id) from public.transactions), array[me.card], person || ': own expense only');
  return next is((select array_agg(id) from public.merchants), array[me.merchant], person || ': own merchant only');
  return next is((select array_agg(source_account_id) from public.account_transfers), array[me.checking], person || ': own transfer only');
  return next is((select array_agg(owner_profile_id) from public.monthly_budgets), array[me.uid], person || ': own budget only');
  return next is((select array_agg(owner_profile_id) from public.savings_goals), array[me.uid], person || ': own goal only');

  update public.profiles set display_name = person || ' Edited' where id = me.uid;
  get diagnostics changed = row_count;
  return next is(changed, 1, person || ': can edit own profile');
  update public.profiles set display_name = 'Blocked' where id = other_user.uid;
  get diagnostics changed = row_count;
  return next is(changed, 0, person || ': cannot edit another profile');
  update public.monthly_budgets set amount_cents = 1 where owner_profile_id = other_user.uid;
  get diagnostics changed = row_count;
  return next is(changed, 0, person || ': cannot edit another budget');
  delete from public.savings_goals where owner_profile_id = other_user.uid;
  get diagnostics changed = row_count;
  return next is(changed, 0, person || ': cannot delete another goal');

  return next throws_ok(format(
    'insert into public.transactions (household_id, account_id, kind, amount_cents, occurred_on)
     values (%L, %L, ''expense'', 100, current_date)', me.home, other_user.card),
    '42501', null, person || ': cannot post to another card');
  return next throws_ok(format(
    'insert into public.account_transfers (household_id, source_account_id, destination_account_id, amount_cents, occurred_on)
     values (%L, %L, %L, 100, current_date)', me.home, me.checking, other_user.card),
    '42501', null, person || ': cannot transfer to another card');
end;
$$;

-- Simulate the claims PostgREST sets for a password sign-in.
set local request.jwt.claims = '{"aal":"aal1"}';
set local role authenticated;
select * from pg_temp.check_owner('Avery');
select * from pg_temp.check_owner('Jordan');
reset role;
-- check_owner left Jordan signed in. A pending enrollment must not lock Jordan out.
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
select gen_random_uuid(), uid, 'totp', 'unverified', now(), now() from actors where name = 'Jordan';
set local role authenticated;
select is((select count(*) from public.accounts), 2::bigint, 'Pending enrollment still permits password access');
reset role;

update auth.mfa_factors set status = 'verified' where user_id = auth.uid();
set local role authenticated;
select is_empty('select id from public.accounts', 'Verified enrollment blocks the earlier password session');
select is_empty('select id from public.transactions', 'Expenses hidden until MFA');
select is_empty('select id from public.profiles', 'Profile hidden until MFA');
select throws_ok(
  $$insert into public.transactions (household_id, account_id, kind, amount_cents, occurred_on)
    select home, card, 'expense', 100, current_date from actors where uid = auth.uid()$$,
  '42501', null, 'Cannot post an expense before MFA');
select throws_ok(
  $$select public.create_manual_credit_card(home, 'Test', '1234', 100) from actors where uid = auth.uid()$$,
  '42501', 'MFA verification required', 'Manual card RPC checks MFA');

-- The second factor restores normal owner permissions, never cross-account access.
set local request.jwt.claims = '{"aal":"aal2"}';
select * from pg_temp.check_owner('Jordan');
select lives_ok(
  $$select public.create_manual_credit_card(home, 'Test', '1234', 100) from actors where uid = auth.uid()$$,
  'Manual card RPC works after MFA');
set local request.jwt.claims = '{"aal":"aal1"}';
select is_empty('select account_id from public.manual_card_balances', 'Manual balances hidden until MFA');
set local request.jwt.claims = '{}';
select is_empty('select id from public.accounts', 'A missing assurance level fails closed');
reset role;
set local request.jwt.claim.sub = '';
set local role anon;
select throws_ok('select id from public.profiles', '42501', null, 'Anonymous profile read denied');
select throws_ok('select id from public.transactions', '42501', null, 'Anonymous transaction read denied');
select throws_ok('select account_id from public.credit_cards', '42501', null, 'Anonymous card read denied');
reset role;

select * from finish();
rollback;
