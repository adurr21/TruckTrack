-- The day a bonus belongs to. Empty means it is for the whole week.
alter table public.weekly_bonuses add column if not exists bonus_date date;

alter table public.weekly_bonuses drop constraint if exists weekly_bonuses_bonus_date_check;
alter table public.weekly_bonuses add constraint weekly_bonuses_bonus_date_check
check (bonus_date between week_start and week_start + 6);

notify pgrst, 'reload schema';
