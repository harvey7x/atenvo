-- EQUILÍBRIO COM QUALIDADE — quem quer PRESENCIAL vai para o Matheus (dono 05/12/2026).
--   "No decorrer da semana, sempre que for marcando, sempre dá prioridade pro Matheus, quem quiser presencial."
--   (Os presenciais de segunda 07/12 já marcados ficam como estão: "segunda tá bom, deixa assim mesmo".)
-- Quando a Iris marca (ou remarca) o presencial com o cliente (iris_visita_marcar), antes de gravar e de avisar o grupo,
-- o cliente vai para o Matheus se:
--   • está com outra atendente do rodízio e ainda intocado (as travas do equilíbrio; a ligação marcada pela própria Iris
--     não segura e vai junto);
--   • o Matheus está livre no horário: dia útil, dentro da janela dele, sem outro presencial dele a menos de 30 min e
--     sem ligação/agendamento dele que bata nesses 30 min. Se bate, fica com a dona (nunca encavala).
-- É PRIORIDADE: passa mesmo se ele já estiver à frente na contagem. Se ele tem um cliente fraco do mesmo dia (sem senha,
-- sem ligação, sem presencial, intocado), devolve esse para a atendente (troca — a contagem fica igual).
-- Cliente que não passou pela planilha (sem linha) também vai, se intocado (equipe não falou com ele na semana, não
-- fechou, sem conversa com outra pessoa, sem agenda marcada pela equipe); não entra na contagem do Do dia.
-- Presencial que alguém da equipe marcou (não a Iris) segura: fica com a dona.
-- Cada passagem fica em planilha_equilibrio_log (origem 'acerto', motivo 'presencial_matheus' / 'troca_sem_senha');
-- as sem linha, em roteamento_matheus_presencial_log.
-- O rever da senha (20261205150000) passa a usar a mesma troca: nunca devolve cliente do Matheus com ligação ou presencial.
-- Parar só isto: update public.roteamento_matheus_config set presencial = false, atualizado_em = now();
-- Desfazer: supabase/ops/roteamento_matheus_presencial_desfazer.sql
set local lock_timeout = '5s';

alter table public.roteamento_matheus_config
  add column if not exists presencial boolean not null default true;

-- o registro dos que passaram SEM linha na planilha (com linha, fica em planilha_equilibrio_log, que exige a linha)
create table if not exists public.roteamento_matheus_presencial_log (
  id bigserial primary key,
  organizacao_id uuid not null,
  contato_id uuid not null,
  quando timestamptz,
  de_atendente uuid,
  para_atendente uuid,
  em timestamptz not null default now()
);
alter table public.roteamento_matheus_presencial_log enable row level security;
revoke all on table public.roteamento_matheus_presencial_log from public, anon, authenticated;

-- 1) um cliente fraco do Matheus para devolver na troca: mesmo dia, sem senha, sem ligação, sem presencial, intocado ----
create or replace function public.roteamento_matheus_troca(p_org uuid, p_destino uuid, p_dia date, p_atd uuid[], p_senha_dias integer)
returns table (linha_id uuid, contato_id uuid)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select l.id, l.contato_id
    from public.planilha_dia_linhas l
    join public.contatos ct on ct.id = l.contato_id
    join public.planilha_equilibrio_log g on g.linha_id = l.id and g.origem = 'relogio'
   where l.organizacao_id = p_org and l.dia = p_dia
     and ct.responsavel_id = p_destino
     and not public.roteamento_matheus_tem_senha(p_org, l.contato_id, g.em - make_interval(days => p_senha_dias))
     and not exists (select 1 from public.atd_reunioes r where r.contato_id = l.contato_id and r.status = 'marcada')
     and not exists (select 1 from public.agendamentos a
                      where a.contato_id = l.contato_id and a.status in ('pendente', 'confirmado', 'remarcado'))
     and not exists (select 1 from public.presenciais p
                      where p.contato_id = l.contato_id and p.status = 'marcado' and p.quando >= now())
     and not exists (select 1 from public.planilha_equilibrio_log a
                      where a.linha_id = l.id and a.origem = 'acerto'
                        and a.motivo in ('senha_depois', 'troca_sem_senha', 'agendou_matheus', 'presencial_matheus'))
     and public.roteamento_matheus_impedimento(l.id, p_atd) is null
   order by g.em desc
   limit 1;
