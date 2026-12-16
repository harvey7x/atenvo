-- 16/12 — ícone da Allana, parte 2: PERGUNTAS da equipe ("o que falta da dona Maria?"). Nasce DESLIGADA (perguntas_ativas = false):
-- gasta o mesmo saldo que atende os clientes, então só liga com o ok do dono. LIGAR: update allana_ponte_config set perguntas_ativas = true where id = 1;
alter table public.allana_ponte_config
  add column if not exists perguntas_ativas boolean not null default false,
  add column if not exists perguntas_liberados uuid[] not null default '{}',      -- quem já usa antes de ligar para todos
  add column if not exists perguntas_limite_dia int not null default 30,          -- perguntas por pessoa por dia
  add column if not exists perguntas_saldo_min numeric not null default 10;       -- abaixo disso, o saldo fica só para os clientes

create table if not exists public.allana_balao_sessoes (
  usuario_id uuid primary key references public.usuarios(id) on delete cascade,
  organizacao_id uuid not null references public.organizacoes(id) on delete cascade,
  historico jsonb not null default '[]'::jsonb,
  atualizado_em timestamptz not null default now()
);
alter table public.allana_balao_sessoes enable row level security;   -- sem policy: só a função (service_role)
revoke all on public.allana_balao_sessoes from anon, authenticated;
grant select, insert, update, delete on public.allana_balao_sessoes to service_role;

