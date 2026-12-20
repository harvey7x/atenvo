// IRIS — VOZ DINÂMICA (dono 01/11: "eu não queria áudios fixos… a Iris fazer o áudio, falar o nome do cliente,
// expressar"). O texto que a Iris ia escrever vira NOTA DE VOZ: Gemini TTS (a voz DEFINITIVA pt-br-assistant-1 (dono 11/11) e o estilo natural
// dos 22 áudios aprovados) → corte de pausas → Opus → OGG, o formato da nota de voz do WhatsApp. Tudo em memória, sem
// ferramenta externa. Qualquer falha devolve null e o chamador manda o texto de sempre (nunca silêncio).
import { Buffer } from 'node:buffer';
import { ESTILO_UNICO_CLIENTE, VOZ_UNICA, vozDoAgente, type AgenteVoz } from '../_shared/voz_unica.ts';
import OpusScript from 'npm:opusscript@0.1.1';

const API = 'https://generativelanguage.googleapis.com/v1beta';
export const VOZ_IRIS = VOZ_UNICA;   // VOZ ÚNICA (dono 11/11): fonte em _shared/voz_unica.ts — NÃO declarar outra aqui
// o estilo da receita aprovada (iris-audios/receita.json, painel v4): "mais animada" (dono, 02/11: o tom do Carlos em TODOS os áudios)
export const ESTILO_IRIS = ESTILO_UNICO_CLIENTE;
export const VOZ_MIN_CHARS = 8;
export const VOZ_MAX_CHARS = 600;
const TIMEOUT_MS = 25_000;

export class SemCreditoVoz extends Error { constructor() { super('sem_credito'); } }

// ---------------------------------------------------------------- PCM

export interface Pcm { amostras: Int16Array; taxa: number }

function base64ParaBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesParaBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** WAV PCM16 mono (ou PCM cru s16le 24 kHz, que modelos antigos devolviam) → amostras. */
export function lerPcm(bytes: Uint8Array): Pcm | null {
  const ehWav = bytes.length > 44 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
  if (!ehWav) {
    if (bytes.length < 2000) return null;
    const c = bytes.slice(0, bytes.length - (bytes.length % 2));
    return { amostras: new Int16Array(c.buffer, c.byteOffset, c.length / 2), taxa: 24000 };
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 12, taxa = 24000, canais = 1, bits = 16;
  while (p + 8 <= bytes.length) {
    const id = String.fromCharCode(bytes[p], bytes[p + 1], bytes[p + 2], bytes[p + 3]);
    const sz = dv.getUint32(p + 4, true);
    if (id === 'fmt ') { canais = dv.getUint16(p + 10, true); taxa = dv.getUint32(p + 12, true); bits = dv.getUint16(p + 22, true); }
    if (id === 'data') {
      if (canais !== 1 || bits !== 16) return null;
      const fim = Math.min(bytes.length, p + 8 + sz);
      const c = bytes.slice(p + 8, fim - ((fim - p - 8) % 2));
      return { amostras: new Int16Array(c.buffer, c.byteOffset, c.length / 2), taxa };
    }
    p += 8 + sz + (sz % 2);
  }
  return null;
}

/** O corte de pausas da Iris (mesmas regras do enxugar.py dos áudios aprovados): tira o silêncio do começo e do fim e
 *  encurta as pausas longas — é o que tira o "atraso de IA". */
export function enxugarPcm(pcm: Pcm): Pcm {
  const LIMIAR_DB = -42, JANELA_MS = 10, PAUSA_MAX_MS = 260, PAUSA_FICA_MS = 170, BORDA_MS = 40;
  const { amostras, taxa } = pcm;
  const jan = Math.max(1, Math.round(taxa * JANELA_MS / 1000));
  const lim = 32768 * Math.pow(10, LIMIAR_DB / 20);
  const sil: boolean[] = [];
  for (let i = 0; i < amostras.length; i += jan) {
    let s = 0; const n = Math.min(jan, amostras.length - i);
    for (let k = 0; k < n; k++) s += amostras[i + k] * amostras[i + k];
    sil.push(n ? Math.sqrt(s / n) < lim : true);
  }
  const falas = sil.map((s, k) => (s ? -1 : k)).filter((k) => k >= 0);
  if (!falas.length) return pcm;
  const borda = Math.max(1, Math.round(BORDA_MS / JANELA_MS));
  const ini = Math.max(0, falas[0] - borda), fim = Math.min(sil.length, falas[falas.length - 1] + 1 + borda);
  const pausaMax = Math.round(PAUSA_MAX_MS / JANELA_MS), fica = Math.round(PAUSA_FICA_MS / JANELA_MS);
  const manter: number[] = [];
  for (let k = ini; k < fim;) {
    if (sil[k]) {
      let j = k; while (j < fim && sil[j]) j++;
      let run = Array.from({ length: j - k }, (_, x) => k + x);
      if (run.length > pausaMax && k !== ini && j !== fim) { const meio = Math.floor(fica / 2); run = [...run.slice(0, meio), ...run.slice(run.length - (fica - meio))]; }
      manter.push(...run); k = j;
    } else { manter.push(k); k++; }
  }
  const saida = new Int16Array(manter.length * jan);
  let o = 0;
  for (const k of manter) { const parte = amostras.subarray(k * jan, Math.min(amostras.length, (k + 1) * jan)); saida.set(parte, o); o += parte.length; }
  return { amostras: saida.subarray(0, o), taxa };
}

// ---------------------------------------------------------------- Opus em OGG

const TAB_CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let c = i << 24; for (let k = 0; k < 8; k++) c = (c & 0x80000000) ? ((c << 1) ^ 0x04c11db7) : (c << 1); t[i] = c >>> 0; }
  return t;
})();
const crcOgg = (b: Uint8Array): number => { let c = 0; for (const x of b) c = ((c << 8) ^ TAB_CRC[((c >>> 24) ^ x) & 0xff]) >>> 0; return c >>> 0; };

