-- ============================================================================
-- ALLANA: CUSTO REAL, PESSOAS ATENDIDAS, SALDO E PREVISÃO (dono 18/12: "preciso saber as pessoas que ela atendeu, quais
-- foram, se são reais… qual foi o custo para esse atendimento, como foram as conversas"; "o saldo: consumo correto";
-- "uma previsão realista").
--
-- DE ONDE VEM O CUSTO: o extrato do saldo da CAF na Allana (wallet_ledger, o que de fato saiu do saldo). A ponte
-- (allana-ponte, no tick, a cada 10 min) pede GET /integracao/custos com a chave que já usa e grava aqui, por conversa
-- do Atenvo e por dia (a Allana conhece o cliente pelo id da conversa do Atenvo). A tela nunca fala com a Allana.
--   allana_custo_conversa  conversa × dia × motivo → custo, cobranças
--   allana_custo_outros    dia × motivo → custo sem cliente (montagem e testes, a Allana respondendo a equipe, avisos)
--   allana_acoes           conversa × dia × motivo: clientes que ela chamou (reativação, confirmação, quem faltou…)
--   allana_custo_mov       recargas, taxas e acertos
--   allana_custo_estado    saldo e hora da última sincronização
-- Só o servidor grava (allana_custos_gravar, service_role). Leitura só pelas funções abaixo, admin/supervisor.
-- ============================================================================

create table if not exists public.allana_custo_conversa (
  conversa_id uuid not null,
  dia date not null,
  motivo text not null,
  custo numeric(12,4) not null default 0,
  cobrancas integer not null default 0,
  primary key (conversa_id, dia, motivo)
);
create index if not exists allana_custo_conversa_dia_idx on public.allana_custo_conversa (dia);

create table if not exists public.allana_custo_outros (
  dia date not null,
  motivo text not null,
  custo numeric(12,4) not null default 0,
  cobrancas integer not null default 0,
  primary key (dia, motivo)
);

create table if not exists public.allana_acoes (
  conversa_id uuid not null,
  dia date not null,
  motivo text not null,
  primary key (conversa_id, dia, motivo)
);
create index if not exists allana_acoes_dia_idx on public.allana_acoes (dia);

create table if not exists public.allana_custo_mov (
  id bigint primary key,           -- id do lançamento no extrato da Allana
  em timestamptz not null,
  tipo text not null,              -- recarga | taxa | ajuste
  valor numeric(12,4) not null,
  nota text
);

create table if not exists public.allana_custo_estado (
  id integer primary key default 1 check (id = 1),
  saldo numeric(12,4),
  desde date,
  sincronizado_em timestamptz,
  erro text,
  erro_em timestamptz
);

alter table public.allana_custo_conversa enable row level security;
alter table public.allana_custo_outros enable row level security;
alter table public.allana_acoes enable row level security;
alter table public.allana_custo_mov enable row level security;
alter table public.allana_custo_estado enable row level security;
revoke all on public.allana_custo_conversa, public.allana_custo_outros, public.allana_acoes, public.allana_custo_mov, public.allana_custo_estado
  from anon, authenticated;

