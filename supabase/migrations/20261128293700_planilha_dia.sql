-- PLANILHA DE CLIENTES (dono 28/11/2026): a Fila da Iris vira uma planilha simples, uma por atendente, dentro do Atenvo
-- (aba "Planilha de clientes" da Fila da Iris). ATENÇÃO: NÃO é a public.planilha_clientes (planilha CONTROLE ADM).
--   "Seria os leads que a Iris passou pra gente": entra sozinho cada cliente de public.fila_iris_avisos (a mesma passagem
--   do cartão "A Iris passou para você"), uma linha por cliente.
--   O dia da planilha é DIA ÚTIL (seg–sex, fora dos feriados de dash_v5s_feriados, o calendário do Dashboard):
--   a passagem gravada até 17:59 de um dia útil fica nesse dia; das 18:00 em diante, no fim de semana e no feriado, vai
--   para o próximo dia útil ("quando cortar sexta às 6 horas... segunda chega os clientes de sexta de noite, sábado e
--   domingo").
--   A equipe preenche: horário agendado para ligar, mensagem ou ligação, situação (Pendente / Só falta assinar /
--   Fechado / Não deu para fechar) e observações. Sem CPF ("pode remover o CPF dos clientes").
--   "Para resolver": a linha de um dia anterior que ainda está aberta (sem situação, Pendente ou Só falta assinar)
--   enquanto o cliente tem um card aberto no Kanban — fica até ser marcada Fechado ou Não deu para fechar, ou até o card
--   ser fechado (sem prazo de dias: a Fila tirava e punha o cliente sozinha, conforme as mensagens, e a linha sumia no
--   meio do atendimento). Quem é resolvido hoje continua à vista hoje, com a cor.
--   A linha segue o DONO ATUAL do cliente (como a Fila): se o administrador passa o cliente para outra atendente, a
--   linha vai junto, com o que já foi escrito ("o restante só poderá ver os seus clientes"). Cliente sem dono nenhum:
--   só o administrador vê.
--   Cada passagem fica registrada (planilha_dia_passagens): a planilha de um dia é uma foto que não perde quem a Iris
--   repassou depois.
-- Cuidados:
--   • só LÊ public.fila_iris_avisos; o gatilho nunca derruba o relógio da Fila (lock_timeout curto + erro vira aviso no
--     log) e a conciliação de 10 em 10 min põe na planilha qualquer passagem que tenha ficado de fora;
--   • depende de fila_iris_config.ativo e de fila_iris_config.usuarios (o mesmo acesso da Fila): NÃO desligar a Fila
--     enquanto a planilha estiver em uso;
--   • o calendário de feriados (dash_v5s_feriados) vai até 2027: acrescentar 2028 antes do fim de 2027 (aqui e no
--     FERIADOS de src/v2/lib/bomDia.ts);
--   • aplicar antes das 18:00 de um dia útil ou no fim de semana (o começo pega a planilha aberta e a do dia útil
--     anterior).
-- Desfazer: supabase/ops/planilha_dia_desfazer.sql
set local lock_timeout = '5s';

-- 1) o calendário (interno: só as funções da planilha usam) -------------------------------------------------------
create or replace function public.planilha_dia_util(p_dia date)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select extract(isodow from p_dia) between 1 and 5 and not (p_dia = any (public.dash_v5s_feriados()));
$$;

-- n dias úteis para a frente (n > 0) ou para trás (n < 0)
create or replace function public.planilha_dia_passo(p_dia date, p_passo integer)
returns date
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_dia date := p_dia;
  v_falta integer := abs(coalesce(p_passo, 0));
  v_dir integer := case when coalesce(p_passo, 0) < 0 then -1 else 1 end;
  v_volta integer := 0;
begin
  while v_falta > 0 and v_volta < 400 loop
    v_dia := v_dia + v_dir;
    v_volta := v_volta + 1;
    if public.planilha_dia_util(v_dia) then
      v_falta := v_falta - 1;
    end if;
  end loop;
  return v_dia;
