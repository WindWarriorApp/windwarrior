-- WindWarrior · Supabase schema v1 (31 Dec 2026)
-- Every table has Row Level Security on. Only signed-in members can read;
-- writes happen through the server (service role) until member features are built.

create extension if not exists pgcrypto;

-- Archive: every Glide row, exactly as exported (31 Dec 2026)
create table if not exists public.glide_raw (
  id bigint generated always as identity primary key,
  source_table text not null,
  row_no int not null,
  data jsonb not null,
  unique (source_table, row_no)
);

create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  email text unique not null,
  name text,
  photo_url text,
  avatar_url text,
  home_region text,
  view_region text,
  role text not null default 'member' check (role in ('member','admin')),
  last_active timestamptz,
  glide_row_id text,
  created_at timestamptz not null default now()
);

create table if not exists public.spots (
  name text primary key,
  region text not null,              -- Cervantes | Newcastle | Perth
  kind text,                         -- Ocean | Lake | River
  lat double precision,
  lon double precision,
  marine_lat double precision,
  marine_lon double precision,
  tz text not null default 'Australia/Perth',
  cell text default 'sea',
  facing int,
  tide_offset numeric,
  rules_notes text,
  sort int,
  active boolean not null default true
);

create table if not exists public.location_guides (
  spot text primary key references public.spots(name) on update cascade,
  what_to_expect text, what_it_does text, what_it_needs text, what_to_bring text,
  day_banner text, day_logo text
);

create table if not exists public.spot_maps (
  spot text primary key,
  bounds text, breaks text, map_image text
);

create table if not exists public.session_logs (
  id bigint generated always as identity primary key,
  glide_row_id text unique,
  member_email text,
  rider_name text,
  location text,
  started_at timestamptz,
  session_end text,
  wind_obs text, wave_obs text, comments text,
  sail_size text, board_size text, board_type text,
  rating numeric,
  snapshot jsonb,
  track_file text,
  top_speed_kn numeric,
  distance_km numeric,
  source text,
  created_at timestamptz not null default now()
);

create table if not exists public.track_uploads (
  upload_id text primary key,
  member_email text, rider_name text, track_file text,
  uploaded_by text, uploaded_at timestamptz, on_behalf_of text, status text
);

create table if not exists public.upload_results (
  id bigint generated always as identity primary key,
  upload_id text, member_email text, status text, result text, updated_at timestamptz
);

create table if not exists public.track_sessions (
  id bigint generated always as identity primary key,
  session_key text not null,
  session_group text,
  part text,
  member_email text, rider_name text,
  spot text, region text,
  session_date date,
  start_local timestamp, end_local timestamp, start_utc timestamptz,
  minutes numeric, distance_km numeric, top_speed_kn numeric, best_10s_kn numeric,
  planing_minutes numeric, avg_planing_kn numeric, runs int, run_axis numeric, wind_axis numeric,
  sport text, private boolean default false, source_file text, upload_id text,
  conditions text, tide text, wind_dir text, swell_dir text,
  wind_kn numeric, gust_kn numeric, swell_m numeric, swell_s numeric, temp_c numeric,
  waves int, longest_wave_s numeric, longest_wave_m numeric,
  track_polyline text, wave_rides text,
  best_500m_kn numeric, best_nm_kn numeric, best_hour_kn numeric, alpha_500_kn numeric,
  gybes_made int, gybes_dropped int, gybe_streak int, longest_run_m numeric,
  unique (session_key, start_utc)
);

create table if not exists public.waves (
  wave_key text primary key,
  member_email text, rider_name text,
  spot text, break text,
  wave_date date, wave_no int, start_local timestamp,
  secs numeric, metres numeric, avg_kn numeric, top_kn numeric, turns int,
  lat double precision, lon double precision, lat2 double precision, lon2 double precision,
  session_group text, session_key text, path_polyline text
);

create table if not exists public.boards (
  name text primary key,             -- break / spot
  title text not null,
  kind text not null default 'Waves' check (kind in ('Waves','Speed')),
  sort int,
  region text
);

create table if not exists public.news (
  id bigint generated always as identity primary key,
  title text, body text, posted_by text, poster_email text,
  approved boolean default false, photo_url text, posted_at timestamptz
);

create table if not exists public.award_categories (
  name text primary key, awarded_for text
);

create table if not exists public.nominations (
  id bigint generated always as identity primary key,
  name text, voter_email text, nominee_email text, category text,
  spot text, reason text, nominated_at timestamptz
);

create table if not exists public.live_stations (
  name text primary key, feed_url text
);

-- Filled by the scheduled fetcher (Apps Script / Cloudflare): raw JSON per spot
create table if not exists public.forecast_cache (
  spot text not null,
  feed text not null,                -- wind | marine | live
  fetched_at timestamptz not null default now(),
  data jsonb not null,
  primary key (spot, feed)
);

-- Keep-alive heartbeat (stops the Free project pausing)
create table if not exists public.heartbeat (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  source text
);

-- Row Level Security on everything
do $$ declare t text; begin
  foreach t in array array['glide_raw','members','spots','location_guides','spot_maps','session_logs',
    'track_uploads','upload_results','track_sessions','waves','boards','news','award_categories',
    'nominations','live_stations','forecast_cache','heartbeat'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- Is the signed-in person a member?
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m
                 where m.auth_user_id = auth.uid()
                    or lower(m.email) = lower(coalesce(auth.jwt() ->> 'email','')));
$$;
grant execute on function public.is_member() to authenticated;

-- Members can read the crew's data (closed group); the archive and heartbeat stay server-only
do $$ declare t text; begin
  foreach t in array array['members','spots','location_guides','spot_maps','session_logs','track_sessions',
    'waves','boards','news','award_categories','nominations','live_stations','forecast_cache','track_uploads','upload_results'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "members read" on public.%I', t);
    execute format('create policy "members read" on public.%I for select to authenticated using (public.is_member())', t);
  end loop;
end $$;

-- Private sessions are only visible to their rider
drop policy if exists "members read" on public.track_sessions;
create policy "members read" on public.track_sessions for select to authenticated
  using (public.is_member() and (not private or lower(member_email) = lower(auth.jwt() ->> 'email')));

-- Uploads and their results: each rider sees their own
drop policy if exists "members read" on public.track_uploads;
create policy "own uploads" on public.track_uploads for select to authenticated
  using (lower(member_email) = lower(auth.jwt() ->> 'email') or lower(uploaded_by) = lower(auth.jwt() ->> 'email'));
drop policy if exists "members read" on public.upload_results;
create policy "own results" on public.upload_results for select to authenticated
  using (lower(member_email) = lower(auth.jwt() ->> 'email'));
