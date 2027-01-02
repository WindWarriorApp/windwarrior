-- 21 (2 Jan 2027): allow Foil and Kite sessions / uploads (v46 added Foil to the app; the 07 check only allowed Windsurf, SUP, Surf)
alter table public.session_logs  drop constraint if exists session_logs_sport_chk;
alter table public.session_logs  add constraint session_logs_sport_chk  check (sport in ('Windsurf', 'Foil', 'Kite', 'SUP', 'Surf'));
alter table public.track_uploads drop constraint if exists track_uploads_sport_chk;
alter table public.track_uploads add constraint track_uploads_sport_chk check (sport is null or sport in ('Windsurf', 'Foil', 'Kite', 'SUP', 'Surf'));
