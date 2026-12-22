-- (22/12, dono) "Se a Lana está conversando com alguém, a gente não pode conseguir mandar mensagem… só quando a gente
-- interrompeu o atendimento dela. Aí a gente pode reativar, só que eu tenho que saber o que ela vai falar."
--   allana_atendendo        = a Allana está com a conversa agora → a tela e o envio (evolution-send) travam a equipe
--   allana_reativar_pode    = confere quem pediu e se dá para reativar (antes de mandar a mensagem escolhida)
--   allana_reativar_gravar  = tira a marca de assumido, volta a conversa para ela e deixa escrito na conversa o que ela falou
-- reativada_pendente: ela só volta a responder quando o CLIENTE escrever (a ponte manda a conversa inteira para ela ler antes).
alter table public.allana_conversas add column if not exists reativada_em timestamptz;
alter table public.allana_conversas add column if not exists reativada_pendente boolean not null default false;

create or replace function public.allana_atendendo(p_conversa uuid)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce((
    select ac.status = 'ativa' and coalesce((select c.ativo from public.allana_ponte_config c where c.id = 1), false)
           and not public.allana_assumido(p_conversa) and not public.allana_cliente_fechado(p_conversa)
           -- ela já passou o cliente para a equipe e não falou mais: é da equipe
           and not exists (select 1 from public.mensagens n where n.conversa_id = p_conversa and n.tipo = 'nota_interna'
                             and n.conteudo like '🤖 Allana passou este cliente para a equipe%'
                             and n.criado_em > greatest(ac.reativada_em, (select max(l.criado_em) from public.mensagens l where l.conversa_id = p_conversa
                                   and l.direcao = 'saida' and l.tipo <> 'nota_interna' and l.metadados->>'fluxo' = 'allana'), '-infinity'::timestamptz))
      from public.allana_conversas ac where ac.conversa_id = p_conversa), false)
$$;
revoke all on function public.allana_atendendo(uuid) from public, anon, authenticated;
grant execute on function public.allana_atendendo(uuid) to service_role;

create or replace function public.allana_assumido_estado(p_conversa uuid)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select jsonb_build_object('assumido', a.conversa_id is not null, 'por_nome', a.por_nome, 'em', a.em,
           'allana', ac.status, 'atendendo', public.allana_atendendo(p_conversa),
           'reativada_em', case when ac.reativada_pendente then ac.reativada_em end)
    from (select 1) x left join public.allana_assumidos a on a.conversa_id = p_conversa
         left join public.allana_conversas ac on ac.conversa_id = p_conversa
   where exists (select 1 from public.conversas c join public.organizacao_usuarios ou on ou.organizacao_id = c.organizacao_id
                  where c.id = p_conversa and ou.usuario_id = auth.uid() and ou.status::text = 'ativo')
$$;

create or replace function public.allana_reativar_pode(p_conversa uuid, p_usuario uuid)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select case
    when c.id is null then 'conversa_nao_encontrada'
    when not exists (select 1 from public.organizacao_usuarios ou where ou.organizacao_id = c.organizacao_id and ou.usuario_id = p_usuario and ou.status::text = 'ativo') then 'sem_permissao'
    when not coalesce((select g.ativo from public.allana_ponte_config g where g.id = 1), false) then 'allana_desligada'
    when public.allana_cliente_fechado(p_conversa) then 'cliente_fechado'
    when exists (select 1 from public.wa_optout o where o.contato_id = c.contato_id) or exists (select 1 from public.atd_wa_optout o where o.contato_id = c.contato_id) then 'nao_incomodar'
    when not public.allana_assumido(p_conversa) and not exists (select 1 from public.allana_conversas a where a.conversa_id = p_conversa) then 'allana_nao_conhece'
    when public.allana_atendendo(p_conversa) then 'ja_esta_atendendo'
  end
  from (select 1) x left join public.conversas c on c.id = p_conversa
$$;
revoke all on function public.allana_reativar_pode(uuid, uuid) from public, anon, authenticated;
grant execute on function public.allana_reativar_pode(uuid, uuid) to service_role;

