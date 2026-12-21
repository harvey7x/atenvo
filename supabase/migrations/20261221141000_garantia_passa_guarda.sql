-- 21/12 garantia de resposta: o pedido 'garantia-equipe' é justamente para cliente que já está com a equipe
-- (ligação marcada, card em Aguardando atendente, documentação completa…) e ficou 15 min sem resposta.
-- A guarda da fila ("nunca chamar cliente adiantado") não vale para ele. A ponte ainda cancela se a equipe responder antes.
create or replace function public.trg_allana_fila_bloqueio_ins()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v text;
begin
  if new.status = 'agendada' and coalesce(new.lote, '') <> 'garantia-equipe' then
    v := public.allana_fila_bloqueio(new.conversa_id, new.tipo);
    if v is not null then new.status := 'cancelada'; new.erro := 'guarda: ' || v; end if;
  end if;
  return new;
exception when others then return new;
end $function$;

create or replace function public.trg_allana_fila_bloqueio()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if old.status = 'agendada' and new.status = 'enviada' and coalesce(new.lote, '') <> 'garantia-equipe'
     and public.allana_fila_bloqueio(new.conversa_id, new.tipo) is not null then
    return null;
  end if;
  return new;
exception when others then return new;
end $function$;

create or replace function public.allana_fila_limpar_adiantados()
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare n int;
begin
  update public.allana_fila f set status = 'cancelada', erro = 'guarda: ' || public.allana_fila_bloqueio(f.conversa_id, f.tipo)
   where f.status = 'agendada' and f.tipo in ('retomada', 'ligar', 'assumir') and f.agendar_para <= now() + interval '2 hours'
     and coalesce(f.lote, '') <> 'garantia-equipe'
     and public.allana_fila_bloqueio(f.conversa_id, f.tipo) is not null;
  get diagnostics n = row_count;
  return n;
end $function$;
