-- ============================================================================
-- REVISÃO DA ÁREA DA ALLANA (18/12): correções dos números da Visão geral, de Pessoas e do Saldo/Previsão.
-- Só LEITURA, mesmas regras de acesso (admin ou supervisor; _allana_eventos só pelas funções). Recria:
--   _allana_eventos       + 'ligacao_atrasada' (hora combinada passou, sem resultado), visita sem presença só 2 h depois
--                           da hora, 'visita_marcada_passou'/'visita_marcada_veio' (o mesmo grupo das marcadas) e as
--                           janelas fechadas das chamadas ('_fim24', '_fim24_resp', '_fim7', '_fim7_avan')
--   allana_resultados     início da Allana, anterior completo/cortado na mesma hora, funil com visitas que já aconteceram
--                           e a divisão de quem não ficou qualificado, taxas das chamadas só com prazo encerrado
--   allana_pessoas        última mensagem (e última dela), "com quem está" pelo atendente atual, 'parou' de responder
--   allana_gastos         1º envio da fila na semana (o ritmo da fila nova)
--   allana_custo_periodo  (nova) o custo do período, leve, para a Visão geral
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
  select l.contato_id, l.criado_em, l.ligar_em as quando,
         case l.status when 'ligou' then 'feita' when 'nao_atendeu' then 'nao_atendeu' else l.status end as res,
         coalesce(l.status_em, l.atualizado_em) as res_em
    from ligacoes_marcadas l
   where l.organizacao_id = p_org and l.criado_por = 'allana' and l.contato_id is not null
  union all
  select r.contato_id, r.criado_em, r.inicio,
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
     or exists (select 1 from ligacoes l where l.contato_id = ch.contato_id and l.criado_em > ch.em and l.criado_em < ch.em + interval '7 days')) as avancou,
    -- a janela já fechou? (sem isso, quem foi chamado há pouco entra como "não respondeu" e a taxa sai baixa)
    ch.em < now() - interval '24 hours' as fim24,
    ch.em < now() - interval '7 days' as fim7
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
-- revisão 18/12: das visitas MARCADAS no período, as que já aconteceram (presença marcada ou passou da hora há 2 h) e as que vieram
union all select 'visita_marcada_passou', v.contato_id, v.marcado_em from visitas v
 where v.marcado_em >= p_ini and v.marcado_em < p_fim and v.status <> 'desmarcado'
   and (v.comparecimento is not null or v.quando < now() - interval '2 hours')
union all select 'visita_marcada_veio', v.contato_id, v.marcado_em from visitas v
 where v.marcado_em >= p_ini and v.marcado_em < p_fim and v.comparecimento = 'veio'
union all select 'visita_desmarcada', v.contato_id, v.desmarcado_em from visitas v
 where v.status = 'desmarcado' and v.desmarcado_em >= p_ini and v.desmarcado_em < p_fim
union all select 'veio', v.contato_id, v.quando from visitas v where v.comparecimento = 'veio' and v.quando >= p_ini and v.quando < p_fim
union all select 'faltou', v.contato_id, v.quando from visitas v where v.comparecimento = 'faltou' and v.quando >= p_ini and v.quando < p_fim
union all select 'visita_sem_registro', v.contato_id, v.quando from visitas v
 where v.status = 'marcado' and v.comparecimento is null and v.quando >= p_ini and v.quando < least(p_fim, now() - interval '2 hours')
union all select 'ligacao_marcada', l.contato_id, l.criado_em from ligacoes l where l.criado_em >= p_ini and l.criado_em < p_fim
-- revisão 18/12: a hora combinada passou (mais de 30 min) e ninguém marcou o resultado; contada pela hora combinada
union all select 'ligacao_atrasada', l.contato_id, l.quando from ligacoes l
 where l.res = 'marcada' and l.quando >= p_ini and l.quando < least(p_fim, now() - interval '30 minutes')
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
union all select cr.k || '_fim24', cr.contato_id, cr.em from chamadas_res cr where cr.fim24
union all select cr.k || '_fim24_resp', cr.contato_id, cr.em from chamadas_res cr where cr.fim24 and cr.respondeu
union all select cr.k || '_fim7', cr.contato_id, cr.em from chamadas_res cr where cr.fim7
union all select cr.k || '_fim7_avan', cr.contato_id, cr.em from chamadas_res cr where cr.fim7 and cr.avancou
$$;


