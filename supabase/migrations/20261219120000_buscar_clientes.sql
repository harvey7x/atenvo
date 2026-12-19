-- Busca de clientes na paleta (⌘K) (dono 19/12): "tem que aparecer cliente, mesmo que seja em pós-venda, um não elegível…
-- nome, número, mesmo que não tenha pontuação". Procura em TODOS os contatos que a pessoa pode ver (RLS vale: security invoker),
-- por nome (sem acento, cada palavra em qualquer ordem), telefone ou CPF (só os dígitos; com ou sem o 55/9 da frente).
create or replace function public.buscar_clientes(p_termo text, p_limite int default 8)
returns table (contato_id uuid, nome text, telefone text, cpf text, conversa_id uuid, etapa text, situacao text, ultima timestamptz)
language sql stable security invoker set search_path = public, pg_temp as $$
  with t as (
    select translate(lower(trim(coalesce(p_termo, ''))), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn') as n,
           regexp_replace(coalesce(p_termo, ''), '\D', '', 'g') as d),
  w as (
    select t.n, t.d,
           array(select x from unnest(string_to_array(regexp_replace(t.n, '[^a-z0-9 ]', ' ', 'g'), ' ')) x where x <> '' and x !~ '^[0-9]+$') as ls
      from t),
  c as (
    select ct.id, ct.nome, ct.telefone, ct.cpf,
           translate(lower(coalesce(ct.nome, '')), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn') as nn,
           regexp_replace(coalesce(ct.telefone, ''), '\D', '', 'g') as td,
           regexp_replace(coalesce(ct.cpf, ''), '\D', '', 'g') as cd
      from contatos ct
     where ct.mesclado_para is null)
  select c.id, c.nome, c.telefone, c.cpf, cv.id, op.etapa, op.status, cv.ult
    from c cross join w
    left join lateral (select v.id, v.ultima_interacao_em as ult from conversas v where v.contato_id = c.id
                        order by v.ultima_interacao_em desc nulls last limit 1) cv on true
    left join lateral (select fc.nome as etapa, o.status::text as status from oportunidades o left join funil_colunas fc on fc.id = o.coluna_id
                        where o.contato_id = c.id order by o.atualizado_em desc nulls last limit 1) op on true
   where (cardinality(w.ls) > 0 or length(w.d) >= 4)
     -- cada palavra do nome digitada aparece no nome (em qualquer ordem)
     and not exists (select 1 from unnest(w.ls) x where position(x in c.nn) = 0)
     -- número (4+ dígitos): telefone ou CPF; os 8 últimos casam com ou sem 55, DDD e o 9 da frente
     and (length(w.d) < 4
          or c.td like '%' || w.d || '%' or c.cd like '%' || w.d || '%'
          or (length(w.d) >= 8 and c.td like '%' || right(w.d, 8)))
   order by (cardinality(w.ls) > 0 and c.nn like array_to_string(w.ls, ' ') || '%') desc, cv.ult desc nulls last, c.nome
   limit least(greatest(coalesce(p_limite, 8), 1), 20)
$$;
revoke all on function public.buscar_clientes(text, int) from public, anon;
grant execute on function public.buscar_clientes(text, int) to authenticated;
