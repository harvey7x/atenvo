// IRIS — etapa "JUROS completo" (decisão D18, 01/11): depois do CPF e do benefício (juros_beneficio_concluir) a Iris VOLTA
// em 3 a 5 minutos (horário comercial dela) e conversa: tem/teve empréstimo pessoal nas 5 financeiras → como funciona a
// revisão → cartão RMC/RCC → como prefere o retorno (N1: pergunta e avisa, NUNCA promete que o atendente liga).
// Este arquivo é PURO (sem banco, sem rede): textos, leitura das respostas e a decisão do passo. O index.ts só encaixa.
// Redação (dono 01/11): a Iris nunca diz que "a IA identificou" empréstimo na pessoa, nem acusa banco de "juros abusivos".
// Fatos da casa (D06/D07): só os fixos abaixo — "últimos dez anos" e "não paga nada pra começar"; nunca %, R$ ou prazo.
import { normIris } from './iris.ts';

export const ETAPA_JUROS_CONVERSA = 'juros_conversa';
export const JUROS_ESPERA_MIN_MS = 3 * 60_000;
export const JUROS_ESPERA_MAX_MS = 5 * 60_000;
/** Quando a Iris volta: 3 a 5 min depois (sorteio injetável para teste). */
export function esperaJurosConversaMs(sorteio01 = Math.random()): number {
  const s = Math.min(1, Math.max(0, sorteio01));
  return Math.round(JUROS_ESPERA_MIN_MS + s * (JUROS_ESPERA_MAX_MS - JUROS_ESPERA_MIN_MS));
}

export const FINANCEIRAS_JUROS = ['Agibank', 'BMG', 'Facta', 'Mercantil', 'Crefisa'] as const;

/** 04/12 13:40 (monitor, caso Rosa): a Iris assumiu o lead no 'aguardando_sim_nao' (robô preso / garantia — a Rosa pediu "marcar um horário" em vez
 *  de SIM/NÃO e o robô repetiu a pergunta) e, no "Sou aposentada", a RPC juros_beneficio_concluir devolveu false: ela só conclui com passo_video
 *  'sem_beneficio'. A cliente ouviu "Sua análise foi iniciada" e caiu em precisa_humano (equipe), sem roteiro do JUROS. Passo de ESPERA do robô
 *  (ele nunca chegou ao benefício e, com a sessão da Iris, não vai chegar) = o passo é ajustado para 'sem_beneficio' e a conclusão segue. PURO. */
export const ROBO_PASSOS_ESPERA: ReadonlySet<string> = new Set(['aguardando_sim_nao', 'aguardando_nome', 'aguardando_cpf', 'aguardando_beneficio']);
export function roboAindaEsperando(passo: unknown): boolean {
  return ROBO_PASSOS_ESPERA.has(String(passo ?? ''));
}

export type PassoJuros = 'inicio' | 'financeiras' | 'cartao' | 'banco_cartao' | 'retorno';
export interface JurosConv {
  passo: PassoJuros;
  reperguntas: number;                     // quantas vezes a mesma pergunta já foi repetida (máx. 1)
  tem_emprestimo: 'sim' | 'nao' | null;
  bancos: string[];                        // financeiras que a pessoa citou
  cartao: 'sim' | 'nao' | 'incerto' | null;
  banco_cartao: string | null;
}
export function jurosConvDe(dados: Record<string, unknown> | null | undefined): JurosConv {
  const j = ((dados ?? {}).juros_conv ?? {}) as Partial<JurosConv>;
  const passos: PassoJuros[] = ['inicio', 'financeiras', 'cartao', 'banco_cartao', 'retorno'];
  return {
    passo: passos.includes(j.passo as PassoJuros) ? (j.passo as PassoJuros) : 'inicio',
    reperguntas: Number(j.reperguntas) > 0 ? Number(j.reperguntas) : 0,
    tem_emprestimo: j.tem_emprestimo === 'sim' || j.tem_emprestimo === 'nao' ? j.tem_emprestimo : null,
    bancos: Array.isArray(j.bancos) ? j.bancos.map(String) : [],
    cartao: j.cartao === 'sim' || j.cartao === 'nao' || j.cartao === 'incerto' ? j.cartao : null,
    banco_cartao: typeof j.banco_cartao === 'string' ? j.banco_cartao : null,
  };
}

// ---------- leitura das respostas ----------
const RE_BANCOS: Array<[string, RegExp]> = [
  ['Agibank', /\bagi(bank)?\b|\bagi bank\b/], ['BMG', /\bbmg\b/], ['Facta', /\bfacta\b/],
  ['Mercantil', /\bmercantil\b/], ['Crefisa', /\bcrefisa\b/],
];
/** As das 5 financeiras que a pessoa citou (em ordem, sem repetir). */
export function financeirasCitadas(textos: string[]): string[] {
  const t = normIris(textos.join(' '));
  return RE_BANCOS.filter(([, re]) => re.test(t)).map(([nome]) => nome);
}

