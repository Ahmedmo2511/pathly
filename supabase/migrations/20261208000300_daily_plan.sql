create table public.tasks (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles on delete cascade,
  request_id uuid not null, title text not null check(length(trim(title)) between 1 and 160),
  due_date date not null, state text not null default 'open' check (state in ('open','completed')),
  completed_at timestamptz, revision integer not null default 1, created_at timestamptz not null default now(),
  unique(user_id,request_id), check ((state='completed')=(completed_at is not null))
);
create index tasks_by_day on public.tasks(user_id,due_date,created_at);
alter table public.tasks enable row level security;
revoke all on public.tasks from public,anon,authenticated;
grant select on public.tasks to authenticated;
create policy read_my_tasks on public.tasks for select to authenticated using(user_id=(select auth.uid()));
create function public.add_today_task(p_title text,p_request uuid) returns public.tasks
language plpgsql security definer set search_path='' as $$
declare owner_id uuid := auth.uid(); result public.tasks;
begin
  insert into public.tasks(user_id,request_id,title,due_date)
    select owner_id,p_request,trim(p_title),(now() at time zone timezone)::date from public.profiles where id=owner_id
    on conflict(user_id,request_id) do nothing returning * into result;
  if result.id is null then
    select * into strict result from public.tasks where user_id=owner_id and request_id=p_request;
    if result.title<>trim(p_title) then raise exception 'Idempotency key conflict' using errcode='PT409'; end if;
  end if;
  return result;
end $$;
create function public.set_task_state(p_id uuid,p_state text,p_revision int) returns public.tasks
language plpgsql security definer set search_path='' as $$
declare result public.tasks;
begin
  select * into result from public.tasks where id=p_id and user_id=auth.uid() for update;
  if not found then raise exception 'Task unavailable' using errcode='PT404'; end if;
  if result.revision<>p_revision then raise exception 'Task changed' using errcode='PT409'; end if;
  if result.state=p_state then return result; end if;
  update public.tasks set state=p_state, revision=revision+1,
    completed_at=case when p_state='completed' then now() end where id=p_id returning * into result;
  return result;
end $$;
revoke all on function public.add_today_task(text,uuid), public.set_task_state(uuid,text,int) from public,anon;
grant execute on function public.add_today_task(text,uuid), public.set_task_state(uuid,text,int) to authenticated;
