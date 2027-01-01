-- 1 Jan 2027: track Windsurf / SUP / Surf separately
alter table public.session_logs  add column if not exists sport text not null default 'Windsurf';
alter table public.track_uploads add column if not exists sport text;            -- null = auto (watch says SUP/Surf, else Windsurf)
alter table public.waves         add column if not exists sport text not null default 'Windsurf';
-- existing crunched sessions were all windsurf (watch profiles "Run" / "Windsurfing")
update public.track_sessions set sport = 'Windsurf' where sport is null or sport not in ('Windsurf', 'SUP', 'Surf');
alter table public.track_sessions alter column sport set default 'Windsurf';
do $$ begin
  alter table public.session_logs  add constraint session_logs_sport_chk  check (sport in ('Windsurf', 'SUP', 'Surf'));
  alter table public.track_uploads add constraint track_uploads_sport_chk check (sport is null or sport in ('Windsurf', 'SUP', 'Surf'));
exception when duplicate_object then null; end $$;
select (select string_agg(sport || ' ' || n, ', ') from (select sport, count(*) n from public.track_sessions group by 1) x) ts,
       (select count(*) from public.session_logs where sport = 'Windsurf') logs,
       net.http_get('https://geoserver-123.aodn.org.au/geoserver/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=aodn:aodn_wave_nrt_v2_timeseries_map&outputFormat=csv&maxFeatures=20&bbox=114.5,-31.5,115.5,-29.5', timeout_milliseconds := 90000) buoy_req;
