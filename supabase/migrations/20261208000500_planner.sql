-- Milestone 2: full personal task planner (priorities, estimates, ordering, skill links, archiving, rescheduling).

alter table public.tasks
  add column priority smallint not null default 0 check (priority between 0 and 3),
  add column estimate_seconds integer check (estimate_seconds between 60 and 86400),
  add column sort_order bigint not null default 0,
  add column skill_id uuid references public.skills,
  add column archived_at timestamptz,
  add column updated_at timestamptz not null default now();

alter table public.tasks add constraint tasks_id_user unique (id, user_id);

update public.tasks t
set sort_order = r.rn * 1024
from (
  select id, row_number() over (partition by user_id, due_date order by created_at, id) as rn
  from public.tasks
) r
where r.id = t.id;

drop index public.tasks_by_day;
create index tasks_by_day on public.tasks(user_id, due_date, sort_order) where archived_at is null;

drop function public.add_today_task(text, uuid);
drop function public.set_task_state(uuid, text, int);

create function public.create_task(
  p_request uuid,
  p_title text,
  p_due_date date default null,
  p_priority smallint default 0,
  p_estimate integer default null,
  p_skill uuid default null
) returns public.tasks
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  tz text;
  target_date date;
  trimmed text := trim(coalesce(p_title, ''));
  next_order bigint;
  result public.tasks;
begin
  select timezone into strict tz from public.profiles where id = owner_id for update;
  select * into result from public.tasks where user_id = owner_id and request_id = p_request;
  if found then
    if result.title <> trimmed then
      raise exception 'Idempotency key conflict' using errcode = 'PT409';
    end if;
    return result;
  end if;

  if p_skill is not null and not exists (
    select 1
    from public.official_nodes n
    join public.roadmap_releases r on r.id = n.release_id
    where n.skill_id = p_skill and r.state = 'published'
  ) then
    raise exception 'Skill unavailable' using errcode = 'PT404';
  end if;

  target_date := coalesce(p_due_date, (now() at time zone tz)::date);
  select coalesce(max(sort_order), 0) + 1024
  into next_order
  from public.tasks
  where user_id = owner_id and due_date = target_date and archived_at is null;

  insert into public.tasks(user_id, request_id, title, due_date, priority, estimate_seconds, sort_order, skill_id)
  values (owner_id, p_request, trimmed, target_date, coalesce(p_priority, 0), p_estimate, next_order, p_skill)
  returning * into result;
  return result;
end $$;

create function public.update_task(
  p_id uuid,
  p_revision integer,
  p_title text default null,
  p_due_date date default null,
  p_priority smallint default null,
  p_estimate integer default null,
  p_clear_estimate boolean default false,
  p_state text default null
) returns public.tasks
language plpgsql security definer set search_path = '' as $$
declare
  result public.tasks;
  next_order bigint;
  next_state text;
  next_completed_at timestamptz;
  next_estimate integer;
begin
  select * into result
  from public.tasks
  where id = p_id and user_id = auth.uid() and archived_at is null
  for update;
  if not found then
    raise exception 'Task unavailable' using errcode = 'PT404';
  end if;
  if result.revision <> p_revision then
    raise exception 'Task changed' using errcode = 'PT409';
  end if;
  if p_state is not null and p_state not in ('open', 'completed') then
    raise exception 'Invalid state' using errcode = '22023';
  end if;

  if p_due_date is not null and p_due_date <> result.due_date then
    select coalesce(max(sort_order), 0) + 1024
    into next_order
    from public.tasks
    where user_id = result.user_id and due_date = p_due_date and archived_at is null;
  else
    next_order := result.sort_order;
  end if;

  next_state := coalesce(p_state, result.state);
  next_completed_at := case
    when next_state = result.state then result.completed_at
    when next_state = 'completed' then now()
    else null
  end;
  next_estimate := case
    when p_clear_estimate then null
    when p_estimate is not null then p_estimate
    else result.estimate_seconds
  end;

  update public.tasks
  set
    title = case when p_title is not null then trim(p_title) else result.title end,
    due_date = coalesce(p_due_date, result.due_date),
    priority = coalesce(p_priority, result.priority),
    estimate_seconds = next_estimate,
    sort_order = next_order,
    state = next_state,
    completed_at = next_completed_at,
    revision = result.revision + 1,
    updated_at = now()
  where id = p_id
  returning * into result;
  return result;
