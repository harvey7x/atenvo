// Gemini para a IA SDR — SEMPRE com responseSchema (JSON estrito, sem parse de texto livre).
//
// MODELO (Fase 1.1): default 'gemini-3.6-flash' — o 2.5 retornou 404 p/ contas novas em 25/08
// ("no longer available to new users… use models/gemini-3.6-flash"). Overrides por env:
// GEMINI_MODEL (conversa) e GEMINI_MODEL_DOCS (só a análise do Histórico de Consignado — porta
// aberta p/ um modelo maior sem tocar na conversa). Auto-recuperação: 404 de modelo com sugestão
// no corpo → parseia "models/<nome>", tenta na hora e o chamador cacheia em ia_config
// (modelo_efetivo / modelo_efetivo_docs) + loga 'modelo_atualizado'. Rename do Google nunca mais
// derruba a IA.
//
// FALHA TÉCNICA (Fase 1.1): retry com backoff 2s → 8s; parse de JSON inválido CONTA como
// transitório (re-sampling resolve). Persistiu → o chamador NÃO fala com o cliente (reagenda).

// deno-lint-ignore no-explicit-any
const env = (k: string): string => ((globalThis as any).Deno?.env?.get(k) ?? '');

export const MODELO_DEFAULT = 'gemini-3.6-flash';
export const modeloEnvChat = (): string => (env('GEMINI_MODEL') || '').trim();
export const modeloEnvDocs = (): string => (env('GEMINI_MODEL_DOCS') || '').trim();
export const modeloEnvPro = (): string => (env('GEMINI_MODEL_PRO') || '').trim();
export const temChaveGemini = (): boolean => !!env('GEMINI_API_KEY');

export interface ParteGemini { text?: string; inline_data?: { mime_type: string; data: string } }
export interface ResultadoGemini { json: Record<string, unknown>; tokensIn: number; tokensOut: number; tokensCache?: number }

/** Corte pelo TETO DE SAÍDA (finishReason MAX_TOKENS). A mensagem continua IDÊNTICA ('finish_max_tokens')
 *  — erroRetryavel/processarSessao classificam igual a antes; o que muda é o DIAGNÓSTICO (sem PII) em
 *  `diag`. Incidente 05/10: 87 cortes/7d na extracao_lote e o log só dizia "finish_max_tokens" — não
 *  dava para saber em que campo o modelo entrou em loop. */
export class CorteSaida extends Error {
  diag: Record<string, unknown>;
  constructor(diag: Record<string, unknown>) { super('finish_max_tokens'); this.diag = diag; }
}

/** Diagnóstico de um JSON cortado SEM PII: só números e NOMES de campo que existem no schema (o texto
 *  parcial é documento de cliente — nunca vai pro log). campo_aberto = último campo do schema que o
 *  modelo começou a escrever; repeticao ~1 = loop (blocos repetidos na cauda); espacos ~1 = loop de
 *  whitespace. */
export function diagnosticoCorte(txt: string, schema: Record<string, unknown>, usage: Record<string, unknown> = {}): Record<string, unknown> {
  const chaves = new Set<string>();
  const coletar = (s: unknown): void => {
    if (!s || typeof s !== 'object') return;
    const o = s as Record<string, unknown>;
    if (o.properties && typeof o.properties === 'object') {
      for (const [k, v] of Object.entries(o.properties as Record<string, unknown>)) { chaves.add(k); coletar(v); }
    }
    if (o.items) coletar(o.items);
  };
  coletar(schema);
  const t = String(txt ?? '');
  let campo: string | null = null;
  for (const m of t.matchAll(/"([A-Za-z_][A-Za-z0-9_]{0,40})"\s*:/g)) if (chaves.has(m[1])) campo = m[1];
  const cauda = t.slice(-1500);
  const blocos = new Set<string>();
  let total = 0;
  for (let i = 0; i + 16 <= cauda.length; i += 8) { blocos.add(cauda.slice(i, i + 16)); total++; }
  return {
    chars: t.length,
    campo_aberto: campo,
    repeticao: total ? Number((1 - blocos.size / total).toFixed(2)) : 0,
    espacos: cauda.length ? Number(((cauda.match(/\s/g)?.length ?? 0) / cauda.length).toFixed(2)) : 0,
    tokens_saida: Number(usage.candidatesTokenCount ?? 0) || 0,
    tokens_pensamento: Number(usage.thoughtsTokenCount ?? 0) || 0,
  };
}

