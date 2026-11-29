-- 29/11 — "relatório do dia por link" gerado NA NUVEM (função relatorio-link), no lugar do gerador em Python do Mac
-- (~/Atenvo/relatorios-v3). Esta migration só cria o que a função precisa; NÃO agenda nada (sem cron) e não envia nada.
--   1) public.relatorio_dia_bruto(p_dia): a coleta do coleta.py numa chamada só — devolve { dia: {dados, extras}, periodo: P }
--      nas MESMAS formas que o Python grava em dados/dia-AAAA-MM-DD.json e dados/periodo-DIA-DIA.json (sem o dólar, que
--      é HTTP do Banco Central e fica na função). Mesmas RPCs e tabelas, mesma janela (00:00 a 24:00 em -03).
--      As somas e a mediana (numeric) saem como TEXTO, como a CLI do Supabase devolve ao Python ("9587390", "16137.9").
--      Diferença do Python: lá cada consulta que falha vira lista vazia; aqui uma falha derruba a chamada (melhor não
--      mandar relatório do que mandar com um pedaço zerado sem ninguém saber).
--   2) public.relatorio_link_envios: um envio por dia (dia único), para o relatório não sair duas vezes no grupo.
--   3) segredo 'relatorio_link' em webhook_config (cabeçalho x-relatorio-secret da função).

create or replace function public.relatorio_dia_bruto(p_dia date)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $rel$
select jsonb_build_object(
  'dia', jsonb_build_object(
    'dados', public.avaliacao_diaria_dados(p_dia),
    'extras', public.avaliacao_diaria_extras(p_dia)),
  'periodo', jsonb_build_object(
    'ini', p_dia::text,
    'fim', p_dia::text,
    'humano_motivo', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select coalesce(e.detalhe->>'motivo','?') motivo, count(*) n from public.ia_eventos e
       where e.tipo='chamou_humano' and e.criado_em >= (p_dia::text || ' 00:00-03')::timestamptz and e.criado_em < ((p_dia + 1)::text || ' 00:00-03')::timestamptz group by 1 order by 2 desc) t),
    'humano_dia', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select (e.criado_em at time zone 'America/Sao_Paulo')::date::text dia, count(*) n from public.ia_eventos e
       where e.tipo='chamou_humano' and e.criado_em >= (p_dia::text || ' 00:00-03')::timestamptz and e.criado_em < ((p_dia + 1)::text || ' 00:00-03')::timestamptz group by 1 order by 1) t),
    'robo_humano', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select coalesce(c.precisa_humano_motivo,'?') motivo, count(*) n from public.conversas c
       where c.precisa_humano_em >= (p_dia::text || ' 00:00-03')::timestamptz and c.precisa_humano_em < ((p_dia + 1)::text || ' 00:00-03')::timestamptz
         and c.precisa_humano_motivo in ('bot_nao_entendeu','cpf_invalido','orfao_bot_pausou') group by 1) t),
    'retomadas', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select f.status, coalesce(f.motivo,'-') motivo, count(*) n from public.iris_retomada_fila f
       where f.criado_em >= (p_dia::text || ' 00:00-03')::timestamptz and f.criado_em < ((p_dia + 1)::text || ' 00:00-03')::timestamptz group by 1,2) t),
    'eventos_iris', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select e.tipo, count(*) n from public.ia_eventos e
       where e.criado_em >= (p_dia::text || ' 00:00-03')::timestamptz and e.criado_em < ((p_dia + 1)::text || ' 00:00-03')::timestamptz
         and e.tipo in ('retomada_lote','nudge_enviado','iris_voz_falhou','guardrail_bloqueou','erro_turno','envio_falhou','quota_gemini','sobrecarga_transitoria','pausada_humano','pausada_humano_guarda','despedida_enviada','optout','extracao_resultado','iris_portabilidade_proposta','iris_recup_aceita','turno_abortado_msg_nova')
       group by 1 order by 2 desc) t),
    'etapas_agora', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select s.status, s.etapa, count(*) n from public.ia_sessoes s
       where s.atualizado_em > now() - interval '30 days' group by 1,2 order by 3 desc) t),
    'parados_agora', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      with sess as (select s.id, s.conversa_id from public.ia_sessoes s where s.status in ('pausada','ativa') and s.ultima_msg_cliente_em > now() - interval '30 days'),
       ult as (select s.*, m.em from sess s cross join lateral (select m.direcao, coalesce(m.enviada_em,m.criado_em) em from public.mensagens m where m.conversa_id=s.conversa_id and m.tipo not in ('sistema','nota_interna') order by coalesce(m.enviada_em,m.criado_em) desc limit 1) m where m.direcao='entrada' and m.em < now() - interval '4 hours')
      select coalesce(us.nome,'(sem atendente)') nome, count(*) n, count(*) filter (where u.em < now() - interval '24 hours') mais_24h, count(*) filter (where u.em < now() - interval '72 hours') mais_72h
        from ult u join public.conversas c on c.id=u.conversa_id left join public.usuarios us on us.id=c.atendente_id
       where c.arquivada_em is null and c.status::text='aberta' group by 1 order by 2 desc) t),
    'resposta_humana', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      with ent as (select m.conversa_id, m.criado_em, c.atendente_id,
         (select min(s.criado_em) from public.mensagens s where s.conversa_id=m.conversa_id and s.direcao='saida' and s.autor_id is not null and s.tipo not in ('sistema','nota_interna') and s.criado_em > m.criado_em and s.criado_em < m.criado_em + interval '3 days') resp,
         lag(m.direcao) over (partition by m.conversa_id order by m.criado_em) ant
         from public.mensagens m join public.conversas c on c.id=m.conversa_id
         where m.criado_em >= (p_dia::text || ' 00:00-03')::timestamptz and m.criado_em < ((p_dia + 1)::text || ' 00:00-03')::timestamptz and m.tipo not in ('sistema','nota_interna') and c.atendente_id is not null and m.direcao in ('entrada','saida'))
      select u.nome, count(*) filter (where resp is not null) respondidas, count(*) pedidos,
         (round((percentile_cont(0.5) within group (order by extract(epoch from (resp - ent.criado_em))/60.0) filter (where resp is not null))::numeric, 1))::text mediana_min
        from ent join public.usuarios u on u.id=ent.atendente_id
       where ent.ant is distinct from 'entrada' and exists (select 1 from public.mensagens h where h.conversa_id=ent.conversa_id and h.autor_id is not null and h.direcao='saida' and h.criado_em < ent.criado_em)
         and exists (select 1 from public.mensagens e2 where e2.id is not null and e2.conversa_id=ent.conversa_id and e2.criado_em=ent.criado_em and e2.direcao='entrada')
       group by 1 order by 3 desc) t),
    'custo_dia', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select (e.criado_em at time zone 'America/Sao_Paulo')::date::text dia,
        (sum(coalesce((e.detalhe->>'tokens_in')::numeric, e.tokens_in, 0)) filter (where e.tipo='gemini_call'))::text tin,
        (sum(coalesce((e.detalhe->>'tokens_out')::numeric, e.tokens_out, 0)) filter (where e.tipo='gemini_call'))::text tout,
        (sum(coalesce((e.detalhe->>'cache')::numeric,0)) filter (where e.tipo='gemini_call'))::text cache,
        count(*) filter (where e.tipo='gemini_call') calls, count(distinct e.conversa_id) filter (where e.tipo='gemini_call') conversas,
        (sum(coalesce((e.detalhe->>'duracao_s')::numeric,0)) filter (where e.tipo='iris_voz_uso' and e.detalhe->>'ok'='true'))::text voz_s,
        (sum(coalesce((e.detalhe->>'chars')::numeric,0)) filter (where e.tipo='iris_voz_uso' and e.detalhe->>'ok'='true'))::text voz_chars
        from public.ia_eventos e
       where e.criado_em >= (p_dia::text || ' 00:00-03')::timestamptz and e.criado_em < ((p_dia + 1)::text || ' 00:00-03')::timestamptz and e.tipo in ('gemini_call','iris_voz_uso') group by 1 order by 1) t),
    'dash_kpis', (select to_jsonb(public.dash_v5_kpis('de300000-0000-4000-8000-000000000001'::uuid, (p_dia::text || ' 00:00-03')::timestamptz, ((p_dia + 1)::text || ' 00:00-03')::timestamptz))),
    'dash_iris_funil', (select to_jsonb(public.dash_v5i_funil('de300000-0000-4000-8000-000000000001'::uuid, (p_dia::text || ' 00:00-03')::timestamptz, ((p_dia + 1)::text || ' 00:00-03')::timestamptz))),
    'dash_robo', (select to_jsonb(public.dash_v5_robo('de300000-0000-4000-8000-000000000001'::uuid, (p_dia::text || ' 00:00-03')::timestamptz, ((p_dia + 1)::text || ' 00:00-03')::timestamptz))),
    'canais', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select id::text, nome_interno, campanha from public.canais where campanha in ('diego','antonio','antonio2','juros')) t),
    'avisos_grupo', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select status, count(*) n from public.equipe_avisos_grupo group by 1) t)
  ))
