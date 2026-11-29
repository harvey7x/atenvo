-- PLANILHA DE CLIENTES — etapa 2: o envio das 18:30 no grupo da equipe (dono 28/11/2026).
--   "Às 6h30 [18h30], a gente vai entregar as planilhas de cada atendente no nosso grupo de WhatsApp."
--   "Esse envio tem que ser de segunda a sexta, tá? Sábado e domingo não conta. Porque segunda vai ir até os clientes que
--   foram de sábado e domingo."
-- Só em DIA ÚTIL (planilha_dia_util: seg–sex, fora dos feriados do Dashboard): às 18:30 de Brasília vai a planilha do dia
-- que fechou às 18:00 — a de segunda é a de sexta 18h → segunda 18h, com o fim de semana. Um PDF por atendente, no grupo
-- DOCUMENTOS CLIENTES CAF pelo MURILLO CHIP (o mesmo número e o mesmo grupo de equipe_aviso_config).
-- DESLIGADO até o "sim" do dono: planilha_dia_envio_config.ativo = false. Para ligar: update ... set ativo = true.
-- Nada da senha do INSS: só a marca (presença); a observação que parece ter senha (fila_iris_parece_senha) não vai.
-- Depende de 20261128293700_planilha_dia e 20261128295000_planilha_dia_regra_iris (quem entra: a Iris terminou ou a
-- equipe assumiu). Desfazer: supabase/ops/planilha_dia_envio_desfazer.sql
set local lock_timeout = '5s';

-- 1) a configuração (uma linha por organização) e o registro de cada envio -------------------------------------------
create table if not exists public.planilha_dia_envio_config (
  organizacao_id uuid primary key,
  ativo boolean not null default false,   -- o "sim" do dono liga
  canal_id uuid,                           -- o número que manda (MURILLO CHIP)
  grupo_jid text,                          -- o grupo (DOCUMENTOS CLIENTES CAF)
  grupo_nome text,
  atualizado_em timestamptz not null default now()
);
insert into public.planilha_dia_envio_config (organizacao_id, ativo, canal_id, grupo_jid, grupo_nome)
select e.organizacao_id, false, e.canal_id, e.grupo_jid, e.grupo_nome
  from public.equipe_aviso_config e
on conflict (organizacao_id) do nothing;

-- um envio por atendente por dia: a vaga ('enviando'/'enviado'/'incerto') é única; 'falhou' libera para tentar de novo
create table if not exists public.planilha_dia_envios (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null,
  dia date not null,
  atendente_id uuid not null,
  status text not null check (status in ('enviando', 'enviado', 'incerto', 'falhou')),
  linhas integer,
  message_id text,
  erro text,
  criado_em timestamptz not null default now(),
  enviado_em timestamptz
);
create unique index if not exists planilha_dia_envios_vaga on public.planilha_dia_envios (organizacao_id, dia, atendente_id)
  where status in ('enviando', 'enviado', 'incerto');

alter table public.planilha_dia_envio_config enable row level security;
alter table public.planilha_dia_envios enable row level security;
revoke all on table public.planilha_dia_envio_config from public, anon, authenticated;
revoke all on table public.planilha_dia_envios from public, anon, authenticated;
grant select, insert, update, delete on table public.planilha_dia_envio_config to service_role;
grant select, insert, update, delete on table public.planilha_dia_envios to service_role;

-- o segredo do agendador (como o 'equipe' dos avisos)
insert into public.webhook_config (chave, secret)
values ('planilha_dia', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (chave) do nothing;

-- 2) os dados do envio de um dia, por atendente (só o service_role: a função do envio) ------------------------------
-- A MESMA regra da tela: as linhas vêm de planilha_dia_listar como o administrador vê. Vai o "Do dia" inteiro; de "Para
-- resolver", o que a equipe mexeu na janela do dia (os importados da Fila sem ninguém mexer não contam) e os números.
-- Sem CPF; da senha do INSS, só a marca.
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

revoke all on function public.planilha_dia_envio_dados(uuid, date) from public, anon, authenticated;
grant execute on function public.planilha_dia_envio_dados(uuid, date) to service_role;

-- 3) o agendador: 18:30 de Brasília (21:30 em GMT), de segunda a sexta. A função confere o feriado e o "ativo".
select cron.schedule('planilha-dia-envio', '30 21 * * 1-5', $c$
  select net.http_post(url := 'https://afmzuoavvnpfossiiypz.supabase.co/functions/v1/planilha-dia-envio',
    body := '{"acao":"enviar"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-planilha-secret', (select secret from public.webhook_config where chave = 'planilha_dia')),
    timeout_milliseconds := 120000);
$c$);

notify pgrst, 'reload schema';
