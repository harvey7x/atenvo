-- dono 16/12: ligação de manhã que cairia com a Giovana (ela liga das 13h às 16h45): "divide entre mim, isadora e juliana".
-- Muda só QUEM LIGA; o cliente continua com o dono dele. Quem cobre fica em agenda_janela_atendente.cobrem.
alter table public.agenda_janela_atendente add column if not exists cobrem uuid[] not null default '{}';
update public.agenda_janela_atendente set cobrem = array['4ac197b4-9600-4756-81aa-1ac29280df09', '94f9343a-0a9f-4b4f-9bd3-804f5483170c', 'd7e59652-d3eb-4d7d-8830-7fc780701a8e']::uuid[]
 where usuario_id = 'a31b5fcb-d378-4490-83fe-a47a7c1ee847';

-- quem liga: o dono; antes do horário dele, um dos que cobrem (livre na hora > dono atual do cliente > menos ligações no dia > menos nos próximos 7 dias)
create or replace function public.ligacao_quem_liga(p_dono uuid, p_quando timestamptz, p_contato uuid default null)
returns uuid language plpgsql volatile security definer set search_path to 'public', 'pg_temp' as $$
declare v_cobrem uuid[]; v_org uuid; v_resp uuid; v_dia date := (p_quando at time zone 'America/Sao_Paulo')::date; v uuid;
begin
  select cobrem into v_cobrem from agenda_janela_atendente where usuario_id = p_dono and (p_quando at time zone 'America/Sao_Paulo')::time < inicio;
  if coalesce(cardinality(v_cobrem), 0) = 0 then return p_dono; end if;
  perform pg_advisory_xact_lock(hashtext('ligacao_manha'));
  select organizacao_id, responsavel_id into v_org, v_resp from contatos where id = p_contato;
  select u into v from unnest(v_cobrem) u
    cross join lateral (
      select count(*) filter (where z.dia = v_dia) no_dia, count(*) na_semana from (
        select (r.inicio at time zone 'America/Sao_Paulo')::date dia from atd_reunioes r where r.responsavel_id = u and r.tipo = 'ligacao' and r.status <> 'cancelada' and r.contato_id is distinct from p_contato
        union all select l.dia from ligacoes_marcadas l where l.atendente_id = u and l.status <> 'cancelada' and l.contato_id is distinct from p_contato) z
       where z.dia between v_dia and v_dia + 6) n
   where v_org is null or assistente_papel(v_org, u) is not null
   order by ligacao_ocupada(u, p_quando, p_contato), (u = v_resp) desc nulls last, n.no_dia, n.na_semana, random() limit 1;
  return coalesce(v, p_dono);
exception when others then   -- nunca impede a Allana de marcar
  raise warning 'ligacao_quem_liga: %', sqlerrm; return p_dono;
end $$;
revoke all on function public.ligacao_quem_liga(uuid, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.ligacao_quem_liga(uuid, timestamptz, uuid) to service_role;

-- os dois caminhos da Allana passam a perguntar quem liga (o lembrete e a notificação vão junto)
do $$ declare v text; n text; begin
  v := pg_get_functiondef('public.allana_registrar_ligacao(uuid,text,timestamptz)'::regprocedure);
  n := replace(v, E'  v_txt := to_char(v_dia, ''DD/MM'') ||',
    E'  c.dono := ligacao_quem_liga(c.dono, (v_dia + make_time(coalesce(v_hora, case v_per when ''manha'' then 9 else 13 end), coalesce(v_min, ''00'')::int, 0)) at time zone ''America/Sao_Paulo'', c.ct);\n  v_txt := to_char(v_dia, ''DD/MM'') ||');
  if n = v then raise exception 'trecho não encontrado em allana_registrar_ligacao'; end if;
  execute n;
  v := pg_get_functiondef('public.ligacao_marcar(uuid,text,timestamptz)'::regprocedure);
  n := replace(v, E'  perform pg_advisory_xact_lock(hashtext(''ligacao:'' || c.dono));',
    E'  c.dono := ligacao_quem_liga(c.dono, (v_dia + v_h) at time zone ''America/Sao_Paulo'', c.ct);\n  perform pg_advisory_xact_lock(hashtext(''ligacao:'' || c.dono));');
  if n = v then raise exception 'trecho não encontrado em ligacao_marcar'; end if;
  execute n;
end $$;

-- as da manhã já marcadas no nome dela: passam agora, e o lembrete acompanha
do $$ declare r record; v uuid; begin
  for r in select l.id, l.atendente_id, l.ligar_em, l.contato_id, l.lembrete_id from ligacoes_marcadas l join agenda_janela_atendente j on j.usuario_id = l.atendente_id
            where l.status = 'marcada' and l.forma = 'ligacao' and l.ligar_em > now() and cardinality(j.cobrem) > 0 and (l.ligar_em at time zone 'America/Sao_Paulo')::time < j.inicio order by l.ligar_em loop
    v := ligacao_quem_liga(r.atendente_id, r.ligar_em, r.contato_id);
    if v <> r.atendente_id then
      update ligacoes_marcadas set atendente_id = v where id = r.id;
      update assistente_lembretes set usuario_id = v where id = r.lembrete_id and status = 'pendente';
    end if;
  end loop;
end $$;
