-- Phase 3: Staff roles, editorial audit, release-scoped bilingual curriculum, validation, and atomic publishing.

-- 1. Platform roles and editorial audit
create table public.platform_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('curator', 'admin')),
  granted_at timestamptz not null default now(),
  granted_by uuid references public.profiles(id) on delete set null,
  primary key (user_id, role)
);

alter table public.platform_roles enable row level security;
revoke all on public.platform_roles from public, anon, authenticated;
grant select on public.platform_roles to authenticated;
create policy read_own_roles on public.platform_roles
  for select to authenticated
  using (user_id = (select auth.uid()));

create function public.has_role(p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.platform_roles
    where user_id = (select auth.uid()) and role = p_role
  )
$$;

create function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.platform_roles
    where user_id = (select auth.uid()) and role in ('curator', 'admin')
  )
$$;

revoke all on function public.has_role(text), public.is_staff() from public, anon;
grant execute on function public.has_role(text), public.is_staff() to authenticated;

create table public.editorial_audit (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  track_id uuid references public.tracks(id) on delete set null,
  release_id uuid references public.roadmap_releases(id) on delete set null,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.editorial_audit enable row level security;
revoke all on public.editorial_audit from public, anon, authenticated;
grant select on public.editorial_audit to authenticated;
create policy staff_read_audit on public.editorial_audit
  for select to authenticated
  using (public.is_staff());

-- 2. Bilingual tracks & release workflow metadata
alter table public.tracks
  add column title_en text not null default '',
  add column description_en text not null default '';

update public.tracks
set
  title_en = 'Data Engineering',
  description_en = 'Build your first repeatable Python and SQLite orders pipeline from raw CSV to verified SQL reports.'
where slug = 'data-engineering';

do $$
declare c record;
begin
  for c in
    select conname
    from pg_catalog.pg_constraint
    where conrelid = 'public.roadmap_releases'::regclass
      and contype = 'c'
      and pg_catalog.pg_get_constraintdef(oid) like '%state%'
      and pg_catalog.pg_get_constraintdef(oid) like '%draft%'
  loop
    execute format('alter table public.roadmap_releases drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.roadmap_releases
  add constraint roadmap_releases_state_check check (state in ('draft', 'in_review', 'published')),
  add column revision integer not null default 1,
  add column created_by uuid references public.profiles(id) on delete set null,
  add column submitted_by uuid references public.profiles(id) on delete set null,
  add column submitted_at timestamptz,
  add column published_by uuid references public.profiles(id) on delete set null,
  add column source_release_id uuid references public.roadmap_releases(id) on delete set null,
  add column summary_en text not null default '',
  add column summary_ar text not null default '',
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now();

create or replace function public.guard_graph_edit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then
    perform 1 from public.roadmap_releases where id = old.release_id and state in ('draft', 'in_review') for update;
    if not found then raise exception 'Published graph is immutable'; end if;
  end if;
  if tg_op <> 'DELETE' then
    perform 1 from public.roadmap_releases where id = new.release_id and state in ('draft', 'in_review') for update;
    if not found then raise exception 'Published graph is immutable'; end if;
    return new;
  end if;
  return old;
end $$;
revoke all on function public.guard_graph_edit() from public, anon, authenticated;

-- 3. Release-scoped modules, bilingual nodes, enhanced resources, and node-resource links
create table public.release_modules (
  id uuid primary key default gen_random_uuid(),
  release_id uuid not null references public.roadmap_releases(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  title_en text not null default '',
  title_ar text not null default '',
  summary_en text not null default '',
  summary_ar text not null default '',
  sort_order integer not null default 0,
  unique (release_id, id),
  unique (release_id, slug)
);

create trigger editable_modules
  before insert or update or delete on public.release_modules
  for each row execute function public.guard_graph_edit();

alter table public.official_nodes
  add column module_id uuid,
  add column title_en text not null default '',
  add column title_ar text not null default '',
  add column description_en text not null default '',
  add column description_ar text not null default '',
  add column outcome_en text not null default '',
  add column outcome_ar text not null default '',
  add column exercise_en text not null default '',
  add column exercise_ar text not null default '',
  add column answer_check_en text not null default '',
  add column answer_check_ar text not null default '',
  add column is_capstone boolean not null default false,
  add column dataset_downloadable boolean not null default false;

alter table public.official_nodes
  add constraint official_nodes_module_fk
  foreign key (release_id, module_id)
  references public.release_modules(release_id, id) on delete set null;

do $$
declare c record;
begin
  for c in
    select conname
    from pg_catalog.pg_constraint
    where conrelid = 'public.resources'::regclass
      and contype = 'c'
      and pg_catalog.pg_get_constraintdef(oid) like '%language%'
  loop
    execute format('alter table public.resources drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.resources
  add constraint resources_language_check check (language in ('ar', 'en')),
  add column source_url text not null default '',
  add column link_verified_at timestamptz,
  add column reviewed_at timestamptz,
  add column reviewed_by uuid references public.profiles(id) on delete set null;

update public.resources
set
  source_url = 'https://www.youtube.com/watch?v=' || youtube_id,
  link_verified_at = coalesce(link_verified_at, now())
where source_url = '';

create table public.official_node_resources (
  release_id uuid not null,
  node_id uuid not null,
  resource_id uuid not null references public.resources(id),
  role text not null default 'primary' check (role in ('primary', 'alternate')),
  label_override text,
  sort_order integer not null default 0,
  primary key (release_id, node_id, resource_id),
  foreign key (release_id, node_id) references public.official_nodes(release_id, id) on delete cascade
);

create trigger editable_node_resources
  before insert or update or delete on public.official_node_resources
  for each row execute function public.guard_graph_edit();

-- 4. Backfill existing Release 1 safely without altering learner progress
alter table public.release_modules disable trigger editable_modules;
alter table public.official_nodes disable trigger editable_nodes;
alter table public.official_node_resources disable trigger editable_node_resources;

do $$
declare
  rel record;
  mod_id uuid;
begin
  for rel in
    select distinct r.id
    from public.roadmap_releases r
    join public.official_nodes n on n.release_id = r.id
    where n.title_ar = ''
  loop
    insert into public.release_modules(release_id, slug, title_en, title_ar, summary_en, summary_ar, sort_order)
    values (
      rel.id,
      'databases-basics',
      'Relational Basics',
      'أساسيات قواعد البيانات',
      'Introduction to tables, inserting rows, and querying SQLite from Python.',
      'مقدمة إلى الجداول وإدخال الصفوف والاستعلام من SQLite عبر Python.',
      1
    )
    on conflict (release_id, slug) do nothing;

    select id into strict mod_id
    from public.release_modules
    where release_id = rel.id and slug = 'databases-basics';

    update public.official_nodes n
    set
      module_id = coalesce(n.module_id, mod_id),
      title_ar = s.title,
      description_ar = s.description,
      exercise_ar = s.exercise,
      title_en = case s.slug
        when 'relational-tables' then 'Understanding tables'
        when 'sql-insert' then 'Inserting records'
        when 'sql-select' then 'Retrieving data'
        else s.title
      end,
      description_en = case s.slug
        when 'relational-tables' then 'Learn how databases organize records into rows and fields into columns.'
        when 'sql-insert' then 'Use Python to add rows to a SQLite table and commit your changes.'
        when 'sql-select' then 'Write a query to retrieve records and read the results in Python.'
        else s.description
      end,
      outcome_en = case s.slug
        when 'relational-tables' then 'Distinguish tables, rows, columns, and column data types.'
        when 'sql-insert' then 'Insert rows safely using bound parameters and transactions.'
        when 'sql-select' then 'Retrieve ordered and filtered rows using SELECT queries.'
        else s.description
      end,
      outcome_ar = case s.slug
        when 'relational-tables' then 'التمييز بين الجداول والصفوف والأعمدة وأنواع الحقول.'
        when 'sql-insert' then 'إدخال الصفوف بأمان باستخدام المعاملات المرتبطة والمعاملات المالية.'
        when 'sql-select' then 'استرجاع الصفوف المرتبة والمصفاة عبر استعلامات SELECT.'
        else s.description
      end,
      exercise_en = case s.slug
        when 'relational-tables' then 'Design a table for books and choose a data type for each column.'
        when 'sql-insert' then 'Create a books table and insert three books using bound parameters.'
        when 'sql-select' then 'List your book titles, then retrieve one book by its ID.'
        else s.exercise
      end,
      answer_check_en = case s.slug
        when 'relational-tables' then 'Confirm your table includes a unique ID, title, and numeric/text column types.'
        when 'sql-insert' then 'Confirm COUNT(*) equals 3 after committing.'
        when 'sql-select' then 'Confirm SELECT returns all 3 titles and WHERE id = ? returns 1 book.'
        else 'Verify your output matches the exercise prompt.'
      end,
      answer_check_ar = case s.slug
        when 'relational-tables' then 'تأكّد أن جدولك يحتوي على معرّف فريد وعنوان وأنواع أعمدة واضحة.'
        when 'sql-insert' then 'تأكّد أن COUNT(*) يساوي 3 بعد تنفيذ commit.'
        when 'sql-select' then 'تأكّد أن SELECT يُعيد العناوين الثلاثة وWHERE id = ? يعيد كتاباً واحداً.'
        else 'تحقّق من مطابقة المخرجات للمطلوب في التمرين.'
      end
    from public.skills s
    where s.id = n.skill_id and n.release_id = rel.id and n.title_ar = '';

    insert into public.official_node_resources(release_id, node_id, resource_id, role, sort_order)
    select n.release_id, n.id, sr.resource_id,
      case when sr.sort_order = 0 then 'primary' else 'alternate' end,
      sr.sort_order
    from public.official_nodes n
    join public.skill_resources sr on sr.skill_id = n.skill_id
    where n.release_id = rel.id
    on conflict do nothing;
  end loop;
end $$;

alter table public.release_modules enable trigger editable_modules;
alter table public.official_nodes enable trigger editable_nodes;
alter table public.official_node_resources enable trigger editable_node_resources;

-- 5. RLS and visibility for new tables + staff draft visibility
alter table public.release_modules enable row level security;
alter table public.official_node_resources enable row level security;
revoke all on public.release_modules, public.official_node_resources from public, anon, authenticated;
grant select on public.release_modules, public.official_node_resources to anon, authenticated;

create or replace function public.visible_resource(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1
    from public.official_node_resources nr
    join public.roadmap_releases r on r.id = nr.release_id
    join public.resources video on video.id = nr.resource_id
    where nr.resource_id = p_id and r.state = 'published' and video.state = 'published'
  ) or exists(
    select 1
    from public.skill_resources sr
    join public.official_nodes n using (skill_id)
    join public.roadmap_releases r on r.id = n.release_id
    join public.resources video on video.id = sr.resource_id
    where sr.resource_id = p_id and r.state = 'published' and video.state = 'published'
  )
$$;
revoke all on function public.visible_resource(uuid) from public;
grant execute on function public.visible_resource(uuid) to anon, authenticated;

create policy published_release_modules on public.release_modules
  for select to anon, authenticated
  using (exists(select 1 from public.roadmap_releases r where r.id = release_id and r.state = 'published'));

create policy published_node_resources on public.official_node_resources
  for select to anon, authenticated
  using (
    exists(select 1 from public.roadmap_releases r where r.id = release_id and r.state = 'published')
    and exists(select 1 from public.resources res where res.id = resource_id and res.state = 'published')
  );

create policy staff_read_tracks on public.tracks
  for select to authenticated using (public.is_staff());
create policy staff_read_releases on public.roadmap_releases
  for select to authenticated using (public.is_staff());
create policy staff_read_modules on public.release_modules
  for select to authenticated using (public.is_staff());
create policy staff_read_nodes on public.official_nodes
  for select to authenticated using (public.is_staff());
create policy staff_read_edges on public.official_edges
  for select to authenticated using (public.is_staff());
create policy staff_read_skills on public.skills
  for select to authenticated using (public.is_staff());
create policy staff_read_resources on public.resources
  for select to authenticated using (public.is_staff());
create policy staff_read_node_resources on public.official_node_resources
  for select to authenticated using (public.is_staff());
create policy staff_read_skill_resources on public.skill_resources
  for select to authenticated using (public.is_staff());

-- 6. Validation & Editorial Workflow RPCs
create function public.validate_release(p_release uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  errors jsonb := '[]'::jsonb;
  node_count integer;
  edge_rec record;
  mod_rec record;
  node_rec record;
  usable_res_count integer;
  bad_res_count integer;
begin
  if not public.is_staff() then
    raise exception 'Editorial access required' using errcode = '42501';
  end if;

  if not exists (select 1 from public.roadmap_releases where id = p_release) then
    raise exception 'Release unavailable' using errcode = 'PT404';
  end if;

  select count(*) into node_count from public.official_nodes where release_id = p_release;
  if node_count = 0 then
    errors := errors || jsonb_build_array(jsonb_build_object(
      'code', 'empty_graph',
      'message', 'Release must contain at least one skill.'
    ));
  end if;

  for edge_rec in
    select source_id, target_id from public.official_edges
    where release_id = p_release and source_id = target_id
  loop
    errors := errors || jsonb_build_array(jsonb_build_object(
      'code', 'self_edge',
      'nodeId', edge_rec.source_id,
      'field', 'prerequisites',
      'message', 'A skill cannot list itself as a prerequisite.'
    ));
  end loop;

  if exists (
    with recursive reachable(a, b) as (
      select source_id, target_id from public.official_edges where release_id = p_release
      union
      select path.a, e.target_id
      from reachable path
      join public.official_edges e on e.source_id = path.b and e.release_id = p_release
    )
    select 1 from reachable where a = b
  ) then
    errors := errors || jsonb_build_array(jsonb_build_object(
      'code', 'cycle',
      'field', 'prerequisites',
      'message', 'Prerequisite graph contains a cycle.'
    ));
  end if;

  for mod_rec in
    select id, slug, title_en, title_ar
    from public.release_modules
    where release_id = p_release
  loop
    if length(trim(mod_rec.title_en)) = 0 then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'code', 'missing_module_title_en',
        'moduleId', mod_rec.id,
        'field', 'title_en',
        'message', 'Module "' || mod_rec.slug || '" needs an English title.'
      ));
    end if;
    if length(trim(mod_rec.title_ar)) = 0 then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'code', 'missing_module_title_ar',
        'moduleId', mod_rec.id,
        'field', 'title_ar',
        'message', 'Module "' || mod_rec.slug || '" needs an Arabic title.'
      ));
    end if;
  end loop;

  for node_rec in
    select n.*, s.slug as skill_slug
    from public.official_nodes n
    join public.skills s on s.id = n.skill_id
    where n.release_id = p_release
    order by n.sort_order
  loop
    if length(trim(node_rec.title_en)) = 0 then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'code', 'missing_title_en', 'nodeId', node_rec.id, 'skillSlug', node_rec.skill_slug,
        'field', 'title_en', 'message', 'Skill "' || node_rec.skill_slug || '" needs an English title.'
      ));
    end if;
    if length(trim(node_rec.title_ar)) = 0 then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'code', 'missing_title_ar', 'nodeId', node_rec.id, 'skillSlug', node_rec.skill_slug,
        'field', 'title_ar', 'message', 'Skill "' || node_rec.skill_slug || '" needs an Arabic title.'
      ));
    end if;
    if length(trim(node_rec.description_en)) = 0 then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'code', 'missing_description_en', 'nodeId', node_rec.id, 'skillSlug', node_rec.skill_slug,
        'field', 'description_en', 'message', 'Skill "' || node_rec.skill_slug || '" needs an English explanation.'
      ));
    end if;
    if length(trim(node_rec.description_ar)) = 0 then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'code', 'missing_description_ar', 'nodeId', node_rec.id, 'skillSlug', node_rec.skill_slug,
        'field', 'description_ar', 'message', 'Skill "' || node_rec.skill_slug || '" needs an Arabic explanation.'
      ));
    end if;
    if length(trim(node_rec.outcome_en)) = 0 then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'code', 'missing_outcome_en', 'nodeId', node_rec.id, 'skillSlug', node_rec.skill_slug,
        'field', 'outcome_en', 'message', 'Skill "' || node_rec.skill_slug || '" needs an English learning outcome.'
      ));
    end if;
    if length(trim(node_rec.outcome_ar)) = 0 then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'code', 'missing_outcome_ar', 'nodeId', node_rec.id, 'skillSlug', node_rec.skill_slug,
        'field', 'outcome_ar', 'message', 'Skill "' || node_rec.skill_slug || '" needs an Arabic learning outcome.'
      ));
    end if;

    if node_rec.required then
      if length(trim(node_rec.exercise_en)) = 0 then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'code', 'missing_exercise_en', 'nodeId', node_rec.id, 'skillSlug', node_rec.skill_slug,
          'field', 'exercise_en', 'message', 'Required skill "' || node_rec.skill_slug || '" needs an English exercise.'
        ));
      end if;
      if length(trim(node_rec.exercise_ar)) = 0 then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'code', 'missing_exercise_ar', 'nodeId', node_rec.id, 'skillSlug', node_rec.skill_slug,
          'field', 'exercise_ar', 'message', 'Required skill "' || node_rec.skill_slug || '" needs an Arabic exercise.'
        ));
      end if;
      if length(trim(node_rec.answer_check_en)) = 0 then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'code', 'missing_answer_check_en', 'nodeId', node_rec.id, 'skillSlug', node_rec.skill_slug,
          'field', 'answer_check_en', 'message', 'Required skill "' || node_rec.skill_slug || '" needs an English answer check.'
        ));
      end if;
      if length(trim(node_rec.answer_check_ar)) = 0 then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'code', 'missing_answer_check_ar', 'nodeId', node_rec.id, 'skillSlug', node_rec.skill_slug,
          'field', 'answer_check_ar', 'message', 'Required skill "' || node_rec.skill_slug || '" needs an Arabic answer check.'
        ));
      end if;

      select count(*) into usable_res_count
      from public.official_node_resources nr
      join public.resources r on r.id = nr.resource_id
      where nr.release_id = p_release
        and nr.node_id = node_rec.id
        and r.state in ('reviewed', 'published')
        and r.youtube_id ~ '^[A-Za-z0-9_-]{11}$'
        and length(trim(r.title)) > 0
        and length(trim(r.channel_name)) > 0;

      if usable_res_count = 0 then
        errors := errors || jsonb_build_array(jsonb_build_object(
          'code', 'missing_resource', 'nodeId', node_rec.id, 'skillSlug', node_rec.skill_slug,
          'field', 'resources', 'message', 'Required skill "' || node_rec.skill_slug || '" needs at least one verified resource.'
        ));
      end if;
    end if;

    select count(*) into bad_res_count
    from public.official_node_resources nr
    join public.resources r on r.id = nr.resource_id
    where nr.release_id = p_release
      and nr.node_id = node_rec.id
      and r.state in ('draft', 'disabled');

    if bad_res_count > 0 then
      errors := errors || jsonb_build_array(jsonb_build_object(
        'code', 'unusable_resource', 'nodeId', node_rec.id, 'skillSlug', node_rec.skill_slug,
        'field', 'resources', 'message', 'Skill "' || node_rec.skill_slug || '" links to a draft or disabled resource.'
      ));
    end if;
  end loop;

  return jsonb_build_object('valid', jsonb_array_length(errors) = 0, 'errors', errors);