$$;

-- 2) o Matheus está livre para um presencial em p_quando? (30 min; o presencial do próprio cliente não conta) ----------
create or replace function public.roteamento_matheus_presencial_livre(p_org uuid, p_usuario uuid, p_quando timestamptz, p_contato uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_quando is not null
     and public.dia_util_sp(p_quando)
     and (p_quando at time zone 'America/Sao_Paulo')::time
         between coalesce((select j.inicio from public.agenda_janela_atendente j where j.usuario_id = p_usuario), time '09:15')
             and coalesce((select j.fim from public.agenda_janela_atendente j where j.usuario_id = p_usuario), time '16:45')
     -- outro presencial de cliente dele a menos de 30 min
     and not exists (select 1 from public.presenciais p join public.contatos ct on ct.id = p.contato_id
                      where p.organizacao_id = p_org and p.status = 'marcado' and ct.responsavel_id = p_usuario
                        and p.contato_id <> p_contato
                        and p.quando > p_quando - interval '30 minutes' and p.quando < p_quando + interval '30 minutes')
     -- ligação ou agendamento dele que bata nos 30 min do presencial
     and not exists (select 1 from public.atd_reunioes r
                      where r.organizacao_id = p_org and r.responsavel_id = p_usuario and r.status = 'marcada'
                        and r.contato_id is distinct from p_contato
                        and r.inicio < p_quando + interval '30 minutes'
                        and r.inicio + make_interval(mins => r.duracao_min) > p_quando)
     and not exists (select 1 from public.agendamentos a
                      where a.organizacao_id = p_org and a.atendente_id = p_usuario
                        and a.status in ('pendente', 'confirmado', 'remarcado')
                        and a.contato_id is distinct from p_contato
                        and a.inicio_em < p_quando + interval '30 minutes' and a.fim_em > p_quando);
$$;

-- 3) a decisão na hora de marcar o presencial (true = passou para o Matheus) -------------------------------------------
create or replace function public.roteamento_matheus_presencial(p_org uuid, p_contato uuid, p_quando timestamptz)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cfg record;
  v_atd uuid[];
  v_dono uuid;
  v_linha record;
  v_troca record;
  v_cont jsonb;