-- ---------------------------------------------------------------- gravação (só o servidor)
create or replace function public.allana_custos_gravar(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_desde date := (p->>'desde')::date;
  k_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  n1 int; n2 int; n3 int; n4 int;
begin
  if v_desde is null then raise exception 'sem_desde' using errcode = '22023'; end if;
  delete from allana_custo_conversa where dia >= v_desde;
  insert into allana_custo_conversa (conversa_id, dia, motivo, custo, cobrancas)
  select (x->>0)::uuid, (x->>1)::date, coalesce(x->>2, 'Outros'), sum((x->>3)::numeric), sum((x->>4)::int)
    from jsonb_array_elements(coalesce(p->'conversas', '[]')) x
   where x->>0 ~ k_uuid and (x->>1)::date >= v_desde
   group by 1, 2, 3;
  get diagnostics n1 = row_count;

  delete from allana_custo_outros where dia >= v_desde;
  insert into allana_custo_outros (dia, motivo, custo, cobrancas)
  select (x->>0)::date, coalesce(x->>1, 'Outros'), sum((x->>2)::numeric), sum((x->>3)::int)
    from jsonb_array_elements(coalesce(p->'outros', '[]')) x
   where (x->>0)::date >= v_desde
   group by 1, 2;
  get diagnostics n2 = row_count;

  delete from allana_acoes where dia >= v_desde;
  insert into allana_acoes (conversa_id, dia, motivo)
  select distinct (x->>0)::uuid, (x->>1)::date, x->>2
    from jsonb_array_elements(coalesce(p->'acoes', '[]')) x
   where x->>0 ~ k_uuid and x->>2 is not null and (x->>1)::date >= v_desde;
  get diagnostics n3 = row_count;

  insert into allana_custo_mov (id, em, tipo, valor, nota)
  select (x->>'id')::bigint, (x->>'em')::timestamptz, x->>'tipo', (x->>'valor')::numeric, left(x->>'nota', 300)
    from jsonb_array_elements(coalesce(p->'movimentos', '[]')) x
  on conflict (id) do update set em = excluded.em, tipo = excluded.tipo, valor = excluded.valor, nota = excluded.nota;
  get diagnostics n4 = row_count;

  insert into allana_custo_estado (id, saldo, desde, sincronizado_em, erro, erro_em)
  values (1, (p->>'saldo')::numeric, v_desde, now(), null, null)
  on conflict (id) do update set saldo = excluded.saldo, desde = least(allana_custo_estado.desde, excluded.desde),
    sincronizado_em = now(), erro = null, erro_em = null;
  return jsonb_build_object('conversas', n1, 'outros', n2, 'acoes', n3, 'movimentos', n4);
end
$$;
revoke all on function public.allana_custos_gravar(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- quem pode ver: admin ou supervisor
create or replace function public._allana_org_gestor()
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare v_org uuid;
begin
  if auth.uid() is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  select ou.organizacao_id into v_org
    from organizacao_usuarios ou
   where ou.usuario_id = auth.uid() and ou.status = 'ativo' and ou.papel::text in ('admin', 'supervisor')
   order by (ou.papel::text = 'admin') desc limit 1;
  if v_org is null and public.is_platform_admin() then
    select c.organizacao_id into v_org from allana_conversas a join conversas c on c.id = a.conversa_id order by a.criado_em desc limit 1;
  end if;
  if v_org is null then raise exception 'sem_permissao' using errcode = 'insufficient_privilege'; end if;
  return v_org;
end
$$;
revoke all on function public._allana_org_gestor() from public, anon, authenticated;

-- telefone para a lista: DDD e os 4 últimos ("(51) •••••-1234"); número escondido do WhatsApp → "número oculto"
create or replace function public._allana_tel_mascarado(p text)
returns text
language sql
immutable
set search_path = pg_temp
as $$
  select case
    when p is null or p = '' then null
    when p ~ '@lid' then 'número oculto'
    else (select case
      when length(d) >= 12 and d like '55%' then '(' || substr(d, 3, 2) || ') •••••-' || right(d, 4)
      when length(d) >= 10 then '(' || substr(d, 1, 2) || ') •••••-' || right(d, 4)
      when length(d) >= 4 then '•••' || right(d, 4)
      else null end
      from (select regexp_replace(p, '\D', '', 'g') d) x)
  end
$$;
revoke all on function public._allana_tel_mascarado(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- AS PESSOAS do período, com o custo de cada uma
create or replace function public.allana_pessoas(p_de date, p_ate date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := public._allana_org_gestor();
  v_ini timestamptz;
  v_fim timestamptz;
  v_res jsonb;
begin
  if p_de is null or p_ate is null or p_ate < p_de then raise exception 'periodo_invalido' using errcode = '22023'; end if;
  if p_ate - p_de > 92 then raise exception 'periodo_longo' using errcode = '22023'; end if;
  v_ini := p_de::timestamp at time zone 'America/Sao_Paulo';
  v_fim := (p_ate + 1)::timestamp at time zone 'America/Sao_Paulo';

  with
  ev as (select * from public._allana_eventos(v_org, v_ini, v_fim)),
  -- custo de cada conversa no período (extrato real), ligado ao cliente
  cc as (
    select k.conversa_id, sum(k.custo) custo, sum(k.cobrancas) cobrancas
      from allana_custo_conversa k where k.dia between p_de and p_ate group by 1
  ),
  custo as (
    select c.contato_id, sum(cc.custo) custo, sum(cc.cobrancas) cobrancas
      from cc join conversas c on c.id = cc.conversa_id
     where c.organizacao_id = v_org and c.contato_id is not null group by 1
  ),
  gente as (select distinct e.contato_id from ev e union select ct.contato_id from custo ct),
  -- a conversa que a tela abre: a mais recente do cliente em que a Allana está/esteve
  conv as (
    select distinct on (c.contato_id) c.contato_id, c.id, c.canal_id, c.atendente_id
      from conversas c
     where c.organizacao_id = v_org and c.contato_id in (select g.contato_id from gente g)
     order by c.contato_id, (c.id in (select a.conversa_id from allana_conversas a)) desc, (c.id in (select cc.conversa_id from cc)) desc,
              c.ultima_interacao_em desc nulls last
  ),
  msgs as (
    select c.contato_id,
           count(*) filter (where m.direcao = 'saida' and m.metadados->>'agente' = 'lana') dela,
           count(*) filter (where m.direcao = 'entrada') cliente,
           count(*) filter (where m.direcao = 'saida' and (m.autor_id is not null or m.origem = 'telefone')) equipe
      from mensagens m join conversas c on c.id = m.conversa_id
     where m.organizacao_id = v_org and m.criado_em >= v_ini and m.criado_em < v_fim
       and m.tipo not in ('nota_interna', 'sistema') and c.contato_id in (select g.contato_id from gente g)
     group by 1
  ),
  evp as (
    select e.contato_id, array_agg(distinct e.tipo) tipos, min(e.em) pri, max(e.em) ult
      from ev e group by 1
  ),
  op as (
    select distinct on (o.contato_id) o.contato_id, o.status::text st, fc.nome etapa, o.responsavel_id
      from oportunidades o left join funil_colunas fc on fc.id = o.coluna_id
     where o.organizacao_id = v_org and o.contato_id in (select g.contato_id from gente g)
     order by o.contato_id, (o.status::text = 'em_andamento') desc, o.atualizado_em desc nulls last
  ),
  rep as (
    select distinct on (g.contato_id) g.contato_id, g.para_atendente
      from roteamento_lana_log g
     where g.organizacao_id = v_org and g.status_lana = 'equipe' and g.para_atendente is not null and g.em < v_fim
       and g.contato_id in (select x.contato_id from gente x)
     order by g.contato_id, g.em desc
  ),
  linhas as (
    select g.contato_id,
      jsonb_strip_nulls(jsonb_build_object(
        'id', g.contato_id,
        'nome', nullif(trim(ct.nome), ''),
        'tel', public._allana_tel_mascarado(ct.telefone),
        'conversa', cv.id,
        'numero', nullif(trim(ca.nome_interno), ''),
        'pri', evp.pri, 'ult', evp.ult,
        'tipos', coalesce(to_jsonb(evp.tipos), '[]'::jsonb),
        'dela', coalesce(ms.dela, 0), 'cliente', coalesce(ms.cliente, 0), 'equipe_msgs', coalesce(ms.equipe, 0),
        'etapa', op.etapa, 'situacao', op.st,
        'equipe', coalesce(ur.nome, ua.nome, uo.nome),
        'custo', round(coalesce(cu.custo, 0), 4), 'cobrancas', coalesce(cu.cobrancas, 0)
      )) j,
      coalesce(evp.ult, v_ini) ord
    from gente g
    left join contatos ct on ct.id = g.contato_id
    left join conv cv on cv.contato_id = g.contato_id
    left join canais ca on ca.id = cv.canal_id
    left join evp on evp.contato_id = g.contato_id
    left join msgs ms on ms.contato_id = g.contato_id
    left join op on op.contato_id = g.contato_id
    left join rep on rep.contato_id = g.contato_id
    left join usuarios ur on ur.id = rep.para_atendente
    left join usuarios ua on ua.id = cv.atendente_id
    left join usuarios uo on uo.id = op.responsavel_id
    left join custo cu on cu.contato_id = g.contato_id
  )
  select jsonb_build_object(
    'gerado_em', now(),
    'periodo', jsonb_build_object('de', p_de, 'ate', p_ate),
    'pessoas', coalesce((select jsonb_agg(l.j order by l.ord desc) from linhas l), '[]'::jsonb),
    'custo', jsonb_build_object(
      'com_cliente', coalesce((select round(sum(cu.custo), 2) from custo cu), 0),
      'conversa_sem_cliente', coalesce((select round(sum(cc.custo), 2) from cc
                                         where not exists (select 1 from conversas c where c.id = cc.conversa_id and c.organizacao_id = v_org and c.contato_id is not null)), 0),
      'outros', coalesce((select jsonb_agg(jsonb_build_object('motivo', o.motivo, 'valor', o.v) order by o.v desc)
                            from (select k.motivo, round(sum(k.custo), 2) v from allana_custo_outros k where k.dia between p_de and p_ate group by 1) o), '[]'::jsonb),
      'total', round(coalesce((select sum(k.custo) from allana_custo_conversa k where k.dia between p_de and p_ate), 0)
                   + coalesce((select sum(k.custo) from allana_custo_outros k where k.dia between p_de and p_ate), 0), 2),
      'sincronizado_em', (select e.sincronizado_em from allana_custo_estado e where e.id = 1),
      'desde', (select e.desde from allana_custo_estado e where e.id = 1)
    )
  ) into v_res;
  return v_res;
end
$$;
revoke all on function public.allana_pessoas(date, date) from public, anon;
grant execute on function public.allana_pessoas(date, date) to authenticated;

-- ---------------------------------------------------------------- a conversa de um cliente (prévia) e o custo dela
create or replace function public.allana_conversa_previa(p_conversa uuid, p_n integer default 14)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := public._allana_org_gestor();
  v_contato uuid;
begin
  select c.contato_id into v_contato from conversas c where c.id = p_conversa and c.organizacao_id = v_org;
  if not found then raise exception 'conversa_nao_encontrada' using errcode = '22023'; end if;
  return jsonb_build_object(
    'mensagens', coalesce((select jsonb_agg(x.j order by x.criado_em) from (
        select m.criado_em, jsonb_strip_nulls(jsonb_build_object(
          'quem', case
            when m.tipo = 'nota_interna' then 'nota'
            when m.direcao = 'entrada' then 'cliente'
            when m.metadados->>'agente' = 'lana' then 'allana'
            when m.autor_id is not null or m.origem = 'telefone' then 'equipe'
            else 'robo' end,
          'autor', case when m.autor_id is not null then (select u.nome from usuarios u where u.id = m.autor_id) end,
          'tipo', m.tipo::text,
          'texto', left(coalesce(nullif(m.conteudo, ''), nullif(m.texto_original, '')), 600),
          'em', m.criado_em)) j
          from mensagens m
         where m.conversa_id = p_conversa and m.tipo <> 'sistema'
         order by m.criado_em desc
         limit greatest(1, least(coalesce(p_n, 14), 40))) x), '[]'::jsonb),
    'custos', coalesce((select jsonb_agg(jsonb_build_object('dia', k.dia, 'motivo', k.motivo, 'custo', round(k.custo, 4), 'cobrancas', k.cobrancas) order by k.dia desc, k.custo desc)
                          from allana_custo_conversa k join conversas c on c.id = k.conversa_id
                         where c.organizacao_id = v_org and c.contato_id = v_contato), '[]'::jsonb)
  );
end
$$;
revoke all on function public.allana_conversa_previa(uuid, integer) from public, anon;
grant execute on function public.allana_conversa_previa(uuid, integer) to authenticated;

-- ---------------------------------------------------------------- SALDO E CONSUMO (a base da tela Saldo e da Previsão)
create or replace function public.allana_gastos()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid := public._allana_org_gestor();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_desde date;
  v_res jsonb;
begin
  -- a série começa no primeiro dia com gasto ou recarga (antes disso a Allana não existia)
  select least(min(x.dia), v_hoje) into v_desde from (
    select min(k.dia) dia from allana_custo_conversa k union all select min(k.dia) from allana_custo_outros k
    union all select min((m.em at time zone 'America/Sao_Paulo')::date) from allana_custo_mov m) x;
  v_desde := greatest(coalesce(v_desde, v_hoje), v_hoje - 89);
  with
  dias as (select d::date dia from generate_series(v_desde, v_hoje, interval '1 day') d),
  cdia as (select k.dia, k.motivo, sum(k.custo) custo, sum(k.cobrancas) cob, count(distinct k.conversa_id) clientes
             from allana_custo_conversa k where k.dia >= v_desde group by 1, 2),
  odia as (select k.dia, k.motivo, sum(k.custo) custo, sum(k.cobrancas) cob from allana_custo_outros k where k.dia >= v_desde group by 1, 2),
  tudo as (select dia, motivo, custo, cob from cdia union all select dia, motivo, custo, cob from odia),
  por_dia as (
    select jsonb_agg(jsonb_build_object(
      'dia', dd.dia,
      'total', round(coalesce((select sum(t.custo) from tudo t where t.dia = dd.dia), 0), 4),
      'com_cliente', round(coalesce((select sum(c.custo) from cdia c where c.dia = dd.dia), 0), 4),
      'clientes', (select count(distinct k.conversa_id) from allana_custo_conversa k where k.dia = dd.dia),
      'motivos', coalesce((select jsonb_object_agg(t.motivo, round(t.custo, 4)) from (select t.motivo, sum(t.custo) custo from tudo t where t.dia = dd.dia group by 1) t), '{}'::jsonb),
      'recarga', round(coalesce((select sum(m.valor) from allana_custo_mov m where m.tipo = 'recarga' and (m.em at time zone 'America/Sao_Paulo')::date = dd.dia), 0), 2)
    ) order by dd.dia) j from dias dd
  ),
  -- por motivo, em três janelas: hoje, 7 e 30 dias (clientes contados uma vez na janela)
  janelas as (select * from (values ('hoje', v_hoje), ('7', v_hoje - 6), ('30', v_hoje - 29)) w(k, de)),
  motivos as (
    select w.k, jsonb_agg(jsonb_build_object(
        'motivo', x.motivo, 'valor', round(x.valor, 2), 'cobrancas', x.cob, 'clientes_com_gasto', x.clientes,
        'acionados', x.acionados, 'responderam', x.responderam,
        'por_cliente', case when coalesce(x.acionados, x.clientes, 0) > 0 then round(x.valor / coalesce(nullif(x.acionados, 0), x.clientes), 2) end
      ) order by x.valor desc) j
      from janelas w
      cross join lateral (
        select coalesce(a.motivo, b.motivo) motivo, coalesce(a.valor, 0) valor, coalesce(a.cob, 0) cob, coalesce(a.clientes, 0) clientes,
               b.acionados, b.responderam
          from (select t.motivo, sum(t.custo) valor, sum(t.cob) cob,
                       (select count(distinct k.conversa_id) from allana_custo_conversa k where k.motivo = t.motivo and k.dia >= w.de) clientes
                  from tudo t where t.dia >= w.de group by 1) a
          full join (
                select ac.motivo, count(distinct ac.conversa_id) acionados,
                       count(distinct ac.conversa_id) filter (where exists (
                         select 1 from mensagens m where m.conversa_id = ac.conversa_id and m.direcao = 'entrada' and m.tipo not in ('nota_interna', 'sistema')
                            and m.criado_em >= (ac.dia::timestamp at time zone 'America/Sao_Paulo')
                            and m.criado_em < ((ac.dia + 2)::timestamp at time zone 'America/Sao_Paulo'))) responderam
                  from allana_acoes ac where ac.dia >= w.de group by 1) b on b.motivo = a.motivo
      ) x
     group by w.k
  ),
  fila as (
    select jsonb_agg(jsonb_build_object('tipo', f.tipo, 'pendentes', f.pend, 'enviadas_7d', f.env7) order by f.tipo) j
      from (select f.tipo, count(*) filter (where f.status = 'agendada') pend,
                   count(*) filter (where f.status = 'enviada' and f.enviada_em >= now() - interval '7 days') env7
              from allana_fila f join conversas c on c.id = f.conversa_id
             where c.organizacao_id = v_org and coalesce(f.lote, '') not like '%teste%'
             group by 1) f
  )
  select jsonb_build_object(
    'gerado_em', now(),
    'hoje', v_hoje,
    'desde', v_desde,
    'saldo', (select e.saldo from allana_custo_estado e where e.id = 1),
    'sincronizado_em', (select e.sincronizado_em from allana_custo_estado e where e.id = 1),
    'erro', (select e.erro from allana_custo_estado e where e.id = 1),
    'dias', coalesce((select j from por_dia), '[]'::jsonb),
    'motivos', coalesce((select jsonb_object_agg(m.k, m.j) from motivos m), '{}'::jsonb),
    'movimentos', coalesce((select jsonb_agg(jsonb_build_object('em', m.em, 'tipo', m.tipo, 'valor', m.valor, 'nota', m.nota) order by m.em desc)
                              from allana_custo_mov m), '[]'::jsonb),
    'fila', coalesce((select j from fila), '[]'::jsonb),
    'fila_dias', (select to_jsonb(c.dias) from allana_ponte_config c where c.id = 1)
  ) into v_res;
  return v_res;
end
$$;
revoke all on function public.allana_gastos() from public, anon;
grant execute on function public.allana_gastos() to authenticated;
