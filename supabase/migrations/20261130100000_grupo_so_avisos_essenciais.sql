-- 30/11 (dono: "Só deixa os agendamentos, clientes que o Henrique recuperou e quando tiver mensagens de emergência"):
-- no grupo da equipe só entram os avisos cujo motivo casa com equipe_aviso_config.motivos_grupo (expressão regular).
-- Padrão: ligação/agendamento (ligacao_marcada…), Henrique (henrique_recuperou), emergência (cliente_insatisfeito,
-- crise_abertura). Todo o resto (sem resposta, atendente sem resposta, etc.) entra na fila já 'cancelado' — vale para
-- qualquer caminho (RPC ou insert direto). Para liberar tudo de novo: update equipe_aviso_config set motivos_grupo = '.*';
alter table public.equipe_aviso_config add column if not exists motivos_grupo text not null
  default '^(ligacao|agend|henrique|crise|cliente_insatisfeito|emergencia)';

create or replace function public.equipe_avisos_grupo_filtro()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_re text;
begin
  if new.status is distinct from 'aguardando' then return new; end if;
  select ec.motivos_grupo into v_re from public.equipe_aviso_config ec where ec.organizacao_id = new.organizacao_id;
  if v_re is not null and coalesce(new.motivo, '') !~ v_re then new.status := 'cancelado'; end if;
  return new;
end $$;
revoke all on function public.equipe_avisos_grupo_filtro() from public, anon, authenticated;

drop trigger if exists trg_equipe_avisos_grupo_filtro on public.equipe_avisos_grupo;
create trigger trg_equipe_avisos_grupo_filtro before insert on public.equipe_avisos_grupo
  for each row execute function public.equipe_avisos_grupo_filtro();

-- o que já estava na fila e não é dos três tipos sai agora
update public.equipe_avisos_grupo g set status = 'cancelado'
  from public.equipe_aviso_config ec
 where ec.organizacao_id = g.organizacao_id and g.status = 'aguardando' and coalesce(g.motivo, '') !~ ec.motivos_grupo;
