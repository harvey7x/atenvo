-- ============================================================================
-- FLUXO DO KANBAN no painel da Allana (dono 20/12): "no dia, na semana, como é que ficou a questão do Kanban…
-- quantas pessoas entraram no Novos, quantas foram passadas para documentação, para qualificação, aonde elas ficaram,
-- quanto tempo foi para cada uma delas passar para cada etapa".
-- Só LEITURA. A história de cada card sai do audit_log (toda criação e toda troca de coluna de oportunidades fica lá,
-- com a hora e quem fez: usuario_id vazio = automático, a Allana/robô).
--   · entraram ........ cards que chegaram na etapa dentro do período (criado nela ou movido para ela)
--   · pela Allana ..... dessas entradas, as feitas sem pessoa (automáticas)
--   · até chegar ...... mediana do tempo entre o card ser criado e chegar na etapa (cards criados no período)
--   · tempo na etapa .. mediana do tempo que o card ficou nela, para quem saiu dela no período
--   · agora / parados . cards em andamento hoje na etapa, e quantos estão nela há mais de 24 h
--   · coorte .......... os cards criados no período: onde estão agora
--   · movimentos ...... cada ida de uma etapa para outra (avançou, voltou, saiu), quantas vezes e o tempo antes de mudar
-- Quem pode: admin ou supervisor da organização.
-- ============================================================================
create or replace function public.kanban_fluxo(p_de date, p_ate date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
  v_ini timestamptz;
  v_fim timestamptz;
  v_res jsonb;
begin
  if auth.uid() is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  select ou.organizacao_id into v_org
    from organizacao_usuarios ou
   where ou.usuario_id = auth.uid() and ou.status = 'ativo' and ou.papel::text in ('admin', 'supervisor')
   order by (ou.papel::text = 'admin') desc limit 1;
  if v_org is null then raise exception 'sem_permissao' using errcode = 'insufficient_privilege'; end if;
  if p_de is null or p_ate is null or p_ate < p_de or p_ate - p_de > 120 then raise exception 'periodo_invalido'; end if;
  v_ini := (p_de::timestamp) at time zone 'America/Sao_Paulo';
  v_fim := ((p_ate + 1)::timestamp) at time zone 'America/Sao_Paulo';

  with
  cols as (
    select fc.id, fc.nome, fc.ordem
      from funil_colunas fc
     where fc.funil_id = (select o.funil_id from oportunidades o where o.organizacao_id = v_org and o.funil_id is not null
                           group by 1 order by count(*) desc limit 1)
  ),
  -- história: criação + cada troca de coluna (30 dias antes do início, para saber desde quando o card estava na etapa)
  ev as (
    select a.entidade_id as opp, a.criado_em as em, (a.dados_depois->>'coluna_id')::uuid as col, a.usuario_id, a.acao
      from audit_log a
     where a.entidade = 'oportunidades' and a.organizacao_id = v_org
       and a.criado_em >= v_ini - interval '30 days' and a.criado_em < v_fim
       and a.dados_depois ? 'coluna_id'
       and (a.acao = 'INSERT' or a.dados_antes->>'coluna_id' is distinct from a.dados_depois->>'coluna_id')
  ),
  estadias as (
    select e.*, lead(e.em) over (partition by e.opp order by e.em) as saiu_em from ev e
  ),
  criados as (
    select e.opp, min(e.em) as criado_em from ev e where e.acao = 'INSERT' and e.em >= v_ini group by 1
  ),
  chegou as (   -- primeira vez que cada card criado no período chegou em cada etapa
    select c.opp, e.col, min(e.em) - c.criado_em as ate
      from criados c join ev e on e.opp = c.opp and e.em >= c.criado_em and e.em < v_fim
     group by c.opp, e.col, c.criado_em
  ),
  agora as (
    select o.coluna_id, count(*) as n, count(*) filter (where coalesce(o.movimentado_em, o.atualizado_em) < now() - interval '24 hours') as parados
      from oportunidades o where o.organizacao_id = v_org and o.status::text = 'em_andamento' group by 1
  ),
  etapas as (
    select k.id, k.nome, k.ordem,
           (select count(distinct s.opp) from estadias s where s.col = k.id and s.em >= v_ini) as entraram,
           (select count(distinct s.opp) from estadias s where s.col = k.id and s.em >= v_ini and s.usuario_id is null) as pela_allana,
           (select count(distinct s.opp) from estadias s where s.col = k.id and s.saiu_em >= v_ini and s.saiu_em < v_fim) as sairam,
           (select round((percentile_cont(0.5) within group (order by extract(epoch from c.ate) / 60))::numeric, 1)
              from chegou c where c.col = k.id) as ate_chegar_min,
           (select round((percentile_cont(0.5) within group (order by extract(epoch from (s.saiu_em - s.em)) / 60))::numeric, 1)
              from estadias s where s.col = k.id and s.saiu_em >= v_ini and s.saiu_em < v_fim) as na_etapa_min,
           coalesce((select g.n from agora g where g.coluna_id = k.id), 0) as agora,
           coalesce((select g.parados from agora g where g.coluna_id = k.id), 0) as parados
      from cols k
  ),
  coorte as (
    select coalesce(k.nome, 'Sem etapa') as nome, k.ordem, o.status::text as status, count(*) as n
      from criados c join oportunidades o on o.id = c.opp left join cols k on k.id = o.coluna_id
     group by 1, 2, 3
  ),
  por_dia as (
    select to_char(s.em at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as dia, s.col, count(distinct s.opp) as n
      from estadias s where s.em >= v_ini group by 1, 2
  ),
  -- (20/12, mapa do funil) cada movimento de -> para: quantos, e quanto tempo o card ficou na etapa de antes de mudar
  movs as (
    select s.col_ant, s.col, count(*) as n,
           round((percentile_cont(0.5) within group (order by extract(epoch from (s.em - s.em_ant)) / 60))::numeric, 1) as min_antes
      from (select e.*, lag(e.col) over w as col_ant, lag(e.em) over w as em_ant
              from ev e window w as (partition by e.opp order by e.em)) s
     where s.em >= v_ini and s.col is not null
     group by 1, 2
  )
  select jsonb_build_object(
    'agora', now(),
    'periodo', jsonb_build_object('de', p_de, 'ate', p_ate),
    'criados', (select count(*) from criados),
    'etapas', coalesce((select jsonb_agg(to_jsonb(e) order by e.ordem) from etapas e), '[]'::jsonb),
    'coorte', coalesce((select jsonb_agg(to_jsonb(c) order by c.ordem nulls last) from coorte c), '[]'::jsonb),
    'por_dia', coalesce((select jsonb_agg(jsonb_build_object('dia', d.dia, 'coluna', d.col, 'n', d.n) order by d.dia) from por_dia d), '[]'::jsonb),
    'movimentos', coalesce((select jsonb_agg(jsonb_build_object('de', coalesce(ka.nome, 'Criado'), 'de_id', m.col_ant, 'para', kn.nome, 'para_id', m.col,
                                                    'n', m.n, 'min_antes', m.min_antes) order by m.n desc)
                              from movs m left join cols ka on ka.id = m.col_ant join cols kn on kn.id = m.col), '[]'::jsonb)
  ) into v_res;
  return v_res;
end;
$$;
revoke all on function public.kanban_fluxo(date, date) from public, anon;
grant execute on function public.kanban_fluxo(date, date) to authenticated;
