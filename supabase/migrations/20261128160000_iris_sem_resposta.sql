-- 28/11 (dono: "tem cliente que ficou sem resposta, que ela não deu continuidade; corrige para isso não acontecer mais,
-- e retorna o atendimento, finaliza ele").
--
-- DIAGNÓSTICO: 136 conversas com a última mensagem do CLIENTE sem resposta de ninguém há mais de 2 h (até 12 dias).
-- 119 delas seguem o mesmo roteiro: a Iris entregou ao colega (senha do INSS / coleta dos extratos), a pessoa da equipe
-- assumiu (a sessão pausa — regra do dono de 03/11, "assim que eu mandar mensagem, eu assumi") e depois ninguém mais
-- respondeu. Com a sessão pausada, a mensagem nova do cliente NÃO acorda a Iris (fn_ia_sessao_mensagem só reage a
-- sessão ativa) e o único caminho de volta era o botão "A Iris agora" (iris_assumir_enfileirar), usado 23 vezes em
-- 14–18/11 e nunca mais.
--
-- REGRA NOVA (automática): cliente escreveu e NINGUÉM (pessoa ou Iris) respondeu em p_horas (padrão 4 h), dentro da janela
-- 07:30–21:00 de SP → a Iris assume de novo pela fila de retomada de sempre (iris_assumir_enfileirar → iris_retomada_lote_tick:
-- 1 por número a cada 5 min, pede desculpa leve pela demora e segue de onde parou; nota interna avisa a equipe).
-- Quem a Iris não pode tocar (irritado, não elegível, fechado, representação, opt-out…) é marcado "precisa de humano"
-- com o motivo, para a equipe ver — nunca fica mudo. Uma conversa só volta à fila 24 h depois da última entrada nela.
create or replace function public.iris_sem_resposta_tick(p_horas integer default 4, p_max integer default 60)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_sp timestamp := now() at time zone 'America/Sao_Paulo';
  v_min int := extract(hour from v_sp)::int * 60 + extract(minute from v_sp)::int;
  r record;
  v_res text;
  v_fila int := 0;
  v_humano int := 0;
  v_pul int := 0;
  v_det jsonb := '[]'::jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtext('iris_sem_resposta_tick')) then
    return jsonb_build_object('ocupado', true);
  end if;
  -- mesma janela da fila de retomada (ela libera até 21:28); aqui para às 21:00 para a fila esvaziar antes
  if v_min < 7 * 60 + 30 or v_min >= 21 * 60 then
    return jsonb_build_object('fora_do_horario', true);
  end if;

  for r in
    with cand as (
      select s.id as sessao_id, s.conversa_id, s.status, s.etapa, s.canal_id,
             u.em as ult_em, u.direcao as ult_dir
        from public.ia_sessoes s
        join public.conversas c on c.id = s.conversa_id
        join public.canais k on k.id = s.canal_id
        join public.bot_canal_config bcc on bcc.canal_id = s.canal_id
        cross join lateral (
          select coalesce(m.enviada_em, m.criado_em) as em, m.direcao::text as direcao
            from public.mensagens m
           where m.conversa_id = s.conversa_id and m.tipo::text not in ('nota_interna', 'sistema')
           order by coalesce(m.enviada_em, m.criado_em) desc limit 1
        ) u
       where s.status in ('ativa', 'pausada')
         and s.ultima_msg_cliente_em > now() - interval '30 days'
         and c.arquivada_em is null and c.status::text = 'aberta'
         -- (a Iris DESLIGADA pela equipe também entra: iris_assumir_enfileirar devolve 'ia_desligada_pela_equipe' e a
         --  conversa vira "precisa de humano" — a equipe que desligou é quem tem que responder; a Iris não toca)
         and k.ativo and k.status_integracao::text = 'conectado'
         and not coalesce(k.envio_restrito, false) and k.conflito_com is null
         and bcc.ia_enabled and bcc.iris_config -> 'ativo' = 'true'::jsonb
         and not exists (select 1 from public.iris_retomada_fila f
                          where f.sessao_id = s.id and f.criado_em > now() - interval '24 hours')
    )
    select * from cand
     where ult_dir = 'entrada' and ult_em < now() - make_interval(hours => p_horas)
     order by ult_em asc
     limit p_max
  loop
    v_res := public.iris_assumir_enfileirar(r.conversa_id, 0);
    if v_res = 'enfileirada' then
      v_fila := v_fila + 1;
    elsif v_res in ('ja_respondida') or v_res like 'conversa_%' or v_res like 'erro:%' then
      v_pul := v_pul + 1;
    else
      -- a Iris não pode tocar (irritado, não elegível, fechado, representação, opt-out, desligada…): a equipe precisa ver
      update public.conversas
         set precisa_humano = true, precisa_humano_motivo = 'sem_resposta_' || left(v_res, 40), precisa_humano_em = now()
       where id = r.conversa_id and coalesce(precisa_humano, false) = false;
      if found then v_humano := v_humano + 1; else v_pul := v_pul + 1; end if;
    end if;
    v_det := v_det || jsonb_build_object('conversa', left(r.conversa_id::text, 8), 'res', v_res);
  end loop;
  return jsonb_build_object('enfileiradas', v_fila, 'marcadas_humano', v_humano, 'puladas', v_pul, 'horas', p_horas, 'detalhe', v_det);
end
$function$;

comment on function public.iris_sem_resposta_tick(integer, integer) is
  '28/11: cliente sem resposta de ninguém há p_horas → a Iris assume pela fila de retomada; quem ela não pode tocar vira "precisa de humano".';

-- agendador: a cada 10 min (a função só age das 07:30 às 21:00 de SP)
select cron.unschedule(jobid) from cron.job where jobname = 'iris_sem_resposta';
select cron.schedule('iris_sem_resposta', '*/10 * * * *', $$select public.iris_sem_resposta_tick(4, 60)$$);
