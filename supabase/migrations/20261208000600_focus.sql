-- Milestone 2: server-timed focus sessions, interval ledger, and local-day focus analytics.
-- Policy constants:
--   Active heartbeat interval (client): 30 seconds
--   Active lease duration: 90 seconds
--   Free mode cap: 14400 seconds (4 hours)
--   Paused inactivity limit: 60 minutes (3600 seconds)
--   Countdown target range: 300..14400 seconds

create table public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  request_id uuid not null,
  task_id uuid,
  skill_id uuid references public.skills,
  mode text not null check (mode in ('free', 'countdown')),
  state text not null check (state in ('active', 'paused', 'completed', 'interrupted')),
  target_seconds integer check (target_seconds between 300 and 14400),
  personal_timezone text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  last_heartbeat_at timestamptz not null default now(),
  lease_until timestamptz not null,
  revision integer not null default 1,
  unique(user_id, request_id),
  unique(id, user_id),
  foreign key (task_id, user_id) references public.tasks(id, user_id) on delete cascade,
  check ((mode = 'countdown') = (target_seconds is not null)),
  check ((state in ('completed', 'interrupted')) = (ended_at is not null))
);
create unique index one_live_session on public.study_sessions(user_id) where state in ('active', 'paused');

create table public.focus_intervals (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  user_id uuid not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  close_reason text check (close_reason in ('pause', 'stop', 'target', 'cap', 'expired')),
  foreign key (session_id, user_id) references public.study_sessions(id, user_id) on delete cascade,
  check (ended_at is null or ended_at >= started_at)
);
create unique index one_open_interval on public.focus_intervals(session_id) where ended_at is null;
create index focus_intervals_user on public.focus_intervals(user_id, started_at);

alter table public.study_sessions enable row level security;
alter table public.focus_intervals enable row level security;
revoke all on public.study_sessions, public.focus_intervals from public, anon, authenticated;
grant select on public.study_sessions, public.focus_intervals to authenticated;
create policy read_own_sessions on public.study_sessions for select to authenticated using (user_id = (select auth.uid()));
create policy read_own_intervals on public.focus_intervals for select to authenticated using (user_id = (select auth.uid()));

create function public.focus_settle(p_id uuid) returns public.study_sessions
language plpgsql security definer set search_path = '' as $$
declare
  sess public.study_sessions;
  closed_secs double precision;
  open_id uuid;
  open_start timestamptz;
  limit_secs integer;
  deadline timestamptz;
  expire_at timestamptz;
begin
  select * into sess from public.study_sessions where id = p_id for update;
  if not found then
    return null;
  end if;
  if sess.state in ('completed', 'interrupted') then
    return sess;
  end if;

  if sess.state = 'paused' then
    if sess.lease_until < now() then
      update public.study_sessions
      set state = 'interrupted', ended_at = sess.lease_until, revision = sess.revision + 1
      where id = sess.id
      returning * into sess;
    end if;
    return sess;
  end if;

  select coalesce(sum(extract(epoch from (ended_at - started_at))), 0)
  into closed_secs
  from public.focus_intervals
  where session_id = sess.id and ended_at is not null;

  select id, started_at
  into open_id, open_start
  from public.focus_intervals
  where session_id = sess.id and ended_at is null
  for update;

  limit_secs := coalesce(sess.target_seconds, 14400);
  deadline := open_start + make_interval(secs => greatest(0::double precision, limit_secs::double precision - closed_secs));

  if deadline <= now() and sess.lease_until >= deadline then
    update public.focus_intervals
    set ended_at = deadline, close_reason = case when sess.mode = 'countdown' then 'target' else 'cap' end
    where id = open_id;

    update public.study_sessions
    set state = 'completed', ended_at = deadline, revision = sess.revision + 1
    where id = sess.id
    returning * into sess;
  elsif sess.lease_until < now() then
    expire_at := greatest(open_start, least(sess.last_heartbeat_at, deadline));
    update public.focus_intervals
    set ended_at = expire_at, close_reason = 'expired'
    where id = open_id;

    update public.study_sessions
    set state = 'interrupted', ended_at = expire_at, revision = sess.revision + 1
    where id = sess.id
    returning * into sess;
  end if;

  return sess;
end $$;

