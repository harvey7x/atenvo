-- O envio da PLANILHA DE CLIENTES passa das 18:30 para 22:12, logo depois do relatório do dia (cron relatorio-link-diario,
-- 22:10, mesmo grupo). Dono 30/11: "a lista deve ser enviada às 22h, junto com o relatório, no caso as planilhas".
-- Segue só de segunda a sexta (dia útil). 22:12 de Brasília = 01:12 UTC do dia seguinte, por isso os dias em UTC são 2-6
-- (terça a sábado em UTC = segunda a sexta em Brasília). A função calcula o dia em Brasília (UTC−3), então às 22:12 de
-- segunda ela manda a planilha de segunda. A planilha do dia continua fechando às 18h (quem chega depois vai para o dia
-- útil seguinte); muda só a hora de mandar.
-- Voltar para 18:30: select cron.alter_job((select jobid from cron.job where jobname = 'planilha-dia-envio'), schedule := '30 21 * * 1-5');
select cron.alter_job((select jobid from cron.job where jobname = 'planilha-dia-envio'), schedule := '12 1 * * 2-6');