const RE_NAO_SEI = /\b(nao sei|nao lembro|nao me lembro|nao tenho certeza|sei la|acho que nao sei|nao entendi|como assim|o que e|que isso|qual)\b/;
const RE_NEGA = /\b(nao|nunca|nenhum|nenhuma|jamais|nada)\b/;
const RE_NEGA_TUDO = /\b(nunca (tive|fiz|peguei|pedi)|nao (tenho|tive|fiz|peguei|pedi|possuo)|nenhum|nenhuma|jamais)\b/;
const RE_AFIRMA = /\b(sim|tenho|tive|ja tive|ja fiz|fiz|peguei|ja peguei|pego|tem sim|tenho sim|tive sim|isso|positivo|aham|uhum|claro)\b/;
/** Sim/não para "tem ou já teve empréstimo pessoal…" e para "tem cartão RMC/RCC?". Dúvida, pergunta e áudio sem texto →
 *  'incerto' (a Iris repergunta uma vez). Nunca chuta: "não sei / não lembro" é incerto; "não tenho mas já tive" é sim. */
export function lerSimNaoJuros(textos: string[], opcoes: { bancoCitadoVale?: boolean } = {}): 'sim' | 'nao' | 'incerto' {
  const t = normIris(textos.join(' '));
  if (!t) return 'incerto';
  const mistoJaTeve = /\b(ja tive|tive sim|ja fiz|ja peguei|quitei|ja paguei|paguei)\b/.test(t);
  if (RE_NAO_SEI.test(t) && !mistoJaTeve && !/^(sim|tenho)\b/.test(t)) return 'incerto';
  if (mistoJaTeve) return 'sim';
  if (RE_NEGA_TUDO.test(t) || (RE_NEGA.test(t) && !RE_AFIRMA.test(t))) return 'nao';
  if (RE_AFIRMA.test(t)) return 'sim';
  // (14/11, caso Leandro) "Tem." sozinho é sim — só quando a resposta INTEIRA é isso (um "tem custo?" não passa: tem pergunta/mais palavras)
  if (/^(tem|possuo|teve|existe)( sim| senhor| senhora)?$/.test(t)) return 'sim';
  if (opcoes.bancoCitadoVale && financeirasCitadas(textos).length) return 'sim';
  return 'incerto';
}

// ---------- textos (falas e escritos) ----------
export interface FalaJuros {
  id: string;                  // texto_id de referência da especificação (T21…T27)
  fala: string | null;         // o que a Iris FALA na nota de voz (null = só texto)
  gancho: string | null;       // a pergunta curta ESCRITA embaixo do áudio (técnica do dono)
  escrito: string;             // a versão escrita completa (quem prefere texto / a voz falhou)
  pergunta: boolean;
}

const LISTA_5 = 'Agibank, BMG, Facta, Mercantil ou Crefisa';

/** T21 + T22 — a volta: a pergunta das 5 financeiras. Redação nova (1): "muita gente que recebe do INSS tem empréstimo
 *  pessoal no Agibank ou no Mercantil" — nunca "a IA identificou que você tem". */
export function falaFinanceiras(o: { semApresentacao?: boolean } = {}): FalaJuros {
  const fala = 'Oi, aqui é a Iris, sou atendente virtual da CAF! Pra seguir com a sua análise, me conta uma coisa: muita gente que recebe do INSS tem empréstimo pessoal no Agibank ou no Mercantil. Você tem, ou já teve, empréstimo pessoal em alguma financeira dessas que eu te mando aqui embaixo? Mesmo que já tenha pago, conta, tá?';
  const APRESENTACAO = 'Oi, aqui é a Iris, sou atendente virtual da CAF! ';
  const escrito = `${APRESENTACAO}Pra seguir com a sua análise: muita gente que recebe do INSS tem empréstimo pessoal no Agibank ou no Mercantil. Você tem, ou já teve, empréstimo pessoal no ${LISTA_5}? Mesmo que já tenha pago, conta, tá?`;
  // 14/11: quem já ouviu a Iris se apresentar (braço B da abertura do JUROS) não ouve a apresentação de novo — só CORTA a 1ª frase
  const corta = (t: string): string => (o.semApresentacao ? t.replace(APRESENTACAO, '') : t);
  return {
    id: 'T21', fala: corta(fala), pergunta: true,
    gancho: `As financeiras são ${LISTA_5.replace(' ou ', ' e ')}. Você tem ou já teve?`,
    escrito: corta(escrito),
  };
}