end $$;

create function public.create_draft_release(p_track uuid) returns public.roadmap_releases
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  track_row public.tracks;
  next_ver integer;
  new_rel public.roadmap_releases;
  mod_map jsonb := '{}'::jsonb;
  node_map jsonb := '{}'::jsonb;
  m record;
  n record;
  new_mod_id uuid;
  new_node_id uuid;
begin
  if not public.is_staff() then
    raise exception 'Editorial access required' using errcode = '42501';
  end if;

  select * into track_row from public.tracks where id = p_track for update;
  if not found then
    raise exception 'Track unavailable' using errcode = 'PT404';
  end if;

  select coalesce(max(version), 0) + 1 into next_ver
  from public.roadmap_releases where track_id = p_track;

  insert into public.roadmap_releases(
    track_id, version, state, revision, created_by, source_release_id
  )
  values (
    p_track, next_ver, 'draft', 1, actor, track_row.current_release_id
  )
  returning * into new_rel;

  if track_row.current_release_id is not null then
    for m in
      select * from public.release_modules
      where release_id = track_row.current_release_id
      order by sort_order
    loop
      insert into public.release_modules(
        release_id, slug, title_en, title_ar, summary_en, summary_ar, sort_order
      )
      values (
        new_rel.id, m.slug, m.title_en, m.title_ar, m.summary_en, m.summary_ar, m.sort_order
      )
      returning id into new_mod_id;
      mod_map := mod_map || jsonb_build_object(m.id::text, new_mod_id::text);
    end loop;

    for n in
      select * from public.official_nodes
      where release_id = track_row.current_release_id
      order by sort_order
    loop
      insert into public.official_nodes(
        release_id, skill_id, module_id, required, pos_x, pos_y, sort_order,
        title_en, title_ar, description_en, description_ar,
        outcome_en, outcome_ar, exercise_en, exercise_ar,
        answer_check_en, answer_check_ar, is_capstone, dataset_downloadable
      )
      values (
        new_rel.id, n.skill_id,
        case when n.module_id is not null then (mod_map->>(n.module_id::text))::uuid else null end,
        n.required, n.pos_x, n.pos_y, n.sort_order,
        n.title_en, n.title_ar, n.description_en, n.description_ar,
        n.outcome_en, n.outcome_ar, n.exercise_en, n.exercise_ar,
        n.answer_check_en, n.answer_check_ar, n.is_capstone, n.dataset_downloadable
      )
      returning id into new_node_id;
      node_map := node_map || jsonb_build_object(n.id::text, new_node_id::text);

      insert into public.official_node_resources(release_id, node_id, resource_id, role, label_override, sort_order)
      select new_rel.id, new_node_id, nr.resource_id, nr.role, nr.label_override, nr.sort_order
      from public.official_node_resources nr
      where nr.release_id = track_row.current_release_id and nr.node_id = n.id;
    end loop;

    insert into public.official_edges(release_id, source_id, target_id)
    select new_rel.id, (node_map->>(e.source_id::text))::uuid, (node_map->>(e.target_id::text))::uuid
    from public.official_edges e
    where e.release_id = track_row.current_release_id;
  end if;

  insert into public.editorial_audit(actor_id, track_id, release_id, action, metadata)
  values (actor, p_track, new_rel.id, 'create_draft', jsonb_build_object('version', new_rel.version, 'sourceReleaseId', track_row.current_release_id));

  return new_rel;
