begin;

create or replace function museum_private.notify_task_handoff()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  recipient uuid;
  prefix text;
begin
  if tg_op = 'INSERT' then
    recipient := new.assignee_id;
    prefix := 'Task assigned: ';
  elsif old.status is distinct from new.status then
    case new.status
      when 'review' then
        select p.owner_id into recipient from public.projects p where p.id = new.project_id;
        prefix := 'Ready for review: ';
      when 'changes' then
        recipient := new.assignee_id;
        prefix := 'Changes requested: ';
      when 'done' then
        recipient := new.assignee_id;
        prefix := 'Work approved: ';
      else null;
    end case;
  end if;

  if recipient is not null and recipient is distinct from auth.uid() then
    insert into public.notifications (recipient_id, task_id, title)
    values (recipient, new.id, prefix || new.title);
  end if;
  return new;
end;
$$;

revoke all on function museum_private.notify_task_handoff() from public, anon, authenticated;
create trigger museum_task_handoff
after insert or update of status on public.tasks
for each row execute function museum_private.notify_task_handoff();

commit;
