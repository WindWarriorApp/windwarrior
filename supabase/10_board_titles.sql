-- 1 Jan 2027 (Kev): board titles per sport
alter table public.boards add column if not exists titles jsonb not null default '{}';
update public.boards set titles = titles || '{"SUP": "Stroke Master", "Surf": "Stroke Master"}' where name = 'Hang Over';