begin
  select c.* into cfg from public.roteamento_matheus_config c where c.organizacao_id = p_org and c.ativo and c.presencial;
  if cfg.organizacao_id is null then return false; end if;

  select ct.responsavel_id into v_dono from public.contatos ct where ct.id = p_contato;
  if v_dono is null or v_dono = cfg.destino then return false; end if;

  select array_agg(t.a order by t.i)
    into v_atd
    from public.planilha_equilibrio_config e
    cross join lateral unnest(e.atendentes) with ordinality as t(a, i)
   where e.organizacao_id = p_org
     and exists (select 1 from public.organizacao_usuarios ou
                  where ou.organizacao_id = p_org and ou.usuario_id = t.a and ou.status = 'ativo');
  if coalesce(array_length(v_atd, 1), 0) < 2 or not (cfg.destino = any (v_atd)) or not (v_dono = any (v_atd)) then
    return false;
  end if;

  if not public.roteamento_matheus_presencial_livre(p_org, cfg.destino, p_quando, p_contato) then return false; end if;

  perform pg_advisory_xact_lock(hashtext('planilha_equilibrio:' || p_org::text));

  -- presencial que alguém da equipe marcou para ele (não a Iris): ela está cuidando, fica com a dona
  if exists (select 1 from public.presenciais p
              where p.contato_id = p_contato and p.status = 'marcado' and p.quando >= now() and p.marcado_por is not null) then
    return false;
  end if;

  -- a linha da planilha do cliente (a mais recente)
  select l.id, l.dia into v_linha
    from public.planilha_dia_linhas l
   where l.organizacao_id = p_org and l.contato_id = p_contato
   order by l.dia desc
   limit 1;

  if v_linha.id is null then
    -- SEM LINHA (o cliente não passou pela planilha): as travas que valem sem planilha
    if exists (select 1 from public.mensagens m join public.conversas cv on cv.id = m.conversa_id
                where cv.contato_id = p_contato and m.direcao = 'saida' and m.origem in ('atenvo', 'telefone')
                  and m.criado_em >= now() - interval '7 days')                                     -- a equipe falou com ele
       or exists (select 1 from public.oportunidades o where o.contato_id = p_contato and o.status = 'ganho')   -- já fechou
       or exists (select 1 from public.adm_fechados a where a.organizacao_id = p_org and a.contato_id = p_contato)
       or exists (select 1 from public.conversas cv
                   where cv.contato_id = p_contato and cv.status in ('aberta', 'em_atendimento', 'pendente')
                     and cv.atendente_id is not null and cv.atendente_id <> v_dono)                -- com outra pessoa
       or exists (select 1 from public.atd_reunioes r
                   where r.contato_id = p_contato and r.status = 'marcada' and r.criado_por is not null)  -- agenda da equipe
       or exists (select 1 from public.agendamentos a
                   where a.contato_id = p_contato and a.status in ('pendente', 'confirmado', 'remarcado')
                     and a.criado_por is not null) then
      return false;
    end if;
    -- o caminho do Transferir: o gatilho trg_sync_responsavel_cliente leva conversa / Kanban / ficha / cobrança / agenda
    update public.contatos set responsavel_id = cfg.destino where id = p_contato;
    update public.fila_iris_estado set dono_id = cfg.destino where contato_id = p_contato and dono_id is distinct from cfg.destino;
    update public.atd_reunioes r set responsavel_id = cfg.destino, atualizado_em = now()
     where r.contato_id = p_contato and r.status = 'marcada' and r.criado_por is null and r.responsavel_id = v_dono;
    insert into public.roteamento_matheus_presencial_log (organizacao_id, contato_id, quando, de_atendente, para_atendente)
    values (p_org, p_contato, p_quando, v_dono, cfg.destino);
    return true;
  end if;

  if public.roteamento_matheus_impedimento(v_linha.id, v_atd) is not null then return false; end if;

  select * into v_troca from public.roteamento_matheus_troca(p_org, cfg.destino, v_linha.dia, v_atd, cfg.senha_dias);
  select jsonb_object_agg(c.atendente_id::text, c.n) into v_cont
    from public.planilha_equilibrio_contagem(p_org, v_linha.dia, v_atd, v_linha.id) c;

  if public.roteamento_matheus_passar(v_linha.id, cfg.destino) is null then return false; end if;
  insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, para_atendente, contagem)
  values (p_org, v_linha.id, p_contato, v_linha.dia, 'acerto', 'passou', 'presencial_matheus', v_dono, cfg.destino, v_cont);
  if v_troca.linha_id is not null and public.roteamento_matheus_passar(v_troca.linha_id, v_dono) is not null then
    insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, para_atendente, contagem)
    values (p_org, v_troca.linha_id, v_troca.contato_id, v_linha.dia, 'acerto', 'passou', 'troca_sem_senha', cfg.destino, v_dono, v_cont);
  end if;
  return true;
exception when others then
  raise warning 'roteamento_matheus_presencial: % (%)', sqlerrm, sqlstate;
  return false;  -- nunca impede a Iris de marcar
end;
$$;

-- 4) o rever da senha: a mesma troca e os novos motivos ------------------------------------------------------------------
create or replace function public.roteamento_matheus_rever(p_desde timestamptz default null)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cfg record;
  r record;
  v_atd uuid[];
  v_folga integer;
  v_desde timestamptz;
  v_dono uuid;
  v_cont jsonb;
  v_min integer;
  v_troca record;
  v_n integer := 0;
