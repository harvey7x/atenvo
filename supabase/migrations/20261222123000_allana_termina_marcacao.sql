-- 22/12 (revisão, dono autorizou): a Allana termina a marcação que ela mesma ofereceu (visita/ligação antiga não segura)
CREATE OR REPLACE FUNCTION public.allana_fila_bloqueio(p_conversa uuid, p_tipo text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with c as (select cv.id, cv.contato_id from public.conversas cv where cv.id = p_conversa),
  card as (select fc.nome from c join public.oportunidades o on o.contato_id = c.contato_id and o.status = 'em_andamento'
             join public.funil_colunas fc on fc.id = o.coluna_id order by o.atualizado_em desc limit 1)
  select case
    -- (21/12, revisão caso Júlio) confirmação de visita: o cliente avisou que não vem → não confirma (cancela de vez)
    when p_tipo in ('confirmar', 'levar') then nullif(public.allana_confirmar_bloqueio(p_conversa,
           (select p.id from c join public.presenciais p on p.contato_id = c.contato_id where p.status = 'marcado' and p.quando > now() order by p.quando limit 1)),
           'cliente esperando resposta')
    when p_tipo not in ('retomada', 'ligar', 'assumir') then null
    when public.allana_cliente_fechado(p_conversa) then 'cliente fechado'
    when (select nome from card) ilike 'assinar%' then 'card em Assinar'
    -- (22/12, revisão: Nara, Marjore) a própria Allana ofereceu horários e o cliente respondeu depois: ela termina a marcação
    -- (a visita/ligação antiga não segura); se alguém da equipe falou depois da oferta, a conversa é da equipe
    when p_tipo = 'assumir' and exists (
           select 1 from (select s.criado_em, s.conteudo from public.mensagens s join c on s.conversa_id = c.id
                           where s.direcao = 'saida' and s.tipo::text not in ('sistema', 'nota_interna')
                           order by s.criado_em desc limit 1) u
            where u.criado_em > now() - interval '6 hours'
              and u.conteudo ~* '(qual (fica|[eé]) melhor|qual (hor[aá]rio|dia)|tenho [^?]{0,80}\d{1,2}\s*(h|:))'
              and not exists (select 1 from public.mensagens e join c on e.conversa_id = c.id where e.direcao = 'saida' and e.criado_em >= u.criado_em
                                and (e.autor_id is not null or e.origem::text = 'telefone'))
              and exists (select 1 from public.mensagens r join c on r.conversa_id = c.id where r.direcao = 'entrada' and r.criado_em > u.criado_em)) then null
    when exists (select 1 from c join public.presenciais p on p.contato_id = c.contato_id
                  where p.status = 'marcado' and p.quando > now() - interval '7 days') then 'visita marcada'
    when exists (select 1 from c join public.ligacoes_marcadas l on l.contato_id = c.contato_id
                  where l.criado_em > now() - interval '30 days'
                    and (l.status = 'marcada' or (l.status in ('ligou', 'nao_atendeu') and l.status_em > now() - interval '7 days'))) then 'ligação marcada'
    when exists (select 1 from c join public.atd_reunioes r on r.contato_id = c.contato_id
                  where r.status in ('marcada', 'feita') and r.inicio > now() - interval '7 days') then 'ligação marcada'
    when (select nome from card) ilike 'reuni%' then 'card em Reunião Marcada'
    -- a campanha "ligar" é para quem já entregou tudo e ficou sem retorno: documentação completa não bloqueia ela
    when p_tipo = 'ligar' then null
    -- (dono 20/12, "o cliente que está respondendo sim tem interesse e não está sendo respondido") respondeu ao disparo:
    -- a Allana assume mesmo com card antigo em Aguardando atendente / passagem antiga (regra do disparo de 19/12)
    when p_tipo = 'assumir' and public.disparo_respondeu_de_verdade(p_conversa) then null
    when (select nome from card) ilike 'aguardando atendente' then 'card em Aguardando atendente'
    when exists (select 1 from c join public.mensagens m on m.conversa_id = c.id where m.tipo = 'nota_interna'
                  and m.conteudo like '🤖 Allana passou este cliente para a equipe%' and m.conteudo not like '%não conseguiu%'
                  and m.criado_em > now() - interval '30 days') then 'documentação completa (Allana já passou)'
  end
$function$;