create or replace function public.allana_reativar_gravar(p_conversa uuid, p_usuario uuid, p_mensagem text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare c public.conversas%rowtype; v_nome text; v_msg text := nullif(btrim(coalesce(p_mensagem, '')), ''); v_status text;
begin
  select * into c from public.conversas where id = p_conversa;
  if c.id is null then raise exception 'conversa_nao_encontrada'; end if;
  select coalesce(nullif(trim(u.nome), ''), 'A equipe') into v_nome from public.usuarios u where u.id = p_usuario;
  delete from public.allana_assumidos where conversa_id = p_conversa;
  insert into public.allana_conversas (conversa_id, canal_id, status, origem, reativada_em, reativada_pendente)
  values (p_conversa, c.canal_id, 'ativa', 'reativada', now(), true)
  on conflict (conversa_id) do update set status = 'ativa', origem = 'reativada', reativada_em = now(), reativada_pendente = true, ultimo_erro = null, atualizado_em = now()
  returning status into v_status;
  if v_status <> 'ativa' then raise exception 'nao_reativou'; end if;
  -- quem está acompanhando o cliente continua vendo a conversa na lista
  update public.conversas set iris_esconde_ate = null where id = p_conversa and iris_esconde_ate is not null;
  insert into public.mensagens (conversa_id, organizacao_id, direcao, tipo, conteudo, status, autor_id, metadados)
  values (p_conversa, c.organizacao_id, 'saida', 'nota_interna',
          coalesce(v_nome, 'A equipe') || ' reativou a Allana. ' || case when v_msg is null
            then 'Ela não mandou nada agora: volta a responder quando o cliente escrever.'
            else 'Ela mandou: "' || left(v_msg, 600) || '"' || E'\nQuando o cliente responder, ela lê a conversa toda e continua.' end,
          'enviada', p_usuario, jsonb_build_object('fluxo', 'allana_devolver'));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.allana_reativar_gravar(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.allana_reativar_gravar(uuid, uuid, text) to service_role;

-- a tela antiga (aberta desde antes) ainda chama "devolver": passa a fazer o mesmo que "ela espera o cliente escrever"
create or replace function public.allana_devolver_cliente(p_conversa uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_uid uuid := auth.uid(); v_erro text;
begin
  if v_uid is null then raise exception 'sem_permissao'; end if;
  v_erro := public.allana_reativar_pode(p_conversa, v_uid);
  if v_erro is not null then raise exception '%', v_erro; end if;
  return public.allana_reativar_gravar(p_conversa, v_uid, null);
end $$;

-- a fila automática não chama quem foi reativado e ainda espera o cliente escrever (ela falaria sem ninguém saber o quê)
create or replace function public.trg_allana_fila_reativada()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if new.status = 'agendada' and new.tipo in ('assumir', 'retomada')
     and exists (select 1 from public.allana_conversas a where a.conversa_id = new.conversa_id and a.status = 'ativa' and a.reativada_pendente) then
    new.status := 'cancelada'; new.erro := 'guarda: reativada, esperando o cliente escrever';
  end if;
  return new;
end $$;
revoke all on function public.trg_allana_fila_reativada() from public, anon, authenticated;
drop trigger if exists trg_allana_fila_reativada on public.allana_fila;
create trigger trg_allana_fila_reativada before insert on public.allana_fila for each row execute function public.trg_allana_fila_reativada();

CREATE OR REPLACE FUNCTION public.roteamento_lana_entregar(p_conversa uuid, p_status text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  cfg record;
  v_org uuid; v_contato uuid; v_dono uuid; v_novo uuid;
  v_atd uuid[];
  v_bom boolean := false;
  v_resumo text;
  v_motivo text;
  v_total integer; v_mat integer; v_bons integer; v_mat_bons integer;
  v_peso_mat numeric;
begin
  select cv.organizacao_id, cv.contato_id into v_org, v_contato from public.conversas cv where cv.id = p_conversa;
  if v_org is null then return null; end if;
  select c.* into cfg from public.roteamento_matheus_config c where c.organizacao_id = v_org and c.lana_ativo;
  if cfg.organizacao_id is null then
    update public.conversas set iris_esconde_ate = null where id = p_conversa and iris_esconde_ate is not null;
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtext('roteamento_lana:' || v_org::text));
  select ct.responsavel_id into v_dono from public.contatos ct where ct.id = v_contato;
  select array_agg(k::uuid) into v_atd
    from jsonb_object_keys(cfg.lana_pesos) k
   where exists (select 1 from public.organizacao_usuarios ou where ou.organizacao_id = v_org and ou.usuario_id = k::uuid and ou.status = 'ativo');

  select m.autor_id into v_novo
    from public.mensagens m
   where m.conversa_id = p_conversa and m.direcao = 'saida' and m.autor_id is not null and m.tipo <> 'nota_interna'
     and m.criado_em > now() - interval '15 minutes' and m.autor_id = any (coalesce(v_atd, '{}'))
   order by m.criado_em desc limit 1;
  -- (22/12) agora é preciso ASSUMIR antes de escrever: quem assumiu fica com o cliente, como ficava quem escrevia
  if v_novo is null then
    select a.por into v_novo from public.allana_assumidos a
     where a.conversa_id = p_conversa and a.em > now() - interval '15 minutes' and a.por = any (coalesce(v_atd, '{}'));
  end if;

  if v_novo is not null then
    v_motivo := 'equipe_assumiu';
  elsif p_status <> 'equipe' or v_atd is null or array_length(v_atd, 1) < 2
        or exists (select 1 from public.oportunidades o where o.contato_id = v_contato and o.status = 'ganho')
        or exists (select 1 from public.adm_fechados a where a.organizacao_id = v_org and a.contato_id = v_contato)
        -- (21/12, correção da Juliana "cliente marcado como do Matheus mas é meu", caso Sonia Maria pires: 33 mensagens dela)
        -- quem já conversou com o cliente nos últimos 30 dias fica com ele: a divisão de 25% é só para cliente que ninguém atendeu
        or exists (select 1 from public.mensagens m join public.conversas c2 on c2.id = m.conversa_id
                    where c2.contato_id = v_contato and m.direcao = 'saida' and m.autor_id = v_dono and m.tipo <> 'nota_interna'
                      and m.criado_em > now() - interval '30 days')
        -- (21/12, caso Tedis) ligar para o cliente também conta como já ter atendido
        or exists (select 1 from public.ligacoes_marcadas l where l.contato_id = v_contato and l.atendente_id = v_dono
                      and l.status in ('ligou', 'nao_atendeu') and l.atualizado_em > now() - interval '30 days') then
    v_novo := v_dono;
    v_motivo := case when p_status <> 'equipe' then 'lana_' || p_status else 'fica_com_dona' end;
  else
    select m.conteudo into v_resumo
      from public.mensagens m
     where m.conversa_id = p_conversa and m.tipo = 'nota_interna' and m.metadados->>'fluxo' = 'allana'
       and m.criado_em > now() - interval '1 hour'
     order by m.criado_em desc limit 1;
    v_bom := public.roteamento_matheus_tem_senha(v_org, v_contato, now() - make_interval(days => cfg.senha_dias))
             or coalesce(public.roteamento_matheus_comprovante_proprio(v_contato), false)
             or (coalesce(v_resumo, '') ~* 'senha'
                 and coalesce(v_resumo, '') !~* '(sem|n[aã]o tem|n[aã]o passou|n[aã]o quis|n[aã]o sabe|esqueceu|recusou|n[aã]o lembra)[^.;\n]{0,25}senha');

    with q as (
      select g.para_atendente a, count(*) n, count(*) filter (where g.bom) b
        from public.roteamento_lana_log g
       where g.organizacao_id = v_org and g.em >= cfg.lana_desde
         and g.motivo in ('lana_bom', 'lana_sem', 'equipe_assumiu') and g.para_atendente is not null
       group by 1)
    select coalesce(sum(n), 0), coalesce(sum(n) filter (where a = cfg.destino), 0),
           coalesce(sum(b), 0), coalesce(sum(b) filter (where a = cfg.destino), 0)
      into v_total, v_mat, v_bons, v_mat_bons
      from q;
    v_peso_mat := coalesce((cfg.lana_pesos->>cfg.destino::text)::numeric, 0);

    if v_bom and cfg.destino = any (v_atd) and public.ligacao_cabe_no_dono(v_contato, cfg.destino)
       and v_mat < v_peso_mat * (v_total + 1) + 1
       and v_mat_bons < cfg.lana_bons_cota * (v_bons + 1) then
      v_novo := cfg.destino;
    else
      with q as (
        select g.para_atendente a, count(*) n, count(*) filter (where g.bom) b
          from public.roteamento_lana_log g
         where g.organizacao_id = v_org and g.em >= cfg.lana_desde
           and g.motivo in ('lana_bom', 'lana_sem', 'equipe_assumiu') and g.para_atendente is not null
         group by 1)
      select x.a into v_novo
        from (select t.a, (cfg.lana_pesos->>t.a::text)::numeric * (v_total + 1) - coalesce(q.n, 0) as falta, coalesce(q.b, 0) as b
                from unnest(v_atd) t(a) left join q on q.a = t.a
               where not (v_bom and t.a = cfg.destino)) x
       order by public.ligacao_cabe_no_dono(v_contato, x.a) desc, x.falta desc, case when v_bom then x.b else 0 end, (x.a = v_dono) desc nulls last,
                (x.a = cfg.destino) asc
       limit 1;
    end if;
    v_novo := coalesce(v_novo, v_dono);
    v_motivo := case when v_bom then 'lana_bom' else 'lana_sem' end;
  end if;

  if v_novo is not null and v_novo is distinct from v_dono then
    update public.contatos set responsavel_id = v_novo where id = v_contato;
    update public.fila_iris_estado set dono_id = v_novo where contato_id = v_contato and dono_id is distinct from v_novo;
    update public.atd_reunioes r set responsavel_id = v_novo, atualizado_em = now()
     where r.contato_id = v_contato and r.status = 'marcada' and r.criado_por is null and r.responsavel_id = v_dono;
  end if;
  insert into public.roteamento_lana_log (organizacao_id, conversa_id, contato_id, status_lana, motivo, bom, de_atendente, para_atendente)
  values (v_org, p_conversa, v_contato, p_status, v_motivo, v_bom, v_dono, v_novo);
  update public.conversas set iris_esconde_ate = null where id = p_conversa and iris_esconde_ate is not null;
  return v_novo;
exception when others then
  raise warning 'roteamento_lana_entregar: % (%)', sqlerrm, sqlstate;
  update public.conversas set iris_esconde_ate = null where id = p_conversa and iris_esconde_ate is not null;
  return null;
end;
$function$;