end $$;

create function public.save_draft_release(
  p_release uuid,
  p_expected_revision integer,
  p_payload jsonb
) returns public.roadmap_releases
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  rel public.roadmap_releases;
  m_item jsonb;
  n_item jsonb;
  r_item jsonb;
  e_item jsonb;
  mod_map jsonb := '{}'::jsonb;
  node_map jsonb := '{}'::jsonb;
  kept_mods uuid[] := '{}'::uuid[];
  kept_skills uuid[] := '{}'::uuid[];
  v_mod_id uuid;
  v_skill_id uuid;
  v_node_id uuid;
  v_res_id uuid;
  v_res_title text;
  v_src_id uuid;
  v_tgt_id uuid;
  v_slug text;
  v_vid text;
  v_lang text;
  v_role text;
  v_sort integer;
begin
  if not public.is_staff() then
    raise exception 'Editorial access required' using errcode = '42501';
  end if;

  select * into rel from public.roadmap_releases where id = p_release for update;
  if not found then
    raise exception 'Release unavailable' using errcode = 'PT404';
  end if;
  if rel.state = 'published' or rel.revision <> p_expected_revision then
    raise exception 'Draft changed or published' using errcode = 'PT409';
  end if;

  delete from public.official_edges where release_id = p_release;
  delete from public.official_node_resources where release_id = p_release;

  for m_item in select value from jsonb_array_elements(coalesce(p_payload->'modules', '[]'::jsonb)) loop
    v_slug := trim(coalesce(m_item->>'slug', ''));
    if v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
      raise exception 'Invalid module slug' using errcode = '22023';
    end if;
    insert into public.release_modules(
      release_id, slug, title_en, title_ar, summary_en, summary_ar, sort_order
    )
    values (
      p_release,
      v_slug,
      coalesce(m_item->>'title_en', ''),
      coalesce(m_item->>'title_ar', ''),
      coalesce(m_item->>'summary_en', ''),
      coalesce(m_item->>'summary_ar', ''),
      coalesce((m_item->>'sort_order')::integer, 0)
    )
    on conflict (release_id, slug) do update set
      title_en = excluded.title_en,
      title_ar = excluded.title_ar,
      summary_en = excluded.summary_en,
      summary_ar = excluded.summary_ar,
      sort_order = excluded.sort_order
    returning id into v_mod_id;

    kept_mods := array_append(kept_mods, v_mod_id);
    mod_map := mod_map || jsonb_build_object(v_slug, v_mod_id::text);
  end loop;

  delete from public.official_nodes
  where release_id = p_release
    and not exists (
      select 1 from public.skills s
      where s.id = official_nodes.skill_id
        and s.slug in (
          select trim(coalesce(x->>'slug', ''))
          from jsonb_array_elements(coalesce(p_payload->'nodes', '[]'::jsonb)) x
        )
    );

  delete from public.release_modules
  where release_id = p_release and not (id = any(kept_mods));

  for n_item in select value from jsonb_array_elements(coalesce(p_payload->'nodes', '[]'::jsonb)) loop
    v_slug := trim(coalesce(n_item->>'slug', ''));
    if v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
      raise exception 'Invalid skill slug' using errcode = '22023';
    end if;

    insert into public.skills(slug, title, description, exercise)
    values (
      v_slug,
      coalesce(nullif(trim(n_item->>'title_ar'), ''), nullif(trim(n_item->>'title_en'), ''), v_slug),
      coalesce(nullif(trim(n_item->>'description_ar'), ''), nullif(trim(n_item->>'description_en'), ''), v_slug),
      coalesce(nullif(trim(n_item->>'exercise_ar'), ''), nullif(trim(n_item->>'exercise_en'), ''), v_slug)
    )
    on conflict (slug) do nothing;

    select id into strict v_skill_id from public.skills where slug = v_slug;
    kept_skills := array_append(kept_skills, v_skill_id);

    v_mod_id := case
      when nullif(trim(n_item->>'module_slug'), '') is not null
        then (mod_map->>trim(n_item->>'module_slug'))::uuid
      else null
    end;

    insert into public.official_nodes(
      release_id, skill_id, module_id, required, pos_x, pos_y, sort_order,
      title_en, title_ar, description_en, description_ar,
      outcome_en, outcome_ar, exercise_en, exercise_ar,
      answer_check_en, answer_check_ar, is_capstone, dataset_downloadable
    )
    values (
      p_release,
      v_skill_id,
      v_mod_id,
      coalesce((n_item->>'required')::boolean, true),
      coalesce((n_item->>'pos_x')::real, 0),
      coalesce((n_item->>'pos_y')::real, 0),
      coalesce((n_item->>'sort_order')::integer, 0),
      coalesce(n_item->>'title_en', ''),
      coalesce(n_item->>'title_ar', ''),
      coalesce(n_item->>'description_en', ''),
      coalesce(n_item->>'description_ar', ''),
      coalesce(n_item->>'outcome_en', ''),
      coalesce(n_item->>'outcome_ar', ''),
      coalesce(n_item->>'exercise_en', ''),
      coalesce(n_item->>'exercise_ar', ''),
      coalesce(n_item->>'answer_check_en', ''),
      coalesce(n_item->>'answer_check_ar', ''),
      coalesce((n_item->>'is_capstone')::boolean, false),
      coalesce((n_item->>'dataset_downloadable')::boolean, false)
    )
    on conflict (release_id, skill_id) do update set
      module_id = excluded.module_id,
      required = excluded.required,
      pos_x = excluded.pos_x,
      pos_y = excluded.pos_y,
      sort_order = excluded.sort_order,
      title_en = excluded.title_en,
      title_ar = excluded.title_ar,
      description_en = excluded.description_en,
      description_ar = excluded.description_ar,
      outcome_en = excluded.outcome_en,
      outcome_ar = excluded.outcome_ar,
      exercise_en = excluded.exercise_en,
      exercise_ar = excluded.exercise_ar,
      answer_check_en = excluded.answer_check_en,
      answer_check_ar = excluded.answer_check_ar,
      is_capstone = excluded.is_capstone,
      dataset_downloadable = excluded.dataset_downloadable
    returning id into v_node_id;

    node_map := node_map || jsonb_build_object(v_slug, v_node_id::text);

    v_sort := 0;
    for r_item in select value from jsonb_array_elements(coalesce(n_item->'resources', '[]'::jsonb)) loop
      v_vid := trim(coalesce(r_item->>'youtube_id', ''));
      if v_vid !~ '^[A-Za-z0-9_-]{11}$' then
        raise exception 'Invalid YouTube ID' using errcode = '22023';
      end if;
      v_lang := case when r_item->>'language' = 'en' then 'en' else 'ar' end;
      v_role := case when r_item->>'role' = 'alternate' then 'alternate' else 'primary' end;

      select id, title into v_res_id, v_res_title from public.resources where youtube_id = v_vid;
      if not found then
        insert into public.resources(youtube_id, title, channel_name, language, state, source_url, link_verified_at)
        values (
          v_vid,
          coalesce(nullif(trim(r_item->>'title'), ''), 'YouTube lesson'),
          coalesce(nullif(trim(r_item->>'channel_name'), ''), 'Unknown channel'),
          v_lang,
          'reviewed',
          coalesce(nullif(trim(r_item->>'source_url'), ''), 'https://www.youtube.com/watch?v=' || v_vid),
          now()
        )
        returning id, title into v_res_id, v_res_title;
      end if;

      insert into public.official_node_resources(release_id, node_id, resource_id, role, label_override, sort_order)
      values (
        p_release,
        v_node_id,
        v_res_id,
        v_role,
        case
          when nullif(trim(r_item->>'title'), '') is not null and trim(r_item->>'title') <> v_res_title
            then trim(r_item->>'title')
          else null
        end,
        coalesce((r_item->>'sort_order')::integer, v_sort)
      )
      on conflict (release_id, node_id, resource_id) do update set
        role = excluded.role,
        label_override = excluded.label_override,
        sort_order = excluded.sort_order;
      v_sort := v_sort + 1;
    end loop;
  end loop;

  for e_item in select value from jsonb_array_elements(coalesce(p_payload->'edges', '[]'::jsonb)) loop
    v_src_id := (node_map->>trim(coalesce(e_item->>'source_slug', '')))::uuid;
    v_tgt_id := (node_map->>trim(coalesce(e_item->>'target_slug', '')))::uuid;
    if v_src_id is null or v_tgt_id is null or v_src_id = v_tgt_id then
      raise exception 'Invalid prerequisite edge' using errcode = '22023';
    end if;
    insert into public.official_edges(release_id, source_id, target_id)
    values (p_release, v_src_id, v_tgt_id)
    on conflict do nothing;
  end loop;

  update public.roadmap_releases
  set
    summary_en = coalesce(p_payload->>'summary_en', summary_en),
    summary_ar = coalesce(p_payload->>'summary_ar', summary_ar),
    state = 'draft',
    submitted_by = null,
    submitted_at = null,
    revision = rel.revision + 1,
    updated_at = now()
  where id = p_release
  returning * into rel;

  insert into public.editorial_audit(actor_id, track_id, release_id, action, metadata)
  values (actor, rel.track_id, rel.id, 'save_draft', jsonb_build_object('revision', rel.revision));

  return rel;
