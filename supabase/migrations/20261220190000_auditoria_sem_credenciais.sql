-- 20/12 (incidente de privacidade): FONTE SEGURA para revisão/auditoria — Atenvo (CAF) e Reviza (mesma estrutura).
-- Usuário de banco "auditoria_leitura": só enxerga o que está liberado aqui. Texto de conversa SÓ pelas janelas
-- auditoria.* (mensagem com cara de senha ou resposta curta a pedido de senha sai INTEIRA; "senha: X" escondido;
-- CPF, telefone, e-mail escondidos). O ajudante ~/Atenvo/relatorios/monitor-allana/sql.py entra como esse usuário.
-- Teste com dados fictícios no fim deste arquivo.

create schema if not exists auditoria;
revoke all on schema auditoria from public, anon, authenticated;

create or replace function auditoria.anon(t text) returns text language sql immutable set search_path to '' as $f$
  select regexp_replace(regexp_replace(regexp_replace(coalesce(t, ''),
    '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}', '[e-mail]', 'g'),
    '\d{3}\.?\d{3}\.?\d{3}-?\d{2}', '[CPF]', 'g'),
    '\(?\d{2}\)?[ .-]?\d{4,5}[ .-]?\d{4}|\d{8,}', '[número]', 'g')
$f$;

create or replace function auditoria.sanear(p_texto text, p_autor text, p_pedido_recente boolean)
 returns text language sql immutable set search_path to '' as $f$
  select case
    when coalesce(p_texto, '') = '' then ''
    when p_autor in ('cliente', 'humano')
         and exists (select 1 from (select regexp_replace(regexp_replace(w0, '^[("'']+', ''), '[.,;:!?)"'']+$', '') w
                                      from regexp_split_to_table(p_texto, '\s+') w0) p
                      where length(w) between 6 and 40
                        and w ~ '[[:alpha:]]' and w ~ '[0-9@#$%&*!?_]'
                        and w !~ '^https?://' and w !~ '^[0-9]{1,2}h([0-9]{2})?$')
      then '[mensagem omitida: possível credencial]'
    when p_autor = 'cliente' and p_pedido_recente
         and array_length(regexp_split_to_array(btrim(p_texto), '\s+'), 1) <= 3
      then '[mensagem omitida: resposta a pedido de senha]'
    else auditoria.anon(
           regexp_replace(regexp_replace(p_texto, '(senha|password|c[oó]digo|acesso|login)((\s+(do|da|de|meu|minha|nova|gov\.?br|gov|inss|meu inss|é|eh|e))*)\s*[:=-]?\s*\S+', '\1 [omitida]', 'gi'), '(^|\s)[("'']*(?=[^\s]{6,40}(\s|$))(?![0-9]{1,2}h)(?!R\$)(?!https?:)([^\s]*[[:alpha:]][^\s]*[0-9@#$%&*_][^\s]*|[^\s]*[0-9@#$%&*_][^\s]*[[:alpha:]][^\s]*)', '\1[omitido]', 'g'))
  end
$f$;

create or replace function auditoria.texto(p_conversa uuid, p_em timestamptz, p_autor text, p_texto text)
 returns text language sql stable set search_path to '' as $f$
  select auditoria.sanear(p_texto, p_autor,
    p_autor = 'cliente' and exists (
      select 1 from public.mensagens p
       where p.conversa_id = p_conversa and p.direcao::text = 'saida'
         and p.criado_em < p_em and p.criado_em > p_em - interval '6 hours'
         and p.conteudo ~* '(senha|gov\.?br|c[oó]digo|token|password)'))
$f$;

create or replace view auditoria.mensagens as
  select m.id, m.conversa_id, m.direcao, m.tipo, m.status, m.origem, m.autor_id, m.criado_em, m.erro_envio,
         case when m.direcao::text = 'entrada' then 'cliente' when m.autor_id is not null or m.origem = 'telefone' then 'humano' else 'sistema' end autor,
         auditoria.texto(m.conversa_id, m.criado_em,
           case when m.direcao::text = 'entrada' then 'cliente' when m.autor_id is not null or m.origem = 'telefone' then 'humano' else 'sistema' end, m.conteudo) texto,
         auditoria.texto(m.conversa_id, m.criado_em,
           case when m.direcao::text = 'entrada' then 'cliente' when m.autor_id is not null or m.origem = 'telefone' then 'humano' else 'sistema' end, m.metadados->>'transcricao') fala,
         m.metadados->>'fluxo' fluxo, m.metadados->>'disparo' disparo
    from public.mensagens m;

create or replace view auditoria.contatos as
  select k.id, split_part(regexp_replace(coalesce(k.nome, '?'), '[^[:alpha:] ]', '', 'g'), ' ', 1) primeiro_nome
    from public.contatos k;

