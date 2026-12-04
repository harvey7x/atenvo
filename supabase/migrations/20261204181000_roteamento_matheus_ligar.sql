-- Liga o EQUILÍBRIO COM QUALIDADE (20261204180000) a partir de agora (dono 04/12: "Confirmo, aplica").
-- Só clientes que a Iris terminar daqui pra frente. Parar (volta o equilíbrio antigo):
-- update public.roteamento_matheus_config set ativo = false, atualizado_em = now();
set local lock_timeout = '5s';
update public.roteamento_matheus_config set ativo = true, desde = now(), atualizado_em = now()
 where organizacao_id = 'de300000-0000-4000-8000-000000000001';
