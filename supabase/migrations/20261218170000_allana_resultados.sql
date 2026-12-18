-- ============================================================================
-- PAINEL DA ALLANA (dono 18/12): "ver a conversão dela, quantos clientes ela marcou, quantos vieram, quantos ela repassou,
-- quantos ela conseguiu por follow-up… de um modo bem completo".
--
-- Só LEITURA. Tudo sai do banco da CAF (o que a ponte allana-ponte já grava aqui):
--   · fala da Allana ........ mensagens saída com metadados.agente = 'lana'
--   · repassou à equipe ..... roteamento_lana_log (status_lana 'equipe'; fora 'equipe_assumiu', quando a equipe pegou sozinha)
--                              menos os repasses por falha (nota "a IA não conseguiu responder")
--   · não elegível .......... nota da Allana "marcou este cliente como NÃO ELEGÍVEL"
--   · visitas ............... presenciais marcados pela Allana (observação "Marcado/Remarcado pela Allana/Lana (IA)", marcado_por nulo)
--   · ligações .............. ligacoes_marcadas (criado_por 'allana') + atd_reunioes tipo 'ligacao' "Combinado com a Allana…"
--   · fechou ................ oportunidade 'ganho' de cliente que a Allana trouxe ANTES do fechamento (repassou, marcou visita ou ligação)
--   · retomadas ............. allana_fila enviada (retomada, ligar, faltou, pos_presencial)
--   · follow-up ............. fala da Allana quando a mensagem anterior da conversa também era dela, há mais de 15 min,
--                              e sem chamada da fila naquela hora (o job agent_followup da Allana não chega aqui; conferido
--                              contra os jobs da Allana em 17/12: 246 aqui × 261 lá)
-- Unidade: CLIENTE (contato), contado uma vez por número (o mesmo cliente em dois números conta 1).
-- Quem pode: admin ou supervisor da organização.
-- ============================================================================

