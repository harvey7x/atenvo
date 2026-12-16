-- TELA DE LIGAÇÕES (dono 16/12): "cada chamada tem que ter 15 minutos de diferença entre a outra"; botões "realizada" e "não atendeu";
-- controle das ligações. Junta numa lista só as duas origens: atd_reunioes (a Agenda) e ligacoes_marcadas (as que a Allana combina).
-- Nada aqui manda mensagem para cliente nem para grupo.

alter table public.ligacoes_marcadas add column if not exists ligar_em timestamptz;
comment on column public.ligacoes_marcadas.ligar_em is 'Horário da ligação na fila do atendente (15 min entre uma e outra). O que o cliente pediu segue em dia/periodo/hora_preferida.';
alter table public.atd_reunioes add column if not exists resultado_em timestamptz;
alter table public.atd_reunioes add column if not exists resultado_por uuid references public.usuarios(id) on delete set null;

-- o horário que o cliente pediu: "10h", "11h30", "depois das 14 horas"; só o período = 9h ou 13h; "3h" da tarde = 15h
create or replace function public.ligacao_hora_pedida(p_dia date, p_periodo text, p_hora text)
returns timestamptz language plpgsql immutable set search_path to 'public', 'pg_temp' as $$
declare m text[] := regexp_match(coalesce(p_hora, ''), '(\d{1,2})\s*(?:h(?:oras|rs|r|s)?|:)?\s*(\d{2})?'); h int; mi int := 0;
begin
  h := case when p_periodo = 'manha' then 9 else 13 end;
  if m is not null and m[1]::int <= 23 then
    h := m[1]::int;
    if p_periodo = 'tarde' and h between 1 and 7 then h := h + 12; end if;
    if coalesce(m[2], '0')::int <= 59 then mi := coalesce(m[2], '0')::int; end if;
  end if;
  return (p_dia + make_time(h, mi, 0)) at time zone 'America/Sao_Paulo';
end $$;

-- o primeiro horário livre do atendente a partir do pedido, andando de 15 em 15 minutos
create or replace function public.ligacao_vaga(p_atendente uuid, p_quando timestamptz, p_ignorar uuid default null, p_duracao int default 15)
returns timestamptz language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare t timestamptz := p_quando; i int; d interval := make_interval(mins => greatest(coalesce(p_duracao, 15), 15));
begin
  if p_atendente is null or p_quando is null then return p_quando; end if;
  for i in 1..60 loop
    exit when not exists (select 1 from atd_reunioes r where r.responsavel_id = p_atendente and r.tipo = 'ligacao' and r.status = 'marcada'
                             and r.id is distinct from p_ignorar and r.inicio between p_quando - interval '9 hours' and p_quando + interval '24 hours'
                             and r.inicio < t + d and r.inicio + make_interval(mins => greatest(r.duracao_min, 15)) > t)
          and not exists (select 1 from ligacoes_marcadas l where l.atendente_id = p_atendente and l.status = 'marcada' and l.forma = 'ligacao'
                             and l.id is distinct from p_ignorar and l.ligar_em < t + d and l.ligar_em + interval '15 minutes' > t);
    t := t + interval '15 minutes';
  end loop;
  return t;
end $$;

-- as da Allana: o horário da fila é escolhido na hora em que a ligação é marcada, remarcada ou troca de atendente
create or replace function public.ligacoes_marcadas_fila() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if tg_op = 'UPDATE' and new.ligar_em is not null and new.dia = old.dia and new.periodo = old.periodo and new.forma = old.forma
     and new.hora_preferida is not distinct from old.hora_preferida and new.atendente_id is not distinct from old.atendente_id then return new; end if;
  new.ligar_em := public.ligacao_hora_pedida(new.dia, new.periodo, new.hora_preferida);
  if new.status = 'marcada' and new.forma = 'ligacao' and new.atendente_id is not null then
    perform pg_advisory_xact_lock(hashtext('agenda_ligacao:' || new.atendente_id::text));
    new.ligar_em := public.ligacao_vaga(new.atendente_id, new.ligar_em, new.id);
  end if;
  return new;
exception when others then   -- a fila nunca impede a Allana de marcar
  raise warning 'ligacoes_marcadas_fila: %', sqlerrm;
  return new;
end $$;
drop trigger if exists trg_ligacoes_marcadas_fila on public.ligacoes_marcadas;
create trigger trg_ligacoes_marcadas_fila before insert or update of dia, periodo, hora_preferida, atendente_id, forma on public.ligacoes_marcadas
  for each row execute function public.ligacoes_marcadas_fila();

