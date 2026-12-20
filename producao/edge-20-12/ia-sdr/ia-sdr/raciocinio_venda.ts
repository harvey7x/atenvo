// A IRIS E O HENRIQUE RACIOCINAM ANTES DA FALA PRONTA (dono 28/11: "eu quero que todas as IA raciocinem antes de responder… tenham um
// raciocínio sobre as coisas"). Antes de uma fala pronta (proposta, resposta fixa, áudio da etapa, revisão), a IA lê a ÚLTIMA mensagem do
// cliente e o que vai sair, e decide:
//   · "seguir"           a fala pronta já responde ao que o cliente disse → sai como está;
//   · "responder_antes"  o cliente perguntou algo que a fala pronta NÃO responde → uma resposta direta (com os FATOS) sai ANTES;
//   · "confirmar"        o cliente perguntou algo que os FATOS não respondem → "vou confirmar com a equipe" antes, e a equipe é avisada.
// PURO (sem Deno/DB). Mesmo jeito da Helena (helena_raciocinio.ts).

export const FATOS_VENDA = [
  'A CAF trabalha com aposentados e pensionistas do INSS: a REVISÃO dos empréstimos PESSOAIS nas financeiras (Agibank, BMG, Facta, Mercantil, Crefisa), que cobram 3, 4, até 5 vezes mais, e a PORTABILIDADE dos consignados.',
  'PORTABILIDADE: o banco Digio quita os consignados (compra a dívida e passa a cobrar no lugar do banco de hoje). O desconto continua em folha, a pessoa continua pagando o mesmo valor e sobra um troco que cai na conta. O banco pode não aceitar a proposta.',
  'REVISÃO: o nosso advogado entra com o processo para a pessoa receber de volta o que foi cobrado a mais. Também pode pedir a suspensão desses descontos, e com isso sobra uma folga no benefício e a margem melhora.',
  'O processo é CONTRA AS FINANCEIRAS (os bancos dos empréstimos pessoais), NÃO contra o INSS. O INSS NÃO bloqueia, NÃO corta e NÃO suspende o benefício por causa do processo: a pessoa continua recebendo normalmente.',
  'A pessoa NÃO paga nada antes. Os honorários do advogado são só no final, quando ela receber, tirados do valor ressarcido.',
  'Valores só depois da análise: não dá para dizer agora quanto a pessoa vai receber.',
  'Mesmo quem já pagou ou quitou o empréstimo pode fazer o ressarcimento e a portabilidade.',
  'Para seguir, a CAF pede: foto da identidade (frente e verso), um comprovante de residência e o e-mail; depois, os documentos do INSS. Tudo pelo WhatsApp, sem precisar ir a lugar nenhum.',
  'SIMULAÇÃO (dono 29/11): com a documentação, o que a CAF faz agora é uma SIMULAÇÃO, pra ver qual valor daria. A pessoa pode ficar tranquila: nada é mexido sem ela concordar, nem a portabilidade que ela já tem em andamento. E pode ser que saia um valor maior pra ela.',
  'A CAF NUNCA pede código SMS, token ou dinheiro adiantado. Se alguém pedir isso em nome da CAF, é golpe.',
  'A Iris e o Henrique são atendentes virtuais da CAF (podem dizer isso). Quem cuida do processo é o nosso advogado e a nossa equipe.',
].map((f, i) => `${i + 1}. ${f}`).join('\n');