create function public.focus_view(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sess public.study_sessions;
  task_title text;
  skill_title text;
  closed_secs double precision;
  open_start timestamptz;
  limit_secs integer;
  deadline timestamptz;
  open_secs double precision;
  focused_secs integer;
begin
  select * into strict sess from public.study_sessions where id = p_id;
  if sess.task_id is not null then
    select title into task_title from public.tasks where id = sess.task_id;
  end if;
  if sess.skill_id is not null then
    select title into skill_title from public.skills where id = sess.skill_id;
  end if;

  select coalesce(sum(extract(epoch from (ended_at - started_at))), 0)
  into closed_secs
  from public.focus_intervals
  where session_id = sess.id and ended_at is not null;

  select started_at
  into open_start
  from public.focus_intervals
  where session_id = sess.id and ended_at is null;

  limit_secs := coalesce(sess.target_seconds, 14400);
  if open_start is not null then
    deadline := open_start + make_interval(secs => greatest(0::double precision, limit_secs::double precision - closed_secs));
    open_secs := greatest(0::double precision, extract(epoch from (least(now(), deadline) - open_start)));
  else
    deadline := null;
    open_secs := 0;
  end if;

  focused_secs := least(limit_secs, floor(closed_secs + open_secs)::integer);

  return jsonb_build_object(
    'id', sess.id,
    'state', sess.state,
    'mode', sess.mode,
    'targetSeconds', sess.target_seconds,
    'taskId', sess.task_id,
    'taskTitle', task_title,
    'skillId', sess.skill_id,
    'skillTitle', skill_title,
    'revision', sess.revision,
    'startedAt', sess.started_at,
    'endedAt', sess.ended_at,
    'leaseUntil', sess.lease_until,
    'serverNow', now(),
    'deadline', deadline,
    'focusedSeconds', focused_secs
  );
end $$;

create function public.start_focus(
  p_request uuid,
  p_mode text,
  p_target integer default null,
  p_task uuid default null,
  p_skill uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  tz text;
  existing public.study_sessions;
  live_id uuid;
  live_row public.study_sessions;
  task_skill uuid;
  resolved_skill uuid;
  limit_secs integer;
  started timestamptz;
  initial_lease timestamptz;
  new_id uuid;
begin
  if p_mode not in ('free', 'countdown') then
    raise exception 'Invalid mode' using errcode = '22023';
  end if;
  if (p_mode = 'countdown' and (p_target is null or p_target < 300 or p_target > 14400))
     or (p_mode = 'free' and p_target is not null) then
    raise exception 'Invalid target' using errcode = '22023';
  end if;

  select timezone into strict tz from public.profiles where id = owner_id for update;

  select * into existing from public.study_sessions where user_id = owner_id and request_id = p_request;
  if found then
    if existing.mode <> p_mode
       or existing.target_seconds is distinct from p_target
       or existing.task_id is distinct from p_task then
      raise exception 'Idempotency key conflict' using errcode = 'PT409';
    end if;
    perform public.focus_settle(existing.id);
    return public.focus_view(existing.id);
  end if;

  select id into live_id
  from public.study_sessions
  where user_id = owner_id and state in ('active', 'paused')
  for update;
  if live_id is not null then
    live_row := public.focus_settle(live_id);
    if live_row.state in ('active', 'paused') then
      raise exception 'Active session exists' using errcode = 'PT409';
    end if;
  end if;

  if p_task is not null then
    select skill_id into task_skill
    from public.tasks
    where id = p_task and user_id = owner_id and archived_at is null;
    if not found then
      raise exception 'Task unavailable' using errcode = 'PT404';
    end if;
    resolved_skill := coalesce(p_skill, task_skill);
  else
    resolved_skill := p_skill;
  end if;

  if resolved_skill is not null and not exists (
    select 1
    from public.official_nodes n
    join public.roadmap_releases r on r.id = n.release_id
    where n.skill_id = resolved_skill and r.state = 'published'
  ) then
    raise exception 'Skill unavailable' using errcode = 'PT404';
  end if;

  limit_secs := coalesce(p_target, 14400);
  started := now();
  initial_lease := least(started + interval '90 seconds', started + make_interval(secs => limit_secs));

  insert into public.study_sessions(
    user_id, request_id, task_id, skill_id, mode, state, target_seconds,
    personal_timezone, started_at, last_heartbeat_at, lease_until
  )
  values (
    owner_id, p_request, p_task, resolved_skill, p_mode, 'active', p_target,
    tz, started, started, initial_lease
  )
  returning id into new_id;

  insert into public.focus_intervals(session_id, user_id, started_at)
  values (new_id, owner_id, started);

  return public.focus_view(new_id);
end $$;

create function public.focus_heartbeat(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sess public.study_sessions;
  closed_secs double precision;
  open_start timestamptz;
  limit_secs integer;
  deadline timestamptz;
begin
  select * into sess
  from public.study_sessions
  where id = p_id and user_id = auth.uid()
  for update;
  if not found then
    raise exception 'Session unavailable' using errcode = 'PT404';
  end if;

  sess := public.focus_settle(sess.id);
  if sess.state = 'active' then
    select coalesce(sum(extract(epoch from (ended_at - started_at))), 0)
    into closed_secs
    from public.focus_intervals
    where session_id = sess.id and ended_at is not null;

    select started_at
    into open_start
    from public.focus_intervals
    where session_id = sess.id and ended_at is null;

    limit_secs := coalesce(sess.target_seconds, 14400);
    deadline := open_start + make_interval(secs => greatest(0::double precision, limit_secs::double precision - closed_secs));

    update public.study_sessions
    set last_heartbeat_at = now(), lease_until = least(now() + interval '90 seconds', deadline)
    where id = sess.id;
  end if;

  return public.focus_view(sess.id);
end $$;

create function public.focus_action(p_id uuid, p_action text, p_revision integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sess public.study_sessions;
  closed_secs double precision;
  open_id uuid;
  open_start timestamptz;
  limit_secs integer;
  remaining_secs double precision;
  deadline timestamptz;
  close_at timestamptz;
begin
  if p_action not in ('pause', 'resume', 'stop') then
    raise exception 'Invalid action' using errcode = '22023';
  end if;

  select * into sess
  from public.study_sessions
  where id = p_id and user_id = auth.uid()
  for update;
  if not found then
    raise exception 'Session unavailable' using errcode = 'PT404';
  end if;

  if sess.state in ('completed', 'interrupted') then
    if p_action = 'stop' then
      return public.focus_view(sess.id);
    end if;
    raise exception 'Invalid session transition' using errcode = 'PT409';
  end if;

  if sess.revision <> p_revision then
    raise exception 'Session changed' using errcode = 'PT409';
  end if;

  sess := public.focus_settle(sess.id);
  if sess.state in ('completed', 'interrupted') then
    return public.focus_view(sess.id);
  end if;

  limit_secs := coalesce(sess.target_seconds, 14400);

  if p_action = 'pause' then
    if sess.state <> 'active' then
      raise exception 'Invalid session transition' using errcode = 'PT409';
    end if;
    select coalesce(sum(extract(epoch from (ended_at - started_at))), 0)
    into closed_secs
    from public.focus_intervals
    where session_id = sess.id and ended_at is not null;

    select id, started_at
    into open_id, open_start
    from public.focus_intervals
    where session_id = sess.id and ended_at is null
    for update;

    deadline := open_start + make_interval(secs => greatest(0::double precision, limit_secs::double precision - closed_secs));
    close_at := least(now(), deadline);

    update public.focus_intervals set ended_at = close_at, close_reason = 'pause' where id = open_id;
    update public.study_sessions
    set state = 'paused', lease_until = now() + interval '60 minutes', revision = sess.revision + 1
    where id = sess.id;

  elsif p_action = 'resume' then
    if sess.state <> 'paused' then
      raise exception 'Invalid session transition' using errcode = 'PT409';
    end if;
    select coalesce(sum(extract(epoch from (ended_at - started_at))), 0)
    into closed_secs
    from public.focus_intervals
    where session_id = sess.id and ended_at is not null;

    remaining_secs := greatest(0::double precision, limit_secs::double precision - closed_secs);
    if remaining_secs <= 0 then
      update public.study_sessions
      set state = 'completed', ended_at = now(), revision = sess.revision + 1
      where id = sess.id;
    else
      deadline := now() + make_interval(secs => remaining_secs);
      insert into public.focus_intervals(session_id, user_id, started_at)
      values (sess.id, sess.user_id, now());
      update public.study_sessions
      set state = 'active', last_heartbeat_at = now(),
          lease_until = least(now() + interval '90 seconds', deadline),
          revision = sess.revision + 1
      where id = sess.id;
    end if;

  elsif p_action = 'stop' then
    if sess.state = 'active' then
      select coalesce(sum(extract(epoch from (ended_at - started_at))), 0)
      into closed_secs
      from public.focus_intervals
      where session_id = sess.id and ended_at is not null;

      select id, started_at
      into open_id, open_start
      from public.focus_intervals
      where session_id = sess.id and ended_at is null
      for update;

      deadline := open_start + make_interval(secs => greatest(0::double precision, limit_secs::double precision - closed_secs));
      close_at := least(now(), deadline);
      update public.focus_intervals set ended_at = close_at, close_reason = 'stop' where id = open_id;
    else
      close_at := now();
    end if;
    update public.study_sessions
    set state = 'completed', ended_at = close_at, revision = sess.revision + 1
    where id = sess.id;
  end if;

  return public.focus_view(sess.id);
end $$;

create function public.get_active_focus() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  live_id uuid;
  sess public.study_sessions;
begin
  select id into live_id
  from public.study_sessions
  where user_id = auth.uid() and state in ('active', 'paused')
  for update;
  if live_id is null then
    return null;
  end if;
  sess := public.focus_settle(live_id);
  if sess.state in ('active', 'paused') then
    return public.focus_view(sess.id);
  end if;
  return null;
end $$;

create function public.my_focus_days(p_from date, p_to date)
returns table(local_date date, focus_seconds bigint)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_from is null or p_to is null or p_to < p_from or (p_to - p_from) > 366 then
    raise exception 'Invalid date range' using errcode = '22023';
  end if;

  return query
  with days as (
    select g::date as d
    from pg_catalog.generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') as g
  ),
  spans as (
    select
      i.started_at as s,
      coalesce(i.ended_at, least(now(), st.lease_until)) as e,
      st.personal_timezone as tz
    from public.focus_intervals i
    join public.study_sessions st on st.id = i.session_id
    where st.user_id = (select auth.uid())
      and i.started_at < ((p_to + 1)::timestamp at time zone st.personal_timezone)
      and coalesce(i.ended_at, least(now(), st.lease_until)) > (p_from::timestamp at time zone st.personal_timezone)
  ),
  split as (
    select
      g::date as d,
      extract(epoch from (
        least(sp.e, ((g::date + 1)::timestamp at time zone sp.tz))
        - greatest(sp.s, (g::date::timestamp at time zone sp.tz))
      )) as secs
    from spans sp
    cross join lateral pg_catalog.generate_series(
      ((sp.s at time zone sp.tz)::date)::timestamp,
      ((sp.e at time zone sp.tz)::date)::timestamp,
      interval '1 day'
    ) as g
    where g::date between p_from and p_to
      and least(sp.e, ((g::date + 1)::timestamp at time zone sp.tz)) > greatest(sp.s, (g::date::timestamp at time zone sp.tz))
  )
  select
    days.d as local_date,
    coalesce(floor(sum(split.secs)), 0)::bigint as focus_seconds
  from days
  left join split on split.d = days.d
  group by days.d
  order by days.d;
end $$;

-- Intended to be scheduled every minute via Supabase Cron in staging/production (not enabled locally).
create function public.reconcile_focus_sessions() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  row_item record;
  settled public.study_sessions;
  n integer := 0;
begin
  for row_item in
    select id
    from public.study_sessions
    where state in ('active', 'paused') and lease_until < now()
    order by lease_until
    for update skip locked
  loop
    settled := public.focus_settle(row_item.id);
    if settled.state in ('completed', 'interrupted') then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

revoke all on function
  public.focus_settle(uuid),
  public.focus_view(uuid),
  public.reconcile_focus_sessions()
from public, anon, authenticated;

revoke all on function
  public.start_focus(uuid, text, integer, uuid, uuid),
  public.focus_heartbeat(uuid),
  public.focus_action(uuid, text, integer),
  public.get_active_focus(),
  public.my_focus_days(date, date)
from public, anon;

grant execute on function
  public.start_focus(uuid, text, integer, uuid, uuid),
  public.focus_heartbeat(uuid),
  public.focus_action(uuid, text, integer),
  public.get_active_focus(),
  public.my_focus_days(date, date)
to authenticated;
