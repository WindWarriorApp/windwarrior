-- WindWarrior · fill the real tables from the Glide archive (glide_raw)
alter table public.location_guides drop constraint if exists location_guides_spot_fkey;
alter table public.spots add column if not exists fc_lat double precision;
alter table public.spots add column if not exists fc_lon double precision;
alter table public.spots add column if not exists options jsonb default '{}'::jsonb;

create or replace function pg_temp.num(t text) returns numeric language sql immutable as $$
  select case when t ~ '^-?[0-9]+(\.[0-9]+)?$' then t::numeric end $$;
create or replace function pg_temp.ts(t text) returns timestamptz language sql immutable as $$
  select case when t ~ '^\d{4}-\d{2}-\d{2}' then t::timestamptz end $$;

-- Spots (cruncher pins + forecast / marine grid points from Glide)
insert into public.spots (name, region, kind, lat, lon, tz, facing, tide_offset, sort, options) values
 ('Hang Over','Cervantes','Ocean',-30.59799,115.09847,'Australia/Perth',270,0.57,1,'{"side":-1}'),
 ('Temples','Cervantes','Ocean',-30.60188,115.09793,'Australia/Perth',270,0.57,2,'{"side":-1}'),
 ('Looney Tunes','Cervantes','Ocean',-30.60272,115.09796,'Australia/Perth',270,0.57,3,'{"side":-1}'),
 ('Thirsty Point','Cervantes','Ocean',-30.50973,115.05866,'Australia/Perth',null,0.57,4,'{"flat":true}'),
 ('Kooks','Cervantes','Ocean',-30.52017,115.04373,'Australia/Perth',270,0.57,5,'{"pocket":0.6,"outer":true}'),
 ('Wedge','Cervantes','Ocean',-30.8285,115.1883,'Australia/Perth',270,0.57,6,'{}'),
 ('Green Head','Cervantes','Ocean',-30.0578,114.9526,'Australia/Perth',270,0.57,7,'{"outer":true}'),
 ('Red Head','Newcastle','Ocean',-33.01777,151.71427,'Australia/Sydney',140,1.01,11,'{"beach":true}'),
 ('Blacksmiths','Newcastle','Ocean',-33.07923,151.65819,'Australia/Sydney',80,1.01,12,'{"beach":true}'),
 ('Toowoon Bay','Newcastle','Ocean',-33.3605,151.5005,'Australia/Sydney',90,0.93,13,'{"beach":true}'),
 ('16 Footers','Newcastle','Lake',-33.03080,151.65055,'Australia/Sydney',195,null,14,'{"water":"lake"}'),
 ('Valentine','Newcastle','Lake',-33.01120,151.62827,'Australia/Sydney',265,null,15,'{"water":"lake"}'),
 ('Croudace Bay','Newcastle','Lake',-32.98944,151.63528,'Australia/Sydney',235,null,16,'{"water":"lake"}'),
 ('Pinnaroo','Perth','Ocean',-31.80426,115.72869,'Australia/Perth',270,null,21,'{}'),
 ('Seal Island','Perth','Ocean',-31.81229,115.70914,'Australia/Perth',270,null,22,'{"reef":0.6}'),
 ('Mettams','Perth','Ocean',-31.86804,115.75229,'Australia/Perth',270,null,23,'{}'),
 ('Dutch Inn','Perth','Ocean',-32.00626,115.75136,'Australia/Perth',270,null,24,'{}'),
 ('Swan River','Perth','River',-32.0200,115.8150,'Australia/Perth',null,null,25,'{"r":4.5,"water":"river"}')
on conflict (name) do nothing;

update public.spots s set fc_lat = pg_temp.num(r.data->>'Latitude')::float8, fc_lon = pg_temp.num(r.data->>'Longitude')::float8,
  cell = coalesce(r.data->>'Cell','sea'), tz = coalesce(r.data->>'TZ', s.tz)
from public.glide_raw r where r.source_table = 'HangOver Forecast' and r.data->>'Name' = s.name;
update public.spots s set marine_lat = pg_temp.num(r.data->>'Latitude')::float8, marine_lon = pg_temp.num(r.data->>'Longitude')::float8
from public.glide_raw r where r.source_table = 'HangOver MarineObs' and r.data->>'Location' = s.name;
update public.spots s set rules_notes = r.data->>'Rules Notes'
from public.glide_raw r where r.source_table = 'EC Spots' and r.data->>'Name' = s.name;
-- Perth spots: forecast at the pin, sea cell
update public.spots set fc_lat = lat, fc_lon = lon, marine_lat = lat, marine_lon = lon where region = 'Perth' and fc_lat is null;
update public.spots set rules_notes = 'Interim (Kev 30 Dec): S, SSE, SSW best · SW good · WSW, W OK · E no go' where region = 'Perth' and kind = 'Ocean';

