-- 07/12 (dono: "Sim, põe na planilha"): quem a Iris passou para a equipe SEM terminar os documentos entra na planilha
-- (passagem 'chamou'). Base: as definições no ar (listar = 20261207170000).
alter table public.planilha_dia_passagens drop constraint planilha_dia_passagens_fonte_check;
alter table public.planilha_dia_passagens add constraint planilha_dia_passagens_fonte_check check (fonte = any (array['aviso', 'terminou', 'assumiu', 'chamou']));
alter table public.planilha_dia_linhas drop constraint planilha_dia_linhas_fonte_check;
alter table public.planilha_dia_linhas add constraint planilha_dia_linhas_fonte_check check (fonte = any (array['terminou', 'assumiu', 'chamou']));

CREATE OR REPLACE FUNCTION public.planilha_dia_eventos_tick(p_desde timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_desde timestamptz := coalesce(p_desde,
    (select j.ini from public.planilha_dia_janela(public.planilha_dia_passo(public.planilha_dia_de(now()), -1)) j));
  v_n integer := 0;
  r record;
begin
  for r in
    with ses as (
      select s.id, s.organizacao_id, s.contato_id, s.conversa_id, s.dados, s.docs,
             coalesce(nullif(s.dados->>'agente', ''), 'iris') as agente_s,
             -- quando o Henrique / a Helena assumiu esta sessão (a sessão é a mesma da Iris de antes)
             case when s.dados->>'agente' in ('henrique', 'helena') then
               (select min(e.criado_em) from public.ia_eventos e
                 where e.sessao_id = s.id and e.tipo like (s.dados->>'agente') || '%') end as troca_em,
             ((coalesce((s.docs->'doc_pessoal'->>'qtd_fotos')::int, 0) >= 2
               or (coalesce((s.docs->'doc_pessoal'->>'frente')::boolean, false)
                   and coalesce((s.docs->'doc_pessoal'->>'verso')::boolean, false)))
              and (s.docs ? 'comprovante')
              and (coalesce(s.dados->>'email', '') <> '' or coalesce((s.dados->>'email_a_criar')::boolean, false))) as completa
        from public.ia_sessoes s
       where s.dados ? 'iris' and s.contato_id is not null and s.atualizado_em >= v_desde
    ),
    ev as (
      select s.organizacao_id, s.contato_id, s.conversa_id, 'terminou'::text as fonte,
             greatest((s.docs->'doc_pessoal'->>'atualizado_em')::timestamptz,
                      coalesce((s.docs->'comprovante'->>'validado_em')::timestamptz,
                               (s.docs->'comprovante'->>'em')::timestamptz)) as em,
             'terminou:' || s.id::text as chave, null::uuid as quem, 'quente'::text as cat, s.agente_s, s.troca_em
        from ses s where s.completa
      union all
      select s.organizacao_id, s.contato_id, s.conversa_id, 'assumiu',
             (s.dados->>'desligado_manual_em')::timestamptz,
             'assumiu:' || s.id::text || ':' || (s.dados->>'desligado_manual_em'),
             case when s.dados->>'desligado_por' ~* '^[0-9a-f-]{36}$' then (s.dados->>'desligado_por')::uuid end,
             case when s.completa then 'quente' else 'documentacao' end, s.agente_s, s.troca_em
        from ses s where s.dados->>'desligado_manual_em' ~ '^\d{4}-'
      union all
      -- 07/12 (dono: "Sim, põe na planilha"): a Iris CHAMOU A EQUIPE antes de terminar os documentos (alerta à equipe,
      -- chamou humano, pausou precisando de humano, handoff ou aguardando humano). Uma passagem por sessão, no 1º
      -- chamado; não elegível fica de fora (dono)
      select s.organizacao_id, s.contato_id, s.conversa_id, 'chamou',
             c.em, 'chamou:' || s.id::text, null::uuid, 'documentacao', s.agente_s, s.troca_em
        from ses s
        cross join lateral (
          select least((select min(e.criado_em) from public.ia_eventos e
                         where e.sessao_id = s.id and e.criado_em >= v_desde
                           and e.tipo in ('alerta_equipe', 'chamou_humano', 'pausada_precisa_humano', 'handoff')),
                       case when (s.dados->>'aguardando_humano_em') ~ '^\d{4}-'
                             and (s.dados->>'aguardando_humano_em')::timestamptz >= v_desde
                            then (s.dados->>'aguardando_humano_em')::timestamptz end) as em
        ) c
       where not s.completa and c.em is not null and not (s.dados ? 'motivo_nao_elegivel')
    )
    select x.* from (
      select ev.*, (case when ev.agente_s in ('henrique', 'helena')
                          and ev.em >= coalesce(ev.troca_em, timestamptz '2026-11-28 12:48:00-03') - interval '1 minute'
                         then ev.agente_s else 'iris' end) as agente
        from ev
       where ev.em is not null and ev.em >= v_desde and ev.em <= now() + interval '5 minutes'
         and not exists (select 1 from public.planilha_dia_passagens p where p.chave = ev.chave)
    ) x
     -- dono 30/11: a Helena é o pós-venda de quem JÁ FECHOU — desligar a Helena não põe o cliente na planilha
     where x.agente <> 'helena'
     order by x.em
  loop
    begin
      if public.planilha_dia_registrar_evento(
           r.organizacao_id, r.contato_id, r.conversa_id, r.em, r.fonte, r.chave,
           coalesce(r.quem, (select e.dono_id from public.fila_iris_estado e where e.contato_id = r.contato_id),
                    (select c.responsavel_id from public.contatos c where c.id = r.contato_id)),
           r.cat) is not null then
        v_n := v_n + 1;
        -- qual IA passou o cliente (dono 30/11: o do Henrique vai para a aba Remarketing)
        if r.agente <> 'iris' then
          update public.planilha_dia_passagens set agente = r.agente where chave = r.chave and agente is distinct from r.agente;
        end if;
      end if;
    exception when others then
      raise warning 'planilha_dia_eventos_tick: % (%)', sqlerrm, sqlstate;
    end;
  end loop;
  return v_n;
end;
$function$;

CREATE OR REPLACE FUNCTION public.planilha_dia_listar(p_org uuid, p_dia date DEFAULT NULL::date, p_atendente uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, secao text, atendente_id uuid, atendente text, contato_id uuid, conversa_id uuid, cliente text, telefone text, dia date, primeiro_dia date, dias_uteis integer, categoria text, categoria_agora text, passou_em timestamp with time zone, passagens integer, ligar_em timestamp with time zone, contato_tipo text, situacao text, observacao text, resolvido_em timestamp with time zone, atualizado_em timestamp with time zone, atualizado_por text, origem text, senha boolean, ordem_em timestamp with time zone, fonte text, ultima_msg_em timestamp with time zone, cliente_esperando boolean)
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
           and not exists (select 1 from public.planilha_dia_passagens pc where pc.linha_id = l.id and pc.fonte = 'chamou') as ia_atendendo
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
                    where cv.contato_id = b.contato_id), false)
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

grant execute on function public.planilha_dia_listar(uuid, date, uuid) to authenticated, service_role;
revoke execute on function public.planilha_dia_listar(uuid, date, uuid) from public, anon;
revoke execute on function public.planilha_dia_eventos_tick(timestamptz) from public, anon, authenticated;
grant execute on function public.planilha_dia_eventos_tick(timestamptz) to service_role;
notify pgrst, 'reload schema';
