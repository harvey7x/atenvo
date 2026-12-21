-- 21/12 (dono): "um botão onde a gente vai assumir o cliente… ele vai pegar e vai parar a IA. A IA não manda mais mensagem.
-- Tira qualquer regra que a IA mande mensagem… Cliente assumido, o cliente fica completamente com o atendente."
-- Marca própria e permanente (não vence por tempo). Só sai por ação da pessoa ("Devolver para a Allana").

create table if not exists public.allana_assumidos (
  conversa_id uuid primary key references public.conversas(id) on delete cascade,
  organizacao_id uuid not null,
  por uuid,
  por_nome text,
  em timestamptz not null default now()
);
alter table public.allana_assumidos enable row level security;
drop policy if exists allana_assumidos_ler on public.allana_assumidos;
create policy allana_assumidos_ler on public.allana_assumidos for select to authenticated
  using (exists (select 1 from public.organizacao_usuarios ou where ou.organizacao_id = allana_assumidos.organizacao_id
                   and ou.usuario_id = (select auth.uid()) and ou.status::text = 'ativo'));
grant select on public.allana_assumidos to authenticated;
grant select, insert, update, delete on public.allana_assumidos to service_role;

create or replace function public.allana_assumido(p_conversa uuid) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select exists (select 1 from public.allana_assumidos a where a.conversa_id = p_conversa)
$$;

-- TRAVA ÚNICA DA FILA: nenhum pedido da Allana (vigia, garantia, retomada, ligar, confirmar, fds, faltou…) nasce nem sai
create or replace function public.trg_allana_fila_assumido() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.allana_assumido(new.conversa_id) then return new; end if;
  if tg_op = 'INSERT' then
    if new.status = 'agendada' then new.status := 'cancelada'; new.erro := 'guarda: cliente assumido pela equipe'; end if;
    return new;
  end if;
  if old.status = 'agendada' and new.status = 'enviada' then return null; end if;   -- a ponte vê 0 linhas e não chama a Allana
  return new;
end $$;
drop trigger if exists trg_allana_fila_assumido_ins on public.allana_fila;
create trigger trg_allana_fila_assumido_ins before insert on public.allana_fila for each row execute function public.trg_allana_fila_assumido();
drop trigger if exists trg_allana_fila_assumido_upd on public.allana_fila;
create trigger trg_allana_fila_assumido_upd before update of status on public.allana_fila for each row execute function public.trg_allana_fila_assumido();

-- a conversa nunca volta a 'ativa' com a Allana enquanto estiver assumida (a ponte recusa resposta e entrada fora de 'ativa')
create or replace function public.trg_allana_conversa_assumida() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if new.status = 'ativa' and public.allana_assumido(new.conversa_id) then new.status := 'equipe'; end if;
  return new;
end $$;
drop trigger if exists trg_allana_conversa_assumida on public.allana_conversas;
create trigger trg_allana_conversa_assumida before insert or update of status on public.allana_conversas for each row execute function public.trg_allana_conversa_assumida();

-- avisa a Allana (motor) para tirar/devolver a conversa da IA: corta também resposta e lembrete já programados lá
create or replace function public.allana_ponte_modo(p_conversa uuid, p_modo text, p_quem text) returns void
language plpgsql security definer set search_path to 'public', 'extensions' as $$
begin
  perform net.http_post(
    url := 'https://afmzuoavvnpfossiiypz.supabase.co/functions/v1/allana-ponte/modo',
    body := jsonb_build_object('conversa_id', p_conversa, 'modo', p_modo, 'quem', p_quem),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-ponte-segredo', (select secret from public.webhook_config where chave = 'allana_ponte')),
    timeout_milliseconds := 30000);
exception when others then null;
end $$;
revoke all on function public.allana_ponte_modo(uuid, text, text) from public, anon, authenticated;