-- Members
insert into public.members (email, name, photo_url, avatar_url, home_region, view_region, role, last_active, glide_row_id)
select lower(d->>'Email'), d->>'Name', d->>'Photo', d->>'Avatar', d->>'Home Region', d->>'View Region',
       'member' /* admins are set in the members table */,
       pg_temp.ts(d->>'Last Active'), d->>'🔒 Row ID'
from (select data d from public.glide_raw where source_table = 'Users') u
where coalesce(d->>'Email','') <> ''
on conflict (email) do nothing;

-- Location guides, spot maps, boards, award categories, live stations
insert into public.location_guides (spot, what_to_expect, what_it_does, what_it_needs, what_to_bring, day_banner, day_logo)
select d->>'Location', d->>'What to Expect', d->>'What it Does', d->>'What it Needs', d->>'What to Bring', d->>'Day Banner', d->>'Day Logo'
from (select data d from public.glide_raw where source_table = 'Location Guide') x
where coalesce(d->>'Location','') <> '' on conflict do nothing;

insert into public.spot_maps (spot, bounds, breaks, map_image)
select d->>'Spot', d->>'Bounds', d->>'Breaks', d->>'Map Image' from (select data d from public.glide_raw where source_table = 'Spot Maps') x
where coalesce(d->>'Spot','') <> '' on conflict do nothing;

insert into public.boards (name, title, kind, sort, region)
select d->>'Name', d->>'Title', coalesce(d->>'Kind','Waves'), pg_temp.num(d->>'Order')::int, d->>'Region'
from (select data d from public.glide_raw where source_table = 'Boards') x where coalesce(d->>'Name','') <> '' on conflict do nothing;

insert into public.award_categories (name, awarded_for)
select d->>'Name', d->>'Awarded For' from (select data d from public.glide_raw where source_table = 'Award Categories') x
where coalesce(d->>'Name','') <> '' on conflict do nothing;

insert into public.live_stations (name, feed_url)
select d->>'Name', d->>'Feed URL' from (select data d from public.glide_raw where source_table = 'Live Stations') x
where coalesce(d->>'Name','') <> '' on conflict do nothing;

-- Session log (hand logs + GPS rows)
insert into public.session_logs (glide_row_id, member_email, rider_name, location, started_at, session_end, wind_obs, wave_obs, comments,
  sail_size, board_size, board_type, rating, snapshot, track_file, top_speed_kn, distance_km, source)
select d->>'🔒 Row ID', lower(d->>'User ID'), d->>'Name', d->>'Location', pg_temp.ts(d->>'Time at location'), d->>'Session End',
  d->>'Wind Strength (Obs)', d->>'Wave Size (Obs)', d->>'Comments (Obs)', d->>'Sail Size', d->>'Board Size', d->>'Board Type',
  pg_temp.num(d->>'Session Rating'),
  case when left(coalesce(d->>'Snapshot',''),1) = '{' then (d->>'Snapshot')::jsonb end,
  d->>'Track File', pg_temp.num(d->>'Top Speed (kn)'), pg_temp.num(d->>'Distance (km)'), nullif(d->>'Source','')
from (select data d from public.glide_raw where source_table = 'WW Session Tracker') x
on conflict (glide_row_id) do nothing;

-- Uploads and results (template rows skipped)
insert into public.track_uploads (upload_id, member_email, rider_name, track_file, uploaded_by, uploaded_at, on_behalf_of, status)
select d->>'Upload ID', lower(d->>'Rider Email'), d->>'Rider Name', d->>'Track File', lower(d->>'Uploaded By'), pg_temp.ts(d->>'Uploaded At'),
  d->>'On Behalf Of', d->>'Status'
from (select data d from public.glide_raw where source_table = 'Track Uploads') x
where d->>'Upload ID' <> 'TEMPLATE' on conflict do nothing;

insert into public.upload_results (upload_id, member_email, status, result, updated_at)
select d->>'Upload ID', lower(d->>'Rider Email'), d->>'Status', d->>'Result', pg_temp.ts(d->>'Updated')
from (select data d from public.glide_raw where source_table = 'Upload Results') x
where coalesce(d->>'Upload ID','') not in ('','TEMPLATE');

-- GPS sessions
insert into public.track_sessions (session_key, session_group, part, member_email, rider_name, spot, region, session_date,
  start_local, end_local, start_utc, minutes, distance_km, top_speed_kn, best_10s_kn, planing_minutes, avg_planing_kn, runs, run_axis, wind_axis,
  sport, private, source_file, upload_id, conditions, tide, wind_dir, swell_dir, wind_kn, gust_kn, swell_m, swell_s, temp_c,
  waves, longest_wave_s, longest_wave_m, track_polyline, wave_rides, best_500m_kn, best_nm_kn, best_hour_kn, alpha_500_kn,
  gybes_made, gybes_dropped, gybe_streak, longest_run_m)
