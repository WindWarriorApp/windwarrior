-- 23_notify.sql (2 Jan 2027, Kev: "maximum exposure") – push notifications for new news posts, new sessions and Kings changes.
-- Rows are queued here by triggers (news, sessions) or by the ww-alerts function itself (Kings); ww-alerts {notify:true}
-- runs every 5 min (cron ww-notify), respects each member's switches and quiet hours (9pm–7am in their own time zone),
-- bundles several updates into one push and never sends the same item to the same member twice (notify_log).

-- member switches (all on by default); sessions default to the member's own coast(s)
alter table public.member_private add column if not exists notify_news boolean not null default true;
alter table public.member_private add column if not exists notify_sessions boolean not null default true;
alter table public.member_private add column if not exists notify_kings boolean not null default true;
alter table public.member_private add column if not exists sessions_all_coasts boolean not null default false;

create table if not exists public.notify_queue (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('news', 'session', 'king')),
  ref bigint,                                   -- news.id / session_logs.id
  payload jsonb,                                -- king: {board, sport, title, label, king, was, pts}
  created_at timestamptz not null default now(),
  done_at timestamptz                           -- set when everyone due has it (or it is over 24 h old)
);
create table if not exists public.notify_log (
  queue_id bigint references public.notify_queue(id) on delete cascade,
  member_id uuid references public.members(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (queue_id, member_id)
);
-- current season leader of every board / sport (the function compares against this to spot a new king)
create table if not exists public.king_leaders (
  board text, sport text, season text, leader text, pts numeric, updated_at timestamptz not null default now(),
  primary key (board, sport, season)
);
do $$ declare t text; begin
  foreach t in array array['notify_queue', 'notify_log', 'king_leaders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant usage, select on all sequences in schema public to service_role;

-- new approved news post → queue
create or replace function public.ww_q_news() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.approved then insert into public.notify_queue (kind, ref) values ('news', new.id); end if;
  return new;
end $$;
drop trigger if exists ww_q_news on public.news;
create trigger ww_q_news after insert on public.news for each row execute function public.ww_q_news();

-- new session ridden in the last 48 h (hand log or the cruncher's GPS log) → queue; back-dated history is skipped
create or replace function public.ww_q_session() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.started_at > now() - interval '48 hours' and new.started_at < now() + interval '2 hours' then
    insert into public.notify_queue (kind, ref) values ('session', new.id);
  end if;
  return new;
end $$;
drop trigger if exists ww_q_session on public.session_logs;
create trigger ww_q_session after insert on public.session_logs for each row execute function public.ww_q_session();

-- every 5 minutes
select cron.unschedule('ww-notify') where exists (select 1 from cron.job where jobname = 'ww-notify');
select cron.schedule('ww-notify', '*/5 * * * *', $$
  select net.http_post(url := 'https://xlvhhgsgritqgpokpnjy.supabase.co/functions/v1/ww-alerts',
    headers := '{"Content-Type":"application/json"}'::jsonb, body := '{"notify":true}'::jsonb, timeout_milliseconds := 60000)
$$);
select 'ok' as installed, (select count(*) from cron.job where jobname in ('ww-alerts', 'ww-notify')) jobs;
