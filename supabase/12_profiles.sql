-- 1 Jan 2027 (Kev): member profiles – avatar, blurb, home breaks, sports, quiver (visible to members);
-- weight band + lowest wind (private to the member); avatars store; members edit only their own profile fields.

alter table public.members
  add column if not exists blurb text,
  add column if not exists home_spots text[] not null default '{}',
  add column if not exists sports text[] not null default '{Windsurf}',
  add column if not exists quiver jsonb not null default '[]';
do $$ begin
  alter table public.members add constraint members_blurb_len check (blurb is null or length(blurb) <= 300);
exception when duplicate_object then null; end $$;

create or replace function public.my_member_id() returns uuid
language sql stable security definer set search_path = public as $$
  select m.id from public.members m
  where m.auth_user_id = auth.uid() or lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  order by (m.auth_user_id = auth.uid()) desc nulls last limit 1;
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m
                 where (m.auth_user_id = auth.uid() or lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')))
                   and m.role = 'admin');
$$;
grant execute on function public.my_member_id(), public.is_admin() to authenticated;

-- members: only these profile fields are editable, only on your own row (Kev as admin: anyone's)
revoke insert, update, delete on public.members from authenticated, anon;
grant update (blurb, home_spots, sports, quiver, avatar_url) on public.members to authenticated;
drop policy if exists "members: edit own profile" on public.members;
create policy "members: edit own profile" on public.members for update to authenticated
  using (id = public.my_member_id() or public.is_admin())
  with check (id = public.my_member_id() or public.is_admin());

-- private profile details: only the member can see or change them
create table if not exists public.member_private (
  member_id uuid primary key references public.members(id) on delete cascade,
  weight_band text check (weight_band in ('under 75', '75-90', 'over 90')),
  min_wind_kn int check (min_wind_kn between 5 and 40),
  updated_at timestamptz not null default now()
);
alter table public.member_private enable row level security;
revoke all on public.member_private from anon;
grant select, insert, update on public.member_private to authenticated;
drop policy if exists "private: own only" on public.member_private;
create policy "private: own only" on public.member_private for all to authenticated
  using (member_id = public.my_member_id()) with check (member_id = public.my_member_id());

-- avatars: private store, members can see; folder = member id; own folder (or admin) can upload / replace / remove
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "avatars: members read" on storage.objects;
create policy "avatars: members read" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and public.is_member());
drop policy if exists "avatars: own or admin upload" on storage.objects;
create policy "avatars: own or admin upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and ((storage.foldername(name))[1] = public.my_member_id()::text or public.is_admin()));
drop policy if exists "avatars: own or admin update" on storage.objects;
create policy "avatars: own or admin update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = public.my_member_id()::text or public.is_admin()));
drop policy if exists "avatars: own or admin delete" on storage.objects;
create policy "avatars: own or admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = public.my_member_id()::text or public.is_admin()));

select (select count(*) from information_schema.columns where table_name = 'members' and column_name in ('blurb','home_spots','sports','quiver')) new_cols,
       (select count(*) from pg_policies where policyname like 'avatars:%') avatar_policies,
       (select rowsecurity from pg_tables where tablename = 'member_private') private_rls,
       (select string_agg(privilege_type || ':' || column_name, ',') from information_schema.column_privileges
          where table_name = 'members' and grantee = 'authenticated' and privilege_type = 'UPDATE') editable;