select d->>'Session Key', d->>'Session Group', d->>'Part', lower(d->>'Rider Email'), d->>'Rider Name', d->>'Spot', d->>'Region',
  (d->>'Date')::date, (d->>'Start')::timestamp, (d->>'End')::timestamp, pg_temp.ts(d->>'Start UTC'),
  pg_temp.num(d->>'Minutes'), pg_temp.num(d->>'Distance km'), pg_temp.num(d->>'Top Speed kn'), pg_temp.num(d->>'Best 10s kn'),
  pg_temp.num(d->>'Planing Minutes'), pg_temp.num(d->>'Avg Planing kn'), pg_temp.num(d->>'Runs')::int, pg_temp.num(d->>'Run Axis'), pg_temp.num(d->>'Wind Axis'),
  d->>'Sport', coalesce((d->>'Private')::boolean, false), d->>'Source File', d->>'Upload ID',
  d->>'Conditions', d->>'Tide', d->>'Wind Dir', d->>'Swell Dir', pg_temp.num(d->>'Wind kn'), pg_temp.num(d->>'Gust kn'),
  pg_temp.num(d->>'Swell m'), pg_temp.num(d->>'Swell s'), pg_temp.num(d->>'Temp C'),
  pg_temp.num(d->>'Waves')::int, pg_temp.num(d->>'Longest Wave s'), pg_temp.num(d->>'Longest Wave m'), d->>'Track', d->>'Wave Rides',
  pg_temp.num(d->>'Best 500m kn'), pg_temp.num(d->>'Best NM kn'), pg_temp.num(d->>'Best Hour kn'), pg_temp.num(d->>'Alpha 500 kn'),
  pg_temp.num(d->>'Gybes Made')::int, pg_temp.num(d->>'Gybes Dropped')::int, pg_temp.num(d->>'Gybe Streak')::int, pg_temp.num(d->>'Longest Run m')
from (select data d from public.glide_raw where source_table = 'Track Sessions') x
where coalesce(d->>'Rider Email','') not in ('','template@example.com') and d->>'Date' ~ '^\d{4}-'
on conflict do nothing;

-- Waves
insert into public.waves (wave_key, member_email, rider_name, spot, break, wave_date, wave_no, start_local, secs, metres, avg_kn, top_kn, turns,
  lat, lon, lat2, lon2, session_group, session_key, path_polyline)
select d->>'Wave Key', lower(d->>'Rider Email'), d->>'Rider Name', d->>'Spot', d->>'Break', (d->>'Date')::date, pg_temp.num(d->>'Wave No')::int,
  (d->>'Start')::timestamp, pg_temp.num(d->>'Secs'), pg_temp.num(d->>'Metres'), pg_temp.num(d->>'Avg kn'), pg_temp.num(d->>'Top kn'),
  pg_temp.num(d->>'Turns')::int, pg_temp.num(d->>'Lat')::float8, pg_temp.num(d->>'Lon')::float8, pg_temp.num(d->>'Lat2')::float8,
  pg_temp.num(d->>'Lon2')::float8, d->>'Session Group', d->>'Session Key', d->>'Path'
from (select data d from public.glide_raw where source_table = 'Waves') x
where coalesce(d->>'Wave Key','') <> '' and d->>'Rider Email' <> 'template@example.com' and d->>'Date' ~ '^\d{4}-'
on conflict do nothing;

-- News and nominations
insert into public.news (title, body, posted_by, poster_email, approved, photo_url, posted_at)
select d->>'Name', d->>'Body', d->>'Posted By', lower(d->>'Poster Email'), coalesce((d->>'Approved')::boolean,false), d->>'Photo', pg_temp.ts(d->>'Posted At')
from (select data d from public.glide_raw where source_table = 'WW News') x;

insert into public.nominations (name, voter_email, nominee_email, category, spot, reason, nominated_at)
select d->>'Name', lower(d->>'Voter Email'), lower(d->>'Nominee Email'), d->>'Category', d->>'Spot', d->>'Reason', pg_temp.ts(d->>'Nominated At')
from (select data d from public.glide_raw where source_table = 'WW Nominations') x;

select 'glide_raw' t, count(*) from public.glide_raw union all
select 'members', count(*) from public.members union all
select 'spots', count(*) from public.spots union all
select 'location_guides', count(*) from public.location_guides union all
select 'spot_maps', count(*) from public.spot_maps union all
select 'session_logs', count(*) from public.session_logs union all
select 'track_uploads', count(*) from public.track_uploads union all
select 'upload_results', count(*) from public.upload_results union all
select 'track_sessions', count(*) from public.track_sessions union all
select 'waves', count(*) from public.waves union all
select 'boards', count(*) from public.boards union all
select 'news', count(*) from public.news union all
select 'nominations', count(*) from public.nominations union all
select 'award_categories', count(*) from public.award_categories union all
select 'live_stations', count(*) from public.live_stations;
