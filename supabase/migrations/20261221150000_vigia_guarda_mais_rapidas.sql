-- 21/12: Atenvo travando — as duas rotinas que mais pesavam no banco da CAF.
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
       and (b.direcao <> 'entrada' or exists (select 1 from public.mensagens m where m.conversa_id = b.id and m.direcao = 'entrada'
              and m.criado_em > coalesce((select max(s.criado_em) from public.mensagens s where s.conversa_id = b.id and s.direcao = 'saida'
                                          and s.tipo::text not in ('sistema', 'nota_interna')), '-infinity'::timestamptz)
              and not (m.tipo::text = 'texto' and public.so_agradeceu(m.conteudo))))
       -- cliente fechado nunca volta para a Allana (nem pelo disparo)
       and not public.allana_cliente_fechado(b.id)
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
           public.disparo_respondeu(a.id) disparo
      from alvo a
       -- (dono 16/12: "os meus clientes deixam comigo") parado há mais de 1 h no nome do Matheus: não entra na recuperação
     where not exists (select 1 from public.conversas c2 where c2.id = a.id and c2.atendente_id = any(coalesce(cfg.atendentes_fora, '{}'::uuid[]))
                        and coalesce(a.ult_cliente_em, a.ult_em) < now() - interval '60 minutes')
  )
  select coalesce(jsonb_agg(jsonb_build_object('conversa_id', l.id, 'canal_id', l.canal_id, 'nome', l.nome, 'motivo', l.motivo,
           'anuncio', l.anuncio, 'espera_min', l.espera_min, 'disparo', l.disparo, 'disparo_lote', l.disparo_lote) order by l.ult_cliente_em desc nulls last), '[]'::jsonb)
    into v_lista from lista l;

  if p_executar and cfg.vigia_ativo then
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

create or replace function public.allana_fila_limpar_adiantados()
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare n int;
begin
  -- (21/12 lentidão) a guarda é calculada uma vez por linha (antes: no WHERE e de novo no SET)
  with x as (select f.id, public.allana_fila_bloqueio(f.conversa_id, f.tipo) v
               from public.allana_fila f
              where f.status = 'agendada' and f.tipo in ('retomada', 'ligar', 'assumir') and f.agendar_para <= now() + interval '2 hours'
                and coalesce(f.lote, '') <> 'garantia-equipe')
  update public.allana_fila f set status = 'cancelada', erro = 'guarda: ' || x.v
    from x where x.id = f.id and x.v is not null and f.status = 'agendada';
  get diagnostics n = row_count;
  return n;
end $function$;

-- a vigia, a guarda e a garantia procuram a fila por conversa a cada minuto; não havia índice (leitura da tabela inteira, ~1.400x por rodada)
create index if not exists allana_fila_conversa_idx on public.allana_fila (conversa_id, status, tipo);

-- conferência do disparo (vigia, guarda, ponte): busca só os envios do disparo já feitos, por conversa
create index if not exists mag_disparo_enviada_conv_idx on public.mensagens_agendadas (conversa_id, enviada_em) where metadados ? 'disparo' and status = 'enviada';
CREATE OR REPLACE FUNCTION public.disparo_respondeu_de_verdade(p_conversa uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (21/12 lentidão) filtro barato primeiro: sem 1º balão do disparo enviado nos últimos 4 dias, a resposta é não (disparo_respondido exige esse balão)
  select case when not exists (select 1 from public.mensagens_agendadas b1 where b1.conversa_id = p_conversa and b1.metadados ? 'disparo' and b1.status = 'enviada'
                                 and b1.metadados->>'balao' = '1' and b1.enviada_em > now() - interval '4 days') then false else (
  select public.disparo_respondeu(p_conversa)
     and public.disparo_nao_mandar((select contato_id from public.conversas where id = p_conversa)) is null
     -- (19/12 tarde, caso Vania) a exceção do disparo vale só até alguém nosso responder depois dele; dali em diante valem as regras normais
     and not exists (select 1 from public.mensagens s where s.conversa_id = p_conversa and s.direcao = 'saida' and s.tipo::text not in ('sistema', 'nota_interna')
                       and not (coalesce(s.metadados, '{}'::jsonb) ? 'agendamento_id')
                       and s.criado_em > (select max(a.enviada_em) from public.mensagens_agendadas a where a.conversa_id = p_conversa and a.metadados ? 'disparo' and a.status = 'enviada') + interval '5 seconds')
     and not public.conversa_so_automatica(p_conversa)
     and exists (
    select 1 from public.mensagens m
     where m.conversa_id = p_conversa and m.direcao = 'entrada'
       and m.criado_em > coalesce((select max(a.enviada_em) from public.mensagens_agendadas a
                                    where a.conversa_id = p_conversa and a.metadados ? 'disparo' and a.status = 'enviada'), now() - interval '4 days')
       and not (m.tipo::text = 'texto' and public.so_agradeceu(m.conteudo)))
  ) end
$function$;
