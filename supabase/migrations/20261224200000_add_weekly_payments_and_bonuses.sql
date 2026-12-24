-- week_start is the Monday of the pay sheet week.
create table if not exists public.weekly_bonuses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  name text not null check (char_length(name) between 1 and 100),
  amount numeric(12, 2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  created_at timestamptz not null default now()
);

create index if not exists weekly_bonuses_user_week_idx
on public.weekly_bonuses (user_id, week_start);

-- calculated_amount is the total the user saw when confirming. When the
-- current total no longer matches it, the week needs confirming again.
create table if not exists public.weekly_payments (
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  paid_date date not null,
  amount numeric(12, 2) not null check (amount >= 0 and amount <> 'NaN'::numeric),
  calculated_amount numeric(12, 2) not null check (calculated_amount <> 'NaN'::numeric),
  created_at timestamptz not null default now(),
  primary key (user_id, week_start)
);

alter table public.weekly_bonuses enable row level security;
alter table public.weekly_payments enable row level security;

drop policy if exists "weekly bonuses select own" on public.weekly_bonuses;
create policy "weekly bonuses select own" on public.weekly_bonuses for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "weekly bonuses insert own" on public.weekly_bonuses;
create policy "weekly bonuses insert own" on public.weekly_bonuses for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "weekly bonuses update own" on public.weekly_bonuses;
create policy "weekly bonuses update own" on public.weekly_bonuses for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "weekly bonuses delete own" on public.weekly_bonuses;
create policy "weekly bonuses delete own" on public.weekly_bonuses for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "weekly payments select own" on public.weekly_payments;
create policy "weekly payments select own" on public.weekly_payments for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "weekly payments insert own" on public.weekly_payments;
create policy "weekly payments insert own" on public.weekly_payments for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "weekly payments update own" on public.weekly_payments;
create policy "weekly payments update own" on public.weekly_payments for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "weekly payments delete own" on public.weekly_payments;
create policy "weekly payments delete own" on public.weekly_payments for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.weekly_bonuses, public.weekly_payments to authenticated;
grant all on public.weekly_bonuses, public.weekly_payments to service_role;
