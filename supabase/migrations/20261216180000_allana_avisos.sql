-- 16/12 (dono: "quando a Lana passa um cliente para alguém, ela avise ali naquele ícone, com a voz dela… e fale a situação"):
-- cada passagem vira um aviso para o atendente da conversa. Some quando ele abre, dá "Ok" ou já respondeu o cliente.
create table if not exists public.allana_avisos (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id) on delete cascade,
  conversa_id uuid not null references public.conversas(id) on delete cascade,
  tipo text not null default 'passou' check (tipo in ('passou', 'falha')),
  resumo text,
  criado_em timestamptz not null default now(),
  falado_em timestamptz,          -- a voz toca uma vez só, mesmo com o Atenvo aberto em várias abas
  audio_url text,                 -- "Ouvir de novo" não gera (nem paga) outra vez
  audio_de uuid,                  -- para quem a fala foi gerada (ela diz o nome da pessoa)
  visto_em timestamptz,
  visto_por uuid references public.usuarios(id) on delete set null
);
create index if not exists allana_avisos_pendentes on public.allana_avisos (organizacao_id, criado_em) where visto_em is null;
create index if not exists allana_avisos_conversa on public.allana_avisos (conversa_id, criado_em desc);
alter table public.allana_avisos enable row level security;   -- sem policy: só pelas funções abaixo
revoke all on public.allana_avisos from anon, authenticated;
grant select, insert, update, delete on public.allana_avisos to service_role;

alter table public.allana_ponte_config
  add column if not exists avisos_voz boolean not null default true,          -- desligar a voz: avisos_voz = false (o aviso escrito continua)
  add column if not exists avisos_voz_limite_dia int not null default 150;

-- avisos da pessoa: o dono é sempre o atendente ATUAL da conversa
create or replace function public.allana_avisos_meus(p_org uuid)
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  if public.assistente_papel(p_org, v_uid) is null then raise exception 'sem_acesso' using errcode = 'insufficient_privilege'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'conversa_id', x.conversa_id, 'cliente', x.cliente, 'tipo', x.tipo,
                   'resumo', x.resumo, 'criado_em', x.criado_em, 'falado', x.falado_em is not null) order by x.criado_em), '[]'::jsonb)
            from (select a.*, coalesce(nullif(btrim(ct.nome), ''), 'Cliente') cliente
                    from allana_avisos a
                    join conversas c on c.id = a.conversa_id
                    left join contatos ct on ct.id = c.contato_id
                   where a.organizacao_id = p_org and a.visto_em is null and a.criado_em > now() - interval '24 hours'
                     and c.atendente_id = v_uid and c.status = 'aberta' and c.arquivada_em is null
                     and not exists (select 1 from mensagens h where h.conversa_id = c.id and h.direcao = 'saida' and h.tipo <> 'nota_interna'
                                       and (h.autor_id is not null or h.origem = 'telefone') and h.criado_em > a.criado_em)
                   order by a.criado_em desc limit 30) x);
end
$function$;
revoke all on function public.allana_avisos_meus(uuid) from public, anon;
grant execute on function public.allana_avisos_meus(uuid) to authenticated, service_role;

create or replace function public.allana_aviso_visto(p_id uuid)
 returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  update allana_avisos a set visto_em = now(), visto_por = auth.uid()
    from conversas c where a.id = p_id and c.id = a.conversa_id and c.atendente_id = auth.uid() and a.visto_em is null;
  return found;
end
$function$;
revoke all on function public.allana_aviso_visto(uuid) from public, anon;
grant execute on function public.allana_aviso_visto(uuid) to authenticated, service_role;
