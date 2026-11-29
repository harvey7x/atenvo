-- DESFAZER o equilíbrio da planilha (migration 20261129250000_planilha_equilibrio).
-- Para só PARAR (sem desfazer nada): update public.planilha_equilibrio_config set ativo = false;
-- Os clientes que já passaram de uma atendente para outra NÃO voltam sozinhos. Para devolver todos (o gatilho
-- trg_sync_responsavel_cliente re-espalha para conversa / Kanban / ficha / cobrança / agenda):
--   update public.contatos ct set responsavel_id = g.de_atendente
--     from public.planilha_equilibrio_log g
--    where g.decisao = 'passou' and g.contato_id = ct.id and ct.responsavel_id = g.para_atendente;
--   update public.planilha_dia_linhas l set atendente_id = g.de_atendente
--     from public.planilha_equilibrio_log g
--    where g.decisao = 'passou' and g.linha_id = l.id and l.atendente_id = g.para_atendente;
-- Este arquivo volta o relógio da planilha ao de antes e tira as funções. As tabelas ficam (o registro do que passou).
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
begin
  v_ev := public.planilha_dia_eventos_tick();
  begin
    v_fe := public.planilha_dia_marcar_fechados();
  exception when others then
    raise warning 'planilha_dia_marcar_fechados: % (%)', sqlerrm, sqlstate;
  end;
  return jsonb_build_object('passagens', v_ev, 'fechados', v_fe);
end;
$$;
revoke all on function public.planilha_dia_tick() from public, anon, authenticated;
grant execute on function public.planilha_dia_tick() to service_role;
drop function if exists public.planilha_equilibrio_tick();
drop function if exists public.planilha_equilibrio_acertar_dia(uuid, date, integer);
drop function if exists public.planilha_equilibrio_mover(uuid, uuid);
drop function if exists public.planilha_equilibrio_impedimento(uuid, uuid[]);
drop function if exists public.planilha_equilibrio_contagem(uuid, date, uuid[], uuid);
delete from supabase_migrations.schema_migrations where version = '20261129250000';
notify pgrst, 'reload schema';
commit;
