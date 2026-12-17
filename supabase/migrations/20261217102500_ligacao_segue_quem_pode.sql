-- Caso Lucileia (17/12): a divisão da manhã deu a ligação das 10h20 para a Juliana e, no mesmo segundo, o roteamento da entrega
-- (roteamento_lana_entregar) trocou o dono do cliente e levou a ligação para a Giovana, que só liga depois das 13h.
-- Vale para qualquer rotina automática (auth.uid() nulo); troca feita por uma pessoa na tela não é mexida.
create or replace function public.atd_reunioes_quem_liga()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is not null or new.tipo <> 'ligacao' or new.status <> 'marcada' or new.responsavel_id is null or new.inicio < now() then return new; end if;
  if tg_op = 'UPDATE' and new.responsavel_id is not distinct from old.responsavel_id then return new; end if;
  -- o novo dono não pode nessa hora (fora do horário dele ou já com compromisso) e quem estava com ela pode: fica com quem estava
  if tg_op = 'UPDATE' and old.responsavel_id is not null and new.inicio = old.inicio
     and (ligacao_quem_liga(new.responsavel_id, new.inicio, new.contato_id) <> new.responsavel_id or ligacao_ocupada(new.responsavel_id, new.inicio, new.contato_id))
     and ligacao_quem_liga(old.responsavel_id, new.inicio, new.contato_id) = old.responsavel_id
     and not ligacao_ocupada(old.responsavel_id, new.inicio, new.contato_id) then
    new.responsavel_id := old.responsavel_id;
    return new;
  end if;
  new.responsavel_id := ligacao_quem_liga(new.responsavel_id, new.inicio, new.contato_id);
  return new;
end $$;
revoke all on function public.atd_reunioes_quem_liga() from public, anon, authenticated;
drop trigger if exists atd_reunioes_quem_liga on public.atd_reunioes;
create trigger atd_reunioes_quem_liga before insert or update of responsavel_id on public.atd_reunioes for each row execute function public.atd_reunioes_quem_liga();
