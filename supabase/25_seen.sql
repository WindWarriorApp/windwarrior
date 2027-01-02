-- 25_seen.sql (2 Jan 2027, Kev): "last seen" check-in. The app calls ww_seen(device) when it opens / comes back on screen
-- (at most every 10 min). One row per member per day (Sydney calendar): first / last time and the device. Admins read it
-- through ww_member_activity (last seen, device, days active in the last 7 / 30 days). Nothing about pages or location.
create table if not exists public.member_seen (
  member_id uuid references public.members(id) on delete cascade,
  day date not null,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  device text,
  checkins int not null default 1,
  primary key (member_id, day)
);
alter table public.member_seen enable row level security;
revoke all on public.member_seen from anon, authenticated;
grant all on public.member_seen to service_role;

create or replace function public.ww_seen(p_device text)
returns text language plpgsql security definer set search_path = public as $$
declare mid uuid; d date := (now() at time zone 'Australia/Sydney')::date;
begin
  select m.id into mid from public.members m
   where m.auth_user_id = auth.uid() or lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1;
  if mid is null then return 'not a member'; end if;
  insert into public.member_seen (member_id, day, device) values (mid, d, left(p_device, 60))
  on conflict (member_id, day) do update set last_at = now(), device = left(excluded.device, 60), checkins = public.member_seen.checkins + 1;
  return 'ok';
end $$;
revoke all on function public.ww_seen(text) from public, anon;
grant execute on function public.ww_seen(text) to authenticated;

-- activity view now also returns last seen, device and days active
drop function if exists public.ww_member_activity();
create function public.ww_member_activity()
returns table (member_id uuid, name text, role text, first_sign_in timestamptz, last_sign_in timestamptz, devices int, device_list text,
  sessions int, last_session timestamptz, gps_sessions int, uploads int, last_upload timestamptz, news_posts int, alerts int,
  profile_done boolean, last_seen timestamptz, seen_device text, days_7 int, days_30 int)
language plpgsql stable security definer set search_path = public, auth as $$
declare today date := (now() at time zone 'Australia/Sydney')::date;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return query
  select m.id, m.name, m.role,
    u.created_at, u.last_sign_in_at,
    (select count(*)::int from public.push_subs s where s.member_id = m.id),
    (select string_agg(distinct s.device, ', ') from public.push_subs s where s.member_id = m.id),
    (select count(*)::int from public.session_logs l where lower(l.member_email) = lower(m.email)),
    (select max(l.started_at) from public.session_logs l where lower(l.member_email) = lower(m.email)),
    (select count(*)::int from public.track_sessions t where lower(t.member_email) = lower(m.email)),
    (select count(*)::int from public.track_uploads t where lower(t.member_email) = lower(m.email) and t.uploaded_at > '2026-12-31'),
    (select max(t.uploaded_at) from public.track_uploads t where lower(t.member_email) = lower(m.email)),
    (select count(*)::int from public.news n where lower(n.poster_email) = lower(m.email) and n.approved),
    (select count(*)::int from public.member_alerts a where a.member_id = m.id and a.active),
    (m.blurb is not null or m.avatar_url is not null or coalesce(array_length(m.home_spots, 1), 0) > 0),
    (select max(z.last_at) from public.member_seen z where z.member_id = m.id),
    (select z.device from public.member_seen z where z.member_id = m.id order by z.last_at desc limit 1),
    (select count(*)::int from public.member_seen z where z.member_id = m.id and z.day > today - 7),
    (select count(*)::int from public.member_seen z where z.member_id = m.id and z.day > today - 30)
  from public.members m
  left join auth.users u on u.id = m.auth_user_id or lower(u.email) = lower(m.email);
end $$;
revoke all on function public.ww_member_activity() from public, anon;
grant execute on function public.ww_member_activity() to authenticated;
select 'ok' installed;
