-- WindWarrior · scheduled feeds inside Supabase (no outside server, no keys)
-- pg_net fetches Open-Meteo / BOM; pg_cron runs it. Writes also keep the Free project awake.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

create table if not exists public.feed_requests (
  request_id bigint primary key,
  spot text not null,
  feed text not null,
  requested_at timestamptz not null default now()
);
alter table public.feed_requests enable row level security;
grant all on public.feed_requests to service_role;

-- Perth live gauge (BOM Swanbourne) for the Perth Metro spots
insert into public.live_stations (name, feed_url) values
  ('Swanbourne', 'https://www.bom.gov.au/fwo/IDW60801/IDW60801.94614.json')
on conflict (name) do nothing;

-- Queue the fetches. kind: 'forecast' (wind + marine per spot) or 'live' (gauges)
create or replace function public.ww_fetch(kind text default 'live') returns int
language plpgsql security definer set search_path = public, extensions as $$
declare s record; n int := 0; rid bigint;
  ua jsonb := '{"User-Agent":"WindWarrior/1.0 (members app)"}';
begin
  if kind = 'forecast' then
    for s in select * from public.spots where active and fc_lat is not null loop
      rid := net.http_get(
        'https://api.open-meteo.com/v1/forecast?latitude=' || s.fc_lat || '&longitude=' || s.fc_lon ||
        '&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m' ||
        '&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant' ||
        '&current=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m' ||
        '&wind_speed_unit=kn&forecast_days=7&timezone=' || replace(s.tz, '/', '%2F') ||
        '&cell_selection=' || coalesce(s.cell, 'sea'), headers := ua, timeout_milliseconds := 20000);
      insert into public.feed_requests values (rid, s.name, 'wind'); n := n + 1;
      if s.kind = 'Ocean' then
        rid := net.http_get(
          'https://marine-api.open-meteo.com/v1/marine?latitude=' || coalesce(s.marine_lat, s.lat) || '&longitude=' || coalesce(s.marine_lon, s.lon) ||
          '&hourly=swell_wave_height,swell_wave_direction,swell_wave_period,wave_height,sea_level_height_msl' ||
          '&forecast_days=7&cell_selection=sea&timezone=' || replace(s.tz, '/', '%2F'), headers := ua, timeout_milliseconds := 20000);
        insert into public.feed_requests values (rid, s.name, 'marine'); n := n + 1;
      end if;
    end loop;
  else
    for s in select * from public.live_stations where feed_url like 'http%' loop
      rid := net.http_get(s.feed_url, headers := ua || jsonb_build_object('User-Agent', s.name), timeout_milliseconds := 20000);
      insert into public.feed_requests values (rid, s.name, 'live'); n := n + 1;
    end loop;
  end if;
  return n;
end $$;

-- Collect finished responses into forecast_cache
create or replace function public.ww_collect() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare r record; n int := 0;
begin
  for r in select q.request_id, q.spot, q.feed, h.status_code, h.content
           from public.feed_requests q join net._http_response h on h.id = q.request_id loop
    if r.status_code = 200 and left(ltrim(r.content), 1) in ('{', '[') then
      insert into public.forecast_cache (spot, feed, fetched_at, data)
      values (r.spot, r.feed, now(), r.content::jsonb)
      on conflict (spot, feed) do update set data = excluded.data, fetched_at = excluded.fetched_at;
      n := n + 1;
    end if;
    delete from public.feed_requests where request_id = r.request_id;
  end loop;
  delete from public.feed_requests where requested_at < now() - interval '1 hour';
  insert into public.heartbeat (source) values ('collect:' || n);
  delete from public.heartbeat where at < now() - interval '30 days';
  return n;
end $$;
revoke all on function public.ww_fetch(text), public.ww_collect() from public, anon, authenticated;

-- Schedules (UTC): forecast hourly at :05, live every 10 min, collect every 5 min
select cron.unschedule(jobname) from cron.job where jobname in ('ww-forecast','ww-live','ww-collect');
select cron.schedule('ww-forecast', '5 * * * *', $$select public.ww_fetch('forecast')$$);
select cron.schedule('ww-live', '*/10 * * * *', $$select public.ww_fetch('live')$$);
select cron.schedule('ww-collect', '*/5 * * * *', $$select public.ww_collect()$$);

-- Kick off now
select public.ww_fetch('forecast') as forecast_requests, public.ww_fetch('live') as live_requests;
