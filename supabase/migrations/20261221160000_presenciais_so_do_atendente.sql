-- Presenciais: cada atendente vê só os dos clientes dela (dono 21/12).
-- "Cliente dela" = mesmo critério do "Dia da Allana" (allana_dia_para): o atendente da conversa
-- mais recente do cliente; sem conversa com dono, o responsável do contato.
-- Admin e supervisor veem todos (a tela tem "Todos / Meus").
-- Allana, ponte, avisos e crons usam service role / funções SECURITY DEFINER: não mudam.

create or replace function public.presencial_dono(p_org uuid, p_contato uuid)
returns uuid
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(
    (select c.atendente_id from conversas c
      where c.contato_id = p_contato and c.organizacao_id = p_org
      order by c.ultima_interacao_em desc nulls last limit 1),
    (select ct.responsavel_id from contatos ct where ct.id = p_contato));
$$;

-- pode ver este presencial? membro ativo e (admin/supervisor ou dono do cliente)
create or replace function public.presencial_pode_ver(p_org uuid, p_contato uuid)
returns boolean
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select public.is_member(p_org)
     and (coalesce(public.papel_na_org(p_org)::text in ('admin', 'supervisor'), false)
          or public.presencial_dono(p_org, p_contato) = auth.uid());
$$;

revoke all on function public.presencial_dono(uuid, uuid) from public, anon;
revoke all on function public.presencial_pode_ver(uuid, uuid) from public, anon;
grant execute on function public.presencial_dono(uuid, uuid) to authenticated, service_role;
grant execute on function public.presencial_pode_ver(uuid, uuid) to authenticated, service_role;

-- leitura direta pela API: mesma regra
drop policy if exists presenciais_sel on public.presenciais;
create policy presenciais_sel on public.presenciais for select
  using (public.presencial_pode_ver(organizacao_id, contato_id));

drop policy if exists presenciais_avisos_sel on public.presenciais_avisos;
create policy presenciais_avisos_sel on public.presenciais_avisos for select
  using (public.is_member(organizacao_id)
         and (exists (select 1 from public.presenciais p where p.id = presenciais_avisos.presencial_id)
              -- lembrete do dia (sem presencial único, junta todos): só admin/supervisor
              or (presencial_id is null
                  and coalesce(public.papel_na_org(organizacao_id)::text in ('admin', 'supervisor'), false))));

-- tela Presenciais: filtra para quem não é admin/supervisor; devolve dono e "meu" para o seletor
create or replace function public.presenciais_periodo(p_org uuid, p_ini timestamp with time zone, p_fim timestamp with time zone)
returns jsonb
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select case when not public.is_member(p_org) then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id, 'contato_id', p.contato_id, 'cliente_nome', p.cliente_nome,
             'telefone', c.telefone, 'quando', p.quando, 'observacao', p.observacao, 'status', p.status,
             'marcado_por', u.nome, 'marcado_em', p.marcado_em,
             'comparecimento', p.comparecimento, 'comparecimento_por', uc.nome,
             'dono_id', d.dono, 'dono', ud.nome, 'meu', coalesce(d.dono = auth.uid(), false),
             'conversa_id', (select cv.id from conversas cv where cv.contato_id = p.contato_id
                              order by cv.ultima_interacao_em desc nulls last limit 1),
             'aviso', (select a.status from presenciais_avisos a where a.presencial_id = p.id
                        order by a.id desc limit 1))
           order by p.quando)
      from presenciais p
      cross join lateral (select public.presencial_dono(p.organizacao_id, p.contato_id) as dono) d
      left join contatos c on c.id = p.contato_id
      left join usuarios u on u.id = p.marcado_por
      left join usuarios uc on uc.id = p.comparecimento_por
      left join usuarios ud on ud.id = d.dono
     where p.organizacao_id = p_org and p.quando >= p_ini and p.quando < p_fim
       and (coalesce(public.papel_na_org(p_org)::text in ('admin', 'supervisor'), false)
            or d.dono = auth.uid())), '[]'::jsonb) end
$function$;
