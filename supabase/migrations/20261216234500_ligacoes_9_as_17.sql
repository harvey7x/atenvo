-- Dono, 16/12: "As ligações são das 9 às 5 da tarde. A Giovana só consegue depois da 1. Sempre tenta marcar para o dia mais perto."
-- Horários livres de 20 em 20 min: a última ligação começa às 16h40 (termina até as 17h), sem o almoço (12h–13h).
-- Quem só liga à tarde e tem quem cubra a manhã (agenda_janela_atendente.cobrem): a manhã entra na lista quando alguém que cobre está livre.
-- A lista traz 3 dias: os de perto (hoje/amanhã) são os que a Allana oferece; o terceiro só serve se o cliente não puder mesmo.
create or replace function public.ligacao_livres(p_atendente uuid, p_contato uuid default null, p_agora timestamptz default now(), p_dias int default 2)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare v_ini time := '09:00'; v_ult time := '16:40'; v_cobrem uuid[]; d date := (p_agora at time zone 'America/Sao_Paulo')::date; v_out jsonb := '[]'; v_h jsonb; i int := 0;
begin
  if p_agora < timestamptz '2026-12-17 00:00-03' then d := greatest(d, date '2026-12-17'); end if;   -- dono: "tem que ser amanhã"
  select greatest(j.inicio, time '09:00'), least(j.fim, time '16:40'), j.cobrem into v_ini, v_ult, v_cobrem from agenda_janela_atendente j where j.usuario_id = p_atendente;
  if not found then v_ini := '09:00'; v_ult := '16:40'; end if;
  while jsonb_array_length(v_out) < p_dias and i < 10 loop
    if planilha_dia_util(d) then
      select jsonb_agg(to_char(t, 'HH24:MI') order by t) into v_h
        from generate_series(d + time '09:00', d + v_ult, interval '20 minutes') t
       where (t::time < '12:00' or t::time >= '13:00') and (t at time zone 'America/Sao_Paulo') > p_agora + interval '40 minutes'
         and case when t::time >= v_ini then not ligacao_ocupada(p_atendente, t at time zone 'America/Sao_Paulo', p_contato)
                  else exists (select 1 from unnest(v_cobrem) u where not ligacao_ocupada(u, t at time zone 'America/Sao_Paulo', p_contato)) end;
      if v_h is not null then v_out := v_out || jsonb_build_object('dia', d, 'horas', v_h); end if;
    end if;
    d := d + 1; i := i + 1;
  end loop;
  return v_out;
end $function$;

create or replace function public.ligacao_livres_conversa(p_conversa uuid)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select ligacao_livres(coalesce(c.atendente_id, k.responsavel_id), c.contato_id, now(), 3) from conversas c join contatos k on k.id = c.contato_id
   where c.id = p_conversa and coalesce(c.atendente_id, k.responsavel_id) is not null
$function$;
