-- 22/12 (revisão, dono autorizou): resposta ao disparo com CPF/número ou cumprimento conta como resposta
CREATE OR REPLACE FUNCTION public.so_agradeceu(p_texto text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  -- (22/12, revisão) mensagem com número (CPF, matrícula, valor) nunca é só agradecimento
  select position('?' in coalesce(p_texto,'')) = 0 and coalesce(p_texto,'') !~ '\d{3}' and coalesce(trim(regexp_replace(
    -- (20/12, caso Linesa/CAF) "Não obrigada" / "Não, obrigado" / "Não quero, obrigada" é recusa educada: nada a responder (o vigia assumia)
    regexp_replace(regexp_replace(lower(translate(coalesce(p_texto,''), 'áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ', 'aaaaeeiooouc' || 'aaaaeeiooouc')), '[^a-z ]', ' ', 'g'),
      '^\s*(nao|n)\s+((quero|preciso)\s+)?(obrigad|brigad|obg|grat)', '\4'),
    '\m(ok|okay|okk|obrigad[oa]|obgd?a?|brigad[oa]|muito|muitissimo|ta|bom|bem|certo|beleza|blz|valeu|amem|tudo|igualmente|dia|boa|tarde|noite|tchau|deus|abencoe|te|meu|minha|anjo|querida?|de|nada|e|entendi|combinado|aguardo|fico|no|aguardando|perfeito|otimo|show|joia|legal|feliz|final|semana|fim|um|uma|pra|voce|vc|tambem|tb|natal|ano|novo|grata|grato|abraco|abracos|beijo|beijos|to|indo|embora|ate|logo|estarei|estaremos|la|deixa|assim|mas|bgd|bgda|obgda|aguardar|aguardarei|aguardo|espero|esperando|esperar|vou|certinho|entao)\M', '', 'g')), '') = ''
$function$;

CREATE OR REPLACE FUNCTION public.disparo_respondeu_de_verdade(p_conversa uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (21/12 lentidão) filtro barato primeiro: sem 1º balão do disparo enviado nos últimos 4 dias, a resposta é não (disparo_respondido exige esse balão)
  select case when not exists (select 1 from public.mensagens_agendadas b1 where b1.conversa_id = p_conversa and b1.metadados ? 'disparo' and b1.status = 'enviada'
                                 and b1.metadados->>'balao' = '1' and b1.enviada_em > now() - interval '4 days') then false else (
  select public.disparo_respondeu(p_conversa)
     and public.disparo_nao_mandar((select contato_id from public.conversas where id = p_conversa)) is null
     -- (19/12 tarde, caso Vania) a exceção do disparo vale só até alguém nosso responder depois dele; dali em diante valem as regras normais
     and not exists (select 1 from public.mensagens s where s.conversa_id = p_conversa and s.direcao = 'saida' and s.tipo::text not in ('sistema', 'nota_interna')
                       and not (coalesce(s.metadados, '{}'::jsonb) ? 'agendamento_id')
                       and s.criado_em > (select max(a.enviada_em) from public.mensagens_agendadas a where a.conversa_id = p_conversa and a.metadados ? 'disparo' and a.status = 'enviada') + interval '5 seconds')
     and not public.conversa_so_automatica(p_conversa)
     and exists (
    select 1 from public.mensagens m
     where m.conversa_id = p_conversa and m.direcao = 'entrada'
       and m.criado_em > coalesce((select max(a.enviada_em) from public.mensagens_agendadas a
                                    where a.conversa_id = p_conversa and a.metadados ? 'disparo' and a.status = 'enviada'), now() - interval '4 days')
       -- (22/12, revisão: André, Junior) "Bom dia" / "Boa tarde" em resposta ao disparo é o cliente puxando conversa
       and not (m.tipo::text = 'texto' and public.so_agradeceu(m.conteudo)
                and coalesce(m.conteudo, '') !~* '^\W*(oi+|ol[aá]|bom dia|boa tarde|boa noite)\W*$'))
  ) end
$function$;
