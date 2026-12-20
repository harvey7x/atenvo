// CLIENTE FECHADO (dono 03/11, "muito importante"): a Iris atende os fechados de TODOS os atendentes sem chamar a equipe.
// 1º contato: se apresenta (áudio) e avisa que os empréstimos já estão na justiça. Dúvida do PROCESSO → áudio com o prazo (6 a 12 meses, sem data
// específica). Dúvida da PORTABILIDADE → áudio: não foi aceita, a gente segue tentando em outros bancos. Texto = o mesmo conteúdo (vale como reserva).
// REVISÃO 06/11 (dono): portabilidade → apresentação + desculpa + "não foi aceita pelo banco Digio" + processo/margem/cartões + 6 a 12 meses + multa de R$ 1.600 para cancelar;
// processo → apresentação + desculpa + "em andamento, 6 a 12 meses"; o resto → desculpa + pergunta sobre o que é (e, se for um dos dois assuntos, as respostas acima).
// Puro: o index decide quando e envia.
const norm = (s: string): string => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9?\s]/g, ' ').replace(/\s+/g, ' ').trim();
const RE_PORTAB = /\b(portabilidade|portar|portado)\b/;
const RE_PROCESSO = /\b(processo|andamento|novidade|noticia|prazo|ressarcimento|ressarcir|justica|advogad[oa]|receber|recebo|dinheiro|valor|falta muito|quanto tempo|quando (vai|sai|vou|eu)|como (esta|ta|anda|vai)|ja saiu|saiu (algo|alguma)|devolu[cç]ao|devolver)\b/;

export type AssuntoFechado = 'portabilidade' | 'processo' | null;
export function assuntoFechado(textos: string[]): AssuntoFechado {
  const t = norm((textos ?? []).join(' '));
  if (!t) return null;
  if (RE_PORTAB.test(t)) return 'portabilidade';
  if (RE_PROCESSO.test(t)) return 'processo';
  return null;
}

const prim = (n: string): string => (n ?? '').trim().replace(/^./, (c) => c.toUpperCase());
/** Apresentação + pedido de desculpas pela demora (1º contato com o fechado). */
export function falaApresentacaoFechado(primeiroNome: string): string {
  const n = prim(primeiroNome);
  return `Oi${n ? `, ${n}` : ''}, tudo bem? Aqui é a Iris, sou assistente virtual da CAF. Peço desculpas pela demora no nosso retorno.`;
}
export const FALA_PROCESSO_FECHADO = 'O seu processo está em andamento e segue dentro do prazo de seis a doze meses. Assim que sair alguma novidade, a gente avisa por aqui.';
export const FALAS_PORTAB_FECHADO: string[] = [
  'Sobre a portabilidade: infelizmente ela não foi aceita pelo banco Digio. Mas a gente entrou com o processo referente ao ressarcimento de juros abusivos, ao aumento de margem e ao cancelamento dos cartões RMC e RCC. E, assim que a sua margem aumentar, a gente pode analisar a possibilidade de um empréstimo.',
  'O ressarcimento dos juros demora entre seis e doze meses. Se você quiser cancelar o processo, existe uma multa de mil e seiscentos reais, referente aos honorários do advogado.',
];
export const FALA_PORTAB_FECHADO = FALAS_PORTAB_FECHADO.join(' ');
/** O "resto": pede desculpas e pergunta sobre o que é (texto). */
export function textoPerguntaFechado(primeiroNome: string): string {
  const n = prim(primeiroNome);
  return `Oi${n ? `, ${n}` : ''}! Aqui é a Iris, assistente virtual da CAF. Peço desculpas pela demora no retorno. Sobre o que você queria falar?`;
}

/** O que dizer neste turno do fechado: [] = nada fixo (o modelo responde em texto curto com o status). */
export function falasFechado(o: { apresentado: boolean; assunto: AssuntoFechado; primeiroNome: string }): string[] {
  const l: string[] = [];
  if (o.assunto === null) return o.apresentado ? [] : [textoPerguntaFechado(o.primeiroNome)];
  if (!o.apresentado) l.push(falaApresentacaoFechado(o.primeiroNome));
  if (o.assunto === 'portabilidade') l.push(...FALAS_PORTAB_FECHADO);
  else l.push(FALA_PROCESSO_FECHADO);
  return l;
}
