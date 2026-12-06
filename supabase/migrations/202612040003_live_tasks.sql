begin;

create function public.museum_project_tasks(target_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare caller uuid := auth.uid(); result jsonb;
begin
  if caller is null or not museum_private.is_member(target_project_id) then
    raise exception 'This project is unavailable.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.user_id, 'name', p.display_name, 'account_id', p.account_id)
        order by p.display_name, p.account_id)
      from public.project_members m join public.profiles p on p.user_id = m.user_id
      where m.project_id = target_project_id
    ), '[]'::jsonb),
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'criteria', t.criteria, 'status', t.status,
        'due', (t.due_at at time zone 'UTC')::date, 'completed_at', t.completed_at,
        'assignee', p.display_name, 'mine', coalesce(t.assignee_id = caller, false),
        'blocker', t.blocker, 'feedback', t.feedback,
        'submissions', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', s.id, 'url', s.url, 'note', s.note, 'at', s.created_at, 'author', author.display_name
          ) order by s.created_at desc, s.id desc)
          from public.submissions s left join public.profiles author on author.user_id = s.author_id
          where s.task_id = t.id
        ), '[]'::jsonb)
      ) order by t.due_at, t.title, t.id)
      from public.tasks t left join public.profiles p on p.user_id = t.assignee_id
      where t.project_id = target_project_id
    ), '[]'::jsonb)
  ) into result;
  return result;
end
$$;

create function public.assign_museum_task(
  target_project_id uuid, task_title text, task_criteria text, due_date date, assignee uuid
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare result uuid;
begin
  if auth.uid() is null or not museum_private.is_owner(target_project_id) then
    raise exception 'Only the project owner can assign tasks.' using errcode = '42501';
  end if;
  if coalesce(char_length(trim(task_title)), 0) not between 1 and 150
    or coalesce(char_length(trim(task_criteria)), 0) not between 1 and 2000
    or due_date is null then
    raise exception 'Enter a title, a due date, and acceptance criteria.';
  end if;
  if assignee is null or not exists (
    select 1 from public.project_members m where m.project_id = target_project_id and m.user_id = assignee
  ) then
    raise exception 'Choose a current project member.';
  end if;

  insert into public.tasks (project_id, title, criteria, due_at, assignee_id)
  values (target_project_id, trim(task_title), trim(task_criteria), due_date::timestamp at time zone 'UTC', assignee)
  returning id into result;
  return result;
end
$$;

create function public.update_museum_task(
  target_task_id uuid, task_action text, task_note text default null,
  submission_url text default null, expected_submission_id uuid default null
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  task public.tasks%rowtype;
  is_owner boolean;
  next_status text;
  note text := trim(task_note);
  link text := trim(submission_url);
  latest_submission uuid;
begin
  if caller is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select t.* into task from public.tasks t
  where t.id = target_task_id and museum_private.is_member(t.project_id)
  for update;
  if not found then raise exception 'This task is unavailable.' using errcode = '42501'; end if;
  is_owner := museum_private.is_owner(task.project_id);

  if task_action in ('approve', 'changes') then
    if not is_owner then raise exception 'Only the project owner can review work.' using errcode = '42501'; end if;
    if task.status <> 'review' then raise exception 'Refresh the task to see its current status.'; end if;
    select s.id into latest_submission from public.submissions s
    where s.task_id = task.id order by s.created_at desc, s.id desc limit 1;
    if latest_submission is null or expected_submission_id is distinct from latest_submission then
      raise exception 'This submission has changed. Refresh the task before reviewing.';
    end if;
    next_status := case when task_action = 'approve' then 'done' else 'changes' end;
  else
    if caller is distinct from task.assignee_id then
      raise exception 'Only the assignee can update or submit this task.' using errcode = '42501';
    end if;
    if task_action = 'start' and task.status in ('todo', 'blocked', 'changes') then
      next_status := 'active';
    elsif task_action in ('submit', 'block') and task.status in ('todo', 'active', 'changes') then
      next_status := case when task_action = 'submit' then 'review' else 'blocked' end;
    else
      raise exception 'This action is unavailable for the current task status.';
    end if;
  end if;

  if task_action in ('submit', 'block', 'changes') and coalesce(char_length(note), 0) not between 1 and 2000 then
    raise exception 'Enter a note between 1 and 2000 characters.';
  end if;
  if task_action = 'submit' then
    if coalesce(char_length(link), 0) not between 1 and 2048
      or link !~* '^https?://[^[:space:]/?#]+[^[:space:]]*$' then
      raise exception 'Enter a valid HTTP or HTTPS work link.';
    end if;
    insert into public.submissions (task_id, author_id, url, note, created_at)
    values (task.id, caller, link, note, clock_timestamp());
  end if;
  update public.tasks t set
    status = next_status,
    completed_at = case when next_status = 'done' then now() else null end,
    blocker = case when next_status = 'blocked' then note else null end,
    feedback = case when next_status = 'changes' then note else t.feedback end
  where t.id = task.id;
end
$$;

revoke all on function public.museum_project_tasks(uuid), public.assign_museum_task(uuid,text,text,date,uuid),
  public.update_museum_task(uuid,text,text,text,uuid) from public, anon;
grant execute on function public.museum_project_tasks(uuid), public.assign_museum_task(uuid,text,text,date,uuid),
  public.update_museum_task(uuid,text,text,text,uuid) to authenticated;

commit;
