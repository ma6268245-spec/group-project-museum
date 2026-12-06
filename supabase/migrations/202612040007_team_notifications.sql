begin;

alter table public.notifications add column destination text
  check (destination in ('friends', 'invitations'));

create function museum_private.notify_friend_request()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.notifications (recipient_id, title, destination)
  select case when new.requester_id = new.low_id then new.high_id else new.low_id end,
    'Friend request from ' || p.display_name, 'friends'
  from public.profiles p where p.user_id = new.requester_id;
  return new;
end;
$$;

create function museum_private.notify_project_invitation()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.notifications (recipient_id, title, destination)
  select new.recipient_id, 'Project invitation: ' || p.title, 'invitations'
  from public.projects p where p.id = new.project_id;
  return new;
end;
$$;

revoke all on function museum_private.notify_friend_request(), museum_private.notify_project_invitation()
  from public, anon, authenticated;

create trigger museum_friend_request_notice
after insert on public.friend_requests
for each row when (new.status = 'pending') execute function museum_private.notify_friend_request();

create trigger museum_project_invitation_notice
after insert on public.project_invitations
for each row when (new.status = 'pending') execute function museum_private.notify_project_invitation();

commit;