end;
$$;

-- o dia útil da planilha de um instante: até 17:59 de um dia útil = esse dia; 18:00 em diante, fim de semana e feriado
-- = o próximo dia útil
create or replace function public.planilha_dia_de(p_quando timestamptz)
returns date
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_dia date := (p_quando at time zone 'America/Sao_Paulo')::date
                + case when (p_quando at time zone 'America/Sao_Paulo')::time >= time '18:00' then 1 else 0 end;
begin
  if not public.planilha_dia_util(v_dia) then
    v_dia := public.planilha_dia_passo(v_dia, 1);
  end if;
  return v_dia;
end;
$$;

-- a janela [ini, fim) da planilha do dia útil D: das 18:00 do dia útil anterior até as 18:00 de D (Brasília)
create or replace function public.planilha_dia_janela(p_dia date, out ini timestamptz, out fim timestamptz)
language sql
stable
set search_path = public, pg_temp
as $$
  select (public.planilha_dia_passo(p_dia, -1) + time '18:00') at time zone 'America/Sao_Paulo',
         (p_dia + time '18:00') at time zone 'America/Sao_Paulo';
$$;

-- quantos dias úteis em (p_de, p_ate]
create or replace function public.planilha_dia_uteis_entre(p_de date, p_ate date)
returns integer
language sql
stable
set search_path = public, pg_temp
as $$
  -- até 400 dias de distância (a conta é para a tela; um dia absurdo não prende o banco)
  select count(*)::integer
    from generate_series((p_de + 1)::timestamp, least(p_ate, p_de + 400)::timestamp, interval '1 day') g(d)
   where p_ate > p_de and public.planilha_dia_util(g.d::date);
$$;

-- 2) as linhas e as passagens --------------------------------------------------------------------------------------
create table if not exists public.planilha_dia_linhas (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null,
  atendente_id uuid not null,     -- quem recebeu a última passagem (a tela mostra o dono ATUAL do cliente)
  contato_id uuid not null,
  conversa_id uuid,
  dia date not null,              -- o dia útil da última passagem
  primeiro_dia date not null,     -- o dia útil em que a linha nasceu ("Desde")
  aviso_id uuid,                  -- a última passagem (public.fila_iris_avisos.id)
  categoria text,                 -- a categoria da Fila na última passagem (quente / documentacao / sem_resposta)
  passou_em timestamptz,
  passagens integer not null default 1,
  ligar_em timestamptz,           -- "horário agendado para ligar"
  contato_tipo text check (contato_tipo in ('mensagem', 'ligacao')),
  situacao text check (situacao in ('pendente', 'falta_assinar', 'fechado', 'nao_deu')),
  observacao text check (char_length(observacao) <= 2000),
  resolvido_em timestamptz,       -- quando virou Fechado ou Não deu para fechar
  origem text not null default 'iris' check (origem in ('iris', 'fila')),  -- 'fila' = veio da Fila antiga (dono 28/11)
  senha boolean not null default false,  -- o cliente tem a senha do INSS no sistema (SÓ a presença; nunca o valor)
  ordem_em timestamptz,                  -- para ordenar quem veio da Fila: a última mensagem do cliente na importação
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);
create index if not exists planilha_dia_linhas_dia_idx on public.planilha_dia_linhas (organizacao_id, dia);
create index if not exists planilha_dia_linhas_contato_idx on public.planilha_dia_linhas (organizacao_id, contato_id, dia desc);

