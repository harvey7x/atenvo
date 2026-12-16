-- 16/12 (dono: "tira esses lembretes que ficam aparecendo … vai deixar tudo pra Allana, no ícone").
-- Desliga o cartão "Lembrete" e o aviso "Lembrete" do sino. Nada é apagado: as ligações combinadas seguem em ligacoes_marcadas,
-- com a nota na conversa e o aviso "Ligação marcada pela Allana" no sino.
-- RELIGAR: cancelar os pendentes vencidos de assistente_lembretes, recriar meus_lembretes_devidos (versão anterior: a migration
-- dos lembretes por voz), cron.alter_job(active := true) e LEMBRETES_DESLIGADOS = false no AppShellV2.
select cron.alter_job(job_id := jobid, active := false) from cron.job where jobname = 'assistente-lembretes';

-- devolve sempre vazio: as abas já abertas, com a versão antiga da tela, também param
create or replace function public.meus_lembretes_devidos(p_org uuid)
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  if public.assistente_papel(p_org, v_uid) is null then raise exception 'sem_acesso' using errcode = 'insufficient_privilege'; end if;
  return jsonb_build_object('agora', public.assistente_iso(now()),
    'primeiro_nome', split_part(coalesce(public.assistente_nome_usuario(v_uid), ''), ' ', 1), 'lembretes', '[]'::jsonb);
end $function$;
