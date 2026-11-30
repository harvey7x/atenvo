-- 30/11 — RECUPERAR OS CURIOSOS (dono: "os clientes que não respondem as primeiras mensagens, os curiosos, a gente precisa
-- encher o saco deles… manda só áudio… referente às portabilidades… a maioria já sabe que não tem margem, já chamou várias
-- outras financeiras, a gente tem que tocar nesse ponto… monta e publica").
--
-- QUEM: chamou pelo anúncio num número de EMPRÉSTIMO, recebeu a abertura do robô e NUNCA respondeu (parado em
-- passo_emprestimo = 'aguardando_sim_nao', nenhuma mensagem do cliente depois da abertura).
-- O QUÊ: até 4 ÁUDIOS da Iris (só áudio), sobre a portabilidade mesmo sem margem:
--   1 = 30 min depois da abertura · 2 = 4 h depois · 3 = dia seguinte, a partir das 10h · 4 = 3 dias depois, a partir das 11h.
-- PARA NA HORA se o cliente responde qualquer coisa, pede para parar (opt-out), fica irritado, é fechado / não elegível /
-- fora do RS (iris_motivo_nao_tocar, as proibições gerais da Iris), um atendente fala com ele ou a conversa pede humano.
-- RITMO: só das 8h às 20h (todos os dias); no máximo `por_hora` áudios por número por hora; cada áudio conta também do
-- anterior (2º ≥ 3h30 depois do 1º; 3º no dia seguinte ao 2º; 4º dois dias depois do 3º).
-- Por decisão do dono estes áudios NÃO seguem o teto de 1 toque por dia / 3 por semana (e não o consomem: sem 'nudge').
-- Desligar: update public.iris_curiosos_config set ativo = false;
create table if not exists public.iris_curiosos_config (
  organizacao_id uuid primary key references public.organizacoes(id) on delete cascade,
  ativo boolean not null default false,
  somente_teste boolean not null default true,
  numeros_teste text[] not null default '{}',
  canais uuid[] not null default '{}',
  por_hora integer not null default 20,
  atualizado_em timestamptz not null default now()
);
alter table public.iris_curiosos_config enable row level security;
grant select, insert, update, delete on public.iris_curiosos_config to service_role;

create table if not exists public.iris_curiosos_toques (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null,
  conversa_id uuid not null references public.conversas(id) on delete cascade,
  canal_id uuid not null,
  n smallint not null check (n between 1 and 4),
  status text not null default 'enviando',     -- enviando | enviado | falhou | incerto
  id_externo text,
  mensagem_id uuid,
  erro text,
  criado_em timestamptz not null default now(),
  enviado_em timestamptz,
  unique (conversa_id, n)
);
create index if not exists iris_curiosos_toques_canal_em on public.iris_curiosos_toques (canal_id, criado_em desc);
alter table public.iris_curiosos_toques enable row level security;
grant select, insert, update, delete on public.iris_curiosos_toques to service_role;

-- os devidos AGORA (um por conversa: o próximo áudio dela). Só leitura; quem envia é a função iris-curiosos.
create or replace function public.iris_curiosos_devidos(p_limite integer default 6)
returns table (conversa_id uuid, contato_id uuid, canal_id uuid, organizacao_id uuid, instancia text, telefone text, n smallint, abertura_em timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_agora timestamptz := now();
  v_hora int := extract(hour from now() at time zone 'America/Sao_Paulo');
begin
  if v_hora < 8 or v_hora >= 20 then return; end if;
  return query
  with cfg as (select * from public.iris_curiosos_config c where c.ativo),
  base as (
    select cv.id cid, cv.contato_id, cv.organizacao_id org, e.canal_id, k.instancia_externa inst,
           regexp_replace(coalesce(ct.telefone, ''), '\D', '', 'g') tel, cfg.somente_teste, cfg.numeros_teste, cfg.por_hora
      from cfg
      join public.bot_conversa_estado e on e.canal_id = any (cfg.canais)
      join public.conversas cv on cv.id = e.conversa_id and cv.organizacao_id = cfg.organizacao_id
      join public.canais k on k.id = e.canal_id and k.status_integracao::text = 'conectado' and not coalesce(k.envio_restrito, false)
      left join public.contatos ct on ct.id = cv.contato_id
     where e.dados_qualificacao ->> 'passo_emprestimo' = 'aguardando_sim_nao'
       and e.atualizado_em > v_agora - interval '5 days'
       and not coalesce(cv.precisa_humano, false) and cv.arquivada_em is null
  ),
  ab as (   -- a abertura = a 1ª fala do robô depois da última mensagem do cliente (a do anúncio)
    select b.*, ue.em ult_cli,
           (select min(m.criado_em) from public.mensagens m where m.conversa_id = b.cid and m.direcao = 'saida'
             and m.origem = 'bot' and m.criado_em > ue.em) abertura
      from base b
      cross join lateral (select max(m.criado_em) em from public.mensagens m where m.conversa_id = b.cid and m.direcao = 'entrada') ue
  ),
  st as (
    select a.*, coalesce((select max(t.n) from public.iris_curiosos_toques t where t.conversa_id = a.cid), 0)::smallint feitos,
           (select max(coalesce(t.enviado_em, t.criado_em)) from public.iris_curiosos_toques t where t.conversa_id = a.cid) ult_toque
      from ab a
     where a.abertura is not null and a.ult_cli is not null
       and a.abertura > v_agora - interval '4 days'
       and length(a.tel) >= 12
       and (not a.somente_teste or a.tel = any (a.numeros_teste))
       -- nenhuma fala de gente (painel ou celular) depois da abertura
       and not exists (select 1 from public.mensagens m where m.conversa_id = a.cid and m.direcao = 'saida' and m.criado_em > a.abertura
                         and ((m.autor_id is not null and m.tipo::text not in ('sistema', 'nota_interna')) or (m.autor_id is null and m.origem = 'telefone')))
       -- nenhum toque deste fluxo ficou em dúvida ou falhou (nunca insiste em cima de um envio incerto)
       and not exists (select 1 from public.iris_curiosos_toques t where t.conversa_id = a.cid and t.status in ('enviando', 'incerto', 'falhou'))
  ),
  prox as (
    select s.*, (s.feitos + 1)::smallint nx,
           -- cada áudio conta da abertura E do áudio anterior (quem sumiu há dias não recebe os 4 no mesmo dia)
           case s.feitos + 1
             when 1 then s.abertura + interval '30 minutes'
             when 2 then greatest(s.abertura + interval '4 hours', s.ult_toque + interval '3 hours 30 minutes')
             when 3 then greatest(s.abertura + interval '12 hours',
                                  ((date_trunc('day', s.abertura at time zone 'America/Sao_Paulo') + interval '1 day 10 hours') at time zone 'America/Sao_Paulo'),
                                  ((date_trunc('day', s.ult_toque at time zone 'America/Sao_Paulo') + interval '1 day 10 hours') at time zone 'America/Sao_Paulo'))
             when 4 then greatest(((date_trunc('day', s.abertura at time zone 'America/Sao_Paulo') + interval '3 days 11 hours') at time zone 'America/Sao_Paulo'),
                                  ((date_trunc('day', s.ult_toque at time zone 'America/Sao_Paulo') + interval '2 days 11 hours') at time zone 'America/Sao_Paulo'))
           end devido
      from st s where s.feitos < 4
  )
  select p.cid, p.contato_id, p.canal_id, p.org, p.inst, p.tel, p.nx, p.abertura
    from prox p
   where p.devido <= v_agora
     and (p.ult_toque is null or p.ult_toque <= v_agora - interval '2 hours')
     and public.iris_motivo_nao_tocar(p.cid, 'curiosos', 'agendamento', v_agora) is null
     and (select count(*) from public.iris_curiosos_toques t where t.canal_id = p.canal_id and t.criado_em > v_agora - interval '1 hour') < p.por_hora
   order by p.devido
   limit greatest(1, least(p_limite, 20));
end $$;
revoke all on function public.iris_curiosos_devidos(integer) from public, anon, authenticated;
grant execute on function public.iris_curiosos_devidos(integer) to service_role;

-- configuração inicial: DESLIGADO e só teste, nos números de empréstimo da Iris
insert into public.iris_curiosos_config (organizacao_id, ativo, somente_teste, canais)
select 'de300000-0000-4000-8000-000000000001', false, true,
       array(select k.id from public.canais k join public.bot_canal_config b on b.canal_id = k.id
              where k.nome_interno in ('EMPRESTIMO DIEGO', 'ANTONIO 2.0', 'ANTONIO CAMPANHA') and b.iris_config ->> 'ativo' = 'true')
on conflict (organizacao_id) do nothing;

insert into public.webhook_config (chave, secret)
values ('iris_curiosos', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (chave) do nothing;
