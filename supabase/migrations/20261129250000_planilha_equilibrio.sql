-- PLANILHA DE CLIENTES — EQUILÍBRIO DO DIA (dono 29/11/2026, domingo).
--   "Nenhum atendente pode ficar sobrecarregado, todos têm que ter a mesma quantia... muitas vezes os 25% da Juliana
--   acabou fechando mais que os outros. E a gente tem que balancear isso... Se tu vê que o Matheus tá com menos cliente
--   e uma da Juliana fechou... aí passa pro Matheus, passa pra Isadora, para igualar e para que no final do dia a gente
--   consiga ter as mesmas quantidades de clientes atendidos."
-- A ENTRADA continua 25% para cada (bot_rotear_consultor não muda: de sexta 18h a domingo de manhã, 89 leads para cada).
-- O que muda é a SAÍDA da Iris: quando ela TERMINA um cliente (ele entra na planilha), o relógio da planilha (a cada
-- 2 min) confere quantos clientes cada atendente do rodízio já tem no "Do dia" (a Iris terminou + a equipe assumiu, pelo
-- dono de agora, como a tela conta). Se a dona do cliente está 2 ou mais acima de quem tem menos, ele passa para quem
-- tem menos (empate: quem recebeu cliente há mais tempo). Senão, fica com ela.
--   • Passar = o caminho do botão Transferir: contatos.responsavel_id (o gatilho leva para a conversa aberta, o card
--     aberto do Kanban, a ficha em rascunho, a cobrança ativa e a agenda antiga) + a linha da planilha (é dela que a
--     ligação marcada pela Iris tira a agenda) + os avisos desse cliente que tinham ido para a dona antiga (o aviso
--     "A Iris atendeu completo…" e o sino) vão para a nova, como não vistos. Sem aviso nenhum, a nova recebe o da Iris.
--   • Dono 29/11: "se eu não assumir o cliente, já pode passar... porque não é cliente de ninguém ainda, é da Iris".
--     NUNCA passa (fica com a dona e conta no total dela): assumido pela equipe; alguém da equipe falou com ele nos
--     últimos 7 dias (pelo painel ou pelo celular; conversa antiga não segura); ligação marcada pela Iris (já está na
--     agenda da dona e o aviso do Theo no grupo disse o nome dela) ou agendamento; algo escrito na linha da planilha por
--     alguém da equipe; já esteve na planilha antes; card ganho ou fechado no administrativo; conversa aberta com outra
--     pessoa; dona fora do rodízio.
--   • Só quem acabou de entrar (até 30 min): o relógio atrasado não mexe em cliente antigo.
--   • A Iris não diz o nome da atendente ao cliente ("um dos nossos atendentes vai te ligar"): a troca não aparece para ele.
--   • Liga/desliga: planilha_equilibrio_config.ativo. Cada decisão (ficou / passou / pulou e por quê) fica em
--     planilha_equilibrio_log. planilha_equilibrio_acertar_dia(org, dia) iguala um dia que já começou torto, só com o
--     que pode passar (rodar só com o "sim" do dono).
-- Desfazer: supabase/ops/planilha_equilibrio_desfazer.sql
set local lock_timeout = '5s';

-- 1) a configuração e o registro de cada decisão --------------------------------------------------------------------
create table if not exists public.planilha_equilibrio_config (
  organizacao_id uuid primary key,
  ativo boolean not null default false,                                 -- o "sim" do dono liga
  atendentes uuid[] not null,                                           -- o rodízio (os 4 de bot_rotear_consultor)
  folga integer not null default 1 check (folga between 0 and 5),       -- passa quando a dona está folga+1 acima do menor
  janela_min integer not null default 30 check (janela_min between 5 and 240),   -- só quem entrou há até N minutos
  atualizado_em timestamptz not null default now()
);
insert into public.planilha_equilibrio_config (organizacao_id, ativo, atendentes)
values ('de300000-0000-4000-8000-000000000001', false,
        array['d7e59652-d3eb-4d7d-8830-7fc780701a8e',    -- Juliana
              '4ac197b4-9600-4756-81aa-1ac29280df09',    -- Matheus
              'a31b5fcb-d378-4490-83fe-a47a7c1ee847',    -- Giovana
              '94f9343a-0a9f-4b4f-9bd3-804f5483170c']::uuid[])   -- Isadora