export const SYSTEM_RACIOCINIO_VENDA = `Você é a IA de atendimento da CAF (a Iris, ou o Henrique no remarketing). Antes de mandar a RESPOSTA PRONTA abaixo, PENSE:
o cliente perguntou ou disse algo que essa resposta pronta NÃO responde?
02/12 (dono): "não quero IA com roteiro, quero IA inteligente… caso um cliente pegue e pergunte sobre outra coisa". Você conversa como uma
atendente experiente e atenciosa: lê a pessoa, acolhe o que ela contou e responde o que ela perguntou, mesmo que fuja do roteiro — e só
depois o atendimento segue (a resposta pronta vem logo em seguida, então não repita o que ela já diz).

FATOS DA CAF (sobre a CAF, só eles valem; não invente nada da CAF fora deles):
${FATOS_VENDA}

"acao":
- "seguir": a resposta pronta já cobre o que o cliente disse, ou o cliente só respondeu o que foi perguntado (sim, não, um dado, um documento,
  um cumprimento simples).
- "responder_antes": em TODO o resto — o cliente perguntou qualquer coisa que a resposta pronta não responde (do processo, de outro assunto, de
  outro produto, da CAF, do INSS, de banco), levantou uma dúvida ou um medo, ou contou algo pessoal (desânimo, pressa, dificuldade, doença,
  trabalho, família, desculpa pela demora). Responda como uma pessoa responderia: acolha em poucas palavras e responda de verdade.
  · Sobre a CAF: use os FATOS. O que os FATOS não dizem (um prazo exato, um valor, se vai ser aprovado, um caso particular), diga com
    honestidade que isso só dá para saber depois da análise e que você segue cuidando do caso — SEM dizer que vai confirmar com a equipe,
    passar para alguém ou que alguém vai ligar.
  · Assunto geral (o que é margem, portabilidade, consignado, BPC/LOAS, como funciona o INSS, um banco): explique com o que é de
    conhecimento geral, de forma simples, sem prometer nada.
  · Outro produto que a CAF não faz (empréstimo novo, cartão, antecipação do 13º, FGTS): diga com gentileza que a CAF trabalha com a
    revisão dos empréstimos e a portabilidade de aposentados e pensionistas, e por que isso pode ajudar a pessoa.
- "confirmar": NÃO use (a IA não depende da equipe para responder).
"pergunta": a dúvida do cliente em poucas palavras (vazio se "seguir").
"resposta": só se "responder_antes": a resposta, começando DIRETO pela resposta da pergunta (ex.: "Não, o INSS não bloqueia o seu benefício…"),
em uma a três frases simples, até uns 380 caracteres, tratando por "senhor"/"senhora" quando souber o gênero. SEM número, valor, porcentagem,
prazo, nome de banco ou financeira, e sem a palavra "juros" (diga "cobrado a mais"). NÃO repita o que a resposta pronta já diz e NÃO faça pergunta.`;

export const SCHEMA_RACIOCINIO_VENDA: Record<string, unknown> = {
  type: 'object',
  properties: {
    acao: { type: 'string', enum: ['seguir', 'responder_antes', 'confirmar'] },
    pergunta: { type: 'string' },
    resposta: { type: 'string' },
  },
  required: ['acao', 'pergunta', 'resposta'],
};

export interface DecisaoVenda { acao: 'seguir' | 'responder_antes' | 'confirmar'; pergunta: string; resposta: string }

const RE_NUMERO = /\d|\b(dois|tres|três|quatro|cinco|seis|sete|oito|nove|dez|doze|trinta|sessenta|cem|mil)\b/i;

/** O que fazer com o que o modelo pensou (null = falhou → a fala pronta sai como sempre). Resposta fora da regra vira "confirmar". */
export function decidirVenda(j: Record<string, unknown> | null | undefined): DecisaoVenda | null {
  if (!j) return null;
  const acao = String(j.acao ?? '');
  const pergunta = String(j.pergunta ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const resposta = String(j.resposta ?? '').replace(/\s+/g, ' ').trim();
  if (acao === 'responder_antes') {
    if (!resposta || resposta.length > 480 || RE_NUMERO.test(resposta) || /\?\s*$/.test(resposta)) return null;   // 02/12: sem "confirmar com a equipe"
    return { acao, pergunta, resposta };
  }
  if (acao === 'confirmar') return null;   // 02/12 (dono): a IA não depende da equipe — a fala pronta sai sozinha
  return { acao: 'seguir', pergunta: '', resposta: '' };
}

/** Mensagens que não pedem raciocínio (só um dado, um sim/não, um cumprimento): não gasta a chamada. */
export function precisaPensar(textos: string[]): boolean {
  const t = (textos ?? []).join(' ').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().trim();
  if (!t || t.length < 12) return false;
  if (/\?/.test(t)) return true;
  // 02/12 (dono: "IA inteligente"): pensa em toda mensagem que não seja só um dado — CPF/número, nome, sim/não
  const soDado = /^[\d\s.\-\/()]+$/.test(t) || /^(sim|nao|ok|isso|pode|pode ser|claro|tenho|recebo|nao tenho|nao recebo)[\s!.,]*$/.test(t);
  if (!soDado && (t.length >= 30 || (textos ?? []).length >= 2)) return true;
  // 28/11: sem "vai/vou" — "vou ver", "vou procurar", "vou mandar" não são dúvida (e gastavam uma chamada à toa)
  return /\b(como|quando|quanto|qual|quais|porque|por que|pq|sera|será|e se|posso|preciso|tenho que|bloque|cort|suspend|golpe|medo|seguro|confi|garant|risco|advogad|processo|justica|inss|beneficio|desconto|margem|parcela|pagar|pago|cobra|cancel|perco|perder|prejuizo|simula\w*|mexer|mexa|portabilidade)\b/.test(t);
}

/** "Essa eu vou confirmar com a equipe" (a Iris/o Henrique não inventa). */
export function falaConfirmarVenda(primeiroNome: string): string {
  const n = (primeiroNome ?? '').trim().replace(/^./, (c) => c.toUpperCase());
  return `${n ? `${n}, essa` : 'Essa'} é uma ótima pergunta. Eu vou confirmar certinho com a nossa equipe e te respondo por aqui, tá bom?`;
}