$rel$;
comment on function public.relatorio_dia_bruto(date) is
  '29/11: coleta do relatório do dia por link (o que o coleta.py do Mac fazia): { dia: {dados, extras}, periodo }. Só leitura; só a função relatorio-link chama.';
revoke all on function public.relatorio_dia_bruto(date) from public, anon, authenticated;
grant execute on function public.relatorio_dia_bruto(date) to service_role;

-- um envio por dia: a função reserva a linha ('enviando') ANTES de mandar; o dia repetido bate no único e não sai de novo
create table if not exists public.relatorio_link_envios (
  id uuid primary key default gen_random_uuid(),
  dia date not null unique,
  codigo text not null,                      -- nome do arquivo no depósito "relatorios" (sem .html) = o ?c= do link
  status text not null default 'enviando',   -- enviando | enviado | incerto (a Evolution não respondeu: conferir no grupo)
  id_mensagem text,
  criado_em timestamptz not null default now()
);
alter table public.relatorio_link_envios enable row level security;
-- (sem políticas: só a função, com a chave de serviço, lê e escreve; tabela nova sem grant dá "permission denied")
grant select, insert, update, delete on public.relatorio_link_envios to service_role;

-- segredo do agendador/chamada manual (cabeçalho x-relatorio-secret)
insert into public.webhook_config (chave, secret)
values ('relatorio_link', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (chave) do nothing;
