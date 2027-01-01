-- 13_alerts.sql – condition alerts (1 Jan 2027)
-- Members save alerts; the ww-alerts Edge Function checks them at 6pm (spot time) and emails a digest.
-- Crew 5★ alert goes to every member (opt out in My profile).

create table if not exists public.member_alerts (
  id bigint generated always as identity primary key,
  member_id uuid not null references public.members(id) on delete cascade,
  name text check (char_length(name) <= 60),
  spots text[] not null default '{}',
  sport text not null default 'Windsurf' check (sport in ('Windsurf','SUP','Surf')),
  wind_min int check (wind_min between 0 and 60),
  wind_max int check (wind_max between 0 and 60),
  dir_mode text not null default 'best' check (dir_mode in ('any','best','good','pick')),
  dirs text[] not null default '{}',
  swell_min numeric check (swell_min between 0 and 10),
  period_min numeric check (period_min between 0 and 25),
  min_hours int not null default 2 check (min_hours between 1 and 8),
  days_ahead int not null default 3 check (days_ahead between 1 and 6),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.member_alerts enable row level security;
revoke all on public.member_alerts from anon, authenticated;
grant select, insert, update, delete on public.member_alerts to authenticated;
drop policy if exists "alerts: own" on public.member_alerts;
create policy "alerts: own" on public.member_alerts for all to authenticated
  using (member_id = public.my_member_id() or public.is_admin())
  with check (member_id = public.my_member_id() or public.is_admin());

-- what has been emailed (so a spot-day is only sent once)
create table if not exists public.alert_sent (
  id bigint generated always as identity primary key,
  alert_id bigint references public.member_alerts(id) on delete cascade,   -- null = crew 5★ alert
  spot text not null,
  day date not null,
  line text,
  sent_at timestamptz not null default now()
);
create unique index if not exists alert_sent_once on public.alert_sent (coalesce(alert_id, 0), spot, day);
alter table public.alert_sent enable row level security;
revoke all on public.alert_sent from anon, authenticated;
grant select on public.alert_sent to authenticated;
drop policy if exists "alert_sent: own" on public.alert_sent;
create policy "alert_sent: own" on public.alert_sent for select to authenticated
  using (alert_id in (select id from public.member_alerts where member_id = public.my_member_id()));

-- crew 5★ opt-out (private, owner only – same table as weight band)
alter table public.member_private add column if not exists crew_alerts boolean not null default true;

-- job settings (server only). only_to: while testing, send only to this address.
create table if not exists public.alert_config (
  id int primary key default 1 check (id = 1),
  send_hour int not null default 18,
  crew_5star boolean not null default true,
  only_to text,
  last_run jsonb
);
insert into public.alert_config (id) values (1) on conflict do nothing;
alter table public.alert_config enable row level security;
revoke all on public.alert_config from anon, authenticated;

-- run the job hourly at :25 (after the :05 forecast fetch); the function only sends at send_hour in each spot's time zone
select cron.unschedule('ww-alerts') where exists (select 1 from cron.job where jobname = 'ww-alerts');
select cron.schedule('ww-alerts', '25 * * * *', $$
  select net.http_post(url := 'https://xlvhhgsgritqgpokpnjy.supabase.co/functions/v1/ww-alerts',
    headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 60000)
$$);

-- testing: send only to the admin until Kev has seen it (set only_to = null to go live)
update public.alert_config set only_to = (select email from public.members where role = 'admin' and email ilike 'kev@%' limit 1) where id = 1;

select (select count(*) from information_schema.tables where table_name in ('member_alerts','alert_sent','alert_config')) as tables,
       (select count(*) from cron.job where jobname = 'ww-alerts') as cron_job;
