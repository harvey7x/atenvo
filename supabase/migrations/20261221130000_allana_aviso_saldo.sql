-- 21/12 (dono: aviso de saldo acabando "no ícone e no WhatsApp").
-- A ponte (rota tick) lê a conta da Allana de 5 em 5 min; quando o saldo ou a parte da Anthropic está acabando,
-- grava aqui (aparece no ícone da Allana para os administradores) e manda uma mensagem pelo WhatsApp
-- para o telefone configurado em allana_ponte_config.aviso_saldo_telefone, pelo número aviso_saldo_canal.
-- Repete no máximo a cada 6 h por tipo e nível; "zerado" avisa na hora. Quando o saldo volta, o aviso some.
alter table public.allana_ponte_config
  add column if not exists aviso_saldo_telefone text,
  add column if not exists aviso_saldo_canal uuid references public.canais(id);

create table if not exists public.allana_saldo_avisos (
  id bigint generated always as identity primary key,
  organizacao_id uuid not null references public.organizacoes(id),
  tipo text not null check (tipo in ('saldo', 'anthropic')),
  nivel text not null check (nivel in ('baixo', 'zerado')),
  valor numeric,
  horas integer,
  texto text not null,
  criado_em timestamptz not null default now(),
  resolvido_em timestamptz,
  visto_em timestamptz,
  visto_por uuid,
  whatsapp_status text not null default 'pendente',
  whatsapp_erro text,
  whatsapp_em timestamptz
);
create index if not exists allana_saldo_avisos_aberto on public.allana_saldo_avisos (organizacao_id, tipo, criado_em desc);
alter table public.allana_saldo_avisos enable row level security;
revoke all on public.allana_saldo_avisos from anon, authenticated;

-- o aviso aberto mais recente de cada tipo, só para administradores
create or replace function public.allana_saldo_aviso(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from organizacao_usuarios ou where ou.organizacao_id = p_org and ou.usuario_id = v_uid and ou.status = 'ativo' and ou.papel::text = 'admin') then
    return '[]'::jsonb;
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'tipo', a.tipo, 'nivel', a.nivel, 'texto', a.texto, 'criado_em', a.criado_em) order by a.criado_em), '[]'::jsonb)
            from (select distinct on (s.tipo) s.* from allana_saldo_avisos s
                   where s.organizacao_id = p_org and s.resolvido_em is null and s.criado_em > now() - interval '24 hours'
                   order by s.tipo, s.criado_em desc) a
           where a.visto_em is null);
end $$;

create or replace function public.allana_saldo_aviso_visto(p_id bigint)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  update allana_saldo_avisos s set visto_em = now(), visto_por = v_uid
   where s.id = p_id and exists (select 1 from organizacao_usuarios ou where ou.organizacao_id = s.organizacao_id and ou.usuario_id = v_uid and ou.status = 'ativo' and ou.papel::text = 'admin');
end $$;

revoke all on function public.allana_saldo_aviso(uuid) from public, anon;
revoke all on function public.allana_saldo_aviso_visto(bigint) from public, anon;
grant execute on function public.allana_saldo_aviso(uuid) to authenticated;
grant execute on function public.allana_saldo_aviso_visto(bigint) to authenticated;
grant select, insert, update, delete on public.allana_saldo_avisos to service_role;
