-- 22/12 (revisão, dono autorizou): ligação remarcada depois da passagem entra na agenda com o horário novo
CREATE OR REPLACE FUNCTION public.allana_registrar_ligacao(p_conversa uuid, p_resumo text, p_agora timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare c record; v_f text; v_conf text; v_msg boolean := false; v_d text[]; v_h text[]; v_hoje date := (p_agora at time zone 'America/Sao_Paulo')::date; v_dia date; v_hora int; v_min text; v_per text; v_id uuid; v_lem uuid; v_txt text;
begin
  select cv.organizacao_id org, cv.contato_id ct, coalesce(cv.atendente_id, k.responsavel_id) dono, k.nome into c from conversas cv join contatos k on k.id = cv.contato_id where cv.id = p_conversa;
  if c.org is null then return jsonb_build_object('erro', 'conversa'); end if;
  if c.dono is null then return jsonb_build_object('erro', 'sem_atendente'); end if;
  -- só a partir da palavra "ligação/ligar" do resumo
  v_f := lower(substring(p_resumo from '(?i)(liga[çr][^.]*)'));
  -- (22/12, revisão caso Wagner) "a ligação de hoje 16h20 não aconteceu. Remarcada para amanhã às 9h": vale a remarcação, não o horário velho
  if v_f is null or v_f ~ '(n[aã]o aconteceu|n[aã]o (ligou|atendeu|conseguiu)|faltou|desmarc|perdeu)' or v_f !~ '\d{1,2}\s*(h|:)' then
    v_txt := lower(substring(p_resumo from '(?i)((remarcad|reagendad|nova liga|ficou (para|pra)|passou (para|pra))[^.]*)'));
    if v_txt ~ '\d{1,2}\s*(h|:)' and v_txt ~ '(hoje|amanh|segunda|ter[cç]a|quarta|quinta|sexta|\d{1,2}/\d{1,2})' then v_f := v_txt; end if;
    v_txt := null;
  end if;
  -- (21/12, correção da Giovana, caso Ricardo) o resumo dizia "falta e-mail e horário da ligação", mas a Allana já tinha confirmado
  -- ao cliente "o atendimento segue por mensagem, hoje a partir das 13h": nada entrava na lista. O que a Allana CONFIRMOU ao cliente
  -- (mensagem "Combinado…" com dia e hora, na última meia hora, que não seja de visita) vale quando o resumo não traz dia e hora.
  select lower(m.conteudo) into v_conf from mensagens m
   where m.conversa_id = p_conversa and m.direcao = 'saida' and m.autor_id is null and m.tipo::text = 'texto'
     and m.criado_em > p_agora - interval '30 minutes' and m.criado_em <= p_agora + interval '1 minute'
     -- (22/12, caso Wagner) "Desculpa a demora! Fechado, amanhã às 9h o consultor te liga" também é confirmação
     and m.conteudo ~* '(^|[!.]\s*)(combinad|fechado)' and m.conteudo ~ '\d{1,2}\s*(h|:)'
     and m.conteudo ~* '(hoje|amanh|segunda|ter[cç]a|quarta|quinta|sexta|\d{1,2}/\d{1,2})'
     and m.conteudo !~* '(escrit[oó]rio|visita|endere[cç]o|\msala\M|passadinha|te espero|presencial)'
   order by m.criado_em desc limit 1;
  if v_conf is not null and (v_f is null or v_f ~ 'falta' or v_f !~ '\d{1,2}\s*(h|:)'
                              or v_f !~ '(hoje|amanh|segunda|ter[cç]a|quarta|quinta|sexta|\d{1,2}/\d{1,2})') then
    v_f := v_conf;
    v_msg := v_conf !~ 'liga' and v_conf ~ '(mensagem|whats|por aqui)';
  end if;
  if v_f is null or v_f ~ 'falta combinar' or (v_conf is distinct from v_f and lower(p_resumo) ~ 'falta[^.]*combinar[^.]*liga') then return jsonb_build_object('erro', 'sem_combinado'); end if;
  v_d := regexp_match(v_f, '(\d{1,2})/(\d{1,2})');
  if v_d is not null then
    begin v_dia := make_date(extract(year from v_hoje)::int, v_d[2]::int, v_d[1]::int); exception when others then return jsonb_build_object('erro', 'data'); end;
    if v_dia < v_hoje - 60 then v_dia := (v_dia + interval '1 year')::date; end if;
  elsif v_f ~ 'depois de amanh' then v_dia := v_hoje + 2;
  elsif v_f ~ 'amanh' then v_dia := v_hoje + 1;
  elsif v_f ~ '\mhoje\M' then v_dia := v_hoje;
  -- (19/12, caso Karen) dia da semana escrito: o próximo com esse nome
  elsif v_f ~ 'segunda' then v_dia := v_hoje + ((1 - extract(isodow from v_hoje)::int + 7) % 7) + case when extract(isodow from v_hoje) = 1 then 7 else 0 end;
  elsif v_f ~ 'ter[cç]a' then v_dia := v_hoje + ((2 - extract(isodow from v_hoje)::int + 7) % 7) + case when extract(isodow from v_hoje) = 2 then 7 else 0 end;
  elsif v_f ~ 'quarta' then v_dia := v_hoje + ((3 - extract(isodow from v_hoje)::int + 7) % 7) + case when extract(isodow from v_hoje) = 3 then 7 else 0 end;
  elsif v_f ~ 'quinta' then v_dia := v_hoje + ((4 - extract(isodow from v_hoje)::int + 7) % 7) + case when extract(isodow from v_hoje) = 4 then 7 else 0 end;
  elsif v_f ~ 'sexta' then v_dia := v_hoje + ((5 - extract(isodow from v_hoje)::int + 7) % 7) + case when extract(isodow from v_hoje) = 5 then 7 else 0 end;
  end if;
  if v_dia is null then return jsonb_build_object('erro', 'sem_dia'); end if;
  -- (19/12, dono: "sábado e domingo a gente não trabalha, não marca ligação") dia sem expediente vai para o próximo dia útil
  while not public.planilha_dia_util(v_dia) loop v_dia := v_dia + 1; end loop;
  if v_dia < v_hoje then return jsonb_build_object('erro', 'passado'); end if;
  v_h := regexp_match(v_f, '(\d{1,2})\s*(?:h|:|horas)\s*(\d{2})?');
  if v_h is not null then v_hora := v_h[1]::int; v_min := coalesce(v_h[2], '00'); end if;
  v_per := case when v_hora is not null then case when v_hora < 12 then 'manha' else 'tarde' end when v_f ~ 'manh[aã]\M' and v_f !~ 'amanh' then 'manha' when v_f ~ 'tarde' then 'tarde' end;
  if v_per is null then return jsonb_build_object('erro', 'sem_horario'); end if;
  -- (21/12, correção da Juliana, caso Eunice) o resumo antigo ("21/12 às 11h20") voltava depois da ligação feita e criava
  -- uma ligação nova num horário que já passou (e de manhã ela ia para a reserva). Horário passado não marca.
  if v_dia = v_hoje and v_hora is not null
     and (v_dia + make_time(v_hora, coalesce(v_min, '00')::int, 0)) at time zone 'America/Sao_Paulo' < p_agora - interval '15 minutes' then
    return jsonb_build_object('erro', 'passado'); end if;
  c.dono := ligacao_quem_liga(c.dono, (v_dia + make_time(coalesce(v_hora, case v_per when 'manha' then 9 else 13 end), coalesce(v_min, '00')::int, 0)) at time zone 'America/Sao_Paulo', c.ct);
  v_txt := to_char(v_dia, 'DD/MM') || coalesce(' às ' || v_hora || 'h' || coalesce(nullif(v_min, '00'), ''), case v_per when 'manha' then ' de manhã' else ' à tarde' end);
  select id into v_id from ligacoes_marcadas where contato_id = c.ct and status = 'marcada' for update;
  if v_id is not null and exists (select 1 from ligacoes_marcadas where id = v_id and dia = v_dia and periodo = v_per and coalesce(hora_preferida, '') = coalesce(v_hora || 'h' || coalesce(nullif(v_min, '00'), ''), '')) then
    return jsonb_build_object('ok', true, 'ja_existia', true, 'quando', v_txt); end if;
  insert into assistente_lembretes (organizacao_id, usuario_id, texto, quando, origem)
  values (c.org, c.dono, left('Ligar para ' || coalesce(nullif(btrim(c.nome), ''), 'o cliente') || ' (combinado com a Allana)', 200),
          greatest((v_dia + make_time(coalesce(v_hora, case v_per when 'manha' then 9 else 13 end), coalesce(v_min, '00')::int, 0)) at time zone 'America/Sao_Paulo' - interval '10 minutes', p_agora), 'iris') returning id into v_lem;
  if v_id is not null then
    update assistente_lembretes set status = 'cancelado' where id = (select lembrete_id from ligacoes_marcadas where id = v_id) and status in ('pendente', 'avisado');
    update ligacoes_marcadas set dia = v_dia, periodo = v_per, hora_preferida = v_hora || 'h' || coalesce(nullif(v_min, '00'), ''), atendente_id = c.dono, conversa_id = p_conversa, lembrete_id = v_lem, forma = 'ligacao', motivo = 'combinado com a Allana', atualizado_em = now() where id = v_id;
  else
    insert into ligacoes_marcadas (organizacao_id, conversa_id, contato_id, atendente_id, dia, periodo, hora_preferida, motivo, criado_por, lembrete_id)
    values (c.org, p_conversa, c.ct, c.dono, v_dia, v_per, v_hora || 'h' || coalesce(nullif(v_min, '00'), ''), case when v_msg then 'combinado com a Allana: atendimento POR MENSAGEM no WhatsApp (o cliente não quer ligação)' else 'combinado com a Allana' end, 'allana', v_lem) returning id into v_id;
  end if;
  insert into notificacoes (organizacao_id, usuario_id, tipo, titulo, corpo, rota, ref_id)
  values (c.org, c.dono, 'ligacao_marcada', 'Ligação marcada pela Allana', coalesce(c.nome, 'Cliente') || ' · ' || v_txt, '/whatsapp?conversa=' || p_conversa, v_id);
  return jsonb_build_object('ok', true, 'quando', v_txt);
end $function$;
