-- Phase 4B: Private Study Rooms, hashed invites, moderation, bounded chat, and integrated room focus.

create table public.study_rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  description text not null default '' check (length(description) <= 400),
  rules_text text not null default '' check (length(rules_text) <= 1200),
  rules_version integer not null default 1 check (rules_version >= 1),
  timezone text not null default 'UTC',
  accent_color text not null default 'forest' check (accent_color in ('forest', 'amber', 'slate', 'plum', 'teal', 'clay')),
  capacity integer not null default 50 check (capacity between 2 and 50),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.room_members (
  room_id uuid not null references public.study_rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  status text not null default 'active' check (status in ('active', 'left', 'removed', 'banned')),
  accepted_rules_version integer not null default 1 check (accepted_rules_version >= 1),
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references public.profiles(id),
  primary key (room_id, user_id),
  check ((role <> 'owner') or status = 'active')
);

create unique index one_active_room_owner
  on public.room_members (room_id)
  where role = 'owner' and status = 'active';

create index room_members_user_active_idx
  on public.room_members (user_id, room_id)
  where status = 'active';

create table public.room_invites (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.study_rooms(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create unique index one_active_room_invite
  on public.room_invites (room_id)
  where revoked_at is null;

create table public.room_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.study_rooms(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index room_messages_history_idx
  on public.room_messages (room_id, created_at desc, id desc);

create table public.room_rate_limits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  action text not null check (action in ('invite_attempt', 'chat_post')),
  room_id uuid references public.study_rooms(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index room_rate_limits_window_idx
  on public.room_rate_limits (user_id, action, created_at desc);

create table public.room_audit (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.study_rooms(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  target_user_id uuid references public.profiles(id),
  action text not null check (length(trim(action)) between 1 and 80),
  created_at timestamptz not null default now()
);

-- Membership check helper (bypasses RLS cleanly)
create function public.is_room_member(p_room uuid, p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1
    from public.room_members m
    where m.room_id = p_room
      and m.user_id = p_user
      and m.status = 'active'
  );
$$;
revoke all on function public.is_room_member(uuid, uuid) from public;
grant execute on function public.is_room_member(uuid, uuid) to authenticated;

alter table public.study_rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.room_invites enable row level security;
alter table public.room_messages enable row level security;
alter table public.room_rate_limits enable row level security;
alter table public.room_audit enable row level security;

revoke all on
  public.study_rooms,
  public.room_members,
  public.room_invites,
  public.room_messages,
  public.room_rate_limits,
  public.room_audit
from public, anon, authenticated;

grant select on
  public.study_rooms,
  public.room_members,
  public.room_messages
to authenticated;

create policy read_joined_rooms on public.study_rooms
  for select to authenticated
  using (public.is_room_member(id));

create policy read_joined_room_members on public.room_members
  for select to authenticated
  using (public.is_room_member(room_id));

create policy read_joined_room_messages on public.room_messages
  for select to authenticated
  using (public.is_room_member(room_id));

-- Extend study_sessions with optional room context while keeping global one_live_session constraint.
alter table public.study_sessions
  add column room_id uuid references public.study_rooms(id) on delete set null;

create index study_sessions_room_live_idx
  on public.study_sessions (room_id, user_id)
  where room_id is not null and state in ('active', 'paused');

-- Internal helper to immediately stop crediting room time if a member leaves, is removed, or is banned.
create function public.detach_user_room_session(p_room uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  sess public.study_sessions;
  closed_secs double precision;
  open_id uuid;
  open_start timestamptz;
  limit_secs integer;
  deadline timestamptz;
  close_at timestamptz;
begin
  select * into sess
  from public.study_sessions
  where user_id = p_user
    and room_id = p_room
    and state in ('active', 'paused')
  for update;

  if not found then
    return;
  end if;

  sess := public.focus_settle(sess.id);
  if sess.state in ('completed', 'interrupted') then
    return;
  end if;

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

    if open_id is not null then
      limit_secs := coalesce(sess.target_seconds, 14400);
      deadline := open_start + make_interval(secs => greatest(0::double precision, limit_secs::double precision - closed_secs));
      close_at := least(now(), deadline, greatest(open_start, sess.lease_until));
      update public.focus_intervals
      set ended_at = close_at, close_reason = 'stop'
      where id = open_id;
    else
      close_at := now();
    end if;
  else
    close_at := least(now(), sess.lease_until);
  end if;

  update public.study_sessions
  set
    state = 'interrupted',
    ended_at = close_at,
    revision = sess.revision + 1
  where id = sess.id;
end $$;
revoke all on function public.detach_user_room_session(uuid, uuid) from public, anon, authenticated;

-- Update focus_view, start_focus, focus_heartbeat, and focus_action for optional room context.
create or replace function public.focus_view(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sess public.study_sessions;
  task_title text;
  skill_title text;
  room_name text;
  visible_room_id uuid;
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
  if sess.room_id is not null and public.is_room_member(sess.room_id, sess.user_id) then
    visible_room_id := sess.room_id;
    select name into room_name from public.study_rooms where id = sess.room_id;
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
    'roomId', visible_room_id,
    'roomName', room_name,
    'revision', sess.revision,
    'startedAt', sess.started_at,
    'endedAt', sess.ended_at,
    'leaseUntil', sess.lease_until,
    'serverNow', now(),
    'deadline', deadline,
    'focusedSeconds', focused_secs
  );
end $$;
revoke all on function public.focus_view(uuid) from public, anon, authenticated;

drop function if exists public.start_focus(uuid, text, integer, uuid, uuid);

create function public.start_focus(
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
begin
  if p_mode not in ('free', 'countdown') then
    raise exception 'Invalid mode' using errcode = '22023';
  end if;
  if (p_mode = 'countdown' and (p_target is null or p_target < 300 or p_target > 14400))
     or (p_mode = 'free' and p_target is not null) then
    raise exception 'Invalid target' using errcode = '22023';
  end if;

  if p_room is not null and not public.is_room_member(p_room, owner_id) then
    raise exception 'Room unavailable' using errcode = 'PT404';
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

revoke all on function public.start_focus(uuid, text, integer, uuid, uuid, uuid) from public, anon;
grant execute on function public.start_focus(uuid, text, integer, uuid, uuid, uuid) to authenticated;

create or replace function public.focus_heartbeat(p_id uuid) returns jsonb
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

  if sess.room_id is not null and sess.state in ('active', 'paused') and not public.is_room_member(sess.room_id, sess.user_id) then
    perform public.detach_user_room_session(sess.room_id, sess.user_id);
    return public.focus_view(sess.id);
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

    if sess.room_id is not null then
      update public.room_members
      set last_seen_at = now()
      where room_id = sess.room_id and user_id = sess.user_id and status = 'active';
    end if;
  end if;

  return public.focus_view(sess.id);
end $$;

create or replace function public.focus_action(p_id uuid, p_action text, p_revision integer) returns jsonb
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

  if sess.room_id is not null and sess.state in ('active', 'paused') and not public.is_room_member(sess.room_id, sess.user_id) then
    perform public.detach_user_room_session(sess.room_id, sess.user_id);
    if p_action = 'stop' then
      return public.focus_view(sess.id);
    end if;
    raise exception 'Room membership ended' using errcode = 'PT409';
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

-- Room lifecycle, invite, moderation, snapshot, and chat RPCs
create function public.create_study_room(
  p_name text,
  p_description text default '',
  p_rules text default '',
  p_timezone text default 'UTC',
  p_accent text default 'forest',
  p_initial_invite_hash text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  clean_name text := trim(coalesce(p_name, ''));
  clean_desc text := trim(coalesce(p_description, ''));
  clean_rules text := trim(coalesce(p_rules, ''));
  clean_tz text := coalesce(nullif(trim(coalesce(p_timezone, '')), ''), 'UTC');
  clean_accent text := case when p_accent in ('forest', 'amber', 'slate', 'plum', 'teal', 'clay') then p_accent else 'forest' end;
  new_room public.study_rooms;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if length(clean_name) < 1 or length(clean_name) > 80 then
    raise exception 'Room name must be 1..80 characters' using errcode = 'PT422';
  end if;
  if length(clean_desc) > 400 then
    raise exception 'Description exceeds 400 characters' using errcode = 'PT422';
  end if;
  if length(clean_rules) > 1200 then
    raise exception 'Rules exceed 1200 characters' using errcode = 'PT422';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = clean_tz) then
    raise exception 'Invalid timezone' using errcode = '22023';
  end if;
  if p_initial_invite_hash is not null and p_initial_invite_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid invite hash' using errcode = '22023';
  end if;

  insert into public.study_rooms(name, description, rules_text, timezone, accent_color, created_by)
  values (clean_name, clean_desc, clean_rules, clean_tz, clean_accent, actor)
  returning * into new_room;

  insert into public.room_members(room_id, user_id, role, status, accepted_rules_version, joined_at, last_seen_at)
  values (new_room.id, actor, 'owner', 'active', new_room.rules_version, now(), now());

  if p_initial_invite_hash is not null then
    insert into public.room_invites(room_id, token_hash, created_by)
    values (new_room.id, p_initial_invite_hash, actor);
  end if;

  insert into public.room_audit(room_id, actor_id, action)
  values (new_room.id, actor, 'create_room');

  return jsonb_build_object('roomId', new_room.id, 'room', to_jsonb(new_room));
end $$;

create function public.rotate_room_invite(
  p_room uuid,
  p_new_hash text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_new_hash is not null and p_new_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid invite hash' using errcode = '22023';
  end if;

  select role into actor_role
  from public.room_members
  where room_id = p_room and user_id = actor and status = 'active'
  for update;

  if actor_role is null then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;
  if actor_role not in ('owner', 'admin') then
    raise exception 'Moderator role required' using errcode = '42501';
  end if;

  update public.room_invites
  set revoked_at = now()
  where room_id = p_room and revoked_at is null;

  if p_new_hash is not null then
    insert into public.room_invites(room_id, token_hash, created_by)
    values (p_room, p_new_hash, actor);
    insert into public.room_audit(room_id, actor_id, action)
    values (p_room, actor, 'rotate_invite');
    return jsonb_build_object('roomId', p_room, 'active', true);
  end if;

  insert into public.room_audit(room_id, actor_id, action)
  values (p_room, actor, 'revoke_invite');
  return jsonb_build_object('roomId', p_room, 'active', false);
end $$;

create function public.preview_room_invite(p_token_hash text) returns jsonb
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

create function public.join_room_by_invite(
  p_token_hash text,
  p_accepted_rules_version integer
) returns jsonb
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

  -- Lock the room row so simultaneous joins for the last seat serialize cleanly.
  select * into strict rm
  from public.study_rooms
  where id = inv.room_id
  for update;

  select * into mem
  from public.room_members
  where room_id = rm.id and user_id = actor
  for update;

  if found and mem.status = 'banned' then
    raise exception 'You are banned from this room' using errcode = '42501';
  end if;

  if rm.rules_version <> p_accepted_rules_version then
    raise exception 'Room rules changed; review the updated rules before joining' using errcode = 'PT409';
  end if;

  if found and mem.status = 'active' then
    update public.room_members
    set accepted_rules_version = rm.rules_version, last_seen_at = now()
    where room_id = rm.id and user_id = actor;
    return jsonb_build_object('roomId', rm.id, 'alreadyMember', true);
  end if;

  select count(*) into active_count
  from public.room_members
  where room_id = rm.id and status = 'active';

  if active_count >= rm.capacity then
    raise exception 'This study room is full (50 members max)' using errcode = 'PT409';
  end if;

  insert into public.room_members(
    room_id, user_id, role, status, accepted_rules_version, joined_at, last_seen_at, removed_at, removed_by
  )
  values (rm.id, actor, 'member', 'active', rm.rules_version, now(), now(), null, null)
  on conflict (room_id, user_id) do update
    set role = 'member',
        status = 'active',
        accepted_rules_version = excluded.accepted_rules_version,
        joined_at = now(),
        last_seen_at = now(),
        removed_at = null,
        removed_by = null;

  insert into public.room_audit(room_id, actor_id, target_user_id, action)
  values (rm.id, actor, actor, 'join_room');

  return jsonb_build_object('roomId', rm.id, 'alreadyMember', false);
end $$;

create function public.update_room_settings(
  p_room uuid,
  p_name text default null,
  p_description text default null,
  p_rules text default null,
  p_timezone text default null,
  p_accent text default null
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
    updated_at = now()
  where id = rm.id
  returning * into rm;

  insert into public.room_audit(room_id, actor_id, action)
  values (rm.id, actor, 'update_settings');

  return rm;
end $$;

create function public.manage_room_member(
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
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_action not in ('leave', 'remove', 'ban', 'unban', 'promote_admin', 'demote_member', 'transfer_owner') then
    raise exception 'Invalid member action' using errcode = '22023';
  end if;

  perform 1 from public.study_rooms where id = p_room for update;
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
    values (p_room, actor, target_id, p_action);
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
  values (p_room, actor, target_id, p_action);

  return jsonb_build_object('ok', true, 'action', p_action, 'targetUserId', target_id);
end $$;

create function public.list_my_rooms() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(row_json order by updated_at desc), '[]'::jsonb)
  from (
    select
      r.updated_at,
      jsonb_build_object(
        'id', r.id,
        'name', r.name,
        'description', r.description,
        'accentColor', r.accent_color,
        'capacity', r.capacity,
        'myRole', self_m.role,
        'memberCount', (
          select count(*) from public.room_members m
          where m.room_id = r.id and m.status = 'active'
        ),
        'studyingCount', (
          select count(distinct s.user_id)
          from public.study_sessions s
          join public.room_members m on m.room_id = s.room_id and m.user_id = s.user_id and m.status = 'active'
          where s.room_id = r.id
            and s.state = 'active'
            and s.lease_until >= now()
        ),
        'memberPreviews', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'userId', m.user_id,
            'displayName', p.display_name
          ) order by m.joined_at), '[]'::jsonb)
          from (
            select user_id, joined_at
            from public.room_members
            where room_id = r.id and status = 'active'
            order by joined_at
            limit 5
          ) m
          join public.profiles p on p.id = m.user_id
        )
      ) as row_json
    from public.room_members self_m
    join public.study_rooms r on r.id = self_m.room_id
    where self_m.user_id = auth.uid() and self_m.status = 'active'
  ) rooms;
$$;

create function public.get_room_snapshot(
  p_room uuid,
  p_limit integer default 40,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  rm public.study_rooms;
  actor_role text;
  stale_id uuid;
  safe_limit integer := least(100, greatest(1, coalesce(p_limit, 40)));
  members_json jsonb;
  banned_json jsonb := '[]'::jsonb;
  messages_json jsonb;
  has_older boolean := false;
  has_invite boolean := false;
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

  update public.room_members
  set last_seen_at = now()
  where room_id = p_room and user_id = actor and status = 'active';

  -- Settle any expired room sessions lazily so live counts stay honest.
  for stale_id in
    select id
    from public.study_sessions
    where room_id = p_room and state in ('active', 'paused') and lease_until < now()
    order by id
  loop
    perform public.focus_settle(stale_id);
  end loop;

  select * into strict rm from public.study_rooms where id = p_room;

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
        end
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

  if actor_role in ('owner', 'admin') then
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
      msg.sender_id,
      p.display_name as sender_name,
      msg.body,
      msg.created_at
    from public.room_messages msg
    join public.profiles p on p.id = msg.sender_id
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
        'senderId', t.sender_id,
        'senderName', t.sender_name,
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
      'hasActiveInvite', has_invite
    ),
    'myRole', actor_role,
    'members', members_json,
    'bannedMembers', banned_json,
    'messages', messages_json,
    'hasOlderMessages', has_older,
    'serverNow', now()
  );
end $$;

create function public.post_room_message(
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
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.is_room_member(p_room, actor) then
    raise exception 'Room unavailable' using errcode = 'PT404';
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

  insert into public.room_messages(room_id, sender_id, body)
  values (p_room, actor, clean_body)
  returning * into inserted;

  select display_name into strict sender_name from public.profiles where id = actor;

  return jsonb_build_object(
    'id', inserted.id,
    'senderId', inserted.sender_id,
    'senderName', sender_name,
    'body', inserted.body,
    'createdAt', inserted.created_at
  );
end $$;

revoke all on function
  public.create_study_room(text, text, text, text, text, text),
  public.rotate_room_invite(uuid, text),
  public.preview_room_invite(text),
  public.join_room_by_invite(text, integer),
  public.update_room_settings(uuid, text, text, text, text, text),
  public.manage_room_member(uuid, text, uuid),
  public.list_my_rooms(),
  public.get_room_snapshot(uuid, integer, timestamptz, uuid),
  public.post_room_message(uuid, text)
from public, anon;

grant execute on function
  public.create_study_room(text, text, text, text, text, text),
  public.rotate_room_invite(uuid, text),
  public.preview_room_invite(text),
  public.join_room_by_invite(text, integer),
  public.update_room_settings(uuid, text, text, text, text, text),
  public.manage_room_member(uuid, text, uuid),
  public.list_my_rooms(),
  public.get_room_snapshot(uuid, integer, timestamptz, uuid),
  public.post_room_message(uuid, text)
to authenticated;