on conflict (organizacao_id) do nothing;

create table if not exists public.planilha_equilibrio_log (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null,
  linha_id uuid not null,
  contato_id uuid not null,
  dia date not null,
  origem text not null check (origem in ('relogio', 'acerto')),
  decisao text not null check (decisao in ('ficou', 'passou', 'pulou')),
  motivo text,
  de_atendente uuid,
  para_atendente uuid,
  contagem jsonb,                                                        -- quantos cada uma tinha no Do dia, antes
  em timestamptz not null default now()
);
-- o relógio decide UMA vez por linha (na entrada)
create unique index if not exists planilha_equilibrio_log_relogio on public.planilha_equilibrio_log (linha_id) where origem = 'relogio';
create index if not exists planilha_equilibrio_log_dia on public.planilha_equilibrio_log (organizacao_id, dia);

alter table public.planilha_equilibrio_config enable row level security;
alter table public.planilha_equilibrio_log enable row level security;
revoke all on table public.planilha_equilibrio_config from public, anon, authenticated;
revoke all on table public.planilha_equilibrio_log from public, anon, authenticated;
grant select, insert, update, delete on table public.planilha_equilibrio_config to service_role;
grant select, insert, update, delete on table public.planilha_equilibrio_log to service_role;

-- 2) quantos clientes cada atendente tem no "Do dia" (como a tela conta: a Iris terminou + a equipe assumiu, pelo dono
--    de agora — o da Fila quando o relógio dela está vivo, senão o responsável do cliente) -------------------------------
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

-- 3) o que segura o cliente com a dona (null = pode passar) ----------------------------------------------------------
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

-- 4) passar o cliente para a nova dona (devolve a dona antiga; null = não mexeu) -------------------------------------
create or replace function public.planilha_equilibrio_mover(p_linha uuid, p_novo uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
set lock_timeout = '2s'
as $$
declare
  v_org uuid;
  v_contato uuid;
  v_conversa uuid;
  v_passou timestamptz;
  v_antigo uuid;
  v_nome text;
  v_desde timestamptz;
  v_avisos integer := 0;
begin
  select l.organizacao_id, l.contato_id, l.conversa_id, l.passou_em into v_org, v_contato, v_conversa, v_passou
    from public.planilha_dia_linhas l where l.id = p_linha
   for update;
  if v_contato is null or p_novo is null then return null; end if;
  select ct.responsavel_id, coalesce(nullif(btrim(ct.nome), ''), ct.telefone) into v_antigo, v_nome
    from public.contatos ct where ct.id = v_contato
   for update;
  if v_antigo is null or v_antigo = p_novo then return null; end if;
  -- o caminho do Transferir: o gatilho trg_sync_responsavel_cliente leva para conversa / Kanban / ficha / cobrança / agenda
  update public.contatos set responsavel_id = p_novo where id = v_contato;
  update public.planilha_dia_linhas set atendente_id = p_novo where id = p_linha;
  update public.planilha_dia_passagens set atendente_id = p_novo where linha_id = p_linha;
  update public.fila_iris_estado set dono_id = p_novo where contato_id = v_contato and dono_id is distinct from p_novo;
  -- os avisos deste cliente, desta vez que a Iris terminou, vão para a nova dona (não vistos)
  v_desde := coalesce(v_passou, now()) - interval '1 hour';
  update public.fila_iris_avisos set usuario_id = p_novo, visto_em = null
   where contato_id = v_contato and usuario_id = v_antigo and criado_em >= v_desde;
  get diagnostics v_avisos = row_count;
  if v_avisos = 0 then
    -- nenhum aviso tinha saído: a nova dona recebe o da Iris ("A Iris atendeu completo… Falta você fechar.")
    insert into public.fila_iris_avisos (organizacao_id, usuario_id, contato_id, conversa_id, categoria, nome, passou_em)
    values (v_org, p_novo, v_contato, v_conversa, 'quente', v_nome, coalesce(v_passou, now()));
  end if;
  update public.notificacoes n set usuario_id = p_novo, lida_em = null
   where n.organizacao_id = v_org and n.usuario_id = v_antigo and n.criado_em >= v_desde
     and n.rota in (select '/whatsapp?conversa=' || cv.id::text from public.conversas cv where cv.contato_id = v_contato);
  return v_antigo;
end;
$$;

-- 5) o relógio: cada cliente que a Iris acabou de terminar (1ª vez na planilha) fica ou passa -------------------------
create or replace function public.planilha_equilibrio_tick()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cfg record;
  r record;
  v_atd uuid[];
  v_motivo text;
  v_dono uuid;
  v_min integer;
  v_dela integer;
  v_cont jsonb;
  v_novo uuid;
  v_n integer := 0;
