-- dono 16/12: "vamos considerar só daqui pra frente… só os de amanhã": o painel da Allana não avisa ligação de antes de 17/12
do $$ declare v text := pg_get_functiondef('public.allana_dia_para(uuid,uuid)'::regprocedure); n text; begin
  n := replace(v, 'l.dia between v_hoje - 3 and v_hoje', 'l.dia between greatest(v_hoje - 3, date ''2026-12-17'') and v_hoje');
  if n = v then raise exception 'trecho não encontrado em allana_dia_para'; end if;
  execute n;
end $$;
