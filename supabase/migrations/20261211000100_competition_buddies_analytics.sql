-- Sprint S6 / Phase 5: Room competition (daily/weekly leaderboards, weekly recap snapshots,
-- rules re-acceptance), study buddies with opt-in sharing & blocking, in-app notifications,
-- and personal analytics preferences & effective-dated daily goals.

-- ============================================================================
-- 1. User preferences, effective-dated goal history, and in-app notifications
-- ============================================================================

create table public.user_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  daily_goal_seconds integer not null default 1500 check (daily_goal_seconds between 300 and 28800),
  updated_at timestamptz not null default now()
);

create table public.goal_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  effective_date date not null,
  goal_seconds integer not null check (goal_seconds between 300 and 28800),
  timezone text not null,
  created_at timestamptz not null default now(),
  unique (user_id, effective_date)
);

create index goal_history_user_date_idx
  on public.goal_history (user_id, effective_date desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('buddy_accepted', 'weekly_recap', 'room_moderation')),
  payload jsonb not null default '{}'::jsonb,
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (user_id, dedupe_key)
);

create index notifications_user_unread_idx
  on public.notifications (user_id, read_at, created_at desc);

alter table public.user_preferences enable row level security;
alter table public.goal_history enable row level security;
alter table public.notifications enable row level security;

revoke all on
  public.user_preferences,
  public.goal_history,
  public.notifications
from public, anon, authenticated;

grant select on
  public.user_preferences,
  public.goal_history,
  public.notifications
to authenticated;

create policy read_own_preferences on public.user_preferences
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy read_own_goal_history on public.goal_history
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy read_own_notifications on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()));

create function public.update_daily_goal(p_goal_seconds integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  tz text;
  today_local date;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_goal_seconds is null or p_goal_seconds < 300 or p_goal_seconds > 28800 then
    raise exception 'Daily goal must be between 5 and 480 minutes' using errcode = 'PT422';
  end if;

  select timezone into strict tz from public.profiles where id = actor;
  today_local := (now() at time zone tz)::date;

  insert into public.user_preferences(user_id, daily_goal_seconds, updated_at)
  values (actor, p_goal_seconds, now())
  on conflict (user_id) do update
    set daily_goal_seconds = excluded.daily_goal_seconds,
        updated_at = now();

  insert into public.goal_history(user_id, effective_date, goal_seconds, timezone)
  values (actor, today_local, p_goal_seconds, tz)
  on conflict (user_id, effective_date) do update
    set goal_seconds = excluded.goal_seconds,
        timezone = excluded.timezone;

  return jsonb_build_object(
    'dailyGoalSeconds', p_goal_seconds,
    'effectiveDate', today_local,
    'timezone', tz
  );
end $$;

create function public.my_notifications(p_limit integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  safe_limit integer := least(100, greatest(1, coalesce(p_limit, 30)));
  unread_count integer;
  items_json jsonb;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select count(*) into unread_count
  from public.notifications
  where user_id = actor and read_at is null;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', n.id,
    'type', n.type,
    'payload', n.payload,
    'createdAt', n.created_at,
    'readAt', n.read_at
  ) order by n.created_at desc, n.id desc), '[]'::jsonb)
  into items_json
  from (
    select id, type, payload, created_at, read_at
    from public.notifications
    where user_id = actor
    order by created_at desc, id desc
    limit safe_limit
  ) n;

  return jsonb_build_object(
    'unreadCount', unread_count,
    'items', items_json
  );
end $$;

