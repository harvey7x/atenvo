-- 28/11 (dono: "não vou mais enviar o antigo, agora vai ser só o novo"): o envio das 22:10 passa a ser o relatório do dia
-- POR LINK (função relatorio-link). O envio antigo (texto + PDF da avaliacao-diaria) fica DESLIGADO, não apagado:
-- para voltar, religar o job 'avaliacao-diaria' e desligar o 'relatorio-link-diario'.
select cron.alter_job((select jobid from cron.job where jobname = 'avaliacao-diaria'), active := false);
select cron.schedule('relatorio-link-diario', '10 1 * * *', $cron$
  select net.http_post(url := 'https://afmzuoavvnpfossiiypz.supabase.co/functions/v1/relatorio-link', body := '{"acao":"enviar"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-relatorio-secret', (select secret from public.webhook_config where chave = 'relatorio_link')),
    timeout_milliseconds := 120000);
$cron$);
