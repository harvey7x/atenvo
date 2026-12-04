-- DESFAZER o equilíbrio com qualidade (migration 20261204180000_roteamento_matheus).
-- Para só PARAR (volta o equilíbrio antigo, sem desfazer nada):
--   update public.roteamento_matheus_config set ativo = false, atualizado_em = now();
-- Os clientes que já passaram NÃO voltam sozinhos. Para devolver (o gatilho trg_sync_responsavel_cliente re-espalha
-- para conversa / Kanban / ficha / cobrança / agenda):
--   update public.contatos ct set responsavel_id = g.de_atendente
--     from public.planilha_equilibrio_log g
--    where g.decisao = 'passou' and g.motivo in ('senha_matheus', 'senha_dividido', 'sem_senha_equipe', 'sem_senha_matheus_atras')
--      and g.contato_id = ct.id and ct.responsavel_id = g.para_atendente;
--   update public.planilha_dia_linhas l set atendente_id = g.de_atendente
--     from public.planilha_equilibrio_log g
--    where g.decisao = 'passou' and g.motivo in ('senha_matheus', 'senha_dividido', 'sem_senha_equipe', 'sem_senha_matheus_atras')
--      and g.linha_id = l.id and l.atendente_id = g.para_atendente;
-- Este arquivo volta o relógio da planilha ao de 29/11 e tira as funções. As tabelas ficam (o registro do que passou).
-- Rodar perto do segundo 30 do minuto.
begin;
set local lock_timeout = '5s';
create or replace function public.planilha_dia_tick()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ev integer;
  v_fe integer := 0;
  v_eq integer := 0;
begin
  v_ev := public.planilha_dia_eventos_tick();
  begin
    v_eq := public.planilha_equilibrio_tick();
  exception when others then
    raise warning 'planilha_equilibrio_tick: % (%)', sqlerrm, sqlstate;
  end;
  begin
    v_fe := public.planilha_dia_marcar_fechados();
  exception when others then
    raise warning 'planilha_dia_marcar_fechados: % (%)', sqlerrm, sqlstate;
  end;
  return jsonb_build_object('passagens', v_ev, 'equilibrio', v_eq, 'fechados', v_fe);
end;
$$;
revoke all on function public.planilha_dia_tick() from public, anon, authenticated;
grant execute on function public.planilha_dia_tick() to service_role;
drop function if exists public.roteamento_matheus_tick();
drop function if exists public.roteamento_matheus_tem_senha(uuid, uuid, timestamptz);
commit;
