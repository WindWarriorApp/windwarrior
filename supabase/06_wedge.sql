-- 1 Jan 2027 (Kev): Back Beach (Wedge) re-pinned, new Wedge Island spot, Cervantes order, satellite maps
update public.spots set lat = -30.796106, lon = 115.189172, fc_lat = -30.796106, fc_lon = 115.189172,
  marine_lat = -30.796106, marine_lon = 115.189172, facing = 260, sort = 7 where name = 'Wedge';
update public.spots set sort = 6 where name = 'Green Head';
insert into public.spots (name, region, kind, lat, lon, fc_lat, fc_lon, marine_lat, marine_lon, tz, cell, facing, tide_offset, sort, options, rules_notes, active)
values ('Wedge Island', 'Cervantes', 'Ocean', -30.823772, 115.193886, -30.823772, 115.193886, -30.823772, 115.193886,
  'Australia/Perth', 'sea', 190, 0.57, 8, '{}', 'Faces ~S (190°). Interim facing rules: best NE–ESE and WSW–NNW, SSE–SW onshore no go, N offshore no go – Kev to confirm.', true)
on conflict (name) do update set lat = excluded.lat, lon = excluded.lon, fc_lat = excluded.fc_lat, fc_lon = excluded.fc_lon,
  marine_lat = excluded.marine_lat, marine_lon = excluded.marine_lon, facing = excluded.facing, sort = excluded.sort, rules_notes = excluded.rules_notes;
insert into public.spot_maps (spot, bounds, map_image) values
  ('Wedge', '-30.789034,-30.801647,115.174914,115.195827', 'wedge.jpg'),
  ('Wedge Island', '-30.819515,-30.833366,115.183307,115.208333', 'wedge-island.jpg')
on conflict (spot) do update set bounds = excluded.bounds, map_image = excluded.map_image;
select public.ww_fetch('forecast') as fetches_queued;
