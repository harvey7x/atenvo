-- Contratos fechados por dia (oportunidade marcada como ganho) e quantos tiveram conversa com a Allana ANTES de fechar.
-- Só contagens; lida pelo usuário de auditoria no painel dos três números (20/12).
create or replace function auditoria.contratos(p_dias int default 15)
returns table (dia date, contratos bigint, contratos_com_allana bigint)
language sql stable security definer set search_path = public, private as $$
  select d.dia,
    count(o.id),
    count(o.id) filter (where exists (select 1 from public.allana_conversas a join public.conversas c on c.id = a.conversa_id
                                      where c.contato_id = o.contato_id and a.criado_em < o.fechado_em))
  from (select (now() at time zone 'America/Sao_Paulo')::date - g as dia from generate_series(0, greatest(p_dias,1) - 1) g) d
  left join public.oportunidades o on o.status = 'ganho' and (o.fechado_em at time zone 'America/Sao_Paulo')::date = d.dia
  group by d.dia order by d.dia;
$$;
revoke all on function auditoria.contratos(int) from public, anon, authenticated;
grant execute on function auditoria.contratos(int) to auditoria_leitura;
