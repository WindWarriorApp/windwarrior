-- WindWarrior · members can log their own sessions and upload their own tracks
-- Session log: insert / update / delete only your own rows
grant insert, update, delete on public.session_logs to authenticated;
grant insert on public.track_uploads to authenticated;
grant usage on all sequences in schema public to authenticated;

drop policy if exists "own logs insert" on public.session_logs;
create policy "own logs insert" on public.session_logs for insert to authenticated
  with check (public.is_member() and lower(member_email) = lower(auth.jwt() ->> 'email'));
drop policy if exists "own logs update" on public.session_logs;
create policy "own logs update" on public.session_logs for update to authenticated
  using (lower(member_email) = lower(auth.jwt() ->> 'email'))
  with check (lower(member_email) = lower(auth.jwt() ->> 'email'));
drop policy if exists "own logs delete" on public.session_logs;
create policy "own logs delete" on public.session_logs for delete to authenticated
  using (lower(member_email) = lower(auth.jwt() ->> 'email'));

-- Track uploads: a member adds their own; the cruncher (server) processes them
drop policy if exists "own uploads insert" on public.track_uploads;
create policy "own uploads insert" on public.track_uploads for insert to authenticated
  with check (public.is_member() and lower(uploaded_by) = lower(auth.jwt() ->> 'email') and lower(member_email) = lower(auth.jwt() ->> 'email'));

-- Private storage bucket for track files (GPX / FIT / TCX / zip), 50 MB each, files under <user id>/
insert into storage.buckets (id, name, public, file_size_limit)
values ('tracks', 'tracks', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "tracks: members upload own" on storage.objects;
create policy "tracks: members upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'tracks' and public.is_member() and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "tracks: read own" on storage.objects;
create policy "tracks: read own" on storage.objects for select to authenticated
  using (bucket_id = 'tracks' and (storage.foldername(name))[1] = auth.uid()::text);

select (select count(*) from pg_policies where tablename in ('session_logs','track_uploads')) as table_policies,
       (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'tracks:%') as storage_policies,
       (select public from storage.buckets where id = 'tracks') as bucket_public;