-- a mesma lista do dia, para quem a função disser (a tela chama allana_dia, que usa a pessoa logada)
create or replace function public.allana_dia_para(p_org uuid, p_ator uuid)
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := p_ator; v_papel text; v_admin boolean;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_lig jsonb; v_pre jsonb; v_cli jsonb;
begin
  if v_uid is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  v_papel := public.assistente_papel(p_org, v_uid);
  if v_papel is null then raise exception 'sem_acesso' using errcode = 'insufficient_privilege'; end if;
  v_admin := v_papel = 'admin';

  -- ligações marcadas sem baixa (as de hoje e as dos últimos 3 dias que ninguém registrou)
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'conversa_id', x.conversa_id, 'cliente', x.cliente, 'atendente', x.atendente,
           'meu', x.atendente_id = v_uid, 'quando', x.quando, 'hora', x.hora_preferida, 'periodo', x.periodo, 'forma', x.forma) order by x.quando, x.id), '[]'::jsonb)
    into v_lig
    from (select l.id, l.conversa_id, l.atendente_id, l.hora_preferida, l.periodo, l.forma,
                 coalesce(nullif(btrim(ct.nome), ''), 'Cliente') cliente, u.nome atendente,
                 (l.dia + make_time(case when h.m is not null and h.m[1]::int <= 23 then h.m[1]::int when l.periodo = 'manha' then 9 else 13 end,
                                    case when h.m is not null and coalesce(h.m[2], '0')::int <= 59 then coalesce(h.m[2], '0')::int else 0 end, 0))
                   at time zone 'America/Sao_Paulo' as quando
            from ligacoes_marcadas l
            cross join lateral (select regexp_match(l.hora_preferida, '^\s*(\d{1,2})\s*(?:h|:|horas|$)\s*(\d{2})?') m) h
            left join contatos ct on ct.id = l.contato_id
            left join usuarios u on u.id = l.atendente_id
           where l.organizacao_id = p_org and l.status = 'marcada' and l.dia between v_hoje - 3 and v_hoje
             and (v_admin or l.atendente_id = v_uid)
           order by l.dia desc, l.id limit 100) x;

  -- presenciais de hoje que ainda não têm "compareceu / não compareceu"
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'conversa_id', x.conversa_id, 'cliente', x.cliente, 'atendente', x.atendente,
           'meu', x.dono = v_uid, 'quando', x.quando) order by x.quando, x.id), '[]'::jsonb)
    into v_pre
    from (select p.id, p.quando, cv.id conversa_id, coalesce(cv.atendente_id, ct.responsavel_id) dono, u.nome atendente,
                 coalesce(nullif(btrim(p.cliente_nome), ''), nullif(btrim(ct.nome), ''), 'Cliente') cliente
            from presenciais p
            left join contatos ct on ct.id = p.contato_id
            left join lateral (select c.id, c.atendente_id from conversas c where c.contato_id = p.contato_id and c.organizacao_id = p_org
                                order by c.ultima_interacao_em desc nulls last limit 1) cv on true
            left join usuarios u on u.id = coalesce(cv.atendente_id, ct.responsavel_id)
           where p.organizacao_id = p_org and p.status = 'marcado' and p.comparecimento is null
             and p.quando >= v_hoje::timestamp at time zone 'America/Sao_Paulo'
             and p.quando < (v_hoje + 1)::timestamp at time zone 'America/Sao_Paulo'
             and (v_admin or coalesce(cv.atendente_id, ct.responsavel_id) = v_uid)
           limit 100) x;

  -- clientes com a vez da equipe: a Allana passou e ninguém falou depois, ou a última mensagem é do cliente (24 h, 10+ min).
  -- Fora: quem a Allana ainda atende ou já tem na fila para chamar, conversa fechada/arquivada, mensagem de despedida ("ok",
  -- "obrigado") e, entre os passados, quem já tem visita ou ligação marcada (aparece nas outras listas quando chegar o dia).
  with base as (
    select c.id, c.atendente_id, c.contato_id, ct.nome, ac.status lana, ac.atualizado_em passou_em, um.direcao, um.criado_em ult_em, um.conteudo, um.tipo
      from conversas c
      join contatos ct on ct.id = c.contato_id
      left join allana_conversas ac on ac.conversa_id = c.id
      join lateral (select m.direcao, m.criado_em, m.conteudo, m.tipo from mensagens m
                     where m.conversa_id = c.id and m.tipo <> 'nota_interna' order by m.criado_em desc limit 1) um on true
     where c.organizacao_id = p_org and c.atendente_id is not null and (v_admin or c.atendente_id = v_uid)
       and c.status = 'aberta' and c.arquivada_em is null and c.ultima_interacao_em > now() - interval '3 days'
       and coalesce(ac.status, '') <> 'ativa'
       and not exists (select 1 from allana_fila f where f.conversa_id = c.id and f.status = 'agendada')
  ), marc as (
    select b.*, (b.lana = 'equipe' and b.passou_em > now() - interval '3 days'
                 and not exists (select 1 from mensagens h where h.conversa_id = b.id and h.direcao = 'saida' and h.tipo <> 'nota_interna'
                                   and (h.autor_id is not null or h.origem = 'telefone') and h.criado_em > b.passou_em - interval '5 minutes')
                 and not exists (select 1 from presenciais p where p.contato_id = b.contato_id and p.status = 'marcado' and p.comparecimento is null
                                   and p.quando >= v_hoje::timestamp at time zone 'America/Sao_Paulo')
                 and not exists (select 1 from ligacoes_marcadas l where l.contato_id = b.contato_id and l.status = 'marcada' and l.dia >= v_hoje)) passado
      from base b
  ), fila as (
    select m.*, case when m.passado then 'passado' else 'esperando' end motivo_fila,
           case when m.passado then m.passou_em else m.ult_em end desde
      from marc m
     where m.passado
        or (m.direcao = 'entrada' and m.ult_em between now() - interval '24 hours' and now() - interval '10 minutes'
            and not (m.tipo = 'texto' and btrim(lower(coalesce(m.conteudo, ''))) ~ '^(ok|okay|t[aá]( bom)?|blz|beleza|certo|combinado|(muito )?obrigad[oa]|obg|valeu|de nada|am[eé]m|👍|🙏|❤️|😊|[[:punct:][:space:]])+$'))
  )
  select jsonb_build_object(
           'passados', count(*) filter (where motivo_fila = 'passado'), 'passados_meus', count(*) filter (where motivo_fila = 'passado' and atendente_id = v_uid),
           'esperando', count(*) filter (where motivo_fila = 'esperando'), 'esperando_meus', count(*) filter (where motivo_fila = 'esperando' and atendente_id = v_uid),
           'lista', coalesce((select jsonb_agg(jsonb_build_object('conversa_id', y.id, 'cliente', coalesce(nullif(btrim(y.nome), ''), 'Cliente'), 'atendente', u.nome,
                                'meu', y.atendente_id = v_uid, 'tipo', y.motivo_fila, 'desde', y.desde,
                                'resumo', case when y.motivo_fila = 'passado' then (select left(btrim(substring(n2.conteudo from 'Resumo:\s*(.*)')), 160) from mensagens n2
                                   where n2.conversa_id = y.id and n2.tipo = 'nota_interna' and n2.conteudo ~ 'passou este cliente' order by n2.criado_em desc limit 1) end) order by y.desde)
                                from (select f.*, row_number() over (partition by f.motivo_fila, f.atendente_id order by f.desde) n from fila f) y
                                left join usuarios u on u.id = y.atendente_id where y.n <= 30), '[]'::jsonb))
    into v_cli from fila;

  return jsonb_build_object('agora', now(), 'eh_admin', v_admin, 'ligacoes', v_lig, 'presenciais', v_pre, 'clientes', v_cli);
end
$function$;
revoke all on function public.allana_dia_para(uuid, uuid) from public, anon, authenticated;
grant execute on function public.allana_dia_para(uuid, uuid) to service_role;

create or replace function public.allana_dia(p_org uuid)
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  return public.allana_dia_para(p_org, v_uid) || jsonb_build_object('perguntas',
    coalesce((select c.perguntas_ativas or v_uid = any (c.perguntas_liberados) from allana_ponte_config c where c.id = 1), false));
end
$function$;
revoke all on function public.allana_dia(uuid) from public, anon;
grant execute on function public.allana_dia(uuid) to authenticated, service_role;

