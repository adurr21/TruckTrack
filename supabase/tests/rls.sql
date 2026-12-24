-- Run with `supabase test db` after creating two authenticated test users.
-- These assertions are intentionally kept alongside the migration so policy
-- changes are reviewed with the schema. The application integration suite
-- should use two real users and verify SELECT/INSERT/UPDATE/DELETE isolation.
begin;
select plan(11);
select ok((select relrowsecurity from pg_class where oid = 'public.users'::regclass), 'users has RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'public.settlements'::regclass), 'settlements has RLS enabled');
select ok((select count(*) from pg_policies where schemaname = 'public' and tablename = 'settlements' and policyname = 'settlements insert own') = 1, 'settlements insert policy exists');
select ok((select count(*) from pg_policies where schemaname = 'public' and tablename = 'settlements' and policyname = 'settlements delete own') = 1, 'settlements delete policy exists');
select ok((select relrowsecurity from pg_class where oid = 'public.weekly_bonuses'::regclass), 'weekly_bonuses has RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'public.weekly_payments'::regclass), 'weekly_payments has RLS enabled');
select ok((select count(*) from pg_policies where schemaname = 'public' and tablename = 'weekly_bonuses') = 4, 'weekly_bonuses policies exist');
select ok((select count(*) from pg_policies where schemaname = 'public' and tablename = 'weekly_payments') = 4, 'weekly_payments policies exist');
select ok((select relrowsecurity from pg_class where oid = 'public.change_log'::regclass), 'change_log has RLS enabled');
select ok(not has_table_privilege('authenticated', 'public.change_log', 'insert, update, delete'), 'change_log is read-only for users');
select ok(not has_function_privilege('anon', 'public.undo_action(uuid, boolean)', 'execute'), 'signed-out visitors cannot undo');
select * from finish();
rollback;

