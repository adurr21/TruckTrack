-- Keeps 30 days of each user's own changes so the app can undo them. Changes
-- made before this file is run are not in the history.
create table if not exists public.change_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  -- Changes that belong to one user action, such as an import, share this.
  action_id uuid not null,
  -- Set on changes made by an undo: the action that was undone.
  undo_of uuid,
  table_name text not null,
  old_row jsonb,
  new_row jsonb,
  created_at timestamptz not null default now()
);

create index if not exists change_log_user_action_idx
on public.change_log (user_id, action_id);
create index if not exists change_log_user_undo_idx
on public.change_log (user_id, undo_of) where undo_of is not null;
create index if not exists change_log_user_created_idx
on public.change_log (user_id, created_at desc);

-- Only the functions below write here, so users can read but not alter it.
alter table public.change_log enable row level security;
drop policy if exists "change log select own" on public.change_log;
create policy "change log select own" on public.change_log for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.change_log from anon, authenticated;
grant select on public.change_log to authenticated;
grant all on public.change_log to service_role;

create or replace function public.log_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  before_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  after_row jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  owner_id uuid := (coalesce(after_row, before_row) ->> 'user_id')::uuid;
  action text := nullif(current_setting('trucktrack.action_id', true), '');
begin
  -- Skips admin work and account deletion, which are not the user's actions.
  if auth.uid() is distinct from owner_id or before_row = after_row then
    return null;
  end if;

  -- One request is one action. Requests that belong together send the same id.
  if action is null then
    action := nullif(current_setting('request.headers', true), '')::json ->> 'x-action-id';
    if action is null or action !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
      action := gen_random_uuid()::text;
    end if;
    perform set_config('trucktrack.action_id', action, true);
    delete from public.change_log
    where user_id = owner_id and created_at < now() - interval '30 days';
  end if;

  insert into public.change_log (user_id, action_id, undo_of, table_name, old_row, new_row)
  values (
    owner_id,
    action::uuid,
    nullif(current_setting('trucktrack.undo_of', true), '')::uuid,
    tg_table_name,
    before_row,
    after_row
  );
  return null;
end;
$$;
revoke all on function public.log_change() from public, anon, authenticated;

drop trigger if exists log_change on public.settlements;
create trigger log_change after insert or update or delete on public.settlements
for each row execute function public.log_change();
drop trigger if exists log_change on public.weekly_bonuses;
create trigger log_change after insert or update or delete on public.weekly_bonuses
for each row execute function public.log_change();
drop trigger if exists log_change on public.weekly_payments;
create trigger log_change after insert or update or delete on public.weekly_payments
for each row execute function public.log_change();

-- The latest actions, newest first. An undone action stays in the list so that
-- it can be redone. first_old and first_new show one of the changed rows.
create or replace function public.recent_actions()
returns table (
  action_id uuid,
  created_at timestamptz,
  table_name text,
  row_count integer,
  paysheet_nums text[],
  first_old jsonb,
  first_new jsonb,
  undone boolean
)
language sql stable security invoker set search_path = ''
as $$
  select
    log.action_id,
    min(log.created_at),
    min(log.table_name),
    count(*)::integer,
    array_agg(distinct coalesce(log.new_row, log.old_row) ->> 'paysheet_num')
      filter (where coalesce(log.new_row, log.old_row) ->> 'paysheet_num' is not null),
    (array_agg(log.old_row order by log.id))[1],
    (array_agg(log.new_row order by log.id))[1],
    exists (
      select 1 from public.change_log undo
      where undo.user_id = (select auth.uid()) and undo.undo_of = log.action_id
    )
  from public.change_log log
  where log.user_id = (select auth.uid())
    and log.undo_of is null
    and log.created_at > now() - interval '30 days'
  group by log.action_id
  order by max(log.id) desc
  limit 20;
$$;

-- Reverses every change of one action, or none of them. Undoing records its
-- own changes, and redoing reverses those and removes them again.
create or replace function public.undo_action(target uuid, redo boolean default false)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  change public.change_log;
  key_column text;
  current_row jsonb;
  assignments text;
  found_changes boolean := false;
begin
  if caller is null then
    raise exception 'You must be signed in.' using errcode = '42501';
  end if;
  -- One undo at a time per user, so a double click can't apply twice.
  perform pg_advisory_xact_lock(hashtextextended(caller::text, 0));
  if redo <> exists (
    select 1 from public.change_log where user_id = caller and undo_of = target
  ) then
    raise exception 'already done' using errcode = 'TT001';
  end if;
  perform set_config('trucktrack.action_id', gen_random_uuid()::text, true);
  perform set_config('trucktrack.undo_of', target::text, true);

  for change in
    select * from public.change_log
    where user_id = caller
      and case when redo then undo_of = target else action_id = target and undo_of is null end
    order by id desc
  loop
    found_changes := true;
    key_column := case change.table_name
      when 'settlements' then 'sheet_id'
      when 'weekly_bonuses' then 'id'
      when 'weekly_payments' then 'week_start'
    end;

    execute format(
      'select to_jsonb(t) from public.%1$I t
       where t.user_id = $1
         and t.%2$I = (jsonb_populate_record(null::public.%1$I, $2)).%2$I
       for update',
      change.table_name, key_column
    ) into current_row using caller, coalesce(change.new_row, change.old_row);

    if change.new_row is null then
      -- Bring back a deleted row.
      if current_row is not null then
        raise exception 'changed since' using errcode = 'TT002';
      end if;
      execute format(
        'insert into public.%1$I select (jsonb_populate_record(null::public.%1$I, $1)).*',
        change.table_name
      ) using change.old_row;
    elsif current_row is null then
      -- An added row that is already gone needs nothing; an edited one does.
      if change.old_row is not null then
        raise exception 'changed since' using errcode = 'TT002';
      end if;
    elsif change.old_row is null then
      -- Remove an added row, with any edits made to it since.
      execute format(
        'delete from public.%1$I t
         where t.user_id = $1
           and t.%2$I = (jsonb_populate_record(null::public.%1$I, $2)).%2$I',
        change.table_name, key_column
      ) using caller, change.new_row;
    else
      -- Put back only the edited columns, unless they were edited again.
      if exists (
        select 1 from jsonb_each(change.new_row) edited
        where edited.value is distinct from change.old_row -> edited.key
          and edited.value is distinct from current_row -> edited.key
      ) then
        raise exception 'changed since' using errcode = 'TT002';
      end if;
      select string_agg(format('%1$I = r.%1$I', edited.key), ', ') into assignments
      from jsonb_each(change.new_row) edited
      where edited.value is distinct from change.old_row -> edited.key;
      execute format(
        'update public.%1$I t set %3$s
         from jsonb_populate_record(null::public.%1$I, $2) r
         where t.user_id = $1 and t.%2$I = r.%2$I',
        change.table_name, key_column, assignments
      ) using caller, change.old_row;
    end if;
  end loop;

  if not found_changes then
    raise exception 'not found' using errcode = 'TT001';
  end if;
  -- Every row this action added is already gone.
  if not exists (
    select 1 from public.change_log
    where user_id = caller
      and action_id = current_setting('trucktrack.action_id')::uuid
  ) then
    raise exception 'changed since' using errcode = 'TT002';
  end if;
  if redo then
    delete from public.change_log where user_id = caller and undo_of = target;
  end if;
end;
$$;

revoke all on function public.recent_actions() from public, anon;
revoke all on function public.undo_action(uuid, boolean) from public, anon;
grant execute on function public.recent_actions() to authenticated;
grant execute on function public.undo_action(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