create or replace function public._allana_eventos(p_org uuid, p_ini timestamptz, p_fim timestamptz)
returns table (tipo text, contato_id uuid, em timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
with
lana as (
  select m.conversa_id, c.contato_id, m.criado_em
    from mensagens m join conversas c on c.id = m.conversa_id
   where m.organizacao_id = p_org and m.criado_em >= p_ini and m.criado_em < p_fim
     and m.direcao = 'saida' and m.metadados->>'agente' = 'lana'
     and m.tipo not in ('nota_interna', 'sistema') and c.contato_id is not null
),
primeira as (select l.contato_id, min(l.criado_em) em from lana l group by 1),
notas as (
  select m.conversa_id, c.contato_id, m.criado_em, m.conteudo
    from mensagens m join conversas c on c.id = m.conversa_id
   where m.organizacao_id = p_org and m.criado_em >= p_ini - interval '5 minutes' and m.criado_em < p_fim + interval '5 minutes'
     and m.tipo = 'nota_interna' and m.metadados->>'fluxo' = 'allana' and c.contato_id is not null
),
falhas as (select * from notas n where n.conteudo ~ '^🤖 (Allana|Lana) passou este cliente para a equipe' and n.conteudo ~ 'não conseguiu responder'),
repasses as (
  select g.contato_id, g.em
    from roteamento_lana_log g
   where g.organizacao_id = p_org and g.em >= p_ini and g.em < p_fim
     and g.status_lana = 'equipe' and g.motivo <> 'equipe_assumiu' and g.contato_id is not null
     and not exists (select 1 from falhas f where f.conversa_id = g.conversa_id and f.criado_em between g.em - interval '3 minutes' and g.em + interval '3 minutes')
),
visitas as (
  select p.* from presenciais p
   where p.organizacao_id = p_org and p.marcado_por is null and p.contato_id is not null
     and p.observacao ~ '^(Re)?[Mm]arcado pela (Allana|Lana) \(IA\)'
),
ligacoes as (
  select l.contato_id, l.criado_em,
         case l.status when 'ligou' then 'feita' when 'nao_atendeu' then 'nao_atendeu' else l.status end as res,
         coalesce(l.status_em, l.atualizado_em) as res_em
    from ligacoes_marcadas l
   where l.organizacao_id = p_org and l.criado_por = 'allana' and l.contato_id is not null
  union all
  select r.contato_id, r.criado_em,
         case r.status when 'feita' then 'feita' when 'faltou' then 'nao_atendeu' else r.status end,
         coalesce(r.resultado_em, r.atualizado_em)
    from atd_reunioes r
   where r.organizacao_id = p_org and r.tipo = 'ligacao' and r.observacao like 'Combinado com a Allana%' and r.contato_id is not null
),
-- chamadas que ela fez pela fila (o cliente não tinha escrito)
fila as (
  select f.tipo, f.conversa_id, c.contato_id, f.enviada_em em
    from allana_fila f join conversas c on c.id = f.conversa_id
   where f.status = 'enviada' and f.enviada_em >= p_ini and f.enviada_em < p_fim
     and coalesce(f.lote, '') not like '%teste%' and c.organizacao_id = p_org and c.contato_id is not null
),
-- follow-up: a fala dela vem depois de outra fala dela (o cliente não respondeu), mais de 15 min depois, e não é chamada da fila
seq as (
  select m.conversa_id, c.contato_id, m.criado_em,
         (m.direcao = 'saida' and m.metadados->>'agente' = 'lana') as dela,
         lag(m.criado_em) over w as ant_em,
         lag(m.direcao = 'saida' and coalesce(m.metadados->>'agente', '') = 'lana') over w as ant_dela
    from mensagens m join conversas c on c.id = m.conversa_id
   where m.organizacao_id = p_org and m.criado_em >= p_ini - interval '3 days' and m.criado_em < p_fim
     and m.tipo not in ('nota_interna', 'sistema')
     and m.conversa_id in (select l.conversa_id from lana l)
  window w as (partition by m.conversa_id order by m.criado_em)
),
followups as (
  select s.conversa_id, s.contato_id, s.criado_em em
    from seq s
   where s.dela and s.ant_dela and s.criado_em >= p_ini and s.criado_em - s.ant_em > interval '15 minutes'
     and not exists (select 1 from allana_fila f where f.conversa_id = s.conversa_id and f.status = 'enviada'
                       and f.enviada_em between s.criado_em - interval '10 minutes' and s.criado_em + interval '2 minutes')
),
chamadas as (
  select 'retomada'::text k, x.contato_id, x.em from fila x where x.tipo in ('retomada', 'ligar', 'faltou', 'pos_presencial')
  union all
  select 'followup', y.contato_id, y.em from followups y
),
-- o cliente respondeu em até 24 h; avançou = em até 7 dias depois da chamada ela repassou com o atendimento feito, marcou visita ou ligação
chamadas_res as (
  select ch.k, ch.contato_id, ch.em,
    exists (select 1 from conversas c2 join mensagens m2 on m2.conversa_id = c2.id
             where c2.contato_id = ch.contato_id and m2.direcao = 'entrada' and m2.tipo not in ('nota_interna', 'sistema')
               and m2.criado_em > ch.em and m2.criado_em < ch.em + interval '24 hours') as respondeu,
    (exists (select 1 from roteamento_lana_log g where g.organizacao_id = p_org and g.contato_id = ch.contato_id and g.status_lana = 'equipe'
               and g.motivo <> 'equipe_assumiu' and g.em > ch.em and g.em < ch.em + interval '7 days')
     or exists (select 1 from visitas v where v.contato_id = ch.contato_id and v.marcado_em > ch.em and v.marcado_em < ch.em + interval '7 days')
     or exists (select 1 from ligacoes l where l.contato_id = ch.contato_id and l.criado_em > ch.em and l.criado_em < ch.em + interval '7 days')) as avancou
    from chamadas ch
)
-- atendidos: um evento por cliente por dia em que ela falou
select 'falou', l.contato_id, min(l.criado_em) from lana l group by l.contato_id, (l.criado_em at time zone 'America/Sao_Paulo')::date
union all
select 'respondeu', p.contato_id, min(m.criado_em)
  from primeira p join conversas c on c.contato_id = p.contato_id join mensagens m on m.conversa_id = c.id
 where m.direcao = 'entrada' and m.tipo not in ('nota_interna', 'sistema') and m.criado_em > p.em and m.criado_em < p_fim
 group by p.contato_id
union all select 'repassado', r.contato_id, r.em from repasses r
union all select 'repasse_falha', f.contato_id, f.criado_em from falhas f where f.criado_em >= p_ini and f.criado_em < p_fim
union all select 'nao_elegivel', n.contato_id, n.criado_em from notas n
 where n.criado_em >= p_ini and n.criado_em < p_fim and n.conteudo ~ '^🤖 (Allana|Lana) marcou este cliente como NÃO ELEGÍVEL'
union all select 'visita_marcada', v.contato_id, v.marcado_em from visitas v where v.marcado_em >= p_ini and v.marcado_em < p_fim
union all select 'visita_desmarcada', v.contato_id, v.desmarcado_em from visitas v
 where v.status = 'desmarcado' and v.desmarcado_em >= p_ini and v.desmarcado_em < p_fim
union all select 'veio', v.contato_id, v.quando from visitas v where v.comparecimento = 'veio' and v.quando >= p_ini and v.quando < p_fim
union all select 'faltou', v.contato_id, v.quando from visitas v where v.comparecimento = 'faltou' and v.quando >= p_ini and v.quando < p_fim
union all select 'visita_sem_registro', v.contato_id, v.quando from visitas v
 where v.status = 'marcado' and v.comparecimento is null and v.quando >= p_ini and v.quando < least(p_fim, now())
union all select 'ligacao_marcada', l.contato_id, l.criado_em from ligacoes l where l.criado_em >= p_ini and l.criado_em < p_fim
union all select 'ligacao_feita', l.contato_id, l.res_em from ligacoes l where l.res = 'feita' and l.res_em >= p_ini and l.res_em < p_fim
union all select 'ligacao_nao_atendeu', l.contato_id, l.res_em from ligacoes l where l.res = 'nao_atendeu' and l.res_em >= p_ini and l.res_em < p_fim
union all
select 'fechou', o.contato_id, o.fechado_em
  from oportunidades o
 where o.organizacao_id = p_org and o.status = 'ganho' and o.fechado_em >= p_ini and o.fechado_em < p_fim and o.contato_id is not null
   and (exists (select 1 from roteamento_lana_log g where g.organizacao_id = p_org and g.contato_id = o.contato_id and g.status_lana = 'equipe'
                  and g.motivo <> 'equipe_assumiu' and g.em < o.fechado_em)
        or exists (select 1 from visitas v where v.contato_id = o.contato_id and v.marcado_em < o.fechado_em)
        or exists (select 1 from ligacoes l where l.contato_id = o.contato_id and l.criado_em < o.fechado_em))
union all select 'assumiu', x.contato_id, x.em from fila x where x.tipo = 'assumir'
union all select 'lembrete_visita', x.contato_id, x.em from fila x where x.tipo in ('confirmar', 'levar')
union all select cr.k, cr.contato_id, cr.em from chamadas_res cr
union all select cr.k || '_respondeu', cr.contato_id, cr.em from chamadas_res cr where cr.respondeu
union all select cr.k || '_avancou', cr.contato_id, cr.em from chamadas_res cr where cr.avancou
$$;

revoke all on function public._allana_eventos(uuid, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.allana_resultados(p_de date, p_ate date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
  v_dias int;
  v_ini timestamptz;
  v_fim timestamptz;
  v_pini timestamptz;
  v_res jsonb;
  k_tipos constant text[] := array['falou', 'respondeu', 'repassado', 'repasse_falha', 'nao_elegivel', 'visita_marcada', 'visita_desmarcada',
    'veio', 'faltou', 'visita_sem_registro', 'ligacao_marcada', 'ligacao_feita', 'ligacao_nao_atendeu', 'fechou', 'assumiu', 'lembrete_visita',
    'retomada', 'retomada_respondeu', 'retomada_avancou', 'followup', 'followup_respondeu', 'followup_avancou'];
begin
  if auth.uid() is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  select ou.organizacao_id into v_org
    from organizacao_usuarios ou
   where ou.usuario_id = auth.uid() and ou.status = 'ativo' and ou.papel::text in ('admin', 'supervisor')
   order by (ou.papel::text = 'admin') desc limit 1;
  if v_org is null and public.is_platform_admin() then
    select c.organizacao_id into v_org from allana_conversas a join conversas c on c.id = a.conversa_id order by a.criado_em desc limit 1;
  end if;
  if v_org is null then raise exception 'sem_permissao' using errcode = 'insufficient_privilege'; end if;
  if p_de is null or p_ate is null or p_ate < p_de then raise exception 'periodo_invalido' using errcode = '22023'; end if;
  if p_ate - p_de > 92 then raise exception 'periodo_longo' using errcode = '22023'; end if;

  v_dias := p_ate - p_de + 1;
  v_ini := p_de::timestamp at time zone 'America/Sao_Paulo';
  v_fim := (p_ate + 1)::timestamp at time zone 'America/Sao_Paulo';
  v_pini := (p_de - v_dias)::timestamp at time zone 'America/Sao_Paulo';

  with
  cur as (select * from public._allana_eventos(v_org, v_ini, v_fim)),
  ant as (select * from public._allana_eventos(v_org, v_pini, v_ini)),
  qual_cur as (select distinct contato_id from cur where tipo in ('repassado', 'visita_marcada', 'ligacao_marcada')),
  qual_ant as (select distinct contato_id from ant where tipo in ('repassado', 'visita_marcada', 'ligacao_marcada')),
  tot_cur as (
    select jsonb_object_agg(t, coalesce((select count(distinct c.contato_id) from cur c where c.tipo = t), 0)) j from unnest(k_tipos) t
  ),
  tot_ant as (
    select jsonb_object_agg(t, coalesce((select count(distinct a.contato_id) from ant a where a.tipo = t), 0)) j from unnest(k_tipos) t
  ),
  dias as (select d::date dia from generate_series(p_de, p_ate, interval '1 day') d),
  por_dia as (
    select jsonb_agg(x.j order by x.dia) j from (
      select dd.dia, jsonb_build_object(
        'dia', to_char(dd.dia, 'YYYY-MM-DD'),
        'atendidos', count(distinct c.contato_id) filter (where c.tipo = 'falou'),
        'qualificados', count(distinct c.contato_id) filter (where c.tipo in ('repassado', 'visita_marcada', 'ligacao_marcada')),
        'repassados', count(distinct c.contato_id) filter (where c.tipo = 'repassado'),
        'visitas_marcadas', count(distinct c.contato_id) filter (where c.tipo = 'visita_marcada'),
        'vieram', count(distinct c.contato_id) filter (where c.tipo = 'veio'),
        'faltaram', count(distinct c.contato_id) filter (where c.tipo = 'faltou'),
        'ligacoes_marcadas', count(distinct c.contato_id) filter (where c.tipo = 'ligacao_marcada'),
        'fechados', count(distinct c.contato_id) filter (where c.tipo = 'fechou'),
        'chamados', count(distinct c.contato_id) filter (where c.tipo in ('retomada', 'followup')),
        'recuperados', count(distinct c.contato_id) filter (where c.tipo in ('retomada_respondeu', 'followup_respondeu'))
      ) j
        from dias dd left join cur c on (c.em at time zone 'America/Sao_Paulo')::date = dd.dia
       group by dd.dia) x
  ),
  -- funil: os clientes que ela atendeu no período, cada passo dentro do anterior
  f1 as (select distinct contato_id from cur where tipo = 'falou'),
  f2 as (select contato_id from f1 where contato_id in (select contato_id from cur where tipo = 'respondeu')),
  f3 as (select contato_id from f2 where contato_id in (select contato_id from qual_cur)),
  f4 as (select contato_id from f3 where contato_id in (select contato_id from cur where tipo = 'visita_marcada')),
  f5 as (select contato_id from f4 where contato_id in (select contato_id from cur where tipo = 'veio')),
  f6 as (select contato_id from f3 where contato_id in (select contato_id from cur where tipo = 'fechou')),
  -- chamou e recuperou (fila + follow-up juntos, cliente contado uma vez)
  rec as (
    select
      (select count(distinct contato_id) from cur where tipo in ('retomada', 'followup')) chamados,
      (select count(distinct contato_id) from cur where tipo in ('retomada_respondeu', 'followup_respondeu')) responderam,
      (select count(distinct contato_id) from cur where tipo in ('retomada_avancou', 'followup_avancou')) avancaram,
      (select count(distinct contato_id) from ant where tipo in ('retomada', 'followup')) chamados_ant,
      (select count(distinct contato_id) from ant where tipo in ('retomada_respondeu', 'followup_respondeu')) responderam_ant,
      (select count(distinct contato_id) from ant where tipo in ('retomada_avancou', 'followup_avancou')) avancaram_ant
  )
  select jsonb_build_object(
    'gerado_em', now(),
    'periodo', jsonb_build_object('de', p_de, 'ate', p_ate, 'dias', v_dias),
    'anterior', jsonb_build_object('de', p_de - v_dias, 'ate', p_de - 1),
    'totais', (select j from tot_cur) || jsonb_build_object('qualificados', (select count(*) from qual_cur),
                 'chamados', rec.chamados, 'chamados_responderam', rec.responderam, 'chamados_avancaram', rec.avancaram),
    'totais_anterior', (select j from tot_ant) || jsonb_build_object('qualificados', (select count(*) from qual_ant),
                 'chamados', rec.chamados_ant, 'chamados_responderam', rec.responderam_ant, 'chamados_avancaram', rec.avancaram_ant),
    'por_dia', coalesce((select j from por_dia), '[]'::jsonb),
    'funil', jsonb_build_object(
      'atendidos', (select count(*) from f1), 'responderam', (select count(*) from f2), 'qualificados', (select count(*) from f3),
      'visita_marcada', (select count(*) from f4), 'vieram', (select count(*) from f5), 'fecharam', (select count(*) from f6))
  ) into v_res
  from rec;
  return v_res;
end
$$;

revoke all on function public.allana_resultados(date, date) from public, anon;
grant execute on function public.allana_resultados(date, date) to authenticated;