end $$;

create function public.submit_draft_for_review(
  p_release uuid,
  p_expected_revision integer
) returns public.roadmap_releases
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  rel public.roadmap_releases;
  v_check jsonb;
begin
  if not public.is_staff() then
    raise exception 'Editorial access required' using errcode = '42501';
  end if;

  select * into rel from public.roadmap_releases where id = p_release for update;
  if not found then
    raise exception 'Release unavailable' using errcode = 'PT404';
  end if;
  if rel.state <> 'draft' or rel.revision <> p_expected_revision then
    raise exception 'Draft changed or not editable' using errcode = 'PT409';
  end if;

  v_check := public.validate_release(p_release);
  if (v_check->>'valid')::boolean is not true then
    raise exception 'Validation failed: %', coalesce(v_check->'errors'->0->>'message', 'Invalid release') using errcode = 'PT422';
  end if;

  update public.roadmap_releases
  set
    state = 'in_review',
    submitted_by = actor,
    submitted_at = now(),
    revision = rel.revision + 1,
    updated_at = now()
  where id = p_release
  returning * into rel;

  insert into public.editorial_audit(actor_id, track_id, release_id, action, metadata)
  values (actor, rel.track_id, rel.id, 'submit_review', jsonb_build_object('revision', rel.revision));

  return rel;
