-- DESFAZER o presencial para o Matheus (migration 20261205180000_roteamento_matheus_presencial).
-- Para só PARAR: update public.roteamento_matheus_config set presencial = false, atualizado_em = now();
-- Os clientes que já passaram NÃO voltam sozinhos. Para devolver:
--   update public.contatos ct set responsavel_id = g.de_atendente
--     from public.planilha_equilibrio_log g
--    where g.origem = 'acerto' and g.motivo = 'presencial_matheus'
--      and g.contato_id = ct.id and ct.responsavel_id = g.para_atendente;
--   (e o mesmo para planilha_dia_linhas.atendente_id e atd_reunioes.responsavel_id)
--   os sem linha: update public.contatos ct set responsavel_id = g.de_atendente
--     from public.roteamento_matheus_presencial_log g where g.contato_id = ct.id and ct.responsavel_id = g.para_atendente;
-- A tabela roteamento_matheus_presencial_log fica (o registro do que passou).
begin;
set local lock_timeout = '5s';
-- tira o gancho da Iris (volta o texto de antes)
do $gancho$
declare
  d text;
  v_gancho constant text := '
  -- 05/12 (dono): quem quer presencial vai para o Matheus, se ele está livre no horário (roteamento_matheus_presencial)
  perform public.roteamento_matheus_presencial(s.organizacao_id, s.contato_id, p_quando);';
begin
  d := pg_get_functiondef('public.iris_visita_marcar(uuid, timestamptz, text)'::regprocedure);
  if position(v_gancho in d) > 0 then
    execute replace(d, v_gancho, '');
  end if;
end
$gancho$;
drop function if exists public.roteamento_matheus_presencial(uuid, uuid, timestamptz);
drop function if exists public.roteamento_matheus_presencial_livre(uuid, uuid, timestamptz, uuid);
-- roteamento_matheus_rever usa roteamento_matheus_troca: reaplicar 20261205150000 antes de tirar a troca
alter table public.roteamento_matheus_config drop column if exists presencial;
commit;
