-- 1 Jan 2027: cruncher writes run / wind axis as a label, e.g. '30°/210° (NNE–SSW)'
alter table public.track_sessions alter column run_axis type text using run_axis::text, alter column wind_axis type text using wind_axis::text;
