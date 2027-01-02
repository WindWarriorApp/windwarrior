-- 19_news_posts.sql – members post news, live straight away (Kev, 2 Jan 2027).
-- ww_news_save: new post (id null) or edit your own (admin: any). Name, email and time are set here, not by the app.
-- ww_news_hide: take a post off News (approved = false, kept in the table). Own posts, or any as admin.
create or replace function public.ww_news_save(p_id bigint, p_title text, p_body text, p_photos text)
returns bigint language plpgsql security definer set search_path = public as $$
declare me public.members; n public.news; v_id bigint;
begin
  select * into me from public.members m
   where m.auth_user_id = auth.uid() or lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1;
  if me.id is null then raise exception 'Only members can post'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Add a title'; end if;
  if length(p_title) > 120 or length(coalesce(p_body, '')) > 4000 then raise exception 'Post is too long'; end if;
  if p_id is not null then select * into n from public.news where id = p_id; end if;
  if coalesce(p_photos, '') <> '' and not public.is_admin() and exists (select 1 from unnest(string_to_array(p_photos, '|')) x
       where x not like 'sb:' || auth.uid()::text || '/%'
         and x <> all (string_to_array(coalesce(n.photo_url, ''), '|'))) then   -- photos already on the post may stay
    raise exception 'Photos must be your own uploads'; end if;
  if p_id is null then
    insert into public.news (title, body, posted_by, poster_email, approved, photo_url, posted_at)
    values (trim(p_title), p_body, me.name, lower(coalesce(auth.jwt() ->> 'email', me.email)), true, nullif(p_photos, ''), now())
    returning id into v_id;
    return v_id;
  end if;
  if n.id is null then raise exception 'Post not found'; end if;
  if lower(coalesce(n.poster_email, '')) <> lower(coalesce(auth.jwt() ->> 'email', '')) and not public.is_admin() then
    raise exception 'You can only edit your own posts'; end if;
  update public.news set title = trim(p_title), body = p_body, photo_url = nullif(p_photos, '') where id = p_id;
  return p_id;
end $$;

create or replace function public.ww_news_hide(p_id bigint)
returns text language plpgsql security definer set search_path = public as $$
declare n public.news;
begin
  select * into n from public.news where id = p_id;
  if n.id is null then raise exception 'Post not found'; end if;
  if lower(coalesce(n.poster_email, '')) <> lower(coalesce(auth.jwt() ->> 'email', '')) and not public.is_admin() then
    raise exception 'You can only remove your own posts'; end if;
  update public.news set approved = false where id = p_id;
  return 'removed';
end $$;

revoke all on function public.ww_news_save(bigint, text, text, text) from public, anon;
revoke all on function public.ww_news_hide(bigint) from public, anon;
grant execute on function public.ww_news_save(bigint, text, text, text) to authenticated;
grant execute on function public.ww_news_hide(bigint) to authenticated;

-- Super admin (Kev): everything an admin can do, plus making / removing admins. Only Kev, by email.
alter table public.members drop constraint if exists members_role_check;
alter table public.members add constraint members_role_check check (role in ('member', 'admin', 'super'));
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m
                 where (m.auth_user_id = auth.uid() or lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')))
                   and m.role in ('admin', 'super'));
$$;
create or replace function public.is_super() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m
                 where (m.auth_user_id = auth.uid() or lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')))
                   and m.role = 'super');
$$;
create or replace function public.ww_set_role(p_member uuid, p_role text)
returns text language plpgsql security definer set search_path = public as $$
declare t public.members;
begin
  if not public.is_super() then raise exception 'Only the super admin can change admins'; end if;
  if p_role not in ('admin', 'member') then raise exception 'Role must be admin or member'; end if;
  select * into t from public.members where id = p_member;
  if t.id is null then raise exception 'Member not found'; end if;
  if t.role = 'super' then raise exception 'The super admin stays super admin'; end if;
  update public.members set role = p_role where id = p_member;
  return t.name || ' is now ' || p_role;
end $$;
revoke all on function public.ww_set_role(uuid, text) from public, anon;
grant execute on function public.is_super() to authenticated;
grant execute on function public.ww_set_role(uuid, text) to authenticated;
update public.members set role = 'super' where id = 'ba3db4da-47b1-4b44-a517-34b8c894b9e0' and role = 'admin';   -- Kevo
select name, role from public.members where role in ('admin', 'super');
