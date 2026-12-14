-- Web room discovery. Existing invite redemption and membership policies stay intact.
create table public.room_join_requests (
  room_id uuid references public.study_rooms(id) on delete cascade,
  applicant uuid references public.profiles(id) on delete cascade,
  state text not null default 'pending' check (state in ('pending','approved','declined')),
  changed_at timestamptz not null default now(),
  foreign key (applicant) references auth.users(id) on delete cascade,
  primary key (room_id, applicant)
);
alter table public.room_join_requests enable row level security;
revoke all on public.room_join_requests from public, anon, authenticated;
create index room_requests_by_applicant on public.room_join_requests(applicant,changed_at);

-- Joining via a legacy invitation must also invalidate any outstanding approval.
create function public.clear_room_application() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('active','banned') then
    delete from public.room_join_requests where room_id=new.room_id and applicant=new.user_id;
  end if;
  return new;
end $$;
revoke all on function public.clear_room_application() from public,anon,authenticated;
create trigger room_application_cleanup after insert or update of status on public.room_members
for each row execute function public.clear_room_application();

create function public.room_directory(p_room uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare actor uuid:=auth.uid();
begin
  if actor is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if p_room is not null then
    if not exists(select 1 from public.room_members m join public.study_rooms r on r.id=m.room_id
      where m.room_id=p_room and m.user_id=actor and m.role in ('owner','admin') and m.status='active' and r.archived_at is null)
      then raise exception 'Moderator required' using errcode='42501'; end if;
    return coalesce((select jsonb_agg(jsonb_build_object('id',q.applicant,'name',p.display_name) order by q.changed_at)
      from public.room_join_requests q join public.profiles p on p.id=q.applicant
      where q.room_id=p_room and q.state='pending'),'[]'::jsonb);
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id',r.id,'name',r.name,'capacity',r.capacity,'members',n.total,
      'state',case when me.status='active' then 'member' else coalesce(q.state,'available') end,
      'rules',case when q.state='approved' then r.rules_text end,
      'version',case when q.state='approved' then r.rules_version end
    ) order by q.changed_at desc nulls last,r.created_at desc)
    from public.study_rooms r
    left join public.room_members me on me.room_id=r.id and me.user_id=actor
    left join public.room_join_requests q on q.room_id=r.id and q.applicant=actor
    cross join lateral (select count(*) total from public.room_members m where m.room_id=r.id and m.status='active') n
    where r.archived_at is null and me.status is distinct from 'banned'),'[]'::jsonb);
end $$;

create function public.room_application(p_room uuid,p_action text,p_target uuid default null,p_version integer default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  actor uuid:=auth.uid();
  person uuid:=actor;
  rm public.study_rooms%rowtype;
  req public.room_join_requests%rowtype;
  membership text;
begin
  if actor is null then raise exception 'Sign in required' using errcode='42501'; end if;
  if p_action is null or p_action not in ('request','cancel','accept','decline','finish') then return 'invalid'; end if;
  select * into rm from public.study_rooms where id=p_room and archived_at is null for update;
  if not found then return 'unavailable'; end if;
  if p_action in ('accept','decline') then
    if p_target is null or not exists(select 1 from public.room_members where room_id=p_room and user_id=actor
      and status='active' and role in ('owner','admin')) then raise exception 'Moderator required' using errcode='42501'; end if;
    person:=p_target;
  end if;
  select status into membership from public.room_members where room_id=p_room and user_id=person for update;
  if membership in ('banned','active') then return 'unavailable'; end if;
  select * into req from public.room_join_requests where room_id=p_room and applicant=person for update;
  if p_action='cancel' then
    delete from public.room_join_requests where room_id=p_room and applicant=actor and state in ('pending','approved');
    return 'ok';
  end if;
  if p_action in ('accept','decline') and req.state is distinct from 'pending' then return 'stale'; end if;
  if p_action='decline' then
    update public.room_join_requests set state='declined',changed_at=now() where room_id=p_room and applicant=person;
    return 'ok';
  end if;
  if (select count(*) from public.room_members where room_id=p_room and status='active')>=rm.capacity then return 'full'; end if;
  if p_action='request' then
    if req.state in ('approved','pending') then return 'stale'; end if;
    if req.changed_at>now()-interval '1 hour' then return 'wait'; end if;
    insert into public.room_join_requests(room_id,applicant) values(p_room,actor)
      on conflict(room_id,applicant) do update set state='pending',changed_at=now();
    return 'ok';
  end if;
  if p_action='accept' and trim(rm.rules_text)<>'' then
    update public.room_join_requests set state='approved',changed_at=now() where room_id=p_room and applicant=person;
    return 'ok';
  end if;
  if p_action='finish' and (req.state is distinct from 'approved' or p_version is distinct from rm.rules_version) then return 'stale'; end if;
  insert into public.room_members(room_id,user_id,role,status,accepted_rules_version)
    values(p_room,person,'member','active',rm.rules_version)
    on conflict(room_id,user_id) do update set role='member',status='active',accepted_rules_version=rm.rules_version,
      joined_at=now(),last_seen_at=now(),removed_at=null,removed_by=null;
  insert into public.room_audit(room_id,actor_id,target_user_id,action) values(p_room,actor,person,'join_room');
  return 'ok';
end $$;
revoke all on function public.room_directory(uuid),public.room_application(uuid,text,uuid,integer) from public,anon;
grant execute on function public.room_directory(uuid),public.room_application(uuid,text,uuid,integer) to authenticated;