-- as marcadas pela equipe na tela: menos de 15 minutos de outra não entra (a tela mostra o próximo horário livre)
create or replace function public.atd_reunioes_quinze_min() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_livre timestamptz;
begin
  if auth.uid() is null or new.tipo <> 'ligacao' or new.status <> 'marcada' or new.responsavel_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.inicio = old.inicio then return new; end if;
  perform pg_advisory_xact_lock(hashtext('agenda_ligacao:' || new.responsavel_id::text));
  v_livre := public.ligacao_vaga(new.responsavel_id, new.inicio, new.id, new.duracao_min);
  if v_livre <> new.inicio then
    raise exception 'horario_ocupado' using errcode = 'P0001', detail = to_char(v_livre at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI');
  end if;
  return new;
end $$;
drop trigger if exists atd_reunioes_quinze_min on public.atd_reunioes;
create trigger atd_reunioes_quinze_min before insert or update of inicio on public.atd_reunioes
  for each row execute function public.atd_reunioes_quinze_min();

-- as que já estavam marcadas: as de hoje em diante entram na fila na ordem; as antigas ficam com o horário pedido
do $$ declare r record; begin
  update public.ligacoes_marcadas set ligar_em = public.ligacao_hora_pedida(dia, periodo, hora_preferida)
   where ligar_em is null and (status <> 'marcada' or dia < (now() at time zone 'America/Sao_Paulo')::date);
  for r in select * from public.ligacoes_marcadas where ligar_em is null order by public.ligacao_hora_pedida(dia, periodo, hora_preferida), criado_em loop
    update public.ligacoes_marcadas set ligar_em = case when r.forma = 'ligacao'
      then public.ligacao_vaga(r.atendente_id, public.ligacao_hora_pedida(r.dia, r.periodo, r.hora_preferida), r.id)
      else public.ligacao_hora_pedida(r.dia, r.periodo, r.hora_preferida) end where id = r.id;
  end loop;
end $$;

-- a lista da tela: o administrador vê todas; o atendente, as dele
create or replace function public.ligacoes_lista(p_org uuid, p_ini timestamptz, p_fim timestamptz)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v_uid uuid := auth.uid(); v_papel text; v_admin boolean; v_res jsonb; v_detalhe boolean := p_fim - p_ini <= interval '7 days';
begin
  if v_uid is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  v_papel := public.assistente_papel(p_org, v_uid);
  if v_papel is null then raise exception 'sem_acesso' using errcode = 'insufficient_privilege'; end if;
  if p_fim - p_ini > interval '70 days' then raise exception 'periodo_grande'; end if;
  v_admin := v_papel = 'admin';
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'origem', x.origem, 'conversa_id', x.conversa_id, 'contato_id', x.contato_id,
           'cliente', coalesce(nullif(btrim(ct.nome), ''), 'Cliente'),
           'telefone', case when tel.n ~ '^\d{10,13}$' then tel.n end,
           'atendente_id', x.atendente_id, 'atendente', u.nome, 'meu', coalesce(x.atendente_id = v_uid, false),
           'quando', x.quando, 'pedido', x.pedido, 'duracao', x.duracao, 'forma', x.forma, 'status', x.status, 'assunto', x.assunto,
           'marcado_por', x.marcado_por, 'resultado_em', x.resultado_em, 'resultado_por', rp.nome,
           'sem_resposta', coalesce(st.n, 0), 'resumo', rs.texto) order by x.quando, x.id), '[]'::jsonb)
    into v_res
    from (
      select r.id, 'agenda' origem, r.conversa_id, r.contato_id, r.responsavel_id atendente_id, r.inicio quando, null::timestamptz pedido, r.duracao_min duracao,
             'ligacao' forma, case r.status when 'feita' then 'realizada' when 'faltou' then 'nao_atendeu' else r.status end status,
             coalesce(nullif(btrim(regexp_replace(coalesce(r.observacao, ''), '^Marcada pela [^:]+:\s*', '')), ''), r.titulo) assunto,
             case when r.observacao like 'Marcada pela Iris%' then 'Iris' else cp.nome end marcado_por, r.resultado_em, r.resultado_por
        from atd_reunioes r left join usuarios cp on cp.id = r.criado_por
       where r.organizacao_id = p_org and r.tipo = 'ligacao' and r.status <> 'cancelada' and r.inicio >= p_ini and r.inicio < p_fim
         and (v_admin or r.responsavel_id = v_uid)
      union all
      select l.id, 'allana', l.conversa_id, l.contato_id, l.atendente_id, l.ligar_em, public.ligacao_hora_pedida(l.dia, l.periodo, l.hora_preferida), 15,
             l.forma, case l.status when 'ligou' then 'realizada' else l.status end, l.motivo,
             case l.criado_por when 'allana' then 'Allana' when 'iris' then 'Iris' end, l.status_em, l.status_por
        from ligacoes_marcadas l
       where l.organizacao_id = p_org and l.status <> 'cancelada' and l.ligar_em >= p_ini and l.ligar_em < p_fim
         and (v_admin or l.atendente_id = v_uid)
      limit 2000) x
    left join contatos ct on ct.id = x.contato_id
    left join usuarios u on u.id = x.atendente_id
    left join usuarios rp on rp.id = x.resultado_por
    left join lateral (select regexp_replace(coalesce((select ci.valor_normalizado from contato_identidades ci where ci.contato_id = x.contato_id
                          and ci.tipo = 'whatsapp' and ci.valor_normalizado is not null order by ci.principal desc nulls last limit 1), ct.telefone, ''), '\D', '', 'g') n) tel on true
    -- quantas vezes este cliente já não atendeu antes desta (30 dias)
    left join lateral (select (select count(*) from atd_reunioes a where a.contato_id = x.contato_id and a.tipo = 'ligacao' and a.status = 'faltou' and a.inicio < x.quando and a.inicio > x.quando - interval '30 days')
                            + (select count(*) from ligacoes_marcadas b where b.contato_id = x.contato_id and b.status = 'nao_atendeu' and b.ligar_em < x.quando and b.ligar_em > x.quando - interval '30 days') n
                        where v_detalhe and x.contato_id is not null) st on true
    -- o resumo que a Allana escreveu ao passar o cliente (só nas listas curtas: a fila do dia)
    left join lateral (select left(btrim(regexp_replace(substring(n.conteudo from 'Resumo:\s*(.*)'), '\s*📞.*$', '')), 900) texto from mensagens n
                        where v_detalhe and n.conversa_id = x.conversa_id and n.tipo = 'nota_interna' and n.conteudo ~ 'passou este cliente' order by n.criado_em desc limit 1) rs on true;
  return jsonb_build_object('eh_admin', v_admin, 'ligacoes', v_res,
    'janelas', (select coalesce(jsonb_object_agg(j.usuario_id, jsonb_build_array(to_char(j.inicio, 'HH24:MI'), to_char(j.fim, 'HH24:MI'))), '{}'::jsonb) from agenda_janela_atendente j));
