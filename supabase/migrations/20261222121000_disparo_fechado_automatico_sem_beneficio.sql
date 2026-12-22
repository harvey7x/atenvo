-- 22/12 (revisão, dono autorizou): remarketing não vai para cliente fechado, contato automático (gov.br) nem quem já disse que não recebe benefício
CREATE OR REPLACE FUNCTION public.disparo_historico_bloqueia(p_conversa uuid, p_antes timestamp with time zone DEFAULT now())
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  -- (21/12, revisão) o que o cliente já disse nos últimos 60 dias, antes do remarketing: não manda o 1º balão
  select case
    -- (22/12, revisão) cliente fechado (pós-venda) e contato que não é cliente (gov.br, robô de empresa) nunca recebem
    when public.allana_cliente_fechado(p_conversa) then 'cliente fechado'
    when public.conversa_so_automatica(p_conversa)
      or exists (select 1 from public.conversas c join public.contatos ct on ct.id = c.contato_id where c.id = p_conversa and ct.nome ~* 'gov\.?\s?br') then 'não é cliente'
    when bool_or(t ~* '^\s*(sair|parar|pare|encerrar|stop|cancelar)\s*[.!]*\s*$'
                 or t ~* '(me (tira|tire|remove|remova|exclui|exclua)|n[aã]o (me )?(mande|manda|envie|chame|chama) mais|pare de (me )?(mandar|enviar|chamar)|para de (me )?(mandar|enviar|chamar)|suspend|cancel(a|e|ar) (o |meu )?cadastro|n[aã]o quero (mais )?(receber|mensage))')
      then 'pediu para sair'
    when bool_or(t ~* '^\W*(n[aã]o,? ?(quero|obrigad[oa]|obg|tenho interesse|preciso|vou querer)( mais)?|no momento n[aã]o|vou deixar( assim| pra l[aá])?|deixa (assim|pra l[aá])|sem interesse|desisto)\W*(,? ?obrigad[oa]|,? ?obg)?\W*$'
                 or t ~* '(n[aã]o tenho (mais )?interesse|vou deixar assim|n[aã]o quero mais (nada|saber))')
      then 'recusou'
    when bool_or(t ~* '(n[aã]o (recebo|tenho)( nenhum| nada de)? ?(benef|aposentad|pens|inss|do inss)|n[aã]o sou (aposentad|pensionista))'
                 or t ~* '^\W*(oi,? )?(eu )?(sou |s[oó] |trabalho (de |com )?|eu trabalho (de |com )?)?(clt|carteira assinada)( mesmo)?\W*$')
                 -- (22/12, revisão: Sebastião, Janaina) "Não" respondido à pergunta "recebe benefício?"
                 or bool_or(t ~* '^\W*(n[aã]o|nao|n)\W*$' and ant ~* 'recebe.{0,40}(benef|inss|aposentad|pens)')
      then 'não recebe benefício'
    when bool_or(t ~* '((em|at[eé]|depois de|s[oó] (em|no|para|pra)|no m[eê]s de|l[aá] (pra|para|em)|pra|para) (janeiro|fevereiro|mar[cç]o|abril|maio|junho)|ano que vem|m[eê]s que vem|pr[oó]ximo m[eê]s|depois das festas|depois do (natal|ano novo|carnaval))')
      then 'combinou outra data'
  end
  from (select lower(coalesce(m.conteudo, '')) t,
                lower(coalesce((select s.conteudo from public.mensagens s where s.conversa_id = m.conversa_id and s.direcao = 'saida' and s.criado_em < m.criado_em
                                 and s.tipo::text not in ('sistema', 'nota_interna') order by s.criado_em desc limit 1), '')) ant
           from public.mensagens m
         where m.conversa_id = p_conversa and m.direcao = 'entrada' and m.criado_em > p_antes - interval '60 days' and m.criado_em < p_antes
           and m.tipo::text not in ('sistema', 'nota_interna')) x
$function$;