-- texto de mensagem sem dado sensível: fala de senha some; e-mail, CPF, telefone e palavra com letra+número (senha solta) mascarados
create or replace function public.assistente_mensagem(p_tipo text, p_txt text, p_max int default 280, p_automatica boolean default false)
 returns text language sql immutable set search_path to 'public', 'pg_temp'
as $function$
  select case
    when coalesce(btrim(p_txt), '') = '' then '[' || case p_tipo when 'audio' then 'áudio' when 'imagem' then 'imagem' when 'video' then 'vídeo' when 'documento' then 'documento' else p_tipo end || ']'
    when not p_automatica and p_txt ~* 'senha' then   -- a Allana e o robô só PEDEM a senha, nunca a escrevem
      '[mensagem com senha]'
    else left(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(p_txt, '\s+', ' ', 'g'),
           '[[:alnum:]._%+-]+@([[:alnum:].-]+)?', '••••', 'g'),
           '\(?\d[\d.,\-/ ()]{5,}\d', '••••', 'g'),
           '(^|\s)(?=\S*\d)(?=\S*[[:alpha:]])(?!\d{1,2}h\d{0,2}\M)[^\s/]{7,}', '\1••••', 'g')), p_max) end
$function$;

-- uma conversa para a Allana ler e responder: só de cliente da própria pessoa (o administrador, qualquer um)
create or replace function public.assistente_conversa(p_org uuid, p_ator uuid, p_conversa uuid)
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_papel text := public.assistente_papel(p_org, p_ator); c record; v jsonb;
begin
  if v_papel is null then raise exception 'sem_acesso' using errcode = 'insufficient_privilege'; end if;
  select cv.id, cv.contato_id, ct.nome, coalesce(ct.responsavel_id, cv.atendente_id) dono, cv.atendente_id, ac.status lana into c
    from conversas cv join contatos ct on ct.id = cv.contato_id left join allana_conversas ac on ac.conversa_id = cv.id
   where cv.id = p_conversa and cv.organizacao_id = p_org;
  if c.id is null or (v_papel <> 'admin' and c.dono is distinct from p_ator and c.atendente_id is distinct from p_ator) then
    return jsonb_build_object('erro', 'nao_encontrado'); end if;
  select jsonb_build_object(
    'cliente', public.assistente_nome_cliente(c.nome),
    'responsavel', coalesce(public.assistente_nome_usuario(c.dono), 'Sem dono'),
    'quem_atende', case when c.lana = 'ativa' then 'Allana' else 'equipe' end,
    'etapa', (select coalesce(fc.nome, o.status::text) from oportunidades o left join funil_colunas fc on fc.id = o.coluna_id
               where o.contato_id = c.contato_id and o.organizacao_id = p_org order by (o.status = 'em_andamento') desc, o.atualizado_em desc limit 1),
    'ligacao_marcada', (select jsonb_build_object('dia', to_char(l.dia, 'DD/MM'), 'hora', l.hora_preferida, 'periodo', l.periodo) from ligacoes_marcadas l
               where l.contato_id = c.contato_id and l.status = 'marcada' order by l.dia desc limit 1),
    'presencial_marcado', (select to_char(p.quando at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') from presenciais p
               where p.contato_id = c.contato_id and p.status = 'marcado' and p.comparecimento is null order by p.quando desc limit 1),
    'arquivos_do_cliente', (select jsonb_object_agg(t, n) from (select m.tipo::text t, count(*) n from mensagens m
               where m.conversa_id = c.id and m.direcao = 'entrada' and m.tipo::text in ('imagem', 'documento') group by 1) a),
    'resumos_da_allana', (select jsonb_agg(x.r) from (select to_char(n.criado_em at time zone 'America/Sao_Paulo', 'DD/MM') || ': ' || left(btrim(substring(n.conteudo from 'Resumo:\s*(.*)')), 400) r
               from mensagens n where n.conversa_id = c.id and n.tipo = 'nota_interna' and n.conteudo ~ 'passou este cliente' order by n.criado_em desc limit 2) x),
    'mensagens', (select jsonb_agg(jsonb_build_object('em', y.em, 'quem', y.quem, 'texto', y.texto) order by y.criado_em) from (
               select m.criado_em, to_char(m.criado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') em,
                      case when m.direcao = 'entrada' then 'cliente' when m.autor_id is not null or m.origem = 'telefone' then 'equipe'
                           when m.metadados->>'fluxo' = 'allana' then 'Allana' else 'robô' end quem,
                      public.assistente_mensagem(m.tipo::text, m.conteudo, 280, m.direcao = 'saida' and m.autor_id is null and coalesce(m.origem, '') = 'bot') texto
                 from mensagens m where m.conversa_id = c.id and m.tipo::text not in ('sistema', 'nota_interna') order by m.criado_em desc limit 40) y)
  ) into v;
  return v;
end
$function$;
revoke all on function public.assistente_conversa(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.assistente_conversa(uuid, uuid, uuid) to service_role;
revoke all on function public.assistente_mensagem(text, text, int, boolean) from public, anon, authenticated;
grant execute on function public.assistente_mensagem(text, text, int, boolean) to service_role;
