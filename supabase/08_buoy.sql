-- 1 Jan 2027: live wave buoys off Jurien (UWA buoys, via the AODN national wave data service – open data, credit UWA / AODN)
-- Jurien FAD 29 (Spotter, ~-30.31 114.59), Jurien Bay Offshore (~40 m) and Inshore (~26 m) Smart Moorings (~-30.34 114.94–114.97)
create or replace function public.ww_fetch_buoy() returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare rid bigint;
begin
  rid := net.http_get(
    'https://geoserver-123.aodn.org.au/geoserver/ows?service=WFS&version=1.0.0&request=GetFeature'
    || '&typeName=aodn:aodn_wave_nrt_v2_timeseries_map&outputFormat=application/json&maxFeatures=150'
    || '&propertyName=site_name,TIME,significant_wave_height,peak_wave_period,peak_wave_direction,wave_mean_period'
    || '&bbox=114.5,-30.45,115.1,-30.25',
    headers := '{"User-Agent":"WindWarrior/1.0 (members app)"}'::jsonb, timeout_milliseconds := 120000);
  insert into public.feed_requests values (rid, 'Jurien buoys', 'buoy');
  return rid;
end $$;
revoke all on function public.ww_fetch_buoy() from public, anon, authenticated;
select cron.unschedule(jobname) from cron.job where jobname = 'ww-buoy';
select cron.schedule('ww-buoy', '20,50 * * * *', $$select public.ww_fetch_buoy()$$);
select public.ww_fetch_buoy() as buoy_req;
