-- 16_session_delete.sql – riders delete their own sessions (Kev, 1 Jan 2027). Admin can delete anyone's.
-- Editing uses the existing "own logs update" policy on session_logs (04_member_writes.sql).
-- ww_delete_session(log id, also_track): removes the session log and, if asked, its GPS track session + waves
-- (the cruncher's rows, which members can't delete directly). Kings boards update on the next load.
create or replace function public.ww_delete_session(p_log bigint, p_track boolean default true)
returns text language plpgsql security definer set search_path = public as $$
declare l public.session_logs; t public.track_sessions; me text := lower(coalesce(auth.jwt() ->> 'email', '')); z text; nw int := 0; nt int := 0;
begin
  select * into l from public.session_logs where id = p_log;
  if l.id is null then raise exception 'Session not found'; end if;
  if lower(coalesce(l.member_email, '')) <> me and not public.is_admin() then raise exception 'You can only delete your own sessions'; end if;
  if p_track then
    select coalesce(tz, 'Australia/Perth') into z from public.spots where name = l.location;
    select * into t from public.track_sessions
      where lower(member_email) = lower(l.member_email) and spot = l.location
        and session_date = (l.started_at at time zone coalesce(z, 'Australia/Perth'))::date
      order by abs(extract(epoch from (start_utc::timestamptz - l.started_at))) limit 1;
    if t.id is not null then
      delete from public.waves where session_group = t.session_group and lower(member_email) = lower(t.member_email) and spot = t.spot;
      get diagnostics nw = row_count;
      delete from public.track_sessions where id = t.id; nt := 1;
    end if;
  end if;
  delete from public.session_logs where id = l.id;
  return 'deleted session' || case when nt = 1 then ' + GPS track (' || nw || ' waves)' else '' end;
end $$;
revoke all on function public.ww_delete_session(bigint, boolean) from public, anon;
grant execute on function public.ww_delete_session(bigint, boolean) to authenticated;
select 'ok' as installed;
