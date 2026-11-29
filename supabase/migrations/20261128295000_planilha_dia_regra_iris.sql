-- PLANILHA DE CLIENTES — quem entra é quem a IRIS TERMINOU ou a EQUIPE ASSUMIU (dono 28/11/2026, à noite).
--   "O cliente só entra... quando a Iris termina ele... hoje, no dashboard, quantos clientes a Iris acabou fechando, foram
--   uns 40, 35 — esses têm que estar lá na planilha. Só entra na planilha quem a Iris pegou e terminou."
--   "Quando a gente assumir os clientes, eles têm que ir pra planilha... está coletando documento, não terminou de coletar
--   tudo, mas a gente vai decidir assumir, ele vai entrar na planilha."
--   "Tem vários clientes que estão na planilha que já estão fechados... dá uma boa olhada no ADM."
-- O que muda (antes: a passagem do aviso da Fila, fila_iris_avisos, e todos os clientes da Fila):
--   • A IRIS TERMINOU = a régua do cartão "Fechou" da Iris no Dashboard (dash_v5i_funil.docs_completos): a sessão da Iris
--     com a identidade completa (2 fotos ou frente e verso), o comprovante e o e-mail (ou e-mail a criar). O dia é o da
--     documentação completa. Categoria Prioridade.
--   • A EQUIPE ASSUMIU = alguém da equipe desligou a Iris do cliente (menu ⋮ ou mandou mensagem no lugar dela:
--     ia_sessoes.dados.desligado_manual_em / desligado_por). Prioridade com a documentação completa, senão Documentação.
--   • Só essas passagens contam: a linha sem nenhuma delas (o aviso da Fila e os importados da Fila que a Iris não terminou
--     e ninguém assumiu) não aparece mais — NADA é apagado, só deixa de entrar na tela.
--   • Quem FECHA não sai (dono 28/11: "quem for fechado não precisa sair... quando a planilha for entregue no grupo, tem
--     que estar ali os clientes que foram fechados... quando o cliente é confirmado pelo ADM, ele já fica verde"): o
--     cliente confirmado no sistema do administrativo (adm_fechados, lido a cada 5 min; casado pelo cliente, pelo CPF ou
--     pelo telefone — o administrativo nem sempre casa o cliente sozinho) ou com o card ganho no Kanban fica VERDE
--     (Fechado) sozinho, com a data do fechamento. Aparece verde no dia em que fechou (e no envio das 18:30) e sai de
--     "Para resolver" depois, como toda linha resolvida. O fechamento de um caso antigo não pinta o caso novo.
--   • O aviso da Fila deixa de entrar (sai o gatilho em fila_iris_avisos); o relógio novo olha as sessões da Iris a cada
--     2 minutos. O começo traz as passagens desde 01/11 (quando a Iris começou com essa carteira).
-- Depende de 20261128293700_planilha_dia. Desfazer: supabase/ops/planilha_dia_regra_iris_desfazer.sql
set local lock_timeout = '5s';

-- 1) a passagem ganha a fonte (aviso da Fila / a Iris terminou / a equipe assumiu) e uma chave própria -----------------
alter table public.planilha_dia_passagens alter column aviso_id drop not null;
alter table public.planilha_dia_passagens alter column atendente_id drop not null;
alter table public.planilha_dia_passagens add column if not exists fonte text not null default 'aviso'
  check (fonte in ('aviso', 'terminou', 'assumiu'));
alter table public.planilha_dia_passagens add column if not exists chave text;
create unique index if not exists planilha_dia_passagens_chave on public.planilha_dia_passagens (chave) where chave is not null;
alter table public.planilha_dia_linhas alter column atendente_id drop not null;
-- a fonte da última passagem que conta (para a tela: "Passou …" ou "Assumido …")
alter table public.planilha_dia_linhas add column if not exists fonte text check (fonte in ('terminou', 'assumiu'));

-- o aviso da Fila não entra mais
drop trigger if exists trg_planilha_dia_receber on public.fila_iris_avisos;
select cron.unschedule(jobid) from cron.job where jobname = 'planilha-dia-conciliar';