end $$;

create function public.archive_task(p_id uuid, p_revision integer) returns public.tasks
language plpgsql security definer set search_path = '' as $$
declare
  result public.tasks;
begin
  select * into result
  from public.tasks
  where id = p_id and user_id = auth.uid() and archived_at is null
  for update;
  if not found then
    raise exception 'Task unavailable' using errcode = 'PT404';
  end if;
  if result.revision <> p_revision then
    raise exception 'Task changed' using errcode = 'PT409';
  end if;

  update public.tasks
  set archived_at = now(), revision = result.revision + 1, updated_at = now()
  where id = p_id
  returning * into result;
  return result;
end $$;

create function public.move_task(p_id uuid, p_revision integer, p_direction text) returns public.tasks
language plpgsql security definer set search_path = '' as $$
declare
  result public.tasks;
  neighbour public.tasks;
  new_self_order bigint;
  new_other_order bigint;
begin
  if p_direction not in ('up', 'down') then
    raise exception 'Invalid direction' using errcode = '22023';
  end if;

  select * into result
  from public.tasks
  where id = p_id and user_id = auth.uid() and archived_at is null
  for update;
  if not found then
    raise exception 'Task unavailable' using errcode = 'PT404';
  end if;
  if result.revision <> p_revision then
    raise exception 'Task changed' using errcode = 'PT409';
  end if;

  if p_direction = 'up' then
    select * into neighbour
    from public.tasks
    where user_id = result.user_id
      and due_date = result.due_date
      and archived_at is null
      and (sort_order, id) < (result.sort_order, result.id)
    order by sort_order desc, id desc
    limit 1
    for update;
  else
    select * into neighbour
    from public.tasks
    where user_id = result.user_id
      and due_date = result.due_date
      and archived_at is null
      and (sort_order, id) > (result.sort_order, result.id)
    order by sort_order asc, id asc
    limit 1
    for update;
  end if;

  if neighbour.id is null then
    return result;
  end if;

  if result.sort_order = neighbour.sort_order then
    new_other_order := neighbour.sort_order;
    new_self_order := case when p_direction = 'up' then neighbour.sort_order - 1 else neighbour.sort_order + 1 end;
  else
    new_self_order := neighbour.sort_order;
    new_other_order := result.sort_order;
  end if;

  update public.tasks
  set sort_order = new_other_order, revision = neighbour.revision + 1, updated_at = now()
  where id = neighbour.id;

  update public.tasks
  set sort_order = new_self_order, revision = result.revision + 1, updated_at = now()
  where id = result.id
  returning * into result;
  return result;
end $$;

create function public.reschedule_overdue() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  tz text;
  today_date date;
  next_order bigint;
  moved_count integer := 0;
  row_item record;
begin
  select timezone into strict tz from public.profiles where id = owner_id for update;
  today_date := (now() at time zone tz)::date;
  select coalesce(max(sort_order), 0)
  into next_order
  from public.tasks
  where user_id = owner_id and due_date = today_date and archived_at is null;

  for row_item in
    select id
    from public.tasks
    where user_id = owner_id and archived_at is null and state = 'open' and due_date < today_date
    order by due_date, sort_order, id
    for update
  loop
    next_order := next_order + 1024;
    update public.tasks
    set due_date = today_date, sort_order = next_order, revision = revision + 1, updated_at = now()
    where id = row_item.id;
    moved_count := moved_count + 1;
  end loop;

  return moved_count;
end $$;

revoke all on function
  public.create_task(uuid, text, date, smallint, integer, uuid),
  public.update_task(uuid, integer, text, date, smallint, integer, boolean, text),
  public.archive_task(uuid, integer),
  public.move_task(uuid, integer, text),
  public.reschedule_overdue()
from public, anon;

grant execute on function
  public.create_task(uuid, text, date, smallint, integer, uuid),
  public.update_task(uuid, integer, text, date, smallint, integer, boolean, text),
  public.archive_task(uuid, integer),
  public.move_task(uuid, integer, text),
  public.reschedule_overdue()
to authenticated;
