-- 28/11 (dono: "isso não pode ser avisado no sábado, nem no domingo, nem nos feriados; só de segunda a sexta"):
-- o aviso do Theo no grupo só sai em DIA ÚTIL (hora de São Paulo). O calendário é o mesmo do Dashboard
-- (dash_v5s_feriados: nacionais + Carnaval seg/ter + Corpus Christi + 20/09 RS, 2026–2027).
create or replace function public.dia_util_sp(p_quando timestamptz default now())
returns boolean
language sql
stable
as $function$
  select extract(isodow from (p_quando at time zone 'America/Sao_Paulo')) between 1 and 5
     and not ((p_quando at time zone 'America/Sao_Paulo')::date = any (public.dash_v5s_feriados()));
$function$;
comment on function public.dia_util_sp(timestamptz) is '28/11: segunda a sexta (SP) e fora dos feriados de dash_v5s_feriados().';

-- iris_sem_resposta_tick: fora de dia útil a Iris continua retomando quem ela pode; o AVISO À EQUIPE (quem ela não pode
-- tocar) fica para o próximo dia útil — a candidata volta a ser avaliada (não há linha na fila) e sai com as horas certas.
create or replace function public.iris_sem_resposta_tick(p_horas integer default 4, p_max integer default 60)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_sp timestamp := now() at time zone 'America/Sao_Paulo';
  v_min int := extract(hour from v_sp)::int * 60 + extract(minute from v_sp)::int;
  v_util boolean := public.dia_util_sp(now());
  r record;
  v_res text;
  v_fila int := 0;
  v_grupo int := 0;
  v_espera int := 0;
  v_pul int := 0;
  v_id uuid;
  v_det jsonb := '[]'::jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtext('iris_sem_resposta_tick')) then
    return jsonb_build_object('ocupado', true);
  end if;
  if v_min < 7 * 60 + 30 or v_min >= 21 * 60 then
    return jsonb_build_object('fora_do_horario', true);
  end if;

  for r in
    with cand as (
      select s.id as sessao_id, s.conversa_id, s.status, s.etapa, s.canal_id, c.atendente_id,
             u.em as ult_em, u.direcao as ult_dir, u.texto as ult_texto
        from public.ia_sessoes s
        join public.conversas c on c.id = s.conversa_id
        join public.canais k on k.id = s.canal_id
        join public.bot_canal_config bcc on bcc.canal_id = s.canal_id
        cross join lateral (
          select coalesce(m.enviada_em, m.criado_em) as em, m.direcao::text as direcao,
                 case when m.tipo::text = 'texto' then m.conteudo else '[' || m.tipo::text || ']' end as texto
            from public.mensagens m
           where m.conversa_id = s.conversa_id and m.tipo::text not in ('nota_interna', 'sistema')
           order by coalesce(m.enviada_em, m.criado_em) desc limit 1
        ) u
       where s.status in ('ativa', 'pausada')
         and s.ultima_msg_cliente_em > now() - interval '30 days'
         and c.arquivada_em is null and c.status::text = 'aberta'
         and k.ativo and k.status_integracao::text = 'conectado'
         and not coalesce(k.envio_restrito, false) and k.conflito_com is null
         and bcc.ia_enabled and bcc.iris_config -> 'ativo' = 'true'::jsonb
         and not exists (select 1 from public.iris_retomada_fila f
                          where f.sessao_id = s.id and f.criado_em > now() - interval '24 hours')
         and not exists (select 1 from public.equipe_avisos_grupo g
                          where g.conversa_id = s.conversa_id and g.criado_em > now() - interval '24 hours')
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
    elsif not v_util then
      v_espera := v_espera + 1;   -- sábado, domingo ou feriado: o aviso à equipe espera o próximo dia útil
    else
      v_id := public.equipe_aviso_enfileirar(r.conversa_id, r.atendente_id, 'sem_resposta_' || left(v_res, 40), r.ult_texto);
      if v_id is not null then v_grupo := v_grupo + 1; else v_pul := v_pul + 1; end if;
    end if;
    v_det := v_det || jsonb_build_object('conversa', left(r.conversa_id::text, 8), 'res', v_res);
  end loop;
  return jsonb_build_object('enfileiradas', v_fila, 'avisos_grupo', v_grupo, 'esperam_dia_util', v_espera, 'puladas', v_pul, 'dia_util', v_util, 'horas', p_horas, 'detalhe', v_det);
end
$function$;
