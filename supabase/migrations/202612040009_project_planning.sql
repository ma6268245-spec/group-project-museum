begin;

create function public.edit_museum_project(target_project_id uuid, project_title text, project_deadline date,
  previous_title text, previous_deadline date)
returns void language plpgsql security definer set search_path = ''
as $$
declare existing public.projects%rowtype;
begin
  select * into existing from public.projects where id = target_project_id and owner_id = auth.uid() for update;
  if not found then raise exception 'Only the project owner can edit this project.' using errcode = '42501'; end if;
  if coalesce(char_length(trim(project_title)), 0) not between 1 and 150 then
    raise exception 'Enter a project name between 1 and 150 characters.';
  end if;
  if existing.title is distinct from previous_title or existing.deadline is distinct from previous_deadline then
    raise exception 'This project was edited elsewhere. Refresh and try again.' using errcode = '40001';
  end if;
  update public.projects set title = trim(project_title), deadline = project_deadline where id = target_project_id;
end;
$$;

create function public.set_museum_prerequisites(target_project_id uuid, target_task_id uuid,
  prerequisite_ids uuid[], previous_ids uuid[])
returns void language plpgsql security definer set search_path = ''
as $$
declare
  current_ids uuid[];
  requested_ids uuid[];
begin
  -- Serialize graph changes so two simultaneous requests cannot create a cycle.
  perform 1 from public.projects where id = target_project_id and owner_id = auth.uid() for update;
  if not found then raise exception 'Only the project owner can set prerequisites.' using errcode = '42501'; end if;

  perform 1 from public.tasks where id = target_task_id and project_id = target_project_id
    and status not in ('review', 'done') for update;
  if not found then raise exception 'Prerequisites can only be edited on tasks open for work.'; end if;

  select array(select distinct p from unnest(prerequisite_ids) as p order by p) into requested_ids;
  select array(select d.prerequisite_id from public.task_dependencies d
    where d.project_id = target_project_id and d.task_id = target_task_id order by d.prerequisite_id) into current_ids;
  if current_ids is distinct from array(select p from unnest(previous_ids) as p order by p) then
    raise exception 'Prerequisites changed elsewhere. Refresh and try again.' using errcode = '40001';
  end if;
  if exists (select 1 from unnest(requested_ids) as p
    where not exists (select 1 from public.tasks t where t.id = p and t.project_id = target_project_id)) then
    raise exception 'Choose prerequisites from the same project.';
  end if;

  if exists (
    with recursive chain(id) as (
      select unnest(requested_ids)
      union
      select d.prerequisite_id from public.task_dependencies d join chain c on c.id = d.task_id
      where d.project_id = target_project_id
    ) select 1 from chain where id = target_task_id
  ) then raise exception 'These prerequisites would create a cycle.'; end if;

  delete from public.task_dependencies d where d.project_id = target_project_id and d.task_id = target_task_id
    and not (d.prerequisite_id = any(requested_ids));
  insert into public.task_dependencies (project_id, task_id, prerequisite_id)
  select target_project_id, target_task_id, p from unnest(requested_ids) as p
  on conflict do nothing;
end;
$$;

create function museum_private.require_museum_prerequisites()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.task_dependencies d join public.tasks p on p.id = d.prerequisite_id
    where d.project_id = new.project_id and d.task_id = new.id and p.status <> 'done') then
    raise exception 'Finish this task’s prerequisites before starting or submitting it.';
  end if;
  return new;
end;
$$;

create trigger museum_require_prerequisites before update of status on public.tasks
for each row when (old.status is distinct from new.status and new.status in ('active','review'))
execute function museum_private.require_museum_prerequisites();

revoke all on function museum_private.require_museum_prerequisites() from public, anon, authenticated;
revoke all on function public.edit_museum_project(uuid,text,date,text,date),
  public.set_museum_prerequisites(uuid,uuid,uuid[],uuid[]) from public, anon;
grant execute on function public.edit_museum_project(uuid,text,date,text,date),
  public.set_museum_prerequisites(uuid,uuid,uuid[],uuid[]) to authenticated;

commit;
