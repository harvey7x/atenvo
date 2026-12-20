// TEMPORÁRIA (28/11, dono: "faz uma varredura completa… erros semelhantes… para que a gente consiga corrigir todos"): para cada vez que a IA
// PAROU de atender (não elegível, recusa, descadastro), a IA lê a conversa e julga se a parada estava certa. Só leitura. Só a chave de serviço.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { chamarGeminiJson, MODELO_DEFAULT, modeloEnvChat } from '../ia-sdr/gemini.ts';

const SYSTEM = `Você é o auditor da CAF (revisão de empréstimos pessoais de aposentados do INSS e portabilidade de consignados). A IA de atendimento PAROU
de atender este cliente pelo MOTIVO informado. Leia a conversa ([cliente] = o cliente; [CAF] = a IA ou a equipe) e PENSE: a parada estava CERTA?

REGRAS DA CAF:
- ELEGÍVEL: recebe benefício do INSS (aposentadoria, pensão, BPC/LOAS, auxílio) — ou, se não recebe e NÃO é CLT/autônomo, tem um familiar que recebe —
  E tem ou TEVE empréstimo PESSOAL em Agibank, BMG, Facta, Mercantil ou Crefisa ("não tenho mais", "já paguei", "já quitei" = TEVE, continua elegível).
- NÃO ELEGÍVEL (regras do dono, são CERTAS):
  · diz que é CLT, autônomo ou MEI (sem benefício do INSS) → não elegível DIRETO, SEM perguntar da família;
  · não recebe benefício, a IA perguntou se algum familiar recebe e o cliente NÃO RESPONDEU em 30 minutos → não elegível (parada CERTA);
  · não recebe benefício e diz que nenhum familiar recebe → não elegível;
  · servidor público / aposentado de prefeitura, estado ou SIAPE, Bolsa Família ou benefício que NÃO é do INSS → não é benefício do INSS;
  · nunca teve empréstimo pessoal em nenhuma das 5 financeiras → não elegível.
  Só é ERRO quando o cliente É elegível por essas regras (ex.: disse que recebe do INSS e tem/teve empréstimo nas 5, ou disse que um familiar
  recebe e a IA encerrou mesmo assim), ou quando a IA leu errado a resposta dele.
- RECUSA: só quando o cliente diz claramente que não quer / não tem interesse. Uma palavra solta ou ambígua depois de um "sim" NÃO é recusa.
- DESCADASTRO: só com pedido claro para parar de receber mensagens. A palavra "sair" sozinha no meio de uma conversa em andamento é ambígua.

"correta": true se a parada estava certa pelas regras. false se a IA parou com o cliente interessado/elegível, entendeu errado uma resposta,
  ignorou um "sim", ou parou por uma palavra ambígua.
"tipo_erro": se false: "ne_errado" | "recusa_errada" | "descadastro_errado" | "ignorou_resposta" | "outro". Se true: "".
"explicacao": até 220 caracteres, em português simples, o que aconteceu.
"frase_cliente": a frase do cliente que mostra o erro (ou a que justificou a parada), literal, até 160 caracteres.
"acao": "retomar" (a IA deve voltar a atender), "equipe" (melhor um atendente), ou "deixar" (parada certa).`;
const SCHEMA = { type: 'object', properties: {
  correta: { type: 'boolean' }, tipo_erro: { type: 'string' }, explicacao: { type: 'string' }, frase_cliente: { type: 'string' },
  acao: { type: 'string', enum: ['retomar', 'equipe', 'deixar'] } }, required: ['correta', 'tipo_erro', 'explicacao', 'frase_cliente', 'acao'] };

Deno.serve(async (req) => {
  const tok = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  let papel = ''; try { papel = JSON.parse(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role ?? ''; } catch { /* */ }
  if (papel !== 'service_role') return new Response('nao', { status: 401 });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { itens } = await req.json() as { itens: { conversa_id: string; em: string; motivo: string; detalhe?: string }[] };
  const out: unknown[] = new Array(itens.length);
  let i = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (i < itens.length) {
      const k = i++; const it = itens[k];
      try {
        const ate = new Date(new Date(it.em).getTime() + 40 * 60_000).toISOString();
        const { data: ms } = await admin.from('mensagens').select('direcao, tipo, conteudo, metadados, criado_em')
          .eq('conversa_id', it.conversa_id).lte('criado_em', ate).not('tipo', 'in', '(nota_interna,sistema)').order('criado_em', { ascending: false }).limit(28);
        const linhas = ((ms ?? []) as { direcao: string; tipo: string; conteudo: string | null; metadados: Record<string, unknown> | null; criado_em: string }[]).reverse().map((m) => {
          const tx = String((m.metadados?.transcricao as string) || m.conteudo || `(${m.tipo})`).replace(/\s+/g, ' ').slice(0, 350);
          const marca = new Date(m.criado_em) > new Date(it.em) ? ' [DEPOIS DA PARADA]' : '';
          return `${m.direcao === 'entrada' ? '[cliente]' : '[CAF]'}${marca} ${tx}`;
        }).join('\n');
        const r = await chamarGeminiJson(modeloEnvChat() || MODELO_DEFAULT, {
          system: SYSTEM, partes: [{ text: `MOTIVO DA PARADA: ${it.motivo}${it.detalhe ? ` (${it.detalhe})` : ''}\n\nCONVERSA:\n${linhas.slice(-7000)}` }],
          schema: SCHEMA, temperatura: 0, maxTokens: 2048, orcamentoPensar: 768,
        });
        out[k] = { ...it, ...(r.json as Record<string, unknown>) };
      } catch (e) { out[k] = { ...it, erro: String((e as Error).message).slice(0, 120) }; }
    }
  }));
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
});
