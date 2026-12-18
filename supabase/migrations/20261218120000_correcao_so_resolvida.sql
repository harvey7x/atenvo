-- Dono 18/12, aba Correções: "não precisa ter isso, só dizer que foi resolvida". O aviso do sino diz só que foi resolvido e repete o que a
-- pessoa registrou; a explicação do conserto não vai mais para a equipe (a tela também não mostra mais a resposta).
create or replace function public.correcao_responder(p_id uuid, p_status text, p_resposta text default null)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare c correcoes%rowtype;
begin
  update correcoes set status = p_status, resposta = coalesce(nullif(btrim(p_resposta), ''), resposta), atualizado_em = now(),
         respondida_em = case when p_status in ('corrigida', 'sem_erro') then now() end
   where id = p_id returning * into c;
  if not found then raise exception 'nao_encontrada'; end if;
  if p_status in ('corrigida', 'sem_erro') and c.autor_id is not null then
    insert into notificacoes (organizacao_id, usuario_id, tipo, titulo, corpo, rota, ref_id)
    values (c.organizacao_id, c.autor_id, 'correcao', 'Resolvido: o erro que você registrou', left(c.texto, 180), '/correcoes?id=' || c.id, c.id);
  end if;
end $function$;

-- a de 17/12 (Luis da Silva) tinha explicação longa
update correcoes set resposta = null where resposta is not null;
update notificacoes n set titulo = 'Resolvido: o erro que você registrou', corpo = left(c.texto, 180)
  from correcoes c where n.tipo = 'correcao' and n.ref_id = c.id;
