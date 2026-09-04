-- RECUPERAÇÃO das vítimas do apagão de crédito do Gemini (03/09 20:01 SP → recarga).
-- RODAR SÓ DEPOIS que o crédito do Google AI Studio for recarregado (senão a IA re-falha e re-larga).
-- Efeito: devolve pra IA os leads que foram entregues ao humano por 'falha_tecnica' durante o apagão
-- (sem humano ter respondido). Quem nunca foi cumprimentado recomeça do zero (abertura); quem já
-- estava no meio da conversa RETOMA de onde parou. Escalonado ~3 min (anti-ban). Idempotente.
with vitimas as (
  select s.id as sessao_id, s.conversa_id,
         coalesce(s.dados->>'abertura_enviada','false') = 'true' as ja_cumprimentado,
         row_number() over (order by s.criado_em) as rn
  from ia_sessoes s
  join conversas c on c.id = s.conversa_id
  where s.status = 'handoff'
    and c.precisa_humano = true and c.precisa_humano_motivo = 'falha_tecnica'
    and s.atualizado_em > '2026-09-03 22:00+00'
    and not exists (select 1 from mensagens h where h.conversa_id = c.id and h.direcao = 'saida'
                    and (h.autor_id is not null or h.origem = 'telefone') and h.criado_em > '2026-09-03 22:00+00')
),
conv as (
  update conversas c
     set precisa_humano = false, precisa_humano_motivo = null, precisa_humano_em = null
    from vitimas v where c.id = v.conversa_id
  returning c.id
),
sess as (
  update ia_sessoes s
     set status = 'ativa',
         -- TODOS recebem a abertura de RETOMADA (pede desculpa pela demora e retoma): os 25 já ouviram
         -- "vou passar pra um colega, ele já continua" e ninguém veio — reabrir sem reconhecer isso
         -- seria estranho. retomada=true + abertura_enviada=false; teve_inbound=true libera a escada
         -- de nudge depois (retomada fria não ganha escada). Quem já tinha respondido o benefício
         -- ouve a pergunta de novo — aceitável ("vai recomeçar", palavras do dono).
         dados = (s.dados - 'aguardando_humano')
                 || jsonb_build_object('falhas_tecnicas', 0, 'turnos_vazios', 0, 'nudge_n', 0,
                                       'retomada', true, 'retomada_dias', 0, 'teve_inbound', true,
                                       'abertura_enviada', false),
         processar_apos = now() + (v.rn * interval '3 minutes') + (random() * interval '60 seconds'),
         atualizado_em = now()
    from vitimas v where s.id = v.sessao_id
  returning s.id, v.ja_cumprimentado, s.processar_apos
)
select count(*) as recuperadas,
       count(*) filter (where ja_cumprimentado) as retomam,
       count(*) filter (where not ja_cumprimentado) as recomecam,
       to_char(min(processar_apos) at time zone 'America/Sao_Paulo','HH24:MI') as primeiro_sp,
       to_char(max(processar_apos) at time zone 'America/Sao_Paulo','HH24:MI') as ultimo_sp
from sess;
