-- Sprint S7 / Release Readiness:
-- Controlled avatar storage, profile bio, resource & room abuse reporting,
-- room message soft-deletion, member muting, room archiving, personal data export,
-- and controlled account erasure / anonymization workflow.

-- ============================================================================
-- 1. Profile bio & controlled avatar storage (max 2 MB, JPEG/PNG/WebP only)
-- ============================================================================

alter table public.profiles
  add column bio text not null default '' check (length(bio) <= 240),
  add column has_avatar boolean not null default false;

create table public.profile_avatars (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  byte_size integer not null check (byte_size between 1 and 2097152),
  data_base64 text not null,
  updated_at timestamptz not null default now()
);

-- Controlled visibility: self, shared active room peers, or accepted buddies (no public directory)
create function public.can_view_avatar(p_target uuid, p_viewer uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select
    p_viewer is not null and (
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

alter table public.profile_avatars enable row level security;
revoke all on public.profile_avatars from public, anon, authenticated;
grant select on public.profile_avatars to authenticated;

create policy read_visible_avatars on public.profile_avatars
  for select to authenticated
  using (public.can_view_avatar(user_id));

drop function if exists public.update_my_profile(text, text, text);

create function public.update_my_profile(
  p_name text default null,
  p_timezone text default null,
  p_locale text default null,
  p_bio text default null
) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  result public.profiles;
  clean_bio text;
begin
  if p_timezone is not null and not exists(select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Invalid timezone' using errcode = '22023';
  end if;
  if p_bio is not null then
    clean_bio := trim(p_bio);
    if length(clean_bio) > 240 then
      raise exception 'Bio exceeds 240 characters' using errcode = 'PT422';
    end if;
  end if;

  update public.profiles
  set
    display_name = coalesce(nullif(trim(p_name), ''), display_name),
    timezone = coalesce(p_timezone, timezone),
    locale = coalesce(p_locale, locale),
    bio = coalesce(clean_bio, bio),
    updated_at = now()
  where id = (select auth.uid())
  returning * into strict result;

  return result;
end $$;

create function public.set_my_avatar(
  p_mime_type text,
  p_byte_size integer,
  p_data_base64 text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  saved public.profile_avatars;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_mime_type not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'Unsupported avatar format' using errcode = '22023';
  end if;
  if p_byte_size is null or p_byte_size < 1 or p_byte_size > 2097152 then
    raise exception 'Avatar exceeds 2 MB limit' using errcode = 'PT422';
  end if;
  if p_data_base64 is null or length(p_data_base64) < 16 or length(p_data_base64) > 2800000 then
    raise exception 'Invalid avatar payload' using errcode = 'PT422';
  end if;

  insert into public.profile_avatars(user_id, mime_type, byte_size, data_base64, updated_at)
  values (actor, p_mime_type, p_byte_size, p_data_base64, now())
  on conflict (user_id) do update
    set mime_type = excluded.mime_type,
        byte_size = excluded.byte_size,
        data_base64 = excluded.data_base64,
        updated_at = now()
  returning * into saved;

  update public.profiles
  set has_avatar = true, updated_at = now()
  where id = actor;

  return jsonb_build_object(
    'userId', actor,
    'mimeType', saved.mime_type,
    'byteSize', saved.byte_size,
    'updatedAt', saved.updated_at
  );
end $$;

create function public.delete_my_avatar() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  delete from public.profile_avatars where user_id = actor;
  update public.profiles set has_avatar = false, updated_at = now() where id = actor;

  return jsonb_build_object('ok', true);
end $$;

create function public.get_visible_avatar(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  av public.profile_avatars;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.can_view_avatar(p_user, actor) then
    raise exception 'Avatar unavailable' using errcode = 'PT404';
  end if;

  select * into av from public.profile_avatars where user_id = p_user;
  if not found then
    raise exception 'Avatar unavailable' using errcode = 'PT404';
  end if;

  return jsonb_build_object(
    'mimeType', av.mime_type,
    'byteSize', av.byte_size,
    'dataBase64', av.data_base64,
    'updatedAt', av.updated_at
  );
end $$;

-- ============================================================================
-- 2. Resource issue reports (VID-03 & Staff curator queue)
-- ============================================================================

create table public.resource_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  resource_id uuid not null references public.resources(id) on delete cascade,
  reason text not null check (length(trim(reason)) between 3 and 500),
  state text not null default 'open' check (state in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null
);

create index resource_reports_state_idx
  on public.resource_reports (state, created_at desc);

alter table public.resource_reports enable row level security;
revoke all on public.resource_reports from public, anon, authenticated;
grant select on public.resource_reports to authenticated;

create policy read_own_or_staff_resource_reports on public.resource_reports
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_staff());

create function public.report_resource(
  p_resource uuid,
  p_reason text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  clean_reason text := trim(coalesce(p_reason, ''));
  recent_count integer;
  inserted public.resource_reports;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if length(clean_reason) < 3 or length(clean_reason) > 500 then
    raise exception 'Report reason must be 3..500 characters' using errcode = 'PT422';
  end if;
  if not public.visible_resource(p_resource) then
    raise exception 'Resource unavailable' using errcode = 'PT404';
  end if;

  select count(*) into recent_count
  from public.resource_reports
  where user_id = actor and created_at >= now() - interval '1 hour';

  if recent_count >= 10 then
    raise exception 'Too many resource reports submitted recently' using errcode = 'PT429';
  end if;

  insert into public.resource_reports(user_id, resource_id, reason)
  values (actor, p_resource, clean_reason)
  returning * into inserted;

  return jsonb_build_object(
    'id', inserted.id,
    'resourceId', inserted.resource_id,
    'state', inserted.state,
    'createdAt', inserted.created_at
  );
end $$;

create function public.list_resource_reports(p_state text default 'open') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  items jsonb;
begin
  if not public.is_staff() then
    raise exception 'Editorial access required' using errcode = '42501';
  end if;
  if p_state not in ('open', 'resolved', 'dismissed', 'all') then
    raise exception 'Invalid report filter' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', rr.id,
    'resourceId', rr.resource_id,
    'resourceTitle', r.title,
    'youtubeId', r.youtube_id,
    'reporterName', p.display_name,
    'reason', rr.reason,
    'state', rr.state,
    'createdAt', rr.created_at,
    'resolvedAt', rr.resolved_at
  ) order by rr.created_at desc), '[]'::jsonb)
  into items
  from public.resource_reports rr
  join public.resources r on r.id = rr.resource_id
  join public.profiles p on p.id = rr.user_id
  where p_state = 'all' or rr.state = p_state;

  return items;
end $$;

create function public.resolve_resource_report(
  p_report uuid,
  p_state text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  updated public.resource_reports;
begin
  if not public.is_staff() then
    raise exception 'Editorial access required' using errcode = '42501';
  end if;
  if p_state not in ('resolved', 'dismissed') then
    raise exception 'Invalid resolution state' using errcode = '22023';
  end if;

  update public.resource_reports
  set state = p_state, resolved_at = now(), resolved_by = actor
  where id = p_report
  returning * into updated;

  if not found then
    raise exception 'Report unavailable' using errcode = 'PT404';
  end if;

  insert into public.editorial_audit(actor_id, action, metadata)
  values (
    actor,
    'resolve_resource_report',
    jsonb_build_object('reportId', updated.id, 'resourceId', updated.resource_id, 'state', p_state)
  );

  return jsonb_build_object(
    'id', updated.id,
    'state', updated.state,
    'resolvedAt', updated.resolved_at
  );
end $$;

-- ============================================================================
-- 3. Room moderation: soft-delete messages, mute members, room reports & archive
-- ============================================================================

alter table public.study_rooms
  add column archived_at timestamptz;

alter table public.room_members
  add column muted_until timestamptz;

alter table public.room_messages
  add column deleted_at timestamptz,
  add column deleted_by uuid references public.profiles(id) on delete set null;

create table public.room_reports (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.study_rooms(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  message_id uuid references public.room_messages(id) on delete set null,
  subject_user_id uuid references public.profiles(id) on delete set null,
  reason text not null check (length(trim(reason)) between 3 and 500),
  state text not null default 'open' check (state in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null
);

create index room_reports_room_state_idx
  on public.room_reports (room_id, state, created_at desc);

alter table public.room_reports enable row level security;
revoke all on public.room_reports from public, anon, authenticated;
grant select on public.room_reports to authenticated;

create policy read_room_reports_scoped on public.room_reports
  for select to authenticated
  using (
    reporter_id = (select auth.uid())
    or exists (
      select 1
      from public.room_members m
      where m.room_id = room_reports.room_id
        and m.user_id = (select auth.uid())
        and m.status = 'active'
        and m.role in ('owner', 'admin')
    )
  );

create or replace function public.is_room_member(p_room uuid, p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1
    from public.room_members m
    join public.study_rooms r on r.id = m.room_id
    where m.room_id = p_room
      and m.user_id = p_user
      and m.status = 'active'
      and r.archived_at is null
  );
$$;

-- Update join_room_by_invite to reject archived rooms
create or replace function public.join_room_by_invite(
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

  select * into strict rm
  from public.study_rooms
  where id = inv.room_id
  for update;

  if rm.archived_at is not null then
    raise exception 'This study room has been archived' using errcode = 'PT404';
  end if;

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

-- Update list_my_rooms to exclude archived rooms
create or replace function public.list_my_rooms() returns jsonb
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
    where self_m.user_id = auth.uid()
      and self_m.status = 'active'
      and r.archived_at is null
  ) rooms;
$$;

-- Update post_room_message to enforce muted_until and archived_at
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
  rm_archived timestamptz;
  mem_rules_version integer;
  mem_muted_until timestamptz;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select r.rules_version, r.archived_at, m.accepted_rules_version, m.muted_until
  into rm_rules_version, rm_archived, mem_rules_version, mem_muted_until
  from public.study_rooms r
  join public.room_members m
    on m.room_id = r.id and m.user_id = actor and m.status = 'active'
  where r.id = p_room;

  if not found or rm_archived is not null then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;
  if mem_rules_version < rm_rules_version then
    raise exception 'Accept the updated room rules before posting in chat' using errcode = 'PT409';
  end if;
  if mem_muted_until is not null and mem_muted_until > now() then
    raise exception 'You are temporarily muted from chatting in this room' using errcode = '42501';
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

-- Update get_room_snapshot to filter archived rooms, omit deleted messages, expose hasAvatar & mutedUntil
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
        'hasAvatar', p.has_avatar,
        'role', m.role,
        'joinedAt', m.joined_at,
        'mutedUntil', case when m.muted_until is not null and m.muted_until > now() then m.muted_until else null end,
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
      and msg.deleted_at is null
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
    'myMutedUntil', case when actor_mem.muted_until is not null and actor_mem.muted_until > now() then actor_mem.muted_until else null end,
    'members', members_json,
    'bannedMembers', banned_json,
    'messages', messages_json,
    'hasOlderMessages', has_older,
    'serverNow', now()
  );
end $$;

-- Delete (soft-delete) a room chat message by author or room moderator
create function public.delete_room_message(
  p_room uuid,
  p_message_id uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  msg public.room_messages;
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

  select * into msg
  from public.room_messages
  where id = p_message_id and room_id = p_room and deleted_at is null
  for update;
  if not found then
    raise exception 'Message unavailable' using errcode = 'PT404';
  end if;

  if msg.kind <> 'user' then
    raise exception 'System announcements cannot be deleted' using errcode = '42501';
  end if;

  if msg.sender_id <> actor and actor_role not in ('owner', 'admin') then
    raise exception 'Only the message author or room moderator can remove this message' using errcode = '42501';
  end if;

  update public.room_messages
  set deleted_at = now(), deleted_by = actor
  where id = msg.id;

  insert into public.room_audit(room_id, actor_id, target_user_id, action)
  values (p_room, actor, msg.sender_id, 'delete_message');

  return jsonb_build_object('ok', true, 'messageId', msg.id);
end $$;

-- Mute or unmute a room member from posting chat (minutes = 0 to unmute, or 5..1440)
create function public.mute_room_member(
  p_room uuid,
  p_target_user uuid,
  p_minutes integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  target_mem public.room_members;
  until_ts timestamptz;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_minutes is null or (p_minutes <> 0 and (p_minutes < 5 or p_minutes > 1440)) then
    raise exception 'Mute duration must be 0 (unmute) or 5..1440 minutes' using errcode = 'PT422';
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

  select * into target_mem
  from public.room_members
  where room_id = p_room and user_id = p_target_user and status = 'active'
  for update;
  if not found then
    raise exception 'Member unavailable' using errcode = 'PT404';
  end if;
  if target_mem.role = 'owner' or (actor_role = 'admin' and target_mem.role <> 'member') then
    raise exception 'Cannot mute this member' using errcode = '42501';
  end if;

  until_ts := case when p_minutes = 0 then null else now() + make_interval(mins => p_minutes) end;

  update public.room_members
  set muted_until = until_ts
  where room_id = p_room and user_id = p_target_user;

  insert into public.room_audit(room_id, actor_id, target_user_id, action)
  values (p_room, actor, p_target_user, case when p_minutes = 0 then 'unmute_member' else 'mute_member' end);

  return jsonb_build_object('ok', true, 'targetUserId', p_target_user, 'mutedUntil', until_ts);
end $$;

-- Submit & manage room abuse reports
create function public.report_room_item(
  p_room uuid,
  p_reason text,
  p_message_id uuid default null,
  p_subject_user_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  clean_reason text := trim(coalesce(p_reason, ''));
  inserted public.room_reports;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.is_room_member(p_room, actor) then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;
  if length(clean_reason) < 3 or length(clean_reason) > 500 then
    raise exception 'Reason must be 3..500 characters' using errcode = 'PT422';
  end if;
  if p_message_id is not null and not exists (
    select 1 from public.room_messages where id = p_message_id and room_id = p_room
  ) then
    raise exception 'Message unavailable' using errcode = 'PT404';
  end if;
  if p_subject_user_id is not null and not exists (
    select 1 from public.room_members where room_id = p_room and user_id = p_subject_user_id
  ) then
    raise exception 'Member unavailable' using errcode = 'PT404';
  end if;

  insert into public.room_reports(room_id, reporter_id, message_id, subject_user_id, reason)
  values (p_room, actor, p_message_id, p_subject_user_id, clean_reason)
  returning * into inserted;

  insert into public.room_audit(room_id, actor_id, target_user_id, action)
  values (p_room, actor, p_subject_user_id, 'submit_report');

  return jsonb_build_object(
    'id', inserted.id,
    'roomId', inserted.room_id,
    'state', inserted.state,
    'createdAt', inserted.created_at
  );
end $$;

create function public.list_room_reports(p_room uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  items jsonb;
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

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', rr.id,
    'reporterName', rep_p.display_name,
    'subjectUserId', rr.subject_user_id,
    'subjectName', sub_p.display_name,
    'messageId', rr.message_id,
    'messageBody', msg.body,
    'reason', rr.reason,
    'state', rr.state,
    'createdAt', rr.created_at,
    'resolvedAt', rr.resolved_at
  ) order by rr.created_at desc), '[]'::jsonb)
  into items
  from public.room_reports rr
  join public.profiles rep_p on rep_p.id = rr.reporter_id
  left join public.profiles sub_p on sub_p.id = rr.subject_user_id
  left join public.room_messages msg on msg.id = rr.message_id
  where rr.room_id = p_room;

  return items;
end $$;

create function public.resolve_room_report(
  p_room uuid,
  p_report uuid,
  p_state text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  updated public.room_reports;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_state not in ('resolved', 'dismissed') then
    raise exception 'Invalid state' using errcode = '22023';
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

  update public.room_reports
  set state = p_state, resolved_at = now(), resolved_by = actor
  where id = p_report and room_id = p_room
  returning * into updated;

  if not found then
    raise exception 'Report unavailable' using errcode = 'PT404';
  end if;

  insert into public.room_audit(room_id, actor_id, action)
  values (p_room, actor, 'resolve_report');

  return jsonb_build_object('id', updated.id, 'state', updated.state, 'resolvedAt', updated.resolved_at);
end $$;

-- Owner-only room archiving (ROOM-06): closes all active room sessions and revokes invites
create function public.archive_study_room(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  mem_row record;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  perform 1 from public.study_rooms where id = p_room and archived_at is null for update;
  if not found then
    raise exception 'Room unavailable' using errcode = 'PT404';
  end if;

  select role into actor_role
  from public.room_members
  where room_id = p_room and user_id = actor and status = 'active';
  if actor_role <> 'owner' then
    raise exception 'Only the room owner can archive the room' using errcode = '42501';
  end if;

  -- Close all live focus sessions attached to this room
  for mem_row in
    select distinct user_id
    from public.study_sessions
    where room_id = p_room and state in ('active', 'paused')
  loop
    perform public.detach_user_room_session(p_room, mem_row.user_id);
  end loop;

  update public.room_invites
  set revoked_at = now()
  where room_id = p_room and revoked_at is null;

  update public.study_rooms
  set archived_at = now(), updated_at = now()
  where id = p_room;

  insert into public.room_audit(room_id, actor_id, action)
  values (p_room, actor, 'archive_room');

  return jsonb_build_object('ok', true, 'roomId', p_room);
end $$;

-- ============================================================================
-- 4. Personal data export & controlled account erasure / anonymization
-- ============================================================================

create function public.export_my_data() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  prof jsonb;
  prefs jsonb;
  goals jsonb;
  tasks_j jsonb;
  skills_j jsonb;
  roadmaps_j jsonb;
  sessions_j jsonb;
  rooms_j jsonb;
  buddies_j jsonb;
  notifs_j jsonb;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'id', id,
    'displayName', display_name,
    'bio', bio,
    'timezone', timezone,
    'locale', locale,
    'hasAvatar', has_avatar,
    'createdAt', created_at,
    'updatedAt', updated_at
  )
  into prof
  from public.profiles where id = actor;

  select to_jsonb(p) into prefs from public.user_preferences p where p.user_id = actor;

  select coalesce(jsonb_agg(jsonb_build_object(
    'effectiveDate', effective_date,
    'goalSeconds', goal_seconds,
    'timezone', timezone
  ) order by effective_date), '[]'::jsonb)
  into goals
  from public.goal_history where user_id = actor;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id,
    'title', title,
    'dueDate', due_date,
    'priority', priority,
    'estimateSeconds', estimate_seconds,
    'state', state,
    'skillId', skill_id,
    'completedAt', completed_at,
    'archivedAt', archived_at,
    'createdAt', created_at
  ) order by created_at), '[]'::jsonb)
  into tasks_j
  from public.tasks where user_id = actor;

  select coalesce(jsonb_agg(jsonb_build_object(
    'skillId', sp.skill_id,
    'slug', s.slug,
    'state', sp.state,
    'completedAt', sp.completed_at,
    'updatedAt', sp.updated_at
  ) order by sp.updated_at), '[]'::jsonb)
  into skills_j
  from public.skill_progress sp
  join public.skills s on s.id = sp.skill_id
  where sp.user_id = actor;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', pr.id,
    'title', pr.title,
    'sourceVersion', pr.source_version,
    'createdAt', pr.created_at,
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'nodeId', n.node_id,
        'body', n.body,
        'updatedAt', n.updated_at
      ))
      from public.personal_node_notes n
      where n.roadmap_id = pr.id
    ), '[]'::jsonb)
  ) order by pr.created_at), '[]'::jsonb)
  into roadmaps_j
  from public.personal_roadmaps pr
  where pr.owner_id = actor;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', st.id,
    'mode', st.mode,
    'state', st.state,
    'targetSeconds', st.target_seconds,
    'personalTimezone', st.personal_timezone,
    'startedAt', st.started_at,
    'endedAt', st.ended_at,
    'intervals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'startedAt', fi.started_at,
        'endedAt', fi.ended_at,
        'closeReason', fi.close_reason
      ) order by fi.started_at)
      from public.focus_intervals fi
      where fi.session_id = st.id
    ), '[]'::jsonb)
  ) order by st.started_at), '[]'::jsonb)
  into sessions_j
  from public.study_sessions st
  where st.user_id = actor;

  select coalesce(jsonb_agg(jsonb_build_object(
    'roomId', m.room_id,
    'roomName', r.name,
    'role', m.role,
    'status', m.status,
    'joinedAt', m.joined_at
  ) order by m.joined_at), '[]'::jsonb)
  into rooms_j
  from public.room_members m
  join public.study_rooms r on r.id = m.room_id
  where m.user_id = actor;

  select coalesce(jsonb_agg(jsonb_build_object(
    'friendshipId', f.id,
    'state', f.state,
    'acceptedAt', f.accepted_at
  ) order by f.created_at), '[]'::jsonb)
  into buddies_j
  from public.friendships f
  where f.user_low_id = actor or f.user_high_id = actor;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id,
    'type', type,
    'payload', payload,
    'createdAt', created_at,
    'readAt', read_at
  ) order by created_at desc), '[]'::jsonb)
  into notifs_j
  from public.notifications where user_id = actor;

  return jsonb_build_object(
    'exportedAt', now(),
    'profile', prof,
    'preferences', prefs,
    'goalHistory', goals,
    'tasks', tasks_j,
    'skillProgress', skills_j,
    'personalRoadmaps', roadmaps_j,
    'studySessions', sessions_j,
    'rooms', rooms_j,
    'friendships', buddies_j,
    'notifications', notifs_j
  );
