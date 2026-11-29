-- DESFAZER a Planilha de clientes da Fila da Iris (migration 20261128293700_planilha_dia).
-- ATENÇÃO: NÃO é a public.planilha_clientes (planilha CONTROLE ADM) — essa não se toca.
-- Tira a entrada automática, a conciliação de 10 em 10 min e as funções da tela. As TABELAS public.planilha_dia_linhas e
-- public.planilha_dia_passagens FICAM (com o que a equipe escreveu); para apagar de vez, rodar à parte e só com o "sim"
-- do dono: drop table public.planilha_dia_passagens, public.planilha_dia_linhas;
-- Ordem num incidente: PRIMEIRO voltar a tela (git revert do commit da planilha: src/v2/pages/FilaIris.tsx,
-- src/v2/shell/AppShellV2.tsx e src/v2/pages/WhatsApp.tsx) e esperar o deploy do Cloudflare Pages; DEPOIS rodar este
-- arquivo. Ao contrário, a rota /fila-iris fica com o erro "A planilha ainda não está pronta no sistema" até o deploy.
-- Rodar perto do segundo 30 do minuto (longe do relógio da Fila, que bate no segundo 0).
begin;
set local lock_timeout = '5s';
select cron.unschedule(jobid) from cron.job where jobname = 'planilha-dia-conciliar';
drop trigger if exists trg_planilha_dia_receber on public.fila_iris_avisos;
drop function if exists public.planilha_dia_receber();
drop function if exists public.planilha_dia_conciliar();
drop function if exists public.planilha_dia_registrar(public.fila_iris_avisos);
drop function if exists public.planilha_dia_info(uuid, date);
drop function if exists public.planilha_dia_listar(uuid, date, uuid);
drop function if exists public.planilha_dia_salvar(uuid, uuid, text, text);
drop function if exists public.planilha_dia_uteis_entre(date, date);
drop function if exists public.planilha_dia_janela(date);
drop function if exists public.planilha_dia_de(timestamptz);
drop function if exists public.planilha_dia_passo(date, integer);
drop function if exists public.planilha_dia_util(date);
delete from supabase_migrations.schema_migrations where version = '20261128293700';
notify pgrst, 'reload schema';
commit;
