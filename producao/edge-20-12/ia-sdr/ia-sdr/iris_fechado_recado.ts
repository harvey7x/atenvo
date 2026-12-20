// CLIENTE FECHADO NÃO É ATENDIDO (dono 29/11): "Aqui não é para atender cliente fechado, tá? Cliente que tá fechado não atende, só fala: olha,
// eu vi que tu entrou em contato com a gente, porém você já está com processo com o nosso escritório referente aos seus empréstimos e tudo mais,
// ele está na justiça para você receber o ressarcimento desses valores." — o cliente fechado que escreve recebe ESTE recado uma vez (de novo só
// depois de RECADO_DIAS) e a IA não segue: nada de funil, documento, áudio ou conversa. PURO.
export type Genero = 'homem' | 'mulher' | 'ambiguo';
export const RECADO_DIAS = 30;

export function textoRecadoFechado(o: { primeiroNome: string; genero: Genero; agente?: string | null }): string {
  const n = (o.primeiroNome ?? '').trim().replace(/^./, (c) => c.toUpperCase());
  const v = n ? (o.genero === 'mulher' ? `dona ${n}` : o.genero === 'homem' ? `seu ${n}` : n) : '';
  const quem = o.agente === 'henrique' ? 'o Henrique' : o.agente === 'helena' ? 'a Helena' : 'a Iris';
  return `Oi${v ? `, ${v}` : ''}! Aqui é ${quem}, da CAF. Eu vi que você entrou em contato com a gente. `
    + 'Você já está com um processo com o nosso escritório referente aos seus empréstimos, e ele está na justiça para você receber o ressarcimento desses valores. '
    + 'Qualquer novidade, a gente te avisa por aqui.';
}

/** Já mandou o recado há menos de RECADO_DIAS? (então não fala de novo) */
export function recadoRecente(em: unknown, agoraMs: number): boolean {
  const t = Date.parse(String(em ?? ''));
  return Number.isFinite(t) && agoraMs - t < RECADO_DIAS * 24 * 3_600_000;
}
