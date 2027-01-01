-- 17_push.sql – web push subscriptions (Kev, 1 Jan 2027). One row per phone / browser that turned notifications on.
-- Members add / see / remove only their own; the ww-alerts job (service role) reads all and removes dead ones.
create table if not exists public.push_subs (
  id bigint generated always as identity primary key,
  member_id uuid not null references public.members(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device text check (char_length(device) <= 120),
  created_at timestamptz not null default now(),
  last_ok timestamptz
);
alter table public.push_subs enable row level security;
revoke all on public.push_subs from anon, authenticated;
grant select, insert, update, delete on public.push_subs to authenticated;
grant select, insert, update, delete on public.push_subs to service_role;
grant usage, select on all sequences in schema public to service_role;
drop policy if exists "push: own" on public.push_subs;
create policy "push: own" on public.push_subs for all to authenticated
  using (member_id = public.my_member_id()) with check (member_id = public.my_member_id());
-- save this device for the signed-in member (a phone that changes hands moves to the new member)
create or replace function public.ww_push_save(p_endpoint text, p_p256dh text, p_auth text, p_device text)
returns text language plpgsql security definer set search_path = public as $$
declare me uuid := public.my_member_id();
begin
  if me is null then raise exception 'Not a member'; end if;
  insert into public.push_subs (member_id, endpoint, p256dh, auth, device) values (me, p_endpoint, p_p256dh, p_auth, left(p_device, 120))
  on conflict (endpoint) do update set member_id = me, p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device, created_at = now();
  return 'saved';
end $$;
revoke all on function public.ww_push_save(text, text, text, text) from public, anon;
grant execute on function public.ww_push_save(text, text, text, text) to authenticated;
-- who gets push instead of email
alter table public.alert_config add column if not exists push_instead_of_email boolean not null default true;
select 'ok' as installed;
