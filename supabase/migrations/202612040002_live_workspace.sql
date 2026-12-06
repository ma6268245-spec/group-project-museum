begin;

-- All cross-account reads are scoped to the caller's relationships.
create function public.museum_workspace()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'account', (
      select jsonb_build_object('name', p.display_name, 'account_id', p.account_id)
      from public.profiles p where p.user_id = auth.uid()
    ),
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', p.display_name, 'account_id', p.account_id, 'status', f.status,
        'incoming', f.requester_id <> auth.uid()
      ) order by p.display_name, p.account_id)
      from public.friend_requests f
      join public.profiles p on p.user_id = case when f.low_id = auth.uid() then f.high_id else f.low_id end
      where auth.uid() in (f.low_id, f.high_id)
    ), '[]'::jsonb),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'title', p.title, 'deadline', p.deadline, 'owner', p.owner_id = auth.uid(),
        'members', (
          select jsonb_agg(jsonb_build_object('name', member.display_name, 'owner', pm.user_id = p.owner_id)
            order by (pm.user_id = p.owner_id) desc, member.display_name, member.account_id)
          from public.project_members pm join public.profiles member on member.user_id = pm.user_id
          where pm.project_id = p.id
        )
      ) order by p.created_at desc, p.id)
      from public.projects p join public.project_members m on m.project_id = p.id
      where m.user_id = auth.uid()
    ), '[]'::jsonb),
    'invitations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'title', p.title, 'name', other_person.display_name,
        'incoming', i.recipient_id = auth.uid(), 'expires_at', i.expires_at,
        'status', case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status end
      ) order by i.expires_at desc, i.id)
      from public.project_invitations i join public.projects p on p.id = i.project_id
      join public.profiles other_person on other_person.user_id =
        case when i.recipient_id = auth.uid() then p.owner_id else i.recipient_id end
      where i.recipient_id = auth.uid() or p.owner_id = auth.uid()
    ), '[]'::jsonb)
  )
  where auth.uid() is not null
$$;

create function public.send_museum_friend_request(target_account_id text)
returns void language plpgsql security definer set search_path = ''
as $$
declare caller uuid := auth.uid(); target uuid;
begin
  if caller is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select p.user_id into target from public.profiles p where p.account_id = upper(trim(target_account_id));
  if target is null or target = caller then raise exception 'Enter another member's valid Account ID.'; end if;

  insert into public.friend_requests (low_id, high_id, requester_id)
  values (least(caller, target), greatest(caller, target), caller)
  on conflict (low_id, high_id) do nothing;
  if not found then raise exception 'A friend request already exists for this account.'; end if;
end
$$;

create function public.respond_to_museum_friend_request(requester_account_id text, accept_request boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare caller uuid := auth.uid(); requester uuid;
begin
  if caller is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if accept_request is null then raise exception 'Choose accept or decline.'; end if;
  select p.user_id into requester from public.profiles p where p.account_id = upper(trim(requester_account_id));
  update public.friend_requests f
  set status = case when accept_request then 'accepted' else 'declined' end
  where f.low_id = least(caller, requester) and f.high_id = greatest(caller, requester)
    and f.requester_id = requester and requester <> caller and f.status = 'pending';
  if not found then raise exception 'This friend request is unavailable.'; end if;
end
$$;

create function public.send_museum_project_invite(target_project_id uuid, target_account_id text)
returns void language plpgsql security definer set search_path = ''
as $$
declare caller uuid := auth.uid(); target uuid;
begin
  perform 1 from public.projects p where p.id = target_project_id and p.owner_id = caller for update;
  if not found then raise exception 'Only the project owner can send invitations.' using errcode = '42501'; end if;
  select p.user_id into target from public.profiles p where p.account_id = upper(trim(target_account_id));
  if target is null or target = caller then raise exception 'Enter another member's valid Account ID.'; end if;
  if exists (select 1 from public.project_members m where m.project_id = target_project_id and m.user_id = target) then
    raise exception 'This account already belongs to the project.';
  end if;

  update public.project_invitations i set status = 'revoked'
  where i.project_id = target_project_id and i.recipient_id = target and i.status = 'pending' and i.expires_at <= now();
  insert into public.project_invitations (project_id, recipient_id) values (target_project_id, target)
  on conflict (project_id, recipient_id) where status = 'pending' do nothing;
  if not found then raise exception 'An invitation is already pending.'; end if;
end
$$;

create function public.respond_to_museum_project_invite(invitation_id uuid, accept_invitation boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare caller uuid := auth.uid(); target_project uuid;
begin
  if caller is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if accept_invitation is null then raise exception 'Choose accept or decline.'; end if;
  select i.project_id into target_project from public.project_invitations i
  where i.id = invitation_id and i.recipient_id = caller;
  perform 1 from public.projects p where p.id = target_project for update;
  update public.project_invitations i
  set status = case when accept_invitation then 'accepted' else 'declined' end
  where i.id = invitation_id and i.recipient_id = caller and i.status = 'pending' and i.expires_at > now();
  if not found then raise exception 'This project invitation is unavailable or expired.'; end if;
  if accept_invitation then
    insert into public.project_members (project_id, user_id) values (target_project, caller)
    on conflict (project_id, user_id) do nothing;
  end if;
end
$$;

revoke all on function public.museum_workspace(), public.send_museum_friend_request(text),
  public.respond_to_museum_friend_request(text, boolean), public.send_museum_project_invite(uuid, text),
  public.respond_to_museum_project_invite(uuid, boolean) from public, anon;
grant execute on function public.museum_workspace(), public.send_museum_friend_request(text),
  public.respond_to_museum_friend_request(text, boolean), public.send_museum_project_invite(uuid, text),
  public.respond_to_museum_project_invite(uuid, boolean) to authenticated;

commit;