end $$;

create function public.return_draft_to_editing(
  p_release uuid,
  p_expected_revision integer
) returns public.roadmap_releases
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  rel public.roadmap_releases;
begin
  if not public.is_staff() then
    raise exception 'Editorial access required' using errcode = '42501';
  end if;

  select * into rel from public.roadmap_releases where id = p_release for update;
  if not found then
    raise exception 'Release unavailable' using errcode = 'PT404';
  end if;
  if rel.state <> 'in_review' or rel.revision <> p_expected_revision then
    raise exception 'Release changed or not in review' using errcode = 'PT409';
  end if;

  update public.roadmap_releases
  set
    state = 'draft',
    submitted_by = null,
    submitted_at = null,
    revision = rel.revision + 1,
    updated_at = now()
  where id = p_release
  returning * into rel;

  insert into public.editorial_audit(actor_id, track_id, release_id, action, metadata)
  values (actor, rel.track_id, rel.id, 'return_to_draft', jsonb_build_object('revision', rel.revision));

  return rel;
end $$;

create function public.publish_draft_release(
  p_release uuid,
  p_expected_revision integer
) returns public.roadmap_releases
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  v_track uuid;
  rel public.roadmap_releases;
  v_check jsonb;
begin
  if not public.has_role('admin') then
    raise exception 'Admin role required to publish' using errcode = '42501';
  end if;

  select track_id into v_track from public.roadmap_releases where id = p_release;
  if not found then
    raise exception 'Release unavailable' using errcode = 'PT404';
  end if;

  perform 1 from public.tracks where id = v_track for update;
  select * into rel from public.roadmap_releases where id = p_release for update;
  if rel.state not in ('draft', 'in_review') or rel.revision <> p_expected_revision then
    raise exception 'Release changed or already published' using errcode = 'PT409';
  end if;

  v_check := public.validate_release(p_release);
  if (v_check->>'valid')::boolean is not true then
    raise exception 'Validation failed: %', coalesce(v_check->'errors'->0->>'message', 'Invalid release') using errcode = 'PT422';
  end if;

  update public.resources
  set state = 'published'
  where state = 'reviewed'
    and id in (select resource_id from public.official_node_resources where release_id = p_release);

  update public.roadmap_releases
  set
    state = 'published',
    published_at = now(),
    published_by = actor,
    revision = rel.revision + 1,
    updated_at = now()
  where id = p_release
  returning * into rel;

  update public.tracks set current_release_id = p_release where id = v_track;

  insert into public.editorial_audit(actor_id, track_id, release_id, action, metadata)
  values (actor, rel.track_id, rel.id, 'publish_release', jsonb_build_object('version', rel.version));

  return rel;