-- 2) o telefone na chave do administrativo: DDD + 8 dígitos (sem o 55 e sem o nono dígito) ---------------------------
create or replace function public.planilha_dia_tel10(p_tel text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select case when length(d) >= 10 then right(d, 10) end
    from (select case when length(x) = 11 and substr(x, 3, 1) = '9' then substr(x, 1, 2) || substr(x, 4) else x end as d
            from (select case when length(y) >= 12 and y like '55%' then substr(y, 3) else y end as x
                    from (select regexp_replace(coalesce(p_tel, ''), '\D', '', 'g') as y) a) b) c;
$$;

-- 3) registrar uma passagem nova (a Iris terminou / a equipe assumiu), com UMA linha por cliente ----------------------
--   a) a linha do cliente neste dia conta a passagem; b) senão, a linha ainda aberta de um dia antes vem para o dia novo
--   com o que já foi escrito; c) senão, a linha de um dia DEPOIS recebe a passagem atrasada (sem mudar o dia); d) senão,
--   linha nova. lock_timeout curto: uma trava presa nunca segura o relógio (ele tenta de novo depois).
create or replace function public.planilha_dia_registrar_evento(
  p_org uuid, p_contato uuid, p_conversa uuid, p_quando timestamptz, p_fonte text, p_chave text, p_atendente uuid,
  p_categoria text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
set lock_timeout = '2s'
as $$
declare
  v_dia date := public.planilha_dia_de(p_quando);
  v_id uuid;
  v_dia_linha date;
  v_passou timestamptz;
begin
  if p_chave is null or exists (select 1 from public.planilha_dia_passagens p where p.chave = p_chave) then
    return null;
  end if;
  select l.id, l.dia, l.passou_em into v_id, v_dia_linha, v_passou
    from public.planilha_dia_linhas l
   where l.organizacao_id = p_org and l.contato_id = p_contato and l.dia = v_dia
   order by l.criado_em desc limit 1
   for update;
  if v_id is null then
    select l.id, l.dia, l.passou_em into v_id, v_dia_linha, v_passou
      from public.planilha_dia_linhas l
     where l.organizacao_id = p_org and l.contato_id = p_contato
       and (l.situacao is null or l.situacao in ('pendente', 'falta_assinar'))
       and l.dia < v_dia
     order by l.dia desc, l.criado_em desc limit 1
     for update;
  end if;
  if v_id is null then
    select l.id, l.dia, l.passou_em into v_id, v_dia_linha, v_passou
      from public.planilha_dia_linhas l
     where l.organizacao_id = p_org and l.contato_id = p_contato and l.dia > v_dia
     order by l.dia, l.criado_em desc limit 1
     for update;
  end if;
  if v_id is null then
    insert into public.planilha_dia_linhas (organizacao_id, atendente_id, contato_id, conversa_id, dia, primeiro_dia,
                                            categoria, passou_em, passagens, fonte)
    values (p_org, p_atendente, p_contato, p_conversa, v_dia, v_dia, p_categoria, p_quando, 1, p_fonte)
    returning id into v_id;
  elsif v_dia_linha > v_dia then
    -- atrasada: conta e puxa o começo para trás; quem veio da Fila passa a mostrar desde quando
    update public.planilha_dia_linhas l
       set passagens = l.passagens + 1,
           primeiro_dia = least(l.primeiro_dia, v_dia),
           passou_em = coalesce(l.passou_em, p_quando),
           fonte = coalesce(l.fonte, p_fonte),
           categoria = coalesce(l.categoria, p_categoria),
           origem = 'iris'
     where l.id = v_id;
  elsif v_dia_linha = v_dia and v_passou is not null and p_quando < v_passou and (select l.fonte from public.planilha_dia_linhas l where l.id = v_id) is not null then
    update public.planilha_dia_linhas l set passagens = l.passagens + 1 where l.id = v_id;
  else
    update public.planilha_dia_linhas l
       set dia = v_dia,
           atendente_id = coalesce(p_atendente, l.atendente_id),
           categoria = p_categoria,
           passou_em = p_quando,
           conversa_id = coalesce(p_conversa, l.conversa_id),
           passagens = l.passagens + 1,
           fonte = p_fonte,
           origem = 'iris'
     where l.id = v_id;
  end if;
  insert into public.planilha_dia_passagens (linha_id, organizacao_id, dia, aviso_id, atendente_id, categoria, passou_em,
                                             fonte, chave)
  values (v_id, p_org, v_dia, null, p_atendente, p_categoria, p_quando, p_fonte, p_chave)
  on conflict do nothing;
  return v_id;
end;
$$;

-- 4) o relógio: as sessões da Iris que terminaram ou foram assumidas desde a janela do dia útil anterior -------------
create or replace function public.planilha_dia_eventos_tick(p_desde timestamptz default null)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_desde timestamptz := coalesce(p_desde,
    (select j.ini from public.planilha_dia_janela(public.planilha_dia_passo(public.planilha_dia_de(now()), -1)) j));
  v_n integer := 0;
  r record;