-- quem está sem resposta (CAF): nome só o primeiro
do $$ begin
  if to_regproc('public.allana_sem_resposta') is not null then
    execute $q$
      create or replace function auditoria.sem_resposta(p_horas integer)
       returns table(conversa_id uuid, nome text, canal text, responsavel text, espera_min integer, motivo text)
       language sql stable security definer set search_path to '' as $g$
        select s.conversa_id, split_part(s.nome, ' ', 1), s.canal, s.responsavel, s.espera_min, s.motivo
          from public.allana_sem_resposta(p_horas) s
      $g$;
      revoke all on function auditoria.sem_resposta(integer) from public, anon, authenticated;
    $q$;
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'auditoria_leitura') then
    create role auditoria_leitura nologin bypassrls;
  end if;
end $$;
grant auditoria_leitura to postgres;
grant usage on schema auditoria, public to auditoria_leitura;
grant select on all tables in schema auditoria to auditoria_leitura;
grant execute on all functions in schema auditoria to auditoria_leitura;

-- tabelas técnicas (as que existirem neste banco)
do $$
declare t text; cols text; r record;
begin
  foreach t in array array['public.allana_conversas','public.allana_ponte_config','private.allana_fila_cfg']
  loop
    if to_regclass(t) is not null then execute format('grant select on %s to auditoria_leitura', t); end if;
  end loop;
  if to_regnamespace('private') is not null then execute 'grant usage on schema private to auditoria_leitura'; end if;
  -- por coluna: sem texto livre (nota pode trazer fala do cliente; resposta = corpo da resposta da ponte)
  for r in select * from (values
      ('public',  'conversas',            array[]::text[]),
      ('public',  'allana_fila',           array['nota']),
      ('private', 'allana_fila',           array['nota']),
      ('private', 'allana_fila_resultado', array['nota','resposta'])) v(s, t, fora)
  loop
    if to_regclass(r.s || '.' || r.t) is not null then
      select string_agg(quote_ident(column_name), ', ') into cols from information_schema.columns
       where table_schema = r.s and table_name = r.t and not (column_name = any (r.fora));
      execute format('grant select (%s) on %I.%I to auditoria_leitura', cols, r.s, r.t);
    end if;
  end loop;
  if to_regproc('public.disparo_respondido') is not null then
    execute 'grant execute on function public.disparo_respondido(uuid) to auditoria_leitura';
  end if;
end $$;

-- teste com dados fictícios: falha (erro) se algo vazar ou se o usuário ler o bruto
do $$
declare r text;
begin
  if auditoria.sanear('Xyzw1234', 'cliente', false) like '%Xyzw1234%' then raise exception 'vazou senha solta'; end if;
  if auditoria.sanear('minhagata', 'cliente', true) like '%minhagata%' then raise exception 'vazou resposta ao pedido'; end if;
  if auditoria.sanear('senha do gov.br é Fulano', 'humano', false) like '%Fulano%' then raise exception 'vazou senha da equipe'; end if;
  if auditoria.sanear('Minha senha: Xpto!', 'cliente', false) like '%Xpto%' then raise exception 'vazou senha pontuada'; end if;
  r := auditoria.sanear('cpf 123.456.789-00 tel (51) 99999-8888 fulano@exemplo.com', 'cliente', false);
  if r ~ '(123\.456|99999|fulano@)' then raise exception 'vazou dado pessoal'; end if;
  if auditoria.sanear('Quanto fica a parcela? Obrigada!', 'cliente', false) <> 'Quanto fica a parcela? Obrigada!' then raise exception 'estragou pergunta'; end if;
  if auditoria.sanear('Pode ser às 14h30?', 'cliente', false) not like '%14h30%' then raise exception 'estragou horário'; end if;
  if auditoria.sanear('Dados do cliente. Gov.br: Abc12345 conferido', 'sistema', false) like '%Abc12345%' then raise exception 'vazou senha em nota'; end if;
  if auditoria.sanear('senha gov: Fulano', 'sistema', false) like '%Fulano%' then raise exception 'vazou senha gov:'; end if;
  if auditoria.sanear('Oi! Pode me mandar a senha do gov.br?', 'sistema', false) not like 'Oi! Pode me mandar a senha%' then raise exception 'estragou pedido'; end if;
  set local role auditoria_leitura;
  begin perform conteudo from public.mensagens limit 1; raise exception 'FALHA: leu mensagens.conteudo'; exception when insufficient_privilege then null; end;
  begin perform nome from public.contatos limit 1; raise exception 'FALHA: leu contatos'; exception when insufficient_privilege then null; end;
  perform count(*) from auditoria.mensagens where criado_em > now() - interval '1 hour';
  reset role;
end $$;
alter function auditoria.texto(uuid, timestamptz, text, text) security definer;
revoke all on function auditoria.texto(uuid, timestamptz, text, text), auditoria.sanear(text, text, boolean), auditoria.anon(text) from public, anon, authenticated;
grant execute on all functions in schema auditoria to auditoria_leitura;
