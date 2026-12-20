-- 20/12: recado de fim de semana não sai quando a Allana já respondeu depois do cliente ou acabou de passar para a equipe (releitura, item 12).
CREATE OR REPLACE FUNCTION public.allana_fds_recado_pendentes(p_executar boolean DEFAULT false, p_agora timestamp with time zone DEFAULT now(), p_limite integer DEFAULT 6)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_sab date := public.allana_fds_sabado(p_agora);
  v_ini timestamptz;
  x record;
  v_id bigint;
  v_lista jsonb := '[]'::jsonb;
begin
  if v_sab is null then return jsonb_build_object('ok', true, 'fds', false, 'lista', v_lista); end if;
  if not coalesce((select c.fds_recado_ativo from public.allana_ponte_config c where c.id = 1), false) then
    return jsonb_build_object('ok', true, 'fds', true, 'desligado', true, 'lista', v_lista); end if;
  v_ini := v_sab::timestamp at time zone 'America/Sao_Paulo';
  for x in
    with base as (
      select c.id, c.organizacao_id, c.canal_id, c.contato_id, ct.nome,
             (select max(m.criado_em) from public.mensagens m where m.conversa_id = c.id and m.direcao = 'entrada') ult_cli
        from public.conversas c
        join public.canais k on k.id = c.canal_id
        left join public.contatos ct on ct.id = c.contato_id
       where c.ultima_interacao_em >= v_ini
         and k.tipo = 'whatsapp' and k.ativo and k.status_integracao = 'conectado'
    )
    select b.*, public.allana_fds_motivo(b.id) motivo
      from base b
     where b.ult_cli >= v_ini and b.ult_cli <= p_agora - interval '2 minutes'   -- deixa o cliente terminar de escrever
       and not exists (select 1 from public.allana_fds_recado r where r.conversa_id = b.id and r.fds = v_sab)
       -- pessoa da equipe respondendo: falou nas últimas 2 h ou depois da mensagem do cliente
       and not exists (select 1 from public.mensagens m where m.conversa_id = b.id and m.direcao = 'saida' and m.tipo <> 'nota_interna'
                        and (m.autor_id is not null or m.origem = 'telefone') and m.criado_em > least(p_agora - interval '2 hours', b.ult_cli))
       -- a Allana puxou a conversa neste fim de semana: ela continua
       and not exists (select 1 from public.allana_fila f where f.conversa_id = b.id and f.status = 'enviada' and f.tipo <> 'assumir' and f.enviada_em >= v_ini)
       -- (20/12, casos da15edf8 e 51304da6) a Allana já respondeu depois da última mensagem do cliente (ex.: acabou de marcar a ligação
       -- e passar para a equipe): o recado "segunda a gente te retorna" contradiz o que ela combinou
       and not exists (select 1 from public.mensagens m where m.conversa_id = b.id and m.direcao = 'saida' and m.metadados->>'fluxo' = 'allana'
                        and m.criado_em > b.ult_cli)
       and not exists (select 1 from public.mensagens m where m.conversa_id = b.id and m.tipo = 'nota_interna'
                        and m.conteudo ilike '%lana passou este cliente para a equipe%' and m.criado_em > p_agora - interval '2 hours')
       and not exists (select 1 from public.wa_optout o where o.contato_id = b.contato_id)
       and not exists (select 1 from public.atd_wa_optout o where o.contato_id = b.contato_id)
       and public.allana_fds_motivo(b.id) is not null
     order by b.ult_cli
     limit greatest(1, p_limite)
  loop
    v_id := null;
    if p_executar then
      insert into public.allana_fds_recado (conversa_id, organizacao_id, canal_id, contato_id, fds, motivo, cliente_msg_em)
      values (x.id, x.organizacao_id, x.canal_id, x.contato_id, v_sab, x.motivo, x.ult_cli)
      on conflict (conversa_id, fds) do nothing
      returning id into v_id;
      continue when v_id is null;
      -- o robô antigo não fala por cima
      insert into public.bot_conversa_estado (conversa_id, organizacao_id, canal_id, contato_id, pausado, motivo_pausa)
      values (x.id, x.organizacao_id, x.canal_id, x.contato_id, true, 'fds_recado')
      on conflict (conversa_id) do update set pausado = true,
        motivo_pausa = case when public.bot_conversa_estado.pausado then public.bot_conversa_estado.motivo_pausa else 'fds_recado' end;
    end if;
    v_lista := v_lista || jsonb_build_object('id', v_id, 'conversa_id', x.id, 'nome', x.nome, 'motivo', x.motivo, 'cliente_msg_em', x.ult_cli);
  end loop;
  return jsonb_build_object('ok', true, 'fds', true, 'sabado', v_sab, 'lista', v_lista);
end $function$;
