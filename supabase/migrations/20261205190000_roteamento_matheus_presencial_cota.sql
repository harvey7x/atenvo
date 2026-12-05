-- EQUILÍBRIO COM QUALIDADE — presencial para o Matheus COM COTA (dono 05/12/2026).
--   "A partir de agora... marcar dá prioridade pra mim... só que divide bem, fica meio estranho se tivesse só pra mim e
--   pros outros não. Tipo, de 5 marcados, 2 pra mim, aí um vai pra tal pessoa, outro pra tal."
-- Muda só a decisão de iris_visita_marcar (20261205180000): além de livre no horário e cliente intocado, o Matheus só
-- recebe se, na semana (seg-sex) do presencial, ficar com até presencial_cota (40%) dos presenciais marcados, contando
-- este (o 1º da semana é sempre dele). Exemplo de uma semana vazia: 1º Matheus, 2º a 4º donas, 5º Matheus → 2 de 5. Os que ficam com as outras
-- seguem a divisão de sempre (quem é dona do cliente).
-- Mudar a cota: update public.roteamento_matheus_config set presencial_cota = 0.5, atualizado_em = now();
-- Desfazer (volta a prioridade sem cota): reaplicar a função de 20261205180000 e
--   alter table public.roteamento_matheus_config drop column presencial_cota;
set local lock_timeout = '5s';

alter table public.roteamento_matheus_config
  add column if not exists presencial_cota numeric not null default 0.4 check (presencial_cota between 0 and 1);

create or replace function public.roteamento_matheus_presencial(p_org uuid, p_contato uuid, p_quando timestamptz)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cfg record;
  v_atd uuid[];
  v_dono uuid;
  v_linha record;
  v_troca record;
  v_cont jsonb;
  v_mat integer;
  v_total integer;
