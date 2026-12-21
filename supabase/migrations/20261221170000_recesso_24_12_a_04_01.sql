create or replace function public.planilha_dia_util(p_dia date) returns boolean language sql stable set search_path to 'public', 'pg_temp' as $function$
  select extract(isodow from p_dia) between 1 and 5 and not (p_dia = any (public.dash_v5s_feriados()))
     -- (dono 21/12) recesso: só até 23/12 às 17h, volta 05/01
     and not (p_dia between date '2026-12-24' and date '2027-01-04');
$function$;
