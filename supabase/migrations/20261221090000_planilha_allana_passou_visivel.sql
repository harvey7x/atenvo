-- (dono 21/12) "confere se todos os clientes estão indo para a planilha": a sessão antiga da Iris (ativa para sempre) escondia quem a Allana passou; + 13 passagens que faltavam.
CREATE OR REPLACE FUNCTION public.planilha_dia_listar(p_org uuid, p_dia date DEFAULT NULL::date, p_atendente uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, secao text, atendente_id uuid, atendente text, contato_id uuid, conversa_id uuid, cliente text, telefone text, dia date, primeiro_dia date, dias_uteis integer, categoria text, categoria_agora text, passou_em timestamp with time zone, passagens integer, ligar_em timestamp with time zone, contato_tipo text, situacao text, observacao text, resolvido_em timestamp with time zone, atualizado_em timestamp with time zone, atualizado_por text, origem text, senha boolean, ordem_em timestamp with time zone, fonte text, ultima_msg_em timestamp with time zone, cliente_esperando boolean, motivo text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
declare
  v_admin boolean;
  v_eu uuid := auth.uid();
  v_dia date;
  v_ini timestamptz;
  v_senha boolean;
  v_vivo boolean;
begin
  if not public.fila_iris_acesso(p_org) then
    raise exception 'sem acesso à fila' using errcode = '42501';
  end if;
  if p_dia is not null and (not isfinite(p_dia) or p_dia < date '2026-11-01' or p_dia > public.planilha_dia_de(now()) + 31) then
    raise exception 'valor inválido' using errcode = '22023';
  end if;
  v_dia := coalesce(p_dia, public.planilha_dia_de(now()));
  v_admin := public.papel_na_org(p_org) = 'admin';
  if not public.planilha_dia_util(v_dia) then
    v_dia := public.planilha_dia_passo(v_dia, 1);
  end if;
  select j.ini into v_ini from public.planilha_dia_janela(v_dia) j;
  select coalesce(c.senha_prioridade, false), coalesce(c.avisos_tick_em > now() - interval '5 minutes', false)
    into v_senha, v_vivo
    from public.fila_iris_config c where c.organizacao_id = p_org;
  v_senha := coalesce(v_senha, false);
  v_vivo := coalesce(v_vivo, false);
  return query
  with senhas as (
    select x.contato_id, max(x.em) as em
      from (
        select f.contato_id, f.criado_em as em
          from public.fichas_judiciais f
         where f.organizacao_id = p_org and f.contato_id is not null
           and not exists (select 1 from public.fichas_judiciais f2 where f2.ficha_anterior_id = f.id)
           and length(btrim(f.senha_inss)) >= 4
           and btrim(f.senha_inss) !~* '^(n[aã]o|n[aã]o tem|sem|sem senha|nenhuma?|-+|x+|[.]+|0+)$'
        union all
        select cv.contato_id, ev.criado_em
          from public.ia_eventos ev join public.conversas cv on cv.id = ev.conversa_id
         where ev.organizacao_id = p_org
           and ev.tipo = 'govbr_roteiro'
           and ev.detalhe->>'saida' in ('senha_aceita', 'senha_aceita_pos_handoff', 'credencial_repetida')
        union all
        select sd.contato_id, sd.ultimo_em
          from public.fila_iris_senha_digitada sd
         where sd.organizacao_id = p_org
      ) x
     where v_senha
     group by x.contato_id
  ),
  adm as (
    -- fechado no sistema do administrativo (pelo cliente, pelo CPF ou pelo telefone)
    select a.contato_id, nullif(regexp_replace(coalesce(a.cpf, ''), '\D', '', 'g'), '') as cpf, nullif(a.telefone_chave, '') as tel
      from public.adm_fechados a where a.organizacao_id = p_org
  ),
  uteis as (
    select d.primeiro_dia, public.planilha_dia_uteis_entre(d.primeiro_dia, v_dia) as n
      from (select distinct l.primeiro_dia from public.planilha_dia_linhas l
             where l.organizacao_id = p_org and l.primeiro_dia <= v_dia) d
  ),
  base as (
    select l.*,
           sn.em as senha_em,
           coalesce(case when v_vivo then e.dono_id end, ct.responsavel_id) as dono,
           e.categoria as cat_agora,
           ct.nome as ct_nome,
           ct.telefone as ct_telefone,
           -- só contam as passagens da Iris que terminou e da equipe que assumiu (dono 28/11) — e nunca a da Helena, o
           -- pós-venda de quem já fechou (dono 30/11)
           exists (select 1 from public.planilha_dia_passagens p
                    where p.linha_id = l.id and p.fonte in ('terminou', 'assumiu', 'chamou') and p.agente <> 'helena') as conta,
           exists (select 1 from public.planilha_dia_passagens p
                    where p.linha_id = l.id and p.dia = v_dia and p.fonte in ('terminou', 'assumiu', 'chamou') and p.agente <> 'helena') as no_dia,
           (select p.passou_em from public.planilha_dia_passagens p
             where p.linha_id = l.id and p.dia = v_dia and p.fonte in ('terminou', 'assumiu', 'chamou') and p.agente <> 'helena'
             order by p.passou_em desc nulls last limit 1) as passou_no_dia,
           (select count(*)::integer from public.planilha_dia_passagens p
             where p.linha_id = l.id and p.dia <= v_dia and p.fonte in ('terminou', 'assumiu', 'chamou') and p.agente <> 'helena') as passagens_ate,
           -- REMARKETING (dono 30/11): a última passagem que conta veio do Henrique (ele recuperou o cliente)
           coalesce((select p.agente = 'henrique' from public.planilha_dia_passagens p
                      where p.linha_id = l.id and p.dia <= v_dia and p.fonte in ('terminou', 'assumiu', 'chamou') and p.agente <> 'helena'
                      order by p.passou_em desc nulls last, p.criado_em desc limit 1), false) as rmk,
           exists (select 1 from public.oportunidades o
                    where o.contato_id = l.contato_id and o.organizacao_id = p_org and o.status = 'em_andamento') as card_aberto,
           (exists (select 1 from adm where adm.contato_id = l.contato_id)
            or exists (select 1 from adm where adm.cpf is not null
                          and adm.cpf = nullif(regexp_replace(coalesce(ct.cpf, ''), '\D', '', 'g'), ''))
            or exists (select 1 from adm where adm.tel is not null and adm.tel = public.planilha_dia_tel10(ct.telefone))) as fechado_adm,
           exists (select 1 from public.oportunidades og where og.contato_id = l.contato_id and og.status = 'ganho') as ganho,
           -- 03/12: fechado na planilha CONTROLE ADM
           exists (select 1 from public.fechados_planilha fp where fp.contato_id = l.contato_id) as fechado_planilha,
           -- 03/12 (dono: "pessoas que estão no atendimento da Iris estão na fila, isso não pode acontecer"): uma IA ainda
           -- atende o cliente — a sessão mais recente das conversas dele está ATIVA (a Iris; o Henrique e a Helena usam a
           -- mesma sessão)
           -- 07/12 (dono: "tem clientes que não estão na planilha, que já terminaram com a Iris… todos têm que estar na
           -- planilha"): depois dos documentos completos a Iris segue de plantão na conversa (a sessão continua ATIVA), mas
           -- o cliente JÁ É da equipe. Conta como terminou quando os documentos estão completos E a Iris já passou para a
           -- equipe (aguardando humano, ligação, visita ou o roteiro do gov.br no fim) ou faz 1 hora que completou
           coalesce((select s.status = 'ativa'
                            and not (
                              ((coalesce((s.docs->'doc_pessoal'->>'qtd_fotos')::int, 0) >= 2
                                or (coalesce((s.docs->'doc_pessoal'->>'frente')::boolean, false)
                                    and coalesce((s.docs->'doc_pessoal'->>'verso')::boolean, false)))
                               and (s.docs ? 'comprovante')
                               and (coalesce(s.dados->>'email', '') <> '' or coalesce((s.dados->>'email_a_criar')::boolean, false)))
                              and (s.dados ? 'aguardando_humano_em' or s.dados ? 'ligacao' or s.dados ? 'visita'
                                   or s.dados->>'govbr_roteiro' in ('fim', 'ligacao', 'sem_senha')
                                   or coalesce(greatest((s.docs->'doc_pessoal'->>'atualizado_em')::timestamptz,
                                                        coalesce((s.docs->'comprovante'->>'validado_em')::timestamptz,
                                                                 (s.docs->'comprovante'->>'em')::timestamptz)),
                                               now()) < now() - interval '1 hour'))
                       from public.conversas cv join public.ia_sessoes s on s.conversa_id = cv.id
                      where cv.contato_id = l.contato_id
                      order by s.atualizado_em desc
                      limit 1), false)
           -- 07/12 (dono: "Sim, põe na planilha"): a Iris CHAMOU A EQUIPE sem terminar os documentos — o cliente já é da
           -- equipe, mesmo com a Iris de plantão na conversa
           and not exists (select 1 from public.planilha_dia_passagens pc where pc.linha_id = l.id and pc.fonte = 'chamou')
           -- (dono 21/12: "confere se todos os clientes estão indo para a planilha") a Iris está desligada desde 14/12; a sessão
           -- antiga dela fica ATIVA para sempre e escondia quem a ALLANA já passou para a equipe
           and not exists (select 1 from public.planilha_dia_passagens pl where pl.linha_id = l.id and pl.agente = 'lana')
           -- 09/12 (dono): a Iris ainda CONVERSANDO esconde sempre (terminou, chamou ou não): sessão ativa, roteiro do
           -- gov.br aberto, ela falou nos últimos 30 min e ninguém da equipe escreveu nesse tempo
           -- só linha NOVA (entrou depois de ligar e há menos de 2 h, a janela do rever): as que já estavam na tela não somem
           or (l.criado_em >= timestamptz '2026-12-09 14:04:45.623176+00' and l.criado_em > now() - interval '2 hours'
               and coalesce((select s.status = 'ativa'
                               and coalesce(s.dados->>'govbr_roteiro', '') not in ('fim', 'ligacao', 'sem_senha')
                               and exists (select 1 from public.mensagens mc
                                            where mc.conversa_id = cv.id and mc.direcao = 'saida' and mc.origem = 'bot'
                                              and mc.criado_em > now() - interval '30 minutes')
                               and not exists (select 1 from public.mensagens mh
                                                where mh.conversa_id = cv.id and mh.direcao = 'saida'
                                                  and mh.origem in ('atenvo', 'telefone')
                                                  and mh.criado_em > now() - interval '30 minutes')
                          from public.conversas cv join public.ia_sessoes s on s.conversa_id = cv.id
                         where cv.contato_id = l.contato_id
                         order by s.atualizado_em desc
                         limit 1), false)) as ia_atendendo
      from public.planilha_dia_linhas l
      join public.contatos ct on ct.id = l.contato_id
      left join public.fila_iris_estado e on e.contato_id = l.contato_id
      left join senhas sn on sn.contato_id = l.contato_id
     where l.organizacao_id = p_org
       and l.primeiro_dia <= v_dia
       and (l.dia >= v_dia
            or l.situacao is null or l.situacao in ('pendente', 'falta_assinar')
            or l.resolvido_em >= v_ini)
  )
  select b.id,
         (case when b.rmk then 'remarketing' when b.no_dia then 'dia' else 'resolver' end)::text,
         b.dono,
         u.nome::text,
         b.contato_id,
         b.conversa_id,
         coalesce(nullif(btrim(b.ct_nome), ''), 'Sem nome')::text,
         coalesce(nullif(btrim(b.ct_telefone), ''),
                  (select ci.valor_normalizado from public.contato_identidades ci
                    where ci.contato_id = b.contato_id and ci.tipo = 'whatsapp' and ci.valor_normalizado is not null
                    order by ci.principal desc nulls last
                    limit 1))::text,
         b.dia,
         b.primeiro_dia,
         coalesce(ut.n, 0),
         b.categoria,
         b.cat_agora::text,
         coalesce(b.passou_no_dia, b.passou_em),
         greatest(b.passagens_ate, 1),
         b.ligar_em,
         b.contato_tipo,
         b.situacao,
         b.observacao,
         b.resolvido_em,
         b.atualizado_em,
         up.nome::text,
         b.origem,
         -- só a PRESENÇA da senha; nunca para quem já foi fechado (card ganho ou no administrativo)
         (v_senha and not b.ganho and not b.fechado_adm
          and (b.senha or coalesce(b.senha_em >= b.criado_em - interval '30 days', false))),
         (case when b.origem = 'fila' and b.passou_em is null then b.ordem_em else coalesce(b.passou_no_dia, b.passou_em) end),
         b.fonte,
         -- a última mensagem que o cliente mandou (dono 02/12): a mais nova das conversas dele
         (select max(cv.ultima_entrada_em) from public.conversas cv where cv.contato_id = b.contato_id),
         -- O CLIENTE ESTÁ ESPERANDO (dono 04/12: "o cliente mandou a última mensagem"): a mensagem mais nova dele é mais nova
         -- que a mais nova que mandamos (a equipe, a Iris ou o robô). Nota interna e aviso do sistema não contam; envio que
         -- falhou também não. Uma busca de cada lado por conversa, pelos índices parciais da última mensagem
         -- (idx_msg_conv_entrada_env e idx_msg_conv_saida_env)
         coalesce((select max(e.em) > coalesce(max(s.em), '-infinity'::timestamptz)
                     from public.conversas cv
                     left join lateral (
                       select coalesce(m.enviada_em, m.criado_em) as em
                         from public.mensagens m
                        where m.conversa_id = cv.id and m.direcao = 'entrada'
                          and m.tipo <> all (array['sistema'::mensagem_tipo, 'nota_interna'::mensagem_tipo])
                        order by coalesce(m.enviada_em, m.criado_em) desc
                        limit 1) e on true
                     left join lateral (
                       select coalesce(m.enviada_em, m.criado_em) as em
                         from public.mensagens m
                        where m.conversa_id = cv.id and m.direcao = 'saida'
                          and m.tipo <> all (array['sistema'::mensagem_tipo, 'nota_interna'::mensagem_tipo])
                          and m.status is distinct from 'falhou'
                        order by coalesce(m.enviada_em, m.criado_em) desc
                        limit 1) s on true
                    where cv.contato_id = b.contato_id), false),
         -- 08/12 (dono: "Ficou não elegível, fica vermelho e o motivo"): o motivo do card perdido no Kanban, quando a
         -- planilha pintou a linha de vermelho sozinha
         b.motivo
    from base b
    left join uteis ut on ut.primeiro_dia = b.primeiro_dia
    left join public.usuarios u on u.id = b.dono
    left join public.usuarios up on up.id = b.atualizado_por
   where b.conta
     -- 03/12 (dono: "continuei achando cliente do remarketing lá, tem que remover da planilha do sistema"): cliente FECHADO (card ganho,
     -- administrativo ou planilha CONTROLE ADM) sai da lista — só fica no dia em que foi resolvido aqui
     and (not (b.ganho or b.fechado_adm or b.fechado_planilha) or b.resolvido_em >= v_ini)
     -- 03/12: enquanto uma IA atende o cliente, ele não aparece (volta sozinho quando ela parar: a Iris passa, a equipe
     -- assume ou a sessão pausa); o que a equipe já resolveu (Fechado / Não deu para fechar) continua à vista no dia
     and not (b.ia_atendendo and (b.situacao is null or b.situacao in ('pendente', 'falta_assinar')))
     and (case when v_admin then (p_atendente is null or b.dono = p_atendente) else b.dono = v_eu end)
     and (case
            -- o Remarketing não é do dia (dono 30/11: "pode ser o remarket inteiro"): fica enquanto estiver aberto com o
            -- card aberto no Kanban; o resolvido fica à vista no dia em que resolveu; o que entrou no dia, sempre
            when b.rmk then
              b.no_dia
              or ((b.situacao is null or b.situacao in ('pendente', 'falta_assinar')) and b.card_aberto)
              or b.resolvido_em >= v_ini
            else
              b.no_dia
              or (b.dia < v_dia
                  and (((b.situacao is null or b.situacao in ('pendente', 'falta_assinar')) and b.card_aberto)
                       or b.resolvido_em >= v_ini))
          end)
   order by (case when b.rmk then 2 when b.no_dia then 0 else 1 end), coalesce(b.passou_no_dia, b.passou_em) desc nulls last, b.criado_em desc, b.id;
end;
$function$;

-- (dono 21/12) clientes que a Allana passou para a equipe e não entraram na planilha
with ev as (
  (select distinct on (m.conversa_id) m.conversa_id, m.criado_em em, true concluiu
    from mensagens m where m.tipo='nota_interna' and m.conteudo like '🤖 Allana passou este cliente para a equipe%' and m.criado_em > now()-interval '10 days'
     and m.conteudo not like '%não conseguiu%'
   order by m.conversa_id, m.criado_em desc)
  union all
  select a.conversa_id, a.atualizado_em, false from allana_conversas a
   where a.status='equipe' and a.atualizado_em > now()-interval '10 days'
     and not exists (select 1 from mensagens m where m.conversa_id=a.conversa_id and m.tipo='nota_interna' and m.conteudo like '🤖 Allana passou%' and m.criado_em > now()-interval '10 days')
), falta as (
  select ev.* from ev join conversas cv on cv.id=ev.conversa_id
   where not exists (select 1 from planilha_dia_passagens p join planilha_dia_linhas l on l.id=p.linha_id where l.contato_id=cv.contato_id and p.passou_em > ev.em - interval '1 day')
     and not public.allana_cliente_fechado(ev.conversa_id)
)
select count(*) filter (where public.allana_planilha_passou(conversa_id, concluiu, em) is not null) inseridos, count(*) faltavam from falta;
-- (dono 21/12) rede de segurança: a nota de passagem da Allana registra na planilha mesmo se a ponte falhar (caso 17/12 à noite). A chave evita repetir.
create or replace function private.trg_allana_planilha_nota()
 returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.tipo::text = 'nota_interna' and coalesce(new.conteudo, '') like '🤖 Allana passou este cliente para a equipe%' then
    perform public.allana_planilha_passou(new.conversa_id, new.conteudo not like '%não conseguiu%', new.criado_em);
  end if;
  return null;
exception when others then
  raise warning 'trg_allana_planilha_nota: %', sqlerrm; return null;   -- nunca impede a nota
end $function$;
drop trigger if exists trg_allana_planilha_nota on public.mensagens;
create trigger trg_allana_planilha_nota after insert on public.mensagens
  for each row when (new.tipo::text = 'nota_interna') execute function private.trg_allana_planilha_nota();
