-- EQUILÍBRIO COM QUALIDADE — os melhores clientes para o Matheus, sem quebrar o equilíbrio (dono 04/12/2026).
--   "O ideal é que deixe os melhores clientes para o Matheus, mas precisamos manter o equilíbrio para todo mundo receber
--   o mesmo número de clientes... os que não passarem a senha vão pra outra pessoa... o Matheus tem que ficar com uma
--   qualidade boa de leads, mas nem todos também, dá pra dividir caso venha muito pra mim."
-- A ENTRADA não muda (bot_rotear_consultor, rodízio de sempre). Muda a decisão do relógio da planilha quando a Iris
-- TERMINA um cliente (documentação completa → ele entra no "Do dia"). Antes: fica com a dona, salvo se ela estiver
-- folga+1 acima de quem tem menos. Agora a QUANTIDADE continua mandando, e a QUALIDADE escolhe entre quem pode receber:
--   • PODE RECEBER = quem tem no "Do dia" no máximo (menor + folga) — a mesma régua do equilíbrio (folga 1). Assim a
--     diferença entre quem tem mais e quem tem menos nunca passa de folga+1, como hoje.
--   • COM SENHA DO INSS (bom cliente) → o Matheus, se ele pode receber. Se ele já está à frente ("caso venha muito pra
--     mim"), vai para uma das outras que pode receber.
--   • SEM SENHA → uma das outras que pode receber. Só vai para o Matheus quando ele é o ÚNICO que pode receber (ficou
--     para trás): é isso que mantém todo mundo com o mesmo número.
--   • Entre as outras que podem receber: a dona atual primeiro (não troca à toa); senão quem tem menos (empate: quem
--     recebeu cliente há mais tempo, depois a ordem do rodízio).
--   • SENHA DO INSS = os 3 sinais da Fila nos últimos 30 dias (só a PRESENÇA; o valor nunca é lido): a ficha judicial
--     com a senha, o roteiro da Iris aceitou a senha (govbr_roteiro), o cliente digitou a senha na conversa
--     (fila_iris_senha_digitada).
--   • A conta (comprovante) no nome do cliente não entra: a Iris só registra que o comprovante chegou, não de quem é.
--   • As travas do equilíbrio continuam (planilha_equilibrio_impedimento): assumido pela equipe, Remarketing/pós-venda,
--     já esteve na planilha, ligação ou agendamento marcado, algo escrito na planilha, equipe falou com ele na semana,
--     já fechado, conversa aberta com outra pessoa, dona fora do rodízio → fica com a dona e conta no total dela.
--   • Passar = planilha_equilibrio_mover (o caminho do Transferir + a linha da planilha + a Fila + os avisos da Iris).
--   • Cada decisão fica em planilha_equilibrio_log (origem 'relogio'), com o motivo (senha_matheus, senha_dividido,
--     sem_senha_equipe, sem_senha_matheus_atras) e a contagem de antes; o equilíbrio antigo vê a decisão e não mexe.
--   • Só DAQUI PRA FRENTE: só cliente que terminou depois de ligar (roteamento_matheus_config.desde) e há até janela_min.
-- A CHAVE NASCE DESLIGADA (com ela desligada, o equilíbrio antigo segue sozinho como hoje). Ligar a partir de agora:
--   update public.roteamento_matheus_config set ativo = true, desde = now(), atualizado_em = now();
-- Desligar sem desfazer (volta o equilíbrio antigo): update public.roteamento_matheus_config set ativo = false, atualizado_em = now();
-- NÃO rodar planilha_equilibrio_acertar_dia com isto ligado: ele iguala sem olhar a senha.
-- Desfazer tudo: supabase/ops/roteamento_matheus_desfazer.sql
set local lock_timeout = '5s';

-- 0) trava: planilha_dia_tick é a de 29/11 (20261129250000); se mudou no banco, conferir antes de aplicar -------------
do $trava$
declare v text;
begin
  select md5(prosrc) into v from pg_proc where oid = 'public.planilha_dia_tick()'::regprocedure;
  if v is distinct from '5fad4339a1bcb4bf1bb54f237fc80ae2' then
    raise exception 'planilha_dia_tick mudou depois de 29/11 (md5 %): confira antes de aplicar', v;
  end if;
