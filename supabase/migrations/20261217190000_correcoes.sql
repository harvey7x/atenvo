-- CORREÇÕES (dono 17/12: "vamos criar uma aba no sistema de correções… a pessoa vai escrever o que está acontecendo… vai ficar registrado e
-- aí o Claude vai pegar e vai corrigir"). O atendente registra o erro do sistema ou da Allana, com o cliente e os prints; a correção é feita
-- fora do sistema e a resposta volta por correcao_responder (só o servidor), que avisa quem registrou no sino.
create table if not exists public.correcoes (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id) on delete cascade,
  autor_id uuid references public.usuarios(id) on delete set null,
  tipo text not null check (tipo in ('ia', 'sistema')),
  texto text not null check (char_length(btrim(texto)) between 10 and 3000),
  contato_id uuid references public.contatos(id) on delete set null,
  conversa_id uuid references public.conversas(id) on delete set null,
  prints text[] not null default '{}' check (cardinality(prints) <= 3),
  status text not null default 'aberta' check (status in ('aberta', 'corrigindo', 'corrigida', 'sem_erro')),
  resposta text,
  respondida_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists correcoes_lista_idx on public.correcoes (organizacao_id, criado_em desc);
create index if not exists correcoes_contato_idx on public.correcoes (contato_id) where contato_id is not null;
create index if not exists correcoes_conversa_idx on public.correcoes (conversa_id) where conversa_id is not null;
create index if not exists correcoes_autor_idx on public.correcoes (autor_id);
alter table public.correcoes enable row level security;   -- sem política: só as funções abaixo leem e gravam
revoke all on public.correcoes from anon, authenticated;

create or replace function public.correcao_registrar(p_org uuid, p_tipo text, p_texto text, p_contato uuid default null, p_prints text[] default '{}')
returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_uid uuid := auth.uid(); v_conversa uuid; v_id uuid; v_texto text := btrim(coalesce(p_texto, ''));
begin
  if v_uid is null or public.assistente_papel(p_org, v_uid) is null then raise exception 'sem_acesso' using errcode = '42501'; end if;
  if p_tipo is null or p_tipo not in ('ia', 'sistema') then raise exception 'tipo_invalido' using errcode = '22023'; end if;
  if char_length(v_texto) < 10 then raise exception 'texto_curto' using errcode = '22023'; end if;
  if cardinality(coalesce(p_prints, '{}')) > 3 or exists (select 1 from unnest(coalesce(p_prints, '{}')) x where x is null or x not like p_org || '/' || v_uid || '/%') then
    raise exception 'print_invalido' using errcode = '22023';
  end if;
  if (select count(*) from correcoes where autor_id = v_uid and criado_em > now() - interval '1 hour') >= 30 then raise exception 'muitas' using errcode = '22023'; end if;
  if p_contato is not null then
    if not exists (select 1 from contatos where id = p_contato and organizacao_id = p_org) then raise exception 'cliente_invalido' using errcode = '22023'; end if;
    select id into v_conversa from conversas where contato_id = p_contato and organizacao_id = p_org order by ultima_entrada_em desc nulls last limit 1;
  end if;
  insert into correcoes (organizacao_id, autor_id, tipo, texto, contato_id, conversa_id, prints)
  values (p_org, v_uid, p_tipo, left(v_texto, 3000), p_contato, v_conversa, coalesce(p_prints, '{}')) returning id into v_id;
  return v_id;
end $$;

create or replace function public.correcoes_lista(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v_uid uuid := auth.uid(); v_papel text;
begin
  v_papel := public.assistente_papel(p_org, v_uid);
  if v_uid is null or v_papel is null then raise exception 'sem_acesso' using errcode = '42501'; end if;
  return jsonb_build_object('eh_admin', v_papel = 'admin', 'itens', coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'tipo', c.tipo, 'texto', c.texto, 'autor', u.nome, 'meu', coalesce(c.autor_id = v_uid, false),
             'cliente', case when c.contato_id is not null then coalesce(nullif(btrim(k.nome), ''), 'Cliente') end, 'conversa_id', c.conversa_id,
             'prints', to_jsonb(c.prints), 'status', c.status, 'resposta', c.resposta, 'respondida_em', c.respondida_em, 'criado_em', c.criado_em) order by c.criado_em desc)
      from (select * from correcoes x where x.organizacao_id = p_org and (v_papel = 'admin' or x.autor_id = v_uid) order by x.criado_em desc limit 300) c
      left join usuarios u on u.id = c.autor_id left join contatos k on k.id = c.contato_id), '[]'::jsonb));
end $$;

-- quem registrou apaga o que escreveu por engano, enquanto ninguém começou a corrigir; devolve os prints para a tela tirar do arquivo
create or replace function public.correcao_apagar(p_id uuid)
returns text[] language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_prints text[];
begin
  delete from correcoes where id = p_id and status = 'aberta' and autor_id = auth.uid() returning prints into v_prints;
  if not found then raise exception 'nao_pode' using errcode = '42501'; end if;
  return v_prints;
end $$;

-- só o servidor: muda a situação, guarda a resposta e avisa quem registrou
create or replace function public.correcao_responder(p_id uuid, p_status text, p_resposta text default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare c correcoes%rowtype;
begin
  update correcoes set status = p_status, resposta = coalesce(nullif(btrim(p_resposta), ''), resposta), atualizado_em = now(),
         respondida_em = case when p_status in ('corrigida', 'sem_erro') then now() end
   where id = p_id returning * into c;
  if not found then raise exception 'nao_encontrada'; end if;
  if p_status in ('corrigida', 'sem_erro') and c.autor_id is not null then
    insert into notificacoes (organizacao_id, usuario_id, tipo, titulo, corpo, rota, ref_id)
    values (c.organizacao_id, c.autor_id, 'correcao', case when p_status = 'corrigida' then 'O erro que você registrou foi corrigido' else 'Resposta do erro que você registrou' end,
            left(coalesce(c.resposta, c.texto), 180), '/correcoes?id=' || c.id, c.id);
  end if;
end $$;

revoke all on function public.correcao_registrar(uuid, text, text, uuid, text[]), public.correcoes_lista(uuid), public.correcao_apagar(uuid), public.correcao_responder(uuid, text, text) from public, anon, authenticated;
grant execute on function public.correcao_registrar(uuid, text, text, uuid, text[]), public.correcoes_lista(uuid), public.correcao_apagar(uuid) to authenticated;
grant execute on function public.correcao_responder(uuid, text, text) to service_role;

-- os prints: arquivo fechado, <empresa>/<pessoa>/<arquivo>; a pessoa vê os dela e o administrador, os da empresa
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('correcoes', 'correcoes', false, 10485760, array['image/png', 'image/jpeg', 'image/webp']) on conflict (id) do nothing;
drop policy if exists correcoes_ins on storage.objects;
create policy correcoes_ins on storage.objects for insert to authenticated with check (
  bucket_id = 'correcoes' and (storage.foldername(name))[2] = (select auth.uid())::text and public.is_member(nullif((storage.foldername(name))[1], '')::uuid));
drop policy if exists correcoes_sel on storage.objects;
create policy correcoes_sel on storage.objects for select to authenticated using (
  bucket_id = 'correcoes' and ((storage.foldername(name))[2] = (select auth.uid())::text or public.org_papel(nullif((storage.foldername(name))[1], '')::uuid) = 'admin'));
drop policy if exists correcoes_del on storage.objects;
create policy correcoes_del on storage.objects for delete to authenticated using (
  bucket_id = 'correcoes' and (storage.foldername(name))[2] = (select auth.uid())::text);
