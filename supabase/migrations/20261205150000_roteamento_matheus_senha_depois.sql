-- EQUILÍBRIO COM QUALIDADE — a senha que chega DEPOIS da decisão (dono 05/12/2026).
--   Diagnóstico de 04-05/12: dos 18 clientes decididos, 4 mandaram a senha do INSS de 2 a 86 min DEPOIS do relógio decidir
--   (a senha costuma ser a última coisa que o cliente manda). Eles ficaram como "sem senha" com as outras. Dono: "passa
--   pra mim... e passa alguns meus que não passaram pra elas também... uma divisão certinha pra mim ficar com mais."
-- O REVER (a cada 2 min): cliente que o relógio deu como SEM SENHA a outra atendente e que mandou a senha em até
-- rever_min (120) depois da decisão, ainda intocado, vai para o Matheus:
--   • TROCA (preferida): o Matheus devolve para essa atendente um cliente SEM SENHA dele, do mesmo dia, também intocado.
--     A contagem de todo mundo fica igual; ele troca um cliente sem senha por um com senha.
--   • Sem cliente para trocar: passa só se o Matheus pode receber (n <= menor + folga), a mesma régua do equilíbrio.
--   • INTOCADO = as travas do equilíbrio (planilha_equilibrio_impedimento), com UMA diferença: a ligação que a própria
--     Iris marcou (sem autor) não segura — ela vai junto com o cliente para a nova dona. Ligação marcada por alguém da
--     equipe continua segurando.
--   • Cada passagem fica em planilha_equilibrio_log (origem 'acerto', motivo 'senha_depois' / 'troca_sem_senha'); um
--     cliente é revisto uma vez só.
-- Rodar uma vez para os que já passaram (desde que ligou): select public.roteamento_matheus_rever(
--   (select desde from public.roteamento_matheus_config limit 1));
-- Parar só o rever: update public.roteamento_matheus_config set rever_min = 0, atualizado_em = now();
-- Desfazer: supabase/ops/roteamento_matheus_senha_depois_desfazer.sql
set local lock_timeout = '5s';

alter table public.roteamento_matheus_config
  add column if not exists rever_min integer not null default 120 check (rever_min between 0 and 1440);

-- 1) intocado? as travas do equilíbrio, mas a ligação marcada pela Iris (sem autor) não segura -------------------------
create or replace function public.roteamento_matheus_impedimento(p_linha uuid, p_atendentes uuid[])
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v text;
  v_contato uuid;
begin
  v := public.planilha_equilibrio_impedimento(p_linha, p_atendentes);
  if v is distinct from 'ligacao_ou_agendamento_marcado' then
    return v;
  end if;
  select l.contato_id into v_contato from public.planilha_dia_linhas l where l.id = p_linha;
  if exists (select 1 from public.atd_reunioes r
              where r.contato_id = v_contato and r.status = 'marcada' and r.criado_por is not null)
     or exists (select 1 from public.agendamentos a
                 where a.contato_id = v_contato and a.status in ('pendente', 'confirmado', 'remarcado')
                   and a.criado_por is not null) then
    return v;
  end if;
  -- só a Iris marcou: confere o resto das travas sem a da agenda (as que vêm depois dela no equilíbrio)
  if exists (select 1 from public.planilha_dia_linhas pl
              where pl.id = p_linha
                and (pl.situacao is not null or nullif(btrim(coalesce(pl.observacao, '')), '') is not null
                     or pl.atualizado_por is not null)) then
    return 'escrito_na_planilha';
  end if;
  if exists (select 1 from public.mensagens m
               join public.conversas cv on cv.id = m.conversa_id
               join public.planilha_dia_linhas pl on pl.id = p_linha
              where cv.contato_id = v_contato and m.direcao = 'saida' and m.origem in ('atenvo', 'telefone')
                and m.criado_em >= coalesce(pl.passou_em, now()) - interval '7 days') then
    return 'equipe_falou_com_ele_na_semana';
  end if;
  if exists (select 1 from public.oportunidades o where o.contato_id = v_contato and o.status = 'ganho')
     or exists (select 1 from public.adm_fechados a
                 join public.planilha_dia_linhas pl on pl.id = p_linha
                 join public.contatos ct on ct.id = v_contato
                where a.organizacao_id = pl.organizacao_id
                  and (a.contato_id = v_contato
                       or (nullif(regexp_replace(coalesce(a.cpf, ''), '\D', '', 'g'), '') is not null
                           and regexp_replace(coalesce(a.cpf, ''), '\D', '', 'g') = regexp_replace(coalesce(ct.cpf, ''), '\D', '', 'g'))
                       or (nullif(a.telefone_chave, '') is not null
                           and a.telefone_chave = public.planilha_dia_tel10(ct.telefone)))) then
    return 'ja_fechado';
  end if;
  if exists (select 1 from public.conversas cv join public.contatos ct on ct.id = cv.contato_id
              where cv.contato_id = v_contato and cv.status in ('aberta', 'em_atendimento', 'pendente')
                and cv.atendente_id is not null and cv.atendente_id <> ct.responsavel_id) then
    return 'conversa_com_outra_pessoa';
  end if;
  return null;
