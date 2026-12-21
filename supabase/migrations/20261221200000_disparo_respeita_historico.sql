-- 21/12 (revisão, dono autorizou): o remarketing não sai para quem, nos últimos 60 dias, pediu para sair, recusou,
-- disse que não recebe benefício/é CLT ou combinou falar em outra data. Só antes do 1º balão.
create or replace function public.disparo_historico_bloqueia(p_conversa uuid, p_antes timestamptz default now()) returns text
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  -- (21/12, revisão) o que o cliente já disse nos últimos 60 dias, antes do remarketing: não manda o 1º balão
  select case
    when bool_or(t ~* '^\s*(sair|parar|pare|encerrar|stop|cancelar)\s*[.!]*\s*$'
                 or t ~* '(me (tira|tire|remove|remova|exclui|exclua)|n[aã]o (me )?(mande|manda|envie|chame|chama) mais|pare de (me )?(mandar|enviar|chamar)|para de (me )?(mandar|enviar|chamar)|suspend|cancel(a|e|ar) (o |meu )?cadastro|n[aã]o quero (mais )?(receber|mensage))')
      then 'pediu para sair'
    when bool_or(t ~* '^\W*(n[aã]o,? ?(quero|obrigad[oa]|obg|tenho interesse|preciso|vou querer)( mais)?|no momento n[aã]o|vou deixar( assim| pra l[aá])?|deixa (assim|pra l[aá])|sem interesse|desisto)\W*(,? ?obrigad[oa]|,? ?obg)?\W*$'
                 or t ~* '(n[aã]o tenho (mais )?interesse|vou deixar assim|n[aã]o quero mais (nada|saber))')
      then 'recusou'
    when bool_or(t ~* '(n[aã]o (recebo|tenho)( nenhum| nada de)? ?(benef|aposentad|pens|inss|do inss)|n[aã]o sou (aposentad|pensionista))'
                 or t ~* '^\W*(oi,? )?(eu )?(sou |s[oó] |trabalho (de |com )?|eu trabalho (de |com )?)?(clt|carteira assinada)( mesmo)?\W*$')
      then 'não recebe benefício'
    when bool_or(t ~* '((em|at[eé]|depois de|s[oó] (em|no|para|pra)|no m[eê]s de|l[aá] (pra|para|em)|pra|para) (janeiro|fevereiro|mar[cç]o|abril|maio|junho)|ano que vem|m[eê]s que vem|pr[oó]ximo m[eê]s|depois das festas|depois do (natal|ano novo|carnaval))')
      then 'combinou outra data'
  end
  from (select lower(coalesce(m.conteudo, '')) t from public.mensagens m
         where m.conversa_id = p_conversa and m.direcao = 'entrada' and m.criado_em > p_antes - interval '60 days' and m.criado_em < p_antes
           and m.tipo::text not in ('sistema', 'nota_interna')) x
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
    where (status = 'agendada'   and executar_em <= now())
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
