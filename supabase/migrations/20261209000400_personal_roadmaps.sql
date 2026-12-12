-- Phase 4A: Private Personal Roadmaps ("My Roadmap"), notes, private resources, and custom progress.

create table public.personal_roadmaps (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  track_id uuid not null references public.tracks(id),
  source_release_id uuid not null references public.roadmap_releases(id),
  source_version integer not null check (source_version >= 1),
  title text not null check (length(trim(title)) between 1 and 120),
  revision integer not null default 1 check (revision >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, request_id),
  unique (id, owner_id)
);

create index personal_roadmaps_owner_idx
  on public.personal_roadmaps (owner_id, created_at desc);

create table public.personal_nodes (
  id uuid primary key default gen_random_uuid(),
  roadmap_id uuid not null,
  owner_id uuid not null,
  origin_node_id uuid references public.official_nodes(id) on delete set null,
  skill_id uuid references public.skills(id),
  module_id uuid references public.release_modules(id) on delete set null,
  is_custom boolean not null default false,
  title_override text check (title_override is null or length(trim(title_override)) between 1 and 120),
  description_override text check (description_override is null or length(description_override) <= 4000),
  required boolean not null default true,
  hidden boolean not null default false,
  sort_order integer not null default 0,
  pos_x integer not null default 0,
  pos_y integer not null default 0,
  custom_state text not null default 'not_started' check (custom_state in ('not_started', 'in_progress', 'completed')),
  custom_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, roadmap_id, owner_id),
  foreign key (roadmap_id, owner_id)
    references public.personal_roadmaps(id, owner_id) on delete cascade,
  check (
    (is_custom = true and skill_id is null and origin_node_id is null and title_override is not null and length(trim(title_override)) >= 1)
    or
    (is_custom = false and skill_id is not null)
  ),
  check ((custom_state = 'completed') = (custom_completed_at is not null))
);

create unique index personal_nodes_unique_origin_idx
  on public.personal_nodes (roadmap_id, origin_node_id)
  where origin_node_id is not null;

create index personal_nodes_roadmap_order_idx
  on public.personal_nodes (roadmap_id, sort_order);

create table public.personal_edges (
  id uuid primary key default gen_random_uuid(),
  roadmap_id uuid not null,
  owner_id uuid not null,
  source_node_id uuid not null,
  target_node_id uuid not null,
  unique (roadmap_id, source_node_id, target_node_id),
  check (source_node_id <> target_node_id),
  foreign key (roadmap_id, owner_id)
    references public.personal_roadmaps(id, owner_id) on delete cascade,
  foreign key (source_node_id, roadmap_id, owner_id)
    references public.personal_nodes(id, roadmap_id, owner_id) on delete cascade,
  foreign key (target_node_id, roadmap_id, owner_id)
    references public.personal_nodes(id, roadmap_id, owner_id) on delete cascade
);