create function public.mark_notifications_read(p_ids uuid[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  updated_count integer;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_ids is null then
    update public.notifications
    set read_at = now()
    where user_id = actor and read_at is null;
  else
    update public.notifications
    set read_at = now()
    where user_id = actor and read_at is null and id = any(p_ids);
  end if;

  get diagnostics updated_count = row_count;
  return updated_count;
end $$;

-- ============================================================================
-- 2. Room competition, weekly results, system recap messages & rules re-accept
-- ============================================================================

alter table public.study_rooms
  add column leaderboard_enabled boolean not null default true,
  add column week_start smallint not null default 1 check (week_start between 0 and 6);

alter table public.room_members
  add column hide_from_leaderboard boolean not null default false;

create table public.weekly_results (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.study_rooms(id) on delete cascade,
  week_start date not null,
  period_start timestamptz not null,
  period_end timestamptz not null,
  finalized_at timestamptz not null default now(),
  total_seconds bigint not null default 0 check (total_seconds >= 0),
  active_count integer not null default 0 check (active_count >= 0),
  unique (room_id, week_start),
  check (period_end > period_start)
);

create index weekly_results_room_week_idx
  on public.weekly_results (room_id, week_start desc);

create table public.weekly_result_entries (
  result_id uuid not null references public.weekly_results(id) on delete cascade,
  member_key uuid not null,
  user_id uuid references public.profiles(id) on delete set null,
  display_name_snapshot text not null,
  rank integer not null check (rank >= 1),
  focus_seconds bigint not null check (focus_seconds > 0),
  primary key (result_id, member_key)
);

create index weekly_result_entries_rank_idx
  on public.weekly_result_entries (result_id, rank, member_key);

alter table public.weekly_results enable row level security;
alter table public.weekly_result_entries enable row level security;

revoke all on
  public.weekly_results,
  public.weekly_result_entries
from public, anon, authenticated;

grant select on
  public.weekly_results,
  public.weekly_result_entries
to authenticated;

create policy read_joined_weekly_results on public.weekly_results
  for select to authenticated
  using (public.is_room_member(room_id));

create policy read_joined_weekly_result_entries on public.weekly_result_entries
  for select to authenticated
  using (
    exists (
      select 1
      from public.weekly_results wr
      where wr.id = weekly_result_entries.result_id
        and public.is_room_member(wr.room_id)
    )
  );

-- Extend room_messages to support distinct system recap messages linked 1:1 with weekly_results
alter table public.room_messages
  alter column sender_id drop not null,
  add column kind text not null default 'user' check (kind in ('user', 'system')),
  add column weekly_result_id uuid unique references public.weekly_results(id) on delete cascade;

alter table public.room_messages
  add constraint room_messages_kind_sender_check
  check ((kind = 'system' and sender_id is null) or (kind = 'user' and sender_id is not null));

-- Allow buddy_redeem rate-limiting alongside invite_attempt and chat_post
do $$
declare c record;
begin
  for c in
    select conname
    from pg_catalog.pg_constraint
    where conrelid = 'public.room_rate_limits'::regclass
      and contype = 'c'
      and pg_catalog.pg_get_constraintdef(oid) like '%action%'
  loop
    execute format('alter table public.room_rate_limits drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.room_rate_limits
  add constraint room_rate_limits_action_check
  check (action in ('invite_attempt', 'chat_post', 'buddy_redeem'));

-- Helper: accept updated room rules (ROOM-02)
create function public.accept_room_rules(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  rm public.study_rooms;
  mem public.room_members;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into rm from public.study_rooms where id = p_room;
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

-- Helper: per-room wellbeing privacy toggle (optional leaderboard hiding)
create function public.set_room_member_preferences(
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

  update public.room_members
  set hide_from_leaderboard = coalesce(p_hide_from_leaderboard, false),
      last_seen_at = now()
  where room_id = p_room and user_id = actor and status = 'active';

  if not found then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;

  return jsonb_build_object(
    'roomId', p_room,
    'hideFromLeaderboard', coalesce(p_hide_from_leaderboard, false)
  );
end $$;

-- Update update_room_settings to also toggle leaderboard_enabled
drop function if exists public.update_room_settings(uuid, text, text, text, text, text);

create function public.update_room_settings(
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

  select role into actor_role
  from public.room_members
  where room_id = p_room and user_id = actor and status = 'active';

  if actor_role is null then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;
  if actor_role not in ('owner', 'admin') then
    raise exception 'Moderator role required' using errcode = '42501';
  end if;

  select * into strict rm from public.study_rooms where id = p_room for update;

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

  -- The editor automatically accepts the new rules version they just authored.
  if next_rules_version > 1 then
    update public.room_members
    set accepted_rules_version = next_rules_version
    where room_id = rm.id and user_id = actor and status = 'active';
  end if;

  insert into public.room_audit(room_id, actor_id, action)
  values (rm.id, actor, 'update_settings');

  return rm;
end $$;

-- Enforce rules acceptance before starting a room focus session (ROOM-02)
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
    where r.id = p_room;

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

-- Enforce rules acceptance before posting room chat messages (ROOM-02)
create or replace function public.post_room_message(
  p_room uuid,
  p_body text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  clean_body text := trim(coalesce(p_body, ''));
  post_count integer;
  sender_name text;
  inserted public.room_messages;
  rm_rules_version integer;
  mem_rules_version integer;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select r.rules_version, m.accepted_rules_version
  into rm_rules_version, mem_rules_version
  from public.study_rooms r
  join public.room_members m
    on m.room_id = r.id and m.user_id = actor and m.status = 'active'
  where r.id = p_room;

  if not found then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;
  if mem_rules_version < rm_rules_version then
    raise exception 'Accept the updated room rules before posting in chat' using errcode = 'PT409';
  end if;
  if length(clean_body) < 1 or length(clean_body) > 1000 then
    raise exception 'Message must be 1..1000 characters' using errcode = 'PT422';
  end if;

  select count(*) into post_count
  from public.room_rate_limits
  where user_id = actor
    and action = 'chat_post'
    and room_id = p_room
    and created_at >= now() - interval '1 minute';

  if post_count >= 20 then
    raise exception 'Slow down — too many chat messages sent recently' using errcode = 'PT429';
  end if;

  insert into public.room_rate_limits(user_id, action, room_id)
  values (actor, 'chat_post', p_room);

  update public.room_members
  set last_seen_at = now()
  where room_id = p_room and user_id = actor and status = 'active';

  insert into public.room_messages(room_id, sender_id, kind, body)
  values (p_room, actor, 'user', clean_body)
  returning * into inserted;

  select display_name into strict sender_name from public.profiles where id = actor;

  return jsonb_build_object(
    'id', inserted.id,
    'kind', inserted.kind,
    'senderId', inserted.sender_id,
    'senderName', sender_name,
    'weeklyResultId', inserted.weekly_result_id,
    'body', inserted.body,
    'createdAt', inserted.created_at
  );
end $$;

-- Update manage_room_member to also record an in-app room_moderation notification for affected targets
create or replace function public.manage_room_member(
  p_room uuid,
  p_action text,
  p_target_user uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_mem public.room_members;
  target_id uuid := coalesce(p_target_user, auth.uid());
  target_mem public.room_members;
  rm_name text;
  audit_id uuid;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_action not in ('leave', 'remove', 'ban', 'unban', 'promote_admin', 'demote_member', 'transfer_owner') then
    raise exception 'Invalid member action' using errcode = '22023';
  end if;

  select name into rm_name from public.study_rooms where id = p_room for update;
  if not found then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;

  select * into actor_mem
  from public.room_members
  where room_id = p_room and user_id = actor and status = 'active'
  for update;

  if not found then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;

  if p_action = 'leave' then
    if actor_mem.role = 'owner' then
      raise exception 'Transfer ownership before leaving the room' using errcode = 'PT409';
    end if;
    update public.room_members
    set status = 'left', role = 'member', removed_at = now(), removed_by = actor
    where room_id = p_room and user_id = actor;

    perform public.detach_user_room_session(p_room, actor);
    insert into public.room_audit(room_id, actor_id, target_user_id, action)
    values (p_room, actor, actor, 'leave');
    return jsonb_build_object('ok', true, 'action', p_action, 'targetUserId', actor);
  end if;

  if p_target_user is null or p_target_user = actor then
    raise exception 'Select another member for this action' using errcode = 'PT422';
  end if;

  select * into target_mem
  from public.room_members
  where room_id = p_room and user_id = target_id
  for update;

  if not found then
    raise exception 'Member unavailable' using errcode = 'PT404';
  end if;

  if p_action in ('remove', 'ban') then
    if actor_mem.role not in ('owner', 'admin') then
      raise exception 'Moderator role required' using errcode = '42501';
    end if;
    if target_mem.role = 'owner' then
      raise exception 'Cannot remove the room owner' using errcode = '42501';
    end if;
    if actor_mem.role = 'admin' and target_mem.role <> 'member' then
      raise exception 'Only the owner can moderate admins' using errcode = '42501';
    end if;

    update public.room_members
    set
      status = case when p_action = 'ban' then 'banned' else 'removed' end,
      role = 'member',
      removed_at = now(),
      removed_by = actor
    where room_id = p_room and user_id = target_id;

    perform public.detach_user_room_session(p_room, target_id);
    insert into public.room_audit(room_id, actor_id, target_user_id, action)
    values (p_room, actor, target_id, p_action)
    returning id into audit_id;

    insert into public.notifications(user_id, type, payload, dedupe_key)
    values (
      target_id,
      'room_moderation',
      jsonb_build_object('roomId', p_room, 'roomName', rm_name, 'action', p_action),
      'room_mod:' || audit_id::text
    )
    on conflict (user_id, dedupe_key) do nothing;

    return jsonb_build_object('ok', true, 'action', p_action, 'targetUserId', target_id);
  end if;

  if p_action = 'unban' then
    if actor_mem.role not in ('owner', 'admin') then
      raise exception 'Moderator role required' using errcode = '42501';
    end if;
    if target_mem.status <> 'banned' then
      raise exception 'Member is not banned' using errcode = 'PT409';
    end if;
    update public.room_members
    set status = 'removed', removed_at = now(), removed_by = actor
    where room_id = p_room and user_id = target_id;

    insert into public.room_audit(room_id, actor_id, target_user_id, action)
    values (p_room, actor, target_id, 'unban');
    return jsonb_build_object('ok', true, 'action', p_action, 'targetUserId', target_id);
  end if;

  -- Owner-only role transitions
  if actor_mem.role <> 'owner' then
    raise exception 'Owner role required' using errcode = '42501';
  end if;
  if target_mem.status <> 'active' then
    raise exception 'Target user is not an active member' using errcode = 'PT409';
  end if;

  if p_action = 'promote_admin' then
    update public.room_members set role = 'admin' where room_id = p_room and user_id = target_id;
  elsif p_action = 'demote_member' then
    update public.room_members set role = 'member' where room_id = p_room and user_id = target_id;
  elsif p_action = 'transfer_owner' then
    update public.room_members set role = 'admin' where room_id = p_room and user_id = actor;
    update public.room_members set role = 'owner' where room_id = p_room and user_id = target_id;
  end if;

  insert into public.room_audit(room_id, actor_id, target_user_id, action)
  values (p_room, actor, target_id, p_action)
  returning id into audit_id;

  insert into public.notifications(user_id, type, payload, dedupe_key)
  values (
    target_id,
    'room_moderation',
    jsonb_build_object('roomId', p_room, 'roomName', rm_name, 'action', p_action),
    'room_mod:' || audit_id::text
  )
  on conflict (user_id, dedupe_key) do nothing;

  return jsonb_build_object('ok', true, 'action', p_action, 'targetUserId', target_id);
end $$;

-- Update get_room_snapshot to include todaySeconds per member, rules acceptance status,
-- leaderboard settings, and system messages cleanly (left join profiles).
create or replace function public.get_room_snapshot(
  p_room uuid,
  p_limit integer default 40,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  rm public.study_rooms;
  actor_mem public.room_members;
  stale_id uuid;
  safe_limit integer := least(100, greatest(1, coalesce(p_limit, 40)));
  members_json jsonb;
  banned_json jsonb := '[]'::jsonb;
  messages_json jsonb;
  has_older boolean := false;
  has_invite boolean := false;
  room_today date;
  day_start timestamptz;
  day_end timestamptz;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into actor_mem
  from public.room_members
  where room_id = p_room and user_id = actor and status = 'active';

  if not found then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;

  update public.room_members
  set last_seen_at = now()
  where room_id = p_room and user_id = actor and status = 'active';

  for stale_id in
    select id
    from public.study_sessions
    where room_id = p_room and state in ('active', 'paused') and lease_until < now()
    order by id
  loop
    perform public.focus_settle(stale_id);
  end loop;

  select * into strict rm from public.study_rooms where id = p_room;

  room_today := (now() at time zone rm.timezone)::date;
  day_start := room_today::timestamp at time zone rm.timezone;
  day_end := (room_today + 1)::timestamp at time zone rm.timezone;

  select exists(
    select 1 from public.room_invites where room_id = p_room and revoked_at is null
  ) into has_invite;

  select coalesce(jsonb_agg(member_obj order by role_rank, joined_at), '[]'::jsonb)
  into members_json
  from (
    select
      case m.role when 'owner' then 0 when 'admin' then 1 else 2 end as role_rank,
      m.joined_at,
      jsonb_build_object(
        'userId', m.user_id,
        'displayName', p.display_name,
        'role', m.role,
        'joinedAt', m.joined_at,
        'online', (m.last_seen_at >= now() - interval '20 seconds'),
        'focusState', case
          when s.state = 'active' then 'studying'
          when s.state = 'paused' then 'paused'
          else 'not_studying'
        end,
        'focusMode', s.mode,
        'focusDeadline', case
          when s.state = 'active' then (
            select fi.started_at + make_interval(secs => greatest(0::double precision, coalesce(s.target_seconds, 14400)::double precision - coalesce((
              select sum(extract(epoch from (fi2.ended_at - fi2.started_at)))
              from public.focus_intervals fi2
              where fi2.session_id = s.id and fi2.ended_at is not null
            ), 0)))
            from public.focus_intervals fi
            where fi.session_id = s.id and fi.ended_at is null
          )
          else null
        end,
        'todaySeconds', coalesce((
          select floor(sum(
            greatest(0::double precision, extract(epoch from (
              least(coalesce(fi.ended_at, least(now(), st.lease_until)), day_end)
              - greatest(fi.started_at, day_start)
            )))
          ))::bigint
          from public.focus_intervals fi
          join public.study_sessions st on st.id = fi.session_id
          where st.room_id = p_room
            and st.user_id = m.user_id
            and fi.started_at < day_end
            and coalesce(fi.ended_at, least(now(), st.lease_until)) > day_start
        ), 0)
      ) as member_obj
    from public.room_members m
    join public.profiles p on p.id = m.user_id
    left join lateral (
      select st.*
      from public.study_sessions st
      where st.user_id = m.user_id
        and st.room_id = p_room
        and st.state in ('active', 'paused')
      limit 1
    ) s on true
    where m.room_id = p_room and m.status = 'active'
  ) mem_list;

  if actor_mem.role in ('owner', 'admin') then
    select coalesce(jsonb_agg(jsonb_build_object(
      'userId', m.user_id,
      'displayName', p.display_name,
      'removedAt', m.removed_at
    ) order by m.removed_at desc), '[]'::jsonb)
    into banned_json
    from public.room_members m
    join public.profiles p on p.id = m.user_id
    where m.room_id = p_room and m.status = 'banned';
  end if;

  with page_rows as (
    select
      msg.id,
      msg.room_id,
      msg.kind,
      msg.sender_id,
      p.display_name as sender_name,
      msg.weekly_result_id,
      msg.body,
      msg.created_at
    from public.room_messages msg
    left join public.profiles p on p.id = msg.sender_id
    where msg.room_id = p_room
      and (
        p_before_created_at is null
        or (msg.created_at, msg.id) < (p_before_created_at, coalesce(p_before_id, '00000000-0000-0000-0000-000000000000'::uuid))
      )
    order by msg.created_at desc, msg.id desc
    limit safe_limit + 1
  ),
  trimmed as (
    select * from page_rows order by created_at desc, id desc limit safe_limit
  )
  select
    (select count(*) > safe_limit from page_rows),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id,
        'kind', t.kind,
        'senderId', t.sender_id,
        'senderName', coalesce(t.sender_name, 'Pathly'),
        'weeklyResultId', t.weekly_result_id,
        'body', t.body,
        'createdAt', t.created_at
      ) order by t.created_at asc, t.id asc)
      from trimmed t
    ), '[]'::jsonb)
  into has_older, messages_json;

  return jsonb_build_object(
    'room', jsonb_build_object(
      'id', rm.id,
      'name', rm.name,
      'description', rm.description,
      'rulesText', rm.rules_text,
      'rulesVersion', rm.rules_version,
      'timezone', rm.timezone,
      'accentColor', rm.accent_color,
      'capacity', rm.capacity,
      'leaderboardEnabled', rm.leaderboard_enabled,
      'weekStart', rm.week_start,
      'hasActiveInvite', has_invite
    ),
    'myRole', actor_mem.role,
    'myAcceptedRulesVersion', actor_mem.accepted_rules_version,
    'needsRulesAcceptance', (actor_mem.accepted_rules_version < rm.rules_version),
    'myHideFromLeaderboard', actor_mem.hide_from_leaderboard,
    'members', members_json,
    'bannedMembers', banned_json,
    'messages', messages_json,
    'hasOlderMessages', has_older,
    'serverNow', now()
  );
end $$;

-- Live daily & weekly room leaderboard (query-boundary reset in room timezone, competition ranking 1,1,3)
create function public.room_leaderboard(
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

  select * into actor_mem
  from public.room_members
  where room_id = p_room and user_id = actor and status = 'active';
  if not found then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;

  select * into strict rm from public.study_rooms where id = p_room;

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

-- Idempotent weekly result finalizer for one (room_id, week_start) with advisory lock.
-- Server/cron-only (never directly executable by clients).
create function public.finalize_room_week(
  p_room uuid,
  p_week_start date,
  p_grace_seconds integer default 120
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  rm public.study_rooms;
  existing public.weekly_results;
  period_start_ts timestamptz;
  period_end_ts timestamptz;
  stale_id uuid;
  new_res public.weekly_results;
  total_secs bigint := 0;
  active_cnt integer := 0;
  winners_summary text;
  recap_body text;
begin
  -- Advisory lock scoped to transaction so concurrent cron runs serialize cleanly
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('room_week:' || p_room::text || ':' || p_week_start::text)
  );

  select * into rm from public.study_rooms where id = p_room;
  if not found then
    return jsonb_build_object('finalized', false, 'reason', 'room_not_found');
  end if;

  select * into existing
  from public.weekly_results
  where room_id = p_room and week_start = p_week_start;
  if found then
    return jsonb_build_object('finalized', false, 'reason', 'already_finalized', 'resultId', existing.id);
  end if;

  period_start_ts := p_week_start::timestamp at time zone rm.timezone;
  period_end_ts := (p_week_start + 7)::timestamp at time zone rm.timezone;

  if now() < period_end_ts + make_interval(secs => greatest(0, coalesce(p_grace_seconds, 120))) then
    return jsonb_build_object('finalized', false, 'reason', 'not_due');
  end if;

  -- Reconcile expired room sessions before snapshotting
  for stale_id in
    select id
    from public.study_sessions
    where room_id = p_room and state in ('active', 'paused') and lease_until < now()
    order by id
  loop
    perform public.focus_settle(stale_id);
  end loop;

  insert into public.weekly_results(
    room_id, week_start, period_start, period_end, finalized_at, total_seconds, active_count
  )
  values (p_room, p_week_start, period_start_ts, period_end_ts, now(), 0, 0)
  on conflict (room_id, week_start) do nothing
  returning * into new_res;

  if new_res.id is null then
    select * into existing from public.weekly_results where room_id = p_room and week_start = p_week_start;
    return jsonb_build_object('finalized', false, 'reason', 'already_finalized', 'resultId', existing.id);
  end if;

  with member_totals as (
    select
      m.user_id,
      p.display_name,
      coalesce((
        select floor(sum(
          greatest(0::double precision, extract(epoch from (
            least(coalesce(fi.ended_at, least(now(), st.lease_until)), period_end_ts)
            - greatest(fi.started_at, period_start_ts)
          )))
        ))::bigint
        from public.focus_intervals fi
        join public.study_sessions st on st.id = fi.session_id
        where st.room_id = p_room
          and st.user_id = m.user_id
          and fi.started_at < period_end_ts
          and coalesce(fi.ended_at, least(now(), st.lease_until)) > period_start_ts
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
      focus_seconds,
      rank() over (order by focus_seconds desc)::integer as comp_rank
    from member_totals
    where focus_seconds > 0
  )
  insert into public.weekly_result_entries(
    result_id, member_key, user_id, display_name_snapshot, rank, focus_seconds
  )
  select new_res.id, user_id, user_id, display_name, comp_rank, focus_seconds
  from ranked
  order by comp_rank asc, user_id asc;

  select
    coalesce(sum(focus_seconds), 0)::bigint,
    count(*)::integer
  into total_secs, active_cnt
  from public.weekly_result_entries
  where result_id = new_res.id;

  update public.weekly_results
  set total_seconds = total_secs, active_count = active_cnt
  where id = new_res.id;

  -- Build celebratory system recap message including all tied ranks <= 3
  select string_agg(
    '#' || e.rank::text || ' ' || e.display_name_snapshot || ' (' || floor(e.focus_seconds / 60)::text || ' min)',
    ', ' order by e.rank asc, e.member_key asc
  )
  into winners_summary
  from public.weekly_result_entries e
  where e.result_id = new_res.id and e.rank <= 3;

  if winners_summary is not null then
    recap_body := 'Weekly study recap (' || p_week_start::text || '): '
      || winners_summary
      || '. Total room effort: ' || floor(total_secs / 60)::text || ' min across '
      || active_cnt::text || ' active learner' || case when active_cnt = 1 then '' else 's' end || '.';
  else
    recap_body := 'Weekly study recap (' || p_week_start::text || '): A quiet week in the room. Ready for a fresh start this week!';
  end if;

  insert into public.room_messages(room_id, sender_id, kind, body, weekly_result_id)
  values (p_room, null, 'system', recap_body, new_res.id)
  on conflict (weekly_result_id) do nothing;

  insert into public.notifications(user_id, type, payload, dedupe_key)
  select
    m.user_id,
    'weekly_recap',
    jsonb_build_object(
      'roomId', p_room,
      'roomName', rm.name,
      'resultId', new_res.id,
      'weekStart', p_week_start,
      'totalSeconds', total_secs,
      'activeCount', active_cnt
    ),
    'weekly_recap:' || new_res.id::text
  from public.room_members m
  where m.room_id = p_room and m.status = 'active'
  on conflict (user_id, dedupe_key) do nothing;

  return jsonb_build_object(
    'finalized', true,
    'resultId', new_res.id,
    'weekStart', p_week_start,
    'totalSeconds', total_secs,
    'activeCount', active_cnt
  );
end $$;

-- Scheduled every 5 minutes via Supabase Cron in staging/production.
create function public.finalize_due_room_weeks(p_grace_seconds integer default 120) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  rm record;
  room_today date;
  current_week_start date;
  prev_week_start date;
  res jsonb;
  finalized_count integer := 0;
begin
  for rm in select id, timezone, week_start from public.study_rooms order by id loop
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

-- Hall of Fame: read finalized weekly snapshots for a room
create function public.get_room_weekly_results(
  p_room uuid,
  p_limit integer default 12
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  safe_limit integer := least(52, greatest(1, coalesce(p_limit, 12)));
  results_json jsonb;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.is_room_member(p_room, actor) then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'weekStart', r.week_start,
    'periodStart', r.period_start,
    'periodEnd', r.period_end,
    'finalizedAt', r.finalized_at,
    'totalSeconds', r.total_seconds,
    'activeCount', r.active_count,
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'memberKey', e.member_key,
        'userId', e.user_id,
        'displayName', e.display_name_snapshot,
        'rank', e.rank,
        'focusSeconds', e.focus_seconds
      ) order by e.rank asc, e.member_key asc)
      from public.weekly_result_entries e
      where e.result_id = r.id
    ), '[]'::jsonb)
  ) order by r.week_start desc), '[]'::jsonb)
  into results_json
  from (
    select *
    from public.weekly_results
    where room_id = p_room
    order by week_start desc
    limit safe_limit
  ) r;

  return results_json;
end $$;

-- ============================================================================
-- 3. Study Buddies: single-use hashed invites, mutual consent, blocks & compare
-- ============================================================================

create table public.friend_invites (
  id uuid primary key default gen_random_uuid(),
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  redeemed_by uuid references public.profiles(id) on delete set null,
  redeemed_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index friend_invites_inviter_idx
  on public.friend_invites (inviter_id, created_at desc);

create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  user_low_id uuid not null references public.profiles(id) on delete cascade,
  user_high_id uuid not null references public.profiles(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  state text not null check (state in ('accepted', 'revoked')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  unique (user_low_id, user_high_id),
  check (user_low_id < user_high_id),
  check (requested_by in (user_low_id, user_high_id))
);

create index friendships_low_idx on public.friendships (user_low_id) where state = 'accepted';
create index friendships_high_idx on public.friendships (user_high_id) where state = 'accepted';

create table public.buddy_sharing (
  friendship_id uuid not null references public.friendships(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  share_skills boolean not null default false,
  share_time boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (friendship_id, user_id)
);

create table public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

alter table public.friend_invites enable row level security;
alter table public.friendships enable row level security;
alter table public.buddy_sharing enable row level security;
alter table public.user_blocks enable row level security;

revoke all on
  public.friend_invites,
  public.friendships,
  public.buddy_sharing,
  public.user_blocks
from public, anon, authenticated;

grant select on
  public.friend_invites,
  public.friendships,
  public.buddy_sharing,
  public.user_blocks
to authenticated;

create policy read_own_friend_invites on public.friend_invites
  for select to authenticated
  using (inviter_id = (select auth.uid()));

create policy read_own_friendships on public.friendships
  for select to authenticated
  using (user_low_id = (select auth.uid()) or user_high_id = (select auth.uid()));

create policy read_own_buddy_sharing on public.buddy_sharing
  for select to authenticated
  using (
    exists (
      select 1
      from public.friendships f
      where f.id = buddy_sharing.friendship_id
        and f.state = 'accepted'
        and (f.user_low_id = (select auth.uid()) or f.user_high_id = (select auth.uid()))
    )
  );

create policy read_own_blocks on public.user_blocks
  for select to authenticated
  using (blocker_id = (select auth.uid()));

create function public.create_buddy_invite(
  p_token_hash text,
  p_ttl_hours integer default 72
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  recent_count integer;
  ttl_clamped integer := least(168, greatest(1, coalesce(p_ttl_hours, 72)));
  inv public.friend_invites;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid invite hash' using errcode = '22023';
  end if;

  select count(*) into recent_count
  from public.friend_invites
  where inviter_id = actor and created_at >= now() - interval '1 hour';

  if recent_count >= 15 then
    raise exception 'Too many buddy invites created recently' using errcode = 'PT429';
  end if;

  insert into public.friend_invites(inviter_id, token_hash, expires_at)
  values (actor, p_token_hash, now() + make_interval(hours => ttl_clamped))
  returning * into inv;

  return jsonb_build_object(
    'id', inv.id,
    'expiresAt', inv.expires_at,
    'createdAt', inv.created_at
  );
end $$;

create function public.revoke_buddy_invite(p_invite_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  update public.friend_invites
  set revoked_at = now()
  where id = p_invite_id
    and inviter_id = actor
    and revoked_at is null
    and redeemed_at is null;

  if not found then
    raise exception 'Invite unavailable' using errcode = 'PT404';
  end if;

  return jsonb_build_object('ok', true, 'id', p_invite_id);
end $$;

create function public.redeem_buddy_invite(p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  attempt_count integer;
  inv public.friend_invites;
  low_id uuid;
  high_id uuid;
  fr public.friendships;
  actor_name text;
  inviter_name text;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid buddy invite code' using errcode = 'PT404';
  end if;

  select count(*) into attempt_count
  from public.room_rate_limits
  where user_id = actor
    and action = 'buddy_redeem'
    and created_at >= now() - interval '10 minutes';

  if attempt_count >= 20 then
    raise exception 'Too many invite attempts. Please wait a few minutes.' using errcode = 'PT429';
  end if;

  insert into public.room_rate_limits(user_id, action) values (actor, 'buddy_redeem');

  select * into inv
  from public.friend_invites
  where token_hash = p_token_hash
    and revoked_at is null
    and redeemed_at is null
    and expires_at > now()
  for update;

  if not found then
    raise exception 'Buddy invite invalid, expired, or already used' using errcode = 'PT404';
  end if;

  if inv.inviter_id = actor then
    raise exception 'You cannot redeem your own buddy invite' using errcode = 'PT422';
  end if;

  -- Respect blocks in either direction
  if exists (
    select 1
    from public.user_blocks
    where (blocker_id = inv.inviter_id and blocked_id = actor)
       or (blocker_id = actor and blocked_id = inv.inviter_id)
  ) then
    raise exception 'Unable to connect with this user' using errcode = '42501';
  end if;

  low_id := least(inv.inviter_id, actor);
  high_id := greatest(inv.inviter_id, actor);

  insert into public.friendships(user_low_id, user_high_id, requested_by, state, accepted_at)
  values (low_id, high_id, inv.inviter_id, 'accepted', now())
  on conflict (user_low_id, user_high_id) do update
    set state = 'accepted',
        requested_by = excluded.requested_by,
        accepted_at = now()
  returning * into fr;

  -- Default sharing OFF for both learners (Section 14)
  insert into public.buddy_sharing(friendship_id, user_id, share_skills, share_time, updated_at)
  values
    (fr.id, low_id, false, false, now()),
    (fr.id, high_id, false, false, now())
  on conflict (friendship_id, user_id) do update
    set share_skills = false,
        share_time = false,
        updated_at = now();

  update public.friend_invites
  set redeemed_by = actor, redeemed_at = now()
  where id = inv.id;

  select display_name into strict actor_name from public.profiles where id = actor;
  select display_name into strict inviter_name from public.profiles where id = inv.inviter_id;

  insert into public.notifications(user_id, type, payload, dedupe_key)
  values (
    inv.inviter_id,
    'buddy_accepted',
    jsonb_build_object('friendshipId', fr.id, 'buddyId', actor, 'buddyName', actor_name),
    'buddy_accepted:' || inv.id::text
  )
  on conflict (user_id, dedupe_key) do nothing;

  return jsonb_build_object(
    'friendshipId', fr.id,
    'buddyId', inv.inviter_id,
    'buddyName', inviter_name
  );
end $$;

create function public.list_buddies() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  buddies_json jsonb;
  invites_json jsonb;
  blocks_json jsonb;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'friendshipId', f.id,
    'buddyId', other_p.id,
    'buddyName', other_p.display_name,
    'acceptedAt', f.accepted_at,
    'myShareSkills', coalesce(my_s.share_skills, false),
    'myShareTime', coalesce(my_s.share_time, false),
    'buddyShareSkills', coalesce(other_s.share_skills, false),
    'buddyShareTime', coalesce(other_s.share_time, false)
  ) order by f.accepted_at desc nulls last, f.id), '[]'::jsonb)
  into buddies_json
  from public.friendships f
  join public.profiles other_p
    on other_p.id = case when f.user_low_id = actor then f.user_high_id else f.user_low_id end
  left join public.buddy_sharing my_s
    on my_s.friendship_id = f.id and my_s.user_id = actor
  left join public.buddy_sharing other_s
    on other_s.friendship_id = f.id and other_s.user_id = other_p.id
  where f.state = 'accepted'
    and (f.user_low_id = actor or f.user_high_id = actor);

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'expiresAt', i.expires_at,
    'createdAt', i.created_at
  ) order by i.created_at desc), '[]'::jsonb)
  into invites_json
  from public.friend_invites i
  where i.inviter_id = actor
    and i.revoked_at is null
    and i.redeemed_at is null
    and i.expires_at > now();

  select coalesce(jsonb_agg(jsonb_build_object(
    'userId', b.blocked_id,
    'displayName', p.display_name,
    'createdAt', b.created_at
  ) order by b.created_at desc), '[]'::jsonb)
  into blocks_json
  from public.user_blocks b
  join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = actor;

  return jsonb_build_object(
    'buddies', buddies_json,
    'activeInvites', invites_json,
    'blocked', blocks_json
  );
end $$;

create function public.update_buddy_sharing(
  p_friendship_id uuid,
  p_share_skills boolean,
  p_share_time boolean
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  fr public.friendships;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into fr
  from public.friendships
  where id = p_friendship_id
    and state = 'accepted'
    and (user_low_id = actor or user_high_id = actor);

  if not found then
    raise exception 'Friendship unavailable' using errcode = 'PT404';
  end if;

  insert into public.buddy_sharing(friendship_id, user_id, share_skills, share_time, updated_at)
  values (fr.id, actor, coalesce(p_share_skills, false), coalesce(p_share_time, false), now())
  on conflict (friendship_id, user_id) do update
    set share_skills = excluded.share_skills,
        share_time = excluded.share_time,
        updated_at = now();

  return jsonb_build_object(
    'friendshipId', fr.id,
    'shareSkills', coalesce(p_share_skills, false),
    'shareTime', coalesce(p_share_time, false)
  );
end $$;

create function public.remove_or_block_buddy(
  p_target_user_id uuid,
  p_block boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  low_id uuid;
  high_id uuid;
  fr_id uuid;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_target_user_id is null or p_target_user_id = actor then
    raise exception 'Invalid target user' using errcode = 'PT422';
  end if;

  low_id := least(actor, p_target_user_id);
  high_id := greatest(actor, p_target_user_id);

  update public.friendships
  set state = 'revoked'
  where user_low_id = low_id and user_high_id = high_id
  returning id into fr_id;

  if fr_id is not null then
    update public.buddy_sharing
    set share_skills = false, share_time = false, updated_at = now()
    where friendship_id = fr_id;
  end if;

  if coalesce(p_block, false) then
    insert into public.user_blocks(blocker_id, blocked_id)
    values (actor, p_target_user_id)
    on conflict (blocker_id, blocked_id) do nothing;
  end if;

  return jsonb_build_object(
    'ok', true,
    'targetUserId', p_target_user_id,
    'blocked', coalesce(p_block, false)
  );
end $$;

create function public.unblock_user(p_target_user_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  delete from public.user_blocks
  where blocker_id = actor and blocked_id = p_target_user_id;

  return jsonb_build_object('ok', true, 'targetUserId', p_target_user_id);
end $$;

-- Consented official-track + weekly focus comparison between accepted buddies (BUD-02, BUD-03)
create function public.compare_buddy(
  p_friendship_id uuid,
  p_track_slug text default 'data-engineering'
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  fr public.friendships;
  buddy_id uuid;
  buddy_name text;
  actor_tz text;
  buddy_share_skills boolean := false;
  buddy_share_time boolean := false;
  my_share_skills boolean := false;
  my_share_time boolean := false;
  tr record;
  today_local date;
  week_start_date date;
  week_start_ts timestamptz;
  week_end_ts timestamptz;
  my_week_seconds bigint := 0;
  buddy_week_seconds bigint := null;
  skills_json jsonb := '[]'::jsonb;
  required_count integer := 0;
  my_completed_count integer := 0;
  buddy_completed_count integer := null;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into fr
  from public.friendships
  where id = p_friendship_id
    and state = 'accepted'
    and (user_low_id = actor or user_high_id = actor);

  if not found then
    raise exception 'Friendship unavailable' using errcode = 'PT404';
  end if;

  buddy_id := case when fr.user_low_id = actor then fr.user_high_id else fr.user_low_id end;

  if exists (
    select 1 from public.user_blocks
    where (blocker_id = actor and blocked_id = buddy_id)
       or (blocker_id = buddy_id and blocked_id = actor)
  ) then
    raise exception 'Friendship unavailable' using errcode = 'PT404';
  end if;

  select display_name into strict buddy_name from public.profiles where id = buddy_id;
  select timezone into strict actor_tz from public.profiles where id = actor;

  select coalesce(share_skills, false), coalesce(share_time, false)
  into my_share_skills, my_share_time
  from public.buddy_sharing
  where friendship_id = fr.id and user_id = actor;

  select coalesce(share_skills, false), coalesce(share_time, false)
  into buddy_share_skills, buddy_share_time
  from public.buddy_sharing
  where friendship_id = fr.id and user_id = buddy_id;

  select t.id, t.slug, t.title, t.title_en, t.current_release_id, r.version
  into tr
  from public.tracks t
  join public.roadmap_releases r on r.id = t.current_release_id and r.state = 'published'
  where t.slug = coalesce(nullif(trim(p_track_slug), ''), 'data-engineering');

  if not found then
    raise exception 'Track unavailable' using errcode = 'PT404';
  end if;

  -- Current ISO Monday-to-Monday week in viewer's timezone
  today_local := (now() at time zone actor_tz)::date;
  week_start_date := today_local - (((extract(dow from today_local)::integer - 1 + 7) % 7));
  week_start_ts := week_start_date::timestamp at time zone actor_tz;
  week_end_ts := (week_start_date + 7)::timestamp at time zone actor_tz;

  select coalesce(floor(sum(
    greatest(0::double precision, extract(epoch from (
      least(coalesce(fi.ended_at, least(now(), st.lease_until)), week_end_ts)
      - greatest(fi.started_at, week_start_ts)
    )))
  )), 0)::bigint
  into my_week_seconds
  from public.focus_intervals fi
  join public.study_sessions st on st.id = fi.session_id
  where st.user_id = actor
    and fi.started_at < week_end_ts
    and coalesce(fi.ended_at, least(now(), st.lease_until)) > week_start_ts;

  if buddy_share_time then
    select coalesce(floor(sum(
      greatest(0::double precision, extract(epoch from (
        least(coalesce(fi.ended_at, least(now(), st.lease_until)), week_end_ts)
        - greatest(fi.started_at, week_start_ts)
      )))
    )), 0)::bigint
    into buddy_week_seconds
    from public.focus_intervals fi
    join public.study_sessions st on st.id = fi.session_id
    where st.user_id = buddy_id
      and fi.started_at < week_end_ts
      and coalesce(fi.ended_at, least(now(), st.lease_until)) > week_start_ts;
  end if;

  -- Compare ONLY official published release required & optional canonical skills (never private nodes)
  with release_skills as (
    select
      n.skill_id,
      s.slug,
      coalesce(nullif(n.title_ar, ''), s.title) as title_ar,
      coalesce(nullif(n.title_en, ''), s.title) as title_en,
      n.required,
      n.sort_order,
      coalesce(my_p.state, 'not_started') as my_state,
      case when buddy_share_skills then coalesce(b_p.state, 'not_started') else null end as buddy_state
    from public.official_nodes n
    join public.skills s on s.id = n.skill_id
    left join public.skill_progress my_p on my_p.skill_id = n.skill_id and my_p.user_id = actor
    left join public.skill_progress b_p on b_p.skill_id = n.skill_id and b_p.user_id = buddy_id
    where n.release_id = tr.current_release_id
  )
  select
    count(*) filter (where required)::integer,
    count(*) filter (where required and my_state = 'completed')::integer,
    case when buddy_share_skills then count(*) filter (where required and buddy_state = 'completed')::integer else null end,
    coalesce(jsonb_agg(jsonb_build_object(
      'skillId', skill_id,
      'slug', slug,
      'titleAr', title_ar,
      'titleEn', title_en,
      'required', required,
      'myState', my_state,
      'buddyState', buddy_state
    ) order by sort_order asc, skill_id asc), '[]'::jsonb)
  into required_count, my_completed_count, buddy_completed_count, skills_json
  from release_skills;

  return jsonb_build_object(
    'friendshipId', fr.id,
    'buddyId', buddy_id,
    'buddyName', buddy_name,
    'track', jsonb_build_object(
      'id', tr.id,
      'slug', tr.slug,
      'titleAr', tr.title,
      'titleEn', tr.title_en,
      'releaseId', tr.current_release_id,
      'version', tr.version
    ),
    'period', jsonb_build_object(
      'timezone', actor_tz,
      'weekStart', week_start_date,
      'periodStart', week_start_ts,
      'periodEnd', week_end_ts
    ),
    'consent', jsonb_build_object(
      'myShareSkills', my_share_skills,
      'myShareTime', my_share_time,
      'buddyShareSkills', buddy_share_skills,
      'buddyShareTime', buddy_share_time
    ),
    'summary', jsonb_build_object(
      'requiredSkills', required_count,
      'myCompletedRequired', my_completed_count,
      'buddyCompletedRequired', buddy_completed_count,
      'myWeekSeconds', my_week_seconds,
      'buddyWeekSeconds', buddy_week_seconds
    ),
    'skills', skills_json
  );
end $$;

-- ============================================================================
-- 4. Grants & Privilege Hygiene
-- ============================================================================

revoke all on function
  public.finalize_room_week(uuid, date, integer),
  public.finalize_due_room_weeks(integer)
from public, anon, authenticated;

revoke all on function
  public.update_daily_goal(integer),
  public.my_notifications(integer),
  public.mark_notifications_read(uuid[]),
  public.accept_room_rules(uuid),
  public.set_room_member_preferences(uuid, boolean),
  public.update_room_settings(uuid, text, text, text, text, text, boolean),
  public.room_leaderboard(uuid, text, date),
  public.get_room_weekly_results(uuid, integer),
  public.create_buddy_invite(text, integer),
  public.revoke_buddy_invite(uuid),
  public.redeem_buddy_invite(text),
  public.list_buddies(),
  public.update_buddy_sharing(uuid, boolean, boolean),
  public.remove_or_block_buddy(uuid, boolean),
  public.unblock_user(uuid),
  public.compare_buddy(uuid, text)
from public, anon;

grant execute on function
  public.update_daily_goal(integer),
  public.my_notifications(integer),
  public.mark_notifications_read(uuid[]),
  public.accept_room_rules(uuid),
  public.set_room_member_preferences(uuid, boolean),
  public.update_room_settings(uuid, text, text, text, text, text, boolean),
  public.room_leaderboard(uuid, text, date),
  public.get_room_weekly_results(uuid, integer),
  public.create_buddy_invite(text, integer),
  public.revoke_buddy_invite(uuid),
  public.redeem_buddy_invite(text),
  public.list_buddies(),
  public.update_buddy_sharing(uuid, boolean, boolean),
  public.remove_or_block_buddy(uuid, boolean),
  public.unblock_user(uuid),
  public.compare_buddy(uuid, text)
to authenticated;