begin
  for r in
    with ses as (
      select s.id, s.organizacao_id, s.contato_id, s.conversa_id, s.dados, s.docs,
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
             'terminou:' || s.id::text as chave, null::uuid as quem, 'quente'::text as cat
        from ses s where s.completa
      union all
      select s.organizacao_id, s.contato_id, s.conversa_id, 'assumiu',
             (s.dados->>'desligado_manual_em')::timestamptz,
             'assumiu:' || s.id::text || ':' || (s.dados->>'desligado_manual_em'),
             case when s.dados->>'desligado_por' ~* '^[0-9a-f-]{36}$' then (s.dados->>'desligado_por')::uuid end,
             case when s.completa then 'quente' else 'documentacao' end
        from ses s where s.dados->>'desligado_manual_em' ~ '^\d{4}-'
    )
    select ev.* from ev
     where ev.em is not null and ev.em >= v_desde and ev.em <= now() + interval '5 minutes'
       and not exists (select 1 from public.planilha_dia_passagens p where p.chave = ev.chave)
     order by ev.em
  loop
    begin
      if public.planilha_dia_registrar_evento(
           r.organizacao_id, r.contato_id, r.conversa_id, r.em, r.fonte, r.chave,
           coalesce(r.quem, (select e.dono_id from public.fila_iris_estado e where e.contato_id = r.contato_id),
                    (select c.responsavel_id from public.contatos c where c.id = r.contato_id)),
           r.cat) is not null then
        v_n := v_n + 1;
      end if;
    exception when others then
      raise warning 'planilha_dia_eventos_tick: % (%)', sqlerrm, sqlstate;
    end;
  end loop;
  return v_n;
end;
$$;

-- 4b) o fechado fica VERDE sozinho: confirmado no administrativo (pelo cliente, CPF ou telefone) ou card ganho no Kanban
--     sem outro card aberto. Só a linha que conta (a Iris terminou ou a equipe assumiu), ainda aberta (sem cor, Pendente ou
--     Só falta assinar), e só o fechamento DEPOIS da passagem (2 dias de folga): o de um caso antigo não pinta o novo.
create or replace function public.planilha_dia_marcar_fechados()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
set lock_timeout = '2s'
as $$
declare
  v_n integer;
begin
  with adm as (
    select a.organizacao_id, a.contato_id, a.fechado_em,
           nullif(regexp_replace(coalesce(a.cpf, ''), '\D', '', 'g'), '') as cpf, nullif(a.telefone_chave, '') as tel
      from public.adm_fechados a
     where a.fechado_em is not null
  ),
  abertas as (
    select l.id, l.organizacao_id, l.contato_id, coalesce(l.passou_em, l.criado_em) - interval '2 days' as desde,
           nullif(regexp_replace(coalesce(ct.cpf, ''), '\D', '', 'g'), '') as cpf, public.planilha_dia_tel10(ct.telefone) as tel
      from public.planilha_dia_linhas l
      join public.contatos ct on ct.id = l.contato_id
     where (l.situacao is null or l.situacao in ('pendente', 'falta_assinar'))
       and exists (select 1 from public.planilha_dia_passagens p where p.linha_id = l.id and p.fonte in ('terminou', 'assumiu'))
  ),
  alvo as (
    select ab.id,
           coalesce(
             (select max(adm.fechado_em) from adm
               where adm.organizacao_id = ab.organizacao_id and adm.fechado_em >= ab.desde
                 and (adm.contato_id = ab.contato_id
                      or (adm.cpf is not null and adm.cpf = ab.cpf)
                      or (adm.tel is not null and adm.tel = ab.tel))),
             (select max(o.fechado_em) from public.oportunidades o
               where o.contato_id = ab.contato_id and o.status = 'ganho' and o.fechado_em >= ab.desde
                 and not exists (select 1 from public.oportunidades o2
                                  where o2.contato_id = ab.contato_id and o2.status = 'em_andamento'))) as fechado_em
      from abertas ab
  )
  update public.planilha_dia_linhas l
     set situacao = 'fechado', resolvido_em = least(alvo.fechado_em, now()), atualizado_em = now()
    from alvo
   where alvo.id = l.id and alvo.fechado_em is not null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- o relógio também pinta os fechados (a cada 2 minutos)
