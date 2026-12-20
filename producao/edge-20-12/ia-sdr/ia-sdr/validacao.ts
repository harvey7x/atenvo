// Validações PURAS da IA SDR (sem Deno/DB): fuzzy de nome, janela de meses do comprovante,
// mosaico de cobertura dos extratos e formatação de períodos em PT-BR.

// ---------- normalização e fuzzy de nome ----------
const CONECTIVOS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);

export function normalizarTexto(s: string): string {
  return (s ?? '')
    .normalize('NFD').replace(/\p{M}+/gu, '')
    .toLowerCase().replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function tokensNome(s: string): string[] {
  return normalizarTexto(s).split(' ').filter((t) => t && !CONECTIVOS.has(t));
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m || !n) return Math.max(m, n);
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

function tokenBate(a: string, b: string): boolean {
  if (a === b) return true;
  // abreviação: "j" ou "j." casa "jose"; qualquer prefixo de 1–3 letras casa o token completo
  if (a.length <= 3 && b.startsWith(a)) return true;
  if (b.length <= 3 && a.startsWith(b)) return true;
  // erro de digitação/OCR: 1 edição para tokens médios, 2 para longos
  if (a.length >= 4 && b.length >= 4) {
    const d = levenshtein(a, b);
    if (d <= 1) return true;
    if (a.length >= 7 && b.length >= 7 && d <= 2) return true;
  }
  return false;
}

/** Fuzzy de nome tolerante a abreviação, acento, OCR e nome de casada: TODOS os tokens do nome
 *  MENOR precisam casar com algum token do MAIOR (sobrenome extra — casamento — não invalida).
 *  Exige ao menos 2 tokens casados (ou 1 quando um dos nomes só tem 1 token útil). */
export function nomesBatem(a: string, b: string): boolean {
  const ta = tokensNome(a), tb = tokensNome(b);
  if (!ta.length || !tb.length) return false;
  const [menor, maior] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  const usados = new Set<number>();
  let casados = 0;
  for (const t of menor) {
    let achou = false;
    for (let i = 0; i < maior.length; i++) {
      if (usados.has(i)) continue;
      if (tokenBate(t, maior[i])) { usados.add(i); achou = true; casados++; break; }
    }
    if (!achou) return false;
  }
  return casados >= Math.min(2, menor.length);
}

export function somenteDigitos(s: string): string { return (s ?? '').replace(/\D/g, ''); }

/** Dígitos verificadores do CPF (módulo 11). Extração com checksum errado = leitura ruim/alucinada. */
export function cpfValido(cpf: string): boolean {
  const d = somenteDigitos(cpf);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const n of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
    const dv = ((soma * 10) % 11) % 10;
    if (dv !== Number(d[n])) return false;
  }
  return true;
}

/** CPFs iguais? Compara os 11 dígitos; lado ausente OU com checksum inválido (leitura ruim do
 *  OCR — nunca aceitar dígito adivinhado) = "não dá pra comparar" (true = não bloqueia). */
export function cpfsCompativeis(a?: string | null, b?: string | null): boolean {
  const da = somenteDigitos(a ?? ''), db = somenteDigitos(b ?? '');
  if (da.length !== 11 || db.length !== 11) return true;
  if (!cpfValido(da) || !cpfValido(db)) return true;
  return da === db;
}

// ---------- tempo em São Paulo ----------
// America/Sao_Paulo é UTC-3 FIXO desde 2019 (sem horário de verão) — offset constante de propósito.
export const SP_OFFSET_MIN = -180;

/** Date "deslocada": os getters getUTC* devolvem o relógio de parede de São Paulo. */
export function spWallClock(agora = new Date()): Date {
  return new Date(agora.getTime() + SP_OFFSET_MIN * 60_000);
}

/** Instante UTC correspondente a (ano, mes 1-12, dia, hora, min) no relógio de SP. */
export function spParaUtc(ano: number, mes: number, dia: number, hora: number, min: number): Date {
  return new Date(Date.UTC(ano, mes - 1, dia, hora, min) - SP_OFFSET_MIN * 60_000);
}

export const MESES_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho',
  'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** Meses aceitos no comprovante de residência (dono 29/10: "aceita do mês 9, do mês 10 e do mês 11"): o ATUAL, o
 *  ANTERIOR e o PRÓXIMO (conta que vence no mês que vem) — relógio de SP, calculados a cada turno, nunca hardcode. */