end $$;

-- Preserve operator publish_release compatibility with official_node_resources or skill_resources
create or replace function public.publish_release(p_release uuid) returns void
language plpgsql set search_path = '' as $$
declare track uuid;
begin
  select track_id into strict track from public.roadmap_releases where id = p_release;
  perform 1 from public.tracks where id = track for update;
  perform 1 from public.roadmap_releases where id = p_release and state in ('draft', 'in_review') for update;
  if not found then raise exception 'Expected a draft release'; end if;
  if not exists (select 1 from public.official_nodes where release_id = p_release) then raise exception 'Empty graph'; end if;
  if exists(
    select 1 from public.official_nodes n
    where n.release_id = p_release
      and n.required
      and not exists(
        select 1 from public.official_node_resources nr join public.resources r on nr.resource_id = r.id
        where nr.release_id = p_release and nr.node_id = n.id and r.state in ('reviewed', 'published')
      )
      and not exists(
        select 1 from public.skill_resources sr join public.resources r on sr.resource_id = r.id
        where sr.skill_id = n.skill_id and r.state in ('reviewed', 'published')
      )
  ) then raise exception 'Missing Arabic resource'; end if;
  if exists(
    with recursive reachable(a, b) as (
      select source_id, target_id from public.official_edges where release_id = p_release
      union select path.a, e.target_id from reachable path join public.official_edges e
        on e.source_id = path.b and e.release_id = p_release
    ) select 1 from reachable where a = b
  ) then raise exception 'Cyclic graph'; end if;

  update public.resources
  set state = 'published'
  where state = 'reviewed'
    and id in (select resource_id from public.official_node_resources where release_id = p_release);

  update public.roadmap_releases set state = 'published', published_at = now(), updated_at = now() where id = p_release;
  update public.tracks set current_release_id = p_release where id = track;
end $$;
revoke all on function public.publish_release(uuid) from public, anon, authenticated;

revoke all on function
  public.validate_release(uuid),
  public.create_draft_release(uuid),
  public.save_draft_release(uuid, integer, jsonb),
  public.submit_draft_for_review(uuid, integer),
  public.return_draft_to_editing(uuid, integer),
  public.publish_draft_release(uuid, integer)
from public, anon;

grant execute on function
  public.validate_release(uuid),
  public.create_draft_release(uuid),
  public.save_draft_release(uuid, integer, jsonb),
  public.submit_draft_for_review(uuid, integer),
  public.return_draft_to_editing(uuid, integer),
  public.publish_draft_release(uuid, integer)
to authenticated;