revoke all on function public._allana_eventos(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------- RESULTADOS (revisão 18/12)
-- · 'inicio' = o 1º dia da Allana na empresa; 'anterior.completo' = o período anterior inteiro já era com ela
--   (senão a tela não compara: "sem comparação, a Allana começou em 15/12")
-- · o período anterior é cortado NA MESMA HORA quando o período escolhido inclui agora ('anterior.corte' = "HH:MI"):
--   hoje até as 10h contra ontem até as 10h, e não contra ontem inteiro
-- · funil: 'visita_passou' (das marcadas, as que já aconteceram) e 'vieram' do MESMO grupo; quem respondeu e não
--   ficou qualificado dividido em não elegíveis, ainda conversando (mensagem nas últimas 24 h) e 'pararam'
-- · chamados: as taxas contam só as chamadas cujo prazo já terminou (24 h para responder, 7 dias para avançar)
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
  v_fim_ant timestamptz;
  v_inicio date;
  v_res jsonb;
  k_tipos constant text[] := array['falou', 'respondeu', 'repassado', 'repasse_falha', 'nao_elegivel', 'visita_marcada', 'visita_desmarcada',
    'veio', 'faltou', 'visita_sem_registro', 'visita_marcada_passou', 'visita_marcada_veio',
    'ligacao_marcada', 'ligacao_feita', 'ligacao_nao_atendeu', 'ligacao_atrasada', 'fechou', 'assumiu', 'lembrete_visita',
    'retomada', 'retomada_respondeu', 'retomada_avancou', 'followup', 'followup_respondeu', 'followup_avancou',
    'retomada_fim24', 'retomada_fim24_resp', 'retomada_fim7', 'retomada_fim7_avan',
    'followup_fim24', 'followup_fim24_resp', 'followup_fim7', 'followup_fim7_avan'];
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
  -- o anterior termina na mesma hora em que o atual está agora (período que já acabou: o anterior inteiro)
  v_fim_ant := least(v_ini, v_pini + greatest(interval '0', least(now(), v_fim) - v_ini));
  select min((a.criado_em at time zone 'America/Sao_Paulo')::date) into v_inicio
    from allana_conversas a join conversas c on c.id = a.conversa_id where c.organizacao_id = v_org;

  with
  cur as (select * from public._allana_eventos(v_org, v_ini, v_fim)),
  ant as (select * from public._allana_eventos(v_org, v_pini, v_fim_ant)),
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
  f4p as (select contato_id from f4 where contato_id in (select contato_id from cur where tipo = 'visita_marcada_passou')),
  f5 as (select contato_id from f4 where contato_id in (select contato_id from cur where tipo = 'visita_marcada_veio')),
  f6 as (select contato_id from f3 where contato_id in (select contato_id from cur where tipo = 'fechou')),
  -- quem respondeu e não ficou qualificado: não elegível (a triagem), ainda conversando, ou parou de responder (a perda)
  naof3 as (select contato_id from f2 where contato_id not in (select contato_id from f3)),
  ne as (select contato_id from naof3 where contato_id in (select contato_id from cur where tipo = 'nao_elegivel')),
  recente as (
    select distinct c.contato_id from mensagens m join conversas c on c.id = m.conversa_id
     where m.organizacao_id = v_org and m.criado_em > now() - interval '24 hours' and m.tipo not in ('nota_interna', 'sistema')
       and c.contato_id is not null
  ),
  conversando as (select contato_id from naof3 where contato_id not in (select contato_id from ne) and contato_id in (select contato_id from recente)),
  -- chamou e recuperou (fila + follow-up juntos, cliente contado uma vez)
  rec as (
    select
      (select count(distinct contato_id) from cur where tipo in ('retomada', 'followup')) chamados,
      (select count(distinct contato_id) from cur where tipo in ('retomada_respondeu', 'followup_respondeu')) responderam,
      (select count(distinct contato_id) from cur where tipo in ('retomada_avancou', 'followup_avancou')) avancaram,
      (select count(distinct contato_id) from cur where tipo in ('retomada_fim24', 'followup_fim24')) fim24,
      (select count(distinct contato_id) from cur where tipo in ('retomada_fim24_resp', 'followup_fim24_resp')) fim24_resp,
      (select count(distinct contato_id) from cur where tipo in ('retomada_fim7', 'followup_fim7')) fim7,
      (select count(distinct contato_id) from cur where tipo in ('retomada_fim7_avan', 'followup_fim7_avan')) fim7_avan,
      (select count(distinct contato_id) from ant where tipo in ('retomada', 'followup')) chamados_ant,
      (select count(distinct contato_id) from ant where tipo in ('retomada_respondeu', 'followup_respondeu')) responderam_ant,
      (select count(distinct contato_id) from ant where tipo in ('retomada_avancou', 'followup_avancou')) avancaram_ant,
      (select count(distinct contato_id) from ant where tipo in ('retomada_fim24', 'followup_fim24')) fim24_ant,
      (select count(distinct contato_id) from ant where tipo in ('retomada_fim24_resp', 'followup_fim24_resp')) fim24_resp_ant,
      (select count(distinct contato_id) from ant where tipo in ('retomada_fim7', 'followup_fim7')) fim7_ant,
      (select count(distinct contato_id) from ant where tipo in ('retomada_fim7_avan', 'followup_fim7_avan')) fim7_avan_ant
  )
  select jsonb_build_object(
    'gerado_em', now(),
    'inicio', v_inicio,
    'periodo', jsonb_build_object('de', p_de, 'ate', p_ate, 'dias', v_dias),
    'anterior', jsonb_build_object('de', p_de - v_dias, 'ate', p_de - 1,
                  'completo', v_inicio is not null and (p_de - v_dias) >= v_inicio,
                  'corte', case when now() < v_fim then to_char(now() at time zone 'America/Sao_Paulo', 'HH24:MI') end),
    'totais', (select j from tot_cur) || jsonb_build_object('qualificados', (select count(*) from qual_cur),
                 'chamados', rec.chamados, 'chamados_responderam', rec.responderam, 'chamados_avancaram', rec.avancaram,
                 'chamados_fim24', rec.fim24, 'chamados_fim24_resp', rec.fim24_resp, 'chamados_fim7', rec.fim7, 'chamados_fim7_avan', rec.fim7_avan),
    'totais_anterior', (select j from tot_ant) || jsonb_build_object('qualificados', (select count(*) from qual_ant),
                 'chamados', rec.chamados_ant, 'chamados_responderam', rec.responderam_ant, 'chamados_avancaram', rec.avancaram_ant,
                 'chamados_fim24', rec.fim24_ant, 'chamados_fim24_resp', rec.fim24_resp_ant, 'chamados_fim7', rec.fim7_ant, 'chamados_fim7_avan', rec.fim7_avan_ant),
    'por_dia', coalesce((select j from por_dia), '[]'::jsonb),
    'funil', jsonb_build_object(
      'atendidos', (select count(*) from f1), 'responderam', (select count(*) from f2), 'qualificados', (select count(*) from f3),
      'visita_marcada', (select count(*) from f4), 'visita_passou', (select count(*) from f4p), 'vieram', (select count(*) from f5),
      'fecharam', (select count(*) from f6),
      'nao_elegiveis', (select count(*) from ne), 'conversando', (select count(*) from conversando),
      'pararam', (select count(*) from naof3) - (select count(*) from ne) - (select count(*) from conversando))
  ) into v_res
  from rec;
  return v_res;
end
$$;

revoke all on function public.allana_resultados(date, date) from public, anon;
grant execute on function public.allana_resultados(date, date) to authenticated;

create or replace function public.allana_pessoas(p_de date, p_ate date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := public._allana_org_gestor();
  v_ini timestamptz;
  v_fim timestamptz;
  v_res jsonb;
begin
  if p_de is null or p_ate is null or p_ate < p_de then raise exception 'periodo_invalido' using errcode = '22023'; end if;
  if p_ate - p_de > 92 then raise exception 'periodo_longo' using errcode = '22023'; end if;
  v_ini := p_de::timestamp at time zone 'America/Sao_Paulo';
  v_fim := (p_ate + 1)::timestamp at time zone 'America/Sao_Paulo';

  with
  ev as (select * from public._allana_eventos(v_org, v_ini, v_fim)),
  -- custo de cada conversa no período (extrato real), ligado ao cliente
  cc as (
    select k.conversa_id, sum(k.custo) custo, sum(k.cobrancas) cobrancas
      from allana_custo_conversa k where k.dia between p_de and p_ate group by 1
  ),
  custo as (
    select c.contato_id, sum(cc.custo) custo, sum(cc.cobrancas) cobrancas
      from cc join conversas c on c.id = cc.conversa_id
     where c.organizacao_id = v_org and c.contato_id is not null group by 1
  ),
  gente as (select distinct e.contato_id from ev e union select ct.contato_id from custo ct),
  -- a conversa que a tela abre: a mais recente do cliente em que a Allana está/esteve
  conv as (
    select distinct on (c.contato_id) c.contato_id, c.id, c.canal_id, c.atendente_id
      from conversas c
     where c.organizacao_id = v_org and c.contato_id in (select g.contato_id from gente g)
     order by c.contato_id, (c.id in (select a.conversa_id from allana_conversas a)) desc, (c.id in (select cc.conversa_id from cc)) desc,
              c.ultima_interacao_em desc nulls last
  ),
  msgs as (
    select c.contato_id,
           count(*) filter (where m.direcao = 'saida' and m.metadados->>'agente' = 'lana') dela,
           count(*) filter (where m.direcao = 'entrada') cliente,
           count(*) filter (where m.direcao = 'saida' and (m.autor_id is not null or m.origem = 'telefone')) equipe,
           max(m.criado_em) ult_msg,
           max(m.criado_em) filter (where m.direcao = 'saida' and m.metadados->>'agente' = 'lana') ult_dela
      from mensagens m join conversas c on c.id = m.conversa_id
     where m.organizacao_id = v_org and m.criado_em >= v_ini and m.criado_em < v_fim
       and m.tipo not in ('nota_interna', 'sistema') and c.contato_id in (select g.contato_id from gente g)
     group by 1
  ),
  evp as (
    select e.contato_id, array_agg(distinct e.tipo) tipos, min(e.em) pri, max(e.em) ult
      from ev e group by 1
  ),
  op as (
    select distinct on (o.contato_id) o.contato_id, o.status::text st, fc.nome etapa, o.responsavel_id
      from oportunidades o left join funil_colunas fc on fc.id = o.coluna_id
     where o.organizacao_id = v_org and o.contato_id in (select g.contato_id from gente g)
     order by o.contato_id, (o.status::text = 'em_andamento') desc, o.atualizado_em desc nulls last
  ),
  -- quem escreveu ou recebeu mensagem nas últimas 24 h (ainda conversando: não conta como "parou de responder")
  recente as (
    select distinct c.contato_id from mensagens m join conversas c on c.id = m.conversa_id
     where m.organizacao_id = v_org and m.criado_em > now() - interval '24 hours' and m.tipo not in ('nota_interna', 'sistema')
       and c.contato_id in (select g.contato_id from gente g)
  ),
  rep as (
    select distinct on (g.contato_id) g.contato_id, g.para_atendente, g.em
      from roteamento_lana_log g
     where g.organizacao_id = v_org and g.status_lana = 'equipe' and g.para_atendente is not null and g.em < v_fim
       and g.contato_id in (select x.contato_id from gente x)
     order by g.contato_id, g.em desc
  ),
  linhas as (
    select g.contato_id,
      jsonb_strip_nulls(jsonb_build_object(
        'id', g.contato_id,
        'nome', nullif(trim(ct.nome), ''),
        'tel', public._allana_tel_mascarado(ct.telefone),
        'conversa', cv.id,
        'numero', nullif(trim(ca.nome_interno), ''),
        'pri', evp.pri, 'ult', evp.ult,
        'ult_msg', ms.ult_msg, 'ult_dela', ms.ult_dela,
        -- 'parou': respondeu, não ficou qualificado, não é não elegível e está sem mensagem há mais de 24 h (a perda de verdade)
        'tipos', coalesce(to_jsonb(evp.tipos || case
                   when 'respondeu' = any(evp.tipos) and not (evp.tipos && array['repassado', 'visita_marcada', 'ligacao_marcada', 'nao_elegivel'])
                        and g.contato_id not in (select r.contato_id from recente r) then array['parou'] else array[]::text[] end), '[]'::jsonb),
        'dela', coalesce(ms.dela, 0), 'cliente', coalesce(ms.cliente, 0), 'equipe_msgs', coalesce(ms.equipe, 0),
        'etapa', op.etapa, 'situacao', op.st,
        -- com quem está: o atendente ATUAL da conversa primeiro; depois quem recebeu o último repasse dela; depois o dono do card
        'equipe', coalesce(ua.nome, ur.nome, uo.nome),
        'repassada_para', ur.nome, 'repassada_em', rep.em,
        'allana_ativa', exists (select 1 from allana_conversas a where a.conversa_id = cv.id and a.status = 'ativa'),
        'custo', round(coalesce(cu.custo, 0), 4), 'cobrancas', coalesce(cu.cobrancas, 0)
      )) j,
      coalesce(ms.ult_msg, evp.ult, v_ini) ord
    from gente g
    left join contatos ct on ct.id = g.contato_id
    left join conv cv on cv.contato_id = g.contato_id
    left join canais ca on ca.id = cv.canal_id
    left join evp on evp.contato_id = g.contato_id
    left join msgs ms on ms.contato_id = g.contato_id
    left join op on op.contato_id = g.contato_id
    left join rep on rep.contato_id = g.contato_id
    left join usuarios ur on ur.id = rep.para_atendente
    left join usuarios ua on ua.id = cv.atendente_id
    left join usuarios uo on uo.id = op.responsavel_id
    left join custo cu on cu.contato_id = g.contato_id
  )
  select jsonb_build_object(
    'gerado_em', now(),
    'periodo', jsonb_build_object('de', p_de, 'ate', p_ate),
    'pessoas', coalesce((select jsonb_agg(l.j order by l.ord desc) from linhas l), '[]'::jsonb),
    'custo', jsonb_build_object(
      'com_cliente', coalesce((select round(sum(cu.custo), 2) from custo cu), 0),
      'conversa_sem_cliente', coalesce((select round(sum(cc.custo), 2) from cc
                                         where not exists (select 1 from conversas c where c.id = cc.conversa_id and c.organizacao_id = v_org and c.contato_id is not null)), 0),
      'outros', coalesce((select jsonb_agg(jsonb_build_object('motivo', o.motivo, 'valor', o.v) order by o.v desc)
                            from (select k.motivo, round(sum(k.custo), 2) v from allana_custo_outros k where k.dia between p_de and p_ate group by 1) o), '[]'::jsonb),
      'total', round(coalesce((select sum(k.custo) from allana_custo_conversa k where k.dia between p_de and p_ate), 0)
                   + coalesce((select sum(k.custo) from allana_custo_outros k where k.dia between p_de and p_ate), 0), 2),
      'sincronizado_em', (select e.sincronizado_em from allana_custo_estado e where e.id = 1),
      'desde', (select e.desde from allana_custo_estado e where e.id = 1)
    )
  ) into v_res;
  return v_res;
end
$$;
revoke all on function public.allana_pessoas(date, date) from public, anon;
grant execute on function public.allana_pessoas(date, date) to authenticated;

create or replace function public.allana_gastos()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := public._allana_org_gestor();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_desde date;
  v_res jsonb;
begin
  -- a série começa no primeiro dia com gasto ou recarga (antes disso a Allana não existia)
  select least(min(x.dia), v_hoje) into v_desde from (
    select min(k.dia) dia from allana_custo_conversa k union all select min(k.dia) from allana_custo_outros k
    union all select min((m.em at time zone 'America/Sao_Paulo')::date) from allana_custo_mov m) x;
  v_desde := greatest(coalesce(v_desde, v_hoje), v_hoje - 89);
  with
  dias as (select d::date dia from generate_series(v_desde, v_hoje, interval '1 day') d),
  cdia as (select k.dia, k.motivo, sum(k.custo) custo, sum(k.cobrancas) cob, count(distinct k.conversa_id) clientes
             from allana_custo_conversa k where k.dia >= v_desde group by 1, 2),
  odia as (select k.dia, k.motivo, sum(k.custo) custo, sum(k.cobrancas) cob from allana_custo_outros k where k.dia >= v_desde group by 1, 2),
  tudo as (select dia, motivo, custo, cob from cdia union all select dia, motivo, custo, cob from odia),
  por_dia as (
    select jsonb_agg(jsonb_build_object(
      'dia', dd.dia,
      'total', round(coalesce((select sum(t.custo) from tudo t where t.dia = dd.dia), 0), 4),
      'com_cliente', round(coalesce((select sum(c.custo) from cdia c where c.dia = dd.dia), 0), 4),
      'clientes', (select count(distinct k.conversa_id) from allana_custo_conversa k where k.dia = dd.dia),
      'motivos', coalesce((select jsonb_object_agg(t.motivo, round(t.custo, 4)) from (select t.motivo, sum(t.custo) custo from tudo t where t.dia = dd.dia group by 1) t), '{}'::jsonb),
      'recarga', round(coalesce((select sum(m.valor) from allana_custo_mov m where m.tipo = 'recarga' and (m.em at time zone 'America/Sao_Paulo')::date = dd.dia), 0), 2)
    ) order by dd.dia) j from dias dd
  ),
  -- por motivo, em três janelas: hoje, 7 e 30 dias (clientes contados uma vez na janela)
  janelas as (select * from (values ('hoje', v_hoje), ('7', v_hoje - 6), ('30', v_hoje - 29)) w(k, de)),
  motivos as (
    select w.k, jsonb_agg(jsonb_build_object(
        'motivo', x.motivo, 'valor', round(x.valor, 2), 'cobrancas', x.cob, 'clientes_com_gasto', x.clientes,
        'acionados', x.acionados, 'responderam', x.responderam,
        'por_cliente', case when coalesce(x.acionados, x.clientes, 0) > 0 then round(x.valor / coalesce(nullif(x.acionados, 0), x.clientes), 2) end
      ) order by x.valor desc) j
      from janelas w
      cross join lateral (
        select coalesce(a.motivo, b.motivo) motivo, coalesce(a.valor, 0) valor, coalesce(a.cob, 0) cob, coalesce(a.clientes, 0) clientes,
               b.acionados, b.responderam
          from (select t.motivo, sum(t.custo) valor, sum(t.cob) cob,
                       (select count(distinct k.conversa_id) from allana_custo_conversa k where k.motivo = t.motivo and k.dia >= w.de) clientes
                  from tudo t where t.dia >= w.de group by 1) a
          full join (
                select ac.motivo, count(distinct ac.conversa_id) acionados,
                       count(distinct ac.conversa_id) filter (where exists (
                         select 1 from mensagens m where m.conversa_id = ac.conversa_id and m.direcao = 'entrada' and m.tipo not in ('nota_interna', 'sistema')
                            and m.criado_em >= (ac.dia::timestamp at time zone 'America/Sao_Paulo')
                            and m.criado_em < ((ac.dia + 2)::timestamp at time zone 'America/Sao_Paulo'))) responderam
                  from allana_acoes ac where ac.dia >= w.de group by 1) b on b.motivo = a.motivo
      ) x
     group by w.k
  ),
  fila as (
    select jsonb_agg(jsonb_build_object('tipo', f.tipo, 'pendentes', f.pend, 'enviadas_7d', f.env7,
                     'primeiro_envio_7d', (f.pri7 at time zone 'America/Sao_Paulo')::date) order by f.tipo) j
      from (select f.tipo, count(*) filter (where f.status = 'agendada') pend,
                   count(*) filter (where f.status = 'enviada' and f.enviada_em >= now() - interval '7 days') env7,
                   -- revisão 18/12: o ritmo divide só pelos dias desde o 1º envio da semana (fila nova não sai lenta)
                   min(f.enviada_em) filter (where f.status = 'enviada' and f.enviada_em >= now() - interval '7 days') pri7
              from allana_fila f join conversas c on c.id = f.conversa_id
             where c.organizacao_id = v_org and coalesce(f.lote, '') not like '%teste%'
             group by 1) f
  )
  select jsonb_build_object(
    'gerado_em', now(),
    'hoje', v_hoje,
    'desde', v_desde,
    'saldo', (select e.saldo from allana_custo_estado e where e.id = 1),
    'sincronizado_em', (select e.sincronizado_em from allana_custo_estado e where e.id = 1),
    'erro', (select e.erro from allana_custo_estado e where e.id = 1),
    'dias', coalesce((select j from por_dia), '[]'::jsonb),
    'motivos', coalesce((select jsonb_object_agg(m.k, m.j) from motivos m), '{}'::jsonb),
    'movimentos', coalesce((select jsonb_agg(jsonb_build_object('em', m.em, 'tipo', m.tipo, 'valor', m.valor, 'nota', m.nota) order by m.em desc)
                              from allana_custo_mov m), '[]'::jsonb),
    'fila', coalesce((select j from fila), '[]'::jsonb),
    'fila_dias', (select to_jsonb(c.dias) from allana_ponte_config c where c.id = 1)
  ) into v_res;
  return v_res;
end
$$;
revoke all on function public.allana_gastos() from public, anon;
grant execute on function public.allana_gastos() to authenticated;
-- ---------------------------------------------------------------- O CUSTO DO PERÍODO, leve (revisão 18/12)
-- A Visão geral só precisa do total e da divisão (clientes × fora de clientes); antes ela chamava allana_pessoas inteira.
create or replace function public.allana_custo_periodo(p_de date, p_ate date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := public._allana_org_gestor();
begin
  if p_de is null or p_ate is null or p_ate < p_de then raise exception 'periodo_invalido' using errcode = '22023'; end if;
  if p_ate - p_de > 92 then raise exception 'periodo_longo' using errcode = '22023'; end if;
  return (
    with
    cc as (select k.conversa_id, sum(k.custo) custo from allana_custo_conversa k where k.dia between p_de and p_ate group by 1),
    custo as (
      select c.contato_id, sum(cc.custo) custo
        from cc join conversas c on c.id = cc.conversa_id
       where c.organizacao_id = v_org and c.contato_id is not null group by 1
    )
    select jsonb_build_object(
      'periodo', jsonb_build_object('de', p_de, 'ate', p_ate),
      'clientes_com_custo', (select count(*) from custo where custo > 0),
      'com_cliente', coalesce((select round(sum(cu.custo), 2) from custo cu), 0),
      'conversa_sem_cliente', coalesce((select round(sum(cc.custo), 2) from cc
                                         where not exists (select 1 from conversas c where c.id = cc.conversa_id and c.organizacao_id = v_org and c.contato_id is not null)), 0),
      'outros', coalesce((select jsonb_agg(jsonb_build_object('motivo', o.motivo, 'valor', o.v) order by o.v desc)
                            from (select k.motivo, round(sum(k.custo), 2) v from allana_custo_outros k where k.dia between p_de and p_ate group by 1) o), '[]'::jsonb),
      'total', round(coalesce((select sum(k.custo) from allana_custo_conversa k where k.dia between p_de and p_ate), 0)
                   + coalesce((select sum(k.custo) from allana_custo_outros k where k.dia between p_de and p_ate), 0), 2),
      'sincronizado_em', (select e.sincronizado_em from allana_custo_estado e where e.id = 1),
      'desde', (select e.desde from allana_custo_estado e where e.id = 1)
    )
  );
end
$$;
revoke all on function public.allana_custo_periodo(date, date) from public, anon;
grant execute on function public.allana_custo_periodo(date, date) to authenticated;
