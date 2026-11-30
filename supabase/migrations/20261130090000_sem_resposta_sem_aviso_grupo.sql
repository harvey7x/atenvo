-- 30/11: desliga os avisos de 'cliente sem resposta' no grupo (o resto dos avisos do Theo segue). Religar:
--   update public.equipe_aviso_config set avisar_sem_resposta = true;
alter table public.equipe_aviso_config add column if not exists avisar_sem_resposta boolean not null default true;
update public.equipe_aviso_config set avisar_sem_resposta = false;
update public.equipe_avisos_grupo set status = 'cancelado' where motivo like 'sem_resposta%' and status = 'aguardando';

CREATE OR REPLACE FUNCTION public.equipe_aviso_enfileirar(p_conversa uuid, p_atendente uuid, p_motivo text, p_resumo text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  c record; u record; v_tel text; v_horas int; v_texto text; v_id uuid; v_resumo text;
begin
  -- 30/11 (dono: "desativa as notificações do grupo, essas mensagens de sem resposta… vai ficar flodando"): os avisos de
  -- CLIENTE SEM RESPOSTA (motivo sem_resposta_*) só entram na fila com equipe_aviso_config.avisar_sem_resposta = true.
  -- Os outros avisos (ligação marcada, cliente insatisfeito, Henrique) seguem normais.
  if p_motivo like 'sem_resposta%' and not exists (
       select 1 from public.equipe_aviso_config ec join public.conversas cv0 on cv0.organizacao_id = ec.organizacao_id
        where cv0.id = p_conversa and ec.avisar_sem_resposta) then
    return null;
  end if;
  select cv.id, cv.organizacao_id, cv.contato_id, coalesce(p_atendente, cv.atendente_id) as atendente_id,
         coalesce(ct.nome, 'cliente') as nome, coalesce(ct.telefone, '') as telefone
    into c
    from public.conversas cv left join public.contatos ct on ct.id = cv.contato_id
   where cv.id = p_conversa;
  if c.id is null then return null; end if;
  select id into v_id from public.equipe_avisos_grupo
   where conversa_id = p_conversa and motivo = p_motivo and status in ('aguardando', 'enviado') and criado_em > now() - interval '24 hours'
   order by criado_em desc limit 1;
  if v_id is not null then return v_id; end if;
  select nome, regexp_replace(coalesce(telefone, ''), '\D', '', 'g') as tel into u from public.usuarios where id = c.atendente_id;
  select greatest(0, round(extract(epoch from (now() - max(m.criado_em))) / 3600))::int into v_horas
    from public.mensagens m where m.conversa_id = p_conversa and m.direcao = 'entrada';
  v_resumo := nullif(left(regexp_replace(btrim(coalesce(p_resumo, '')), '\s+', ' ', 'g'), 240), '');
  -- a MENSAGEM inteira, no formato do dono (28/11: "Theo, supervisor IA, com um emoji de supervisor; abaixo 'marcação para a
  -- Juliana', sem o número dela; você tem um cliente sem resposta, o nome, o número e o motivo; e 'retorne esse cliente'").
  -- A marcação com @ precisa do telefone do atendente (usuarios.telefone): o WhatsApp mostra "@Juliana", não o número.
  -- Sem telefone, sai o nome em negrito. O número do CLIENTE sai inteiro (grupo interno da equipe).
  v_tel := regexp_replace(c.telefone, '\D', '', 'g');
  v_tel := case when length(v_tel) = 13 and left(v_tel, 2) = '55' then '(' || substr(v_tel, 3, 2) || ') ' || substr(v_tel, 5, 5) || '-' || right(v_tel, 4)
                when length(v_tel) = 12 and left(v_tel, 2) = '55' then '(' || substr(v_tel, 3, 2) || ') ' || substr(v_tel, 5, 4) || '-' || right(v_tel, 4)
                when v_tel <> '' then v_tel else 'sem número' end;
  v_texto := E'🧑‍💼 *Theo — Supervisor IA*\n\n'
          || 'Marcação para ' || case when u.tel is not null and length(u.tel) >= 10 then '@' || u.tel else '*' || coalesce(u.nome, 'equipe') || '*' end || E'\n\n'
          || E'Você tem um cliente sem resposta:\n'
          || '👤 *' || c.nome || E'*\n'
          || '📱 ' || v_tel || E'\n'
          || '💬 Motivo: ' || coalesce('"' || v_resumo || '"', 'o cliente escreveu e ninguém respondeu') || E'\n'
          || '⏱️ Sem resposta há ' || coalesce(v_horas, 0) || E' h\n\n'
          || E'Por favor, retorne esse cliente o quanto antes.\n'
          || '🔗 https://atenvo-cs4.pages.dev/whatsapp?conversa=' || p_conversa::text;
  insert into public.equipe_avisos_grupo (organizacao_id, conversa_id, contato_id, atendente_id, motivo, resumo, texto)
  values (c.organizacao_id, p_conversa, c.contato_id, c.atendente_id, p_motivo, v_resumo, v_texto)
  returning id into v_id;
  return v_id;
end
$function$;
