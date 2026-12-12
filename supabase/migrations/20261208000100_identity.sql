create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 80),
  timezone text not null default 'UTC',
  locale text not null default 'ar' check (locale in ('ar','en')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
create policy read_own_profile on public.profiles for select to authenticated using (id = (select auth.uid()));

create function public.provision_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  tz text := new.raw_user_meta_data->>'timezone';
begin
  insert into public.profiles(id, display_name, locale, timezone)
  values (new.id, coalesce(nullif(left(trim(new.raw_user_meta_data->>'display_name'),80),''),'متعلّم'),
    case when new.raw_user_meta_data->>'locale' = 'en' then 'en' else 'ar' end,
    case when exists(select 1 from pg_catalog.pg_timezone_names where name = tz) then tz else 'UTC' end);
  return new;
end $$;
revoke all on function public.provision_profile() from public, anon, authenticated;
create trigger provision_profile after insert on auth.users for each row execute function public.provision_profile();
-- Also provision accounts that predate this migration.
insert into public.profiles(id,display_name) select id,'متعلّم' from auth.users on conflict do nothing;

create or replace function public.update_my_profile(p_name text default null, p_timezone text default null, p_locale text default null) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare result public.profiles;
begin
  if p_timezone is not null and not exists(select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Invalid timezone' using errcode = '22023';
  end if;
  update public.profiles set display_name=coalesce(trim(p_name),display_name),timezone=coalesce(p_timezone,timezone),
    locale=coalesce(p_locale,locale),updated_at=now()
  where id=(select auth.uid()) returning * into strict result;
  return result;
end $$;
revoke all on function public.update_my_profile(text,text,text) from public, anon;
grant execute on function public.update_my_profile(text,text,text) to authenticated;
