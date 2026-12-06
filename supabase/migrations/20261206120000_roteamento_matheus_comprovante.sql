-- EQUILÍBRIO COM QUALIDADE — sem senha, o COMPROVANTE NO NOME DO CLIENTE vem logo depois (dono 06/12/2026).
--   "Se não tiver senha, prioriza sempre me mandar aqueles que estão com comprovante em seu nome."
-- O comprovante: a Iris grava em ia_sessoes.docs; no nome de outra pessoa ela marca docs.comprovante_terceiro ou
-- docs.comprovante.terceiro = true (e faz a declaração). Na semana de 30/11-06/12: 434 no próprio nome, 52 de terceiro.
-- O relógio da planilha (roteamento_matheus_tick), quando a Iris termina um cliente, passa a ter 3 degraus:
--   1) COM SENHA → Matheus, se ele pode receber (até menor + folga) — como antes;
--   2) SEM SENHA, COMPROVANTE NO NOME DELE → Matheus, se ele NÃO está à frente (tem o menor número) — fica a folga
--      livre para o próximo com senha; senão, as outras;
--   3) SEM SENHA, comprovante de terceiro ou sem comprovante → as outras (Matheus só quando é o único que pode receber).
-- Na troca (rever da senha, agendados, presencial) o Matheus devolve primeiro o de comprovante de terceiro.
-- Remenda o texto VIVO de roteamento_matheus_tick (de 20261204180000); se o trecho mudou, para e não aplica.
-- Desfazer: reaplicar a função de 20261204180000 (o bloco 3) e a troca de 20261205180000.
set local lock_timeout = '5s';

-- 1) o comprovante do cliente está no nome dele? (o comprovante chegou e nenhum sinal de terceiro nos últimos 60 dias)
create or replace function public.roteamento_matheus_comprovante_proprio(p_contato uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.ia_sessoes s
                  where s.contato_id = p_contato and s.docs ? 'comprovante'
                    and s.atualizado_em >= now() - interval '60 days')
     and not exists (select 1 from public.ia_sessoes s
                      where s.contato_id = p_contato
                        and (s.docs ? 'comprovante_terceiro' or s.docs -> 'comprovante' ->> 'terceiro' = 'true')
                        and s.atualizado_em >= now() - interval '60 days');
$$;
revoke all on function public.roteamento_matheus_comprovante_proprio(uuid) from public, anon, authenticated;

-- 2) a troca devolve primeiro o de comprovante de terceiro ---------------------------------------------------------------
create or replace function public.roteamento_matheus_troca(p_org uuid, p_destino uuid, p_dia date, p_atd uuid[], p_senha_dias integer)
returns table (linha_id uuid, contato_id uuid)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select l.id, l.contato_id
    from public.planilha_dia_linhas l
    join public.contatos ct on ct.id = l.contato_id
    join public.planilha_equilibrio_log g on g.linha_id = l.id and g.origem = 'relogio'
   where l.organizacao_id = p_org and l.dia = p_dia
     and ct.responsavel_id = p_destino
     and not public.roteamento_matheus_tem_senha(p_org, l.contato_id, g.em - make_interval(days => p_senha_dias))
     and not exists (select 1 from public.atd_reunioes r where r.contato_id = l.contato_id and r.status = 'marcada')
     and not exists (select 1 from public.agendamentos a
                      where a.contato_id = l.contato_id and a.status in ('pendente', 'confirmado', 'remarcado'))
     and not exists (select 1 from public.presenciais p
                      where p.contato_id = l.contato_id and p.status = 'marcado' and p.quando >= now())
     and not exists (select 1 from public.planilha_equilibrio_log a
                      where a.linha_id = l.id and a.origem = 'acerto'
                        and a.motivo in ('senha_depois', 'troca_sem_senha', 'agendou_matheus', 'presencial_matheus'))
     and public.roteamento_matheus_impedimento(l.id, p_atd) is null
   -- devolve primeiro o mais fraco: comprovante no nome de outra pessoa (ou sem comprovante), depois o mais recente
   order by public.roteamento_matheus_comprovante_proprio(l.contato_id), g.em desc
   limit 1;
$$;
revoke all on function public.roteamento_matheus_troca(uuid, uuid, date, uuid[], integer) from public, anon, authenticated;

-- 3) o relógio: o degrau do comprovante (remenda o texto vivo) ----------------------------------------------------------
do $gancho$
declare
  d text;
  v_decl_de constant text := '  v_mat_pode boolean;';
  v_decl_para constant text := '  v_mat_pode boolean;
  v_comp boolean;';
  v_de constant text := '        if v_senha and v_mat_pode then
          v_novo := cfg.destino;
          v_motivo := ''senha_matheus'';
        else';
  v_para constant text := '        -- 06/12 (dono): sem senha, o comprovante no nome do cliente vem logo depois
        v_comp := not v_senha and public.roteamento_matheus_comprovante_proprio(r.contato_id);
        if v_senha and v_mat_pode then
          v_novo := cfg.destino;
          v_motivo := ''senha_matheus'';
        elsif v_comp and (v_cont->>cfg.destino::text)::integer <= v_min then
          v_novo := cfg.destino;
          v_motivo := ''comprovante_matheus'';
        else';
begin
  d := pg_get_functiondef('public.roteamento_matheus_tick()'::regprocedure);
  if position('comprovante_matheus' in d) > 0 then
    return;  -- já tem o degrau
  end if;
  if (length(d) - length(replace(d, v_de, ''))) / length(v_de) <> 1
     or (length(d) - length(replace(d, v_decl_de, ''))) / length(v_decl_de) <> 1 then
    raise exception 'roteamento_matheus_tick mudou: o trecho da decisão não foi achado uma vez só — conferir antes de aplicar';
  end if;
  execute replace(replace(d, v_decl_de, v_decl_para), v_de, v_para);
end
$gancho$;
