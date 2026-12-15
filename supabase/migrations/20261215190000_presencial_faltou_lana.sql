-- (dono, 15/12) NÃO COMPARECEU → A LANA CHAMA
-- "quando a gente marcar o cliente como não compareceu, a gente vai mandar uma mensagem para ele perguntando o motivo,
--  a Lana vai chamar, e se ele gostaria de remarcar um dia, um horário novo, e tentar convencer que o cliente vem aqui,
--  falar que a gente consegue ver se dá para tirar um bom valor, pode sair daqui com um troquinho também."
--
-- Como funciona:
--  1) presencial_comparecimento(…, 'faltou') põe a conversa do cliente na fila da Lana (allana_fila, tipo 'faltou',
--     prioridade alta, ~3 min). Quem envia é o tick da ponte (allana-ponte), dentro do horário 9–19h seg–sáb e no ritmo
--     por número da ponte. Desfazer a marcação antes de sair cancela a chamada.
--     Fica de fora: sem conversa no WhatsApp, opt-out, clientes de quem está em allana_ponte_config.atendentes_fora
--     (o Matheus: "os meus clientes tu não vai mexer"), ponte desligada ou faltou_ativo = false.
--  2) A Lana remarcou na agenda dela → evento 'agendou' → presencial_marcar_lana: o presencial volta para a agenda do
--     Atenvo, o card vai para "Reunião Marcada" e o aviso sai no grupo como qualquer marcação.
-- Requer 20261214120000_presencial_comparecimento.sql (colunas de comparecimento).

-- ---------------------------------------------------------------- fila da Lana: tipo, pedido e prioridade
alter table public.allana_fila add column if not exists tipo text not null default 'retomada';
alter table public.allana_fila add column if not exists nota text;
alter table public.allana_fila add column if not exists prioridade int not null default 0;
alter table public.allana_fila add column if not exists presencial_id uuid references public.presenciais(id) on delete set null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'allana_fila_tipo_check' and conrelid = 'public.allana_fila'::regclass) then
    alter table public.allana_fila add constraint allana_fila_tipo_check check (tipo in ('retomada', 'faltou'));
  end if;
end $$;
-- uma retomada por conversa (como antes) e uma chamada de "faltou" por presencial
drop index if exists public.allana_fila_uma_por_conversa;
create unique index if not exists allana_fila_uma_por_conversa on public.allana_fila (conversa_id) where status in ('agendada', 'enviada') and tipo = 'retomada';
create unique index if not exists allana_fila_faltou_um_por_presencial on public.allana_fila (presencial_id) where status in ('agendada', 'enviada') and tipo = 'faltou';

alter table public.allana_ponte_config add column if not exists faltou_ativo boolean not null default true;
alter table public.allana_ponte_config add column if not exists atendentes_fora uuid[] not null default '{}';
-- dono 11/12: "os meus clientes tu não vai mexer"
update public.allana_ponte_config set atendentes_fora = array(select u.id from public.usuarios u where u.email = 'matheusscontatto@gmail.com')
 where id = 1 and cardinality(atendentes_fora) = 0;

