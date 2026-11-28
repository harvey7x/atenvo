-- 28/11 (dono): "quero que essas notificações não saiam mais no sistema: vão direto pro nosso grupo (documentos), pelo
-- Murilo Chip, marcando o atendente, falando que o cliente está sem resposta e está perguntando tal coisa".
-- Fila de avisos para a equipe + configuração do grupo + RPC que monta o texto. Quem manda é a função equipe-aviso
-- (Evolution sendText com @menção), a cada minuto. Nada vai para cliente por aqui.
create table if not exists public.equipe_aviso_config (
  organizacao_id uuid primary key references public.organizacoes(id) on delete cascade,
  canal_id uuid references public.canais(id) on delete set null,
  grupo_jid text,
  grupo_nome text,
  ativo boolean not null default false,
  atualizado_em timestamptz not null default now()
);
create table if not exists public.equipe_avisos_grupo (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.organizacoes(id) on delete cascade,
  conversa_id uuid references public.conversas(id) on delete set null,
  contato_id uuid references public.contatos(id) on delete set null,
  atendente_id uuid references public.usuarios(id) on delete set null,
  motivo text not null,
  resumo text,
  texto text not null,
  status text not null default 'aguardando',   -- aguardando | enviado | falhou | cancelado
  tentativas integer not null default 0,
  erro text,
  criado_em timestamptz not null default now(),
  enviado_em timestamptz,
  message_id text
);
create index if not exists equipe_avisos_grupo_fila_idx on public.equipe_avisos_grupo (organizacao_id, status, criado_em);
create index if not exists equipe_avisos_grupo_conversa_idx on public.equipe_avisos_grupo (conversa_id, criado_em desc);
alter table public.equipe_aviso_config enable row level security;
alter table public.equipe_avisos_grupo enable row level security;
-- (sem políticas: só a função, com a chave de serviço, lê e escreve)