-- cada passagem da Iris, no dia da planilha em que caiu (a foto de cada dia)
create table if not exists public.planilha_dia_passagens (
  id uuid primary key default gen_random_uuid(),
  linha_id uuid not null references public.planilha_dia_linhas (id) on delete cascade,
  organizacao_id uuid not null,
  dia date not null,
  aviso_id uuid not null unique,  -- public.fila_iris_avisos.id: cada passagem entra uma vez só
  atendente_id uuid not null,
  categoria text,
  passou_em timestamptz,
  criado_em timestamptz not null default now()
);
create index if not exists planilha_dia_passagens_linha_idx on public.planilha_dia_passagens (linha_id, dia);
create index if not exists planilha_dia_passagens_dia_idx on public.planilha_dia_passagens (organizacao_id, dia);

-- só pelas funções abaixo (RLS ligado, sem política); o envio das 18:30 lê com a chave de serviço
alter table public.planilha_dia_linhas enable row level security;
alter table public.planilha_dia_passagens enable row level security;
revoke all on table public.planilha_dia_linhas from public, anon, authenticated;
revoke all on table public.planilha_dia_passagens from public, anon, authenticated;
grant select, insert, update, delete on table public.planilha_dia_linhas to service_role;
grant select, insert, update, delete on table public.planilha_dia_passagens to service_role;

-- 3) a entrada automática -----------------------------------------------------------------------------------------
-- registra UMA passagem, com UMA linha por cliente:
--   a) a linha do cliente neste dia (qualquer situação) conta a passagem (e fica com os dados da passagem mais nova);
--   b) senão, a linha ainda ABERTA do cliente (sem situação, Pendente ou Só falta assinar), de qualquer dia antes, vem
--      para o dia novo com o que já foi escrito;
--   c) senão, se o cliente tem uma linha de um dia DEPOIS deste (uma passagem antiga que chegou atrasada, pela
--      conciliação), a passagem fica registrada nela, sem mexer no dia nem no que foi escrito;
--   d) senão, linha nova.
-- lock_timeout curto: uma trava presa nunca segura o relógio da Fila (a conciliação tenta de novo depois).
create or replace function public.planilha_dia_registrar(p_av public.fila_iris_avisos)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
set lock_timeout = '2s'
as $$
declare
  v_dia date := public.planilha_dia_de(p_av.criado_em);
  v_id uuid;
  v_dia_linha date;
  v_passou timestamptz;
begin
  if p_av.id is null or exists (select 1 from public.planilha_dia_passagens p where p.aviso_id = p_av.id) then
    return null;
  end if;
  -- a) a linha do cliente neste dia
  select l.id, l.dia, l.passou_em into v_id, v_dia_linha, v_passou
    from public.planilha_dia_linhas l
   where l.organizacao_id = p_av.organizacao_id and l.contato_id = p_av.contato_id and l.dia = v_dia
   order by l.criado_em desc
   limit 1
   for update;
  -- b) a linha ainda aberta de um dia antes (quem veio da Fila antiga também: a passagem acha o que foi escrito)
  if v_id is null then
    select l.id, l.dia, l.passou_em into v_id, v_dia_linha, v_passou
      from public.planilha_dia_linhas l
     where l.organizacao_id = p_av.organizacao_id
       and l.contato_id = p_av.contato_id
       and (l.situacao is null or l.situacao in ('pendente', 'falta_assinar'))
       and l.dia < v_dia
     order by l.dia desc, l.criado_em desc
     limit 1
     for update;
  end if;
  -- c) a passagem atrasada: a linha de um dia depois
  if v_id is null then
    select l.id, l.dia, l.passou_em into v_id, v_dia_linha, v_passou
      from public.planilha_dia_linhas l
     where l.organizacao_id = p_av.organizacao_id and l.contato_id = p_av.contato_id and l.dia > v_dia
     order by l.dia, l.criado_em desc
     limit 1
     for update;
  end if;
  if v_id is null then
    insert into public.planilha_dia_linhas (organizacao_id, atendente_id, contato_id, conversa_id, dia, primeiro_dia,
                                            aviso_id, categoria, passou_em)
    values (p_av.organizacao_id, p_av.usuario_id, p_av.contato_id, p_av.conversa_id, v_dia, v_dia,
            p_av.id, p_av.categoria, p_av.passou_em)
    returning id into v_id;
  elsif v_dia_linha > v_dia then
    update public.planilha_dia_linhas l
       set passagens = l.passagens + 1,
           primeiro_dia = least(l.primeiro_dia, v_dia)
     where l.id = v_id;
  elsif v_dia_linha = v_dia and v_passou is not null and p_av.passou_em < v_passou then
    -- do mesmo dia, mas mais velha que a que a linha já mostra: só conta
    update public.planilha_dia_linhas l set passagens = l.passagens + 1 where l.id = v_id;
  else
    update public.planilha_dia_linhas l
       set dia = v_dia,
           atendente_id = p_av.usuario_id,
           aviso_id = p_av.id,
           categoria = p_av.categoria,
           passou_em = p_av.passou_em,
           conversa_id = coalesce(p_av.conversa_id, l.conversa_id),
           passagens = l.passagens + 1,
           origem = 'iris'   -- a Iris passou (quem veio da Fila antiga passa a mostrar a passagem)
     where l.id = v_id;
  end if;
  insert into public.planilha_dia_passagens (linha_id, organizacao_id, dia, aviso_id, atendente_id, categoria, passou_em)
  values (v_id, p_av.organizacao_id, v_dia, p_av.id, p_av.usuario_id, p_av.categoria, p_av.passou_em)
  on conflict (aviso_id) do nothing;
  return v_id;
