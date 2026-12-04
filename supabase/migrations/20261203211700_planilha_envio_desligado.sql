-- Planilha de clientes: o ENVIO DAS PLANILHAS NO GRUPO fica DESLIGADO E TRAVADO (dono, 03/12: "não envie mais as
-- planilhas no grupo, vamos travar isso").
--
-- Duas travas, e cada uma sozinha já basta:
--   1) planilha_dia_envio_config.ativo = false: a função planilha-dia-envio responde 'desligado' e não manda nada;
--   2) o agendamento planilha-dia-envio (seg–sex 22:12 de Brasília) fica PARADO: ninguém chama a função.
--
-- Não muda: a planilha na tela, o relógio dos eventos (planilha-dia-eventos), o relatório das 22h10
-- (relatorio-link-diario) e os avisos da equipe no grupo.
--
-- Voltar SÓ com o pedido do dono:
--   update public.planilha_dia_envio_config set ativo = true;
--   select cron.alter_job((select jobid from cron.job where jobname = 'planilha-dia-envio'), active := true);

update public.planilha_dia_envio_config set ativo = false where ativo;

select cron.alter_job((select jobid from cron.job where jobname = 'planilha-dia-envio'), active := false);