function paginaOgg(serial: number, seq: number, gp: bigint, flag: number, pacotes: Uint8Array[]): Uint8Array {
  const segs: number[] = [];
  for (const pk of pacotes) { let n = pk.length; while (n >= 255) { segs.push(255); n -= 255; } segs.push(n); }
  const corpo = new Uint8Array(pacotes.reduce((s, x) => s + x.length, 0));
  let o = 0; for (const pk of pacotes) { corpo.set(pk, o); o += pk.length; }
  const h = new Uint8Array(27 + segs.length); const v = new DataView(h.buffer);
  h.set([0x4f, 0x67, 0x67, 0x53, 0, flag]); v.setBigUint64(6, gp, true); v.setUint32(14, serial, true); v.setUint32(18, seq, true); v.setUint8(26, segs.length); h.set(segs, 27);
  const full = new Uint8Array(h.length + corpo.length); full.set(h); full.set(corpo, h.length);
  new DataView(full.buffer).setUint32(22, crcOgg(full), true);
  return full;
}

/** PCM 16 bits mono (8/12/16/24/48 kHz) → OGG/Opus mono, ~32 kbps — o formato da nota de voz do WhatsApp. */
export function codificarOggOpus(pcm: Pcm, bitrate = 32000): Uint8Array {
  const { amostras, taxa } = pcm;
  const enc = new OpusScript(taxa as 8000 | 12000 | 16000 | 24000 | 48000, 1, OpusScript.Application.VOIP);
  enc.setBitrate(bitrate);
  const quadro = taxa / 50;   // 20 ms
  const pkts: Uint8Array[] = [];
  for (let i = 0; i < amostras.length; i += quadro) {
    let f = amostras.subarray(i, i + quadro);
    if (f.length < quadro) { const z = new Int16Array(quadro); z.set(f); f = z; }
    pkts.push(new Uint8Array(enc.encode(Buffer.from(f.buffer, f.byteOffset, f.byteLength), quadro)));
  }
  enc.delete();
  const head = new Uint8Array(19); head.set(new TextEncoder().encode('OpusHead')); head[8] = 1; head[9] = 1;
  const hv = new DataView(head.buffer); hv.setUint16(10, 312, true); hv.setUint32(12, taxa, true);
  const vendor = new TextEncoder().encode('Atenvo');
  const tags = new Uint8Array(8 + 4 + vendor.length + 4); tags.set(new TextEncoder().encode('OpusTags'));
  new DataView(tags.buffer).setUint32(8, vendor.length, true); tags.set(vendor, 12);
  const serial = 0x1a15; const paginas: Uint8Array[] = [paginaOgg(serial, 0, 0n, 2, [head]), paginaOgg(serial, 1, 0n, 0, [tags])];
  let seq = 2; const POR_PAG = 40;
  for (let i = 0; i < pkts.length; i += POR_PAG) {
    const lote = pkts.slice(i, i + POR_PAG); const ultimo = i + POR_PAG >= pkts.length;
    const gp = ultimo ? BigInt(Math.ceil(amostras.length * 48000 / taxa)) : BigInt((i + lote.length) * 960);
    paginas.push(paginaOgg(serial, seq++, gp, ultimo ? 4 : 0, lote));
  }
  const total = paginas.reduce((s, x) => s + x.length, 0); const ogg = new Uint8Array(total);
  let q = 0; for (const x of paginas) { ogg.set(x, q); q += x.length; }
  return ogg;
}

