-- 16/12 (dono: "a mesma coisa para os clientes de hoje"): quem já estava pronto antes do aviso existir também entra.
-- chamar_em + fala: ela chama a pessoa uma vez, com uma fala só, mesmo o cliente tendo sido passado horas antes.
alter table public.allana_avisos add column if not exists chamar_em timestamptz, add column if not exists fala text;

-- avisos da pessoa: o dono é sempre o atendente ATUAL da conversa
create or replace function public.allana_avisos_meus(p_org uuid)
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  if public.assistente_papel(p_org, v_uid) is null then raise exception 'sem_acesso' using errcode = 'insufficient_privilege'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'conversa_id', x.conversa_id, 'cliente', x.cliente, 'tipo', x.tipo,
                   'resumo', x.resumo, 'criado_em', x.criado_em, 'chamar_em', x.chamar_em, 'falado', x.falado_em is not null) order by x.criado_em), '[]'::jsonb)
            from (select a.*, coalesce(nullif(btrim(ct.nome), ''), 'Cliente') cliente
                    from allana_avisos a
                    join conversas c on c.id = a.conversa_id
                    left join contatos ct on ct.id = c.contato_id
                   where a.organizacao_id = p_org and a.visto_em is null and a.criado_em > now() - interval '72 hours'
                     and c.atendente_id = v_uid and c.status = 'aberta' and c.arquivada_em is null
                     and not exists (select 1 from mensagens h where h.conversa_id = c.id and h.direcao = 'saida' and h.tipo <> 'nota_interna'
                                       and (h.autor_id is not null or h.origem = 'telefone') and h.criado_em > a.criado_em)
                   order by a.criado_em desc limit 30) x);
end
$function$;
revoke all on function public.allana_avisos_meus(uuid) from public, anon;
grant execute on function public.allana_avisos_meus(uuid) to authenticated, service_role;