end;
$$;

create or replace function public.planilha_dia_receber()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    perform public.planilha_dia_registrar(new);
  exception when others then
    raise warning 'planilha_dia_receber: % (%)', sqlerrm, sqlstate;
  end;
  return null;
end;
$$;

create or replace trigger trg_planilha_dia_receber
  after insert on public.fila_iris_avisos
  for each row execute function public.planilha_dia_receber();

-- a rede de segurança: toda passagem desde a janela do dia útil anterior que ainda não entrou
create or replace function public.planilha_dia_conciliar()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_av public.fila_iris_avisos;
  v_n integer := 0;
  v_ini timestamptz := (select j.ini from public.planilha_dia_janela(public.planilha_dia_passo(public.planilha_dia_de(now()), -1)) j);
begin
  for v_av in
    select a.* from public.fila_iris_avisos a
     where a.criado_em >= v_ini
       and not exists (select 1 from public.planilha_dia_passagens p where p.aviso_id = a.id)
     order by a.criado_em
  loop
    begin
      if public.planilha_dia_registrar(v_av) is not null then
        v_n := v_n + 1;
      end if;
    exception when others then
      raise warning 'planilha_dia_conciliar: % (%)', sqlerrm, sqlstate;
    end;
  end loop;
  return v_n;
end;
$$;

-- 4) o começo: todas as passagens da planilha aberta agora e da planilha do dia útil anterior — a MESMA janela da
--    conciliação, para ela não achar nada "de fora" depois (e não criar linha repetida). Quem já resolveu o caso não
--    fica em "Para resolver": a regra pede o card aberto no Kanban. Os dias mais antigos não entram como passagem.
do $$
declare
  v_av public.fila_iris_avisos;
begin
  for v_av in
    select a.* from public.fila_iris_avisos a
     where a.criado_em >= (select j.ini from public.planilha_dia_janela(public.planilha_dia_passo(public.planilha_dia_de(now()), -1)) j)
     order by a.criado_em
  loop
    perform public.planilha_dia_registrar(v_av);
  end loop;
end;
$$;

