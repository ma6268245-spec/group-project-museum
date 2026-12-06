begin;

create table museum_private.project_exhibits (
  project_id uuid primary key references public.projects(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  published boolean not null default true,
  snapshot jsonb not null
);
alter table museum_private.project_exhibits enable row level security;
revoke all on museum_private.project_exhibits from public, anon, authenticated;

create function public.museum_exhibit_link(target_project_id uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select token from museum_private.project_exhibits
  where project_id = target_project_id and published and museum_private.is_owner(target_project_id)
$$;

create function public.publish_museum_exhibit(target_project_id uuid, exhibit_title text, exhibit_summary text, exhibit_work jsonb,
  expected_token uuid default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  piece jsonb;
  featured jsonb := '[]'::jsonb;
  result uuid;
  task_id uuid;
  work_url text;
  seen uuid[] := '{}';
begin
  perform 1 from public.projects where id = target_project_id and owner_id = auth.uid() for update;
  if not found then raise exception 'Only the project owner can publish an exhibit.' using errcode = '42501'; end if;
  if public.museum_exhibit_link(target_project_id) is distinct from expected_token then
    raise exception 'The sharing link has changed. Refresh before publishing.';
  end if;
  if coalesce(char_length(trim(exhibit_title)), 0) not between 1 and 150
    or coalesce(char_length(trim(exhibit_summary)), 0) not between 1 and 1500
    or jsonb_typeof(exhibit_work) is distinct from 'array' then
    raise exception 'Enter a title, a summary, and at least one approved work item.';
  end if;
  if jsonb_array_length(exhibit_work) not between 1 and 12 then
    raise exception 'Choose between one and twelve work items.';
  end if;

  for piece in select value from jsonb_array_elements(exhibit_work) loop
    if jsonb_typeof(piece) is distinct from 'object' or jsonb_typeof(piece->'title') is distinct from 'string'
      or exists (select 1 from jsonb_each(piece) as f where f.key in ('credit','description','url')
        and jsonb_typeof(f.value) not in ('null','string')) then
      raise exception 'Enter public work details as text.';
    end if;
    task_id := (piece->>'task_id')::uuid;
    if task_id is null or task_id = any(seen) or not exists (
      select 1 from public.tasks t where t.id = task_id and t.project_id = target_project_id and t.status = 'done'
        and exists (select 1 from public.submissions s where s.task_id = t.id)
    ) then raise exception 'Choose distinct approved work items from this project.'; end if;
    if coalesce(char_length(trim(piece->>'title')), 0) not between 1 and 150
      or coalesce(char_length(trim(piece->>'credit')), 0) > 120
      or coalesce(char_length(trim(piece->>'description')), 0) > 600 then
      raise exception 'Check the length of the exhibit work details.';
    end if;
    work_url := nullif(trim(piece->>'url'), '');
    if work_url is not null and (
      char_length(work_url) > 2048 or work_url !~* '^https://[a-z0-9.-]+(:[0-9]+)?([/?#][^[:space:]]*)?$'
      or position(chr(92) in work_url) > 0
    ) then raise exception 'Use a public HTTPS link for featured work.'; end if;
    seen := array_append(seen, task_id);
    featured := featured || jsonb_build_array(jsonb_build_object(
      'title', trim(piece->>'title'), 'credit', coalesce(trim(piece->>'credit'), ''),
      'description', coalesce(trim(piece->>'description'), ''), 'url', work_url
    ));
  end loop;

  insert into museum_private.project_exhibits as existing (project_id, snapshot)
  values (target_project_id, jsonb_build_object(
    'title', trim(exhibit_title), 'summary', trim(exhibit_summary), 'work', featured
  ))
  on conflict (project_id) do update set snapshot = excluded.snapshot, published = true,
    token = case when existing.published then existing.token else excluded.token end
  returning token into result;
  return result;
end;
$$;

create function public.unpublish_museum_exhibit(target_project_id uuid, expected_token uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.projects where id = target_project_id and owner_id = auth.uid() for update;
  if not found then raise exception 'Only the project owner can unpublish this exhibit.' using errcode = '42501'; end if;
  update museum_private.project_exhibits set published = false where project_id = target_project_id and published and token = expected_token;
  if not found then raise exception 'The sharing link has changed. Refresh before unpublishing.'; end if;
end;
$$;

create function public.read_museum_exhibit(exhibit_token uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select snapshot from museum_private.project_exhibits where token = exhibit_token and published
$$;

revoke all on function public.museum_exhibit_link(uuid), public.publish_museum_exhibit(uuid,text,text,jsonb,uuid),
  public.unpublish_museum_exhibit(uuid,uuid), public.read_museum_exhibit(uuid) from public, anon, authenticated;
grant execute on function public.museum_exhibit_link(uuid), public.publish_museum_exhibit(uuid,text,text,jsonb,uuid),
  public.unpublish_museum_exhibit(uuid,uuid) to authenticated;
grant execute on function public.read_museum_exhibit(uuid) to anon, authenticated;

commit;
