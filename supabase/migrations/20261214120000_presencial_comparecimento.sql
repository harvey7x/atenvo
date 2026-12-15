-- (Atenvo, igual à 157 da Reviza) PRESENCIAIS: QUEM COMPARECEU (dono 14/12)
-- "marcar quem realmente veio, quem não veio… caso a gente queira fazer um remarketing depois com quem não compareceu"
-- Colunas novas em presenciais + a função que marca (qualquer membro da organização) + o período passa a devolver.
-- NÃO APLICADA: aplicar no banco do Atenvo só com o ok do dono (mesma 157 da Reviza; a função do período é a do Atenvo + 2 campos).

alter table public.presenciais add column if not exists comparecimento text;
alter table public.presenciais add column if not exists comparecimento_em timestamptz;
alter table public.presenciais add column if not exists comparecimento_por uuid references public.usuarios(id) on delete set null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'presenciais_comparecimento_check' and conrelid = 'public.presenciais'::regclass) then
    alter table public.presenciais add constraint presenciais_comparecimento_check check (comparecimento is null or comparecimento in ('veio', 'faltou'));
  end if;
end $$;
create index if not exists idx_presenciais_faltou on public.presenciais (organizacao_id, quando) where comparecimento = 'faltou';

create or replace function public.presencial_comparecimento(p_id uuid, p_valor text)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_uid uuid := auth.uid(); v_p presenciais;
begin
  select * into v_p from presenciais where id = p_id for update;
  if v_p.id is null or v_uid is null or not public.is_member(v_p.organizacao_id) then raise exception 'sem_permissao'; end if;
  if v_p.status <> 'marcado' then raise exception 'presencial_desmarcado'; end if;
  if p_valor is not null and p_valor not in ('veio', 'faltou') then raise exception 'valor_invalido'; end if;
  if p_valor is not null and v_p.quando > now() + interval '2 hours' then raise exception 'ainda_nao_chegou'; end if;
  update presenciais set comparecimento = p_valor,
         comparecimento_em = case when p_valor is null then null else now() end,
         comparecimento_por = case when p_valor is null then null else v_uid end,
         alterado_por = v_uid, atualizado_em = now()
   where id = p_id;
end $function$;
revoke all on function public.presencial_comparecimento(uuid, text) from public, anon, authenticated;
grant execute on function public.presencial_comparecimento(uuid, text) to authenticated, service_role;

create or replace function public.presenciais_periodo(p_org uuid, p_ini timestamp with time zone, p_fim timestamp with time zone)
 returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select case when not public.is_member(p_org) then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id, 'contato_id', p.contato_id, 'cliente_nome', p.cliente_nome,
             'telefone', c.telefone, 'quando', p.quando, 'observacao', p.observacao, 'status', p.status,
             'marcado_por', u.nome, 'marcado_em', p.marcado_em,
             'comparecimento', p.comparecimento, 'comparecimento_por', uc.nome,
             'conversa_id', (select cv.id from conversas cv where cv.contato_id = p.contato_id
                              order by cv.ultima_interacao_em desc nulls last limit 1),
             'aviso', (select a.status from presenciais_avisos a where a.presencial_id = p.id
                        order by a.id desc limit 1))
           order by p.quando)
      from presenciais p
      left join contatos c on c.id = p.contato_id
      left join usuarios u on u.id = p.marcado_por
      left join usuarios uc on uc.id = p.comparecimento_por
     where p.organizacao_id = p_org and p.quando >= p_ini and p.quando < p_fim), '[]'::jsonb) end
$function$;