/** Repergunta (uma vez) quando a resposta não deixou claro — só texto, curta. */
export function falaRepergunta(passo: PassoJuros): string {
  if (passo === 'cartao') return 'Só pra eu anotar certinho: no seu benefício do INSS tem desconto de cartão consignado, aquele RMC ou RCC? Pode ser "sim", "não" ou "não sei".';
  if (passo === 'banco_cartao') return 'Você sabe me dizer de qual banco é esse cartão? Se não souber, sem problema, é só falar.';
  return `Só pra eu anotar certinho: você tem, ou já teve, empréstimo pessoal no ${LISTA_5}? Mesmo que já tenha pago. Pode responder "sim" ou "não".`;
}

/** T23 + T24 — como funciona a revisão (D06: dez anos, não paga nada pra começar) e a pergunta do cartão.
 *  Redação nova (2): "o Agibank costuma cobrar juros bem altos, e por isso a gente confere o seu contrato" — só quando
 *  a pessoa citou o Agibank; nenhuma acusação genérica, nenhum percentual. */
export function falaComoFunciona(bancos: string[]): FalaJuros {
  const agibank = bancos.includes('Agibank')
    ? ' O Agibank costuma cobrar juros bem altos, e por isso a gente confere o seu contrato.' : '';
  const fala = `Funciona assim: a gente confere se esse empréstimo pessoal teve juros acima do razoável.${agibank} Se tiver, o advogado da CAF entra com uma ação pedindo de volta o que foi cobrado a mais nos últimos dez anos. E pra começar, você não paga nada.`;
  return {
    id: 'T23', fala, pergunta: true,
    gancho: 'E no seu benefício, tem desconto de cartão consignado, aquele RMC ou RCC?',
    escrito: `${fala}\n\nE no seu benefício, tem desconto de cartão consignado, aquele RMC ou RCC?`,
  };
}

/** (14/11) O robô JÁ explicou o processo (T87): do T23 fica SÓ a pergunta do cartão (o gancho dele, em texto) — sem repetir a explicação. */
export function falaSoCartao(): FalaJuros {
  const pergunta = 'E no seu benefício, tem desconto de cartão consignado, aquele RMC ou RCC?';
  return { id: 'T23', fala: null, pergunta: true, gancho: null, escrito: pergunta };
}

/** T25 + T26 — o cartão RMC/RCC: a CAF pode pedir o cancelamento e o ressarcimento (sem prometer resultado). */
export function falaCartao(): FalaJuros {
  const fala = 'Os cartões RMC e RCC são aqueles cartões consignados, que descontam todo mês direto do benefício, né? A CAF pode pedir o cancelamento desse desconto e o ressarcimento do que já foi descontado.';
  return { id: 'T25', fala, pergunta: true, gancho: 'Você sabe de qual banco é esse cartão?', escrito: `${fala}\n\nVocê sabe de qual banco é esse cartão?` };
}

/** Despedida gentil de quem não tem empréstimo nas 5 (não elegível, como no ANTONIO). */
export const TEXTO_JUROS_NAO_ELEGIVEL = 'Entendi, obrigada por me contar! Por enquanto a revisão que a gente faz é de empréstimo pessoal nessas financeiras, então não consigo seguir com a sua análise agora. Se algum dia você pegar um empréstimo em uma delas, é só me chamar por aqui, tá? Um abraço!';
/** Sem atendente/dono para avisar (N1 sem T70): não promete nada, só diz que deixou avisado a equipe. */
export const TEXTO_JUROS_SEM_DONO = 'Anotei tudo aqui e deixei a nossa equipe avisada da sua análise, tá bom? Qualquer dúvida, é só me falar por aqui.';

// ---------- a decisão do passo ----------
export type AcaoJuros =
  | { tipo: 'enviar'; fala: FalaJuros; conv: JurosConv }
  | { tipo: 'repergunta'; texto: string; conv: JurosConv }
  | { tipo: 'retorno'; conv: JurosConv }                // chegou a hora da pergunta N1 (T70) — o index monta
  | { tipo: 'nao_elegivel'; conv: JurosConv }
  | { tipo: 'aguardar'; conv: JurosConv };              // retorno já perguntado: quem responde é a agenda da Iris

