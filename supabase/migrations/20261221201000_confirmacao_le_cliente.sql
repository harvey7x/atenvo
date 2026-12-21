-- 21/12 (revisão, dono autorizou): a confirmação de visita lê o que o cliente mandou depois de marcar.
drop function if exists public.allana_confirmar_bloqueio(uuid);
create or replace function public.allana_confirmar_bloqueio(p_conversa uuid, p_presencial uuid) returns text
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  -- (21/12, revisão caso Júlio) antes de confirmar a visita, ler o que o cliente mandou DEPOIS que a visita foi marcada
  with desde as (select greatest(coalesce(p.marcado_em, p.atualizado_em, now() - interval '3 days'), coalesce(p.atualizado_em, '-infinity'::timestamptz), now() - interval '3 days') d
                   from (select 1) x left join public.presenciais p on p.id = p_presencial),
       ult_saida as (select max(m.criado_em) em from public.mensagens m where m.conversa_id = p_conversa and m.direcao = 'saida'
                       and m.tipo::text not in ('sistema', 'nota_interna')),
       ent as (select lower(coalesce(m.conteudo, '')) t, m.criado_em from public.mensagens m
                where m.conversa_id = p_conversa and m.direcao = 'entrada' and m.criado_em > (select d from desde)
                  and m.tipo::text not in ('sistema', 'nota_interna'))
  select case
    when exists (select 1 from ent where t ~* '(n[aã]o (vou|vai|posso|consigo|irei|vamos|tenho como)( mais)? ?(conseguir |poder |dar pra |estar |mais )?(ir|comparecer|chegar|estar|vir|passar)|n[aã]o vou conseguir|n[aã]o vou poder|desmarc|cancel|remarc|outro dia|outra data|n[aã]o vou estar|imprevisto|hospital|n[aã]o d[aá] (pra|para) (ir|mim))')
      then 'cliente avisou que não vem'
    when exists (select 1 from ent where ent.criado_em > coalesce((select em from ult_saida), '-infinity'::timestamptz)
                   and ent.criado_em < now() - interval '2 minutes')
      then 'cliente esperando resposta'
  end
$$;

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

CREATE OR REPLACE FUNCTION public.trg_allana_fila_bloqueio()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  -- (21/12) confirmação com mensagem do cliente sem resposta (ou aviso de que não vem): segura; tenta de novo no próximo giro
  if old.status = 'agendada' and new.status = 'enviada' and new.tipo in ('confirmar', 'levar')
     and public.allana_confirmar_bloqueio(new.conversa_id, new.presencial_id) is not null then
    return null;
  end if;
  if old.status = 'agendada' and new.status = 'enviada' and coalesce(new.lote, '') not in ('garantia-equipe', 'correcao-recesso')
     and public.allana_fila_bloqueio(new.conversa_id, new.tipo) is not null then
    return null;
  end if;
  return new;
exception when others then return new;
end $function$;
