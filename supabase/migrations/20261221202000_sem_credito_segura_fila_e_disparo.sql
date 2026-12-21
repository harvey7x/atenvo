-- 21/12 (revisão, dono autorizou): com a Allana sem crédito (carteira ou parte da inteligência zerada), a fila e o
-- remarketing esperam; andam sozinhos depois da recarga.
alter table public.allana_ponte_config add column if not exists sem_credito_em timestamptz;
create or replace function public.allana_sem_credito() returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce((select (c.sem_credito_em is not null or c.saldo < 1) and c.saldo_em > now() - interval '15 minutes'
                     from public.allana_ponte_config c where c.id = 1), false)
$$;

CREATE OR REPLACE FUNCTION public.mensagens_agendadas_reivindicar(p_limite integer DEFAULT 30)
 RETURNS SETOF mensagens_agendadas
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- (20/12, dono: "não permita que mensagens programadas continuem quando o cliente fizer uma pergunta, pedir para parar ou recusar")
  -- disparo em vários balões: se o cliente escreveu depois do 1º balão com recusa, pedido de parar ou pergunta, o resto não sai;
  -- e quem virou não elegível, fechado, com visita/ligação ou pediu para não receber não recebe mais nada do disparo.
  update public.mensagens_agendadas a
     set status = 'cancelada', atualizado_em = now(),
         metadados = a.metadados || jsonb_build_object('cancelado_em', now(), 'cancelado_motivo', z.motivo)
    from (
      select a1.id,
             case when exists (select 1 from public.mensagens m where m.conversa_id = a1.conversa_id and m.direcao = 'entrada'
                                 and m.criado_em > (select min(e.enviada_em) from public.mensagens_agendadas e where e.conversa_id = a1.conversa_id
                                                     and e.metadados->>'disparo' = a1.metadados->>'disparo' and e.status = 'enviada')
                                 and (m.conteudo ~ '\?' or m.conteudo ~* '(\mn[aã]o (quero|tenho interesse|me (mande|manda|chame|chama|ligue))|para de|pare de|sem interesse|me (tira|remove|exclui)|bloque|denunci|golpe|\mquem (é|e|eh|seria)\M|o que (é|e) isso|desisto|n[aã]o,? obrigad)'))
                  then 'cliente_respondeu_no_meio'
                  when exists (select 1 from public.wa_optout o join public.conversas c on c.contato_id = o.contato_id where c.id = a1.conversa_id)
                    or exists (select 1 from public.atd_wa_optout o join public.conversas c on c.contato_id = o.contato_id where c.id = a1.conversa_id)
                  then 'pediu_para_nao_receber'
                  -- (21/12, revisão) antes do 1º balão: quem já pediu para sair, recusou, disse que não recebe ou combinou outra data
                  when not exists (select 1 from public.mensagens_agendadas e where e.conversa_id = a1.conversa_id
                                     and e.metadados->>'disparo' = a1.metadados->>'disparo' and e.status = 'enviada')
                       and public.disparo_historico_bloqueia(a1.conversa_id, a1.criado_em) is not null
                  then 'historico: ' || public.disparo_historico_bloqueia(a1.conversa_id, a1.criado_em)
                  else (select public.disparo_nao_mandar(c.contato_id) from public.conversas c where c.id = a1.conversa_id)
             end motivo
        from public.mensagens_agendadas a1
       where a1.status = 'agendada' and a1.executar_em <= now() and a1.metadados ? 'disparo'
    ) z
   where a.id = z.id and z.motivo is not null;

  return query
  with cand as (
    select distinct on (canal_id) id
    from public.mensagens_agendadas
    where ((status = 'agendada'   and executar_em <= now())
           -- (21/12, revisão) Allana sem crédito: o remarketing espera (quem responder receberia só "instabilidade")
           and not (metadados ? 'disparo' and public.allana_sem_credito()))
       or (status = 'processando' and atualizado_em < now() - interval '5 minutes')  -- lease vencido = órfã
    order by canal_id, executar_em
    limit greatest(1, p_limite)
  )
  update public.mensagens_agendadas m
     set status = 'processando', tentativas = tentativas + 1, atualizado_em = now()
    from cand
   where m.id = cand.id
     and (
       (m.status = 'agendada'    and m.executar_em <= now())
       or (m.status = 'processando' and m.atualizado_em < now() - interval '5 minutes')
     )
  returning m.*;
end $function$;
