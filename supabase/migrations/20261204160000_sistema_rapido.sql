-- 04/12 — SISTEMA MAIS RÁPIDO (dono: "deixa mais rápido o sistema ao todo, está completamente lento").
-- Medido em produção: o banco (Small, 2 vCPU compartilhadas, 2 GB) fica saturado por 74 crons (19 a cada minuto),
-- pelo Evolution (que mora no mesmo banco), pelo realtime e por consultas sem índice; na abertura do WhatsApp saem
-- ~40 requisições de uma vez e as triviais passam a levar 0,5 s. O que mudou (tudo já aplicado à mão em produção):
--  1) sino: a consulta de notificacoes (org + usuário, mais recentes) levava 0,5 s (3 mil chamadas/dia) → índice. 0,2 ms.
--  2) Evolution: "Message" por (instanceId, key->>'id') e (instanceId, key->>'remoteJid', status) — 50 mil + 11 mil
--     consultas/dia a 20–170 ms sem índice.
--  3) alertas do SLA: 22 mil alertas ativos (cards de JULHO "parados"/"prazo estourado") iam inteiros ao navegador a
--     cada minuto em cada aba (sla_alertas_ativos: 4,2 s, 10 MB). sla_avaliar só alerta lead/card dos últimos 30 dias;
--     o próprio tick resolve os antigos.
--  4) cadência dos vigias (cron.alter_job, aplicado à mão): sla-avaliar e fila_iris_avisos 1 → 2 min; guardiao_resposta,
--     anuncio_etiqueta, planilha-dia-eventos, ne_familia_sem_resposta, ne_sinais_varrer, anuncio_sem_resposta_subir → 5 min;
--     helena_vigia_tick → 3 min.
create index if not exists idx_notif_org_usuario_criado on public.notificacoes (organizacao_id, usuario_id, criado_em desc);
create index if not exists idx_evo_message_inst_keyid on evolution."Message" ("instanceId", (("key"->>'id')));
create index if not exists idx_evo_message_inst_jid on evolution."Message" ("instanceId", (("key"->>'remoteJid')), status);