end
$trava$;

-- 1) a configuração ---------------------------------------------------------------------------------------------------
create table if not exists public.roteamento_matheus_config (
  organizacao_id uuid primary key,
  ativo boolean not null default false,                                  -- o "sim" do dono liga
  destino uuid not null,                                                 -- quem fica com os clientes com senha
  desde timestamptz not null default now(),                              -- só clientes que terminaram a partir daqui
  janela_min integer not null default 30 check (janela_min between 5 and 240),
  senha_dias integer not null default 30 check (senha_dias between 1 and 365),   -- senha passada nos últimos N dias
  atualizado_em timestamptz not null default now()
);
insert into public.roteamento_matheus_config (organizacao_id, ativo, destino)
values ('de300000-0000-4000-8000-000000000001', false, '4ac197b4-9600-4756-81aa-1ac29280df09')   -- Matheus
on conflict (organizacao_id) do nothing;

alter table public.roteamento_matheus_config enable row level security;
revoke all on table public.roteamento_matheus_config from public, anon, authenticated;
grant select, insert, update, delete on table public.roteamento_matheus_config to service_role;

-- 2) o cliente passou a senha do INSS desde p_desde? (só a presença, pelos 3 sinais da Fila) ---------------------------
create or replace function public.roteamento_matheus_tem_senha(p_org uuid, p_contato uuid, p_desde timestamptz)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.fichas_judiciais f
                  where f.organizacao_id = p_org and f.contato_id = p_contato and f.criado_em >= p_desde
                    and not exists (select 1 from public.fichas_judiciais f2 where f2.ficha_anterior_id = f.id)
                    and length(btrim(f.senha_inss)) >= 4
                    and btrim(f.senha_inss) !~* '^(n[aã]o|n[aã]o tem|sem|sem senha|nenhuma?|-+|x+|[.]+|0+)$')
      or exists (select 1 from public.ia_eventos ev join public.conversas cv on cv.id = ev.conversa_id
                  where ev.organizacao_id = p_org and cv.contato_id = p_contato and ev.criado_em >= p_desde
                    and ev.tipo = 'govbr_roteiro'
                    and ev.detalhe->>'saida' in ('senha_aceita', 'senha_aceita_pos_handoff', 'credencial_repetida'))
      or exists (select 1 from public.fila_iris_senha_digitada sd
                  where sd.organizacao_id = p_org and sd.contato_id = p_contato and sd.ultimo_em >= p_desde);
$$;

-- 3) o relógio: cada cliente que a Iris acabou de terminar (1ª vez na planilha) vai para quem pode receber, pela senha --
create or replace function public.roteamento_matheus_tick()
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
  v_motivo text;
  v_senha boolean;
  v_cont jsonb;
  v_min integer;
  v_mat_pode boolean;
  v_novo uuid;
  v_n integer := 0;
