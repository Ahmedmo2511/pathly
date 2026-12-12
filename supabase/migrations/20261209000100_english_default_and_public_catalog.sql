-- English-first default locale for new accounts and read-only public access to published catalog.

alter table public.profiles alter column locale set default 'en';

create or replace function public.provision_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  tz text := new.raw_user_meta_data->>'timezone';
  chosen_locale text := case when new.raw_user_meta_data->>'locale' = 'ar' then 'ar' else 'en' end;
  fallback_name text := case when chosen_locale = 'ar' then 'متعلّم' else 'Learner' end;
begin
  insert into public.profiles(id, display_name, locale, timezone)
  values (
    new.id,
    coalesce(nullif(left(trim(new.raw_user_meta_data->>'display_name'), 80), ''), fallback_name),
    chosen_locale,
    case when exists(select 1 from pg_catalog.pg_timezone_names where name = tz) then tz else 'UTC' end
  );
  return new;
end $$;
revoke all on function public.provision_profile() from public, anon, authenticated;

grant select on
  public.tracks,
  public.skills,
  public.roadmap_releases,
  public.official_nodes,
  public.official_edges,
  public.resources,
  public.skill_resources
to anon;

grant execute on function public.visible_resource(uuid) to anon;

drop policy published_release on public.roadmap_releases;
create policy published_release on public.roadmap_releases
  for select to anon, authenticated
  using (state = 'published');

drop policy published_track on public.tracks;
create policy published_track on public.tracks
  for select to anon, authenticated
  using (exists(select 1 from public.roadmap_releases r where r.id = current_release_id));

drop policy published_nodes on public.official_nodes;
create policy published_nodes on public.official_nodes
  for select to anon, authenticated
  using (exists(select 1 from public.roadmap_releases r where r.id = release_id));

drop policy published_edges on public.official_edges;
create policy published_edges on public.official_edges
  for select to anon, authenticated
  using (exists(select 1 from public.roadmap_releases r where r.id = release_id));

drop policy published_skills on public.skills;
create policy published_skills on public.skills
  for select to anon, authenticated
  using (exists(select 1 from public.official_nodes n where n.skill_id = skills.id));

drop policy linked_resources on public.skill_resources;
create policy linked_resources on public.skill_resources
  for select to anon, authenticated
  using (
    exists(select 1 from public.official_nodes n where n.skill_id = skill_resources.skill_id)
    and exists(select 1 from public.resources r where r.id = skill_resources.resource_id)
  );

drop policy published_resources on public.resources;
create policy published_resources on public.resources
  for select to anon, authenticated
  using (state = 'published' and public.visible_resource(id));