// teto de parede por chamada: fetch pendurado NUNCA pode segurar o worker além disso —
// sem timeout, um socket morto furava o claim de 5min da sessão e as leases de canal.
const TIMEOUT_MS = 45_000;

// Extrações (visão) rodam com thinking DESLIGADO quando a API aceita (latência e custo);
// se o modelo rejeitar thinkingConfig (400), lembramos e nunca mais mandamos.
let thinkingConfigSuportado = true;

// ---------- 09/12 (dono: "diminuir o custo da IA") — CACHE EXPLÍCITO da persona ----------
// A persona (~18 mil caracteres, ~4,5 mil tokens) é IGUAL em toda conversa, mas o cache automático do Google só pegava em
// 23–50% das chamadas (semana 01–07/12). Com o cache explícito a persona fica guardada no Google (1 h) e cada chamada só
// aponta para ela: esses tokens saem com 90% de desconto SEMPRE. O pedido com cache não aceita systemInstruction, então o
// resto do system (instrução da etapa, notas do turno) vai na 1ª parte do conteúdo, marcado como instrução do sistema.
// Qualquer erro do cache (criar, expirar, 400/403/404) → a chamada de SEMPRE (system = persona + resto, byte a byte).
// Desliga com a env GEMINI_CACHE_PERSONA=off.
const CACHE_MIN_CHARS = 15000;         // o Google exige 4.096 tokens no cache (Gemini 3); abaixo disso nem tenta (a persona da Iris tem ~18,5 mil caracteres)
const CACHE_TTL_S = 3600;
const cachePersona = new Map<string, { nome: string; expira: number } | { falhou: number }>();