-- Enfileira um aviso para a equipe sobre uma conversa. Dedupe: o mesmo motivo na mesma conversa só repete depois de 24 h.
-- Grava a MENSAGEM pronta (formato do Theo); a função equipe-aviso manda uma por cliente, com a @menção do atendente quando ele tem telefone.
-- Devolve o id (ou o já existente).
create or replace function public.equipe_aviso_enfileirar(p_conversa uuid, p_atendente uuid, p_motivo text, p_resumo text default null)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  c record; u record; v_tel text; v_horas int; v_texto text; v_id uuid; v_resumo text;
begin
  select cv.id, cv.organizacao_id, cv.contato_id, coalesce(p_atendente, cv.atendente_id) as atendente_id,
         coalesce(ct.nome, 'cliente') as nome, coalesce(ct.telefone, '') as telefone
    into c
    from public.conversas cv left join public.contatos ct on ct.id = cv.contato_id
   where cv.id = p_conversa;
  if c.id is null then return null; end if;
  select id into v_id from public.equipe_avisos_grupo
   where conversa_id = p_conversa and motivo = p_motivo and status in ('aguardando', 'enviado') and criado_em > now() - interval '24 hours'
   order by criado_em desc limit 1;
  if v_id is not null then return v_id; end if;
  select nome, regexp_replace(coalesce(telefone, ''), '\D', '', 'g') as tel into u from public.usuarios where id = c.atendente_id;
  select greatest(0, round(extract(epoch from (now() - max(m.criado_em))) / 3600))::int into v_horas
    from public.mensagens m where m.conversa_id = p_conversa and m.direcao = 'entrada';
  v_resumo := nullif(left(regexp_replace(btrim(coalesce(p_resumo, '')), '\s+', ' ', 'g'), 240), '');
  -- a MENSAGEM inteira, no formato do dono (28/11: "Theo, supervisor IA, com um emoji de supervisor; abaixo 'marcação para a
  -- Juliana', sem o número dela; você tem um cliente sem resposta, o nome, o número e o motivo; e 'retorne esse cliente'").
  -- A marcação com @ precisa do telefone do atendente (usuarios.telefone): o WhatsApp mostra "@Juliana", não o número.
  -- Sem telefone, sai o nome em negrito. O número do CLIENTE sai inteiro (grupo interno da equipe).
  v_tel := regexp_replace(c.telefone, '\D', '', 'g');
  v_tel := case when length(v_tel) = 13 and left(v_tel, 2) = '55' then '(' || substr(v_tel, 3, 2) || ') ' || substr(v_tel, 5, 5) || '-' || right(v_tel, 4)
                when length(v_tel) = 12 and left(v_tel, 2) = '55' then '(' || substr(v_tel, 3, 2) || ') ' || substr(v_tel, 5, 4) || '-' || right(v_tel, 4)
                when v_tel <> '' then v_tel else 'sem número' end;
  v_texto := E'🧑‍💼 *Theo — Supervisor IA*\n\n'
          || 'Marcação para ' || case when u.tel is not null and length(u.tel) >= 10 then '@' || u.tel else '*' || coalesce(u.nome, 'equipe') || '*' end || E'\n\n'
          || E'Você tem um cliente sem resposta:\n'
          || '👤 *' || c.nome || E'*\n'
          || '📱 ' || v_tel || E'\n'
          || '💬 Motivo: ' || coalesce('"' || v_resumo || '"', 'o cliente escreveu e ninguém respondeu') || E'\n'
          || '⏱️ Sem resposta há ' || coalesce(v_horas, 0) || E' h\n\n'
          || E'Por favor, retorne esse cliente o quanto antes.\n'
          || '🔗 https://atenvo-cs4.pages.dev/whatsapp?conversa=' || p_conversa::text;
  insert into public.equipe_avisos_grupo (organizacao_id, conversa_id, contato_id, atendente_id, motivo, resumo, texto)
  values (c.organizacao_id, p_conversa, c.contato_id, c.atendente_id, p_motivo, v_resumo, v_texto)
  returning id into v_id;
  return v_id;
end
$function$;
comment on function public.equipe_aviso_enfileirar(uuid, uuid, text, text) is
  '28/11: aviso para a equipe no grupo do WhatsApp (mencionando o atendente) sobre um cliente sem resposta; 1 por motivo/conversa a cada 24 h.';

-- iris_sem_resposta_tick: quem a Iris não pode tocar passa a avisar a EQUIPE NO GRUPO (não marca mais "precisa de humano"
-- no sistema — dono 28/11: "essas notificações não saem mais no sistema"); o resumo é a última mensagem do cliente.
create or replace function public.iris_sem_resposta_tick(p_horas integer default 4, p_max integer default 60)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_sp timestamp := now() at time zone 'America/Sao_Paulo';
  v_min int := extract(hour from v_sp)::int * 60 + extract(minute from v_sp)::int;
  r record;
  v_res text;
  v_fila int := 0;
  v_grupo int := 0;
  v_pul int := 0;
  v_ultima text;
  v_id uuid;
  v_det jsonb := '[]'::jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtext('iris_sem_resposta_tick')) then
    return jsonb_build_object('ocupado', true);
  end if;
  if v_min < 7 * 60 + 30 or v_min >= 21 * 60 then
    return jsonb_build_object('fora_do_horario', true);
  end if;

  for r in
    with cand as (
      select s.id as sessao_id, s.conversa_id, s.status, s.etapa, s.canal_id, c.atendente_id,
             u.em as ult_em, u.direcao as ult_dir, u.texto as ult_texto
        from public.ia_sessoes s
        join public.conversas c on c.id = s.conversa_id
        join public.canais k on k.id = s.canal_id
        join public.bot_canal_config bcc on bcc.canal_id = s.canal_id
        cross join lateral (
          select coalesce(m.enviada_em, m.criado_em) as em, m.direcao::text as direcao,
                 case when m.tipo::text = 'texto' then m.conteudo else '[' || m.tipo::text || ']' end as texto
            from public.mensagens m
           where m.conversa_id = s.conversa_id and m.tipo::text not in ('nota_interna', 'sistema')
           order by coalesce(m.enviada_em, m.criado_em) desc limit 1
        ) u
       where s.status in ('ativa', 'pausada')
         and s.ultima_msg_cliente_em > now() - interval '30 days'
         and c.arquivada_em is null and c.status::text = 'aberta'
         and k.ativo and k.status_integracao::text = 'conectado'
         and not coalesce(k.envio_restrito, false) and k.conflito_com is null
         and bcc.ia_enabled and bcc.iris_config -> 'ativo' = 'true'::jsonb
         and not exists (select 1 from public.iris_retomada_fila f
                          where f.sessao_id = s.id and f.criado_em > now() - interval '24 hours')
         and not exists (select 1 from public.equipe_avisos_grupo g
                          where g.conversa_id = s.conversa_id and g.criado_em > now() - interval '24 hours')
    )
    select * from cand
     where ult_dir = 'entrada' and ult_em < now() - make_interval(hours => p_horas)
     order by ult_em asc
     limit p_max
  loop
    v_res := public.iris_assumir_enfileirar(r.conversa_id, 0);
    if v_res = 'enfileirada' then
      v_fila := v_fila + 1;
    elsif v_res in ('ja_respondida') or v_res like 'conversa_%' or v_res like 'erro:%' then
      v_pul := v_pul + 1;
    else
      -- a Iris não pode tocar (fechado, não elegível, irritado, representação, opt-out, desligada pela equipe…):
      -- a EQUIPE é avisada no grupo, com o atendente marcado e a última fala do cliente
      v_id := public.equipe_aviso_enfileirar(r.conversa_id, r.atendente_id, 'sem_resposta_' || left(v_res, 40), r.ult_texto);
      if v_id is not null then v_grupo := v_grupo + 1; else v_pul := v_pul + 1; end if;
    end if;
    v_det := v_det || jsonb_build_object('conversa', left(r.conversa_id::text, 8), 'res', v_res);
  end loop;
  return jsonb_build_object('enfileiradas', v_fila, 'avisos_grupo', v_grupo, 'puladas', v_pul, 'horas', p_horas, 'detalhe', v_det);
end
$function$;

-- a função (chave de serviço) precisa ler e escrever as duas tabelas; o front não (sem grant para authenticated)
grant select, insert, update, delete on public.equipe_aviso_config, public.equipe_avisos_grupo to service_role;