end;
$$;

-- 2) passa o cliente (o caminho do equilíbrio) e leva junto a ligação que a Iris marcou ----------------------------------
create or replace function public.roteamento_matheus_passar(p_linha uuid, p_novo uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_antigo uuid;
  v_contato uuid;
begin
  select l.contato_id into v_contato from public.planilha_dia_linhas l where l.id = p_linha;
  v_antigo := public.planilha_equilibrio_mover(p_linha, p_novo);
  if v_antigo is not null then
    -- agendamentos já vão pelo gatilho trg_sync_responsavel_cliente; as ligações da Iris (atd_reunioes) não
    update public.atd_reunioes r set responsavel_id = p_novo, atualizado_em = now()
     where r.contato_id = v_contato and r.status = 'marcada' and r.criado_por is null and r.responsavel_id = v_antigo;
  end if;
  return v_antigo;
end;
$$;

-- 3) o rever --------------------------------------------------------------------------------------------------------------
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
                            and a.motivo in ('senha_depois', 'troca_sem_senha'))
       order by g.em
    loop
      begin
        -- a senha chegou depois da decisão (e até rever_min depois dela)?
        continue when not public.roteamento_matheus_tem_senha(cfg.organizacao_id, r.contato_id,
                                                              r.em - make_interval(days => cfg.senha_dias));
        continue when public.roteamento_matheus_impedimento(r.linha_id, v_atd) is not null;
        select ct.responsavel_id into v_dono from public.contatos ct where ct.id = r.contato_id;

        -- TROCA: um cliente SEM SENHA do Matheus, do mesmo dia, intocado (o mais recente)
        select l.id as linha_id, l.contato_id into v_troca
          from public.planilha_dia_linhas l
          join public.contatos ct on ct.id = l.contato_id
          join public.planilha_equilibrio_log g on g.linha_id = l.id and g.origem = 'relogio'
         where l.organizacao_id = cfg.organizacao_id and l.dia = r.dia
           and ct.responsavel_id = cfg.destino
           and not public.roteamento_matheus_tem_senha(cfg.organizacao_id, l.contato_id, g.em - make_interval(days => cfg.senha_dias))
           and not exists (select 1 from public.planilha_equilibrio_log a
                            where a.linha_id = l.id and a.origem = 'acerto'
                              and a.motivo in ('senha_depois', 'troca_sem_senha'))
           and public.roteamento_matheus_impedimento(l.id, v_atd) is null
         order by g.em desc
         limit 1;

        select jsonb_object_agg(c.atendente_id::text, c.n), min(c.n)
          into v_cont, v_min
          from public.planilha_equilibrio_contagem(cfg.organizacao_id, r.dia, v_atd, r.linha_id) c;

        if v_troca.linha_id is null and (v_cont->>cfg.destino::text)::integer > v_min + v_folga then
          continue;  -- o Matheus está à frente e não tem sem-senha para devolver: fica com quem está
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

revoke all on function public.roteamento_matheus_impedimento(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.roteamento_matheus_passar(uuid, uuid) from public, anon, authenticated;
revoke all on function public.roteamento_matheus_rever(timestamptz) from public, anon, authenticated;
grant execute on function public.roteamento_matheus_rever(timestamptz) to service_role;

-- 4) a cada 2 min, no segundo 0 (o relógio da planilha também é */2; a trava do equilíbrio não deixa os dois juntos)
select cron.schedule('roteamento-matheus-rever', '*/2 * * * *', $c$select public.roteamento_matheus_rever()$c$);
