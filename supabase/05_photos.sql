-- WindWarrior · session photos (members-only store; riders manage their own)
alter table public.session_logs add column if not exists photos text[] not null default '{}';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "photos: members read" on storage.objects;
create policy "photos: members read" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.is_member());
drop policy if exists "photos: upload own" on storage.objects;
create policy "photos: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_member() and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "photos: delete own" on storage.objects;
create policy "photos: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

select (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'photos:%') as photo_policies,
       (select public from storage.buckets where id = 'photos') as bucket_public,
       (select count(*) from information_schema.columns where table_name = 'session_logs' and column_name = 'photos') as photos_column;