create or replace function public.planilha_dia_tick()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ev integer;
  v_fe integer := 0;
begin
  v_ev := public.planilha_dia_eventos_tick();
  begin
    v_fe := public.planilha_dia_marcar_fechados();
  exception when others then
    raise warning 'planilha_dia_marcar_fechados: % (%)', sqlerrm, sqlstate;
  end;
  return jsonb_build_object('passagens', v_ev, 'fechados', v_fe);
end;
$$;

-- o começo: tudo que a Iris terminou ou a equipe assumiu desde 01/11, e os fechados já pintados
select public.planilha_dia_eventos_tick(timestamptz '2026-11-01 00:00-03');
select public.planilha_dia_marcar_fechados();
analyze public.planilha_dia_linhas;
analyze public.planilha_dia_passagens;

-- 5) a listagem com a regra nova (devolve também a fonte) -----------------------------------------------------------
drop function if exists public.planilha_dia_listar(uuid, date, uuid);
create function public.planilha_dia_listar(p_org uuid, p_dia date default null, p_atendente uuid default null)
returns table (
  id uuid, secao text, atendente_id uuid, atendente text, contato_id uuid, conversa_id uuid, cliente text,
  telefone text, dia date, primeiro_dia date, dias_uteis integer, categoria text, categoria_agora text,
  passou_em timestamptz, passagens integer, ligar_em timestamptz, contato_tipo text, situacao text, observacao text,
  resolvido_em timestamptz, atualizado_em timestamptz, atualizado_por text, origem text, senha boolean,
  ordem_em timestamptz, fonte text)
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
           -- só contam as passagens da Iris que terminou e da equipe que assumiu (dono 28/11)
           exists (select 1 from public.planilha_dia_passagens p
                    where p.linha_id = l.id and p.fonte in ('terminou', 'assumiu')) as conta,
           exists (select 1 from public.planilha_dia_passagens p
                    where p.linha_id = l.id and p.dia = v_dia and p.fonte in ('terminou', 'assumiu')) as no_dia,
           (select p.passou_em from public.planilha_dia_passagens p
             where p.linha_id = l.id and p.dia = v_dia and p.fonte in ('terminou', 'assumiu')
             order by p.passou_em desc nulls last limit 1) as passou_no_dia,
           (select count(*)::integer from public.planilha_dia_passagens p
             where p.linha_id = l.id and p.dia <= v_dia and p.fonte in ('terminou', 'assumiu')) as passagens_ate,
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
         (case when b.no_dia then 'dia' else 'resolver' end)::text,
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
         b.fonte
    from base b
    left join uteis ut on ut.primeiro_dia = b.primeiro_dia
    left join public.usuarios u on u.id = b.dono
    left join public.usuarios up on up.id = b.atualizado_por
   where b.conta
     and (case when v_admin then (p_atendente is null or b.dono = p_atendente) else b.dono = v_eu end)
     and (b.no_dia
          or (b.dia < v_dia
              and (((b.situacao is null or b.situacao in ('pendente', 'falta_assinar')) and b.card_aberto)
                   or b.resolvido_em >= v_ini)))
   order by (case when b.no_dia then 0 else 1 end), coalesce(b.passou_no_dia, b.passou_em) desc nulls last, b.criado_em desc, b.id;
end;
$$;

-- 6) permissões e o relógio ---------------------------------------------------------------------------------------
revoke all on function public.planilha_dia_listar(uuid, date, uuid) from public, anon;
grant execute on function public.planilha_dia_listar(uuid, date, uuid) to authenticated, service_role;
revoke all on function public.planilha_dia_registrar_evento(uuid, uuid, uuid, timestamptz, text, text, uuid, text) from public, anon, authenticated;
revoke all on function public.planilha_dia_eventos_tick(timestamptz) from public, anon, authenticated;
revoke all on function public.planilha_dia_tel10(text) from public, anon, authenticated;
revoke all on function public.planilha_dia_marcar_fechados() from public, anon, authenticated;
revoke all on function public.planilha_dia_tick() from public, anon, authenticated;
grant execute on function public.planilha_dia_eventos_tick(timestamptz) to service_role;
grant execute on function public.planilha_dia_tick() to service_role;
select cron.schedule('planilha-dia-eventos', '*/2 * * * *', $c$select public.planilha_dia_tick()$c$);

notify pgrst, 'reload schema';
