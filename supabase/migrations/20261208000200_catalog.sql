create table public.tracks (
  id uuid primary key default gen_random_uuid(), slug text unique not null, title text not null,
  description text not null, current_release_id uuid
);
create table public.skills (
  id uuid primary key default gen_random_uuid(), slug text unique not null, title text not null,
  description text not null, exercise text not null
);
create table public.roadmap_releases (
  id uuid primary key default gen_random_uuid(), track_id uuid not null references public.tracks,
  version integer not null check (version > 0), state text not null default 'draft' check (state in ('draft','published')),
  published_at timestamptz, unique(track_id,version), unique(track_id,id),
  check ((state='published') = (published_at is not null))
);
alter table public.tracks add foreign key (id,current_release_id) references public.roadmap_releases(track_id,id);
create table public.official_nodes (
  id uuid primary key default gen_random_uuid(), release_id uuid not null references public.roadmap_releases,
  skill_id uuid not null references public.skills, required boolean not null default true,
  pos_x real not null, pos_y real not null, sort_order integer not null,
  unique(release_id,id), unique(release_id,skill_id)
);
create index official_nodes_skill on public.official_nodes(skill_id);
create table public.official_edges (
  id uuid primary key default gen_random_uuid(), release_id uuid not null references public.roadmap_releases,
  source_id uuid not null, target_id uuid not null, check(source_id<>target_id),
  foreign key(release_id,source_id) references public.official_nodes(release_id,id),
  foreign key(release_id,target_id) references public.official_nodes(release_id,id),
  unique(release_id,source_id,target_id)
);
create table public.resources (
  id uuid primary key default gen_random_uuid(), youtube_id text unique not null check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null, channel_name text not null, language text not null check (language='ar'),
  state text not null check (state in ('draft','reviewed','published','disabled'))
);
create table public.skill_resources (
  skill_id uuid not null references public.skills, resource_id uuid not null references public.resources,
  sort_order int not null default 0, primary key(skill_id,resource_id), unique(skill_id,sort_order)
);
-- Each child policy follows a single read direction to avoid recursive evaluation.
alter table public.tracks enable row level security;
alter table public.skills enable row level security;
alter table public.roadmap_releases enable row level security;
alter table public.official_nodes enable row level security;
alter table public.official_edges enable row level security;
alter table public.resources enable row level security;
alter table public.skill_resources enable row level security;
revoke all on public.tracks, public.skills, public.roadmap_releases, public.official_nodes, public.official_edges,
  public.resources, public.skill_resources from public, anon, authenticated;
grant select on public.tracks, public.skills, public.roadmap_releases, public.official_nodes, public.official_edges,
  public.resources, public.skill_resources to authenticated;
create policy published_release on public.roadmap_releases for select to authenticated using(state='published');
create policy published_track on public.tracks for select to authenticated using(
  exists(select 1 from public.roadmap_releases r where r.id=current_release_id)
);
create policy published_nodes on public.official_nodes for select to authenticated using(
  exists(select 1 from public.roadmap_releases r where r.id=release_id)
);
create policy published_edges on public.official_edges for select to authenticated using(
  exists(select 1 from public.roadmap_releases r where r.id=release_id)
);
create policy published_skills on public.skills for select to authenticated using(
  exists(select 1 from public.official_nodes n where n.skill_id=skills.id)
);
create policy linked_resources on public.skill_resources for select to authenticated using(
  exists(select 1 from public.official_nodes n where n.skill_id=skill_resources.skill_id)
  and exists(select 1 from public.resources r where r.id=skill_resources.resource_id)
);
-- A resource must belong to a published skill, even if a curator marked it published early.
create function public.visible_resource(p_id uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.skill_resources sr join public.official_nodes n using(skill_id)
    join public.roadmap_releases r on r.id=n.release_id
    join public.resources video on video.id=sr.resource_id
    where sr.resource_id=p_id and r.state='published' and video.state='published')
$$;
revoke all on function public.visible_resource(uuid) from public,anon;
grant execute on function public.visible_resource(uuid) to authenticated;
create policy published_resources on public.resources for select to authenticated using(state='published' and public.visible_resource(id));

create function public.guard_graph_edit() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op <> 'INSERT' then
    perform 1 from public.roadmap_releases where id=old.release_id and state='draft' for update;
    if not found then raise exception 'Published graph is immutable'; end if;
  end if;
  if tg_op <> 'DELETE' then
    perform 1 from public.roadmap_releases where id=new.release_id and state='draft' for update;
    if not found then raise exception 'Published graph is immutable'; end if;
    return new;
  end if;
  return old;
end $$;
create trigger editable_nodes before insert or update or delete on public.official_nodes for each row execute function public.guard_graph_edit();
create trigger editable_edges before insert or update or delete on public.official_edges for each row execute function public.guard_graph_edit();
create function public.guard_published_release() returns trigger language plpgsql set search_path='' as $$
begin
  if old.state='published' then raise exception 'Published release is immutable'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger immutable_release before update or delete on public.roadmap_releases for each row execute function public.guard_published_release();

-- A migration operator publishes the initial release. Learner roles cannot execute this command.
create function public.publish_release(p_release uuid) returns void language plpgsql set search_path='' as $$
declare track uuid;
begin
  select track_id into strict track from public.roadmap_releases where id=p_release;
  perform 1 from public.tracks where id=track for update;
  perform 1 from public.roadmap_releases where id=p_release and state='draft' for update;
  if not found then raise exception 'Expected a draft release'; end if;
  if not exists (select 1 from public.official_nodes where release_id=p_release) then raise exception 'Empty graph'; end if;
  if exists(select 1 from public.official_nodes n where n.release_id=p_release and not exists(
    select 1 from public.skill_resources sr join public.resources r on sr.resource_id=r.id
    where sr.skill_id=n.skill_id and r.state='published')) then raise exception 'Missing Arabic resource'; end if;
  if exists(with recursive reachable(a,b) as (
    select source_id,target_id from public.official_edges where release_id=p_release
    union select path.a,e.target_id from reachable path join public.official_edges e
      on e.source_id=path.b and e.release_id=p_release
  ) select 1 from reachable where a=b) then raise exception 'Cyclic graph'; end if;
  update public.roadmap_releases set state='published',published_at=now() where id=p_release;
  update public.tracks set current_release_id=p_release where id=track;
end $$;
revoke all on function public.publish_release(uuid), public.guard_graph_edit(), public.guard_published_release() from public,anon,authenticated;
