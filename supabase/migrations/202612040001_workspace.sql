begin;

create schema if not exists museum_private;
revoke all on schema museum_private from public;
grant usage on schema museum_private to authenticated;

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  account_id text not null unique default ('GPM-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))),
  display_name text not null check (char_length(trim(display_name)) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(user_id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 150),
  deadline date,
  created_at timestamptz not null default now()
);

create table public.project_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_members_by_user on public.project_members (user_id, project_id);

create table public.project_invitations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  recipient_id uuid not null references public.profiles(user_id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined','revoked')),
  expires_at timestamptz not null default now() + interval '7 days'
);
create unique index one_pending_invitation on public.project_invitations(project_id, recipient_id) where status = 'pending';
create index project_invitations_by_recipient on public.project_invitations(recipient_id);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  assignee_id uuid,
  title text not null check (char_length(trim(title)) between 1 and 150),
  criteria text not null,
  due_at timestamptz not null,
  status text not null default 'todo' check (status in ('todo','active','blocked','review','changes','done')),
  completed_at timestamptz,
  blocker text,
  feedback text,
  unique (project_id, id),
  foreign key (project_id, assignee_id) references public.project_members(project_id, user_id) on delete set null (assignee_id),
  check ((status = 'done') = (completed_at is not null))
);
create index tasks_by_assignee on public.tasks(assignee_id, due_at);

create table public.task_dependencies (
  project_id uuid not null,
  task_id uuid not null,
  prerequisite_id uuid not null,
  primary key (project_id, task_id, prerequisite_id),
  foreign key (project_id, task_id) references public.tasks(project_id, id) on delete cascade,
  foreign key (project_id, prerequisite_id) references public.tasks(project_id, id) on delete cascade,
  check (task_id <> prerequisite_id)
);

create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  author_id uuid references public.profiles(user_id) on delete set null,
  url text not null check (url ~* '^https?://[^[:space:]]+$'),
  note text not null check (char_length(trim(note)) > 0),
  created_at timestamptz not null default now()
);
create index submissions_by_task on public.submissions(task_id, created_at);

create table public.checkpoints (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null,
  due_at timestamptz not null
);
create index checkpoints_by_project on public.checkpoints(project_id, due_at);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(user_id) on delete cascade,
  task_id uuid references public.tasks(id) on delete cascade,
  title text not null,
  dedupe_key text unique,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_by_recipient on public.notifications(recipient_id, created_at desc);

create table public.friend_requests (
  low_id uuid not null references public.profiles(user_id) on delete cascade,
  high_id uuid not null references public.profiles(user_id) on delete cascade,
  requester_id uuid not null,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  primary key (low_id, high_id),
  check (low_id < high_id and requester_id in (low_id, high_id))
);

create function museum_private.is_member(target_project uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from public.project_members
  where project_id = target_project and user_id = (select auth.uid())
) $$;

create function museum_private.is_owner(target_project uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (
  select 1 from public.projects
  where id = target_project and owner_id = (select auth.uid())
) $$;

revoke all on function museum_private.is_member(uuid), museum_private.is_owner(uuid) from public;
grant execute on function museum_private.is_member(uuid), museum_private.is_owner(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.project_invitations enable row level security;
alter table public.tasks enable row level security;
alter table public.task_dependencies enable row level security;
alter table public.submissions enable row level security;
alter table public.checkpoints enable row level security;
alter table public.notifications enable row level security;
alter table public.friend_requests enable row level security;

create policy own_profile on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy member_project on public.projects for select to authenticated using (museum_private.is_member(id));
create policy member_roster on public.project_members for select to authenticated using (museum_private.is_member(project_id));
create policy invited_or_owner on public.project_invitations for select to authenticated using (recipient_id = (select auth.uid()) or museum_private.is_owner(project_id));
create policy member_tasks on public.tasks for select to authenticated using (museum_private.is_member(project_id));
create policy member_dependencies on public.task_dependencies for select to authenticated using (museum_private.is_member(project_id));
create policy member_submissions on public.submissions for select to authenticated using (
  exists (select 1 from public.tasks where tasks.id = submissions.task_id)
);
create policy member_checkpoints on public.checkpoints for select to authenticated using (museum_private.is_member(project_id));
create policy own_notifications on public.notifications for select to authenticated using (recipient_id = (select auth.uid()));
create policy involved_friend_requests on public.friend_requests for select to authenticated using ((select auth.uid()) in (low_id, high_id));

revoke all on public.profiles, public.projects, public.project_members, public.project_invitations,
  public.tasks, public.task_dependencies, public.submissions, public.checkpoints,
  public.notifications, public.friend_requests from anon, authenticated;
grant select on public.profiles, public.projects, public.project_members, public.project_invitations,
  public.tasks, public.task_dependencies, public.submissions, public.checkpoints,
  public.notifications, public.friend_requests to authenticated;

create function public.ensure_museum_profile(requested_name text)
returns public.profiles language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  result public.profiles;
begin
  if caller is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into result from public.profiles where user_id = caller;
  if found then return result; end if;
  for attempt in 1..5 loop
    begin
      insert into public.profiles(user_id, display_name)
        values (caller, trim(requested_name))
        on conflict (user_id) do nothing;
      select * into strict result from public.profiles where user_id = caller;
      return result;
    exception when unique_violation then
      if attempt = 5 then raise; end if;
    end;
  end loop;
end $$;

create function public.create_museum_project(project_title text, project_deadline date default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare caller uuid := auth.uid(); result uuid;
begin
  if caller is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  insert into public.projects(owner_id, title, deadline)
    values (caller, trim(project_title), project_deadline) returning id into result;
  insert into public.project_members(project_id, user_id) values (result, caller);
  return result;
end $$;

revoke all on function public.ensure_museum_profile(text), public.create_museum_project(text,date) from public, anon;
grant execute on function public.ensure_museum_profile(text), public.create_museum_project(text,date) to authenticated;

commit;
