-- 22/12 (dono: "eu quero que tu me avise quando o cliente Jefferson me responder"): pedido à Allana do dia, por voz ou texto,
-- vira um vigia de uma vez só; quando o cliente escreve, aparece o aviso pequeno no ícone da Allana (sem voz) só para quem pediu.
-- Por enquanto só para quem está em acoes_liberados (dono: "pro Matheus").
alter table public.allana_ponte_config add column if not exists acoes_liberados uuid[] not null default '{}';
update public.allana_ponte_config set acoes_liberados = array['4ac197b4-9600-4756-81aa-1ac29280df09'::uuid] where id = 1 and acoes_liberados = '{}';

alter table public.allana_avisos add column if not exists para uuid references public.usuarios(id) on delete cascade;
alter table public.allana_avisos drop constraint if exists allana_avisos_tipo_check;
alter table public.allana_avisos add constraint allana_avisos_tipo_check check (tipo = any (array['passou', 'falha', 'respondeu']));

create table if not exists public.allana_vigiar_resposta (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id) on delete cascade,
  usuario_id uuid not null references public.usuarios(id) on delete cascade,
  conversa_id uuid not null references public.conversas(id) on delete cascade,
  contato_id uuid not null,
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null default now() + interval '7 days',
  avisado_em timestamptz,
  cancelado_em timestamptz
);
alter table public.allana_vigiar_resposta enable row level security;
create index if not exists allana_vigiar_resposta_ativos on public.allana_vigiar_resposta (contato_id) where avisado_em is null and cancelado_em is null;

