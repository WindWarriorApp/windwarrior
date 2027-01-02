-- 24_activity.sql (2 Jan 2027, Kev): admin view of who has signed in and what they've done. Admins / super admin only.
create or replace function public.ww_member_activity()
returns table (member_id uuid, name text, role text, first_sign_in timestamptz, last_sign_in timestamptz, devices int, device_list text,
  sessions int, last_session timestamptz, gps_sessions int, uploads int, last_upload timestamptz, news_posts int, alerts int,
  profile_done boolean)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return query
  select m.id, m.name, m.role,
    u.created_at, u.last_sign_in_at,
    (select count(*)::int from public.push_subs s where s.member_id = m.id),
    (select string_agg(distinct s.device, ', ') from public.push_subs s where s.member_id = m.id),
    (select count(*)::int from public.session_logs l where lower(l.member_email) = lower(m.email)),
    (select max(l.started_at) from public.session_logs l where lower(l.member_email) = lower(m.email)),
    (select count(*)::int from public.track_sessions t where lower(t.member_email) = lower(m.email)),
    (select count(*)::int from public.track_uploads t where lower(t.member_email) = lower(m.email) and t.uploaded_at > '2026-12-31'),
    (select max(t.uploaded_at) from public.track_uploads t where lower(t.member_email) = lower(m.email)),
    (select count(*)::int from public.news n where lower(n.poster_email) = lower(m.email) and n.approved),
    (select count(*)::int from public.member_alerts a where a.member_id = m.id and a.active),
    (m.blurb is not null or m.avatar_url is not null or coalesce(array_length(m.home_spots, 1), 0) > 0)
  from public.members m
  left join auth.users u on u.id = m.auth_user_id or lower(u.email) = lower(m.email)
  order by u.last_sign_in_at desc nulls last, m.name;
end $$;
revoke all on function public.ww_member_activity() from public, anon;
grant execute on function public.ww_member_activity() to authenticated;
select 'ok' installed;
