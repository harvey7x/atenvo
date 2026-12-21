CREATE OR REPLACE FUNCTION public.disparo_nao_mandar(p_contato uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select case
    when exists (select 1 from adm_fechados f where f.contato_id = p_contato)
      or exists (select 1 from oportunidades o where o.contato_id = p_contato and o.status = 'ganho') then 'cliente fechado'
    when exists (select 1 from presenciais p where p.contato_id = p_contato and p.status = 'marcado' and p.quando > now() - interval '7 days') then 'visita marcada'
    when exists (select 1 from ligacoes_marcadas l where l.contato_id = p_contato and l.criado_em > now() - interval '30 days'
                   and (l.status = 'marcada' or (l.status in ('ligou', 'nao_atendeu') and l.status_em > now() - interval '7 days')))
      or exists (select 1 from atd_reunioes r where r.contato_id = p_contato and r.status in ('marcada', 'feita') and r.inicio > now() - interval '7 days') then 'ligação marcada'
    when exists (select 1 from oportunidades o where o.contato_id = p_contato and o.status = 'perdido' and o.motivo_perda = 'nao_elegivel') then 'não elegível'
    -- (21/12) cliente com quem alguém da equipe falou nos últimos 7 dias é da equipe: o disparo não entra no meio
    when exists (select 1 from mensagens m join conversas c on c.id = m.conversa_id where c.contato_id = p_contato and m.direcao = 'saida'
                   and m.criado_em > now() - interval '7 days' and m.tipo::text not in ('sistema', 'nota_interna')
                   and (m.autor_id is not null or m.origem = 'telefone')) then 'equipe atendendo'
  end
$function$;
