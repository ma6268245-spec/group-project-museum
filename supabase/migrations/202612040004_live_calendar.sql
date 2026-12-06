begin;

create function public.save_museum_checkpoint(
  target_project_id uuid,
  checkpoint_title text,
  checkpoint_date date,
  target_checkpoint_id uuid default null
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare saved_id uuid;
begin
  if auth.uid() is null or not museum_private.is_owner(target_project_id) then
    raise exception 'Only the project owner can manage checkpoints.' using errcode = '42501';
  end if;
  if coalesce(char_length(trim(checkpoint_title)), 0) not between 1 and 150
    or checkpoint_date is null or not isfinite(checkpoint_date) then
    raise exception 'Enter a checkpoint title and a valid date.';
  end if;

  if target_checkpoint_id is null then
    insert into public.checkpoints (project_id, title, due_at)
    values (target_project_id, trim(checkpoint_title), checkpoint_date::timestamp at time zone 'UTC')
    returning id into saved_id;
  else
    update public.checkpoints c
    set title = trim(checkpoint_title), due_at = checkpoint_date::timestamp at time zone 'UTC'
    where c.id = target_checkpoint_id and c.project_id = target_project_id
    returning c.id into saved_id;
    if not found then raise exception 'This checkpoint is unavailable.' using errcode = '42501'; end if;
  end if;
  return saved_id;
end
$$;

revoke all on function public.save_museum_checkpoint(uuid,text,date,uuid) from public, anon;
grant execute on function public.save_museum_checkpoint(uuid,text,date,uuid) to authenticated;

commit;