end $$;

-- o resultado: realizada, não atendeu, cancelada, ou de volta para marcada (clicou errado)
create or replace function public.ligacao_resultado(p_origem text, p_id uuid, p_resultado text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_uid uuid := auth.uid(); v_org uuid; v_dono uuid; v_criou uuid; v_status text; v_r jsonb;
begin
  if v_uid is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  if p_resultado is null or p_resultado not in ('realizada', 'nao_atendeu', 'cancelada', 'marcada') then return jsonb_build_object('erro', 'resultado_invalido'); end if;
  if p_origem = 'agenda' then
    select organizacao_id, responsavel_id, criado_por, status into v_org, v_dono, v_criou, v_status from atd_reunioes where id = p_id for update;
  elsif p_origem = 'allana' then
    select organizacao_id, atendente_id, null, status into v_org, v_dono, v_criou, v_status from ligacoes_marcadas where id = p_id for update;
  else return jsonb_build_object('erro', 'origem_invalida'); end if;
  if v_org is null then return jsonb_build_object('erro', 'nao_encontrada'); end if;
  if public.assistente_papel(v_org, v_uid) is null
     or not (public.assistente_papel(v_org, v_uid) = 'admin' or coalesce(v_dono = v_uid, false) or coalesce(v_criou = v_uid, false)) then
    return jsonb_build_object('erro', 'sem_permissao');
  end if;
  if p_origem = 'agenda' then
    update atd_reunioes set status = case p_resultado when 'realizada' then 'feita' when 'nao_atendeu' then 'faltou' else p_resultado end,
           resultado_em = case when p_resultado = 'marcada' then null else now() end, resultado_por = case when p_resultado = 'marcada' then null else v_uid end
     where id = p_id;
  elsif v_status = 'marcada' and p_resultado <> 'marcada' then
    -- o caminho de sempre: também encerra o lembrete e o aviso do sino
    v_r := public.ligacao_marcar_status(p_id, case p_resultado when 'realizada' then 'ligou' else p_resultado end);
    if v_r ? 'erro' then return v_r; end if;
  else
    begin
      update ligacoes_marcadas set status = case p_resultado when 'realizada' then 'ligou' else p_resultado end,
             status_em = case when p_resultado = 'marcada' then null else now() end, status_por = case when p_resultado = 'marcada' then null else v_uid end
       where id = p_id;
    exception when unique_violation then return jsonb_build_object('erro', 'ja_tem_outra'); end;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- mudar o dia ou a hora de uma ligação que ainda não aconteceu (a regra dos 15 minutos vale aqui também)
create or replace function public.ligacao_remarcar(p_origem text, p_id uuid, p_quando timestamptz)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_uid uuid := auth.uid(); v_org uuid; v_dono uuid; v_criou uuid; v_status text; v_livre timestamptz; v_loc timestamp := p_quando at time zone 'America/Sao_Paulo';
begin
  if v_uid is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  if p_quando is null or p_quando < now() - interval '1 minute' then return jsonb_build_object('erro', 'passado'); end if;
  if p_origem = 'agenda' then
    select organizacao_id, responsavel_id, criado_por, status into v_org, v_dono, v_criou, v_status from atd_reunioes where id = p_id and tipo = 'ligacao' for update;
  elsif p_origem = 'allana' then
    select organizacao_id, atendente_id, null, status into v_org, v_dono, v_criou, v_status from ligacoes_marcadas where id = p_id for update;
  else return jsonb_build_object('erro', 'origem_invalida'); end if;
  if v_org is null then return jsonb_build_object('erro', 'nao_encontrada'); end if;
  if public.assistente_papel(v_org, v_uid) is null
     or not (public.assistente_papel(v_org, v_uid) = 'admin' or coalesce(v_dono = v_uid, false) or coalesce(v_criou = v_uid, false)) then
    return jsonb_build_object('erro', 'sem_permissao');
  end if;
  if v_status <> 'marcada' then return jsonb_build_object('erro', 'ja_registrada'); end if;
  if v_dono is not null then
    perform pg_advisory_xact_lock(hashtext('agenda_ligacao:' || v_dono::text));
    v_livre := public.ligacao_vaga(v_dono, p_quando, p_id);
    if v_livre <> p_quando then return jsonb_build_object('erro', 'horario_ocupado', 'livre', to_char(v_livre at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI')); end if;
  end if;
  if p_origem = 'agenda' then update atd_reunioes set inicio = p_quando where id = p_id;
  else update ligacoes_marcadas set dia = v_loc::date, periodo = case when extract(hour from v_loc) < 12 then 'manha' else 'tarde' end, hora_preferida = to_char(v_loc, 'FMHH24"h"MI') where id = p_id; end if;
  return jsonb_build_object('ok', true);
end $$;

-- a que horas os clientes atendem (60 dias, a equipe toda): só contagem, sem nome de cliente
create or replace function public.ligacoes_horas(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is null or public.assistente_papel(p_org, auth.uid()) is null then raise exception 'sem_acesso' using errcode = 'insufficient_privilege'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('hora', h, 'atendidas', a, 'total', t) order by h), '[]'::jsonb) from (
    select extract(hour from q at time zone 'America/Sao_Paulo')::int h, count(*) filter (where ok) a, count(*) t from (
      select inicio q, status = 'feita' ok from atd_reunioes where organizacao_id = p_org and tipo = 'ligacao' and status in ('feita', 'faltou') and inicio > now() - interval '60 days'
      union all select coalesce(status_em, ligar_em), status = 'ligou' from ligacoes_marcadas where organizacao_id = p_org and status in ('ligou', 'nao_atendeu') and ligar_em > now() - interval '60 days') z group by 1) y);
end $$;

-- o painel do ícone da Allana passa a mostrar o mesmo horário da tela
do $$ declare v text := pg_get_functiondef('public.allana_dia_para(uuid,uuid)'::regprocedure); n text; begin
  if v ~ 'coalesce\(l\.ligar_em' then return; end if;
  n := replace(v, '(l.dia + make_time(', 'coalesce(l.ligar_em, (l.dia + make_time(');
  n := replace(n, 'at time zone ''America/Sao_Paulo'' as quando', 'at time zone ''America/Sao_Paulo'') as quando');
  if n = v or length(n) <> length(v) + 22 then raise exception 'allana_dia_para mudou: ajustar o horário à mão (% / %)', length(v), length(n); end if;
  execute n;
end $$;

revoke all on function public.ligacao_vaga(uuid, timestamptz, uuid, int), public.ligacao_hora_pedida(date, text, text), public.ligacoes_marcadas_fila(), public.atd_reunioes_quinze_min(),
  public.ligacoes_lista(uuid, timestamptz, timestamptz), public.ligacao_resultado(text, uuid, text), public.ligacao_remarcar(text, uuid, timestamptz), public.ligacoes_horas(uuid) from public, anon, authenticated;
grant execute on function public.ligacoes_lista(uuid, timestamptz, timestamptz), public.ligacao_resultado(text, uuid, text), public.ligacao_remarcar(text, uuid, timestamptz), public.ligacoes_horas(uuid) to authenticated, service_role;