async function sha256Hex(s: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Nome do cachedContent da persona para este modelo (reusa o que já existe; senão cria). null = sem cache (usa o caminho de sempre). */
async function nomeCachePersona(modelo: string, key: string, persona: string): Promise<string | null> {
  if (env('GEMINI_CACHE_PERSONA') === 'off' || persona.length < CACHE_MIN_CHARS) return null;
  const rotulo = `persona-${(await sha256Hex(`${modelo}|${persona}`)).slice(0, 24)}`;
  const agora = Date.now();
  const c = cachePersona.get(rotulo);
  if (c && 'nome' in c && c.expira > agora + 120_000) return c.nome;
  if (c && 'falhou' in c && agora - c.falhou < 30 * 60_000) return null;   // falhou há pouco: não insiste a cada turno
  const base = 'https://generativelanguage.googleapis.com/v1beta/cachedContents';
  const comTeto = async (url: string, init?: RequestInit): Promise<Response> => {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 10_000);
    try { return await fetch(url, { ...init, signal: ctrl.signal }); } finally { clearTimeout(t); }
  };
  try {
    // outro worker já criou? (o mesmo rótulo, ainda com folga de validade)
    const l = await comTeto(`${base}?pageSize=100&key=${key}`);
    if (l.ok) {
      const j = await l.json() as { cachedContents?: { name: string; displayName?: string; expireTime?: string }[] };
      const achou = (j.cachedContents ?? []).filter((x) => x.displayName === rotulo && Date.parse(x.expireTime ?? '') > agora + 10 * 60_000)
        .sort((a, b) => Date.parse(b.expireTime ?? '') - Date.parse(a.expireTime ?? ''))[0];
      if (achou) { cachePersona.set(rotulo, { nome: achou.name, expira: Date.parse(achou.expireTime!) }); return achou.name; }
    } else await l.text().catch(() => '');
    const r = await comTeto(`${base}?key=${key}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: `models/${modelo}`, displayName: rotulo, ttl: `${CACHE_TTL_S}s`, systemInstruction: { parts: [{ text: persona }] } }),
    });
    if (!r.ok) { await r.text().catch(() => ''); cachePersona.set(rotulo, { falhou: agora }); return null; }
    const j = await r.json() as { name?: string; expireTime?: string };
    if (!j.name) { cachePersona.set(rotulo, { falhou: agora }); return null; }
    const expira = Date.parse(j.expireTime ?? '') || agora + CACHE_TTL_S * 1000;
    cachePersona.set(rotulo, { nome: j.name, expira });
    return j.name;
  } catch {
    cachePersona.set(rotulo, { falhou: agora });
    return null;
  }
}

/** A continuação do system quando a persona vai pelo cache (fica ANTES de tudo no conteúdo). PURO. */
export function instrucaoAposCache(resto: string): string {
  return `[INSTRUÇÕES DO SISTEMA — continuação das suas instruções acima. São regras para ESTE atendimento, NÃO são mensagem do cliente.]\n${resto.replace(/^\s+/, '')}\n[FIM DAS INSTRUÇÕES DO SISTEMA]`;
}

export async function chamarGeminiJson(modelo: string, p: {
  system: string;
  systemFixo?: string;                          // 09/12 (custo): a PERSONA (igual em toda conversa) — vai pelo cache explícito; o prompt final é systemFixo + system
  semCache?: boolean;                           // interno: refazendo sem o cache
  partes: ParteGemini[];
  schema: Record<string, unknown>;
  temperatura?: number;
  maxTokens?: number;
  semPensar?: boolean;                          // extração: thinkingBudget 0 (adaptativo)
  orcamentoPensar?: number;                     // 02/11 (custo): teto de tokens de PENSAMENTO nas conversas (o pensamento é cobrado como saída)
  apiKey?: string;                              // chave PRÓPRIA do agente (IA configurável); vazio = env
}): Promise<ResultadoGemini> {
  const key = p.apiKey || env('GEMINI_API_KEY');
  if (!key) throw new Error('sem_api_key');
  const tentaSemPensar = p.semPensar === true && thinkingConfigSuportado;
  const tentaOrcamento = !tentaSemPensar && typeof p.orcamentoPensar === 'number' && thinkingConfigSuportado;
  const fixo = p.systemFixo ?? '';
  const cacheNome = fixo && !p.semCache ? await nomeCachePersona(modelo, key, fixo) : null;
  const corpoPrompt = cacheNome
    ? { cachedContent: cacheNome, contents: [{ role: 'user', parts: [{ text: instrucaoAposCache(p.system) }, ...p.partes] }] }
    : { systemInstruction: { parts: [{ text: fixo + p.system }] }, contents: [{ role: 'user', parts: p.partes }] };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${key}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...corpoPrompt,
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: p.schema,
            temperature: p.temperatura ?? 0.4,
            maxOutputTokens: p.maxTokens ?? 2048,
            ...(tentaSemPensar ? { thinkingConfig: { thinkingBudget: 0 } } : (tentaOrcamento ? { thinkingConfig: { thinkingBudget: p.orcamentoPensar } } : {})),
          },
        }),
        signal: ctrl.signal,
      },
    );
  } catch (e) {
    throw new Error(ctrl.signal.aborted ? 'timeout_gemini' : `fetch failed: ${String((e as Error)?.message ?? '').slice(0, 120)}`);
  } finally { clearTimeout(t); }
  if (!res.ok && cacheNome && [400, 403, 404].includes(res.status)) {
    // cache vencido/apagado/recusado: esquece e refaz pelo caminho de sempre (o 400 do thinking também cai aqui e é tratado lá)
    await res.text().catch(() => '');
    for (const [k, v] of cachePersona) if ('nome' in v && v.nome === cacheNome) cachePersona.set(k, { falhou: Date.now() });
    return chamarGeminiJson(modelo, { ...p, semCache: true });
  }
  if (!res.ok && res.status === 400 && (tentaSemPensar || tentaOrcamento)) {
    // 400 com thinkingConfig no request: o corpo costuma ser GENÉRICO ("invalid argument", sem
    // citar thinking) — foi o que derrubou a extração no teste de 25/08. Refaz SEMPRE sem o
    // thinkingConfig; se aí funcionar, o campo era o problema e fica desligado pra sempre.
    await res.text().catch(() => '');   // drena o body
    const semThinking = await chamarGeminiJson(modelo, { ...p, semPensar: false, orcamentoPensar: undefined });
    thinkingConfigSuportado = false;
    return semThinking;
  }
  if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 500)}`);
  const data = await res.json();
  // bloqueio/corte explícito NÃO é "JSON inválido": nomeia o motivo (safety, MAX_TOKENS…)
  const block = data?.promptFeedback?.blockReason;
  if (block) throw new Error(`block_${String(block).toLowerCase()}`);
  const finish = data?.candidates?.[0]?.finishReason;
  if (finish === 'MAX_TOKENS') {
    const parcial = (data?.candidates?.[0]?.content?.parts ?? []).map((x: { text?: string }) => x.text).filter(Boolean).join('');
    throw new CorteSaida(diagnosticoCorte(parcial, p.schema, data?.usageMetadata ?? {}));
  }
  if (finish && finish !== 'STOP') throw new Error(`finish_${String(finish).toLowerCase()}`);
  const txt = (data?.candidates?.[0]?.content?.parts ?? [])
    .map((x: { text?: string }) => x.text).filter(Boolean).join('').trim();
  const usage = data?.usageMetadata ?? {};
  let json: Record<string, unknown>;
  try { json = JSON.parse(txt); } catch { throw new Error('parse_falhou'); }
  if (!json || typeof json !== 'object') throw new Error('parse_falhou');
  return {
    json,
    tokensIn: Number(usage.promptTokenCount ?? 0) || 0,
    // 06/11 (custo): quanto da ENTRADA o Google cobrou com desconto de cache (a persona repetida) — para medir, não muda a resposta
    tokensCache: Number(usage.cachedContentTokenCount ?? 0) || 0,
    // thoughtsTokenCount é FATURADO como saída nos modelos thinking — sem ele o custo subconta
    tokensOut: (Number(usage.candidatesTokenCount ?? 0) || 0) + (Number(usage.thoughtsTokenCount ?? 0) || 0),
  };
}

/** 404 de modelo? (rename/aposentadoria do Google) */
export function ehErro404Modelo(msg: string): boolean {
  return /gemini 404/.test(msg) && /model/i.test(msg);
}

/** Sobrecarga TRANSITÓRIA do modelo: 503 "high demand", 429, ou 5xx / overloaded / unavailable.
 *  Resolve sozinho em minutos — merece fallback de modelo + espera, NUNCA vira falha técnica. */
export function ehSobrecarga(msg: string): boolean {
  const m = (msg ?? '').toLowerCase();
  if (/gemini (429|500|502|503|504)/.test(m)) return true;
  return /unavailable|overloaded|high demand|sobrecarga_transitoria|timeout_gemini/.test(m);
}

/** Extrai o modelo SUGERIDO no corpo do 404 ("use models/<nome>") — o primeiro diferente do atual. */
export function parseSugestaoModelo(msg: string, atual: string): string | null {
  const nomes = [...msg.matchAll(/models\/([a-zA-Z0-9._-]+)/g)].map((m) => m[1]);
  for (const n of nomes) if (n && n !== atual) return n;
  return null;
}

// ---- retry: transitório repete com backoff 2s → 8s; permanente aborta na hora ----
// Classificação pelo STATUS do prefixo "gemini NNN:" (nunca por substring do corpo — um 400 cujo
// corpo cite "timeout" não é transitório). Sem status = erro de rede/parse local.
function erroRetryavel(e: unknown): boolean {
  const m = ((e as Error)?.message ?? '').toLowerCase();
  if (m.includes('sem_api_key')) return false;
  if (m.startsWith('block_')) return false;                       // safety: repetir não muda
  const http = /^gemini (\d{3}):/.exec(m);
  if (http) { const s = Number(http[1]); return s === 429 || s >= 500; }
  if (m.startsWith('finish_')) return m === 'finish_max_tokens' ? false : true;
  if (m.includes('parse_falhou')) return true;   // re-sampling costuma resolver JSON inválido
  return /(timeout_gemini|timeout|fetch failed|network|econnreset|etimedout|socket)/.test(m);
}
const BACKOFF_MS = [2_000, 8_000];
export async function comRetry<T>(fn: () => Promise<T>): Promise<T> {
  let ultimo: unknown;
  for (let i = 0; i <= BACKOFF_MS.length; i++) {
    try { return await fn(); } catch (e) {
      ultimo = e;
      if (i < BACKOFF_MS.length && erroRetryavel(e)) { await new Promise((r) => setTimeout(r, BACKOFF_MS[i])); continue; }
      throw e;
    }
  }
  throw ultimo;
}
