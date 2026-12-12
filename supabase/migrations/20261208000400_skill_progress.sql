create table public.skill_progress (
  user_id uuid not null references public.profiles on delete cascade, skill_id uuid not null references public.skills,
  state text not null check (state in ('not_started','in_progress','completed')),
  completed_at timestamptz, updated_at timestamptz not null default now(),
  primary key(user_id,skill_id), check ((state='completed')=(completed_at is not null))
);
alter table public.skill_progress enable row level security;
revoke all on public.skill_progress from public,anon,authenticated;
grant select on public.skill_progress to authenticated;
create policy own_progress on public.skill_progress for select to authenticated using(user_id=(select auth.uid()));
create function public.set_skill_progress(p_skill uuid,p_state text) returns public.skill_progress
language plpgsql security definer set search_path='' as $$
declare result public.skill_progress;
begin
  if not exists(select 1 from public.official_nodes n join public.roadmap_releases r on r.id=n.release_id
    where n.skill_id=p_skill and r.state='published') then raise exception 'Skill unavailable' using errcode='PT404'; end if;
  insert into public.skill_progress as old(user_id,skill_id,state,completed_at) values(auth.uid(),p_skill,p_state,
    case when p_state='completed' then now() end)
  on conflict(user_id,skill_id) do update set state=excluded.state,updated_at=now(),
    completed_at=case when excluded.state='completed' then coalesce(old.completed_at,excluded.completed_at) end
  returning * into result;
  return result;
end $$;
revoke all on function public.set_skill_progress(uuid,text) from public,anon;
grant execute on function public.set_skill_progress(uuid,text) to authenticated;