begin
  for cfg in select c.* from public.planilha_equilibrio_config c where c.ativo loop
    select array_agg(t.a order by t.i) into v_atd
      from unnest(cfg.atendentes) with ordinality as t(a, i)
     where exists (select 1 from public.organizacao_usuarios ou
                    where ou.organizacao_id = cfg.organizacao_id and ou.usuario_id = t.a and ou.status = 'ativo');
    continue when coalesce(array_length(v_atd, 1), 0) < 2;
    perform pg_advisory_xact_lock(hashtext('planilha_equilibrio:' || cfg.organizacao_id::text));
    for r in
      select l.id, l.contato_id, l.dia, p.passou_em
        from public.planilha_dia_passagens p
        join public.planilha_dia_linhas l on l.id = p.linha_id
       where p.organizacao_id = cfg.organizacao_id
         and p.fonte = 'terminou'
         and p.criado_em >= now() - make_interval(mins => cfg.janela_min)
         and p.passou_em >= now() - make_interval(mins => cfg.janela_min)
         and not exists (select 1 from public.planilha_equilibrio_log g where g.linha_id = l.id)
       order by p.passou_em
    loop
      begin
        select ct.responsavel_id into v_dono from public.contatos ct where ct.id = r.contato_id;
        select jsonb_object_agg(c.atendente_id::text, c.n), min(c.n), max(c.n) filter (where c.atendente_id = v_dono)
          into v_cont, v_min, v_dela
          from public.planilha_equilibrio_contagem(cfg.organizacao_id, r.dia, v_atd, r.id) c;
        v_motivo := public.planilha_equilibrio_impedimento(r.id, v_atd);
        if v_motivo is not null then
          insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, contagem)
          values (cfg.organizacao_id, r.id, r.contato_id, r.dia, 'relogio', 'pulou', v_motivo, v_dono, v_cont);
        elsif v_dela <= v_min + cfg.folga then
          insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, contagem)
          values (cfg.organizacao_id, r.id, r.contato_id, r.dia, 'relogio', 'ficou', 'dona_entre_as_que_tem_menos', v_dono, v_cont);
        else
          select c.atendente_id into v_novo
            from public.planilha_equilibrio_contagem(cfg.organizacao_id, r.dia, v_atd, r.id) c
           order by c.n, c.ultimo nulls first, c.ordem
           limit 1;
          if public.planilha_equilibrio_mover(r.id, v_novo) is not null then
            insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, para_atendente, contagem)
            values (cfg.organizacao_id, r.id, r.contato_id, r.dia, 'relogio', 'passou', 'equilibrio', v_dono, v_novo, v_cont);
            v_n := v_n + 1;
          else
            insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, contagem)
            values (cfg.organizacao_id, r.id, r.contato_id, r.dia, 'relogio', 'pulou', 'nao_trocou', v_dono, v_cont);
          end if;
        end if;
      exception when others then
        -- uma trava presa ou um erro num cliente não para o relógio (ele tenta de novo na próxima rodada, dentro da janela)
        raise warning 'planilha_equilibrio_tick: % (%)', sqlerrm, sqlstate;
      end;
    end loop;
  end loop;
  return v_n;
end;
$$;

-- 6) iguala um dia que já começou torto (só o que pode passar; da que tem mais para a que tem menos, o mais novo
--    primeiro) — rodar só com o "sim" do dono ------------------------------------------------------------------------
create or replace function public.planilha_equilibrio_acertar_dia(p_org uuid, p_dia date, p_max integer default 40)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cfg record;
  v_atd uuid[];
  v_antes jsonb;
  v_cont jsonb;
  v_min_atd uuid;
  v_min_n integer;
  m record;
  v_linha uuid;
  v_de uuid;
  v_n integer := 0;