end $$;

create function public.delete_my_account(p_confirm_phrase text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  blocking_room_count integer;
  solo_room record;
  live_room record;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if coalesce(trim(p_confirm_phrase), '') <> 'DELETE' then
    raise exception 'Type DELETE to confirm account deletion' using errcode = 'PT422';
  end if;

  -- ROOM-06: Owner of an active multi-member room must transfer ownership or archive first
  select count(*) into blocking_room_count
  from public.room_members m
  join public.study_rooms r on r.id = m.room_id
  where m.user_id = actor
    and m.role = 'owner'
    and m.status = 'active'
    and r.archived_at is null
    and exists (
      select 1
      from public.room_members other_m
      where other_m.room_id = m.room_id
        and other_m.user_id <> actor
        and other_m.status = 'active'
    );

  if blocking_room_count > 0 then
    raise exception 'Transfer ownership or archive your multi-member rooms before deleting your account' using errcode = 'PT409';
  end if;

  -- Automatically archive solo rooms owned solely by this user
  for solo_room in
    select m.room_id
    from public.room_members m
    join public.study_rooms r on r.id = m.room_id
    where m.user_id = actor
      and m.role = 'owner'
      and m.status = 'active'
      and r.archived_at is null
  loop
    perform public.archive_study_room(solo_room.room_id);
  end loop;

  -- Detach any live room sessions before leaving
  for live_room in
    select distinct room_id
    from public.study_sessions
    where user_id = actor and room_id is not null and state in ('active', 'paused')
  loop
    perform public.detach_user_room_session(live_room.room_id, actor);
  end loop;

  -- Anonymize closed historical weekly result snapshots while preserving pseudonymous member_key
  update public.weekly_result_entries
  set display_name_snapshot = 'Former learner', user_id = null
  where user_id = actor;

  -- Leave remaining rooms and redact chat messages
  update public.room_members
  set status = 'left', role = 'member', removed_at = now(), removed_by = actor
  where user_id = actor and status = 'active' and role <> 'owner';

  update public.room_messages
  set body = '[deleted account message]', deleted_at = now(), deleted_by = actor
  where sender_id = actor and deleted_at is null;

  -- Purge private personal tables
  delete from public.profile_avatars where user_id = actor;
  delete from public.personal_roadmaps where owner_id = actor;
  delete from public.tasks where user_id = actor;
  delete from public.skill_progress where user_id = actor;
  delete from public.study_sessions where user_id = actor;
  delete from public.friend_invites where inviter_id = actor;
  delete from public.friendships where user_low_id = actor or user_high_id = actor;
  delete from public.user_blocks where blocker_id = actor or blocked_id = actor;
  delete from public.notifications where user_id = actor;
  delete from public.user_preferences where user_id = actor;
  delete from public.goal_history where user_id = actor;
  delete from public.room_rate_limits where user_id = actor;

  -- Scrub profile PII
  update public.profiles
  set
    display_name = 'Former learner',
    bio = '',
    has_avatar = false,
    updated_at = now()
  where id = actor;

  return jsonb_build_object('ok', true, 'erasedAt', now());
end $$;

-- ============================================================================
-- 5. Grants & Privilege Hygiene
-- ============================================================================

revoke all on function
  public.can_view_avatar(uuid, uuid),
  public.update_my_profile(text, text, text, text),
  public.set_my_avatar(text, integer, text),
  public.delete_my_avatar(),
  public.get_visible_avatar(uuid),
  public.report_resource(uuid, text),
  public.list_resource_reports(text),
  public.resolve_resource_report(uuid, text),
  public.delete_room_message(uuid, uuid),
  public.mute_room_member(uuid, uuid, integer),
  public.report_room_item(uuid, text, uuid, uuid),
  public.list_room_reports(uuid),
  public.resolve_room_report(uuid, uuid, text),
  public.archive_study_room(uuid),
  public.export_my_data(),
  public.delete_my_account(text)
from public, anon;

grant execute on function
  public.can_view_avatar(uuid, uuid),
  public.update_my_profile(text, text, text, text),
  public.set_my_avatar(text, integer, text),
  public.delete_my_avatar(),
  public.get_visible_avatar(uuid),
  public.report_resource(uuid, text),
  public.list_resource_reports(text),
  public.resolve_resource_report(uuid, text),
  public.delete_room_message(uuid, uuid),
  public.mute_room_member(uuid, uuid, integer),
  public.report_room_item(uuid, text, uuid, uuid),
  public.list_room_reports(uuid),
  public.resolve_room_report(uuid, uuid, text),
  public.archive_study_room(uuid),
  public.export_my_data(),
  public.delete_my_account(text)
to authenticated;
