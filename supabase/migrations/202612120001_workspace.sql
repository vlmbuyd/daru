create table if not exists public.plop_workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 0,
  body jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint workspace_size check (octet_length(body::text) <= 4194304)
);
alter table public.plop_workspaces enable row level security;
create policy own_workspace on public.plop_workspaces for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.plop_workspaces from anon, authenticated;
grant select on public.plop_workspaces to authenticated;

create or replace function public.plop_commit(expected_user uuid, expected_revision bigint, next_body jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare who uuid := auth.uid(); result bigint;
begin
  if who is null or who is distinct from expected_user then raise exception 'Account changed'; end if;
  if jsonb_typeof(next_body) <> 'object' or octet_length(next_body::text) > 4194304 then raise exception 'Invalid workspace'; end if;
  insert into public.plop_workspaces(user_id) values (who) on conflict do nothing;
  update public.plop_workspaces set body = next_body, revision = revision + 1, updated_at = now()
    where user_id = who and revision = expected_revision returning revision into result;
  return coalesce(result, -1);
end;
$$;
revoke all on function public.plop_commit(uuid,bigint,jsonb) from public, anon;
grant execute on function public.plop_commit(uuid,bigint,jsonb) to authenticated;

create table if not exists public.plop_ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default current_date, requests integer not null default 0,
  primary key(user_id,day)
);
alter table public.plop_ai_usage enable row level security;
revoke all on public.plop_ai_usage from anon, authenticated;
create or replace function public.plop_take_ai_turn() returns boolean
language plpgsql security definer set search_path = '' as $$
declare result integer;
begin
  if auth.uid() is null then return false; end if;
  insert into public.plop_ai_usage(user_id,day,requests) values (auth.uid(),current_date,1)
  on conflict(user_id,day) do update set requests = public.plop_ai_usage.requests + 1
  where public.plop_ai_usage.requests < 40 returning requests into result;
  return result is not null;
end;
$$;
revoke all on function public.plop_take_ai_turn() from public, anon;
grant execute on function public.plop_take_ai_turn() to authenticated;
