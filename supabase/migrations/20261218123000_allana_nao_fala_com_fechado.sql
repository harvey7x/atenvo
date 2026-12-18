-- Correção da Juliana, 18/12 (Paulo Roberto Oliveira Barbosa): o cliente veio ao escritório e fechou em 17/12, mas a Allana continuou
-- a conversa e marcou outra visita para 22/12. Nada tirava a Allana quando o cliente fechava. Regra do dono (29/11): cliente fechado
-- não é atendido pela IA. Agora:
--   1. fechou (lista de fechados ou card ganho) → a Allana sai da conversa e o que estava na fila dela é cancelado;
--   2. nada põe cliente fechado na fila da Allana (confirmação, retomada, não compareceu, pós-presencial, ligação…);
--   3. nada reativa a Allana numa conversa de cliente fechado.
-- "encerrada" devolve a conversa à vista da equipe e mantém o dono (roteamento_lana_entregar com status ≠ equipe).

create or replace function public.allana_cliente_fechado(p_conversa uuid) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $f$
  select exists (
    select 1 from conversas cv
     where cv.id = p_conversa
       and (exists (select 1 from adm_fechados f where f.contato_id = cv.contato_id)
            or exists (select 1 from oportunidades o where o.contato_id = cv.contato_id and o.status = 'ganho')))
$f$;

-- 2. fila
create or replace function public.trg_allana_fila_sem_fechado() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  if new.status = 'agendada' and public.allana_cliente_fechado(new.conversa_id) then
    new.status := 'cancelada'; new.erro := 'cliente_fechado';
  end if;
  return new;
exception when others then return new;
end $f$;
drop trigger if exists trg_allana_fila_sem_fechado on public.allana_fila;
create trigger trg_allana_fila_sem_fechado before insert or update of status on public.allana_fila
  for each row execute function public.trg_allana_fila_sem_fechado();

-- 3. conversa
create or replace function public.trg_allana_conversa_sem_fechado() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  if new.status = 'ativa' and public.allana_cliente_fechado(new.conversa_id) then
    new.status := 'encerrada'; new.ultimo_erro := 'cliente_fechado';
  end if;
  return new;
exception when others then return new;
end $f$;
drop trigger if exists trg_allana_conversa_sem_fechado on public.allana_conversas;
create trigger trg_allana_conversa_sem_fechado before insert or update of status on public.allana_conversas
  for each row execute function public.trg_allana_conversa_sem_fechado();

-- 1. no fechamento
create or replace function public.allana_sai_do_fechado(p_contato uuid) returns integer
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare n integer;
begin
  if p_contato is null then return 0; end if;
  update allana_fila set status = 'cancelada', erro = 'cliente_fechado'
   where status = 'agendada' and conversa_id in (select id from conversas where contato_id = p_contato);
  update allana_conversas set status = 'encerrada', ultimo_erro = 'cliente_fechado', atualizado_em = now()
   where status = 'ativa' and conversa_id in (select id from conversas where contato_id = p_contato);
  get diagnostics n = row_count;
  return n;
exception when others then
  raise warning 'allana_sai_do_fechado: %', sqlerrm; return 0;   -- nunca impede o fechamento
end $f$;

create or replace function public.trg_fechado_tira_allana() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin perform public.allana_sai_do_fechado(new.contato_id); return null; end $f$;

drop trigger if exists trg_fechado_tira_allana on public.adm_fechados;
create trigger trg_fechado_tira_allana after insert or update of contato_id on public.adm_fechados
  for each row when (new.contato_id is not null) execute function public.trg_fechado_tira_allana();
drop trigger if exists trg_ganho_tira_allana on public.oportunidades;
create trigger trg_ganho_tira_allana after insert or update of status on public.oportunidades
  for each row when (new.status = 'ganho' and new.contato_id is not null) execute function public.trg_fechado_tira_allana();

revoke all on function public.allana_cliente_fechado(uuid), public.allana_sai_do_fechado(uuid) from public, anon, authenticated;

-- os que já estão assim
select public.allana_sai_do_fechado(x.contato_id)
  from (select distinct cv.contato_id from allana_conversas a join conversas cv on cv.id = a.conversa_id
         where a.status = 'ativa' and public.allana_cliente_fechado(a.conversa_id)) x;
update allana_fila set status = 'cancelada', erro = 'cliente_fechado'
 where status = 'agendada' and public.allana_cliente_fechado(conversa_id);