-- ---------------------------------------------------------------- o pedido para a Lana
create or replace function public.presencial_faltou_nota(p_nome text, p_quando timestamptz)
returns text language sql stable set search_path to 'public', 'pg_temp' as $$
  select format(
    '%s tinha atendimento presencial marcado no nosso escritório %s, às %s, e NÃO COMPARECEU. '
    'Mande UMA mensagem curta, carinhosa e sem cobrança: diga que sentimos a falta dele(a), pergunte se aconteceu alguma coisa (o motivo de não ter vindo) '
    'e se gostaria de remarcar para um novo dia e horário. Mostre com naturalidade que vale a pena vir: aqui no escritório a gente consegue ver se dá '
    'para tirar um bom valor, e ele(a) pode sair daqui com um troquinho também. '
    'Quando o cliente responder: acolha o motivo sem julgar; se quiser remarcar, ofereça até 3 horários livres da agenda (segunda a sexta, das 9h às 18h), '
    'confirme dia e hora com ele(a), marque na agenda e confirme dia, hora e endereço por escrito; depois passe para a equipe (handoff, motivo "Presencial remarcado"). '
    'Se ficar em dúvida, insista uma vez com gentileza mostrando a vantagem de vir; se não puder vir de jeito nenhum, siga o atendimento por aqui conforme o roteiro. '
    'NÃO mande o áudio de desculpas (#retomada).',
    coalesce(nullif(btrim(p_nome), ''), 'O cliente'),
    case when (p_quando at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date
         then 'hoje (' || public.presencial_na_txt(p_quando) || ')' else public.presencial_na_txt(p_quando) end,
    public.presencial_hora_txt(p_quando))
$$;
revoke all on function public.presencial_faltou_nota(text, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------- marcar compareceu / não compareceu (agora chama a Lana)
drop function if exists public.presencial_comparecimento(uuid, text);
create or replace function public.presencial_comparecimento(p_id uuid, p_valor text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_uid uuid := auth.uid(); v_p presenciais; v_cfg allana_ponte_config; v_conv conversas; v_quem text;
  v_quando timestamptz; v_motivo text;
begin
  select * into v_p from presenciais where id = p_id for update;
  if v_p.id is null or v_uid is null or not public.is_member(v_p.organizacao_id) then raise exception 'sem_permissao'; end if;
  if v_p.status <> 'marcado' then raise exception 'presencial_desmarcado'; end if;
  if p_valor is not null and p_valor not in ('veio', 'faltou') then raise exception 'valor_invalido'; end if;
  if p_valor is not null and v_p.quando > now() + interval '2 hours' then raise exception 'ainda_nao_chegou'; end if;
  update presenciais set comparecimento = p_valor,
         comparecimento_em = case when p_valor is null then null else now() end,
         comparecimento_por = case when p_valor is null then null else v_uid end,
         alterado_por = v_uid, atualizado_em = now()
   where id = p_id;

  -- deixou de ser "faltou" antes da Lana chamar: cancela a chamada
  if p_valor is distinct from 'faltou' then
    update allana_fila set status = 'cancelada', erro = 'comparecimento_mudou'
     where presencial_id = p_id and tipo = 'faltou' and status = 'agendada';
    return jsonb_build_object('ok', true, 'lana', 'nao');
  end if;
  if v_p.comparecimento = 'faltou' then
    return jsonb_build_object('ok', true, 'lana', coalesce((select case f.status when 'agendada' then 'vai_chamar' when 'enviada' then 'ja_chamou' end
                                                            from allana_fila f where f.presencial_id = p_id and f.tipo = 'faltou' and f.status in ('agendada', 'enviada')
                                                            order by f.id desc limit 1), 'nao'));
  end if;

  -- a Lana chama o cliente que não veio
  select * into v_cfg from allana_ponte_config where id = 1;
  select cv.* into v_conv from conversas cv
   where cv.contato_id = v_p.contato_id and cv.organizacao_id = v_p.organizacao_id and cv.canal_id is not null
   order by cv.ultima_interacao_em desc nulls last limit 1;
  v_motivo := case
    when v_cfg.id is null or not v_cfg.ativo then 'ponte_desligada'
    when not v_cfg.faltou_ativo then 'desligado'
    when v_conv.id is null then 'sem_conversa'
    when v_conv.atendente_id = any (v_cfg.atendentes_fora) then 'cliente_reservado'
    when exists (select 1 from wa_optout o where o.contato_id = v_p.contato_id)
      or exists (select 1 from atd_wa_optout o where o.contato_id = v_p.contato_id) then 'opt_out'
  end;
  if v_motivo is not null then return jsonb_build_object('ok', true, 'lana', 'nao', 'motivo', v_motivo); end if;

  -- a retomada comum que estivesse esperando para este cliente sai da fila: a chamada do presencial vale mais
  update allana_fila set status = 'cancelada', erro = 'virou_faltou' where conversa_id = v_conv.id and tipo = 'retomada' and status = 'agendada';
  v_quando := now() + interval '3 minutes';
  insert into allana_fila (conversa_id, canal_id, agendar_para, status, lote, tipo, nota, prioridade, presencial_id)
  values (v_conv.id, v_conv.canal_id, v_quando, 'agendada', 'faltou', 'faltou',
          public.presencial_faltou_nota(v_p.cliente_nome, v_p.quando), 10, p_id)
  on conflict do nothing;

  select coalesce(nullif(btrim(u.nome), ''), 'equipe') into v_quem from usuarios u where u.id = v_uid;
  insert into mensagens (organizacao_id, conversa_id, direcao, tipo, conteudo, autor_id, origem, status, metadados)
  values (v_p.organizacao_id, v_conv.id, 'saida', 'nota_interna',
          format('❌ %s marcou que o cliente NÃO COMPARECEU ao presencial %s, às %s.%s🤖 A Lana vai chamar no WhatsApp para saber o motivo e remarcar.',
                 v_quem, public.presencial_na_txt(v_p.quando), public.presencial_hora_txt(v_p.quando), chr(10)),
          null, 'bot', 'enviada', jsonb_build_object('fluxo', 'allana', 'agente', 'lana', 'presencial_id', p_id));
  return jsonb_build_object('ok', true, 'lana', 'vai_chamar', 'quando', v_quando);
end $function$;
revoke all on function public.presencial_comparecimento(uuid, text) from public, anon, authenticated;
grant execute on function public.presencial_comparecimento(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------- a Lana marcou/remarcou → agenda do Atenvo
create or replace function public.presencial_marcar_lana(p_conversa uuid, p_quando timestamptz)
returns text language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_conv conversas; v_nome text; v_p presenciais; v_id uuid; v_faltou boolean;
  v_opp uuid; v_funil uuid; v_col_atual uuid; v_ordem_atual int; v_reuniao uuid; v_ordem_reuniao int;
  v_quem constant text := 'Lana (IA)';
begin
  select * into v_conv from conversas where id = p_conversa;
  if v_conv.id is null or v_conv.contato_id is null then return 'conversa_nao_existe'; end if;
  if p_quando is null or p_quando < now() then return 'no_passado'; end if;
  if p_quando > now() + interval '400 days' then return 'longe_demais'; end if;
  select coalesce(nullif(btrim(c.nome), ''), c.telefone, 'Cliente') into v_nome from contatos c where c.id = v_conv.contato_id;

  -- já tem presencial marcado para a frente: é remarcação
  select * into v_p from presenciais p where p.contato_id = v_conv.contato_id and p.status = 'marcado' and p.quando >= now()
   order by p.quando limit 1 for update;
  if v_p.id is not null then
    if v_p.quando = p_quando then return 'ja_marcado'; end if;
    update presenciais set quando = p_quando, atualizado_em = now() where id = v_p.id;
    update presenciais_avisos a set texto = public.presencial_texto('marcado', v_p.cliente_nome, p_quando,
             coalesce((select nullif(btrim(u.nome), '') from usuarios u where u.id = v_p.marcado_por), v_quem))
     where a.presencial_id = v_p.id and a.tipo = 'marcado' and a.status = 'pendente';
    if not found then
      insert into presenciais_avisos (organizacao_id, presencial_id, tipo, texto)
      values (v_p.organizacao_id, v_p.id, 'remarcado', public.presencial_texto('remarcado', v_p.cliente_nome, p_quando, v_quem));
    end if;
    return 'remarcado';
  end if;

  v_faltou := exists (select 1 from presenciais p where p.contato_id = v_conv.contato_id and p.comparecimento = 'faltou'
                        and p.quando > now() - interval '30 days');
  select o.id, o.funil_id, o.coluna_id into v_opp, v_funil, v_col_atual from oportunidades o
   where o.organizacao_id = v_conv.organizacao_id and o.contato_id = v_conv.contato_id and o.status = 'em_andamento'
   order by o.criado_em desc limit 1;
  insert into presenciais (organizacao_id, contato_id, oportunidade_id, cliente_nome, quando, observacao, marcado_por)
  values (v_conv.organizacao_id, v_conv.contato_id, v_opp, v_nome, p_quando,
          case when v_faltou then 'Remarcado pela Lana (IA) depois que o cliente não compareceu (ele escolheu o dia e o horário).'
               else 'Marcado pela Lana (IA) com o cliente (ele escolheu o dia e o horário).' end, null)
  returning id into v_id;
  -- Kanban: "Reunião Marcada" — só puxa para frente (igual à marcação da equipe)
  if v_opp is not null then
    select fc.id, fc.ordem into v_reuniao, v_ordem_reuniao from funil_colunas fc
     where fc.funil_id = v_funil and not fc.arquivada and upper(fc.nome) like 'REUNI%' order by fc.ordem limit 1;
    select fc.ordem into v_ordem_atual from funil_colunas fc where fc.id = v_col_atual;
    if v_reuniao is not null and coalesce(v_ordem_atual, -1) < v_ordem_reuniao then
      update oportunidades set coluna_id = v_reuniao where id = v_opp and status = 'em_andamento';
    end if;
  end if;
  insert into presenciais_avisos (organizacao_id, presencial_id, tipo, texto)
  values (v_conv.organizacao_id, v_id, 'marcado', public.presencial_texto('marcado', v_nome, p_quando, v_quem));
  return 'marcado';
end $function$;
revoke all on function public.presencial_marcar_lana(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.presencial_marcar_lana(uuid, timestamptz) to service_role;