create table public.personal_node_resources (
  id uuid primary key default gen_random_uuid(),
  roadmap_id uuid not null,
  node_id uuid not null,
  owner_id uuid not null,
  title text not null check (length(trim(title)) between 1 and 160),
  youtube_id text not null check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  source_url text not null default '',
  channel_name text not null default '',
  language text not null default 'en' check (language in ('ar', 'en')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (node_id, youtube_id),
  foreign key (node_id, roadmap_id, owner_id)
    references public.personal_nodes(id, roadmap_id, owner_id) on delete cascade
);

create table public.personal_node_notes (
  node_id uuid primary key,
  roadmap_id uuid not null,
  owner_id uuid not null,
  body text not null check (length(body) <= 10000),
  updated_at timestamptz not null default now(),
  foreign key (node_id, roadmap_id, owner_id)
    references public.personal_nodes(id, roadmap_id, owner_id) on delete cascade
);

-- Strict owner-only RLS; no staff override so curators/admins cannot inspect learner notes.
alter table public.personal_roadmaps enable row level security;
alter table public.personal_nodes enable row level security;
alter table public.personal_edges enable row level security;
alter table public.personal_node_resources enable row level security;
alter table public.personal_node_notes enable row level security;

revoke all on
  public.personal_roadmaps,
  public.personal_nodes,
  public.personal_edges,
  public.personal_node_resources,
  public.personal_node_notes
from public, anon, authenticated;

grant select on
  public.personal_roadmaps,
  public.personal_nodes,
  public.personal_edges,
  public.personal_node_resources,
  public.personal_node_notes
to authenticated;

create policy own_personal_roadmaps on public.personal_roadmaps
  for select to authenticated using (owner_id = (select auth.uid()));
create policy own_personal_nodes on public.personal_nodes
  for select to authenticated using (owner_id = (select auth.uid()));
create policy own_personal_edges on public.personal_edges
  for select to authenticated using (owner_id = (select auth.uid()));
create policy own_personal_resources on public.personal_node_resources
  for select to authenticated using (owner_id = (select auth.uid()));
create policy own_personal_notes on public.personal_node_notes
  for select to authenticated using (owner_id = (select auth.uid()));

-- Atomic, retry-safe fork from an explicitly published release.
create function public.fork_roadmap(
  p_request uuid,
  p_release uuid,
  p_title text default null
) returns public.personal_roadmaps
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  existing public.personal_roadmaps;
  rel public.roadmap_releases;
  tr public.tracks;
  final_title text;
  created_map public.personal_roadmaps;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_request is null or p_release is null then
    raise exception 'Invalid request' using errcode = '22023';
  end if;

  perform 1 from public.profiles where id = actor for update;
  if not found then
    raise exception 'Profile unavailable' using errcode = 'PT404';
  end if;

  select * into existing
  from public.personal_roadmaps
  where owner_id = actor and request_id = p_request;

  if found then
    if existing.source_release_id <> p_release then
      raise exception 'Idempotency key conflict' using errcode = 'PT409';
    end if;
    return existing;
  end if;

  select * into rel
  from public.roadmap_releases
  where id = p_release and state = 'published';

  if not found then
    raise exception 'Release unavailable' using errcode = 'PT404';
  end if;

  select * into strict tr from public.tracks where id = rel.track_id;
  final_title := coalesce(
    nullif(left(trim(coalesce(p_title, '')), 120), ''),
    coalesce(nullif(trim(tr.title_en), ''), nullif(trim(tr.title), ''), 'My Roadmap')
  );

  insert into public.personal_roadmaps(
    owner_id, request_id, track_id, source_release_id, source_version, title
  )
  values (
    actor, p_request, tr.id, rel.id, rel.version, final_title
  )
  returning * into created_map;

  insert into public.personal_nodes(
    roadmap_id, owner_id, origin_node_id, skill_id, module_id,
    is_custom, required, hidden, sort_order, pos_x, pos_y
  )
  select
    created_map.id, actor, n.id, n.skill_id, n.module_id,
    false, n.required, false, n.sort_order, n.pos_x, n.pos_y
  from public.official_nodes n
  where n.release_id = rel.id
  order by n.sort_order;

  insert into public.personal_edges(
    roadmap_id, owner_id, source_node_id, target_node_id
  )
  select
    created_map.id, actor, src.id, tgt.id
  from public.official_edges e
  join public.personal_nodes src
    on src.roadmap_id = created_map.id and src.origin_node_id = e.source_id
  join public.personal_nodes tgt
    on tgt.roadmap_id = created_map.id and tgt.origin_node_id = e.target_id
  where e.release_id = rel.id;

  return created_map;
end $$;

create function public.save_personal_roadmap(
  p_roadmap uuid,
  p_expected_revision integer,
  p_payload jsonb
) returns public.personal_roadmaps
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  roadmap public.personal_roadmaps;
  new_title text;
  copied_count integer;
  retained_copied_count integer;
  node_item jsonb;
  raw_id text;
  raw_temp text;
  parsed_id uuid;
  resolved_id uuid;
  v_is_custom boolean;
  v_title_override text;
  v_desc_override text;
  v_required boolean;
  v_hidden boolean;
  v_sort_order integer;
  v_pos_x integer;
  v_pos_y integer;
  v_module_id uuid;
  existing_node public.personal_nodes;
  edge_item jsonb;
  src_ref text;
  tgt_ref text;
  src_uuid uuid;
  tgt_uuid uuid;
  bad_edge_count integer;
  dup_edge_count integer;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid payload' using errcode = '22023';
  end if;

  select * into roadmap
  from public.personal_roadmaps
  where id = p_roadmap and owner_id = actor
  for update;

  if not found then
    raise exception 'Personal roadmap unavailable' using errcode = 'PT404';
  end if;

  if roadmap.revision <> p_expected_revision then
    raise exception 'Personal roadmap changed; reload latest' using errcode = 'PT409';
  end if;

  if p_payload ? 'title' then
    new_title := trim(coalesce(p_payload->>'title', ''));
    if length(new_title) < 1 or length(new_title) > 120 then
      raise exception 'Title must be 1..120 characters' using errcode = 'PT422';
    end if;
  else
    new_title := roadmap.title;
  end if;

  if not (p_payload ? 'nodes') or jsonb_typeof(p_payload->'nodes') <> 'array' then
    raise exception 'Nodes array required' using errcode = '22023';
  end if;
  if not (p_payload ? 'edges') or jsonb_typeof(p_payload->'edges') <> 'array' then
    raise exception 'Edges array required' using errcode = '22023';
  end if;

  create temp table if not exists _pr_refs (
    ref_key text primary key,
    node_id uuid not null
  ) on commit drop;
  truncate table _pr_refs;

  select count(*) into copied_count
  from public.personal_nodes
  where roadmap_id = roadmap.id and is_custom = false;

  retained_copied_count := 0;

  for node_item in select value from jsonb_array_elements(p_payload->'nodes')
  loop
    raw_id := nullif(trim(coalesce(node_item->>'id', '')), '');
    raw_temp := nullif(trim(coalesce(node_item->>'tempKey', '')), '');
    v_is_custom := coalesce((node_item->>'is_custom')::boolean, false);
    v_title_override := case
      when node_item ? 'title_override' and node_item->>'title_override' is not null
        then nullif(trim(node_item->>'title_override'), '')
      else null
    end;
    v_desc_override := case
      when node_item ? 'description_override' and node_item->>'description_override' is not null
        then nullif(node_item->>'description_override', '')
      else null
    end;
    v_required := coalesce((node_item->>'required')::boolean, true);
    v_hidden := coalesce((node_item->>'hidden')::boolean, false);
    v_sort_order := coalesce((node_item->>'sort_order')::integer, 0);
    v_pos_x := coalesce((node_item->>'pos_x')::integer, 0);
    v_pos_y := coalesce((node_item->>'pos_y')::integer, 0);
    v_module_id := null;

    if node_item ? 'module_id' and nullif(trim(coalesce(node_item->>'module_id', '')), '') is not null then
      begin
        v_module_id := (node_item->>'module_id')::uuid;
      exception when invalid_text_representation then
        raise exception 'Invalid module id' using errcode = 'PT422';
      end;
      if not exists (
        select 1 from public.release_modules m
        where m.id = v_module_id and m.release_id = roadmap.source_release_id
      ) then
        raise exception 'Module does not belong to source release' using errcode = 'PT422';
      end if;
    end if;

    if v_title_override is not null and length(trim(v_title_override)) > 120 then
      raise exception 'Step title exceeds 120 characters' using errcode = 'PT422';
    end if;
    if v_desc_override is not null and length(v_desc_override) > 4000 then
      raise exception 'Step description exceeds 4000 characters' using errcode = 'PT422';
    end if;

    if raw_id is not null then
      begin
        parsed_id := raw_id::uuid;
      exception when invalid_text_representation then
        raise exception 'Invalid node id' using errcode = 'PT422';
      end;

      select * into existing_node
      from public.personal_nodes
      where id = parsed_id and roadmap_id = roadmap.id and owner_id = actor
      for update;

      if not found then
        raise exception 'Cross-map or unknown node endpoint' using errcode = 'PT422';
      end if;

      if existing_node.is_custom = false then
        retained_copied_count := retained_copied_count + 1;
        update public.personal_nodes
        set
          title_override = v_title_override,
          description_override = v_desc_override,
          required = v_required,
          hidden = v_hidden,
          sort_order = v_sort_order,
          pos_x = v_pos_x,
          pos_y = v_pos_y,
          updated_at = now()
        where id = existing_node.id;
      else
        if v_title_override is null or length(trim(v_title_override)) = 0 then
          raise exception 'Custom steps require a title' using errcode = 'PT422';
        end if;
        update public.personal_nodes
        set
          module_id = v_module_id,
          title_override = trim(v_title_override),
          description_override = v_desc_override,
          required = v_required,
          hidden = v_hidden,
          sort_order = v_sort_order,
          pos_x = v_pos_x,
          pos_y = v_pos_y,
          updated_at = now()
        where id = existing_node.id;
      end if;

      resolved_id := existing_node.id;
      insert into _pr_refs(ref_key, node_id) values (resolved_id::text, resolved_id);
      if raw_temp is not null and raw_temp <> resolved_id::text then
        insert into _pr_refs(ref_key, node_id) values (raw_temp, resolved_id);
      end if;
    else
      if not v_is_custom then
        raise exception 'New personal steps must be marked custom' using errcode = 'PT422';
      end if;
      if v_title_override is null or length(trim(v_title_override)) = 0 then
        raise exception 'Custom steps require a title' using errcode = 'PT422';
      end if;
      if raw_temp is null then
        raise exception 'New custom steps require tempKey' using errcode = '22023';
      end if;

      insert into public.personal_nodes(
        roadmap_id, owner_id, origin_node_id, skill_id, module_id,
        is_custom, title_override, description_override,
        required, hidden, sort_order, pos_x, pos_y
      )
      values (
        roadmap.id, actor, null, null, v_module_id,
        true, trim(v_title_override), coalesce(v_desc_override, ''),
        v_required, v_hidden, v_sort_order, v_pos_x, v_pos_y
      )
      returning id into resolved_id;

      insert into _pr_refs(ref_key, node_id) values (raw_temp, resolved_id);
    end if;
  end loop;

  if retained_copied_count <> copied_count then
    raise exception 'Copied official steps can be hidden but not deleted' using errcode = 'PT422';
  end if;

  -- Delete removed custom nodes that were omitted from the submitted node list.
  delete from public.personal_nodes pn
  where pn.roadmap_id = roadmap.id
    and pn.owner_id = actor
    and pn.is_custom = true
    and pn.id not in (select r.node_id from _pr_refs r);

  -- Replace edges using resolved references and verify integrity.
  create temp table if not exists _pr_edges (
    source_id uuid not null,
    target_id uuid not null
  ) on commit drop;
  truncate table _pr_edges;

  for edge_item in select value from jsonb_array_elements(p_payload->'edges')
  loop
    src_ref := nullif(trim(coalesce(edge_item->>'sourceRef', edge_item->>'source_node_id', '')), '');
    tgt_ref := nullif(trim(coalesce(edge_item->>'targetRef', edge_item->>'target_node_id', '')), '');
    if src_ref is null or tgt_ref is null then
      raise exception 'Invalid edge endpoint reference' using errcode = 'PT422';
    end if;

    select node_id into src_uuid from _pr_refs where ref_key = src_ref;
    select node_id into tgt_uuid from _pr_refs where ref_key = tgt_ref;
    if src_uuid is null or tgt_uuid is null then
      raise exception 'Edge references node outside this personal map' using errcode = 'PT422';
    end if;
    if src_uuid = tgt_uuid then
      raise exception 'A step cannot depend on itself' using errcode = 'PT422';
    end if;

    insert into _pr_edges(source_id, target_id) values (src_uuid, tgt_uuid);
  end loop;

  select count(*) into dup_edge_count
  from (
    select source_id, target_id
    from _pr_edges
    group by source_id, target_id
    having count(*) > 1
  ) dup;

  if dup_edge_count > 0 then
    raise exception 'Duplicate prerequisite edge' using errcode = 'PT422';
  end if;

  select count(*) into bad_edge_count
  from _pr_edges e
  where not exists (
    select 1 from public.personal_nodes n
    where n.id = e.source_id and n.roadmap_id = roadmap.id and n.owner_id = actor
  ) or not exists (
    select 1 from public.personal_nodes n
    where n.id = e.target_id and n.roadmap_id = roadmap.id and n.owner_id = actor
  );

  if bad_edge_count > 0 then
    raise exception 'Cross-map prerequisite edge rejected' using errcode = 'PT422';
  end if;

  if exists (
    with recursive reach(a, b) as (
      select source_id, target_id from _pr_edges
      union
      select r.a, e.target_id from reach r join _pr_edges e on e.source_id = r.b
    )
    select 1 from reach where a = b
  ) then
    raise exception 'Cyclic prerequisite graph is not allowed' using errcode = 'PT422';
  end if;

  delete from public.personal_edges where roadmap_id = roadmap.id and owner_id = actor;
  insert into public.personal_edges(roadmap_id, owner_id, source_node_id, target_node_id)
  select roadmap.id, actor, source_id, target_id from _pr_edges;

  update public.personal_roadmaps
  set
    title = new_title,
    revision = roadmap.revision + 1,
    updated_at = now()
  where id = roadmap.id
  returning * into roadmap;

  return roadmap;
end $$;

create function public.add_personal_node_resource(
  p_roadmap uuid,
  p_node uuid,
  p_expected_revision integer,
  p_title text,
  p_youtube_id text,
  p_source_url text,
  p_channel_name text default '',
  p_language text default 'en'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  roadmap public.personal_roadmaps;
  clean_title text := trim(coalesce(p_title, ''));
  clean_channel text := left(trim(coalesce(p_channel_name, '')), 120);
  clean_lang text := case when p_language = 'ar' then 'ar' else 'en' end;
  next_order integer;
  saved public.personal_node_resources;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if length(clean_title) < 1 or length(clean_title) > 160 then
    raise exception 'Resource title must be 1..160 characters' using errcode = 'PT422';
  end if;
  if coalesce(p_youtube_id, '') !~ '^[A-Za-z0-9_-]{11}$' then
    raise exception 'Invalid YouTube video ID' using errcode = 'PT422';
  end if;

  select * into roadmap
  from public.personal_roadmaps
  where id = p_roadmap and owner_id = actor
  for update;

  if not found then
    raise exception 'Personal roadmap unavailable' using errcode = 'PT404';
  end if;

  if roadmap.revision <> p_expected_revision then
    raise exception 'Personal roadmap changed; reload latest' using errcode = 'PT409';
  end if;

  if not exists (
    select 1 from public.personal_nodes
    where id = p_node and roadmap_id = roadmap.id and owner_id = actor
  ) then
    raise exception 'Personal step unavailable' using errcode = 'PT404';
  end if;

  select coalesce(max(sort_order), -1) + 1 into next_order
  from public.personal_node_resources
  where node_id = p_node;

  insert into public.personal_node_resources(
    roadmap_id, node_id, owner_id, title, youtube_id, source_url, channel_name, language, sort_order
  )
  values (
    roadmap.id,
    p_node,
    actor,
    clean_title,
    p_youtube_id,
    coalesce(nullif(trim(coalesce(p_source_url, '')), ''), 'https://www.youtube.com/watch?v=' || p_youtube_id),
    clean_channel,
    clean_lang,
    next_order
  )
  on conflict (node_id, youtube_id) do update
    set title = excluded.title,
        source_url = excluded.source_url,
        channel_name = excluded.channel_name,
        language = excluded.language
  returning * into saved;

  update public.personal_roadmaps
  set revision = roadmap.revision + 1, updated_at = now()
  where id = roadmap.id
  returning * into roadmap;

  return jsonb_build_object(
    'revision', roadmap.revision,
    'resource', to_jsonb(saved)
  );
end $$;

create function public.remove_personal_node_resource(
  p_roadmap uuid,
  p_resource uuid,
  p_expected_revision integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  roadmap public.personal_roadmaps;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into roadmap
  from public.personal_roadmaps
  where id = p_roadmap and owner_id = actor
  for update;

  if not found then
    raise exception 'Personal roadmap unavailable' using errcode = 'PT404';
  end if;

  if roadmap.revision <> p_expected_revision then
    raise exception 'Personal roadmap changed; reload latest' using errcode = 'PT409';
  end if;

  delete from public.personal_node_resources
  where id = p_resource and roadmap_id = roadmap.id and owner_id = actor;

  if not found then
    raise exception 'Resource unavailable' using errcode = 'PT404';
  end if;

  update public.personal_roadmaps
  set revision = roadmap.revision + 1, updated_at = now()
  where id = roadmap.id
  returning * into roadmap;

  return jsonb_build_object('revision', roadmap.revision, 'removedId', p_resource);
end $$;

create function public.save_personal_node_note(
  p_roadmap uuid,
  p_node uuid,
  p_body text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  raw_body text := coalesce(p_body, '');
  saved public.personal_node_notes;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if length(raw_body) > 10000 then
    raise exception 'Note must be at most 10000 characters' using errcode = 'PT422';
  end if;

  if not exists (
    select 1 from public.personal_nodes
    where id = p_node and roadmap_id = p_roadmap and owner_id = actor
  ) then
    raise exception 'Personal step unavailable' using errcode = 'PT404';
  end if;

  if length(trim(raw_body)) = 0 then
    delete from public.personal_node_notes
    where node_id = p_node and roadmap_id = p_roadmap and owner_id = actor;
    return jsonb_build_object('nodeId', p_node, 'body', '', 'updatedAt', now());
  end if;

  insert into public.personal_node_notes(node_id, roadmap_id, owner_id, body, updated_at)
  values (p_node, p_roadmap, actor, raw_body, now())
  on conflict (node_id) do update
    set body = excluded.body, updated_at = now()
  returning * into saved;

  return jsonb_build_object(
    'nodeId', saved.node_id,
    'body', saved.body,
    'updatedAt', saved.updated_at
  );
end $$;

create function public.set_personal_node_progress(
  p_roadmap uuid,
  p_node uuid,
  p_state text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  node_rec public.personal_nodes;
  canonical public.skill_progress;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_state not in ('not_started', 'in_progress', 'completed') then
    raise exception 'Invalid state' using errcode = '22023';
  end if;

  select * into node_rec
  from public.personal_nodes
  where id = p_node and roadmap_id = p_roadmap and owner_id = actor
  for update;

  if not found then
    raise exception 'Personal step unavailable' using errcode = 'PT404';
  end if;

  if node_rec.is_custom = false then
    canonical := public.set_skill_progress(node_rec.skill_id, p_state);
    return jsonb_build_object(
      'nodeId', node_rec.id,
      'isCustom', false,
      'skillId', node_rec.skill_id,
      'state', canonical.state,
      'updatedAt', canonical.updated_at
    );
  end if;

  update public.personal_nodes
  set
    custom_state = p_state,
    custom_completed_at = case when p_state = 'completed' then coalesce(node_rec.custom_completed_at, now()) else null end,
    updated_at = now()
  where id = node_rec.id
  returning * into node_rec;

  return jsonb_build_object(
    'nodeId', node_rec.id,
    'isCustom', true,
    'skillId', null,
    'state', node_rec.custom_state,
    'updatedAt', node_rec.updated_at
  );
end $$;

revoke all on function
  public.fork_roadmap(uuid, uuid, text),
  public.save_personal_roadmap(uuid, integer, jsonb),
  public.add_personal_node_resource(uuid, uuid, integer, text, text, text, text, text),
  public.remove_personal_node_resource(uuid, uuid, integer),
  public.save_personal_node_note(uuid, uuid, text),
  public.set_personal_node_progress(uuid, uuid, text)
from public, anon;

grant execute on function
  public.fork_roadmap(uuid, uuid, text),
  public.save_personal_roadmap(uuid, integer, jsonb),
  public.add_personal_node_resource(uuid, uuid, integer, text, text, text, text, text),
  public.remove_personal_node_resource(uuid, uuid, integer),
  public.save_personal_node_note(uuid, uuid, text),
  public.set_personal_node_progress(uuid, uuid, text)
to authenticated;