/** Decide o próximo passo a partir do estado e do que a pessoa disse neste turno. PURA. */
/** `deFala`: o texto veio da TRANSCRIÇÃO de um áudio (14/11) — um "não" ouvido não encerra o cliente de primeira: confirma uma vez, com a pergunta de sempre. */
/** `ja.processo`: o robô já explicou o processo (T87/T88) — a apresentação do T21 e a explicação do T23 não se repetem. */
export function decidirJurosConversa(conv: JurosConv, textos: string[], temAudioSemTexto = false, deFala = false, ja: { processo?: boolean } = {}): AcaoJuros {
  const c: JurosConv = { ...conv, bancos: [...conv.bancos] };
  const resposta = temAudioSemTexto ? [] : textos;
  switch (c.passo) {
    case 'inicio':
      c.passo = 'financeiras'; c.reperguntas = 0;
      return { tipo: 'enviar', fala: falaFinanceiras({ semApresentacao: ja.processo === true }), conv: c };
    case 'financeiras': {
      const citados = financeirasCitadas(resposta);
      const sn = lerSimNaoJuros(resposta, { bancoCitadoVale: true });
      if (sn === 'nao' && !citados.length) {
        if (deFala && c.reperguntas < 1) { c.reperguntas += 1; return { tipo: 'repergunta', texto: falaRepergunta('financeiras'), conv: c }; }
        c.tem_emprestimo = 'nao'; return { tipo: 'nao_elegivel', conv: c };
      }
      if (sn === 'sim' || citados.length) {
        c.tem_emprestimo = 'sim'; c.bancos = [...new Set([...c.bancos, ...citados])];
        c.passo = 'cartao'; c.reperguntas = 0;
        return { tipo: 'enviar', fala: ja.processo === true ? falaSoCartao() : falaComoFunciona(c.bancos), conv: c };
      }
      if (c.reperguntas < 1) { c.reperguntas += 1; return { tipo: 'repergunta', texto: falaRepergunta('financeiras'), conv: c }; }
      // incerto de novo: segue sem chutar — o atendente confere o contrato (não encerra por dúvida)
      c.tem_emprestimo = null; c.passo = 'cartao'; c.reperguntas = 0;
      return { tipo: 'enviar', fala: ja.processo === true ? falaSoCartao() : falaComoFunciona(c.bancos), conv: c };
    }
    case 'cartao': {
      const sn = lerSimNaoJuros(resposta);
      if (sn === 'sim') { c.cartao = 'sim'; c.passo = 'banco_cartao'; c.reperguntas = 0; return { tipo: 'enviar', fala: falaCartao(), conv: c }; }
      if (sn === 'nao') { c.cartao = 'nao'; c.passo = 'retorno'; return { tipo: 'retorno', conv: c }; }
      if (c.reperguntas < 1) { c.reperguntas += 1; return { tipo: 'repergunta', texto: falaRepergunta('cartao'), conv: c }; }
      c.cartao = 'incerto'; c.passo = 'retorno';
      return { tipo: 'retorno', conv: c };
    }
    case 'banco_cartao': {
      const nome = financeirasCitadas(resposta)[0] ?? null;
      const dito = resposta.join(' ').trim();
      if (!nome && !dito && c.reperguntas < 1) { c.reperguntas += 1; return { tipo: 'repergunta', texto: falaRepergunta('banco_cartao'), conv: c }; }
      c.banco_cartao = (nome ?? dito.slice(0, 60)) || null; c.passo = 'retorno';
      return { tipo: 'retorno', conv: c };
    }
    default:
      return { tipo: 'aguardar', conv: c };
  }
}

/** Resumo para a nota interna do atendente (o que a pessoa respondeu — a Iris só informa, não decide). */
export function resumoJurosParaNota(c: JurosConv): string {
  const emp = c.tem_emprestimo === 'sim' ? `tem/teve empréstimo pessoal${c.bancos.length ? ` (${c.bancos.join(', ')})` : ''}`
    : c.tem_emprestimo === 'nao' ? 'disse que NÃO tem empréstimo nas 5' : 'não deixou claro se tem empréstimo nas 5';
  const car = c.cartao === 'sim' ? `tem cartão RMC/RCC${c.banco_cartao ? ` (${c.banco_cartao})` : ''}` : c.cartao === 'nao' ? 'sem cartão RMC/RCC' : 'cartão RMC/RCC: não soube dizer';
  return `${emp}; ${car}.`;
}

/** Frases que a Iris NUNCA pode dizer nesta etapa (as duas trocas obrigatórias do dono). */
export const PROIBIDO_JUROS: RegExp[] = [
  /(ia|intelig[eê]ncia artificial|sistema|rob[oô]).{0,30}identific/i,
  /identific(ou|amos|ado).{0,40}(voc[eê]|sua|seu).{0,40}(empr[eé]stimo|agibank)/i,
  /(mais|muito|bastante) cobr\w+ juros abusiv/i,
  /juros abusivos?/i,
];
export function violaRedacaoJuros(txt: string): boolean {
  return PROIBIDO_JUROS.some((re) => re.test(txt));
}