create or replace function public.allana_vigiar_criar(p_org uuid, p_ator uuid, p_conversa uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare c record; v_id uuid;
begin
  if public.assistente_papel(p_org, p_ator) is null then return jsonb_build_object('erro', 'sem_acesso'); end if;
  if not exists (select 1 from allana_ponte_config k where k.id = 1 and p_ator = any (k.acoes_liberados)) then
    return jsonb_build_object('erro', 'Ainda não estou liberada para criar avisos para você.'); end if;
  select cv.id, cv.contato_id, coalesce(nullif(btrim(ct.nome), ''), 'o cliente') nome into c
    from conversas cv left join contatos ct on ct.id = cv.contato_id where cv.id = p_conversa and cv.organizacao_id = p_org;
  if c.id is null then return jsonb_build_object('erro', 'conversa não encontrada'); end if;
  update allana_vigiar_resposta set expira_em = now() + interval '7 days', conversa_id = c.id
   where usuario_id = p_ator and contato_id = c.contato_id and avisado_em is null and cancelado_em is null returning id into v_id;
  if v_id is null then
    insert into allana_vigiar_resposta (organizacao_id, usuario_id, conversa_id, contato_id) values (p_org, p_ator, c.id, c.contato_id) returning id into v_id;
  end if;
  return jsonb_build_object('ok', true, 'cliente', c.nome, 'vale_ate', to_char(now() + interval '7 days', 'DD/MM'),
    'como', 'Quando o cliente escrever (em qualquer número), aparece um aviso no ícone da Allana, sem voz.');
end $$;

create or replace function public.allana_vigiar_listar(p_org uuid, p_ator uuid) returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce(jsonb_agg(jsonb_build_object('conversa_id', v.conversa_id, 'cliente', coalesce(nullif(btrim(ct.nome), ''), 'Cliente'),
           'pedido_em', to_char(v.criado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')) order by v.criado_em), '[]'::jsonb)
    from allana_vigiar_resposta v left join contatos ct on ct.id = v.contato_id
   where v.organizacao_id = p_org and v.usuario_id = p_ator and v.avisado_em is null and v.cancelado_em is null and v.expira_em > now()
$$;

create or replace function public.allana_vigiar_cancelar(p_org uuid, p_ator uuid, p_conversa uuid) returns jsonb
language sql security definer set search_path to 'public', 'pg_temp' as $$
  with x as (update allana_vigiar_resposta v set cancelado_em = now()
              where v.organizacao_id = p_org and v.usuario_id = p_ator and v.avisado_em is null and v.cancelado_em is null
                and v.contato_id = (select contato_id from conversas where id = p_conversa) returning 1)
  select jsonb_build_object('ok', true, 'cancelados', (select count(*) from x))
$$;

-- quando o cliente escreve: o aviso para quem pediu (uma vez só). Nunca atrapalha a mensagem de chegar.
create or replace function public.trg_allana_vigiar_resposta() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_ct uuid;
begin
  if not exists (select 1 from allana_vigiar_resposta where avisado_em is null and cancelado_em is null) then return null; end if;
  select contato_id into v_ct from conversas where id = new.conversa_id;
  with v as (update allana_vigiar_resposta set avisado_em = now()
              where contato_id = v_ct and avisado_em is null and cancelado_em is null and expira_em > now() and criado_em <= new.criado_em
              returning organizacao_id, usuario_id)
  insert into allana_avisos (organizacao_id, conversa_id, tipo, resumo, para)
  select v.organizacao_id, new.conversa_id, 'respondeu',
         left(case when new.tipo::text = 'texto' then coalesce(btrim(new.conteudo), '')
                   else '[' || case new.tipo::text when 'audio' then 'áudio' when 'imagem' then 'foto' when 'video' then 'vídeo' else new.tipo::text end || ']' end, 160),
         v.usuario_id
    from v;
  return null;
exception when others then
  raise warning 'allana_vigiar_resposta: %', sqlerrm;
  return null;
end $$;
drop trigger if exists trg_allana_vigiar_resposta on public.mensagens;
create trigger trg_allana_vigiar_resposta after insert on public.mensagens
  for each row when (new.direcao = 'entrada' and new.tipo::text not in ('sistema', 'nota_interna'))
  execute function public.trg_allana_vigiar_resposta();

-- o aviso "respondeu" vai para quem pediu (mesmo que o cliente seja de outra pessoa); os outros continuam do atendente da conversa
create or replace function public.allana_avisos_meus(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  if public.assistente_papel(p_org, v_uid) is null then raise exception 'sem_acesso' using errcode = 'insufficient_privilege'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'conversa_id', x.conversa_id, 'cliente', x.cliente, 'tipo', x.tipo,
                   'resumo', x.resumo, 'criado_em', x.criado_em, 'chamar_em', x.chamar_em, 'falado', x.falado_em is not null) order by x.criado_em), '[]'::jsonb)
            from (select a.*, coalesce(nullif(btrim(ct.nome), ''), 'Cliente') cliente
                    from allana_avisos a
                    join conversas c on c.id = a.conversa_id
                    left join contatos ct on ct.id = c.contato_id
                   where a.organizacao_id = p_org and a.visto_em is null and a.criado_em > now() - interval '72 hours'
                     and ((a.para = v_uid)
                          or (a.para is null and c.atendente_id = v_uid and c.status = 'aberta' and c.arquivada_em is null
                              and not exists (select 1 from mensagens h where h.conversa_id = c.id and h.direcao = 'saida' and h.tipo <> 'nota_interna'
                                                and (h.autor_id is not null or h.origem = 'telefone') and h.criado_em > a.criado_em)))
                   order by a.criado_em desc limit 30) x);
end $$;

revoke all on function public.allana_vigiar_criar(uuid, uuid, uuid), public.allana_vigiar_listar(uuid, uuid), public.allana_vigiar_cancelar(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.allana_vigiar_criar(uuid, uuid, uuid), public.allana_vigiar_listar(uuid, uuid), public.allana_vigiar_cancelar(uuid, uuid, uuid) to service_role;

-- quem pediu o aviso também pode dar por visto
create or replace function public.allana_aviso_visto(p_id uuid) returns boolean
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  update allana_avisos a set visto_em = now(), visto_por = auth.uid()
    from conversas c where a.id = p_id and c.id = a.conversa_id and (a.para = auth.uid() or (a.para is null and c.atendente_id = auth.uid())) and a.visto_em is null;
  return found;
end $$;
