-- DESFAZER a regra "a Iris terminou ou a equipe assumiu" da Planilha de clientes (migration 20261128295000).
-- Volta: a entrada pelo aviso da Fila (gatilho em fila_iris_avisos + conciliação de 10 em 10 min) e a listagem de antes.
-- As passagens novas (fonte terminou/assumiu), as linhas que elas criaram e o verde dos fechados FICAM (não somem
-- dados); só deixam de mandar.
-- Rodar perto do segundo 30 do minuto.
begin;
set local lock_timeout = '5s';
select cron.unschedule(jobid) from cron.job where jobname = 'planilha-dia-eventos';
create or replace trigger trg_planilha_dia_receber
  after insert on public.fila_iris_avisos
  for each row execute function public.planilha_dia_receber();
select cron.schedule('planilha-dia-conciliar', '*/10 * * * *', $c$select public.planilha_dia_conciliar()$c$);
drop function if exists public.planilha_dia_listar(uuid, date, uuid);
-- as linhas do dia ('dia': a Iris passou o cliente nesse dia) e as de resolver ('resolver'). A atendente vê só os
-- clientes que são dela AGORA; o administrador escolhe a atendente (p_atendente) ou vê todas (null). atendente_id e
-- atendente = o dono atual (null = cliente sem dono: só o administrador recebe). Sem CPF e nunca a senha do INSS.
create function public.planilha_dia_listar(p_org uuid, p_dia date default null, p_atendente uuid default null)
returns table (
  id uuid, secao text, atendente_id uuid, atendente text, contato_id uuid, conversa_id uuid, cliente text,
  telefone text, dia date, primeiro_dia date, dias_uteis integer, categoria text, categoria_agora text,
  passou_em timestamptz, passagens integer, ligar_em timestamptz, contato_tipo text, situacao text, observacao text,
  resolvido_em timestamptz, atualizado_em timestamptz, atualizado_por text, origem text, senha boolean,
  ordem_em timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_admin boolean;
  v_eu uuid := auth.uid();
  v_dia date;
  v_ini timestamptz;
  v_senha boolean;
  v_vivo boolean;
begin
  if not public.fila_iris_acesso(p_org) then
    raise exception 'sem acesso à fila' using errcode = '42501';
  end if;
  -- um dia fora do razoável (infinito, antes da planilha existir ou mais de um mês à frente) é recusado
  if p_dia is not null and (not isfinite(p_dia) or p_dia < date '2026-11-01' or p_dia > public.planilha_dia_de(now()) + 31) then
    raise exception 'valor inválido' using errcode = '22023';
  end if;
  v_dia := coalesce(p_dia, public.planilha_dia_de(now()));
  v_admin := public.papel_na_org(p_org) = 'admin';
  if not public.planilha_dia_util(v_dia) then
    v_dia := public.planilha_dia_passo(v_dia, 1);
  end if;
  select j.ini into v_ini from public.planilha_dia_janela(v_dia) j;
  -- a marca "Senha do INSS" segue a mesma chave da Fila (dono 19/11). O dono vem da foto da Fila só com o relógio dela
  -- rodando: parado há mais de 5 minutos, a foto está velha e vale o responsável do cliente.
  select coalesce(c.senha_prioridade, false), coalesce(c.avisos_tick_em > now() - interval '5 minutes', false)
    into v_senha, v_vivo
    from public.fila_iris_config c where c.organizacao_id = p_org;
  v_senha := coalesce(v_senha, false);
  v_vivo := coalesce(v_vivo, false);
  return query
  with senhas as (
    -- SÓ A PRESENÇA da senha do INSS (o valor nunca sai daqui), pelas 3 pistas da Fila: a versão atual da ficha do
    -- cliente tem a senha; a Iris aceitou a senha no roteiro; o cliente digitou a senha na conversa
    select x.contato_id, max(x.em) as em
      from (
        select f.contato_id, f.criado_em as em
          from public.fichas_judiciais f
         where f.organizacao_id = p_org and f.contato_id is not null
           and not exists (select 1 from public.fichas_judiciais f2 where f2.ficha_anterior_id = f.id)
           and length(btrim(f.senha_inss)) >= 4
           and btrim(f.senha_inss) !~* '^(n[aã]o|n[aã]o tem|sem|sem senha|nenhuma?|-+|x+|[.]+|0+)$'
        union all
        select cv.contato_id, ev.criado_em
          from public.ia_eventos ev join public.conversas cv on cv.id = ev.conversa_id
         where ev.organizacao_id = p_org
           and ev.tipo = 'govbr_roteiro'
           and ev.detalhe->>'saida' in ('senha_aceita', 'senha_aceita_pos_handoff', 'credencial_repetida')
        union all
        select sd.contato_id, sd.ultimo_em
          from public.fila_iris_senha_digitada sd
         where sd.organizacao_id = p_org
      ) x
     where v_senha
     group by x.contato_id
  ),
  uteis as (
    -- os dias úteis desde o primeiro dia: uma conta por dia de começo (são poucos), não uma por linha
    select d.primeiro_dia, public.planilha_dia_uteis_entre(d.primeiro_dia, v_dia) as n
      from (select distinct l.primeiro_dia from public.planilha_dia_linhas l
             where l.organizacao_id = p_org and l.primeiro_dia <= v_dia) d
  ),
  base as (
    select l.*,
           sn.em as senha_em,
           -- o dono ATUAL; sem dono nenhum = null (só o administrador vê)
           coalesce(case when v_vivo then e.dono_id end, ct.responsavel_id) as dono,
           e.categoria as cat_agora,
           ct.nome as ct_nome,
           ct.telefone as ct_telefone,
           exists (select 1 from public.planilha_dia_passagens p where p.linha_id = l.id and p.dia = v_dia) as no_dia,
           (select p.passou_em from public.planilha_dia_passagens p
             where p.linha_id = l.id and p.dia = v_dia order by p.passou_em desc nulls last limit 1) as passou_no_dia,
           (select count(*)::integer from public.planilha_dia_passagens p where p.linha_id = l.id and p.dia <= v_dia) as passagens_ate,
           -- o cliente ainda tem card aberto no Kanban (fechado = ganho, perdido ou cancelado: saiu de "Para resolver")
           exists (select 1 from public.oportunidades o
                    where o.contato_id = l.contato_id and o.organizacao_id = p_org and o.status = 'em_andamento') as card_aberto,
           -- dono 21/11 (a regra da Fila): a senha só põe no topo quem não foi fechado (card ganho ou completo no
           -- administrativo)
           (not exists (select 1 from public.oportunidades og where og.contato_id = l.contato_id and og.status = 'ganho')
            and not exists (select 1 from public.adm_fechados af
                             where af.organizacao_id = p_org and af.contato_id = l.contato_id)) as sem_fechamento
      from public.planilha_dia_linhas l
      join public.contatos ct on ct.id = l.contato_id
      left join public.fila_iris_estado e on e.contato_id = l.contato_id
      left join senhas sn on sn.contato_id = l.contato_id
     where l.organizacao_id = p_org
       and l.primeiro_dia <= v_dia
       -- só o que pode aparecer: passou neste dia (ou depois), ainda aberta, ou resolvida a partir da janela deste dia
       and (l.dia >= v_dia
            or l.situacao is null or l.situacao in ('pendente', 'falta_assinar')
            or l.resolvido_em >= v_ini)
  )
  select b.id,
         (case when b.no_dia then 'dia' else 'resolver' end)::text,
         b.dono,
         u.nome::text,
         b.contato_id,
         b.conversa_id,
         coalesce(nullif(btrim(b.ct_nome), ''), 'Sem nome')::text,
         coalesce(nullif(btrim(b.ct_telefone), ''),
                  (select ci.valor_normalizado from public.contato_identidades ci
                    where ci.contato_id = b.contato_id and ci.tipo = 'whatsapp' and ci.valor_normalizado is not null
                    order by ci.principal desc nulls last
                    limit 1))::text,
         b.dia,
         b.primeiro_dia,
         coalesce(ut.n, 0),
         b.categoria,
         b.cat_agora::text,
         coalesce(b.passou_no_dia, b.passou_em),
         greatest(b.passagens_ate, 1),
         b.ligar_em,
         b.contato_tipo,
         b.situacao,
         b.observacao,
         b.resolvido_em,
         b.atualizado_em,
         up.nome::text,
         b.origem,
         -- só a PRESENÇA da senha: a que a Fila tinha na importação, ou uma pista de até 30 dias antes desta linha
         -- (uma senha de um caso antigo não vale, como na Fila); nunca para quem já foi fechado
         (v_senha and b.sem_fechamento and (b.senha or coalesce(b.senha_em >= b.criado_em - interval '30 days', false))),
         (case when b.origem = 'fila' and b.passou_em is null then b.ordem_em else coalesce(b.passou_no_dia, b.passou_em) end)
    from base b
    left join uteis ut on ut.primeiro_dia = b.primeiro_dia
    left join public.usuarios u on u.id = b.dono
    left join public.usuarios up on up.id = b.atualizado_por
   where (case when v_admin then (p_atendente is null or b.dono = p_atendente) else b.dono = v_eu end)
     and (b.no_dia
          -- "Para resolver": de um dia anterior, ainda aberta e com o card aberto no Kanban (sem prazo de dias), ou
          -- resolvida a partir da janela deste dia (continua à vista hoje, com a cor)
          or (b.dia < v_dia
              and (((b.situacao is null or b.situacao in ('pendente', 'falta_assinar')) and b.card_aberto)
                   or b.resolvido_em >= v_ini)))
   order by (case when b.no_dia then 0 else 1 end), coalesce(b.passou_no_dia, b.passou_em) desc nulls last, b.criado_em desc, b.id;
end;
$$;

revoke all on function public.planilha_dia_listar(uuid, date, uuid) from public, anon;
grant execute on function public.planilha_dia_listar(uuid, date, uuid) to authenticated, service_role;
drop function if exists public.planilha_dia_tick();
drop function if exists public.planilha_dia_marcar_fechados();
drop function if exists public.planilha_dia_eventos_tick(timestamptz);
drop function if exists public.planilha_dia_registrar_evento(uuid, uuid, uuid, timestamptz, text, text, uuid, text);
drop function if exists public.planilha_dia_tel10(text);
delete from supabase_migrations.schema_migrations where version = '20261128295000';
notify pgrst, 'reload schema';
commit;
