-- 17/12 (dono: "quando o cliente tiver marcado ligação, deixe um ícone aqui, mostrando que o cliente marcou ligação, pro atendente
-- não se confundir"): a ligação em aberto de cada cliente da planilha, com quem vai ligar. ligacoes_lista só mostra ao atendente as
-- DELE; aqui o dono do cliente também vê a que ficou com outra pessoa (a manhã da Giovana é dividida). Só hora e nome.
create or replace function public.planilha_ligacoes(p_org uuid, p_contatos uuid[])
returns table(contato_id uuid, quando timestamptz, quem text, minha boolean)
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
#variable_conflict use_column
declare v_uid uuid := auth.uid(); v_admin boolean; v_de timestamptz;
begin
  if not public.fila_iris_acesso(p_org) then raise exception 'sem acesso à fila' using errcode = '42501'; end if;
  if coalesce(array_length(p_contatos, 1), 0) > 2000 then raise exception 'valor inválido' using errcode = '22023'; end if;
  v_admin := public.papel_na_org(p_org) = 'admin';
  -- as que ficaram para trás: 5 dias, como a tela Ligações; o controle conta de 17/12 em diante
  v_de := greatest(timestamptz '2026-12-17 00:00-03', date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo' - interval '5 days');
  return query
  select distinct on (x.contato_id) x.contato_id, x.quando, u.nome::text, coalesce(x.atendente_id = v_uid, false)
    from (select r.contato_id, r.inicio as quando, r.responsavel_id as atendente_id from public.atd_reunioes r
           where r.organizacao_id = p_org and r.contato_id = any(p_contatos) and r.tipo = 'ligacao' and r.status = 'marcada' and r.inicio >= v_de
          union all
          select l.contato_id, l.ligar_em, l.atendente_id from public.ligacoes_marcadas l
           where l.organizacao_id = p_org and l.contato_id = any(p_contatos) and l.forma = 'ligacao' and l.status = 'marcada' and l.ligar_em >= v_de) x
    join public.contatos ct on ct.id = x.contato_id
    left join public.fila_iris_estado e on e.contato_id = x.contato_id
    left join public.usuarios u on u.id = x.atendente_id
   where v_admin or x.atendente_id = v_uid or ct.responsavel_id = v_uid or e.dono_id = v_uid
   order by x.contato_id, x.quando;
end $$;
revoke all on function public.planilha_ligacoes(uuid, uuid[]) from public, anon;
grant execute on function public.planilha_ligacoes(uuid, uuid[]) to authenticated;
