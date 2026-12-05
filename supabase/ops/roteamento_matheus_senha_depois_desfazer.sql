-- DESFAZER o rever da senha que chega depois (migration 20261205150000_roteamento_matheus_senha_depois).
-- Para só PARAR: update public.roteamento_matheus_config set rever_min = 0, atualizado_em = now();
-- Os clientes que já passaram NÃO voltam sozinhos. Para devolver (o gatilho leva conversa / Kanban / ficha / agenda):
--   update public.contatos ct set responsavel_id = g.de_atendente
--     from public.planilha_equilibrio_log g
--    where g.origem = 'acerto' and g.motivo in ('senha_depois', 'troca_sem_senha')
--      and g.contato_id = ct.id and ct.responsavel_id = g.para_atendente;
--   update public.planilha_dia_linhas l set atendente_id = g.de_atendente
--     from public.planilha_equilibrio_log g
--    where g.origem = 'acerto' and g.motivo in ('senha_depois', 'troca_sem_senha')
--      and g.linha_id = l.id and l.atendente_id = g.para_atendente;
begin;
set local lock_timeout = '5s';
select cron.unschedule('roteamento-matheus-rever');
drop function if exists public.roteamento_matheus_rever(timestamptz);
drop function if exists public.roteamento_matheus_passar(uuid, uuid);
drop function if exists public.roteamento_matheus_impedimento(uuid, uuid[]);
alter table public.roteamento_matheus_config drop column if exists rever_min;
commit;
