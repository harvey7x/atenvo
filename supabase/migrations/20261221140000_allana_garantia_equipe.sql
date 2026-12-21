-- 21/12 GARANTIA DE RESPOSTA (dono: "Ligar a regra", com "responder agora quem está esperando").
-- Cliente que a Allana passou para a equipe, escreveu depois e ficou 15 min sem resposta da equipe:
--   8h–20h → a Allana responde (nota "[equipe_sem_resposta] Esperando há N min.") e devolve para a equipe (o motor marca handoff);
--   fora disso → um recado só ("a equipe responde a partir das 8h"), no máximo um por noite.
-- Uma vez por sequência de mensagens do cliente (nova vez só depois de alguma resposta). Janela: 72 h.
-- Não mexe em: cliente fechado, quem pediu para não receber, quem só mandou "ok"/"obrigado"/figurinha.
-- A ponte (tick) manda: põe a conversa de volta com a Lana, chama /retomar e cancela se a equipe responder antes.
-- Desligar: update allana_ponte_config set garantia_ativa = false where id = 1;
alter table public.allana_ponte_config add column if not exists garantia_ativa boolean not null default true;

create or replace function public.allana_garantia_enfileirar(p_executar boolean default true)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_h int := extract(hour from now() at time zone 'America/Sao_Paulo'); v_dentro boolean; v_n int := 0; v_lista jsonb;
begin
  if not coalesce((select garantia_ativa from allana_ponte_config where id = 1), false) then return jsonb_build_object('nada', 'desligada'); end if;
  v_dentro := v_h >= 8 and v_h < 20;
  with base as (
    select a.conversa_id, coalesce(c.ultimo_canal_id, c.canal_id) canal_id, c.contato_id,
      (select max(m.criado_em) from mensagens m where m.conversa_id = a.conversa_id and m.direcao = 'saida' and m.tipo::text not in ('sistema', 'nota_interna')) ult_saida,
      (select m.direcao::text || '|' || m.criado_em::text from mensagens m where m.conversa_id = a.conversa_id and m.tipo::text not in ('sistema', 'nota_interna') order by m.criado_em desc limit 1) ult
    from allana_conversas a join conversas c on c.id = a.conversa_id
    where a.status = 'equipe' and c.status::text = 'aberta' and c.arquivada_em is null
      and c.ultima_interacao_em > now() - interval '73 hours'),
  cand as (
    select b.*, (select min(m.criado_em) from mensagens m where m.conversa_id = b.conversa_id and m.direcao = 'entrada'
                   and m.tipo::text not in ('sistema', 'nota_interna') and m.criado_em > coalesce(b.ult_saida, '-infinity')) inicio
    from base b
    where split_part(b.ult, '|', 1) = 'entrada'
      and split_part(b.ult, '|', 2)::timestamptz < now() - interval '15 minutes'
      and split_part(b.ult, '|', 2)::timestamptz > now() - interval '72 hours'),
  ok as (
    select c.* from cand c
    where not allana_cliente_fechado(c.conversa_id)
      and not exists (select 1 from wa_optout o where o.contato_id = c.contato_id)
      and not exists (select 1 from atd_wa_optout o where o.contato_id = c.contato_id)
      -- só "ok", "obrigado", figurinha… não pede resposta
      and exists (select 1 from mensagens m where m.conversa_id = c.conversa_id and m.direcao = 'entrada' and m.criado_em >= c.inicio
                    and m.tipo::text not in ('sistema', 'nota_interna')
                    and not (m.tipo::text in ('texto', 'reacao', 'sticker', 'figurinha') and coalesce(btrim(m.conteudo), '') ~* '^(ok+|okay|t[aá]|ta bom|t[aá] bom|blz|beleza|certo|combinado|obrigad[oa]s?|obg|brigad[oa]|valeu|vlw|show|perfeito|[[:punct:][:space:]]|[^[:alnum:]])*$'))
      -- uma vez por sequência do cliente
      and not exists (select 1 from allana_fila f where f.conversa_id = c.conversa_id and f.lote = 'garantia-equipe' and f.criado_em > coalesce(c.ult_saida, '-infinity'))
      and not exists (select 1 from allana_fila f where f.conversa_id = c.conversa_id and f.status = 'agendada' and f.tipo = 'assumir')
      -- fora do horário: um recado só por noite
      and (v_dentro or not exists (select 1 from allana_fila f where f.conversa_id = c.conversa_id and f.lote = 'garantia-equipe'
                                      and f.nota like '[equipe_sem_resposta] Fora do horário%' and f.criado_em > now() - interval '12 hours'))),
  ins as (
    insert into allana_fila (conversa_id, canal_id, tipo, prioridade, lote, nota, status, agendar_para)
    select k.conversa_id, k.canal_id, 'assumir', 23, 'garantia-equipe',
      case when v_dentro then '[equipe_sem_resposta] Esperando há ' || greatest(15, floor(extract(epoch from now() - k.inicio) / 60))::int || ' min.'
           else '[equipe_sem_resposta] Fora do horário: diga só que a equipe responde a partir das 8h.' end,
      'agendada', now()
    from ok k where p_executar
    returning conversa_id)
  select count(*), coalesce(jsonb_agg(left(conversa_id::text, 8)), '[]') into v_n, v_lista from (select conversa_id from ins union all select conversa_id from ok where not p_executar) x;
  return jsonb_build_object('dentro_do_horario', v_dentro, 'enfileirados', v_n, 'conversas', v_lista, 'executou', p_executar);
end $$;
revoke all on function public.allana_garantia_enfileirar(boolean) from public, anon, authenticated;

select cron.unschedule('allana_garantia_equipe') where exists (select 1 from cron.job where jobname = 'allana_garantia_equipe');
select cron.schedule('allana_garantia_equipe', '* * * * *', $$select public.allana_garantia_enfileirar(true)$$);