// ---------------------------------------------------------------- Gemini TTS

function acharAudio(n: unknown): string | null {
  let achado: string | null = null;
  const anda = (x: unknown): void => {
    if (achado || !x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach(anda); return; }
    const o = x as Record<string, unknown>;
    const mime = String(o.mime_type ?? o.mimeType ?? '');
    if (typeof o.data === 'string' && (o.type === 'audio' || mime.startsWith('audio/'))) achado = o.data;
    for (const v of Object.values(o)) anda(v);
  };
  anda(n);
  return achado;
}

export interface VozGerada { ogg: Uint8Array; b64: string; duracaoS: number }

export interface VozGerada { ogg: Uint8Array; b64: string; duracaoS: number; desvioSt?: number | null; candidatas?: number }

/** Textos a partir deste tamanho geram DUAS candidatas em paralelo e fica a mais expressiva (a voz "de IA" é a plana). */
export const LIMITE_DUAS_CANDIDATAS = 380;   // acima disto: 1 candidata (custo de computação)
export const LIMIAR_DUAS_CANDIDATAS = 100000;   // 03/11 (CUSTO, dono: 200 reais têm de durar uma semana): UMA candidata sempre; a "melhor de duas" saiu

async function gerarUma(texto: string, key: string, modelo: string, fetchFn: typeof fetch, estilo: string = ESTILO_IRIS, voz: string = VOZ_IRIS): Promise<VozGerada | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetchFn(`${API}/interactions`, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        model: modelo,
        input: [{ type: 'user_input', content: [{ type: 'text', text: texto, annotations: [{ type: 'speech_metadata', style: estilo }] }] }],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice: voz }] },
        store: false,
      }),
    });
    const txt = await r.text();
    if ((r.status === 402 || r.status === 429) && /credit|prepayment|depleted/i.test(txt)) throw new SemCreditoVoz();
    if (!r.ok) return null;
    const b64 = acharAudio(JSON.parse(txt));
    if (!b64) return null;
    const pcm = lerPcm(base64ParaBytes(b64));
    if (!pcm || pcm.amostras.length < pcm.taxa) return null;   // menos de 1 s: áudio estranho
    const enx = enxugarPcm(pcm);
    const duracaoS = Math.round((enx.amostras.length / enx.taxa) * 10) / 10;
    if (duracaoS < 1 || duracaoS > 60) return null;
    const ogg = codificarOggOpus(enx);
    return { ogg, b64: bytesParaBase64(ogg), duracaoS, desvioSt: expressividade(enx)?.desvioSt ?? null };
  } catch (e) {
    if (e instanceof SemCreditoVoz) throw e;
    return null;
  } finally { clearTimeout(t); }
}

