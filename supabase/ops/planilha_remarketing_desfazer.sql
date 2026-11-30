-- DESFAZER a aba Remarketing da planilha (migration 20261130130000_planilha_remarketing).
-- Volta as funções de antes (o relógio das passagens, a listagem, a contagem e o impedimento do equilíbrio e os dados do
-- envio das 18:30) e tira a coluna agente das passagens. Os clientes do Henrique voltam para o "Do dia" e a Helena volta a
-- pôr na planilha quem a equipe desligou. A função planilha-dia-envio do Supabase volta à parte (o pdf.ts de antes
-- funciona com os dados de antes: a parte Remarketing só aparece se o banco mandar).
-- Rodar perto do segundo 30 do minuto.
begin;
set local lock_timeout = '5s';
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

create or replace function public.planilha_equilibrio_contagem(p_org uuid, p_dia date, p_atendentes uuid[], p_exceto uuid default null)
returns table (atendente_id uuid, ordem integer, n integer, ultimo timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_vivo boolean;
begin
  select coalesce(c.avisos_tick_em > now() - interval '5 minutes', false) into v_vivo
    from public.fila_iris_config c where c.organizacao_id = p_org;
  v_vivo := coalesce(v_vivo, false);
  return query
  with dia as (
    select p.linha_id, max(p.passou_em) as passou
      from public.planilha_dia_passagens p
     where p.organizacao_id = p_org and p.dia = p_dia and p.fonte in ('terminou', 'assumiu')
       and p.linha_id is distinct from p_exceto
     group by p.linha_id
  ), donos as (
    select d.linha_id, d.passou, coalesce(case when v_vivo then e.dono_id end, ct.responsavel_id) as dono
      from dia d
      join public.planilha_dia_linhas l on l.id = d.linha_id
      join public.contatos ct on ct.id = l.contato_id
      left join public.fila_iris_estado e on e.contato_id = l.contato_id
  )
  select a.id, a.i::integer, count(x.linha_id)::integer, max(x.passou)
    from unnest(p_atendentes) with ordinality as a(id, i)
    left join donos x on x.dono = a.id
   group by a.id, a.i;
end;
$$;

create or replace function public.planilha_equilibrio_impedimento(p_linha uuid, p_atendentes uuid[])
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  l record;
begin
  select pl.id, pl.organizacao_id, pl.contato_id, pl.situacao, pl.observacao, pl.atualizado_por, pl.passou_em,
         ct.responsavel_id as dono, ct.cpf, ct.telefone
    into l
    from public.planilha_dia_linhas pl
    join public.contatos ct on ct.id = pl.contato_id
   where pl.id = p_linha;
  if l.id is null then return 'sem_linha'; end if;
  if l.dono is null or not (l.dono = any (p_atendentes)) then return 'dona_fora_do_rodizio'; end if;
  if exists (select 1 from public.planilha_dia_passagens p where p.linha_id = l.id and p.fonte = 'assumiu') then
    return 'assumido_pela_equipe';
  end if;
  if (select count(*) from public.planilha_dia_passagens p where p.linha_id = l.id and p.fonte = 'terminou') <> 1
     or exists (select 1 from public.planilha_dia_linhas l2
                 where l2.organizacao_id = l.organizacao_id and l2.contato_id = l.contato_id and l2.id <> l.id
                   and exists (select 1 from public.planilha_dia_passagens p2
                                where p2.linha_id = l2.id and p2.fonte in ('terminou', 'assumiu'))) then
    return 'ja_esteve_na_planilha';
  end if;
  -- a ligação que a Iris marcou já está na agenda da dona e o aviso do Theo no grupo já disse o nome dela
  if exists (select 1 from public.atd_reunioes r where r.contato_id = l.contato_id and r.status = 'marcada')
     or exists (select 1 from public.agendamentos a
                 where a.contato_id = l.contato_id and a.status in ('pendente', 'confirmado', 'remarcado')) then
    return 'ligacao_ou_agendamento_marcado';
  end if;
  -- alguém da equipe escreveu na linha (a "Mensagem" / o horário que a própria Iris anota não segura: não tem autor)
  if l.situacao is not null or nullif(btrim(coalesce(l.observacao, '')), '') is not null or l.atualizado_por is not null then
    return 'escrito_na_planilha';
  end if;
  -- gente da equipe falou com ele NESTA semana (pelo painel ou pelo celular; a Iris e o robô são origem 'bot'). Conversa
  -- antiga não segura (dono 29/11: "se eu não assumir o cliente, já pode passar... não é cliente de ninguém ainda, é da Iris")
  if exists (select 1 from public.mensagens m
               join public.conversas cv on cv.id = m.conversa_id
              where cv.contato_id = l.contato_id and m.direcao = 'saida' and m.origem in ('atenvo', 'telefone')
                and m.criado_em >= coalesce(l.passou_em, now()) - interval '7 days') then
    return 'equipe_falou_com_ele_na_semana';
  end if;
  if exists (select 1 from public.oportunidades o where o.contato_id = l.contato_id and o.status = 'ganho')
     or exists (select 1 from public.adm_fechados a
                 where a.organizacao_id = l.organizacao_id
                   and (a.contato_id = l.contato_id
                        or (nullif(regexp_replace(coalesce(a.cpf, ''), '\D', '', 'g'), '') is not null
                            and regexp_replace(coalesce(a.cpf, ''), '\D', '', 'g') = regexp_replace(coalesce(l.cpf, ''), '\D', '', 'g'))
                        or (nullif(a.telefone_chave, '') is not null
                            and a.telefone_chave = public.planilha_dia_tel10(l.telefone)))) then
    return 'ja_fechado';
  end if;
  if exists (select 1 from public.conversas cv
              where cv.contato_id = l.contato_id and cv.status in ('aberta', 'em_atendimento', 'pendente')
                and cv.atendente_id is not null and cv.atendente_id <> l.dono) then
    return 'conversa_com_outra_pessoa';
  end if;
  return null;
end;
$$;

create or replace function public.planilha_dia_envio_dados(p_org uuid, p_dia date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_admin uuid;
  v_ini timestamptz;
  v_fim timestamptz;
  v jsonb;
begin
  -- planilha_dia_listar confere o acesso pelo usuário da sessão: aqui ele é um administrador liberado na planilha
  select u.usuario_id into v_admin
    from public.organizacao_usuarios u
    join public.fila_iris_config c on c.organizacao_id = u.organizacao_id
   where u.organizacao_id = p_org and u.status = 'ativo' and u.papel = 'admin' and u.usuario_id = any (c.usuarios)
   order by u.usuario_id
   limit 1;
  if v_admin is null then
    raise exception 'sem administrador liberado na planilha' using errcode = 'P0001';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  select j.ini, j.fim into v_ini, v_fim from public.planilha_dia_janela(p_dia) j;
  with l as (
    select x.*,
           (x.observacao is not null and public.fila_iris_parece_senha(x.observacao)) as obs_oculta,
           -- mexida no dia: a equipe escreveu na janela, ou fechou/não deu na janela (o verde do administrativo também)
           (x.secao = 'resolver' and ((x.atualizado_por is not null and x.atualizado_em >= v_ini) or x.resolvido_em >= v_ini)) as mexida
      from public.planilha_dia_listar(p_org, p_dia, null) x
     where x.atendente_id is not null
  ),
  r as (
    select l.*,
           jsonb_build_object(
             'cliente', l.cliente, 'telefone', l.telefone, 'ligar_em', l.ligar_em, 'contato_tipo', l.contato_tipo,
             'situacao', l.situacao, 'observacao', case when l.obs_oculta then null else l.observacao end,
             'obs_oculta', l.obs_oculta, 'categoria', coalesce(l.categoria_agora, l.categoria), 'passou_em', l.passou_em,
             'passagens', l.passagens, 'senha', l.senha, 'origem', l.origem, 'primeiro_dia', l.primeiro_dia,
             'dias_uteis', l.dias_uteis, 'resolvido_em', l.resolvido_em, 'fonte', l.fonte) as o
      from l
  ),
  por as (
    select r.atendente_id,
           max(r.atendente) as atendente,
           coalesce(jsonb_agg(r.o order by r.senha desc, r.passou_em nulls last, r.cliente) filter (where r.secao = 'dia'), '[]') as do_dia,
           coalesce(jsonb_agg(r.o order by r.atualizado_em desc, r.cliente) filter (where r.mexida), '[]') as mexidas,
           jsonb_build_object(
             'dia', count(*) filter (where r.secao = 'dia'),
             'dia_pendente', count(*) filter (where r.secao = 'dia' and r.situacao = 'pendente'),
             'dia_falta_assinar', count(*) filter (where r.secao = 'dia' and r.situacao = 'falta_assinar'),
             'dia_fechado', count(*) filter (where r.secao = 'dia' and r.situacao = 'fechado'),
             'dia_nao_deu', count(*) filter (where r.secao = 'dia' and r.situacao = 'nao_deu'),
             'dia_sem_cor', count(*) filter (where r.secao = 'dia' and r.situacao is null),
             'dia_sem_obs', count(*) filter (where r.secao = 'dia' and nullif(btrim(r.observacao), '') is null),
             'resolver', count(*) filter (where r.secao = 'resolver'),
             'resolver_pendente', count(*) filter (where r.secao = 'resolver' and r.situacao = 'pendente'),
             'resolver_falta_assinar', count(*) filter (where r.secao = 'resolver' and r.situacao = 'falta_assinar'),
             'resolver_sem_cor', count(*) filter (where r.secao = 'resolver' and r.situacao is null),
             'resolver_resolvidas', count(*) filter (where r.secao = 'resolver' and r.situacao in ('fechado', 'nao_deu'))
           ) as numeros
      from r
     group by r.atendente_id
  )
  select jsonb_build_object(
           'dia', p_dia, 'ini', v_ini, 'fim', v_fim,
           'atendentes', coalesce(jsonb_agg(jsonb_build_object(
             'atendente_id', p.atendente_id, 'atendente', coalesce(p.atendente, 'Sem nome'),
             'do_dia', p.do_dia, 'mexidas', p.mexidas, 'numeros', p.numeros) order by p.atendente), '[]'))
    into v
    from por p;
  return v;
end;
$$;

revoke all on function public.planilha_dia_listar(uuid, date, uuid) from public, anon;
grant execute on function public.planilha_dia_listar(uuid, date, uuid) to authenticated, service_role;
revoke all on function public.planilha_dia_envio_dados(uuid, date) from public, anon, authenticated;
grant execute on function public.planilha_dia_envio_dados(uuid, date) to service_role;
alter table public.planilha_dia_passagens drop column if exists agente;
delete from supabase_migrations.schema_migrations where version = '20261130130000';
notify pgrst, 'reload schema';
commit;
