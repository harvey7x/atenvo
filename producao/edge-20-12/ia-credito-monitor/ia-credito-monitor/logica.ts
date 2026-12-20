// Lógica PURA do monitor de crédito da IA (sem rede, sem banco): classificação do erro, decisão
// de abrir/fechar o episódio e os textos. O index.ts só busca o sinal, sonda o Gemini e envia.

/** Texto do Google quando o crédito pré-pago acaba. 402 desde 24/09; 429 em 03-04/09.
 *  'prepaym' (e não 'prepayment') porque o ia-sdr corta alguns erros em 120 caracteres. */
export const RE_CREDITO = /prepaym|credits (are|is) depleted/i;

export type Sonda = 'ok' | 'sem_credito' | 'inconclusivo';

/** Resultado de uma chamada ao Gemini. Só o texto de CRÉDITO vira sem_credito: um 429 de limite
 *  de taxa ("Resource has been exhausted"), 5xx, timeout, chave inválida ou modelo 404 são
 *  inconclusivos — nada disso é falta de crédito. */
export function classificarSonda(http: number | null, corpo: string): Sonda {
  if (http !== null && http >= 200 && http < 300) return 'ok';
  if (http !== null && http >= 400 && http < 500 && RE_CREDITO.test(corpo ?? '')) return 'sem_credito';
  return 'inconclusivo';
}

/** Sinal passivo (RPC ia_credito_sinal). Datas em ISO. */
export type Sinal = {
  erros_recentes: number;          // erros de crédito nos últimos 15 min
  primeiro_erro: string | null;    // 1º erro de crédito depois da última resposta boa
  ultimo_erro: string | null;      // último erro de crédito (12 h)
  ultimo_ok: string | null;        // última resposta boa do Gemini (gemini_call)
  primeiro_ok_apos: string | null; // 1ª resposta boa depois de max(abertura do episódio, último erro)
  modelo: string | null;
};

/** Sonda gravada (ia_credito_sondas) desde a abertura do episódio. */
export type SondaGravada = { em: string; resultado: Sonda };

const ms = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

/** Suspeita = houve erro de crédito nos últimos 15 min e NENHUMA resposta boa depois dele. */
export function suspeita(s: Sinal): boolean {
  if (!(s.erros_recentes >= 1)) return false;
  const err = ms(s.ultimo_erro), ok = ms(s.ultimo_ok);
  return err !== null && (ok === null || ok < err);
}

/** Sem sonda conclusiva, o sinal passivo sozinho abre o episódio a partir deste número de erros
 *  de crédito em 15 min (sem resposta boa depois). */
export const MIN_ERROS_PASSIVO = 3;
/** Com o episódio aberto, sonda no máximo a cada 10 min (detecta a volta mesmo sem tráfego). */
export const SONDA_ABERTO_MS = 10 * 60_000;
/** Sem suspeita, uma sonda de rotina por hora (pega o crédito que acaba sem lead na fila). */
export const SONDA_ROTINA_MS = 60 * 60_000;
/** O episódio só fecha depois de 60 min SEM nenhum erro de crédito (ia-sdr ou sonda) e com
 *  resposta boa depois da última falha. Perto do zero o Google deixa passar chamadas soltas
 *  (24/09: 402 às 15h50–15h54, 2 respostas boas às 16h18, 402 de novo às 16h30; 12/10 21h25
 *  idem) — sem essa folga o mesmo apagão viraria dois avisos. Replay do histórico: 30 min
 *  ainda partia o 24/09 em dois; 60 min dá 1 aviso por apagão. */
export const QUIETO_PARA_FECHAR_MS = 60 * 60_000;

/** Por que sondar agora (null = não sondar). */
export function motivoSonda(p: {
  aberto: boolean; sinal: Sinal; ultimaSondaMs: number | null; agoraMs: number;
}): 'suspeita' | 'episodio_aberto' | 'rotina' | null {
  const desde = p.ultimaSondaMs === null ? Infinity : p.agoraMs - p.ultimaSondaMs;
  if (p.aberto) return desde >= SONDA_ABERTO_MS ? 'episodio_aberto' : null;
  if (suspeita(p.sinal)) return 'suspeita';
  return desde >= SONDA_ROTINA_MS ? 'rotina' : null;
}

export type Decisao =
  | { acao: 'abrir'; por: 'sonda' | 'passivo'; primeiroErroEm: string }
  | { acao: 'fechar'; por: 'sonda' | 'passivo'; voltouEm: string }
  | { acao: 'nada'; motivo: string };