begin
  for cfg in select c.* from public.roteamento_matheus_config c where c.ativo and c.rever_min > 0 loop
    select array_agg(t.a order by t.i), max(e.folga)
      into v_atd, v_folga
      from public.planilha_equilibrio_config e
      cross join lateral unnest(e.atendentes) with ordinality as t(a, i)
     where e.organizacao_id = cfg.organizacao_id
       and exists (select 1 from public.organizacao_usuarios ou
                    where ou.organizacao_id = cfg.organizacao_id and ou.usuario_id = t.a and ou.status = 'ativo');
    continue when coalesce(array_length(v_atd, 1), 0) < 2 or not (cfg.destino = any (v_atd));
    v_folga := coalesce(v_folga, 1);
    v_desde := greatest(cfg.desde, coalesce(p_desde, now() - make_interval(mins => cfg.rever_min)));
    perform pg_advisory_xact_lock(hashtext('planilha_equilibrio:' || cfg.organizacao_id::text));

    for r in
      select g.linha_id, g.contato_id, g.dia, g.em
        from public.planilha_equilibrio_log g
        join public.contatos ct on ct.id = g.contato_id
       where g.organizacao_id = cfg.organizacao_id
         and g.origem = 'relogio'
         and g.motivo = 'sem_senha_equipe'
         and g.em >= v_desde
         and ct.responsavel_id is distinct from cfg.destino
         and not exists (select 1 from public.planilha_equilibrio_log a
                          where a.linha_id = g.linha_id and a.origem = 'acerto'
                            and a.motivo in ('senha_depois', 'troca_sem_senha', 'agendou_matheus', 'presencial_matheus'))
       order by g.em
    loop
      begin
        continue when not public.roteamento_matheus_tem_senha(cfg.organizacao_id, r.contato_id,
                                                              r.em - make_interval(days => cfg.senha_dias));
        continue when public.roteamento_matheus_impedimento(r.linha_id, v_atd) is not null;
        select ct.responsavel_id into v_dono from public.contatos ct where ct.id = r.contato_id;

        select * into v_troca from public.roteamento_matheus_troca(cfg.organizacao_id, cfg.destino, r.dia, v_atd, cfg.senha_dias);

        select jsonb_object_agg(c.atendente_id::text, c.n), min(c.n)
          into v_cont, v_min
          from public.planilha_equilibrio_contagem(cfg.organizacao_id, r.dia, v_atd, r.linha_id) c;

        if v_troca.linha_id is null and (v_cont->>cfg.destino::text)::integer > v_min + v_folga then
          continue;
        end if;

        if public.roteamento_matheus_passar(r.linha_id, cfg.destino) is not null then
          insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, para_atendente, contagem)
          values (cfg.organizacao_id, r.linha_id, r.contato_id, r.dia, 'acerto', 'passou', 'senha_depois', v_dono, cfg.destino, v_cont);
          v_n := v_n + 1;
          if v_troca.linha_id is not null
             and public.roteamento_matheus_passar(v_troca.linha_id, v_dono) is not null then
            insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, para_atendente, contagem)
            values (cfg.organizacao_id, v_troca.linha_id, v_troca.contato_id, r.dia, 'acerto', 'passou', 'troca_sem_senha', cfg.destino, v_dono, v_cont);
            v_n := v_n + 1;
          end if;
        end if;
      exception when others then
        raise warning 'roteamento_matheus_rever: % (%)', sqlerrm, sqlstate;
      end;
    end loop;
  end loop;
  return v_n;
end;
$$;

revoke all on function public.roteamento_matheus_troca(uuid, uuid, date, uuid[], integer) from public, anon, authenticated;
revoke all on function public.roteamento_matheus_presencial_livre(uuid, uuid, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.roteamento_matheus_presencial(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.roteamento_matheus_rever(timestamptz) from public, anon, authenticated;
grant execute on function public.roteamento_matheus_rever(timestamptz) to service_role;

-- 5) o gancho na Iris: logo depois de ler o nome do cliente, antes de gravar o presencial e de avisar o grupo ----------
--    Remenda o texto VIVO de iris_visita_marcar (ela não está no repositório); se o trecho mudou, para e não aplica.
do $gancho$
declare
  d text;
  v_de constant text := 'select coalesce(nullif(btrim(c.nome), ''''), c.telefone, ''Cliente'') into v_nome from public.contatos c where c.id = s.contato_id;';
  v_para text;
begin
  v_para := v_de || '
  -- 05/12 (dono): quem quer presencial vai para o Matheus, se ele está livre no horário (roteamento_matheus_presencial)
  perform public.roteamento_matheus_presencial(s.organizacao_id, s.contato_id, p_quando);';
  d := pg_get_functiondef('public.iris_visita_marcar(uuid, timestamptz, text)'::regprocedure);
  if position('roteamento_matheus_presencial' in d) > 0 then
    return;  -- já tem o gancho
  end if;
  if (length(d) - length(replace(d, v_de, ''))) / length(v_de) <> 1 then
    raise exception 'iris_visita_marcar mudou: o trecho do nome do cliente não foi achado uma vez só — conferir antes de aplicar';
  end if;
  execute replace(d, v_de, v_para);
end
$gancho$;
