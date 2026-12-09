-- 09/12 (dono): na planilha, no lugar da marca "Senha do INSS", a FASE em que o cliente está
-- (Iris qualificando, proposta, documentos, esperando atendente, com atendente...). Só o rótulo, nada de dado sensível.
create or replace function public.planilha_fases(p_org uuid, p_contatos uuid[])
returns table(contato_id uuid, fase text)
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if not public.fila_iris_acesso(p_org) then
    raise exception 'sem acesso à fila' using errcode = '42501';
  end if;
  if coalesce(array_length(p_contatos, 1), 0) > 2000 then
    raise exception 'valor inválido' using errcode = '22023';
  end if;
  return query
  with ct as (
    select c.id from public.contatos c
     where c.id = any(p_contatos) and c.organizacao_id = p_org
  ), base as (
    select ct.id as contato_id, s.*
      from ct
      left join lateral (
        select cv.id as conversa_id, ss.status, ss.etapa, ss.dados, ss.id as sessao_id
          from public.conversas cv
          left join lateral (select x.* from public.ia_sessoes x where x.conversa_id = cv.id
                              order by x.atualizado_em desc limit 1) ss on true
         where cv.contato_id = ct.id
         order by ss.atualizado_em desc nulls last, cv.ultima_entrada_em desc nulls last
         limit 1) s on true
  ), m as (
    select b.*,
      (select max(coalesce(mm.enviada_em, mm.criado_em)) from public.mensagens mm
        where mm.conversa_id = b.conversa_id and mm.direcao = 'saida' and mm.origem = 'bot') as bot_em,
      (select max(coalesce(mm.enviada_em, mm.criado_em)) from public.mensagens mm
        where mm.conversa_id = b.conversa_id and mm.direcao = 'saida' and mm.origem in ('atenvo', 'telefone')
          and mm.tipo <> all (array['sistema'::mensagem_tipo, 'nota_interna'::mensagem_tipo])) as humano_em,
      (select e.tipo from public.ia_eventos e
        where e.sessao_id = b.sessao_id
          and e.tipo in ('iris_oferta_proposta', 'iris_portabilidade_proposta', 'iris_proposta_resposta')
        order by e.criado_em desc limit 1) as ult_proposta
      from base b
  )
  select m.contato_id,
    case
      when coalesce(m.dados->>'motivo_nao_elegivel', '') <> '' then 'nao_elegivel'
      when m.status = 'ativa' and not (m.dados ? 'aguardando_humano_em')
           and coalesce(m.dados->>'govbr_roteiro', '') not in ('fim', 'ligacao', 'sem_senha')
           and (m.humano_em is null or m.humano_em < coalesce(m.bot_em, '-infinity'))
        then case
          when m.etapa in ('coleta_docs', 'extratos') then 'documentos'
          when m.etapa = 'triagem_govbr' then 'govbr'
          when m.etapa = 'conclusao' then 'finalizando'
          -- a proposta só conta antes dos documentos (aceitou, a Iris passa para a coleta)
          when m.ult_proposta in ('iris_oferta_proposta', 'iris_portabilidade_proposta') then 'proposta'
          else 'qualificando' end
      when m.humano_em is not null and m.humano_em >= coalesce(m.bot_em, '-infinity') then 'atendente'
      else 'esperando'
    end
    from m;
end $$;
revoke all on function public.planilha_fases(uuid, uuid[]) from public, anon;
grant execute on function public.planilha_fases(uuid, uuid[]) to authenticated;