/**
 * Abrir/fechar o episódio. `sonda` = resultado da sonda desta rodada (null = não sondou).
 * - Fechado: abre se a sonda deu sem_credito; ou, com sonda inconclusiva/ausente, se o passivo
 *   tem >= MIN_ERROS_PASSIVO erros de crédito recentes sem resposta boa depois. Sonda 'ok'
 *   derruba a suspeita (o crédito está lá).
 * - Aberto: fecha quando há resposta boa (ia-sdr ou sonda) depois da ÚLTIMA falha de crédito e
 *   essa falha já tem QUIETO_PARA_FECHAR_MS. voltouEm = a 1ª resposta boa depois dela.
 *   `sondasAnteriores` = sondas gravadas desde a abertura (a desta rodada vem em `sonda`).
 */
export function decidir(p: {
  aberto: { aberto_em: string; primeiro_erro_em: string } | null;
  sinal: Sinal;
  sonda: Sonda | null;
  sondasAnteriores?: SondaGravada[];
  agoraIso: string;
}): Decisao {
  const { aberto, sinal, sonda } = p;
  if (aberto) {
    const agora = ms(p.agoraIso)!;
    const sondas = [...(p.sondasAnteriores ?? []), ...(sonda ? [{ em: p.agoraIso, resultado: sonda }] : [])];
    const falhas = [ms(aberto.primeiro_erro_em), ms(sinal.ultimo_erro),
      ...sondas.filter((s) => s.resultado === 'sem_credito').map((s) => ms(s.em))]
      .filter((x): x is number => x !== null);
    const ultimaFalha = falhas.length ? Math.max(...falhas) : ms(aberto.aberto_em)!;
    const okPassivo = ms(sinal.primeiro_ok_apos);
    const oks = [okPassivo, ...sondas.filter((s) => s.resultado === 'ok').map((s) => ms(s.em))]
      .filter((x): x is number => x !== null && x > ultimaFalha);
    if (!oks.length) return { acao: 'nada', motivo: 'continua_sem_credito' };
    if (agora - ultimaFalha < QUIETO_PARA_FECHAR_MS) return { acao: 'nada', motivo: 'voltando_aguarda_folga' };
    const primeiroOk = Math.min(...oks);
    return { acao: 'fechar', por: primeiroOk === okPassivo ? 'passivo' : 'sonda', voltouEm: new Date(primeiroOk).toISOString() };
  }
  const primeiro = sinal.primeiro_erro ?? sinal.ultimo_erro ?? p.agoraIso;
  if (sonda === 'sem_credito') return { acao: 'abrir', por: 'sonda', primeiroErroEm: primeiro };
  if (sonda === 'ok') return { acao: 'nada', motivo: suspeita(sinal) ? 'sonda_ok_derruba_suspeita' : 'ok' };
  if (suspeita(sinal) && sinal.erros_recentes >= MIN_ERROS_PASSIVO) {
    return { acao: 'abrir', por: 'passivo', primeiroErroEm: primeiro };
  }
  return { acao: 'nada', motivo: suspeita(sinal) ? 'suspeita_sem_confirmacao' : 'ok' };
}

// ————— textos (aprovados pelo dono em 29/10; mudar só com o ok dele, caractere por caractere) —————

/** Hora de Brasília no formato da casa: '15h10', '9h05'. */
export function horaBR(iso: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${Number(p.hour)}h${p.minute}`;
}

/** Duração: '45 min', '1h30', '2h', '26h05'. */
export function duracaoBR(deIso: string, ateIso: string): string {
  const min = Math.max(0, Math.round((Date.parse(ateIso) - Date.parse(deIso)) / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

export function textoAcabou(primeiroErroIso: string): string {
  return '⚠️ *IA SEM CRÉDITO*\n'
    + `O crédito do Gemini acabou às ${horaBR(primeiroErroIso)} e a IA parou de responder os clientes.\n`
    + 'Para voltar, é preciso recarregar no Google AI Studio.';
}

export function textoVoltou(primeiroErroIso: string, voltouIso: string): string {
  return '✅ *IA VOLTOU*\n'
    + `O crédito foi recarregado e a IA voltou a responder às ${horaBR(voltouIso)}.\n`
    + `Ficou parada por ${duracaoBR(primeiroErroIso, voltouIso)}.`;
}
