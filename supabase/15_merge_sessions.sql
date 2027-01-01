-- 15_merge_sessions.sql – merge two GPS sessions of the same rider, spot and day into one (Kev, 1 Jan 2027: Green Head 23/11/2026).
-- ww_merge_sessions(keep_id, drop_id): the later session is added onto the earlier one – track joined, wave rides renumbered,
-- totals added / best values kept, waves re-numbered, the second GPS session log folded into the first. Nothing else is touched.

create or replace function public.ww_poly_enc(v int) returns text language plpgsql immutable as $$
declare s text := ''; x bigint;
begin
  x := case when v < 0 then ~(v::bigint << 1) else (v::bigint << 1) end;
  while x >= 32 loop s := s || chr(((32 | (x & 31)) + 63)::int); x := x >> 5; end loop;
  return s || chr((x + 63)::int);
end $$;

-- returns the last absolute point (lat, lon in 1e-5 degrees) and the length of the first point's characters
create or replace function public.ww_poly_scan(p text, out last_lat int, out last_lon int, out first_lat int, out first_lon int, out first_len int)
language plpgsql immutable as $$
declare i int := 1; n int := length(p); b int; shift int; res bigint; d int; lat int := 0; lon int := 0; k int := 0;
begin
  while i <= n loop
    for part in 0..1 loop
      shift := 0; res := 0;
      loop b := ascii(substr(p, i, 1)) - 63; i := i + 1; res := res | ((b & 31)::bigint << shift); shift := shift + 5; exit when b < 32; end loop;
      d := case when (res & 1) = 1 then (~(res >> 1))::int else (res >> 1)::int end;
      if part = 0 then lat := lat + d; else lon := lon + d; end if;
    end loop;
    k := k + 1;
    if k = 1 then first_lat := lat; first_lon := lon; first_len := i - 1; end if;
  end loop;
  last_lat := lat; last_lon := lon;
end $$;

create or replace function public.ww_merge_sessions(keep_id bigint, drop_id bigint) returns text language plpgsql as $$
declare a public.track_sessions; b public.track_sessions; sa record; sb record; poly text; rides text; nA int;
begin
  select * into a from public.track_sessions where id = keep_id;
  select * into b from public.track_sessions where id = drop_id;
  if a.id is null or b.id is null then return 'not found'; end if;
  if a.rider_name <> b.rider_name or a.spot <> b.spot or a.session_date <> b.session_date then return 'not the same rider, spot and day'; end if;
  if b.start_utc < a.start_utc then return 'keep_id must be the earlier session'; end if;
  -- join the tracks: second track's first point re-based on the first track's last point
  sa := public.ww_poly_scan(a.track_polyline); sb := public.ww_poly_scan(b.track_polyline);
  poly := a.track_polyline || public.ww_poly_enc(sb.first_lat - sa.last_lat) || public.ww_poly_enc(sb.first_lon - sa.last_lon) || substr(b.track_polyline, sb.first_len + 1);
  -- wave rides: renumber the second session's rides (9th field) after the first's
  nA := coalesce(a.waves, 0);
  select string_agg(case when array_length(f, 1) >= 9 then array_to_string(f[1:8] || array[(coalesce(nullif(f[9], '')::int, o::int) + nA)::text], ',') else r end, ';' order by o)
    into rides from unnest(string_to_array(nullif(b.wave_rides, ''), ';')) with ordinality as t(r, o), lateral (select string_to_array(r, ',') as f) x;
  update public.waves set wave_no = wave_no + nA, session_group = a.session_group where session_key = b.session_key and session_group = b.session_group;
  update public.track_sessions set
    end_local = b.end_local, minutes = coalesce(a.minutes, 0) + coalesce(b.minutes, 0),
    distance_km = round((coalesce(a.distance_km, 0) + coalesce(b.distance_km, 0))::numeric, 1),
    top_speed_kn = greatest(a.top_speed_kn, b.top_speed_kn), best_10s_kn = greatest(a.best_10s_kn, b.best_10s_kn),
    planing_minutes = coalesce(a.planing_minutes, 0) + coalesce(b.planing_minutes, 0),
    avg_planing_kn = case when coalesce(a.planing_minutes, 0) + coalesce(b.planing_minutes, 0) > 0 then round(((coalesce(a.avg_planing_kn, 0) * coalesce(a.planing_minutes, 0) + coalesce(b.avg_planing_kn, 0) * coalesce(b.planing_minutes, 0)) / (coalesce(a.planing_minutes, 0) + coalesce(b.planing_minutes, 0)))::numeric, 1) end,
    runs = coalesce(a.runs, 0) + coalesce(b.runs, 0),
    waves = nA + coalesce(b.waves, 0), longest_wave_s = greatest(a.longest_wave_s, b.longest_wave_s), longest_wave_m = greatest(a.longest_wave_m, b.longest_wave_m),
    wave_rides = concat_ws(';', nullif(a.wave_rides, ''), rides), track_polyline = poly,
    best_500m_kn = greatest(a.best_500m_kn, b.best_500m_kn), best_nm_kn = greatest(a.best_nm_kn, b.best_nm_kn), best_hour_kn = greatest(a.best_hour_kn, b.best_hour_kn),
    alpha_500_kn = greatest(a.alpha_500_kn, b.alpha_500_kn), gybes_made = coalesce(a.gybes_made, 0) + coalesce(b.gybes_made, 0),
    gybes_dropped = coalesce(a.gybes_dropped, 0) + coalesce(b.gybes_dropped, 0), gybe_streak = greatest(a.gybe_streak, b.gybe_streak),
    longest_run_m = greatest(a.longest_run_m, b.longest_run_m), source_file = a.source_file || ' + ' || b.source_file, part = null
  where id = a.id;
  -- GPS session logs: fold the second into the first (only cruncher-made logs with nothing added by the rider)
  update public.session_logs l set session_end = (select s.session_end from public.session_logs s where s.source = 'GPS' and s.rider_name = b.rider_name and s.location = b.spot and s.started_at = b.start_utc),
      distance_km = round((coalesce(l.distance_km, 0) + coalesce(b.distance_km, 0))::numeric, 1), top_speed_kn = greatest(l.top_speed_kn, b.top_speed_kn)
    where l.source = 'GPS' and l.rider_name = a.rider_name and l.location = a.spot and l.started_at = a.start_utc;
  delete from public.session_logs s where s.source = 'GPS' and s.rider_name = b.rider_name and s.location = b.spot and s.started_at = b.start_utc
    and coalesce(s.comments, '') = '' and (s.photos is null or s.photos::text in ('{}', '[]', 'null'));
  delete from public.track_sessions where id = b.id;
  return 'merged ' || b.id || ' into ' || a.id || ': ' || (nA + coalesce(b.waves, 0)) || ' waves';
end $$;
revoke all on function public.ww_merge_sessions(bigint, bigint) from public, anon, authenticated;
