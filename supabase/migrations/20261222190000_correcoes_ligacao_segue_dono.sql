-- Correções de 22/12 (Juliana, Giovana, Isadora): ligação e conversa ficam com o dono do cliente.
create or replace function public.ligacao_no_horario_do_dono(p_contato uuid, p_dono uuid, p_agora timestamptz default now())
 returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  -- falso quando o cliente tem ligação marcada para antes de essa pessoa começar a trabalhar (manhã da Giovana)
  select not exists (
    select 1 from agenda_janela_atendente j
      join (select l.ligar_em quando from ligacoes_marcadas l where l.contato_id = p_contato and l.status = 'marcada' and l.forma = 'ligacao' and l.ligar_em > p_agora
            union all
            select a.inicio from atd_reunioes a where a.contato_id = p_contato and a.status = 'marcada' and a.tipo = 'ligacao' and a.inicio > p_agora) x
        on (x.quando at time zone 'America/Sao_Paulo')::time < j.inicio
     where j.usuario_id = p_dono)
$function$;
revoke all on function public.ligacao_no_horario_do_dono(uuid, uuid, timestamptz) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.allana_registrar_ligacao(p_conversa uuid, p_resumo text, p_agora timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare c record; v_f text; v_conf text; v_msg boolean := false; v_d text[]; v_h text[]; v_hoje date := (p_agora at time zone 'America/Sao_Paulo')::date; v_dia date; v_hora int; v_min text; v_per text; v_id uuid; v_lem uuid; v_txt text; v_ref date;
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
  -- (22/12, caso Doralina) "qualquer horário, das 9h às 17h" é o expediente, não a hora combinada
  select lower(regexp_replace(m.conteudo, 'das\s+\d{1,2}\s*h?\s*[àa]s\s+\d{1,2}\s*h?', '', 'gi')) into v_conf from mensagens m
   where m.conversa_id = p_conversa and m.direcao = 'saida' and m.autor_id is null and m.tipo::text = 'texto'
     and m.criado_em > p_agora - interval '30 minutes' and m.criado_em <= p_agora + interval '1 minute'
     -- (22/12, caso Wagner) "Desculpa a demora! Fechado, amanhã às 9h o consultor te liga" também é confirmação
     -- (22/12, casos Sandra, Caroline, Ivone, Rafael) "Perfeito… fica marcada a ligação", "Anotei a ligação para hoje às 15h" também são
     and (m.conteudo ~* '(^|[!.]\s*)(combinad|fechado)'
          or (m.conteudo ~* '\mlig(a|ar|ação|amos)\M' and m.conteudo ~* '(combinad|marcad[ao]|anotad[ao]|anotei|agendad[ao]|te liga|liga (pra|para|pro))'))
     and m.conteudo !~* '(qual hor[aá]rio|qual fica|prefere|pode ser\?|n[aã]o consigo)'
     and regexp_replace(m.conteudo, 'das\s+\d{1,2}\s*h?\s*[àa]s\s+\d{1,2}\s*h?', '', 'gi') ~ '\d{1,2}\s*(h|:)'
     and m.conteudo ~* '(hoje|amanh|segunda|ter[cç]a|quarta|quinta|sexta|\d{1,2}/\d{1,2})'
     and m.conteudo !~* '(escrit[oó]rio|visita|endere[cç]o|\msala\M|passadinha|te espero|presencial)'
   order by m.criado_em desc limit 1;
  if v_conf is not null and (v_f is null or v_f ~ 'falta' or v_f !~ '\d{1,2}\s*(h|:)'
                              or v_f !~ '(hoje|amanh|segunda|ter[cç]a|quarta|quinta|sexta|\d{1,2}/\d{1,2})') then
    v_f := v_conf;
    v_msg := v_conf !~ 'liga' and v_conf ~ '(mensagem|whats|por aqui)';
  end if;
  if v_f is null or v_f ~ 'falta combinar' or (v_conf is distinct from v_f and lower(p_resumo) ~ 'falta[^.]*combinar[^.]*liga') then return jsonb_build_object('erro', 'sem_combinado'); end if;
  -- (22/12) o resumo não fala em ligação: só marca se a própria mensagem da Allana falar em ligar ou em seguir por mensagem
  if p_resumo !~* 'liga' and v_f = v_conf and v_f !~ '(\mlig(a|ar|ação|amos)\M|mensagem|whats|por aqui)' then return jsonb_build_object('erro', 'sem_combinado'); end if;
  -- (22/12, caso Luciano) o mesmo resumo volta dias depois ("combinada para amanhã às 9h"): "amanhã" conta do dia em que foi escrito
  -- pela primeira vez, senão nasce uma ligação nova todo dia
  v_ref := v_hoje;
  if v_f is distinct from v_conf then
    select least(v_hoje, (min(m.criado_em) at time zone 'America/Sao_Paulo')::date) into v_ref from mensagens m
     where m.conversa_id = p_conversa and m.tipo::text = 'nota_interna' and m.criado_em > p_agora - interval '10 days' and m.criado_em <= p_agora
       and position(v_f in lower(m.conteudo)) > 0;
    v_ref := coalesce(v_ref, v_hoje);
  end if;
  v_d := regexp_match(v_f, '(\d{1,2})/(\d{1,2})');
  if v_d is not null then
    begin v_dia := make_date(extract(year from v_hoje)::int, v_d[2]::int, v_d[1]::int); exception when others then return jsonb_build_object('erro', 'data'); end;
    if v_dia < v_hoje - 60 then v_dia := (v_dia + interval '1 year')::date; end if;
  elsif v_f ~ 'depois de amanh' then v_dia := v_ref + 2;
  elsif v_f ~ 'amanh' then v_dia := v_ref + 1;
  elsif v_f ~ '\mhoje\M' then v_dia := v_ref;
  -- (19/12, caso Karen) dia da semana escrito: o próximo com esse nome
  elsif v_f ~ 'segunda' then v_dia := v_ref + ((1 - extract(isodow from v_ref)::int + 7) % 7) + case when extract(isodow from v_ref) = 1 then 7 else 0 end;
  elsif v_f ~ 'ter[cç]a' then v_dia := v_ref + ((2 - extract(isodow from v_ref)::int + 7) % 7) + case when extract(isodow from v_ref) = 2 then 7 else 0 end;
  elsif v_f ~ 'quarta' then v_dia := v_ref + ((3 - extract(isodow from v_ref)::int + 7) % 7) + case when extract(isodow from v_ref) = 3 then 7 else 0 end;
  elsif v_f ~ 'quinta' then v_dia := v_ref + ((4 - extract(isodow from v_ref)::int + 7) % 7) + case when extract(isodow from v_ref) = 4 then 7 else 0 end;
  elsif v_f ~ 'sexta' then v_dia := v_ref + ((5 - extract(isodow from v_ref)::int + 7) % 7) + case when extract(isodow from v_ref) = 5 then 7 else 0 end;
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

CREATE OR REPLACE FUNCTION public.allana_vigia_enfileirar(p_executar boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  cfg public.allana_ponte_config%rowtype;
  v_lista jsonb;
  v_n int := 0;
begin
  select * into cfg from public.allana_ponte_config where id = 1;
  if cfg is null then return jsonb_build_object('ok', false, 'erro', 'sem_config'); end if;

  with base as (
    select cv.id, cv.canal_id, cv.contato_id, ct.nome, cv.etiquetas, cv.arquivada_em,
           l.direcao, l.origem, l.autor_id, l.conteudo, l.criado_em ult_em,
           (select m.criado_em from public.mensagens m where m.conversa_id = cv.id and m.direcao = 'entrada'
             order by m.criado_em desc limit 1) ult_cliente_em
      from public.conversas cv
      join public.contatos ct on ct.id = cv.contato_id
      cross join lateral (select m.* from public.mensagens m where m.conversa_id = cv.id and m.tipo <> 'nota_interna'
                           order by m.criado_em desc limit 1) l
     where cv.canal_id = any(cfg.vigia_canais)
       -- (20/12) número desconectado: a resposta não chegaria (caso ANTONIO 2.0)
       and exists (select 1 from public.canais ca where ca.id = cv.canal_id and ca.status_integracao = 'conectado')
       -- arquivada só entra quando o cliente VOLTOU PELO ANÚNCIO depois de arquivada
       and ((cv.status = 'aberta' and cv.arquivada_em is null)
            or (cv.arquivada_em is not null and not public.fn_ddd_fora_rs(cv.contato_id) and exists (select 1 from public.mensagens m where m.conversa_id = cv.id and m.direcao = 'entrada'
                 and m.criado_em > greatest(cv.arquivada_em, now() - interval '24 hours')
                 and (m.conteudo ilike '%vi o anúncio%' or m.conteudo ilike '%posso ter mais informações%' or m.conteudo ilike 'Formulário do anúncio%'))))
       -- quem chegou depois que esta regra entrou nunca "vence" de um dia para o outro
       and cv.ultima_interacao_em > greatest(now() - interval '72 hours', cfg.vigia_desde)
  ), alvo as (
    select b.*,
           case when b.direcao = 'entrada' then 'cliente_sem_resposta' else 'robo_terminou_triagem' end motivo
      from base b
      -- (20/12) conferência do disparo calculada UMA vez por conversa (era 3x e a busca passou de 8 s com o disparo de 1.600)
      cross join lateral (select case when b.ult_cliente_em > coalesce((select max(a.enviada_em) from public.mensagens_agendadas a where a.conversa_id = b.id
                                       and a.metadados ? 'disparo' and a.status = 'enviada'), now() - interval '4 days')
                          
                                     -- (21/12 lentidão) filtro barato antes: só quem recebeu o 1º balão há menos de 4 dias e escreveu depois dele
                                     and exists (select 1 from public.mensagens_agendadas b1 where b1.conversa_id = b.id and b1.metadados ? 'disparo'
                                                  and b1.metadados->>'balao' = '1' and b1.status = 'enviada' and b1.enviada_em > now() - interval '4 days'
                                                  and b.ult_cliente_em > b1.enviada_em + interval '15 seconds')
                          then public.disparo_respondeu_de_verdade(b.id) else false end disp offset 0) dsp
     where (
            -- (20/12, caso Baron) respondeu ao 1º balão do disparo: espera foto e áudio saírem; quem assume é o caminho do disparo (com a nota dele)
            (b.direcao = 'entrada' and b.ult_em < now() - make_interval(mins => cfg.vigia_espera_min) and not public.disparo_segura(b.id))
            -- (19/12) respondeu ao disparo antes do áudio: a última mensagem é o próprio disparo, mas ele está esperando resposta
         or (dsp.disp and b.ult_em < now() - make_interval(mins => cfg.vigia_espera_min))
         or (b.direcao = 'saida' and b.autor_id is null and b.origem = 'bot'
             and coalesce(b.conteudo, '') ilike 'Já vou seguir com a sua análise%'
             and b.ult_em < now() - make_interval(mins => cfg.vigia_espera_robo_min))
           )
       -- atendimento em andamento com a equipe: alguém da equipe falou há pouco (antes: "falou alguma vez na vida")
       -- (19/12) respondeu ao disparo: a Allana assume mesmo que a equipe tenha falado antes do disparo
       and (dsp.disp or not exists (select 1 from public.mensagens m where m.conversa_id = b.id and m.direcao = 'saida'
                        and (m.autor_id is not null or m.origem = 'telefone') and m.tipo <> 'nota_interna'
                        and m.criado_em > now() - make_interval(days => cfg.vigia_equipe_dias)))
       -- cliente que já passou para a equipe (reunião, documentos, assinatura) ou já fechou é da equipe
       and (dsp.disp or not (
         exists (select 1 from public.mensagens m where m.conversa_id = b.id and m.direcao = 'saida'
                  and (m.autor_id is not null or m.origem = 'telefone') and m.tipo <> 'nota_interna')
         and exists (select 1 from public.oportunidades o join public.funil_colunas fc on fc.id = o.coluna_id
                      where o.contato_id = b.contato_id
                        and (o.status = 'ganho' or (o.status = 'em_andamento' and (fc.nome ilike 'reuni%' or fc.nome ilike 'documentos' or fc.nome ilike 'aguardando atendente' or fc.nome ilike 'assinar'))))))
       -- (19/12, revisão 15 min: Vania 4x, Patrick, Florinda; 10:15 de novo: Sindy, Elaine, Ana Ortiz, Cláudio) só "Ok / Tá bom / obrigada" desde a última mensagem nossa não faz a Allana assumir
       and (b.direcao <> 'entrada' or dsp.disp   -- (22/12, revisão caso André) resposta ao disparo ("Bom dia") conta, mesmo curta
              or exists (select 1 from public.mensagens m where m.conversa_id = b.id and m.direcao = 'entrada'
              and m.criado_em > coalesce((select max(s.criado_em) from public.mensagens s where s.conversa_id = b.id and s.direcao = 'saida'
                                          and s.tipo::text not in ('sistema', 'nota_interna')), '-infinity'::timestamptz)
              and not (m.tipo::text = 'texto' and public.so_agradeceu(m.conteudo))))
       -- cliente fechado nunca volta para a Allana (nem pelo disparo)
       and not public.allana_cliente_fechado(b.id)
       -- (22/12, correção da Juliana, caso Valdori) card em Assinar: só falta fechar, é da equipe — nem a resposta ao disparo traz a Allana
       and not exists (select 1 from public.oportunidades o join public.funil_colunas fc on fc.id = o.coluna_id
                        where o.contato_id = b.contato_id and o.status = 'em_andamento' and fc.nome ilike 'assinar')
       -- (19/12 tarde) confirmação/despedida sem pergunta pendente e conversa só com mensagens automáticas não fazem a Allana assumir
       -- (dono 20/12) "Sim" ao disparo é interesse, não despedida
       and (b.direcao <> 'entrada' or dsp.disp or not public.so_confirmou(b.id))
       and not public.conversa_so_automatica(b.id)
       -- clientes do Matheus: a Lana nunca entra
       and not exists (select 1 from public.mensagens m where m.conversa_id = b.id and m.direcao = 'saida' and m.autor_id = any(coalesce(cfg.atendentes_fora, '{}'::uuid[])))
       -- já com a Lana, ou a Lana passou para a equipe
       and not exists (select 1 from public.allana_conversas a where a.conversa_id = b.id
                        and ((a.status = 'equipe' and not dsp.disp)
                             -- com a Lana, mas ela não respondeu em 20 min (travou, caiu, acabou o saldo): volta para a fila
                             or (a.status = 'ativa' and not dsp.disp and not (b.direcao = 'entrada' and b.ult_em < now() - interval '20 minutes'))))
       -- a Lana já foi chamada depois desta mensagem: não chama de novo pela mesma mensagem
       and not exists (select 1 from public.allana_fila f where f.conversa_id = b.id and f.tipo = 'assumir' and f.status = 'enviada' and f.enviada_em > b.ult_em)
       -- só a própria fila de "assumir" segura: quem esperava na retomada e ESCREVEU passa para cá
       and not exists (select 1 from public.allana_fila f where f.conversa_id = b.id and f.status = 'agendada' and f.tipo = 'assumir')
       -- deu erro três vezes na última hora: espera, não fica tentando sem parar
       and (select count(*) from public.allana_fila f where f.conversa_id = b.id and f.status = 'erro' and f.criado_em > now() - interval '1 hour') < 3
       -- (20/12) a guarda barrou (card com a equipe / visita marcada): não volta a entrar a cada minuto; só se o cliente escrever de novo
       and not exists (select 1 from public.allana_fila f where f.conversa_id = b.id and f.status = 'cancelada' and f.erro like 'guarda:%'
                         and f.criado_em > coalesce(b.ult_cliente_em, '-infinity'::timestamptz) and f.criado_em > now() - interval '24 hours')
       -- pediu para não receber
       and not exists (select 1 from public.wa_optout o where o.contato_id = b.contato_id)
       and not exists (select 1 from public.atd_wa_optout o where o.contato_id = b.contato_id)
       -- automação pós-fluxo do robô em andamento (saudação + áudios): não fala junto (esquecida aberta não segura para sempre)
       and not exists (select 1 from public.emprestimo_pos_fluxo p where p.conversa_id = b.id and p.encerrado_em is null and p.aberto_em > now() - interval '2 hours')
       -- robô ainda processando esta conversa
       and not exists (select 1 from public.bot_conversa_estado e where e.conversa_id = b.id and e.processando_ate > now())
  ), lista as (
    select a.*,
           (exists (select 1 from public.mensagens m where m.conversa_id = a.id and m.direcao = 'entrada'
                     and m.criado_em > now() - interval '72 hours'
                     and (m.conteudo ilike '%vi o anúncio%' or m.conteudo ilike '%posso ter mais informações%' or m.conteudo ilike 'Formulário do anúncio%'))
             or 'VOLTOU DO ANÚNCIO' = any(coalesce(a.etiquetas, '{}'))) anuncio,
           greatest(0, floor(extract(epoch from now() - coalesce(a.ult_cliente_em, a.ult_em)) / 60))::int espera_min,
           public.disparo_respondido(a.id) disparo_lote,
           public.disparo_respondeu(a.id) disparo,
           -- (21/12, revisão caso 1178) o mesmo cliente com a equipe em outro número: vai para a equipe, não para a Allana
           public.contato_gemeo_da_equipe(a.contato_id) gemeo
      from alvo a
       -- (dono 16/12: "os meus clientes deixam comigo") parado há mais de 1 h no nome do Matheus: não entra na recuperação
     where not exists (select 1 from public.conversas c2 where c2.id = a.id and c2.atendente_id = any(coalesce(cfg.atendentes_fora, '{}'::uuid[]))
                        and coalesce(a.ult_cliente_em, a.ult_em) < now() - interval '60 minutes')
  )
  select coalesce(jsonb_agg(jsonb_build_object('conversa_id', l.id, 'canal_id', l.canal_id, 'nome', l.nome, 'motivo', l.motivo,
           'anuncio', l.anuncio, 'espera_min', l.espera_min, 'disparo', l.disparo, 'disparo_lote', l.disparo_lote, 'gemeo', l.gemeo) order by l.ult_cliente_em desc nulls last), '[]'::jsonb)
    into v_lista from lista l;

  if p_executar and cfg.vigia_ativo then
    -- (21/12, revisão caso 1178) mesmo cliente com a equipe em outro número: fica com a mesma atendente, com nota;
    -- marcado como da equipe, a garantia de 15 min cobre se ninguém responder
    with g as (select (x->>'conversa_id')::uuid cid, (x->>'canal_id')::uuid canal, x->'gemeo' gm from jsonb_array_elements(v_lista) x
                where jsonb_typeof(x->'gemeo') = 'object'),
         ac as (insert into public.allana_conversas (conversa_id, canal_id, status, origem) select cid, canal, 'equipe', 'gemeo' from g
                on conflict (conversa_id) do update set status = 'equipe', atualizado_em = now() returning conversa_id),
         at as (update public.conversas c set atendente_id = (g.gm->>'atendente_id')::uuid from g
                 where c.id = g.cid and c.atendente_id is null and g.gm->>'atendente_id' is not null returning c.id)
    insert into public.mensagens (conversa_id, organizacao_id, direcao, tipo, conteudo, status, metadados)
    select g.cid, c.organizacao_id, 'saida', 'nota_interna',
           'Este cliente parece ser o mesmo de outra conversa que já está com a equipe (mesmo nome ou CPF, outro número). A Allana não assumiu: confira e responda por aqui.',
           'enviada', jsonb_build_object('fluxo', 'allana_gemeo', 'outra_conversa', g.gm->>'conversa_id')
      from g join public.conversas c on c.id = g.cid
     where not exists (select 1 from public.mensagens n where n.conversa_id = g.cid and n.metadados->>'fluxo' = 'allana_gemeo');
    update public.conversas c set arquivada_em = null, status = 'aberta'
     where c.arquivada_em is not null and c.id in (select (x->>'conversa_id')::uuid from jsonb_array_elements(v_lista) x);
    insert into public.allana_fila (conversa_id, canal_id, status, lote, agendar_para, tipo, prioridade, nota)
    select (x->>'conversa_id')::uuid, (x->>'canal_id')::uuid, 'agendada', case when (x->>'disparo')::boolean then 'correcao-disparo' else 'vigia' end,
           -- recém-chegados por ordem de chegada; no acumulado, o mais recente primeiro
           case when (x->>'espera_min')::int <= 60 then now() else timestamptz '2026-01-01' + make_interval(mins => (x->>'espera_min')::int) end, 'assumir',
           case when (x->>'espera_min')::int <= 60 then 22 else 20 end,   -- quem acabou de escrever passa na frente do acumulado
           case when x->>'disparo_lote' in ('margem-natal-19-12', 'reviza-natal-19-12') and exists (select 1 from public.mensagens_agendadas a2 where a2.conversa_id = (x->>'conversa_id')::uuid and a2.metadados ? 'disparo' and a2.status = 'cancelada' and a2.metadados->>'cancelado_motivo' = 'cliente_respondeu_no_meio') then 'O cliente RESPONDEU AO DISPARO de fim de ano logo no 1º balão (o cumprimento): ele NÃO recebeu a foto nem o áudio, que foram cancelados porque ele já tinha escrito. Apresente-se em uma frase (Allana, da CAF) e diga o motivo do contato: ver se dá para conseguir um valor extra no Natal mesmo com a margem baixa ou zerada. Responda primeiro o que ele escreveu (se for recusa ou pedido para parar, despeça-se com respeito e não insista). Depois REFAÇA A QUALIFICAÇÃO do roteiro, sem usar decisão antiga. Não peça desculpa pela demora.' when x->>'disparo_lote' in ('margem-natal-19-12', 'reviza-natal-19-12') then 'O cliente RESPONDEU AO DISPARO de fim de ano: recebeu a foto "Margem baixa ou zerada?" e o seu áudio oferecendo ver se dá para conseguir um valor extra no Natal, mesmo com a margem baixa ou zerada. O áudio já te apresentou: NÃO se apresente de novo (nada de "muito prazer, me chamo Allana"). Se ele respondeu só "sim" ou "oi", pergunte se quer que você faça a simulação e já siga. Comece o atendimento agora: responda o que ele escreveu e REFAÇA A QUALIFICAÇÃO do roteiro (pergunte de novo, mesmo o que já tinha sido respondido antes, porque a situação pode ter mudado), depois faça a proposta e peça a documentação, um documento por vez. Não peça desculpa pela demora.' when (x->>'disparo')::boolean then 'O cliente RESPONDEU a uma mensagem que a empresa mandou para retomar o contato. Comece o atendimento agora: responda o que ele escreveu e REFAÇA A QUALIFICAÇÃO do roteiro (pergunte de novo, mesmo o que já tinha sido respondido antes, porque a situação pode ter mudado), depois faça a proposta e peça a documentação, um documento por vez.' else concat_ws(' ',
             case when (x->>'anuncio')::boolean then 'O cliente veio pelo ANÚNCIO (Facebook/Instagram) querendo simular o empréstimo.' end,
             case when x->>'motivo' = 'robo_terminou_triagem'
                  then 'O robô de triagem já fez as perguntas iniciais e disse que ia seguir com a análise: continue daí (não refaça as perguntas que ele fez).'
                  else 'O cliente escreveu e ninguém respondeu.' end,
             'Esperando há ' || (x->>'espera_min') || ' minutos.') end
      from jsonb_array_elements(v_lista) x
     where jsonb_typeof(x->'gemeo') is distinct from 'object'
    on conflict do nothing;
    get diagnostics v_n = row_count;
    -- estava no acumulado e escreveu AGORA → passa na frente
    update public.allana_fila f set prioridade = 22
     where f.status = 'agendada' and f.tipo = 'assumir' and f.prioridade < 22
       and exists (select 1 from public.mensagens m where m.conversa_id = f.conversa_id and m.direcao = 'entrada'
                    and m.criado_em > now() - interval '60 minutes' and m.criado_em > f.criado_em);
  end if;

  return jsonb_build_object('ok', true, 'candidatos', jsonb_array_length(v_lista), 'enfileirados', v_n,
    'ativo', cfg.vigia_ativo, 'lista', case when p_executar then '[]'::jsonb else v_lista end);
end $function$;

CREATE OR REPLACE FUNCTION public.atd_reunioes_quem_liga()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if auth.uid() is not null or new.tipo <> 'ligacao' or new.status <> 'marcada' or new.responsavel_id is null or new.inicio < now() then return new; end if;
  if tg_op = 'UPDATE' and new.responsavel_id is not distinct from old.responsavel_id then return new; end if;
  -- o novo dono não pode nessa hora (fora do horário dele ou já com compromisso) e quem estava com ela pode: fica com quem estava
  if tg_op = 'UPDATE' and old.responsavel_id is not null and new.inicio = old.inicio
     and ligacao_quem_liga(new.responsavel_id, new.inicio, new.contato_id) <> new.responsavel_id
     and ligacao_quem_liga(old.responsavel_id, new.inicio, new.contato_id) = old.responsavel_id then
    new.responsavel_id := old.responsavel_id;
    return new;
  end if;
  new.responsavel_id := ligacao_quem_liga(new.responsavel_id, new.inicio, new.contato_id);
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.ligacoes_lista(p_org uuid, p_ini timestamp with time zone, p_fim timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_uid uuid := auth.uid(); v_papel text; v_admin boolean; v_res jsonb; v_detalhe boolean := p_fim - p_ini <= interval '7 days';
begin
  if v_uid is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  v_papel := public.assistente_papel(p_org, v_uid);
  if v_papel is null then raise exception 'sem_acesso' using errcode = 'insufficient_privilege'; end if;
  if p_fim - p_ini > interval '70 days' then raise exception 'periodo_grande'; end if;
  v_admin := v_papel = 'admin';
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'origem', x.origem, 
           -- (22/12, casos Paula, Luciano e Enedi) ligação já registrada de cliente que é de outra pessoa: fica no histórico, mas a
           -- conversa não abre mais na lista de quem ligou
           'conversa_id', case when v_admin or x.status = 'marcada' or coalesce(ct.responsavel_id, v_uid) = v_uid then x.conversa_id end,
           'contato_id', x.contato_id,
           'cliente', coalesce(nullif(btrim(ct.nome), ''), 'Cliente'),
           'telefone', case when tel.n ~ '^\d{10,13}$' then tel.n end,
           'atendente_id', x.atendente_id, 'atendente', u.nome, 'meu', coalesce(x.atendente_id = v_uid, false),
           'quando', x.quando, 'pedido', x.pedido, 'duracao', x.duracao, 'forma', x.forma, 'status', x.status, 'assunto', x.assunto,
           'marcado_por', x.marcado_por, 'resultado_em', x.resultado_em, 'resultado_por', rp.nome,
           'sem_resposta', coalesce(st.n, 0), 'resumo', rs.texto) order by x.quando, x.id), '[]'::jsonb)
    into v_res
    from (
      select r.id, 'agenda' origem, r.conversa_id, r.contato_id, r.responsavel_id atendente_id, r.inicio quando, null::timestamptz pedido, r.duracao_min duracao,
             'ligacao' forma, case r.status when 'feita' then 'realizada' when 'faltou' then 'nao_atendeu' else r.status end status,
             coalesce(nullif(btrim(regexp_replace(coalesce(r.observacao, ''), '^Marcada pela [^:]+:\s*', '')), ''), r.titulo) assunto,
             case when r.observacao like 'Marcada pela Iris%' then 'Iris' else cp.nome end marcado_por, r.resultado_em, r.resultado_por
        from atd_reunioes r left join usuarios cp on cp.id = r.criado_por
       where r.organizacao_id = p_org and r.tipo = 'ligacao' and r.status <> 'cancelada' and r.inicio >= p_ini and r.inicio < p_fim
         and (v_admin or r.responsavel_id = v_uid)
      union all
      select l.id, 'allana', l.conversa_id, l.contato_id, l.atendente_id, l.ligar_em, public.ligacao_hora_pedida(l.dia, l.periodo, l.hora_preferida), 15,
             l.forma, case l.status when 'ligou' then 'realizada' else l.status end, l.motivo,
             case l.criado_por when 'allana' then 'Allana' when 'iris' then 'Iris' end, l.status_em, l.status_por
        from ligacoes_marcadas l
       where l.organizacao_id = p_org and l.status <> 'cancelada' and l.ligar_em >= p_ini and l.ligar_em < p_fim
         and (v_admin or l.atendente_id = v_uid)
      limit 2000) x
    left join contatos ct on ct.id = x.contato_id
    left join usuarios u on u.id = x.atendente_id
    left join usuarios rp on rp.id = x.resultado_por
    left join lateral (select regexp_replace(coalesce((select ci.valor_normalizado from contato_identidades ci where ci.contato_id = x.contato_id
                          and ci.tipo = 'whatsapp' and ci.valor_normalizado is not null order by ci.principal desc nulls last limit 1), ct.telefone, ''), '\D', '', 'g') n) tel on true
    -- quantas vezes este cliente já não atendeu antes desta (30 dias)
    left join lateral (select (select count(*) from atd_reunioes a where a.contato_id = x.contato_id and a.tipo = 'ligacao' and a.status = 'faltou' and a.inicio < x.quando and a.inicio > x.quando - interval '30 days')
                            + (select count(*) from ligacoes_marcadas b where b.contato_id = x.contato_id and b.status = 'nao_atendeu' and b.ligar_em < x.quando and b.ligar_em > x.quando - interval '30 days') n
                        where v_detalhe and x.contato_id is not null) st on true
    -- o resumo que a Allana escreveu ao passar o cliente (só nas listas curtas: a fila do dia)
    left join lateral (select left(btrim(regexp_replace(substring(n.conteudo from 'Resumo:\s*(.*)'), '\s*📞.*$', '')), 900) texto from mensagens n
                        where v_detalhe and n.conversa_id = x.conversa_id and n.tipo = 'nota_interna' and n.conteudo ~ 'passou este cliente' order by n.criado_em desc limit 1) rs on true;
  return jsonb_build_object('eh_admin', v_admin, 'ligacoes', v_res,
    'janelas', (select coalesce(jsonb_object_agg(j.usuario_id, jsonb_build_array(to_char(j.inicio, 'HH24:MI'), to_char(j.fim, 'HH24:MI'))), '{}'::jsonb) from agenda_janela_atendente j));
