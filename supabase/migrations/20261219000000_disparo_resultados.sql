-- ============================================================================
-- ACOMPANHAMENTO DOS DISPAROS (dono 18/12: "quero acompanhar o remarketing… disparo inteligente… ter métricas…
-- quantos clientes foram retomados por conta de um disparo, quando responderam… quantos foram fechados através de um disparo").
--
-- Só LEITURA. Um disparo = as linhas de mensagens_agendadas com o mesmo metadados.disparo (ex.: 'margem-natal-19-12').
-- Unidade: CLIENTE (conversa). Para cada cliente:
--   · recebeu ........ a 1ª mensagem do disparo que saiu (status 'enviada')
--   · respondeu ...... o cliente escreveu em até 7 dias depois de receber (= retomado)
--   · avançou ........ depois de receber, o card foi para Documentos, Reunião marcada, Assinar ou Fechado
--   · fechou ......... o card virou 'ganho' depois de receber
--   · pediu para parar opt-out registrado depois de receber
-- O nome que aparece é metadados.disparo_nome (senão o código do disparo).
-- Quem pode: admin ou supervisor da organização.
-- ============================================================================

create or replace function public.disparo_resultados(p_dias int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_org uuid;
  v_ini timestamptz;
  v_res jsonb;
begin
  if auth.uid() is null then raise exception 'nao_autenticado' using errcode = 'insufficient_privilege'; end if;
  select ou.organizacao_id into v_org
    from organizacao_usuarios ou
   where ou.usuario_id = auth.uid() and ou.status = 'ativo' and ou.papel::text in ('admin', 'supervisor')
   order by (ou.papel::text = 'admin') desc limit 1;
  if v_org is null then raise exception 'sem_permissao' using errcode = 'insufficient_privilege'; end if;
  v_ini := now() - make_interval(days => greatest(1, least(coalesce(p_dias, 30), 120)));

  with
  linhas as (
    select a.metadados->>'disparo' disparo, a.metadados->>'disparo_nome' nome, a.conversa_id, a.contato_id, a.canal_id,
           coalesce(a.nome_canal_snapshot, k.nome_interno) numero, a.status, a.executar_em, a.enviada_em,
           nullif(a.metadados->>'legenda', '')::int legenda, case when a.tipo = 'imagem' then a.texto end legenda_texto
      from mensagens_agendadas a left join canais k on k.id = a.canal_id
     where a.organizacao_id = v_org and a.metadados ? 'disparo' and a.executar_em >= v_ini
  ),
  cli as (
    select l.disparo, l.conversa_id, max(l.contato_id::text)::uuid contato_id, max(l.numero) numero,
           min(l.enviada_em) filter (where l.status = 'enviada') recebeu_em,
           bool_or(l.status in ('agendada', 'processando')) falta,
           max(l.legenda) legenda
      from linhas l group by 1, 2
  ),
  res as (
    select c.*,
           r.em respondeu_em,
           o.status_op, o.coluna, o.movimentado_em, o.fechado_em, o.responsavel,
           (c.recebeu_em is not null and o.status_op = 'ganho' and o.fechado_em > c.recebeu_em) fechou,
           (c.recebeu_em is not null and o.movimentado_em > c.recebeu_em and o.coluna in ('Documentos', 'Reuniao Marcada', 'Assinar', 'Fechado')) avancou,
           (c.recebeu_em is not null and exists (
              select 1 from wa_optout w where w.contato_id = c.contato_id and w.criado_em > c.recebeu_em
              union all select 1 from atd_wa_optout w where w.contato_id = c.contato_id and w.criado_em > c.recebeu_em)) parou
      from cli c
      left join lateral (
        select min(m.criado_em) em from mensagens m
         where c.recebeu_em is not null and m.conversa_id = c.conversa_id and m.direcao = 'entrada'
           and m.criado_em > c.recebeu_em and m.criado_em < c.recebeu_em + interval '7 days'
      ) r on true
      left join lateral (
        select o.status::text status_op, fc.nome coluna, o.movimentado_em, o.fechado_em, u.nome responsavel
          from oportunidades o left join funil_colunas fc on fc.id = o.coluna_id left join usuarios u on u.id = o.responsavel_id
         where o.contato_id = c.contato_id and o.organizacao_id = v_org
         order by o.atualizado_em desc nulls last limit 1
      ) o on true
  ),
  por_disparo as (
    select r.disparo,
           coalesce((select max(l.nome) from linhas l where l.disparo = r.disparo), r.disparo) nome,
           (select min(l.executar_em) from linhas l where l.disparo = r.disparo) inicio,
           (select max(l.executar_em) from linhas l where l.disparo = r.disparo) fim,
           count(*) clientes,
           count(*) filter (where r.recebeu_em is not null) receberam,
           count(*) filter (where r.recebeu_em is null and r.falta) na_fila,
           count(*) filter (where r.recebeu_em is null and not r.falta) nao_sairam,
           count(*) filter (where r.respondeu_em is not null) responderam,
           count(*) filter (where r.avancou or r.fechou) avancaram,
           count(*) filter (where r.fechou) fecharam,
           count(*) filter (where r.parou) pararam,
           round((percentile_cont(0.5) within group (order by extract(epoch from r.respondeu_em - r.recebeu_em) / 60)
                 filter (where r.respondeu_em is not null))::numeric)::int mediana_min,
           bool_or(r.falta) no_ar
      from res r group by r.disparo
  )
  select jsonb_build_object(
    'agora', now(),
    'disparos', coalesce((select jsonb_agg(jsonb_build_object(
        'disparo', d.disparo, 'nome', d.nome, 'inicio', d.inicio, 'fim', d.fim, 'no_ar', d.no_ar,
        'clientes', d.clientes, 'receberam', d.receberam, 'na_fila', d.na_fila, 'nao_sairam', d.nao_sairam,
        'responderam', d.responderam, 'avancaram', d.avancaram, 'fecharam', d.fecharam, 'pararam', d.pararam, 'mediana_min', d.mediana_min,
        'por_dia', coalesce((select jsonb_agg(jsonb_build_object('dia', x.dia, 'receberam', x.rec, 'responderam', x.resp) order by x.dia) from (
            select dia, sum(rec)::int rec, sum(resp)::int resp from (
              select (r.recebeu_em at time zone 'America/Sao_Paulo')::date dia, 1 rec, 0 resp from res r where r.disparo = d.disparo and r.recebeu_em is not null
              union all
              select (r.respondeu_em at time zone 'America/Sao_Paulo')::date, 0, 1 from res r where r.disparo = d.disparo and r.respondeu_em is not null) z group by dia) x), '[]'::jsonb),
        'por_numero', coalesce((select jsonb_agg(jsonb_build_object('numero', x.numero, 'receberam', x.rec, 'responderam', x.resp, 'fecharam', x.fec) order by x.rec desc) from (
            select r.numero, count(*) filter (where r.recebeu_em is not null) rec, count(*) filter (where r.respondeu_em is not null) resp, count(*) filter (where r.fechou) fec
              from res r where r.disparo = d.disparo group by r.numero) x), '[]'::jsonb),
        'por_legenda', coalesce((select jsonb_agg(jsonb_build_object('legenda', x.legenda, 'texto', x.texto, 'receberam', x.rec, 'responderam', x.resp) order by x.legenda) from (
            select r.legenda, (select max(l.legenda_texto) from linhas l where l.disparo = d.disparo and l.legenda = r.legenda) texto,
                   count(*) filter (where r.recebeu_em is not null) rec, count(*) filter (where r.respondeu_em is not null) resp
              from res r where r.disparo = d.disparo and r.legenda is not null group by r.legenda) x), '[]'::jsonb)
      ) order by d.inicio desc) from por_disparo d), '[]'::jsonb),
    'respondentes', coalesce((select jsonb_agg(x order by x->>'respondeu_em' desc) from (
        select jsonb_build_object(
          'disparo', r.disparo, 'conversa_id', r.conversa_id, 'nome', coalesce(ct.nome, 'Sem nome'), 'numero', r.numero,
          'recebeu_em', r.recebeu_em, 'respondeu_em', r.respondeu_em,
          'minutos', round(extract(epoch from r.respondeu_em - r.recebeu_em) / 60)::int,
          'etapa', r.coluna, 'responsavel', r.responsavel,
          'situacao', case when r.fechou then 'fechou' when r.avancou then 'avancou' when r.parou then 'parou' else 'respondeu' end) x
          from res r left join contatos ct on ct.id = r.contato_id
         where r.respondeu_em is not null
         order by r.respondeu_em desc limit 500) y), '[]'::jsonb)
  ) into v_res;
  return v_res;
end
$$;

revoke all on function public.disparo_resultados(int) from public, anon;
grant execute on function public.disparo_resultados(int) to authenticated;

-- nomes dos disparos já feitos (aparecem na tela)
update public.mensagens_agendadas set metadados = metadados || jsonb_build_object('disparo_nome', 'Margem baixa ou zerada (Natal)')
 where metadados->>'disparo' = 'margem-natal-19-12' and not metadados ? 'disparo_nome';
update public.mensagens_agendadas set metadados = metadados || jsonb_build_object('disparo_nome', 'Desculpa pela demora (fim de ano)')
 where metadados->>'disparo' = 'desculpa-fim-de-ano-18-12' and not metadados ? 'disparo_nome';
