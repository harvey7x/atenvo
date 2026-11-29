-- Liga o EQUILÍBRIO DO DIA da planilha (20261129250000) e iguala a planilha de segunda 30/11 (dono 29/11: "para igualar
-- e para que no final do dia a gente consiga ter as mesmas quantidades de clientes atendidos"). Só passa quem ninguém da
-- equipe atendeu ainda (sem mensagem da equipe, sem ligação marcada, sem nada escrito, não assumido). Parar:
-- update public.planilha_equilibrio_config set ativo = false;
set local lock_timeout = '5s';
update public.planilha_equilibrio_config set ativo = true, atualizado_em = now()
 where organizacao_id = 'de300000-0000-4000-8000-000000000001';
select public.planilha_equilibrio_acertar_dia('de300000-0000-4000-8000-000000000001', date '2026-11-30');