begin
  for cfg in select c.* from public.roteamento_matheus_config c where c.ativo loop
    -- o rodízio do equilíbrio (só os ativos na org), com o destino dentro
    select array_agg(t.a order by t.i), max(e.folga)
      into v_atd, v_folga
      from public.planilha_equilibrio_config e
      cross join lateral unnest(e.atendentes) with ordinality as t(a, i)
     where e.organizacao_id = cfg.organizacao_id
       and exists (select 1 from public.organizacao_usuarios ou
                    where ou.organizacao_id = cfg.organizacao_id and ou.usuario_id = t.a and ou.status = 'ativo');
    continue when coalesce(array_length(v_atd, 1), 0) < 2 or not (cfg.destino = any (v_atd));
    v_folga := coalesce(v_folga, 1);
    v_desde := greatest(cfg.desde, now() - make_interval(mins => cfg.janela_min));
    -- a mesma trava do equilíbrio: os dois nunca decidem o mesmo cliente ao mesmo tempo
    perform pg_advisory_xact_lock(hashtext('planilha_equilibrio:' || cfg.organizacao_id::text));
    for r in
      select l.id, l.contato_id, l.dia, p.passou_em
        from public.planilha_dia_passagens p
        join public.planilha_dia_linhas l on l.id = p.linha_id
       where p.organizacao_id = cfg.organizacao_id
         and p.fonte = 'terminou'
         and p.criado_em >= v_desde
         and p.passou_em >= v_desde
         and not exists (select 1 from public.planilha_equilibrio_log g where g.linha_id = l.id)
       order by p.passou_em
    loop
      begin
        select ct.responsavel_id into v_dono from public.contatos ct where ct.id = r.contato_id;
        -- a contagem do "Do dia" sem este cliente (como o equilíbrio conta)
        select jsonb_object_agg(c.atendente_id::text, c.n), min(c.n)
          into v_cont, v_min
          from public.planilha_equilibrio_contagem(cfg.organizacao_id, r.dia, v_atd, r.id) c;

        v_motivo := public.planilha_equilibrio_impedimento(r.id, v_atd);
        if v_motivo is not null then
          insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, contagem)
          values (cfg.organizacao_id, r.id, r.contato_id, r.dia, 'relogio', 'pulou', v_motivo, v_dono, v_cont);
          continue;
        end if;

        v_senha := public.roteamento_matheus_tem_senha(cfg.organizacao_id, r.contato_id,
                                                       coalesce(r.passou_em, now()) - make_interval(days => cfg.senha_dias));
        v_mat_pode := (v_cont->>cfg.destino::text)::integer <= v_min + v_folga;

        if v_senha and v_mat_pode then
          v_novo := cfg.destino;
          v_motivo := 'senha_matheus';
        else
          -- uma das outras que pode receber: a dona atual primeiro, senão quem tem menos
          select c.atendente_id into v_novo
            from public.planilha_equilibrio_contagem(cfg.organizacao_id, r.dia, v_atd, r.id) c
           where c.atendente_id <> cfg.destino and c.n <= v_min + v_folga
           order by coalesce(c.atendente_id = v_dono, false) desc, c.n, c.ultimo nulls first, c.ordem
           limit 1;
          v_motivo := case when v_senha then 'senha_dividido' else 'sem_senha_equipe' end;
          if v_novo is null then
            -- só o Matheus pode receber (ficou para trás): ele recebe para manter todo mundo igual
            v_novo := cfg.destino;
            v_motivo := case when v_senha then 'senha_matheus' else 'sem_senha_matheus_atras' end;
          end if;
        end if;

        if v_novo = v_dono then
          insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, contagem)
          values (cfg.organizacao_id, r.id, r.contato_id, r.dia, 'relogio', 'ficou', v_motivo, v_dono, v_cont);
        elsif public.planilha_equilibrio_mover(r.id, v_novo) is not null then
          insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, para_atendente, contagem)
          values (cfg.organizacao_id, r.id, r.contato_id, r.dia, 'relogio', 'passou', v_motivo, v_dono, v_novo, v_cont);
          v_n := v_n + 1;
        else
          insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, contagem)
          values (cfg.organizacao_id, r.id, r.contato_id, r.dia, 'relogio', 'pulou', 'nao_trocou', v_dono, v_cont);
        end if;
      exception when others then
        -- um cliente com problema não para o relógio (tenta de novo na próxima rodada, dentro da janela)
        raise warning 'roteamento_matheus_tick: % (%)', sqlerrm, sqlstate;
      end;
    end loop;
  end loop;
  return v_n;
end;
$$;

-- 4) o relógio da planilha: a decisão com qualidade roda logo antes do equilíbrio antigo -------------------------------
create or replace function public.planilha_dia_tick()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ev integer;
  v_fe integer := 0;
  v_rm integer := 0;
  v_eq integer := 0;
begin
  v_ev := public.planilha_dia_eventos_tick();
  begin
    v_rm := public.roteamento_matheus_tick();
  exception when others then
    raise warning 'roteamento_matheus_tick: % (%)', sqlerrm, sqlstate;
  end;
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
  return jsonb_build_object('passagens', v_ev, 'qualidade', v_rm, 'equilibrio', v_eq, 'fechados', v_fe);
end;
$$;

revoke all on function public.roteamento_matheus_tem_senha(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.roteamento_matheus_tick() from public, anon, authenticated;
revoke all on function public.planilha_dia_tick() from public, anon, authenticated;
grant execute on function public.roteamento_matheus_tick() to service_role;
grant execute on function public.planilha_dia_tick() to service_role;
