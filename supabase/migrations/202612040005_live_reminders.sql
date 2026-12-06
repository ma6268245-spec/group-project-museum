begin;

create or replace function public.museum_refresh_reminders()
returns void language sql security definer set search_path = ''
as $$
  with context as (
    select auth.uid() as caller, (now() at time zone 'Asia/Karachi')::date + 1 as tomorrow
  )
  insert into public.notifications (recipient_id, task_id, title, dedupe_key)
  select c.caller, t.id, 'Due tomorrow: ' || t.title,
    'due-tomorrow:' || c.caller || ':' || t.id || ':' || to_char(c.tomorrow, 'YYYY-MM-DD')
  from context c
  join public.tasks t on t.assignee_id = c.caller
  where t.due_at >= (c.tomorrow::timestamp at time zone 'UTC')
    and t.due_at < ((c.tomorrow + 1)::timestamp at time zone 'UTC')
    and t.status in ('todo', 'active', 'blocked', 'changes')
    and museum_private.is_member(t.project_id)
  on conflict (dedupe_key) do nothing
$$;

create or replace function public.museum_read_reminder(notice_id uuid)
returns void language sql security definer set search_path = ''
as $$
  update public.notifications set read_at = now()
  where id = notice_id and recipient_id = auth.uid() and read_at is null
$$;

revoke all on function public.museum_refresh_reminders(), public.museum_read_reminder(uuid) from public, anon;
grant execute on function public.museum_refresh_reminders(), public.museum_read_reminder(uuid) to authenticated;

commit;