begin
  select c.* into cfg from public.roteamento_matheus_config c where c.organizacao_id = p_org and c.ativo and c.presencial;
  if cfg.organizacao_id is null then return false; end if;

  select ct.responsavel_id into v_dono from public.contatos ct where ct.id = p_contato;
  if v_dono is null or v_dono = cfg.destino then return false; end if;

  select array_agg(t.a order by t.i)
    into v_atd
    from public.planilha_equilibrio_config e
    cross join lateral unnest(e.atendentes) with ordinality as t(a, i)
   where e.organizacao_id = p_org
     and exists (select 1 from public.organizacao_usuarios ou
                  where ou.organizacao_id = p_org and ou.usuario_id = t.a and ou.status = 'ativo');
  if coalesce(array_length(v_atd, 1), 0) < 2 or not (cfg.destino = any (v_atd)) or not (v_dono = any (v_atd)) then
    return false;
  end if;

  if not public.roteamento_matheus_presencial_livre(p_org, cfg.destino, p_quando, p_contato) then return false; end if;

  -- A COTA (dono 05/12: "de 5 marcados, 2 pra mim, aí um vai pra tal pessoa, outro pra tal"): na semana (seg-sex) do
  -- presencial, o Matheus fica com no máximo presencial_cota (40%) dos presenciais marcados, contando este. Passou da
  -- cota, este fica com a dona (e o próximo volta a ser dele quando a semana crescer).
  select count(*) filter (where ct.responsavel_id = cfg.destino), count(*)
    into v_mat, v_total
    from public.presenciais p
    join public.contatos ct on ct.id = p.contato_id
   where p.organizacao_id = p_org and p.status = 'marcado' and p.contato_id <> p_contato
     and date_trunc('week', p.quando at time zone 'America/Sao_Paulo')
         = date_trunc('week', p_quando at time zone 'America/Sao_Paulo');
  -- o 1º da semana é dele; depois, só se com este ele não passar da cota
  if v_mat > 0 and (v_mat + 1) > cfg.presencial_cota * (v_total + 1) then return false; end if;

  perform pg_advisory_xact_lock(hashtext('planilha_equilibrio:' || p_org::text));

  -- presencial que alguém da equipe marcou para ele (não a Iris): ela está cuidando, fica com a dona
  if exists (select 1 from public.presenciais p
              where p.contato_id = p_contato and p.status = 'marcado' and p.quando >= now() and p.marcado_por is not null) then
    return false;
  end if;

  -- a linha da planilha do cliente (a mais recente)
  select l.id, l.dia into v_linha
    from public.planilha_dia_linhas l
   where l.organizacao_id = p_org and l.contato_id = p_contato
   order by l.dia desc
   limit 1;

  if v_linha.id is null then
    -- SEM LINHA (o cliente não passou pela planilha): as travas que valem sem planilha
    if exists (select 1 from public.mensagens m join public.conversas cv on cv.id = m.conversa_id
                where cv.contato_id = p_contato and m.direcao = 'saida' and m.origem in ('atenvo', 'telefone')
                  and m.criado_em >= now() - interval '7 days')                                     -- a equipe falou com ele
       or exists (select 1 from public.oportunidades o where o.contato_id = p_contato and o.status = 'ganho')   -- já fechou
       or exists (select 1 from public.adm_fechados a where a.organizacao_id = p_org and a.contato_id = p_contato)
       or exists (select 1 from public.conversas cv
                   where cv.contato_id = p_contato and cv.status in ('aberta', 'em_atendimento', 'pendente')
                     and cv.atendente_id is not null and cv.atendente_id <> v_dono)                -- com outra pessoa
       or exists (select 1 from public.atd_reunioes r
                   where r.contato_id = p_contato and r.status = 'marcada' and r.criado_por is not null)  -- agenda da equipe
       or exists (select 1 from public.agendamentos a
                   where a.contato_id = p_contato and a.status in ('pendente', 'confirmado', 'remarcado')
                     and a.criado_por is not null) then
      return false;
    end if;
    -- o caminho do Transferir: o gatilho trg_sync_responsavel_cliente leva conversa / Kanban / ficha / cobrança / agenda
    update public.contatos set responsavel_id = cfg.destino where id = p_contato;
    update public.fila_iris_estado set dono_id = cfg.destino where contato_id = p_contato and dono_id is distinct from cfg.destino;
    update public.atd_reunioes r set responsavel_id = cfg.destino, atualizado_em = now()
     where r.contato_id = p_contato and r.status = 'marcada' and r.criado_por is null and r.responsavel_id = v_dono;
    insert into public.roteamento_matheus_presencial_log (organizacao_id, contato_id, quando, de_atendente, para_atendente)
    values (p_org, p_contato, p_quando, v_dono, cfg.destino);
    return true;
  end if;

  if public.roteamento_matheus_impedimento(v_linha.id, v_atd) is not null then return false; end if;

  select * into v_troca from public.roteamento_matheus_troca(p_org, cfg.destino, v_linha.dia, v_atd, cfg.senha_dias);
  select jsonb_object_agg(c.atendente_id::text, c.n) into v_cont
    from public.planilha_equilibrio_contagem(p_org, v_linha.dia, v_atd, v_linha.id) c;

  if public.roteamento_matheus_passar(v_linha.id, cfg.destino) is null then return false; end if;
  insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, para_atendente, contagem)
  values (p_org, v_linha.id, p_contato, v_linha.dia, 'acerto', 'passou', 'presencial_matheus', v_dono, cfg.destino, v_cont);
  if v_troca.linha_id is not null and public.roteamento_matheus_passar(v_troca.linha_id, v_dono) is not null then
    insert into public.planilha_equilibrio_log (organizacao_id, linha_id, contato_id, dia, origem, decisao, motivo, de_atendente, para_atendente, contagem)
    values (p_org, v_troca.linha_id, v_troca.contato_id, v_linha.dia, 'acerto', 'passou', 'troca_sem_senha', cfg.destino, v_dono, v_cont);
  end if;
  return true;
exception when others then
  raise warning 'roteamento_matheus_presencial: % (%)', sqlerrm, sqlstate;
  return false;  -- nunca impede a Iris de marcar
end;
$$;


revoke all on function public.roteamento_matheus_presencial(uuid, uuid, timestamptz) from public, anon, authenticated;