create or replace function public.allana_assumir_cliente(p_conversa uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_uid uuid := auth.uid(); v_org uuid; v_nome text; v_fila int; v_disp int;
begin
  select c.organizacao_id into v_org from public.conversas c where c.id = p_conversa;
  if v_org is null then raise exception 'conversa_nao_encontrada'; end if;
  if v_uid is null or not exists (select 1 from public.organizacao_usuarios ou where ou.organizacao_id = v_org and ou.usuario_id = v_uid and ou.status::text = 'ativo') then
    raise exception 'sem_permissao'; end if;
  select coalesce(nullif(trim(u.nome), ''), 'A equipe') into v_nome from public.usuarios u where u.id = v_uid;
  insert into public.allana_assumidos (conversa_id, organizacao_id, por, por_nome) values (p_conversa, v_org, v_uid, coalesce(v_nome, 'A equipe'))
    on conflict (conversa_id) do update set por = excluded.por, por_nome = excluded.por_nome, em = now();
  update public.allana_fila set status = 'cancelada', erro = 'guarda: cliente assumido pela equipe' where conversa_id = p_conversa and status = 'agendada';
  get diagnostics v_fila = row_count;
  -- disparo de remarketing ainda programado para ele também não sai
  update public.mensagens_agendadas set status = 'cancelada', cancelada_em = now(), motivo_bloqueio = 'cliente assumido pela equipe'
   where conversa_id = p_conversa and status::text = 'agendada' and metadados ? 'disparo';
  get diagnostics v_disp = row_count;
  update public.allana_conversas set status = 'equipe', atualizado_em = now() where conversa_id = p_conversa and status <> 'equipe';
  update public.conversas set atendente_id = v_uid where id = p_conversa and atendente_id is null;
  insert into public.mensagens (conversa_id, organizacao_id, direcao, tipo, conteudo, status, autor_id, metadados)
  values (p_conversa, v_org, 'saida', 'nota_interna', '✋ ' || coalesce(v_nome, 'A equipe') || ' assumiu o cliente. A Allana não manda mais nenhuma mensagem para ele.', 'enviada', v_uid,
          jsonb_build_object('fluxo', 'allana_assumir'));
  perform public.allana_ponte_modo(p_conversa, 'humano', coalesce(v_nome, 'A equipe'));
  return jsonb_build_object('ok', true, 'por', v_nome, 'fila_cancelada', v_fila, 'disparo_cancelado', v_disp);
end $$;

create or replace function public.allana_devolver_cliente(p_conversa uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_uid uuid := auth.uid(); v_org uuid; v_nome text;
begin
  select c.organizacao_id into v_org from public.conversas c where c.id = p_conversa;
  if v_org is null then raise exception 'conversa_nao_encontrada'; end if;
  if v_uid is null or not exists (select 1 from public.organizacao_usuarios ou where ou.organizacao_id = v_org and ou.usuario_id = v_uid and ou.status::text = 'ativo') then
    raise exception 'sem_permissao'; end if;
  select coalesce(nullif(trim(u.nome), ''), 'A equipe') into v_nome from public.usuarios u where u.id = v_uid;
  delete from public.allana_assumidos where conversa_id = p_conversa;
  if not found then return jsonb_build_object('ok', true, 'nada', 'nao_estava_assumido'); end if;
  insert into public.mensagens (conversa_id, organizacao_id, direcao, tipo, conteudo, status, autor_id, metadados)
  values (p_conversa, v_org, 'saida', 'nota_interna', '↩ ' || coalesce(v_nome, 'A equipe') || ' devolveu o cliente para a Allana.', 'enviada', v_uid,
          jsonb_build_object('fluxo', 'allana_devolver'));
  -- a conversa fica com a equipe ('equipe'): a Allana volta pelas regras normais (vigia, garantia), nunca sozinha na hora
  perform public.allana_ponte_modo(p_conversa, 'ia', coalesce(v_nome, 'A equipe'));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.allana_assumido_estado(p_conversa uuid) returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select jsonb_build_object('assumido', a.conversa_id is not null, 'por_nome', a.por_nome, 'em', a.em,
           'allana', (select ac.status from public.allana_conversas ac where ac.conversa_id = p_conversa))
    from (select 1) x left join public.allana_assumidos a on a.conversa_id = p_conversa
   where exists (select 1 from public.conversas c join public.organizacao_usuarios ou on ou.organizacao_id = c.organizacao_id
                  where c.id = p_conversa and ou.usuario_id = auth.uid() and ou.status::text = 'ativo')
$$;
revoke all on function public.allana_assumir_cliente(uuid), public.allana_devolver_cliente(uuid), public.allana_assumido_estado(uuid) from public, anon;
grant execute on function public.allana_assumir_cliente(uuid), public.allana_devolver_cliente(uuid), public.allana_assumido_estado(uuid) to authenticated;
grant execute on function public.allana_assumido(uuid) to authenticated, service_role;

-- recado de fim de semana: assumido não recebe
CREATE OR REPLACE FUNCTION public.allana_fds_recado_pendentes(p_executar boolean DEFAULT false, p_agora timestamp with time zone DEFAULT now(), p_limite integer DEFAULT 6)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_sab date := public.allana_fds_sabado(p_agora);
  v_ini timestamptz;
  x record;
  v_id bigint;
  v_lista jsonb := '[]'::jsonb;
begin
  if v_sab is null then return jsonb_build_object('ok', true, 'fds', false, 'lista', v_lista); end if;
  if not coalesce((select c.fds_recado_ativo from public.allana_ponte_config c where c.id = 1), false) then
    return jsonb_build_object('ok', true, 'fds', true, 'desligado', true, 'lista', v_lista); end if;
  v_ini := v_sab::timestamp at time zone 'America/Sao_Paulo';
  for x in
    with base as (
      select c.id, c.organizacao_id, c.canal_id, c.contato_id, ct.nome,
             (select max(m.criado_em) from public.mensagens m where m.conversa_id = c.id and m.direcao = 'entrada') ult_cli
        from public.conversas c
        join public.canais k on k.id = c.canal_id
        left join public.contatos ct on ct.id = c.contato_id
       where c.ultima_interacao_em >= v_ini
         and k.tipo = 'whatsapp' and k.ativo and k.status_integracao = 'conectado'
    )
    select b.*, public.allana_fds_motivo(b.id) motivo
      from base b
     where b.ult_cli >= v_ini and b.ult_cli <= p_agora - interval '2 minutes'   -- deixa o cliente terminar de escrever
       and not public.allana_assumido(b.id)   -- (21/12) cliente assumido pela equipe: nada da Allana
       and not exists (select 1 from public.allana_fds_recado r where r.conversa_id = b.id and r.fds = v_sab)
       -- pessoa da equipe respondendo: falou nas últimas 2 h ou depois da mensagem do cliente
       and not exists (select 1 from public.mensagens m where m.conversa_id = b.id and m.direcao = 'saida' and m.tipo <> 'nota_interna'
                        and (m.autor_id is not null or m.origem = 'telefone') and m.criado_em > least(p_agora - interval '2 hours', b.ult_cli))
       -- a Allana puxou a conversa neste fim de semana: ela continua
       and not exists (select 1 from public.allana_fila f where f.conversa_id = b.id and f.status = 'enviada' and f.tipo <> 'assumir' and f.enviada_em >= v_ini)
       -- (20/12, casos da15edf8 e 51304da6) a Allana já respondeu depois da última mensagem do cliente (ex.: acabou de marcar a ligação
       -- e passar para a equipe): o recado "segunda a gente te retorna" contradiz o que ela combinou
       and not exists (select 1 from public.mensagens m where m.conversa_id = b.id and m.direcao = 'saida' and m.metadados->>'fluxo' = 'allana'
                        and m.criado_em > b.ult_cli)
       and not exists (select 1 from public.mensagens m where m.conversa_id = b.id and m.tipo = 'nota_interna'
                        and m.conteudo ilike '%lana passou este cliente para a equipe%' and m.criado_em > p_agora - interval '2 hours')
       and not exists (select 1 from public.wa_optout o where o.contato_id = b.contato_id)
       and not exists (select 1 from public.atd_wa_optout o where o.contato_id = b.contato_id)
       and public.allana_fds_motivo(b.id) is not null
     order by b.ult_cli
     limit greatest(1, p_limite)
  loop
    v_id := null;
    if p_executar then
      insert into public.allana_fds_recado (conversa_id, organizacao_id, canal_id, contato_id, fds, motivo, cliente_msg_em)
      values (x.id, x.organizacao_id, x.canal_id, x.contato_id, v_sab, x.motivo, x.ult_cli)
      on conflict (conversa_id, fds) do nothing
      returning id into v_id;
      continue when v_id is null;
      -- o robô antigo não fala por cima
      insert into public.bot_conversa_estado (conversa_id, organizacao_id, canal_id, contato_id, pausado, motivo_pausa)
      values (x.id, x.organizacao_id, x.canal_id, x.contato_id, true, 'fds_recado')
      on conflict (conversa_id) do update set pausado = true,
        motivo_pausa = case when public.bot_conversa_estado.pausado then public.bot_conversa_estado.motivo_pausa else 'fds_recado' end;
    end if;
    v_lista := v_lista || jsonb_build_object('id', v_id, 'conversa_id', x.id, 'nome', x.nome, 'motivo', x.motivo, 'cliente_msg_em', x.ult_cli);
  end loop;
  return jsonb_build_object('ok', true, 'fds', true, 'sabado', v_sab, 'lista', v_lista);
end $function$;