/** Fala o texto com a voz da Iris. null = não deu. Crédito esgotado lança SemCreditoVoz. */
export async function falarIris(textoBruto: string, opts: { apiKey?: string; modelo?: string; fetchFn?: typeof fetch; agente?: AgenteVoz } = {}): Promise<VozGerada | null> {
  const texto = (textoBruto ?? '').replace(/\s+/g, ' ').trim();
  if (texto.length < VOZ_MIN_CHARS || texto.length > VOZ_MAX_CHARS) return null;
  const key = opts.apiKey ?? Deno.env.get('GEMINI_API_KEY');
  if (!key) return null;
  const modelo = opts.modelo ?? (Deno.env.get('IRIS_VOZ_MODELO') || 'gemini-3.8-flash-tts');
  const f = opts.fetchFn ?? fetch;
  // 03/11: texto LONGO (≥ 380) gera UMA candidata — duas em paralelo estouravam o limite de computação da função (WORKER_RESOURCE_LIMIT, 546):
  // as propostas de ~600 caracteres falhavam sempre (190 falhas de voz em 3 h, 61 clientes passados à equipe).
  const n = texto.length >= LIMIAR_DUAS_CANDIDATAS && texto.length < LIMITE_DUAS_CANDIDATAS ? 2 : 1;   // (custo: 2 só entre 220 e 380)
  // 28/11: a voz e o tom do AGENTE (Iris, Henrique, Helena) — sempre das constantes de _shared/voz_unica.ts
  const va = vozDoAgente(opts.agente);
  const res = await Promise.allSettled(Array.from({ length: n }, () => gerarUma(texto, key, modelo, f, va.estilo, va.voz)));
  const boas: VozGerada[] = [];
  for (const r of res) {
    if (r.status === 'rejected') { if (r.reason instanceof SemCreditoVoz && !boas.length && res.every((x) => x.status === 'rejected')) throw r.reason; continue; }
    if (r.value) boas.push(r.value);
  }
  if (!boas.length) return null;
  boas.sort((a, b) => (b.desvioSt ?? -1) - (a.desvioSt ?? -1));
  return { ...boas[0], candidatas: boas.length };
}

// ---------------------------------------------------------------- expressividade (a voz "de IA" × a voz com emoção)
// Dono 01/11: "às vezes fica com voz de IA, outras vezes fala perfeitamente, com emoção". O TTS varia de uma geração para
// outra. Medimos a VARIAÇÃO DE ALTURA (desvio do tom, em semitons, nos trechos falados): voz monótona = desvio baixo.
// Autocorrelação simples sobre quadros de 40 ms. Devolve null se não achou fala suficiente.
export function expressividade(pcm: Pcm): { desvioSt: number; falados: number } | null {
  const { amostras, taxa } = pcm;
  const q = Math.round(taxa * 0.04), passo = Math.round(taxa * 0.02);
  const minLag = Math.round(taxa / 400), maxLag = Math.round(taxa / 70);
  const st: number[] = [];
  for (let i = 0; i + q + maxLag < amostras.length; i += passo) {
    let e = 0; for (let k = 0; k < q; k++) e += amostras[i + k] * amostras[i + k];
    const rms = Math.sqrt(e / q);
    if (rms < 600) continue;                       // silêncio/respiro
    let melhor = 0, lagM = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let c = 0, e2 = 0;
      for (let k = 0; k < q; k++) { c += amostras[i + k] * amostras[i + k + lag]; e2 += amostras[i + k + lag] * amostras[i + k + lag]; }
      const r = c / Math.sqrt(e * e2 + 1);
      if (r > melhor) { melhor = r; lagM = lag; }
    }
    if (melhor > 0.5 && lagM > 0) st.push(12 * Math.log2((taxa / lagM) / 100));
  }
  if (st.length < 25) return null;
  const med = st.reduce((s, x) => s + x, 0) / st.length;
  const desvio = Math.sqrt(st.reduce((s, x) => s + (x - med) * (x - med), 0) / st.length);
  return { desvioSt: Math.round(desvio * 100) / 100, falados: st.length };
}
