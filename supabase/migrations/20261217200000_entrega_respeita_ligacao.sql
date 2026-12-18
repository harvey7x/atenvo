-- Correção registrada pela Juliana, 17/12 (Luis da Silva): a ligação estava com ela e o cliente foi para o Matheus, que já tinha outra ligação às 15h.
-- Na entrega da Allana, quem já tem ligação na mesma hora não recebe o cliente; a divisão 40/20/20/20 se acerta nos próximos.
create or replace function public.ligacao_cabe_no_dono(p_contato uuid, p_dono uuid, p_agora timestamptz default now()) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $f$
  select not exists (
    select 1 from (
      select l.ligar_em quando from ligacoes_marcadas l
       where l.contato_id = p_contato and l.status = 'marcada' and l.forma = 'ligacao' and l.ligar_em > p_agora
      union all
      select a.inicio from atd_reunioes a
       where a.contato_id = p_contato and a.status = 'marcada' and a.tipo = 'ligacao' and a.criado_por is null and a.inicio > p_agora) x
     where ligacao_ocupada(p_dono, x.quando, p_contato)
       -- antes do horário dela outra pessoa já cobre a ligação (manhã da Giovana)
       and not exists (select 1 from agenda_janela_atendente j where j.usuario_id = p_dono and cardinality(j.cobrem) > 0
                         and (x.quando at time zone 'America/Sao_Paulo')::time < j.inicio))
$f$;
revoke all on function public.ligacao_cabe_no_dono(uuid, uuid, timestamptz) from public, anon, authenticated;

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

  if v_novo is not null then
    v_motivo := 'equipe_assumiu';
  elsif p_status <> 'equipe' or v_atd is null or array_length(v_atd, 1) < 2
        or exists (select 1 from public.oportunidades o where o.contato_id = v_contato and o.status = 'ganho')
        or exists (select 1 from public.adm_fechados a where a.organizacao_id = v_org and a.contato_id = v_contato) then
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
$function$
;
