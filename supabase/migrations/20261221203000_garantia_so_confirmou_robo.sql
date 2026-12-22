-- 21/12 (revisão, dono autorizou): "bgd / vou aguardar / fico no aguardo / já" não pedem resposta; robô do gov.br é mensagem automática
CREATE OR REPLACE FUNCTION public.so_agradeceu(p_texto text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select position('?' in coalesce(p_texto,'')) = 0 and coalesce(trim(regexp_replace(
    -- (20/12, caso Linesa/CAF) "Não obrigada" / "Não, obrigado" / "Não quero, obrigada" é recusa educada: nada a responder (o vigia assumia)
    regexp_replace(regexp_replace(lower(translate(coalesce(p_texto,''), 'áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ', 'aaaaeeiooouc' || 'aaaaeeiooouc')), '[^a-z ]', ' ', 'g'),
      '^\s*(nao|n)\s+((quero|preciso)\s+)?(obrigad|brigad|obg|grat)', '\4'),
    '\m(ok|okay|okk|obrigad[oa]|obgd?a?|brigad[oa]|muito|muitissimo|ta|bom|bem|certo|beleza|blz|valeu|amem|tudo|igualmente|dia|boa|tarde|noite|tchau|deus|abencoe|te|meu|minha|anjo|querida?|de|nada|e|entendi|combinado|aguardo|fico|no|aguardando|perfeito|otimo|show|joia|legal|feliz|final|semana|fim|um|uma|pra|voce|vc|tambem|tb|natal|ano|novo|grata|grato|abraco|abracos|beijo|beijos|to|indo|embora|ate|logo|estarei|estaremos|la|deixa|assim|mas|bgd|bgda|obgda|aguardar|aguardarei|aguardo|espero|esperando|esperar|vou|certinho|entao)\M', '', 'g')), '') = ''
$function$;

CREATE OR REPLACE FUNCTION public.so_confirmou(p_conversa uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with ult as (select s.criado_em, coalesce(s.conteudo, '') conteudo from mensagens s where s.conversa_id = p_conversa and s.direcao = 'saida'
                 and s.tipo::text not in ('sistema', 'nota_interna') order by s.criado_em desc limit 1),
  novas as (select m.* from mensagens m, ult where m.conversa_id = p_conversa and m.direcao = 'entrada' and m.criado_em > ult.criado_em)
  select exists (select 1 from novas)
     and not exists (select 1 from novas n where not (n.tipo::text = 'texto' and (public.so_agradeceu(n.conteudo) or public.parece_automatica(n.conteudo)
           or (coalesce(n.conteudo, '') ~* '^\W*(n[aã]o|nao|n|sim|s|uhum|aham|isso|blz|t[aá]|ta bom|t[aá] certo|bom fim de semana|boa noite|bom dia|boa tarde|j[aá]|[oó]timo|bgd|ok)\W*$'
               and (select conteudo from ult) !~ '\?'))))
$function$;

CREATE OR REPLACE FUNCTION public.parece_automatica(p_texto text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select coalesce(p_texto, '') ~* '(agradece (o )?seu contato|mensagem autom[aá]tica|resposta autom[aá]tica|n[aã]o (estamos|estou) dispon[ií]vel no momento|fora do (nosso )?hor[aá]rio de atendimento|escolha uma (das )?op[çc]([aã]o|[õo]es)|digite (o n[uú]mero|1|uma op)|aviso tim|\mtim\M.{0,30}(aviso|informa|plano|fatura)|\m(claro|vivo|oi) informa|sua fatura|c[oó]digo de verifica[çc][aã]o|n[aã]o responda (a )?esta mensagem|este n[uú]mero n[aã]o recebe|canal oficial do governo federal|assistente virtual (com intelig[eê]ncia artificial )?do governo|voc[eê] est[aá] sendo atendid[oa] por (um|uma) (assistente|rob[oô]|atendente) virtual|sou (o|a) assistente virtual)'
$function$;

-- garantia de resposta usa as duas
CREATE OR REPLACE FUNCTION public.allana_garantia_enfileirar(p_executar boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_h int := extract(hour from now() at time zone 'America/Sao_Paulo'); v_dentro boolean; v_n int := 0; v_lista jsonb;
begin
  if not coalesce((select garantia_ativa from allana_ponte_config where id = 1), false) then return jsonb_build_object('nada', 'desligada'); end if;
  v_dentro := v_h >= 8 and v_h < 20;
  with base as (
    select a.conversa_id, coalesce(c.ultimo_canal_id, c.canal_id) canal_id, c.contato_id,
      (select max(m.criado_em) from mensagens m where m.conversa_id = a.conversa_id and m.direcao = 'saida' and m.tipo::text not in ('sistema', 'nota_interna')) ult_saida,
      (select m.direcao::text || '|' || m.criado_em::text from mensagens m where m.conversa_id = a.conversa_id and m.tipo::text not in ('sistema', 'nota_interna') order by m.criado_em desc limit 1) ult
    from allana_conversas a join conversas c on c.id = a.conversa_id
    where a.status = 'equipe' and c.status::text = 'aberta' and c.arquivada_em is null
      and c.ultima_interacao_em > now() - interval '73 hours'),
  cand as (
    select b.*, (select min(m.criado_em) from mensagens m where m.conversa_id = b.conversa_id and m.direcao = 'entrada'
                   and m.tipo::text not in ('sistema', 'nota_interna') and m.criado_em > coalesce(b.ult_saida, '-infinity')) inicio
    from base b
    where split_part(b.ult, '|', 1) = 'entrada'
      and split_part(b.ult, '|', 2)::timestamptz < now() - interval '15 minutes'
      and split_part(b.ult, '|', 2)::timestamptz > now() - interval '72 hours'),
  ok as (
    select c.* from cand c
    where not allana_cliente_fechado(c.conversa_id)
      -- (21/12, correções da Juliana: Daisy e Sonia) atendimento ATIVO: quem da equipe falou ou ligou para o cliente nas últimas 2 h
      -- está com ele (fazendo a simulação, no gov.br, numa ligação); a Allana não entra pedindo desculpa pela demora
      and not exists (select 1 from mensagens m where m.conversa_id = c.conversa_id and m.direcao = 'saida' and (m.autor_id is not null or m.origem::text = 'telefone')
                        and m.tipo::text not in ('sistema', 'nota_interna') and m.criado_em > now() - interval '2 hours')
      and not exists (select 1 from ligacoes_marcadas l where l.contato_id = c.contato_id and l.status in ('ligou', 'nao_atendeu')
                        and l.atualizado_em > now() - interval '2 hours')
      and not exists (select 1 from wa_optout o where o.contato_id = c.contato_id)
      and not exists (select 1 from atd_wa_optout o where o.contato_id = c.contato_id)
      -- só "ok", "obrigado", figurinha… não pede resposta
      and exists (select 1 from mensagens m where m.conversa_id = c.conversa_id and m.direcao = 'entrada' and m.criado_em >= c.inicio
                    and m.tipo::text not in ('sistema', 'nota_interna')
                    and not (m.tipo::text in ('texto', 'reacao', 'sticker', 'figurinha') and coalesce(btrim(m.conteudo), '') ~* '^(ok+|okay|t[aá]|ta bom|t[aá] bom|blz|beleza|certo|combinado|obrigad[oa]s?|obg|brigad[oa]|valeu|vlw|show|perfeito|[[:punct:][:space:]]|[^[:alnum:]])*$'))
      -- (21/12, revisão) "bgd / vou aguardar / fico no aguardo / já" não pedem resposta; robô (gov.br, empresa) não é cliente
      and not public.so_confirmou(c.conversa_id)
      and not public.conversa_so_automatica(c.conversa_id)
      -- uma vez por sequência do cliente
      and not exists (select 1 from allana_fila f where f.conversa_id = c.conversa_id and f.lote = 'garantia-equipe' and f.criado_em > coalesce(c.ult_saida, '-infinity'))
      and not exists (select 1 from allana_fila f where f.conversa_id = c.conversa_id and f.status = 'agendada' and f.tipo = 'assumir')
      -- fora do horário: um recado só por noite
      and (v_dentro or not exists (select 1 from allana_fila f where f.conversa_id = c.conversa_id and f.lote = 'garantia-equipe'
                                      and f.nota like '[equipe_sem_resposta] Fora do horário%' and f.criado_em > now() - interval '12 hours'))),
  ins as (
    insert into allana_fila (conversa_id, canal_id, tipo, prioridade, lote, nota, status, agendar_para)
    select k.conversa_id, k.canal_id, 'assumir', 23, 'garantia-equipe',
      case when v_dentro then '[equipe_sem_resposta] Esperando há ' || greatest(15, floor(extract(epoch from now() - k.inicio) / 60))::int || ' min.'
           else '[equipe_sem_resposta] Fora do horário: diga só que a equipe responde a partir das 8h.' end,
      'agendada', now()
    from ok k where p_executar
    returning conversa_id)
  select count(*), coalesce(jsonb_agg(left(conversa_id::text, 8)), '[]') into v_n, v_lista from (select conversa_id from ins union all select conversa_id from ok where not p_executar) x;
  return jsonb_build_object('dentro_do_horario', v_dentro, 'enfileirados', v_n, 'conversas', v_lista, 'executou', p_executar);
end $function$;