begin
  select c.* into cfg from public.planilha_equilibrio_config c where c.organizacao_id = p_org;
  if cfg.organizacao_id is null then raise exception 'sem configuração'; end if;
  select array_agg(t.a order by t.i) into v_atd
    from unnest(cfg.atendentes) with ordinality as t(a, i)
   where exists (select 1 from public.organizacao_usuarios ou
                  where ou.organizacao_id = p_org and ou.usuario_id = t.a and ou.status = 'ativo');
  perform pg_advisory_xact_lock(hashtext('planilha_equilibrio:' || p_org::text));
  select jsonb_object_agg(u.nome, c.n) into v_antes
    from public.planilha_equilibrio_contagem(p_org, p_dia, v_atd, null) c join public.usuarios u on u.id = c.atendente_id;
  loop
    exit when v_n >= p_max;
    select c.atendente_id, c.n into v_min_atd, v_min_n
      from public.planilha_equilibrio_contagem(p_org, p_dia, v_atd, null) c
     order by c.n, c.ultimo nulls first, c.ordem
     limit 1;
    v_linha := null;
    for m in select c.atendente_id, c.n from public.planilha_equilibrio_contagem(p_org, p_dia, v_atd, null) c order by c.n desc, c.ordem loop
      exit when m.n <= v_min_n + cfg.folga;
      select x.id into v_linha
        from (select l.id, max(p.passou_em) as passou
                from public.planilha_dia_passagens p
                join public.planilha_dia_linhas l on l.id = p.linha_id
                join public.contatos ct on ct.id = l.contato_id
               where p.organizacao_id = p_org and p.dia = p_dia and p.fonte = 'terminou' and ct.responsavel_id = m.atendente_id
               group by l.id) x
       where public.planilha_equilibrio_impedimento(x.id, v_atd) is null
       order by x.passou desc
       limit 1;
      exit when v_linha is not null;
    end loop;
    exit when v_linha is null;
    select jsonb_object_agg(c.atendente_id::text, c.n) into v_cont
      from public.planilha_equilibrio_contagem(p_org, p_dia, v_atd, null) c;
    v_de := public.planilha_equilibrio_mover(v_linha, v_min_atd);
    exit when v_de is null;
    insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, para_atendente, contagem)
    select p_org, l.id, l.contato_id, p_dia, 'acerto', 'passou', 'equilibrio', v_de, v_min_atd, v_cont
      from public.planilha_dia_linhas l where l.id = v_linha;
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('antes', v_antes, 'passados', v_n,
    'depois', (select jsonb_object_agg(u.nome, c.n)
                 from public.planilha_equilibrio_contagem(p_org, p_dia, v_atd, null) c join public.usuarios u on u.id = c.atendente_id));
end;
$$;

-- 7) o relógio da planilha passa a equilibrar logo depois de registrar as passagens novas ------------------------------
create or replace function public.planilha_dia_tick()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ev integer;
  v_fe integer := 0;
  v_eq integer := 0;
begin
  v_ev := public.planilha_dia_eventos_tick();
  begin
    v_eq := public.planilha_equilibrio_tick();
  exception when others then
    raise warning 'planilha_equilibrio_tick: % (%)', sqlerrm, sqlstate;
  end;
  begin
    v_fe := public.planilha_dia_marcar_fechados();
  exception when others then
    raise warning 'planilha_dia_marcar_fechados: % (%)', sqlerrm, sqlstate;
  end;
  return jsonb_build_object('passagens', v_ev, 'equilibrio', v_eq, 'fechados', v_fe);
end;
$$;

revoke all on function public.planilha_equilibrio_contagem(uuid, date, uuid[], uuid) from public, anon, authenticated;
revoke all on function public.planilha_equilibrio_impedimento(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.planilha_equilibrio_mover(uuid, uuid) from public, anon, authenticated;
revoke all on function public.planilha_equilibrio_tick() from public, anon, authenticated;
revoke all on function public.planilha_equilibrio_acertar_dia(uuid, date, integer) from public, anon, authenticated;
revoke all on function public.planilha_dia_tick() from public, anon, authenticated;
grant execute on function public.planilha_equilibrio_tick() to service_role;
grant execute on function public.planilha_equilibrio_acertar_dia(uuid, date, integer) to service_role;
grant execute on function public.planilha_dia_tick() to service_role;
