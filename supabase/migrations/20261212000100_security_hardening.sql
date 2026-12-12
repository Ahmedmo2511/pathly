-- Full Project Review Hardening:
-- 1. Lock down is_room_member & can_view_avatar against anon access and cross-user probing.
-- 2. Enforce archived_at is null consistently across start_focus, preview_room_invite,
--    room_leaderboard, accept_room_rules, set_room_member_preferences, update_room_settings,
--    can_view_avatar, and finalize_due_room_weeks.
-- 3. Freeze room timezone after the first recorded study session in that room (Spec Page 32).

create or replace function public.is_room_member(p_room uuid, p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select
    p_user is not null
    and (auth.uid() is null or p_user = auth.uid())
    and exists (
      select 1
      from public.room_members m
      join public.study_rooms r on r.id = m.room_id
      where m.room_id = p_room
        and m.user_id = p_user
        and m.status = 'active'
        and r.archived_at is null
    );
$$;

create or replace function public.can_view_avatar(p_target uuid, p_viewer uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select
    p_viewer is not null
    and (auth.uid() is null or p_viewer = auth.uid())
    and (
      p_target = p_viewer
      or exists (
        select 1
        from public.room_members m1
        join public.room_members m2
          on m2.room_id = m1.room_id
        join public.study_rooms r
          on r.id = m1.room_id
        where m1.user_id = p_viewer
          and m2.user_id = p_target
          and m1.status = 'active'
          and m2.status = 'active'
          and r.archived_at is null
      )
      or exists (
        select 1
        from public.friendships f
        where f.state = 'accepted'
          and (
            (f.user_low_id = p_viewer and f.user_high_id = p_target)
            or (f.user_low_id = p_target and f.user_high_id = p_viewer)
          )
      )
    );
$$;

revoke all on function
  public.is_room_member(uuid, uuid),
  public.can_view_avatar(uuid, uuid)
from public, anon;

grant execute on function
  public.is_room_member(uuid, uuid),
  public.can_view_avatar(uuid, uuid)
to authenticated;

-- Reject archived rooms in preview_room_invite
create or replace function public.preview_room_invite(p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  attempt_count integer;
  inv public.room_invites;
  rm public.study_rooms;
  mem public.room_members;
  active_count integer;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid invite code' using errcode = 'PT404';
  end if;

  select count(*) into attempt_count
  from public.room_rate_limits
  where user_id = actor
    and action = 'invite_attempt'
    and created_at >= now() - interval '10 minutes';

  if attempt_count >= 20 then
    raise exception 'Too many invite attempts. Please wait a few minutes.' using errcode = 'PT429';
  end if;

  insert into public.room_rate_limits(user_id, action) values (actor, 'invite_attempt');

  select * into inv
  from public.room_invites
  where token_hash = p_token_hash and revoked_at is null;

  if not found then
    raise exception 'Invite invalid or revoked' using errcode = 'PT404';
  end if;

  select * into strict rm from public.study_rooms where id = inv.room_id;
  if rm.archived_at is not null then
    raise exception 'Invite invalid or revoked' using errcode = 'PT404';
  end if;

  select * into mem from public.room_members where room_id = rm.id and user_id = actor;

  if found and mem.status = 'banned' then
    raise exception 'You are banned from this room' using errcode = '42501';
  end if;

  select count(*) into active_count
  from public.room_members
  where room_id = rm.id and status = 'active';

  return jsonb_build_object(
    'roomId', rm.id,
    'name', rm.name,
    'description', rm.description,
    'rulesText', rm.rules_text,
    'rulesVersion', rm.rules_version,
    'accentColor', rm.accent_color,
    'capacity', rm.capacity,
    'activeMemberCount', active_count,
    'alreadyMember', coalesce(mem.status = 'active', false)
  );
end $$;

-- Reject archived rooms in accept_room_rules
create or replace function public.accept_room_rules(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  rm public.study_rooms;
  mem public.room_members;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into rm from public.study_rooms where id = p_room and archived_at is null;
  if not found then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;

  select * into mem
  from public.room_members
  where room_id = p_room and user_id = actor and status = 'active'
  for update;

  if not found then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;

  update public.room_members
  set accepted_rules_version = rm.rules_version, last_seen_at = now()
  where room_id = p_room and user_id = actor;

  return jsonb_build_object(
    'roomId', rm.id,
    'acceptedRulesVersion', rm.rules_version
  );
end $$;

-- Reject archived rooms in set_room_member_preferences
create or replace function public.set_room_member_preferences(
  p_room uuid,
  p_hide_from_leaderboard boolean
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not public.is_room_member(p_room, actor) then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;

  update public.room_members
  set hide_from_leaderboard = coalesce(p_hide_from_leaderboard, false),
      last_seen_at = now()
  where room_id = p_room and user_id = actor and status = 'active';

  return jsonb_build_object(
    'roomId', p_room,
    'hideFromLeaderboard', coalesce(p_hide_from_leaderboard, false)
  );
end $$;

-- Reject archived rooms & freeze room timezone after first recorded session (Spec Page 32)
create or replace function public.update_room_settings(
  p_room uuid,
  p_name text default null,
  p_description text default null,
  p_rules text default null,
  p_timezone text default null,
  p_accent text default null,
  p_leaderboard_enabled boolean default null
) returns public.study_rooms
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  rm public.study_rooms;
  next_name text;
  next_desc text;
  next_rules text;
  next_tz text;
  next_accent text;
  next_rules_version integer;
  next_lb boolean;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into rm from public.study_rooms where id = p_room and archived_at is null for update;
  if not found then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;

  select role into actor_role
  from public.room_members
  where room_id = p_room and user_id = actor and status = 'active';

  if actor_role is null then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;
  if actor_role not in ('owner', 'admin') then
    raise exception 'Moderator role required' using errcode = '42501';
  end if;

  next_name := case when p_name is not null then trim(p_name) else rm.name end;
  next_desc := case when p_description is not null then trim(p_description) else rm.description end;
  next_rules := case when p_rules is not null then trim(p_rules) else rm.rules_text end;
  next_tz := case when p_timezone is not null then trim(p_timezone) else rm.timezone end;
  next_accent := case when p_accent is not null then p_accent else rm.accent_color end;
  next_lb := case when p_leaderboard_enabled is not null then p_leaderboard_enabled else rm.leaderboard_enabled end;

  if length(next_name) < 1 or length(next_name) > 80 then
    raise exception 'Room name must be 1..80 characters' using errcode = 'PT422';
  end if;
  if length(next_desc) > 400 then
    raise exception 'Description exceeds 400 characters' using errcode = 'PT422';
  end if;
  if length(next_rules) > 1200 then
    raise exception 'Rules exceed 1200 characters' using errcode = 'PT422';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = next_tz) then
    raise exception 'Invalid timezone' using errcode = '22023';
  end if;
  if next_accent not in ('forest', 'amber', 'slate', 'plum', 'teal', 'clay') then
    raise exception 'Invalid accent color' using errcode = '22023';
  end if;

  if next_tz is distinct from rm.timezone and exists (
    select 1 from public.study_sessions where room_id = rm.id
  ) then
    raise exception 'Room timezone cannot be changed after study sessions have been recorded' using errcode = 'PT409';
  end if;

  next_rules_version := case when next_rules is distinct from rm.rules_text then rm.rules_version + 1 else rm.rules_version end;

  update public.study_rooms
  set
    name = next_name,
    description = next_desc,
    rules_text = next_rules,
    rules_version = next_rules_version,
    timezone = next_tz,
    accent_color = next_accent,
    leaderboard_enabled = next_lb,
    updated_at = now()
  where id = rm.id
  returning * into rm;

  if next_rules_version > 1 then
    update public.room_members
    set accepted_rules_version = next_rules_version
    where room_id = rm.id and user_id = actor and status = 'active';
  end if;

  insert into public.room_audit(room_id, actor_id, action)
  values (rm.id, actor, 'update_settings');

  return rm;
end $$;

-- Reject archived rooms in start_focus
create or replace function public.start_focus(
  p_request uuid,
  p_mode text,
  p_target integer default null,
  p_task uuid default null,
  p_skill uuid default null,
  p_room uuid default null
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
  rm_rules_version integer;
  mem_rules_version integer;
begin
  if p_mode not in ('free', 'countdown') then
    raise exception 'Invalid mode' using errcode = '22023';
  end if;
  if (p_mode = 'countdown' and (p_target is null or p_target < 300 or p_target > 14400))
     or (p_mode = 'free' and p_target is not null) then
    raise exception 'Invalid target' using errcode = '22023';
  end if;

  if p_room is not null then
    select r.rules_version, m.accepted_rules_version
    into rm_rules_version, mem_rules_version
    from public.study_rooms r
    join public.room_members m
      on m.room_id = r.id and m.user_id = owner_id and m.status = 'active'
    where r.id = p_room and r.archived_at is null;

    if not found then
      raise exception 'Room unavailable' using errcode = 'PT404';
    end if;
    if mem_rules_version < rm_rules_version then
      raise exception 'Accept the updated room rules before starting a room session' using errcode = 'PT409';
    end if;
  end if;

  select timezone into strict tz from public.profiles where id = owner_id for update;

  select * into existing from public.study_sessions where user_id = owner_id and request_id = p_request;
  if found then
    if existing.mode <> p_mode
       or existing.target_seconds is distinct from p_target
       or existing.task_id is distinct from p_task
       or existing.room_id is distinct from p_room then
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
    user_id, request_id, task_id, skill_id, room_id, mode, state, target_seconds,
    personal_timezone, started_at, last_heartbeat_at, lease_until
  )
  values (
    owner_id, p_request, p_task, resolved_skill, p_room, p_mode, 'active', p_target,
    tz, started, started, initial_lease
  )
  returning id into new_id;

  insert into public.focus_intervals(session_id, user_id, started_at)
  values (new_id, owner_id, started);

  return public.focus_view(new_id);
end $$;

-- Reject archived rooms in room_leaderboard
create or replace function public.room_leaderboard(
  p_room uuid,
  p_period text default 'day',
  p_date date default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_mem public.room_members;
  rm public.study_rooms;
  ref_date date;
  week_start_date date;
  period_start timestamptz;
  period_end timestamptz;
  stale_id uuid;
  entries_json jsonb := '[]'::jsonb;
  total_secs bigint := 0;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_period not in ('day', 'week') then
    raise exception 'Invalid leaderboard period' using errcode = '22023';
  end if;

  select * into rm from public.study_rooms where id = p_room and archived_at is null;
  if not found then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;

  select * into actor_mem
  from public.room_members
  where room_id = p_room and user_id = actor and status = 'active';
  if not found then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;

  for stale_id in
    select id
    from public.study_sessions
    where room_id = p_room and state in ('active', 'paused') and lease_until < now()
    order by id
  loop
    perform public.focus_settle(stale_id);
  end loop;

  ref_date := coalesce(p_date, (now() at time zone rm.timezone)::date);
  week_start_date := ref_date - (((extract(dow from ref_date)::integer - rm.week_start + 7) % 7));

  if p_period = 'day' then
    period_start := ref_date::timestamp at time zone rm.timezone;
    period_end := (ref_date + 1)::timestamp at time zone rm.timezone;
  else
    period_start := week_start_date::timestamp at time zone rm.timezone;
    period_end := (week_start_date + 7)::timestamp at time zone rm.timezone;
  end if;

  if rm.leaderboard_enabled then
    with member_totals as (
      select
        m.user_id,
        p.display_name,
        m.role,
        coalesce((
          select floor(sum(
            greatest(0::double precision, extract(epoch from (
              least(coalesce(fi.ended_at, least(now(), st.lease_until)), period_end)
              - greatest(fi.started_at, period_start)
            )))
          ))::bigint
          from public.focus_intervals fi
          join public.study_sessions st on st.id = fi.session_id
          where st.room_id = p_room
            and st.user_id = m.user_id
            and fi.started_at < period_end
            and coalesce(fi.ended_at, least(now(), st.lease_until)) > period_start
        ), 0) as focus_seconds
      from public.room_members m
      join public.profiles p on p.id = m.user_id
      where m.room_id = p_room
        and m.status = 'active'
        and m.hide_from_leaderboard = false
    ),
    ranked as (
      select
        user_id,
        display_name,
        role,
        focus_seconds,
        case
          when focus_seconds > 0 then rank() over (
            partition by (focus_seconds > 0)
            order by focus_seconds desc
          )
          else null
        end as comp_rank
      from member_totals
    )
    select
      coalesce(sum(focus_seconds), 0)::bigint,
      coalesce(jsonb_agg(jsonb_build_object(
        'userId', user_id,
        'displayName', display_name,
        'role', role,
        'focusSeconds', focus_seconds,
        'rank', comp_rank
      ) order by (focus_seconds > 0) desc, focus_seconds desc, user_id asc), '[]'::jsonb)
    into total_secs, entries_json
    from ranked;
  end if;

  return jsonb_build_object(
    'roomId', rm.id,
    'timezone', rm.timezone,
    'period', p_period,
    'date', ref_date,
    'weekStart', week_start_date,
    'periodStart', period_start,
    'periodEnd', period_end,
    'enabled', rm.leaderboard_enabled,
    'myHidden', actor_mem.hide_from_leaderboard,
    'totalSeconds', total_secs,
    'generatedAt', now(),
    'entries', entries_json
  );
end $$;

-- Skip archived rooms in weekly finalization cron
create or replace function public.finalize_due_room_weeks(p_grace_seconds integer default 120) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  rm record;
  room_today date;
  current_week_start date;
  prev_week_start date;
  res jsonb;
  finalized_count integer := 0;
begin
  for rm in select id, timezone, week_start from public.study_rooms where archived_at is null order by id loop
    room_today := (now() at time zone rm.timezone)::date;
    current_week_start := room_today - (((extract(dow from room_today)::integer - rm.week_start + 7) % 7));
    prev_week_start := current_week_start - 7;
    res := public.finalize_room_week(rm.id, prev_week_start, p_grace_seconds);
    if coalesce((res->>'finalized')::boolean, false) then
      finalized_count := finalized_count + 1;
    end if;
  end loop;
  return finalized_count;
end $$;

revoke all on function public.finalize_due_room_weeks(integer) from public, anon, authenticated;
