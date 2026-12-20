// 05/12 (dono): INSISTÊNCIA NA QUALIFICAÇÃO — "a gente precisa encher o saco até esse cliente responder… umas 3 mensagens por dia… e sempre
// na última mensagem pergunta: você deseja que eu pare de mandar mensagem, pare de te incomodar? Eu preciso de uma resposta para marcar aqui
// no sistema." O cron iris_insistencia_tick marca a vez (dados.insistencia_devida) numa das 3 janelas do dia útil; a Iris manda o texto da
// janela + a pergunta de parar. Textos APROVADOS pelo dono em 05/12 ("Sim, aprova") — copy literal, não mexer sem ele.
// PURO (sem Deno/DB).

export type JanelaInsistencia = 'manha' | 'tarde' | 'noite';

/** Janela pela HORA DO ENVIO (não pela hora marcada): nada de "Bom dia" à tarde. 9–12 manhã, 13–18 tarde, 18–20 noite; fora → null. */
export function janelaInsistencia(horaSP: number): JanelaInsistencia | null {
  if (horaSP >= 9 && horaSP < 12) return 'manha';
  if (horaSP >= 13 && horaSP < 18) return 'tarde';
  if (horaSP >= 18 && horaSP < 20) return 'noite';
  return null;
}

// 05/12 20h (dono: "usa mensagens diferentes… não manda as mensagens iguais e ao mesmo tempo" — o DIEGO caiu): cada envio sorteia UMA versão
// do texto da janela e UMA da pergunta de parar. A 1ª de cada lista é o texto aprovado em 05/12; as outras dizem o mesmo com outras palavras.
export const PERGUNTA_PARAR = 'Você deseja que eu pare de te mandar mensagem e pare de te incomodar? Eu preciso de uma resposta para marcar aqui no sistema.';
export const PERGUNTAS_PARAR: string[] = [
  PERGUNTA_PARAR,
  'Se você preferir que eu pare de te mandar mensagem, é só me dizer. Preciso da sua resposta pra marcar aqui no sistema.',
  'Ou você prefere que eu não te incomode mais com mensagens? Me responde pra eu marcar aqui no sistema.',
  'Me diz também: quer que eu pare de te mandar mensagem? Preciso dessa resposta pra deixar marcado no sistema.',
];
export const PERGUNTA_BENEFICIO = 'Você recebe algum benefício do INSS, como aposentadoria, pensão ou BPC?';
export const PERGUNTA_FINANCEIRAS = 'Você tem ou já teve empréstimo pessoal no Agibank, BMG, Facta, Mercantil ou Crefisa?';

const cap = (s: string): string => (s ?? '').trim().replace(/^./, (c) => c.toUpperCase());
const virg = (n: string) => (n ? `, ${n}` : '');
const ini = (n: string, resto: string) => (n ? `${n}, ${resto}` : cap(resto));

type Modelo = (n: string, p: string) => string;
const MANHA: Modelo[] = [
  (n, p) => `Bom dia${virg(n)}! Aqui é a Iris, da CAF. Ficou faltando só uma resposta sua pra eu seguir com a sua análise: ${p}`,
  (n, p) => `Bom dia${virg(n)}! Passando pra gente terminar a sua análise. Só preciso que você me responda: ${p}`,
  (n, p) => `${ini(n, 'bom dia!')} A sua análise está quase pronta, falta só isso: ${p}`,
  (n, p) => `Bom dia${virg(n)}! Sou a Iris, da CAF. Pra eu continuar o seu caso, me responde: ${p}`,
];
const TARDE: Modelo[] = [
  (n) => `Oi${virg(n)}! A sua análise continua aqui parada, esperando você. Quer dar continuidade? É só me responder.`,
  (n) => `Oi${virg(n)}, tudo bem? O seu caso ficou parado aqui comigo. Vamos continuar? É só me responder.`,
  (n) => `${ini(n, 'boa tarde!')} Ainda dá tempo de seguir com a sua análise. Quer continuar?`,
  (n) => `Boa tarde${virg(n)}! Estou com a sua análise aberta aqui. Posso seguir com ela?`,
];
const NOITE: Modelo[] = [
  (n) => n ? `${n}, passando de novo pra não deixar o seu caso parado. Vamos seguir?` : 'Passando de novo pra não deixar o seu caso parado. Vamos seguir?',
  (n) => `Oi${virg(n)}! Antes de terminar o dia, quis te lembrar da sua análise. Vamos continuar?`,
  (n) => `${ini(n, 'boa noite!')} O seu caso continua aqui esperando você. Quer seguir com ele?`,
  (n) => `Boa noite${virg(n)}! Só passando pra lembrar da sua análise aqui na CAF. Vamos seguir?`,
];

