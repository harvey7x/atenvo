-- Correção da Giovana, 18/12 ("eu chego a partir da 1 da tarde… todas as ligações dos meus clientes a partir da 1"); dono: "Só depois das 13h".
-- Desliga a divisão da manhã (16/12): ninguém mais cobre a Giovana antes das 13h. A Allana só oferece horário dela (13h em diante)
-- e quem liga é ela. Antes de alguém começar o dia (sem quem cubra), o horário de almoço também não vale para ela.
update public.agenda_janela_atendente set cobrem = '{}', atualizado_em = now() where usuario_id = 'a31b5fcb-d378-4490-83fe-a47a7c1ee847';

CREATE OR REPLACE FUNCTION public.agenda_ligacao_conversa(p_conversa uuid, p_agora timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_ct uuid; v_dono uuid; v_ini time; v_cobrem uuid[]; v_livres jsonb; v_almoco jsonb;
begin
  select c.contato_id, coalesce(c.atendente_id, k.responsavel_id) into v_ct, v_dono from conversas c join contatos k on k.id = c.contato_id where c.id = p_conversa;
  if v_dono is null then return null; end if;
  v_livres := ligacao_livres(v_dono, v_ct, p_agora, 3);
  select j.inicio, j.cobrem into v_ini, v_cobrem from agenda_janela_atendente j where j.usuario_id = v_dono;
  select jsonb_agg(jsonb_build_object('dia', z.d, 'horas', z.h) order by z.d) into v_almoco from (
    select x.d, jsonb_agg(to_char(t, 'HH24:MI') order by t) h
      from (select (e->>'dia')::date d from jsonb_array_elements(v_livres) e) x
      cross join lateral generate_series(x.d + time '12:00', x.d + time '12:40', interval '20 minutes') t
     where (t at time zone 'America/Sao_Paulo') > p_agora + interval '20 minutes'
       and case when v_ini is null or t::time >= v_ini then not ligacao_ocupada(v_dono, t at time zone 'America/Sao_Paulo', v_ct)
                else exists (select 1 from unnest(v_cobrem) u where not ligacao_ocupada(u, t at time zone 'America/Sao_Paulo', v_ct)) end
     group by x.d) z;
  return jsonb_build_object('livres', v_livres, 'almoco', coalesce(v_almoco, '[]'::jsonb));
end $function$;
