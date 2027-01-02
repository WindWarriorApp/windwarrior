-- 22 (2 Jan 2027, Kev): Prone foil (tow / prone) as its own sport; Foil = wing. Kings: Kite tab, King of Kings Wind (Sail+Foil+Kite) / Surf (SUP+Surf+Prone foil).
alter table public.session_logs  drop constraint if exists session_logs_sport_chk;
alter table public.session_logs  add constraint session_logs_sport_chk  check (sport in ('Windsurf', 'Foil', 'Kite', 'SUP', 'Surf', 'ProneFoil'));
alter table public.track_uploads drop constraint if exists track_uploads_sport_chk;
alter table public.track_uploads add constraint track_uploads_sport_chk check (sport is null or sport in ('Windsurf', 'Foil', 'Kite', 'SUP', 'Surf', 'ProneFoil'));
-- wind craft (Foil, Kite) on every wave board; Prone foil wherever SUP / Surf already run, and at Le Morne
update public.boards set sports = (select array_agg(distinct x) from unnest(sports || '{Foil,Kite}'::text[]) x) where kind = 'Waves';
update public.boards set sports = (select array_agg(distinct x) from unnest(sports || '{ProneFoil}'::text[]) x) where kind = 'Waves' and (sports && '{SUP,Surf}'::text[] or region = 'Mauritius');
-- Marcus's Christmas tow session is prone foil
update public.session_logs set sport = 'ProneFoil' where id = 84 and rider_name = 'Marcus';
select name, sports::text from public.boards order by sort;
