-- 21/12 (dono: avisar quem ficou com visita no recesso): o pedido 'correcao-recesso' é justamente para cliente com visita marcada; a guarda não vale para ele
create or replace function public.trg_allana_fila_bloqueio_ins()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v text;
begin
  if new.status = 'agendada' and coalesce(new.lote, '') not in ('garantia-equipe', 'correcao-recesso') then
    v := public.allana_fila_bloqueio(new.conversa_id, new.tipo);
    if v is not null then new.status := 'cancelada'; new.erro := 'guarda: ' || v; end if;
  end if;
  return new;
exception when others then return new;
end $function$;

create or replace function public.trg_allana_fila_bloqueio()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if old.status = 'agendada' and new.status = 'enviada' and coalesce(new.lote, '') not in ('garantia-equipe', 'correcao-recesso')
     and public.allana_fila_bloqueio(new.conversa_id, new.tipo) is not null then
    return null;
  end if;
  return new;
exception when others then return new;
end $function$;

CREATE OR REPLACE FUNCTION public.allana_fila_limpar_adiantados()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare n int;
begin
  -- (21/12 lentidão) a guarda é calculada uma vez por linha (antes: no WHERE e de novo no SET)
  with x as (select f.id, public.allana_fila_bloqueio(f.conversa_id, f.tipo) v
               from public.allana_fila f
              where f.status = 'agendada' and f.tipo in ('retomada', 'ligar', 'assumir') and f.agendar_para <= now() + interval '2 hours'
                and coalesce(f.lote, '') not in ('garantia-equipe', 'correcao-recesso'))
  update public.allana_fila f set status = 'cancelada', erro = 'guarda: ' || x.v
    from x where x.id = f.id and x.v is not null and f.status = 'agendada';
  get diagnostics n = row_count;
  return n;
end $function$;