end $function$;

CREATE OR REPLACE FUNCTION public.ligacoes_seguem_dono(p_contato uuid, p_novo uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r record; v_alvo uuid; v_n int := 0;
  -- (22/12) ligação atrasada e ainda sem baixa também acompanha o cliente (antes ficava com o dono antigo)
  v_desde timestamptz := (((now() at time zone 'America/Sao_Paulo')::date - 3)::timestamp) at time zone 'America/Sao_Paulo';
begin
  if p_contato is null or p_novo is null then return 0; end if;
  for r in
    select 'marcada' org, l.id, l.atendente_id quem, l.ligar_em quando, l.lembrete_id from ligacoes_marcadas l
     where l.contato_id = p_contato and l.status = 'marcada' and l.forma = 'ligacao' and l.ligar_em > v_desde
    union all
    select 'reuniao', a.id, a.responsavel_id, a.inicio, null from atd_reunioes a
     where a.contato_id = p_contato and a.status = 'marcada' and a.tipo = 'ligacao' and a.criado_por is null and a.inicio > v_desde
  loop
    v_alvo := case when r.quando <= now() then p_novo else ligacao_quem_liga(p_novo, r.quando, p_contato) end;
    continue when v_alvo is null or v_alvo is not distinct from r.quem;
    -- o novo dono não atende nessa hora e quem está com a ligação atende: não troca à toa
    continue when v_alvo <> p_novo and r.quem is not null and ligacao_quem_liga(r.quem, r.quando, p_contato) = r.quem;
    -- (22/12, caso Paula) o novo dono já ter outra ligação nessa hora não segura mais: vários clientes no mesmo horário é a regra desde 20/12
    if r.org = 'marcada' then
      update ligacoes_marcadas set atendente_id = v_alvo where id = r.id;
      update assistente_lembretes set usuario_id = v_alvo where id = r.lembrete_id and status = 'pendente';
      update notificacoes set usuario_id = v_alvo, lida_em = null where ref_id = r.id and tipo = 'ligacao_marcada';
    else
      update atd_reunioes set responsavel_id = v_alvo where id = r.id;
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
exception when others then   -- nunca impede a troca do cliente
  raise warning 'ligacoes_seguem_dono: %', sqlerrm; return 0;
end $function$;

CREATE OR REPLACE FUNCTION public.roteamento_lana_entregar(p_conversa uuid, p_status text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  cfg record;
  v_org uuid; v_contato uuid; v_dono uuid; v_novo uuid;
  v_atd uuid[];
  v_bom boolean := false;
  v_resumo text;
  v_motivo text;
  v_total integer; v_mat integer; v_bons integer; v_mat_bons integer;
  v_peso_mat numeric;
begin
  select cv.organizacao_id, cv.contato_id into v_org, v_contato from public.conversas cv where cv.id = p_conversa;
  if v_org is null then return null; end if;
  select c.* into cfg from public.roteamento_matheus_config c where c.organizacao_id = v_org and c.lana_ativo;
  if cfg.organizacao_id is null then
    update public.conversas set iris_esconde_ate = null where id = p_conversa and iris_esconde_ate is not null;
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtext('roteamento_lana:' || v_org::text));
  select ct.responsavel_id into v_dono from public.contatos ct where ct.id = v_contato;
  select array_agg(k::uuid) into v_atd
    from jsonb_object_keys(cfg.lana_pesos) k
   where exists (select 1 from public.organizacao_usuarios ou where ou.organizacao_id = v_org and ou.usuario_id = k::uuid and ou.status = 'ativo');

  select m.autor_id into v_novo
    from public.mensagens m
   where m.conversa_id = p_conversa and m.direcao = 'saida' and m.autor_id is not null and m.tipo <> 'nota_interna'
     and m.criado_em > now() - interval '15 minutes' and m.autor_id = any (coalesce(v_atd, '{}'))
   order by m.criado_em desc limit 1;
  -- (22/12) agora é preciso ASSUMIR antes de escrever: quem assumiu fica com o cliente, como ficava quem escrevia
  if v_novo is null then
    select a.por into v_novo from public.allana_assumidos a
     where a.conversa_id = p_conversa and a.em > now() - interval '15 minutes' and a.por = any (coalesce(v_atd, '{}'));
  end if;

  if v_novo is not null then
    v_motivo := 'equipe_assumiu';
  elsif p_status <> 'equipe' or v_atd is null or array_length(v_atd, 1) < 2
        or exists (select 1 from public.oportunidades o where o.contato_id = v_contato and o.status = 'ganho')
        or exists (select 1 from public.adm_fechados a where a.organizacao_id = v_org and a.contato_id = v_contato)
        -- (21/12, correção da Juliana "cliente marcado como do Matheus mas é meu", caso Sonia Maria pires: 33 mensagens dela)
        -- quem já conversou com o cliente nos últimos 30 dias fica com ele: a divisão de 25% é só para cliente que ninguém atendeu
        or exists (select 1 from public.mensagens m join public.conversas c2 on c2.id = m.conversa_id
                    where c2.contato_id = v_contato and m.direcao = 'saida' and m.autor_id = v_dono and m.tipo <> 'nota_interna'
                      and m.criado_em > now() - interval '30 days')
        -- (21/12, caso Tedis) ligar para o cliente também conta como já ter atendido
        or exists (select 1 from public.ligacoes_marcadas l where l.contato_id = v_contato and l.atendente_id = v_dono
                      and l.status in ('ligou', 'nao_atendeu') and l.atualizado_em > now() - interval '30 days') then
    v_novo := v_dono;
    v_motivo := case when p_status <> 'equipe' then 'lana_' || p_status else 'fica_com_dona' end;
  else
    select m.conteudo into v_resumo
      from public.mensagens m
     where m.conversa_id = p_conversa and m.tipo = 'nota_interna' and m.metadados->>'fluxo' = 'allana'
       and m.criado_em > now() - interval '1 hour'
     order by m.criado_em desc limit 1;
    v_bom := public.roteamento_matheus_tem_senha(v_org, v_contato, now() - make_interval(days => cfg.senha_dias))
             or coalesce(public.roteamento_matheus_comprovante_proprio(v_contato), false)
             or (coalesce(v_resumo, '') ~* 'senha'
                 and coalesce(v_resumo, '') !~* '(sem|n[aã]o tem|n[aã]o passou|n[aã]o quis|n[aã]o sabe|esqueceu|recusou|n[aã]o lembra)[^.;\n]{0,25}senha');

    with q as (
      select g.para_atendente a, count(*) n, count(*) filter (where g.bom) b
        from public.roteamento_lana_log g
       where g.organizacao_id = v_org and g.em >= cfg.lana_desde
         and g.motivo in ('lana_bom', 'lana_sem', 'equipe_assumiu') and g.para_atendente is not null
       group by 1)
    select coalesce(sum(n), 0), coalesce(sum(n) filter (where a = cfg.destino), 0),
           coalesce(sum(b), 0), coalesce(sum(b) filter (where a = cfg.destino), 0)
      into v_total, v_mat, v_bons, v_mat_bons
      from q;
    v_peso_mat := coalesce((cfg.lana_pesos->>cfg.destino::text)::numeric, 0);

    if v_bom and cfg.destino = any (v_atd) and public.ligacao_cabe_no_dono(v_contato, cfg.destino)
       and v_mat < v_peso_mat * (v_total + 1) + 1
       and v_mat_bons < cfg.lana_bons_cota * (v_bons + 1) then
      v_novo := cfg.destino;
    else
      with q as (
        select g.para_atendente a, count(*) n, count(*) filter (where g.bom) b
          from public.roteamento_lana_log g
         where g.organizacao_id = v_org and g.em >= cfg.lana_desde
           and g.motivo in ('lana_bom', 'lana_sem', 'equipe_assumiu') and g.para_atendente is not null
         group by 1)
      select x.a into v_novo
        from (select t.a, (cfg.lana_pesos->>t.a::text)::numeric * (v_total + 1) - coalesce(q.n, 0) as falta, coalesce(q.b, 0) as b
                from unnest(v_atd) t(a) left join q on q.a = t.a
               where not (v_bom and t.a = cfg.destino)) x
       order by public.ligacao_no_horario_do_dono(v_contato, x.a) desc,   -- (22/12) ligação de manhã nunca vai para quem só chega à tarde
                public.ligacao_cabe_no_dono(v_contato, x.a) desc, x.falta desc, case when v_bom then x.b else 0 end, (x.a = v_dono) desc nulls last,
                (x.a = cfg.destino) asc
       limit 1;
    end if;
    v_novo := coalesce(v_novo, v_dono);
    v_motivo := case when v_bom then 'lana_bom' else 'lana_sem' end;
  end if;

  if v_novo is not null and v_novo is distinct from v_dono then
    update public.contatos set responsavel_id = v_novo where id = v_contato;
    update public.fila_iris_estado set dono_id = v_novo where contato_id = v_contato and dono_id is distinct from v_novo;
    update public.atd_reunioes r set responsavel_id = v_novo, atualizado_em = now()
     where r.contato_id = v_contato and r.status = 'marcada' and r.criado_por is null and r.responsavel_id = v_dono;
  end if;
  insert into public.roteamento_lana_log (organizacao_id, conversa_id, contato_id, status_lana, motivo, bom, de_atendente, para_atendente)
  values (v_org, p_conversa, v_contato, p_status, v_motivo, v_bom, v_dono, v_novo);
  update public.conversas set iris_esconde_ate = null where id = p_conversa and iris_esconde_ate is not null;
  return v_novo;
exception when others then
  raise warning 'roteamento_lana_entregar: % (%)', sqlerrm, sqlstate;
  update public.conversas set iris_esconde_ate = null where id = p_conversa and iris_esconde_ate is not null;
  return null;
end;
$function$;
