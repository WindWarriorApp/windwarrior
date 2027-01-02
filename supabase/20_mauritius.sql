-- 20_mauritius.sql (2 Jan 2027, Kev): Mauritius tab – Manawa (Le Morne); Norway tab waits for its spot.
-- Sports there: Sail, Foil (prone tow-boogie + wing), Surf. Facing ~215° (SSW–SW) is a stand-in until locals fill the spot doc.
insert into public.spots (name, region, kind, lat, lon, fc_lat, fc_lon, marine_lat, marine_lon, tz, cell, facing, tide_offset, sort, options, rules_notes, active)
values ('Manawa', 'Mauritius', 'Ocean', -20.479797, 57.305239, -20.479797, 57.305239, -20.479797, 57.305239,
  'Indian/Mauritius', 'sea', 215, 0, 40, '{}', 'Le Morne outer reef, SW corner. Stand-in facing rules (reef faces ~215°) – locals to confirm.', true)
on conflict (name) do update set lat = excluded.lat, lon = excluded.lon, fc_lat = excluded.fc_lat, fc_lon = excluded.fc_lon,
  marine_lat = excluded.marine_lat, marine_lon = excluded.marine_lon, region = excluded.region, tz = excluded.tz, facing = excluded.facing, sort = excluded.sort, rules_notes = excluded.rules_notes;
-- satellite backdrop from Kev's grid capture (bounds N,S,W,E)
insert into public.spot_maps (spot, bounds, map_image) values ('Manawa', '-20.464130,-20.484301,57.299865,57.324932', 'manawa.jpg')
on conflict (spot) do update set bounds = excluded.bounds, map_image = excluded.map_image;
-- Kings board (placeholder title – Kev to name)
insert into public.boards (name, title, kind, sort, region, sports) values ('Manawa', 'King of Manawa', 'Waves', 40, 'Mauritius', '{Windsurf,Foil,Surf}')
on conflict (name) do update set region = excluded.region, sports = excluded.sports, sort = excluded.sort;
-- live wind: Plaisance airport METAR (public aviation weather, ~40 km E of Le Morne) – shown as an estimate
insert into public.live_stations (name, feed_url) values ('Plaisance airport', 'https://aviationweather.gov/api/data/metar?ids=FIMP&format=json&hours=8')
on conflict (name) do update set feed_url = excluded.feed_url;
select public.ww_fetch('forecast') as forecast_queued, public.ww_fetch('live') as live_queued;

-- Platin Rouge (Kev 2 Jan): inner break beside the main pass, left-hander on S–SW swell 0.5–2 m, best around high tide (shallow reef at low),
-- boat or ~25 min paddle, strong channel currents on the return.
insert into public.spots (name, region, kind, lat, lon, fc_lat, fc_lon, marine_lat, marine_lon, tz, cell, facing, tide_offset, sort, options, rules_notes, active)
values ('Platin Rouge', 'Mauritius', 'Ocean', -20.476883, 57.308003, -20.476883, 57.308003, -20.476883, 57.308003,
  'Indian/Mauritius', 'sea', 200, 0, 41, '{}', 'Inner break beside the main pass at Le Morne. Left-hander on S–SW swell (0.5–2 m). Best around high tide – reef shallow at low. Boat or ~25 min paddle; strong channel currents on the return.', true)
on conflict (name) do update set lat = excluded.lat, lon = excluded.lon, fc_lat = excluded.fc_lat, fc_lon = excluded.fc_lon,
  marine_lat = excluded.marine_lat, marine_lon = excluded.marine_lon, region = excluded.region, tz = excluded.tz, facing = excluded.facing, sort = excluded.sort, rules_notes = excluded.rules_notes;
insert into public.spot_maps (spot, bounds, map_image) values ('Platin Rouge', '-20.464130,-20.484301,57.299865,57.324932', 'platin-rouge.jpg')
on conflict (spot) do update set bounds = excluded.bounds, map_image = excluded.map_image;
insert into public.boards (name, title, kind, sort, region, sports) values ('Platin Rouge', 'King of Platin Rouge', 'Waves', 41, 'Mauritius', '{Windsurf,Foil,Surf}')
on conflict (name) do update set region = excluded.region, sports = excluded.sports, sort = excluded.sort;
select public.ww_fetch('forecast') as forecast_queued;

-- One Eye (Kev 2 Jan): take-off on the long left below Pointe Sud Ouest, 20°27'57.36"S 57°18'08.84"E.
insert into public.spots (name, region, kind, lat, lon, fc_lat, fc_lon, marine_lat, marine_lon, tz, cell, facing, tide_offset, sort, options, rules_notes, active)
values ('One Eye', 'Mauritius', 'Ocean', -20.465933, 57.302456, -20.465933, 57.302456, -20.465933, 57.302456,
  'Indian/Mauritius', 'sea', 250, 0, 42, '{}', 'Le Morne, Pointe Sud Ouest. Long left along the western reef. Stand-in facing rules (reef faces ~250°) – locals to confirm.', true)
on conflict (name) do update set lat = excluded.lat, lon = excluded.lon, fc_lat = excluded.fc_lat, fc_lon = excluded.fc_lon,
  marine_lat = excluded.marine_lat, marine_lon = excluded.marine_lon, region = excluded.region, tz = excluded.tz, facing = excluded.facing, sort = excluded.sort, rules_notes = excluded.rules_notes;
insert into public.spot_maps (spot, bounds, map_image) values ('One Eye', '-20.457733,-20.477178,57.291465,57.316685', 'one-eye.jpg')
on conflict (spot) do update set bounds = excluded.bounds, map_image = excluded.map_image;
insert into public.boards (name, title, kind, sort, region, sports) values ('One Eye', 'King of One Eye', 'Waves', 42, 'Mauritius', '{Windsurf,Foil,Surf}')
on conflict (name) do update set region = excluded.region, sports = excluded.sports, sort = excluded.sort;
select public.ww_fetch('forecast') as forecast_queued;

-- Direction tables from Kev's notes (2 Jan): ESE–SE trades blow cross-offshore (best), E / SSE good, ENE / S ok, the rest no go.
-- Manawa: S–SW groundswell 12 s+, fun 1–3 m, holds 4–6 m+; season May–Oct; channel current – return hard above ~4 m. (Swell not scored yet outside Cervantes.)
update public.spots set options = options || '{"dirs": {"best": ["ESE","SE"], "good": ["E","SSE"], "ok": ["ENE","S"]}}'::jsonb,
  rules_notes = case name when 'Manawa' then 'Exposed outer-reef left, 0.8–2 km off Le Morne SW tip; long rolling walls into a deep channel (softer than One Eye). Best S–SW groundswell 12 s+, fun 1–3 m, holds 4–6 m+. ESE–SE trades cross-offshore, 15–25+ kn. Season May–Oct. Launch Kite Lagoon / La Pointe; strong outbound channel current – return hard above ~4 m.' else rules_notes end
where name in ('Manawa', 'Platin Rouge', 'One Eye');
select name, options, left(rules_notes, 60) from public.spots where region = 'Mauritius' order by sort;
