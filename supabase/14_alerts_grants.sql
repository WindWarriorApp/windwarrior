-- 14_alerts_grants.sql – the ww-alerts Edge Function runs as service_role; this project doesn't auto-grant new tables.
grant select, insert, update, delete on public.member_alerts, public.alert_sent, public.alert_config to service_role;
grant select on public.member_private, public.members, public.spots, public.forecast_cache to service_role;
grant usage, select on all sequences in schema public to service_role;
select has_table_privilege('service_role','public.alert_config','select') as cfg_ok,
       has_table_privilege('service_role','public.member_private','select') as priv_ok,
       has_table_privilege('service_role','public.forecast_cache','select') as fc_ok;
