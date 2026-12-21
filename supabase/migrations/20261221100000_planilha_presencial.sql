-- (dono 21/12) "Pode colocar na planilha, só que com uma marcação… reunião marcada, presencial": cliente com VISITA marcada entra na
-- Planilha de clientes e a coluna do horário mostra "Presencial" com dia e hora (como o telefone da ligação marcada).

-- 1) visita marcada (por quem for) põe o cliente na planilha no dia em que foi marcada; a chave do dia evita repetir
create or replace function public.trg_presencial_planilha()
 returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_conv uuid;
begin
  if new.status = 'marcado' and (tg_op = 'INSERT' or old.status is distinct from new.status or old.quando is distinct from new.quando) then
    select cv.id into v_conv from public.conversas cv where cv.contato_id = new.contato_id order by cv.ultima_interacao_em desc nulls last limit 1;
    if v_conv is not null then perform public.allana_planilha_passou(v_conv, true, coalesce(new.marcado_em, now())); end if;
  end if;
  return null;
exception when others then
  raise warning 'trg_presencial_planilha: %', sqlerrm; return null;   -- nunca impede marcar a visita
end $function$;
revoke all on function public.trg_presencial_planilha() from public, anon, authenticated;
drop trigger if exists trg_presencial_planilha on public.presenciais;
create trigger trg_presencial_planilha after insert or update of status, quando on public.presenciais
  for each row execute function public.trg_presencial_planilha();

-- 2) a marca na tela: planilha_ligacoes devolve também a visita (tipo = 'presencial'); a mais próxima de cada cliente
drop function if exists public.planilha_ligacoes(uuid, uuid[]);
create function public.planilha_ligacoes(p_org uuid, p_contatos uuid[])
 returns table(contato_id uuid, quando timestamptz, quem text, minha boolean, tipo text)
 language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare v_uid uuid := auth.uid(); v_admin boolean; v_de timestamptz;
begin
  if not public.fila_iris_acesso(p_org) then raise exception 'sem acesso à fila' using errcode = '42501'; end if;
  if coalesce(array_length(p_contatos, 1), 0) > 2000 then raise exception 'valor inválido' using errcode = '22023'; end if;
  v_admin := public.papel_na_org(p_org) = 'admin';
  v_de := greatest(timestamptz '2026-12-17 00:00-03', date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo' - interval '5 days');
  return query
  select distinct on (x.contato_id) x.contato_id, x.quando, u.nome::text, coalesce(x.atendente_id = v_uid, false), x.tipo
    from (select r.contato_id, r.inicio as quando, r.responsavel_id as atendente_id, 'ligacao'::text as tipo from public.atd_reunioes r
           where r.organizacao_id = p_org and r.contato_id = any(p_contatos) and r.tipo = 'ligacao' and r.status = 'marcada' and r.inicio >= v_de
          union all
          select l.contato_id, l.ligar_em, l.atendente_id, 'ligacao' from public.ligacoes_marcadas l
           where l.organizacao_id = p_org and l.contato_id = any(p_contatos) and l.forma = 'ligacao' and l.status = 'marcada' and l.ligar_em >= v_de
          union all
          -- visita: some quando o cliente veio (comparecimento marcado) ou foi desmarcada; quem atende = sem nome (não é "fulana liga")
          select p.contato_id, p.quando, null::uuid, 'presencial' from public.presenciais p
           where p.organizacao_id = p_org and p.contato_id = any(p_contatos) and p.status = 'marcado' and p.comparecimento is null and p.quando >= v_de) x
    join public.contatos ct on ct.id = x.contato_id
    left join public.fila_iris_estado e on e.contato_id = x.contato_id
    left join public.usuarios u on u.id = x.atendente_id
   where v_admin or x.atendente_id = v_uid or ct.responsavel_id = v_uid or e.dono_id = v_uid or x.tipo = 'presencial'
   order by x.contato_id, (x.quando < now() - interval '10 minutes'), x.quando;
end $function$;
revoke all on function public.planilha_ligacoes(uuid, uuid[]) from public, anon;
grant execute on function public.planilha_ligacoes(uuid, uuid[]) to authenticated, service_role;

-- 3) as visitas já marcadas (de hoje em diante) entram agora
select count(*) filter (where public.allana_planilha_passou(x.conv, true, x.em) is not null) inseridos, count(*) total from (
  select distinct on (p.contato_id) (select cv.id from public.conversas cv where cv.contato_id = p.contato_id order by cv.ultima_interacao_em desc nulls last limit 1) conv,
         least(coalesce(p.marcado_em, now()), now()) em
    from public.presenciais p
   where p.status = 'marcado' and p.comparecimento is null and p.quando >= date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
   order by p.contato_id, p.quando) x where x.conv is not null;
