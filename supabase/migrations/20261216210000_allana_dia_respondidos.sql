-- 16/12: clientes passados pela Allana e já respondidos pela equipe continuam no painel
CREATE OR REPLACE FUNCTION public.allana_dia_para(p_org uuid, p_ator uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := p_ator; v_papel text; v_admin boolean;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_lig jsonb; v_pre jsonb; v_cli jsonb; v_resp jsonb;
begin
  if v_uid is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  v_papel := public.assistente_papel(p_org, v_uid);
  if v_papel is null then raise exception 'sem_acesso' using errcode = 'insufficient_privilege'; end if;
  v_admin := v_papel = 'admin';

  -- ligações marcadas sem baixa (as de hoje e as dos últimos 3 dias que ninguém registrou)
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'conversa_id', x.conversa_id, 'cliente', x.cliente, 'atendente', x.atendente,
           'meu', x.atendente_id = v_uid, 'quando', x.quando, 'hora', x.hora_preferida, 'periodo', x.periodo, 'forma', x.forma) order by x.quando, x.id), '[]'::jsonb)
    into v_lig
    from (select l.id, l.conversa_id, l.atendente_id, l.hora_preferida, l.periodo, l.forma,
                 coalesce(nullif(btrim(ct.nome), ''), 'Cliente') cliente, u.nome atendente,
                 (l.dia + make_time(case when h.m is not null and h.m[1]::int <= 23 then h.m[1]::int when l.periodo = 'manha' then 9 else 13 end,
                                    case when h.m is not null and coalesce(h.m[2], '0')::int <= 59 then coalesce(h.m[2], '0')::int else 0 end, 0))
                   at time zone 'America/Sao_Paulo' as quando
            from ligacoes_marcadas l
            cross join lateral (select regexp_match(l.hora_preferida, '^\s*(\d{1,2})\s*(?:h|:|horas|$)\s*(\d{2})?') m) h
            left join contatos ct on ct.id = l.contato_id
            left join usuarios u on u.id = l.atendente_id
           where l.organizacao_id = p_org and l.status = 'marcada' and l.dia between v_hoje - 3 and v_hoje
             and (v_admin or l.atendente_id = v_uid)
           order by l.dia desc, l.id limit 100) x;

  -- presenciais de hoje que ainda não têm "compareceu / não compareceu"
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'conversa_id', x.conversa_id, 'cliente', x.cliente, 'atendente', x.atendente,
           'meu', x.dono = v_uid, 'quando', x.quando) order by x.quando, x.id), '[]'::jsonb)
    into v_pre
    from (select p.id, p.quando, cv.id conversa_id, coalesce(cv.atendente_id, ct.responsavel_id) dono, u.nome atendente,
                 coalesce(nullif(btrim(p.cliente_nome), ''), nullif(btrim(ct.nome), ''), 'Cliente') cliente
            from presenciais p
            left join contatos ct on ct.id = p.contato_id
            left join lateral (select c.id, c.atendente_id from conversas c where c.contato_id = p.contato_id and c.organizacao_id = p_org
                                order by c.ultima_interacao_em desc nulls last limit 1) cv on true
            left join usuarios u on u.id = coalesce(cv.atendente_id, ct.responsavel_id)
           where p.organizacao_id = p_org and p.status = 'marcado' and p.comparecimento is null
             and p.quando >= v_hoje::timestamp at time zone 'America/Sao_Paulo'
             and p.quando < (v_hoje + 1)::timestamp at time zone 'America/Sao_Paulo'
             and (v_admin or coalesce(cv.atendente_id, ct.responsavel_id) = v_uid)
           limit 100) x;

  -- clientes com a vez da equipe: a Allana passou e ninguém falou depois, ou a última mensagem é do cliente (24 h, 10+ min).
  -- Fora: quem a Allana ainda atende ou já tem na fila para chamar, conversa fechada/arquivada, mensagem de despedida ("ok",
  -- "obrigado") e, entre os passados, quem já tem visita ou ligação marcada (aparece nas outras listas quando chegar o dia).
  with base as (
    select c.id, c.atendente_id, c.contato_id, ct.nome, ac.status lana, ac.atualizado_em passou_em, um.direcao, um.criado_em ult_em, um.conteudo, um.tipo
      from conversas c
      join contatos ct on ct.id = c.contato_id
      left join allana_conversas ac on ac.conversa_id = c.id
      join lateral (select m.direcao, m.criado_em, m.conteudo, m.tipo from mensagens m
                     where m.conversa_id = c.id and m.tipo <> 'nota_interna' order by m.criado_em desc limit 1) um on true
     where c.organizacao_id = p_org and c.atendente_id is not null and (v_admin or c.atendente_id = v_uid)
       and c.status = 'aberta' and c.arquivada_em is null and c.ultima_interacao_em > now() - interval '3 days'
       and coalesce(ac.status, '') <> 'ativa'
       and not exists (select 1 from allana_fila f where f.conversa_id = c.id and f.status = 'agendada')
  ), marc as (
    select b.*, (b.lana = 'equipe' and b.passou_em > now() - interval '3 days'
                 and not exists (select 1 from mensagens h where h.conversa_id = b.id and h.direcao = 'saida' and h.tipo <> 'nota_interna'
                                   and (h.autor_id is not null or h.origem = 'telefone') and h.criado_em > b.passou_em - interval '5 minutes')
                 and not exists (select 1 from presenciais p where p.contato_id = b.contato_id and p.status = 'marcado' and p.comparecimento is null
                                   and p.quando >= v_hoje::timestamp at time zone 'America/Sao_Paulo')
                 and not exists (select 1 from ligacoes_marcadas l where l.contato_id = b.contato_id and l.status = 'marcada' and l.dia >= v_hoje)) passado
      from base b
  ), fila as (
    select m.*, case when m.passado then 'passado' else 'esperando' end motivo_fila,
           case when m.passado then m.passou_em else m.ult_em end desde
      from marc m
     where m.passado
        or (m.direcao = 'entrada' and m.ult_em between now() - interval '24 hours' and now() - interval '10 minutes'
            and not (m.tipo = 'texto' and btrim(lower(coalesce(m.conteudo, ''))) ~ '^(ok|okay|t[aá]( bom)?|blz|beleza|certo|combinado|(muito )?obrigad[oa]|obg|valeu|de nada|am[eé]m|👍|🙏|❤️|😊|[[:punct:][:space:]])+$'))
  )
  select jsonb_build_object(
           'passados', count(*) filter (where motivo_fila = 'passado'), 'passados_meus', count(*) filter (where motivo_fila = 'passado' and atendente_id = v_uid),
           'esperando', count(*) filter (where motivo_fila = 'esperando'), 'esperando_meus', count(*) filter (where motivo_fila = 'esperando' and atendente_id = v_uid),
           'lista', coalesce((select jsonb_agg(jsonb_build_object('conversa_id', y.id, 'cliente', coalesce(nullif(btrim(y.nome), ''), 'Cliente'), 'atendente', u.nome,
                                'meu', y.atendente_id = v_uid, 'tipo', y.motivo_fila, 'desde', y.desde,
                                'resumo', case when y.motivo_fila = 'passado' then (select left(btrim(substring(n2.conteudo from 'Resumo:\s*(.*)')), 700) from mensagens n2
                                   where n2.conversa_id = y.id and n2.tipo = 'nota_interna' and n2.conteudo ~ 'passou este cliente' order by n2.criado_em desc limit 1) end) order by y.desde)
                                from (select f.*, row_number() over (partition by f.motivo_fila, f.atendente_id order by f.desde) n from fila f) y
                                left join usuarios u on u.id = y.atendente_id where y.n <= 30), '[]'::jsonb))
    into v_cli from fila;

  -- 16/12 (dono: 'quando o atendente responde, tem que aparecer um sinal, para não se perder depois'): clientes que a Allana
  -- passou nos últimos 3 dias e a equipe já respondeu. vez = 'equipe' quando o cliente falou por último (menos 'ok', 'obrigado').
  select coalesce(jsonb_agg(jsonb_build_object('conversa_id', z.id, 'cliente', z.cliente, 'atendente', z.atendente, 'meu', z.atendente_id = v_uid,
           'desde', z.ult_em, 'vez', z.vez, 'resumo', z.resumo) order by (z.vez = 'equipe') desc, case when z.vez = 'equipe' then z.ult_em end, z.ult_em desc), '[]'::jsonb)
    into v_resp
    from (select c.id, c.atendente_id, u.nome atendente, coalesce(nullif(btrim(ct.nome), ''), 'Cliente') cliente, um.criado_em ult_em,
                 left(btrim(substring(nt.conteudo from 'Resumo:\s*(.*)')), 700) resumo,
                 case when um.direcao = 'entrada' and not (um.tipo = 'texto' and btrim(lower(coalesce(um.conteudo, ''))) ~ '^(ok|okay|t[aá]( bom)?|blz|beleza|certo|combinado|(muito )?obrigad[oa]|obg|valeu|de nada|am[eé]m|👍|🙏|❤️|😊|[[:punct:][:space:]])+$')
                      then 'equipe' else 'cliente' end vez
            from allana_conversas ac
            join conversas c on c.id = ac.conversa_id
            join contatos ct on ct.id = c.contato_id
            left join usuarios u on u.id = c.atendente_id
            join lateral (select n.criado_em, n.conteudo from mensagens n where n.conversa_id = c.id and n.tipo = 'nota_interna' and n.conteudo ~ 'passou este cliente'
                             and n.criado_em > now() - interval '3 days' order by n.criado_em desc limit 1) nt on true
            join lateral (select m.direcao, m.criado_em, m.conteudo, m.tipo from mensagens m
                           where m.conversa_id = c.id and m.tipo <> 'nota_interna' order by m.criado_em desc limit 1) um on true
           where c.organizacao_id = p_org and ac.status = 'equipe' and ac.atualizado_em > now() - interval '3 days'
             and c.atendente_id is not null and (v_admin or c.atendente_id = v_uid) and c.status = 'aberta' and c.arquivada_em is null
             and exists (select 1 from mensagens h where h.conversa_id = c.id and h.direcao = 'saida' and h.tipo <> 'nota_interna'
                           and (h.autor_id is not null or h.origem = 'telefone') and h.criado_em > nt.criado_em)
           limit 200) z;

  return jsonb_build_object('agora', now(), 'eh_admin', v_admin, 'ligacoes', v_lig, 'presenciais', v_pre, 'clientes', v_cli, 'respondidos', v_resp);
end
$function$;