CREATE OR REPLACE FUNCTION public.sla_avaliar(p_org uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_ativos int; v_resolvidos int; v_criados int;
begin
  drop table if exists _conv; drop table if exists _opp; drop table if exists _vig;

  create temp table _conv on commit drop as
  select c.id, c.organizacao_id, c.contato_id, c.atendente_id, ct.responsavel_id, c.status, c.criado_em,
         (c.atendente_id is not null or ct.responsavel_id is not null) as tem_humano,
         e.etapa as bot_etapa, coalesce(e.lead_quente,false) as lead_quente, e.concluido_em,
         coalesce(c.precisa_humano,false) as precisa_humano, c.precisa_humano_motivo,
         um.ult_in, um.ult_humano,
         (um.ult_in is not null and (um.ult_humano is null or um.ult_humano < um.ult_in)) as aguardando,
         coalesce(sc.lead_novo_sem_resposta_min,5)   as th_novo,
         coalesce(sc.qualificado_aguardando_min,10)  as th_qual,
         coalesce(sc.lead_quente_sem_resposta_min,15) as th_quente,
         coalesce(sc.atendimento_sem_avanco_horas,2) as th_atend_h
  from public.conversas c
  join public.sla_config sc on sc.organizacao_id = c.organizacao_id and sc.ativo
  left join public.contatos ct on ct.id = c.contato_id
  left join public.bot_conversa_estado e on e.conversa_id = c.id
  -- [20261202] A ÚLTIMA mensagem de cada lado por índice parcial (idx_msg_conv_entrada_recebida /
  -- idx_msg_conv_humano_env): antes varria TODAS as mensagens de cada conversa aberta (~9,6 mil × ~35 = 7 s).
  -- Mesmo valor que o max() de antes (criado_em é NOT NULL, então o coalesce nunca é nulo).
  left join lateral (select
      (select coalesce(m.recebida_em, m.criado_em) from public.mensagens m
        where m.conversa_id = c.id and m.direcao = 'entrada'
        order by coalesce(m.recebida_em, m.criado_em) desc limit 1) as ult_in,
      (select coalesce(m.enviada_em, m.criado_em) from public.mensagens m
        where m.conversa_id = c.id and m.direcao = 'saida'
          and ((m.autor_id is not null and m.tipo not in ('sistema','nota_interna'))
               or (m.autor_id is null and m.origem = 'telefone'))
        order by coalesce(m.enviada_em, m.criado_em) desc limit 1) as ult_humano) um on true
  where c.arquivada_em is null and c.status in ('aberta','em_atendimento','pendente')
    and (p_org is null or c.organizacao_id = p_org)
    and (sc.ativo_desde is null or c.criado_em >= sc.ativo_desde)
    -- [iris_carteira] lead entregue só à Iris não gera alerta
    and not exists (select 1 from public.iris_carteira ic where ic.conversa_id = c.id and ic.estado <> 'saiu');

  create temp table _opp on commit drop as
  select o.id, o.organizacao_id, o.contato_id, o.responsavel_id, o.entrada_em, o.movimentado_em,
         coalesce(sc.kanban_sem_avanco_horas,24) as th_kanban,
         coalesce(sc.prazo_risco_horas,40)       as th_risco,
         coalesce(sc.prazo_fechamento_horas,48)  as th_prazo
  from public.oportunidades o
  join public.sla_config sc on sc.organizacao_id = o.organizacao_id and sc.ativo
  where o.status = 'em_andamento' and (p_org is null or o.organizacao_id = p_org)
    and (sc.ativo_desde is null or o.entrada_em >= sc.ativo_desde)
    -- [iris_carteira] idem para a oportunidade (por conversa de origem ou por contato)
    -- [20261202] o OR de 4 condições virava um Materialize de 450 linhas × 7,8 mil oportunidades (0,5 s);
    -- quatro anti-joins com hash dão o mesmo conjunto em ~40 ms
    and not exists (select 1 from public.iris_carteira ic where ic.estado <> 'saiu' and ic.oportunidade_id = o.id)
    and not exists (select 1 from public.iris_carteira ic where ic.estado <> 'saiu' and ic.conversa_id = o.conversa_origem_id)
    and not exists (select 1 from public.iris_carteira ic where ic.estado <> 'saiu' and ic.contato_id = o.contato_id)
    and not exists (select 1 from public.iris_carteira ic join public.conversas cx on cx.id = ic.conversa_id
                     where ic.estado <> 'saiu' and cx.contato_id = o.contato_id);

  create temp table _vig (
    organizacao_id uuid, tipo text, severidade text, conversa_id uuid, oportunidade_id uuid,
    contato_id uuid, responsavel_id uuid, titulo text, detalhe text, vence_em timestamptz, dedup_key text
  ) on commit drop;

  insert into _vig select organizacao_id,'atendimento_sem_resposta','leve',id,null,contato_id,null,
    '⚠️ Lead novo sem resposta há '||floor(extract(epoch from (now()-ult_in))/60)::int||' min.',
    'Lead novo aguardando a primeira resposta humana.', null,'atendimento_sem_resposta:'||id
  from _conv where not tem_humano and aguardando and not lead_quente
    and bot_etapa is distinct from 'concluido' and ult_in < now() - make_interval(mins => th_novo);

  insert into _vig select organizacao_id,'atendimento_sem_resposta','amarelo',id,null,contato_id,coalesce(atendente_id,responsavel_id),
    '⚠️ Atendimento sem avanço há '||floor(extract(epoch from (now()-ult_in))/3600)::int||' h.',
    'Cliente em atendimento aguardando retorno.', null,'atendimento_sem_resposta:'||id
  from _conv where tem_humano and aguardando and ult_in < now() - make_interval(hours => th_atend_h)
    and ult_in > now() - interval '30 days';   -- [20261204] lead parado há mais de 30 dias não é alerta (eram 6,3 mil ativos, desde julho)

  insert into _vig select organizacao_id,'cliente_qualificado_aguardando_atendimento','amarelo',id,null,contato_id,null,
    '🟡 Lead qualificado aguardando atendimento há '||floor(extract(epoch from (now()-concluido_em))/60)::int||' min.',
    'Bot concluiu a triagem; nenhum humano assumiu.', null,'cliente_qualificado_aguardando_atendimento:'||id
  from _conv where bot_etapa='concluido' and not tem_humano and concluido_em is not null
    and concluido_em < now() - make_interval(mins => th_qual);

  insert into _vig select organizacao_id,'lead_quente_aguardando','vermelho',id,null,contato_id,null,
    '🚨 Lead quente parado há '||floor(extract(epoch from (now()-ult_in))/60)::int||' min. Chamar agora.',
    'Lead quente sem resposta humana.', null,'lead_quente_aguardando:'||id
  from _conv where lead_quente and not tem_humano and aguardando and ult_in < now() - make_interval(mins => th_quente);

  insert into _vig select organizacao_id,'audio_recebido_precisa_humano','imediato',id,null,contato_id,coalesce(atendente_id,responsavel_id),
    '🎧 Cliente enviou áudio durante a triagem. Atendimento humano necessário.',
    'Cliente mandou áudio; o bot pausou e pediu texto.', null,'audio_recebido_precisa_humano:'||id
  from _conv where precisa_humano and precisa_humano_motivo = 'audio_recebido_bot';

  insert into _vig select organizacao_id,'parado_ha_muito_tempo','vermelho',null,id,contato_id,responsavel_id,
    '⏳ Oportunidade parada há '||floor(extract(epoch from (now()-movimentado_em))/3600)::int||' h no Kanban.',
    'Card sem avanço de coluna.', null,'parado_ha_muito_tempo:'||id
  from _opp where movimentado_em < now() - make_interval(hours => th_kanban)
    and entrada_em > now() - interval '30 days';   -- [20261204] idem: card de meses atrás não vira alerta (eram 7,3 mil)

  insert into _vig select organizacao_id,'prazo_2_dias_em_risco','vermelho',null,id,contato_id,responsavel_id,
    '⏰ Cliente perto de 2 dias sem fechamento.',
    'Entrada há '||floor(extract(epoch from (now()-entrada_em))/3600)::int||' h; prazo de 48h se aproximando.',
    entrada_em + make_interval(hours => th_prazo),'prazo_2_dias_em_risco:'||id
  from _opp where entrada_em <= now() - make_interval(hours => th_risco)
             and entrada_em >  now() - make_interval(hours => th_prazo);

  insert into _vig select organizacao_id,'prazo_2_dias_estourado','critico',null,id,contato_id,responsavel_id,
    '🚨 Cliente há 2 dias sem fechamento. Prioridade máxima.',
    'Entrada há '||floor(extract(epoch from (now()-entrada_em))/3600)::int||' h (>48h).',
    entrada_em + make_interval(hours => th_prazo),'prazo_2_dias_estourado:'||id
  from _opp where entrada_em <= now() - make_interval(hours => th_prazo)
    and entrada_em > now() - interval '30 days';   -- [20261204] idem (eram 7,2 mil 'críticos' de julho)

  -- Regra 8: janela de 24h da Cloud API perto de expirar, em conversa QUENTE.
  insert into _vig
  select c.organizacao_id, 'janela_expirando',
    case when cj.ultima_entrada_em <= now() - interval '20 hours' then 'vermelho' else 'amarelo' end,
    c.id, null, c.contato_id, coalesce(c.atendente_id, ct.responsavel_id),
    '⏳ Janela de 24h fecha em ~'||greatest(0, floor(extract(epoch from (cj.ultima_entrada_em + interval '24 hours' - now()))/3600))::int
      ||'h — responda pra manter a conversa aberta sem template pago.',
    'Sem resposta do cliente há '||floor(extract(epoch from (now()-cj.ultima_entrada_em))/3600)::int
      ||'h. Depois de 24h só template aprovado (Meta) volta a alcançar este número.',
    cj.ultima_entrada_em + interval '24 hours', 'janela_expirando:'||c.id
  from public.conversas c
  join public.sla_config sc on sc.organizacao_id = c.organizacao_id and sc.ativo
  join public.canais ca on ca.id = c.canal_id and ca.transporte = 'cloud_api'
  join public.canal_janela cj on cj.canal_id = c.canal_id and cj.contato_id = c.contato_id
  left join public.contatos ct on ct.id = c.contato_id
  left join public.bot_conversa_estado e on e.conversa_id = c.id
  where c.arquivada_em is null and c.status in ('aberta','em_atendimento','pendente')
    and (c.atendente_id is not null or ct.responsavel_id is not null or coalesce(e.lead_quente, false))
    and cj.ultima_entrada_em <= now() - interval '16 hours'
    and cj.ultima_entrada_em >  now() - interval '24 hours'
    and (p_org is null or c.organizacao_id = p_org)
    and not exists (select 1 from public.iris_carteira ic where ic.conversa_id = c.id and ic.estado <> 'saiu');

  -- [20261020200000] Só grava o que é NOVO ou MUDOU. Antes, todo alerta ativo (~9,7 mil) era
  -- reescrito a cada minuto só pra avançar atualizado_em (99% dos UPDATEs e ~94% do WAL do banco).
  -- (1) NOT EXISTS: alerta ativo idêntico nem entra no INSERT — não é travado nem reescrito
  --     (o ON CONFLICT trava a linha mesmo quando o WHERE do DO UPDATE dá falso).
  -- (2) WHERE do DO UPDATE: a mesma guarda no árbitro do conflito (rede pra corrida).
  -- As duas comparam TODAS as colunas do SET: severidade, titulo, detalhe, responsavel_id, vence_em.
  -- Coluna nova no SET => entra nas DUAS listas abaixo, senão a mudança dela se perde.
  insert into public.sla_alertas
    (organizacao_id, tipo, severidade, conversa_id, oportunidade_id, contato_id, responsavel_id, titulo, detalhe, vence_em, dedup_key)
  select v.organizacao_id, v.tipo, v.severidade, v.conversa_id, v.oportunidade_id, v.contato_id, v.responsavel_id,
         v.titulo, v.detalhe, v.vence_em, v.dedup_key
  from (
    select distinct on (organizacao_id, dedup_key)
      organizacao_id, tipo, severidade, conversa_id, oportunidade_id, contato_id, responsavel_id, titulo, detalhe, vence_em, dedup_key
    from _vig
    order by organizacao_id, dedup_key,
      case severidade when 'imediato' then 5 when 'critico' then 4 when 'vermelho' then 3 when 'amarelo' then 2 else 1 end desc
  ) v
  where not exists (
    select 1 from public.sla_alertas a
    where a.organizacao_id = v.organizacao_id and a.dedup_key = v.dedup_key and a.resolvido_em is null
      and (a.severidade, a.titulo, a.detalhe, a.responsavel_id, a.vence_em)
          is not distinct from (v.severidade, v.titulo, v.detalhe, v.responsavel_id, v.vence_em))
  on conflict (organizacao_id, dedup_key) where resolvido_em is null do update set
    severidade = excluded.severidade, titulo = excluded.titulo, detalhe = excluded.detalhe,
    responsavel_id = excluded.responsavel_id, vence_em = excluded.vence_em, atualizado_em = now()
  where (sla_alertas.severidade, sla_alertas.titulo, sla_alertas.detalhe, sla_alertas.responsavel_id, sla_alertas.vence_em)
        is distinct from (excluded.severidade, excluded.titulo, excluded.detalhe, excluded.responsavel_id, excluded.vence_em);
  get diagnostics v_criados = row_count;  -- agora = inseridos + realmente alterados (só log do cron)

  update public.sla_alertas a set resolvido_em = now(), resolucao = 'auto', atualizado_em = now()
  where a.resolvido_em is null and a.tipo not in ('vacuo_aviso', 'robo_ligar', 'vacuo_cutucada', 'vacuo_fechado') and (p_org is null or a.organizacao_id = p_org)
    and not exists (select 1 from _vig v where v.organizacao_id = a.organizacao_id and v.dedup_key = a.dedup_key);
  get diagnostics v_resolvidos = row_count;

  select count(*) into v_ativos from public.sla_alertas
    where resolvido_em is null and (p_org is null or organizacao_id = p_org);

  return jsonb_build_object('ativos', v_ativos, 'upsertados', v_criados, 'auto_resolvidos', v_resolvidos);
end $function$
;
