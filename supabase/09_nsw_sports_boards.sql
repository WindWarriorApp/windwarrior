-- 1 Jan 2027 (Kev): Muddies (Old Bar) new NSW spot, Toowoon Bay re-pinned on the reef, maps; King boards per sport
insert into public.spots (name, region, kind, lat, lon, fc_lat, fc_lon, marine_lat, marine_lon, tz, cell, facing, tide_offset, sort, options, rules_notes, active)
values ('Muddies', 'Newcastle', 'Ocean', -31.969228, 152.595597, -31.969228, 152.595597, -31.969228, 152.595597, 'Australia/Sydney', 'sea', 128, 1.01,
  (select coalesce(max(sort), 0) + 1 from public.spots where region = 'Newcastle'), '{}', 'Old Bar (Manning). Beach faces ~SE (128°). Facing-based interim rules; tide offset from Newcastle (approx.) – Kev to confirm.', true)
on conflict (name) do update set lat = excluded.lat, lon = excluded.lon, fc_lat = excluded.fc_lat, fc_lon = excluded.fc_lon, marine_lat = excluded.marine_lat, marine_lon = excluded.marine_lon, facing = excluded.facing;
update public.spots set lat = -33.361097, lon = 151.503331, fc_lat = -33.361097, fc_lon = 151.503331, marine_lat = -33.361097, marine_lon = 151.503331 where name = 'Toowoon Bay';
insert into public.spot_maps (spot, bounds, map_image) values
  ('Muddies', '-31.965319,-31.971720,152.591043,152.602988', 'muddies.jpg'),
  ('Toowoon Bay', '-33.359779,-33.362804,151.499076,151.505168', 'toowoon-bay.jpg')
on conflict (spot) do update set bounds = excluded.bounds, map_image = excluded.map_image;
-- which sports each board runs (Sail = windsurf boards everywhere; SUP at Hang Over, Back Beach, Wedge Island; Surf at Red Head, Blacksmiths)
alter table public.boards add column if not exists sports text[] not null default '{Windsurf}';
update public.boards set sports = '{Windsurf,SUP}'  where name in ('Hang Over', 'Wedge', 'Wedge Island');
update public.boards set sports = '{Windsurf,Surf}' where name in ('Red Head', 'Blacksmiths');
insert into public.boards (name, title, kind, sort, region, sports) values ('Muddies', 'King of Muddies', 'Waves', 13, 'Newcastle', '{Windsurf}')
on conflict (name) do nothing;
select public.ww_fetch('forecast') as fetches,
  (select string_agg(name || ' ' || array_to_string(sports, '/'), ', ' order by sort) from public.boards) boards,
  (select string_agg(name || ' #' || sort, ', ' order by sort) from public.spots where region = 'Newcastle') nsw;
