-- 26_live_history.sql (2 Jan 2027, Kev): live wind history for Mark's Point + Taree Airport station for Muddies.
-- 1) Taree Airport AWS (BOM 95784) = live estimate for Muddies (Old Bar). BOM feeds already carry ~3 days of readings.
insert into public.live_stations (name, feed_url) values
  ('Taree Airport', 'https://www.bom.gov.au/fwo/IDN60801/IDN60801.95784.json')
on conflict (name) do nothing;

-- 2) The Lake Macquarie YC (Mark's Point) feed only gives the current reading. Keep each reading in data.hist
--    (newest first, last 30 hours) so Croudace, Valentine and 16 Footers get a trace on the live chart.
create or replace function public.ww_collect() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare r record; n int := 0;
begin
  for r in select q.request_id, q.spot, q.feed, h.status_code, h.content
           from public.feed_requests q join net._http_response h on h.id = q.request_id loop
    if r.status_code = 200 and left(ltrim(r.content), 1) in ('{', '[') then
      insert into public.forecast_cache (spot, feed, fetched_at, data)
      values (r.spot, r.feed, now(), r.content::jsonb)
      on conflict (spot, feed) do update set
        data = case when excluded.data ? 'wlatest' then
                 excluded.data || jsonb_build_object('hist', (
                   select coalesce(jsonb_agg(e order by (e->>'t')::timestamptz desc), '[]'::jsonb) from (
                     select e from jsonb_array_elements(case when jsonb_typeof(forecast_cache.data->'hist') = 'array'
                                                            then forecast_cache.data->'hist' else '[]'::jsonb end) e
                       where (e->>'t')::timestamptz > now() - interval '30 hours'
                     union all
                     select jsonb_build_object('t', now(), 'kn', excluded.data->'wlatest', 'g', excluded.data->'wgust',
                                               'd', coalesce(excluded.data->'avgbearing', excluded.data->'bearing'))
                   ) x))
               else excluded.data end,
        fetched_at = excluded.fetched_at;
      n := n + 1;
    end if;
    delete from public.feed_requests where request_id = r.request_id;
  end loop;
  delete from public.feed_requests where requested_at < now() - interval '1 hour';
  insert into public.heartbeat (source) values ('collect:' || n);
  delete from public.heartbeat where at < now() - interval '30 days';
  return n;
end $$;
revoke all on function public.ww_collect() from public, anon, authenticated;
select 'installed' as ok;
