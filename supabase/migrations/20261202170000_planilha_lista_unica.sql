-- PLANILHA DE CLIENTES numa LISTA SÓ (dono 02/12: "não seja mais dividido em tópicos… o cliente que mandou mensagem
-- recente no para resolver tá lá e fica lá esquecido… que as pessoas mais recentes fiquem em primeiro lugar").
-- A tela junta Do dia, Para resolver e Remarketing numa lista só, com a marca da parte em cada linha, na ordem da hora
-- mais recente (a última mensagem do cliente ou a entrada na planilha). Para isso a listagem passa a mandar, no fim, a
-- ÚLTIMA MENSAGEM DO CLIENTE (ultima_msg_em): a mais nova das conversas dele (conversas.ultima_entrada_em, que o gatilho
-- trg_conversa_ultima_entrada grava a cada mensagem que chega).
-- Nada mais muda: as mesmas linhas, as mesmas partes, o mesmo acesso. O envio das 22h12 (planilha_dia_envio_dados) lê
-- as colunas pelo nome e segue igual. A tela de antes ignora a coluna nova.
-- Voltar: a definição de 20261130130000_planilha_remarketing.sql (drop + create sem a coluna nova + os mesmos grants).
set local lock_timeout = '5s';

drop function if exists public.planilha_dia_listar(uuid, date, uuid);
create function public.planilha_dia_listar(p_org uuid, p_dia date default null, p_atendente uuid default null)
returns table (
  id uuid, secao text, atendente_id uuid, atendente text, contato_id uuid, conversa_id uuid, cliente text,
  telefone text, dia date, primeiro_dia date, dias_uteis integer, categoria text, categoria_agora text,
  passou_em timestamptz, passagens integer, ligar_em timestamptz, contato_tipo text, situacao text, observacao text,
  resolvido_em timestamptz, atualizado_em timestamptz, atualizado_por text, origem text, senha boolean,
  ordem_em timestamptz, fonte text, ultima_msg_em timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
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
                    where p.linha_id = l.id and p.fonte in ('terminou', 'assumiu') and p.agente <> 'helena') as conta,
           exists (select 1 from public.planilha_dia_passagens p
                    where p.linha_id = l.id and p.dia = v_dia and p.fonte in ('terminou', 'assumiu') and p.agente <> 'helena') as no_dia,
           (select p.passou_em from public.planilha_dia_passagens p
             where p.linha_id = l.id and p.dia = v_dia and p.fonte in ('terminou', 'assumiu') and p.agente <> 'helena'
             order by p.passou_em desc nulls last limit 1) as passou_no_dia,
           (select count(*)::integer from public.planilha_dia_passagens p
             where p.linha_id = l.id and p.dia <= v_dia and p.fonte in ('terminou', 'assumiu') and p.agente <> 'helena') as passagens_ate,
           -- REMARKETING (dono 30/11): a última passagem que conta veio do Henrique (ele recuperou o cliente)
           coalesce((select p.agente = 'henrique' from public.planilha_dia_passagens p
                      where p.linha_id = l.id and p.dia <= v_dia and p.fonte in ('terminou', 'assumiu') and p.agente <> 'helena'
                      order by p.passou_em desc nulls last, p.criado_em desc limit 1), false) as rmk,
           exists (select 1 from public.oportunidades o
                    where o.contato_id = l.contato_id and o.organizacao_id = p_org and o.status = 'em_andamento') as card_aberto,
           (exists (select 1 from adm where adm.contato_id = l.contato_id)
            or exists (select 1 from adm where adm.cpf is not null
                          and adm.cpf = nullif(regexp_replace(coalesce(ct.cpf, ''), '\D', '', 'g'), ''))
            or exists (select 1 from adm where adm.tel is not null and adm.tel = public.planilha_dia_tel10(ct.telefone))) as fechado_adm,
           exists (select 1 from public.oportunidades og where og.contato_id = l.contato_id and og.status = 'ganho') as ganho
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
         (select max(cv.ultima_entrada_em) from public.conversas cv where cv.contato_id = b.contato_id)
    from base b
    left join uteis ut on ut.primeiro_dia = b.primeiro_dia
    left join public.usuarios u on u.id = b.dono
    left join public.usuarios up on up.id = b.atualizado_por
   where b.conta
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
$$;

revoke all on function public.planilha_dia_listar(uuid, date, uuid) from public, anon;
grant execute on function public.planilha_dia_listar(uuid, date, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
