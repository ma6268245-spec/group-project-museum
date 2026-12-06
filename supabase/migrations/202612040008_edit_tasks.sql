begin;

create function public.edit_museum_task(
  target_task_id uuid, task_title text, task_criteria text, due_date date,
  previous_title text, previous_criteria text, previous_due_date date
)
returns void language plpgsql security definer set search_path = ''
as $$
declare existing public.tasks%rowtype;
begin
  select t.* into existing from public.tasks t
  where t.id = target_task_id and museum_private.is_owner(t.project_id)
  for update;
  if not found then
    raise exception 'Only the project owner can edit this task.' using errcode = '42501';
  end if;
  if coalesce(char_length(trim(task_title)), 0) not between 1 and 150
    or coalesce(char_length(trim(task_criteria)), 0) not between 1 and 2000
    or due_date is null then
    raise exception 'Enter a title, a due date, and acceptance criteria.';
  end if;
  if existing.title is distinct from previous_title
    or existing.criteria is distinct from previous_criteria
    or (existing.due_at at time zone 'UTC')::date is distinct from previous_due_date then
    raise exception 'This task was edited elsewhere. Refresh the workspace and try again.' using errcode = '40001';
  end if;
  update public.tasks set title = trim(task_title), criteria = trim(task_criteria),
    due_at = due_date::timestamp at time zone 'UTC'
  where id = target_task_id;
end;
$$;

revoke all on function public.edit_museum_task(uuid,text,text,date,text,text,date) from public, anon;
grant execute on function public.edit_museum_task(uuid,text,text,date,text,text,date) to authenticated;

commit;