-- 4b) a Fila sai de cena (dono 28/11: "pode remover aquela fila da íris ali, a gente não vai mais usar, e coloca todos os
--     clientes como... para resolver"): todo cliente que está na Fila agora e ainda não tem linha entra em "Para
--     resolver", com origem 'fila', no dia útil anterior. A segunda já abre com todos para atender. Eles ficam até serem
--     marcados Fechado ou Não deu para fechar, ou até o card fechar no Kanban. Vão junto, da Fila: a PRESENÇA da senha
--     do INSS (a regra de 19/11: quem passou a senha fica no topo da Prioridade; nunca o valor) e a última mensagem do
--     cliente, para a ordem. Quando a Iris passar um deles, a linha vem para o dia com o que já foi escrito.
--     A Fila é montada UMA vez (tabela temporária, some no fim da transação).
create temp table planilha_dia_base_fila on commit drop as
select distinct on (bb.contato_id) bb.contato_id, coalesce(bb.senha_inss, false) as senha, bb.ult_cliente_em
  from (select distinct organizacao_id from public.fila_iris_estado) o
  cross join lateral public.fila_iris_itens_base(o.organizacao_id, null) bb
 order by bb.contato_id, bb.ult_cliente_em desc nulls last;

insert into public.planilha_dia_linhas (organizacao_id, atendente_id, contato_id, conversa_id, dia, primeiro_dia,
                                        categoria, passou_em, passagens, origem, senha, ordem_em)
select e.organizacao_id,
       e.dono_id,
       e.contato_id,
       (select c.id from public.conversas c
         where c.contato_id = e.contato_id
         order by c.ultima_interacao_em desc nulls last
         limit 1),
       public.planilha_dia_passo(public.planilha_dia_de(now()), -1),
       public.planilha_dia_passo(public.planilha_dia_de(now()), -1),
       e.categoria,
       null,
       0,
       'fila',
       coalesce(b.senha, false),
       b.ult_cliente_em
  from public.fila_iris_estado e
  left join planilha_dia_base_fila b on b.contato_id = e.contato_id
 where e.dono_id is not null
   and e.categoria in ('quente', 'documentacao', 'sem_resposta')
   and not exists (select 1 from public.planilha_dia_linhas l
                    where l.organizacao_id = e.organizacao_id and l.contato_id = e.contato_id);

-- quem já ganhou linha pelas passagens do começo (4) e está na Fila com a senha do INSS leva a mesma marca da Fila
update public.planilha_dia_linhas l
   set senha = true
  from planilha_dia_base_fila b
 where b.contato_id = l.contato_id
   and b.senha
   and not l.senha;

-- estatísticas já com as ~2.700 linhas (sem elas a primeira listagem leva o dobro do tempo)
analyze public.planilha_dia_linhas;
analyze public.planilha_dia_passagens;

-- 5) para a tela ---------------------------------------------------------------------------------------------------
-- o dia pedido (ou o aberto agora), o anterior, o seguinte e a janela
create or replace function public.planilha_dia_info(p_org uuid, p_dia date default null)
returns table (dia date, hoje date, anterior date, seguinte date, ini timestamptz, fim timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_hoje date := public.planilha_dia_de(now());
  v_dia date;
begin
  if not public.fila_iris_acesso(p_org) then
    raise exception 'sem acesso à fila' using errcode = '42501';
  end if;
  -- um dia fora do razoável (infinito, antes da planilha existir ou mais de um mês à frente) é recusado
  if p_dia is not null and (not isfinite(p_dia) or p_dia < date '2026-11-01' or p_dia > v_hoje + 31) then
    raise exception 'valor inválido' using errcode = '22023';
  end if;
  v_dia := coalesce(p_dia, v_hoje);
  if not public.planilha_dia_util(v_dia) then
    v_dia := public.planilha_dia_passo(v_dia, 1);
  end if;
  return query
  select v_dia, v_hoje, public.planilha_dia_passo(v_dia, -1), public.planilha_dia_passo(v_dia, 1), j.ini, j.fim
    from public.planilha_dia_janela(v_dia) j;
end;
$$;

-- as linhas do dia ('dia': a Iris passou o cliente nesse dia) e as de resolver ('resolver'). A atendente vê só os
-- clientes que são dela AGORA; o administrador escolhe a atendente (p_atendente) ou vê todas (null). atendente_id e
-- atendente = o dono atual (null = cliente sem dono: só o administrador recebe). Sem CPF e nunca a senha do INSS.
create or replace function public.planilha_dia_listar(p_org uuid, p_dia date default null, p_atendente uuid default null)
returns table (
  id uuid, secao text, atendente_id uuid, atendente text, contato_id uuid, conversa_id uuid, cliente text,
  telefone text, dia date, primeiro_dia date, dias_uteis integer, categoria text, categoria_agora text,
  passou_em timestamptz, passagens integer, ligar_em timestamptz, contato_tipo text, situacao text, observacao text,
  resolvido_em timestamptz, atualizado_em timestamptz, atualizado_por text, origem text, senha boolean,
  ordem_em timestamptz)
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
  -- um dia fora do razoável (infinito, antes da planilha existir ou mais de um mês à frente) é recusado
  if p_dia is not null and (not isfinite(p_dia) or p_dia < date '2026-11-01' or p_dia > public.planilha_dia_de(now()) + 31) then
    raise exception 'valor inválido' using errcode = '22023';
  end if;
  v_dia := coalesce(p_dia, public.planilha_dia_de(now()));
  v_admin := public.papel_na_org(p_org) = 'admin';
  if not public.planilha_dia_util(v_dia) then
    v_dia := public.planilha_dia_passo(v_dia, 1);
  end if;
  select j.ini into v_ini from public.planilha_dia_janela(v_dia) j;
  -- a marca "Senha do INSS" segue a mesma chave da Fila (dono 19/11). O dono vem da foto da Fila só com o relógio dela
  -- rodando: parado há mais de 5 minutos, a foto está velha e vale o responsável do cliente.
  select coalesce(c.senha_prioridade, false), coalesce(c.avisos_tick_em > now() - interval '5 minutes', false)
    into v_senha, v_vivo
    from public.fila_iris_config c where c.organizacao_id = p_org;
  v_senha := coalesce(v_senha, false);
  v_vivo := coalesce(v_vivo, false);
  return query
  with senhas as (
    -- SÓ A PRESENÇA da senha do INSS (o valor nunca sai daqui), pelas 3 pistas da Fila: a versão atual da ficha do
    -- cliente tem a senha; a Iris aceitou a senha no roteiro; o cliente digitou a senha na conversa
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
  uteis as (
    -- os dias úteis desde o primeiro dia: uma conta por dia de começo (são poucos), não uma por linha
    select d.primeiro_dia, public.planilha_dia_uteis_entre(d.primeiro_dia, v_dia) as n
      from (select distinct l.primeiro_dia from public.planilha_dia_linhas l
             where l.organizacao_id = p_org and l.primeiro_dia <= v_dia) d
  ),
  base as (
    select l.*,
           sn.em as senha_em,
           -- o dono ATUAL; sem dono nenhum = null (só o administrador vê)
           coalesce(case when v_vivo then e.dono_id end, ct.responsavel_id) as dono,
           e.categoria as cat_agora,
           ct.nome as ct_nome,
           ct.telefone as ct_telefone,
           exists (select 1 from public.planilha_dia_passagens p where p.linha_id = l.id and p.dia = v_dia) as no_dia,
           (select p.passou_em from public.planilha_dia_passagens p
             where p.linha_id = l.id and p.dia = v_dia order by p.passou_em desc nulls last limit 1) as passou_no_dia,
           (select count(*)::integer from public.planilha_dia_passagens p where p.linha_id = l.id and p.dia <= v_dia) as passagens_ate,
           -- o cliente ainda tem card aberto no Kanban (fechado = ganho, perdido ou cancelado: saiu de "Para resolver")
           exists (select 1 from public.oportunidades o
                    where o.contato_id = l.contato_id and o.organizacao_id = p_org and o.status = 'em_andamento') as card_aberto,
           -- dono 21/11 (a regra da Fila): a senha só põe no topo quem não foi fechado (card ganho ou completo no
           -- administrativo)
           (not exists (select 1 from public.oportunidades og where og.contato_id = l.contato_id and og.status = 'ganho')
            and not exists (select 1 from public.adm_fechados af
                             where af.organizacao_id = p_org and af.contato_id = l.contato_id)) as sem_fechamento
      from public.planilha_dia_linhas l
      join public.contatos ct on ct.id = l.contato_id
      left join public.fila_iris_estado e on e.contato_id = l.contato_id
      left join senhas sn on sn.contato_id = l.contato_id
     where l.organizacao_id = p_org
       and l.primeiro_dia <= v_dia
       -- só o que pode aparecer: passou neste dia (ou depois), ainda aberta, ou resolvida a partir da janela deste dia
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
         -- só a PRESENÇA da senha: a que a Fila tinha na importação, ou uma pista de até 30 dias antes desta linha
         -- (uma senha de um caso antigo não vale, como na Fila); nunca para quem já foi fechado
         (v_senha and b.sem_fechamento and (b.senha or coalesce(b.senha_em >= b.criado_em - interval '30 days', false))),
         (case when b.origem = 'fila' and b.passou_em is null then b.ordem_em else coalesce(b.passou_no_dia, b.passou_em) end)
    from base b
    left join uteis ut on ut.primeiro_dia = b.primeiro_dia
    left join public.usuarios u on u.id = b.dono
    left join public.usuarios up on up.id = b.atualizado_por
   where (case when v_admin then (p_atendente is null or b.dono = p_atendente) else b.dono = v_eu end)
     and (b.no_dia
          -- "Para resolver": de um dia anterior, ainda aberta e com o card aberto no Kanban (sem prazo de dias), ou
          -- resolvida a partir da janela deste dia (continua à vista hoje, com a cor)
          or (b.dia < v_dia
              and (((b.situacao is null or b.situacao in ('pendente', 'falta_assinar')) and b.card_aberto)
                   or b.resolvido_em >= v_ini)))
   order by (case when b.no_dia then 0 else 1 end), coalesce(b.passou_no_dia, b.passou_em) desc nulls last, b.criado_em desc, b.id;
end;
$$;

-- salvar um campo (o dono atual do cliente ou o administrador)
create or replace function public.planilha_dia_salvar(p_org uuid, p_id uuid, p_campo text, p_valor text)
returns table (id uuid, atualizado_em timestamptz, resolvido_em timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_linha public.planilha_dia_linhas%rowtype;
  v_dono uuid;
  v_vivo boolean;
  v_valor text := nullif(btrim(coalesce(p_valor, '')), '');
  v_quando timestamptz;
begin
  if not public.fila_iris_acesso(p_org) then
    raise exception 'sem acesso à fila' using errcode = '42501';
  end if;
  select * into v_linha from public.planilha_dia_linhas l where l.id = p_id and l.organizacao_id = p_org for update;
  if not found then
    raise exception 'linha não encontrada' using errcode = 'P0002';
  end if;
  -- o dono ATUAL, com a mesma regra da listagem (a foto da Fila só com o relógio dela rodando); sem dono = só o admin
  v_vivo := coalesce((select c.avisos_tick_em > now() - interval '5 minutes'
                        from public.fila_iris_config c where c.organizacao_id = p_org), false);
  select coalesce(case when v_vivo then e.dono_id end, ct.responsavel_id) into v_dono
    from public.contatos ct
    left join public.fila_iris_estado e on e.contato_id = ct.id
   where ct.id = v_linha.contato_id;
  if public.papel_na_org(p_org) is distinct from 'admin' and v_dono is distinct from auth.uid() then
    raise exception 'este cliente é de outro atendente' using errcode = '42501';
  end if;
  if p_campo = 'situacao' then
    if v_valor is not null and v_valor not in ('pendente', 'falta_assinar', 'fechado', 'nao_deu') then
      raise exception 'valor inválido' using errcode = '22023';
    end if;
    update public.planilha_dia_linhas l
       set situacao = v_valor,
           resolvido_em = case when v_valor in ('fechado', 'nao_deu')
                               then case when l.situacao in ('fechado', 'nao_deu') then l.resolvido_em else now() end
                          end,
           atualizado_em = now(),
           atualizado_por = auth.uid()
     where l.id = p_id;
  elsif p_campo = 'contato_tipo' then
    if v_valor is not null and v_valor not in ('mensagem', 'ligacao') then
      raise exception 'valor inválido' using errcode = '22023';
    end if;
    update public.planilha_dia_linhas l
       set contato_tipo = v_valor, atualizado_em = now(), atualizado_por = auth.uid()
     where l.id = p_id;
  elsif p_campo = 'observacao' then
    if char_length(coalesce(v_valor, '')) > 2000 then
      raise exception 'valor inválido' using errcode = '22023';
    end if;
    update public.planilha_dia_linhas l
       set observacao = v_valor, atualizado_em = now(), atualizado_por = auth.uid()
     where l.id = p_id;
  elsif p_campo = 'ligar_em' then
    begin
      v_quando := v_valor::timestamptz;
    exception when others then
      raise exception 'valor inválido' using errcode = '22023';
    end;
    update public.planilha_dia_linhas l
       set ligar_em = v_quando, atualizado_em = now(), atualizado_por = auth.uid()
     where l.id = p_id;
  else
    raise exception 'valor inválido' using errcode = '22023';
  end if;
  return query
  select l.id, l.atualizado_em, l.resolvido_em from public.planilha_dia_linhas l where l.id = p_id;
end;
$$;

-- 6) permissões: a tela chama só as 3 RPCs; o resto é interno ----------------------------------------------------
revoke all on function public.planilha_dia_util(date) from public, anon, authenticated;
revoke all on function public.planilha_dia_passo(date, integer) from public, anon, authenticated;
revoke all on function public.planilha_dia_de(timestamptz) from public, anon, authenticated;
revoke all on function public.planilha_dia_janela(date) from public, anon, authenticated;
revoke all on function public.planilha_dia_uteis_entre(date, date) from public, anon, authenticated;
revoke all on function public.planilha_dia_registrar(public.fila_iris_avisos) from public, anon, authenticated;
revoke all on function public.planilha_dia_receber() from public, anon, authenticated;
revoke all on function public.planilha_dia_conciliar() from public, anon, authenticated;
grant execute on function public.planilha_dia_util(date) to service_role;
grant execute on function public.planilha_dia_passo(date, integer) to service_role;
grant execute on function public.planilha_dia_de(timestamptz) to service_role;
grant execute on function public.planilha_dia_janela(date) to service_role;
grant execute on function public.planilha_dia_uteis_entre(date, date) to service_role;
grant execute on function public.planilha_dia_conciliar() to service_role;
revoke all on function public.planilha_dia_info(uuid, date) from public, anon;
revoke all on function public.planilha_dia_listar(uuid, date, uuid) from public, anon;
revoke all on function public.planilha_dia_salvar(uuid, uuid, text, text) from public, anon;
grant execute on function public.planilha_dia_info(uuid, date) to authenticated, service_role;
grant execute on function public.planilha_dia_listar(uuid, date, uuid) to authenticated, service_role;
grant execute on function public.planilha_dia_salvar(uuid, uuid, text, text) to authenticated, service_role;

-- 7) a conciliação de 10 em 10 minutos (o pg_cron está em GMT; o horário não importa aqui)
select cron.schedule('planilha-dia-conciliar', '*/10 * * * *', $c$select public.planilha_dia_conciliar()$c$);

notify pgrst, 'reload schema';
