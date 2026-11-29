-- PathFinder database schema (Supabase / Postgres).
-- Paste into Supabase: SQL Editor > New query > Run. Safe to run more than once.

-- Signed-in students (only @nd.edu accounts are allowed by the app)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now()
);

-- Schedules a student saved
create table if not exists public.saved_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  term text not null,
  title text not null,
  request jsonb not null,           -- the structured request (items + preferences), no free text
  crns text[] not null,
  created_at timestamptz not null default now()
);
create index if not exists saved_schedules_user_idx on public.saved_schedules (user_id, created_at desc);

-- Usage events for the stats page. Actions only: no chat text, no course history.
create table if not exists public.events (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  anon_id text not null,            -- random id stored in the visitor's browser
  user_id uuid references auth.users (id) on delete set null,
  name text not null,               -- e.g. page_view, plan_request, path_click
  props jsonb not null default '{}'::jsonb
);
create index if not exists events_name_time_idx on public.events (name, created_at desc);
create index if not exists events_anon_time_idx on public.events (anon_id, created_at desc);

-- Row level security: students can only see and change their own rows.
-- The server uses the service role key for events and stats, which bypasses RLS.
alter table public.profiles enable row level security;
alter table public.saved_schedules enable row level security;
alter table public.events enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for select using (auth.uid() = id);

drop policy if exists "own schedules read" on public.saved_schedules;
create policy "own schedules read" on public.saved_schedules for select using (auth.uid() = user_id);
drop policy if exists "own schedules write" on public.saved_schedules;
create policy "own schedules write" on public.saved_schedules for insert with check (auth.uid() = user_id);
drop policy if exists "own schedules delete" on public.saved_schedules;
create policy "own schedules delete" on public.saved_schedules for delete using (auth.uid() = user_id);

-- "Delete my data": removes the account; profiles and saved schedules cascade,
-- events keep their counts but lose the link to the person.
create or replace function public.delete_my_account() returns void
language sql security definer set search_path = public as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;

-- Daily stats used by the admin page
create or replace view public.daily_stats as
select
  date_trunc('day', created_at at time zone 'America/Indiana/Indianapolis')::date as day,
  count(distinct anon_id) filter (where name = 'page_view') as visitors,
  count(*) filter (where name = 'page_view') as page_views,
  count(*) filter (where name = 'plan_request') as plan_requests,
  count(*) filter (where name = 'plan_request' and (props->>'options')::int > 0) as schedules_built,
  count(*) filter (where name = 'path_click') as path_clicks,
  count(*) filter (where name = 'transcript_added') as transcripts_added,
  count(*) filter (where name = 'sign_in') as sign_ins,
  count(distinct coalesce(user_id::text, anon_id)) filter (where name = 'plan_request') as active_planners
from public.events
group by 1
order by 1 desc;