export function mesesComprovante(agora = new Date()): Array<{ mes: number; ano: number; rotulo: string }> {
  const sp = spWallClock(agora);
  const ano = sp.getUTCFullYear(), mes = sp.getUTCMonth() + 1;
  const antAno = mes === 1 ? ano - 1 : ano, antMes = mes === 1 ? 12 : mes - 1;
  const proxAno = mes === 12 ? ano + 1 : ano, proxMes = mes === 12 ? 1 : mes + 1;
  return [
    { mes, ano, rotulo: `${MESES_PT[mes - 1]} de ${ano}` },
    { mes: antMes, ano: antAno, rotulo: `${MESES_PT[antMes - 1]} de ${antAno}` },
    { mes: proxMes, ano: proxAno, rotulo: `${MESES_PT[proxMes - 1]} de ${proxAno}` },
  ];
}

/** "de setembro, outubro ou novembro de 2026" (em ordem de calendário). */
export function mesesComprovanteTexto(meses: Array<{ mes: number; ano: number; rotulo: string }>): string {
  const ord = [...meses].sort((a, b) => a.ano * 12 + a.mes - (b.ano * 12 + b.mes));
  const nomes = ord.map((m, i) => (i < ord.length - 1 && m.ano === ord[ord.length - 1].ano) ? MESES_PT[m.mes - 1] : m.rotulo);
  return 'de ' + (nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} ou ${nomes[nomes.length - 1]}` : nomes[0]);
}

// ---------- N5 (dono 01/11): comprovante "dos últimos 2 meses" — em tudo (lista, código, Iris) ----------
// "Comprovante = 'dos últimos 2 meses' em tudo (lista, código, Iris). Na lista literal muda SÓ essa expressão."
// Régua: a conta vale se foi EMITIDA (ou é de REFERÊNCIA) no mês ATUAL ou no ANTERIOR; se a conta só mostra a data de
// VENCIMENTO, vale vencimento no mês ATUAL ou no PRÓXIMO (a conta do mês vence no mês seguinte). O resto pede uma
// mais recente. mesesComprovante/mesesComprovanteTexto (29/10) ficam como estão: a janela de 3 meses é a UNIÃO das duas.
export type MesComprovante = { mes: number; ano: number; rotulo: string };
export interface JanelaComprovante { emissao: MesComprovante[]; vencimento: MesComprovante[] }
export function janelaComprovante(agora = new Date()): JanelaComprovante {
  // 26/11 (dono): "a gente só está aceitando agora mês 9, 10, 11 e 12" — em novembro: setembro, outubro, novembro e dezembro,
  // ou seja, os 2 meses anteriores, o atual e o PRÓXIMO (a janela anda com o calendário). Vale para a data de emissão e para o vencimento.
  const [atual, anterior, proximo] = mesesComprovante(agora);
  const sp = spWallClock(agora);
  const base = sp.getUTCFullYear() * 12 + sp.getUTCMonth();
  const idx = (i: number): MesComprovante => {
    const ano = Math.floor(i / 12), mes = (i % 12) + 1;
    return { mes, ano, rotulo: `${MESES_PT[mes - 1]} de ${ano}` };
  };
  void atual; void anterior; void proximo;
  const quatro = [idx(base - 2), idx(base - 1), idx(base), idx(base + 1)];
  return { emissao: quatro, vencimento: quatro };
}
/** A conta está na janela dos últimos 2 meses? soVencimento = a conta só tem a data de vencimento (o mês lido é o dele). */
export function comprovanteNaJanela(c: { mes: number; ano: number; soVencimento?: boolean }, agora = new Date()): boolean {
  const j = janelaComprovante(agora);
  return (c.soVencimento ? j.vencimento : j.emissao).some((m) => m.mes === Number(c.mes) && m.ano === Number(c.ano));
}
/** "dos últimos 2 meses: emitida em outubro ou novembro de 2026 (se só tiver o vencimento, vencendo em novembro ou
 *  dezembro de 2026)" — o que o modelo lê no checklist e na nota de "peça uma mais recente". */
export function janelaComprovanteTexto(j: JanelaComprovante): string {
  const em = (ms: MesComprovante[]) => mesesComprovanteTexto(ms).replace(/^de /, 'em ');
  // 26/11: mesma lista para emissão e vencimento — diz uma vez só
  return `emitida ou vencendo ${em(j.emissao)}`;
}

// ---------- mosaico de cobertura dos extratos ----------
// Competência como índice linear (ano*12 + mes-1). Meta: 120 meses CONTÍGUOS contados do último
// mês FECHADO para trás. Critério é COBERTURA (qualquer conjunto de janelas serve, dedup de
// repetidas), não alinhamento de meses.

export function competParaIdx(compet: string): number | null {
  const m = /^(\d{4})-(\d{2})$/.exec((compet ?? '').trim());
  if (!m) return null;
  const ano = Number(m[1]), mes = Number(m[2]);
  if (mes < 1 || mes > 12 || ano < 1990 || ano > 2100) return null;
  return ano * 12 + (mes - 1);
}
export function idxParaRotulo(idx: number): string {
  return `${MESES_PT[idx % 12]} de ${Math.floor(idx / 12)}`;
}
export function idxParaCompet(idx: number): string {
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

/** Último mês FECHADO (SP): o mês anterior ao corrente. */
export function ultimoMesFechadoIdx(agora = new Date()): number {
  const sp = spWallClock(agora);
  return sp.getUTCFullYear() * 12 + sp.getUTCMonth() - 1;
}

export interface Janela { ini: number; fim: number }
export interface Cobertura {
  alvoIni: number; alvoFim: number;
  janelas: Janela[];              // já mescladas/deduplicadas, recortadas ao alvo
  faltando: Janela[];
  completo: boolean;
  mesesCobertos: number;
}

/** Mescla janelas e calcula o que falta dentro de [alvoFim-119, alvoFim]. */
export function calcularCobertura(janelasBrutas: Janela[], alvoFim: number, metaMeses = 120): Cobertura {
  const alvoIni = alvoFim - (metaMeses - 1);
  const validas = janelasBrutas
    .filter((j) => Number.isFinite(j.ini) && Number.isFinite(j.fim) && j.ini <= j.fim)
    .map((j) => ({ ini: Math.max(j.ini, alvoIni), fim: Math.min(j.fim, alvoFim) }))
    .filter((j) => j.ini <= j.fim)
    .sort((a, b) => a.ini - b.ini);
  const mescladas: Janela[] = [];
  for (const j of validas) {
    const ult = mescladas[mescladas.length - 1];
    if (ult && j.ini <= ult.fim + 1) ult.fim = Math.max(ult.fim, j.fim);
    else mescladas.push({ ...j });
  }
  const faltando: Janela[] = [];
  let cursor = alvoIni;
  for (const j of mescladas) {
    if (j.ini > cursor) faltando.push({ ini: cursor, fim: j.ini - 1 });
    cursor = Math.max(cursor, j.fim + 1);
  }
  if (cursor <= alvoFim) faltando.push({ ini: cursor, fim: alvoFim });
  const mesesCobertos = mescladas.reduce((s, j) => s + (j.fim - j.ini + 1), 0);
  return { alvoIni, alvoFim, janelas: mescladas, faltando, completo: faltando.length === 0, mesesCobertos };
}

/** "setembro de 2019 a agosto de 2020" / "março de 2021" — para a mensagem exata do que falta. */
export function formatarFaltas(faltando: Janela[]): string {
  const partes = faltando.map((j) =>
    j.ini === j.fim ? idxParaRotulo(j.ini) : `${idxParaRotulo(j.ini)} a ${idxParaRotulo(j.fim)}`);
  if (partes.length === 0) return '';
  if (partes.length === 1) return partes[0];
  return `${partes.slice(0, -1).join('; ')} e ${partes[partes.length - 1]}`;
}

// ---------- e-mail ----------
const RE_EMAIL = /^[a-z0-9](?:[a-z0-9._%+-]{0,63})@[a-z0-9](?:[a-z0-9.-]{0,253})\.[a-z]{2,24}$/i;

/** E-mail com formato válido? (normaliza espaços e caixa antes de checar) */
export function emailValido(s: string): boolean {
  return RE_EMAIL.test((s ?? '').trim().toLowerCase());
}

/** Acha um e-mail dentro de texto livre (o cliente costuma mandar solto ou no meio da frase). */
export function extrairEmail(texto: string): string | null {
  const m = /[a-z0-9][a-z0-9._%+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,24}/i.exec((texto ?? '').toLowerCase());
  return m && emailValido(m[0]) ? m[0] : null;
}

// ---------- bancos-alvo nos históricos de créditos ----------
const BANCOS_ALVO = ['agibank', 'bmg', 'mercantil', 'crefisa'];
/** Detecta banco-alvo num nome de banco pagador/OP vindo do extrato. */
export function bancoAlvoDe(nome: string): string | null {
  const n = normalizarTexto(nome);
  for (const b of BANCOS_ALVO) if (n.includes(b)) return b;
  return null;
}

// ---------- nome do titular da conta × nome do cliente (dono 26/11) ----------
// "Quando o cliente manda comprovante no nome de OUTRA pessoa, avisar que precisa da identidade dessa pessoa." A leitura da
// foto/PDF já devolve o nome do titular; aqui só se compara, sem rede e sem banco.
const NOME_LIGACAO = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'du']);
const NOME_EMPRESA = /\b(ltda|eireli|s\/?a|sa|me|epp|mei|condominio|condominios|imobiliaria|administradora|empreendimentos|associacao)\b/;

export function palavrasNome(nome: string): string[] {
  return (nome ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((x) => x.length >= 2 && !NOME_LIGACAO.has(x));
}
function distancia1(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, dif = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++dif > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return dif + (a.length - i) + (b.length - j) <= 1;
}
// 1 letra errada só vale para palavras longas (Rodrigues/Rodriguez): em nome curto, 1 letra é OUTRA pessoa (Mario/Maria, Rita/Rito)
const mesmoToken = (a: string, b: string) => a === b || (a.length >= 7 && b.length >= 7 && distancia1(a, b));

export type ConfereNome = 'sim' | 'nao' | 'incerto';
/**
 * O titular da conta é a mesma pessoa do cliente?
 *  · 'incerto' quando falta nome (menos de 2 palavras de um dos lados) ou o titular parece empresa/condomínio — NÃO barra.
 *  · 'sim' quando todas as palavras do nome mais curto aparecem no outro (nome do meio omitido, "da", acento, 1 letra errada
 *    em palavra longa). Nome do meio DIFERENTE nos dois lados (Maria Aparecida × Maria José) é outra pessoa.
 *  · 'nao' nos demais casos — inclusive só o sobrenome em comum (marido, esposa, filho com o mesmo sobrenome).
 * estrito=true (o nome de referência é só o do contato do WhatsApp, que pode ser apelido): só dá 'nao' se NENHUMA palavra bate.
 */
/** 04/12 10:05 (monitor, caso Marcos): a conta de luz veio no nome de "SILVANI PEREIRA DAVID" e o RG da esposa como "SILVANI DA SILVA ANTUNES" —
 *  nomesConferem deu 'nao' (só o primeiro nome em comum), o código pediu o documento "dela" para sempre (etapa pedir_id) enquanto o modelo dizia
 *  "recebi a documentação toda". Validação LEVE (dono): o PRIMEIRO nome igual basta para aceitar o documento do titular — a declaração é do time.
 *  Nome/sobrenome do titular lido pelo modelo pode vir de outro campo da conta. PURO. */
export function primeiroNomeConfere(a: string, b: string): boolean {
  const pa = palavrasNome(a), pb = palavrasNome(b);
  return pa.length > 0 && pb.length > 0 && mesmoToken(pa[0], pb[0]);
}
export function nomesConferem(cliente: string, titular: string, opts: { estrito?: boolean } = {}): ConfereNome {
  const norm = (s: string) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (NOME_EMPRESA.test(norm(titular))) return 'incerto';
  const tc = palavrasNome(cliente), tt = palavrasNome(titular);
  if (tc.length < 2 || tt.length < 2) return 'incerto';
  const curto = tc.length <= tt.length ? tc : tt, longo = tc.length <= tt.length ? tt : tc;
  const usados = new Set<number>();
  let comuns = 0;
  for (const c of curto) {
    const k = longo.findIndex((l, i) => !usados.has(i) && mesmoToken(c, l));
    if (k >= 0) { usados.add(k); comuns++; }
  }
  if (comuns === curto.length) return 'sim';
  if (opts.estrito) return comuns === 0 ? 'nao' : 'incerto';
  return 'nao';
}

// (monitor 03/12 12:40, caso Alexandre) a conta chegou SEM o nome do titular legível ('incerto' = aceita), mas o cliente tinha
// acabado de dizer "só no nome da mãe": virava o comprovante DELE, o documento da mãe nunca era pedido e a sessão pulava para a senha.
// Lê as últimas falas do cliente; devolve quem é o titular dito ("mãe", "marido"…) ou null. "meu nome" / "no meu nome" não contam.
// (monitor 03/12 21:40, caso Sueli) "No meu nome nao tenho, esta nome meu neto" (sem o "do") + legenda "Só n está no nome": nada casava, a conta
// do neto virou o comprovante DELA e a sessão pulou para a senha. A preposição é opcional, e "não está no (meu) nome" vale como "outra pessoa".
const RE_NOME_DE_OUTRO = /\bnome\s+(?:d[aoe]s?\s+)?(?:minha\s+|meu\s+|sua\s+|seu\s+)?(m[ãa]e|pai|marido|esposo|esposa|mulher|filh[oa]|irm[ãa]o?|sogr[oa]|av[óôo]|ti[oa]|genro|nora|net[oa]|companheir[oa]|namorad[oa]|cunhad[oa])\b|\bnome\s+de\s+outra\s+pessoa\b|\b(?:n[ãa]o|n)\s+(?:est[áa]|t[áa])\s+no\s+(?:meu\s+)?nome\b/i;
export function titularDitoPeloCliente(transcript: string | undefined, textos: string[] = [], ultimas = 8): string | null {
  const doCliente = String(transcript ?? '').split('\n').filter((l) => l.startsWith('[cliente]')).map((l) => l.slice(9)).slice(-ultimas);
  for (const t of [...textos].reverse().concat(doCliente.reverse())) {
    const m = RE_NOME_DE_OUTRO.exec(String(t ?? ''));
    if (m) return (m[1] ?? 'outra pessoa').toLowerCase().replace('mae', 'mãe').replace('irma', 'irmã');
  }
  return null;
}
