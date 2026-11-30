-- 30/11 (dono: "monta… publica"): liga a recuperação dos curiosos nos números de empréstimo, para todos os clientes.
-- Desligar: update public.iris_curiosos_config set ativo = false;   (ou select cron.unschedule('iris_curiosos');)
update public.iris_curiosos_config set ativo = true, somente_teste = false, atualizado_em = now();
select cron.schedule('iris_curiosos', '*/5 * * * *', $cron$
  select net.http_post(url := 'https://afmzuoavvnpfossiiypz.supabase.co/functions/v1/iris-curiosos', body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-curiosos-secret', (select secret from public.webhook_config where chave = 'iris_curiosos')),
    timeout_milliseconds := 150000);
$cron$);
