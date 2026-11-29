-- DESFAZER o envio das 18:30 da Planilha de clientes (migration 20261128296000_planilha_dia_envio).
-- Para só PARAR o envio sem desfazer nada: update public.planilha_dia_envio_config set ativo = false;
-- Este arquivo tira o agendador e a função dos dados. As tabelas planilha_dia_envio_config e planilha_dia_envios FICAM
-- (o registro do que já foi mandado). A função planilha-dia-envio do Supabase sai à parte: supabase functions delete.
-- Rodar perto do segundo 30 do minuto.
begin;
set local lock_timeout = '5s';
select cron.unschedule(jobid) from cron.job where jobname = 'planilha-dia-envio';
drop function if exists public.planilha_dia_envio_dados(uuid, date);
delete from supabase_migrations.schema_migrations where version = '20261128296000';
notify pgrst, 'reload schema';
commit;