/** sorteio (injetável no teste) */
export function sortear<T>(l: T[], r: () => number = Math.random): T { return l[Math.min(l.length - 1, Math.floor(r() * l.length))]; }

export function textoInsistencia(j: JanelaInsistencia, primeiroNome: string, pergunta: string, r: () => number = Math.random): string {
  const n = cap(primeiroNome ?? '');
  return sortear(j === 'manha' ? MANHA : j === 'tarde' ? TARDE : NOITE, r)(n, pergunta);
}
export function perguntaParar(r: () => number = Math.random): string { return sortear(PERGUNTAS_PARAR, r); }

/** Mensagem que a própria insistência (ou a cobrança) mandou — não serve de "pergunta que ficou sem resposta". */
export function ehFalaDeCobranca(t: string): boolean {
  const x = String(t ?? '');
  return /pare de te mandar mensagem|n[aã]o te incomode|agilidade|tempinho|aguardar|instante|minutinho|pergunta aqui de cima|alinhado|continuidade|passando de novo|Vamos seguir\?|Vamos continuar\?|Quer continuar\?|Posso seguir com ela\?|Quer seguir com ele\?/i.test(x);
}

/** A pergunta que ficou sem resposta: financeiras pendentes → a das financeiras; benefício ainda não sabido → a do benefício; benefício sabido e
 *  financeiras ainda não perguntadas → a das financeiras; senão a última pergunta de verdade da conversa (ou a das financeiras). */
export function perguntaPendente(o: { financeirasPerguntada: boolean; financeirasRespondida: boolean; beneficioSabido: boolean; ultimasPerguntas: string[] }): string {
  if (o.financeirasPerguntada && !o.financeirasRespondida) return PERGUNTA_FINANCEIRAS;
  if (!o.beneficioSabido) return PERGUNTA_BENEFICIO;
  if (!o.financeirasPerguntada) return PERGUNTA_FINANCEIRAS;
  const ult = (o.ultimasPerguntas ?? []).map((x) => String(x ?? '').trim()).find((x) => /\?\s*$/.test(x) && x.length <= 200 && !ehFalaDeCobranca(x));
  return ult ?? PERGUNTA_FINANCEIRAS;
}

const norm = (s: string): string => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

/** Leitura rápida da resposta à pergunta de parar. 'parar' / 'continuar' só quando não há dúvida; o resto (inclusive "sim"/"não" soltos — a
 *  mensagem tinha duas perguntas) vai para o modelo. */
export function leituraRapidaParar(textos: string[]): 'parar' | 'continuar' | null {
  const t = norm((textos ?? []).join(' '));
  if (!t) return null;
  if (/\b(nao (precisa|pode) parar|nao pare|nao para nao)\b/.test(t)) return 'continuar';
  if (/\b(pode parar|para de (me )?mandar|pare de (me )?mandar|parar de (me )?mandar|nao (me )?mand[ae] mais|nao precisa (mais )?(me )?mandar|nao quero mais|nao tenho (mais )?interesse|me tira (da lista|daqui)|nao me (incomod|perturb)|para de (me )?(incomodar|perturbar)|sair da lista|^sair$|^pare$|^para$|^chega$)\b/.test(t)) return 'parar';
  if (/\b(quero (sim )?continuar|vamos (seguir|continuar)|quero seguir|pode continuar|quero dar continuidade|nao (precisa|pode) parar|nao pare)\b/.test(t)) return 'continuar';
  return null;
}

/** 06/12 (monitor, casos Jordani "Parar" e Criseldi "Pare"): a resposta mais natural à pergunta de parar é uma palavra que o webhook já grava como
 *  opt-out ANTES de a IA ler — a sessão só pausava e o "marcar aqui no sistema" (não elegível por sem interesse) não acontecia. Devolve o que gravar
 *  na sessão quando o opt-out chega com a pergunta de parar ainda em aberto; null = opt-out comum (pausa de sempre). Não fala nada: a pessoa já saiu. */
export function optoutFechaInsistencia(dados: Record<string, unknown> | null | undefined, agoraIso: string): Record<string, unknown> | null {
  if (!dados || dados.insistencia_aguardando !== true) return null;
  return { recusou: true, motivo_nao_elegivel: 'sem_interesse', insistencia_aguardando: null, insistencia_devida: null, insistencia_duvida: null, insistencia_parou_em: agoraIso };
}
