// voz-amostras — ferramenta INTERNA de amostras de voz (dono 31/10/2026: "tem como deixar ela com sotaque e mais
// humanizada"; depois "vamos definir a 5": a voz do atendimento é a Gacrux). NÃO é usada pela tela e nada vai para
// cliente: só a service key chama (o amostras.sh do Matheus), para ouvir e decidir. Sem Deno.env e sem rede aqui:
// o index.ts injeta o fetch do Google, o Storage e a confirmação da service_role (os testes injetam falsos).
//
// Contrato — POST JSON com a service key DE VERDADE no bearer (qualquer outro token → 401 {erro:'nao_autenticado'}):
//   · {acao:'gerar', texto (8–600), voz? (padrão Gacrux; voz pronta, da biblioteca ou voice_... desenhada),
//      estilo? (inglês, até 500; padrão ESTILO_ATENDIMENTO)} → {url (assinada, 10 min), voz, cache}. O WAV fica no
//      bucket PRIVADO bom-dia-voz em amostras/<dia>/<sha>.wav — cache por modelo+voz+estilo+texto.
//   · PLANO B {acao:'listar_vozes', idioma? (padrão pt-BR), filtro?} → {idioma, filtro, total, do_sul, vozes}: a
//      biblioteca estendida com sotaque/região/gênero/descrição (o que a API devolver), as do Sul primeiro.
//   · PLANO B {acao:'desenhar_voz', descricao (pt ou en), nome?, idioma?} → {id, voz, nome, reaproveitada, expira,
//      url (prévia)}: Voice design; o id (voice_...) vai no `voz` do 'gerar'. Mesmo nome = a mesma voz (não cria outra).
// Teto: 60 pedidos NOVOS ao Google por dia NO TOTAL (fala + Voice design), pelas VAGAS do dia em amostras/<dia>/ (ver
// "teto do dia" abaixo); o cache e a busca de voz já desenhada não gastam vaga. O crédito do Gemini é o mesmo da IA
// de vendas (ia-sdr): um laço aqui — em série OU em paralelo — não pode esvaziar a IA que atende cliente.
// Erros {erro, ...}: 400 pedido_invalido · 401 nao_autenticado · 405 metodo · 429 limite_dia · 503 sem_credito ·
// 503 ocupado (pedidos demais ao mesmo tempo) · 501 indisponivel {como} · 502 google {status, detalhe} (resumido,
// NUNCA com a chave) · 500 interno.
//
// Formatos da Gemini API conferidos na doc oficial em 31/10/2026 (ai.google.dev/gemini-api/docs/speech-generation,
// ai.google.dev/gemini-api/docs/voice-design e ai.google.dev/api/voices):
//   · fala: POST /v1beta/interactions — o MESMO pedido do bom-dia-voz (model, input[].content[] text + annotations
//     speech_metadata.style, response_format audio, generation_config.speech_config [{voice}]); o áudio volta em
//     steps[].content[] {type:'audio', data} (WAV 24 kHz mono 16 bits). `voice` aceita voz pronta, da biblioteca
//     estendida ou um id voice_...;
//   · a doc pede o `style` para emoção/ritmo/pausas do turno e NÃO recomenda sotaque permanente nele (indica uma voz
//     regional da biblioteca ou o Voice design) — a amostra com sotaque no estilo é só para o dono comparar;
//   · biblioteca: GET /v1beta/voices?language_code&type&search&page_size (até 1000)&page_token → {voices,
//     next_page_token};
//   · Voice design: POST /v1beta/voices {voice:{type:'prompted', display_name, model, prompted:{input,
//     language_code}}, store:true} → Voice {id:'voice_...', sample_audio:{mime_type, data}, expire_time}; até 200
//     vozes guardadas por projeto, validade de 1 ano (renova no uso).
import { decodeBase64 } from 'jsr:@std/encoding@1/base64';
import { encodeHex } from 'jsr:@std/encoding@1/hex';

// ------------------------------------------------------------------ constantes

export const API = 'https://generativelanguage.googleapis.com/v1beta';
export const BUCKET = 'bom-dia-voz';
/** o MESMO motor do bom dia (o index.ts passa BOM_DIA_MODELO, se o secret existir) */
export const MODELO_PADRAO = 'gemini-3.8-flash-tts';
/** dono 31/10: "vamos definir a 5" */
export const VOZ_PADRAO = 'Gacrux';
/** em inglês e SEM idade/gênero/sotaque — isso é da voz (doc do Gemini) */
export const ESTILO_ATENDIMENTO = 'calm, warm and patient customer-service attendant talking to an elderly client on '
  + 'WhatsApp; smiling, unhurried pace, natural pauses, reassuring; never salesy; conversational Brazilian Portuguese delivery';
export const TETO_DIA = 150; // 31/10: 60 → 150 para os áudios fixos da Iris (cada um ~R$ 0,03); vaga-00 … vaga-149
/** vagas já tomadas por outros pedidos simultâneos antes de desistir (503 ocupado) — limita as idas ao Storage */
export const MAX_DISPUTAS = 10;
export const MAX_TEXTO = 600;
export const MAX_ESTILO = 500;
export const VALIDADE_URL_S = 600;

/** as 30 vozes prontas do Gemini (doc 31/10) — só para acertar maiúsculas ('gacrux' → 'Gacrux') */
export const VOZES_PRONTAS = [
  'Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Aoede', 'Callirrhoe', 'Autonoe', 'Enceladus',
  'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar', 'Alnilam',
  'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
];
const PRONTAS = new Map(VOZES_PRONTAS.map((v) => [v.toLowerCase(), v]));

export const COMO_LISTAR = 'A biblioteca estendida de vozes da Gemini API é GET /v1beta/voices (filtros language_code, '
  + 'region_code, accent, gender, search; ai.google.dev/api/voices) e também aparece no Google AI Studio. Esta chave '
  + '(GEMINI_API_KEY) recebeu 404 do endpoint: confira no AI Studio se o projeto dela já tem a biblioteca.';
export const COMO_DESENHAR = 'O Voice design da Gemini API é POST /v1beta/voices com voice.type "prompted" e store true '
  + '(ai.google.dev/gemini-api/docs/voice-design); também dá para desenhar no Google AI Studio e usar aqui o id voice_... '
  + 'no campo voz do "gerar". Esta chave (GEMINI_API_KEY) recebeu 404 do endpoint: confira no AI Studio se o projeto '
  + 'dela já tem o Voice design.';

// ------------------------------------------------------------------ autenticação (S2, o padrão do assistente)
// Só a service key DE VERDADE: (1) IGUAL à SUPABASE_SERVICE_ROLE_KEY do ambiente, em tempo constante; ou (2) um JWT
// com role service_role que o PRÓPRIO banco aceita como service_role — lê bom_dia_gestores, que só a service_role lê
// (RLS ligada, sem policy, revoke de anon/authenticated; migration 20261030210000). Neste projeto a chave do ambiente
// NÃO é a mesma string da service_role legada que o CLI devolve (visto no bom-dia-voz em 30/10), por isso o 2. Nunca
// SÓ pelo `role` do payload: sem conferir a assinatura, um token forjado passaria. verify_jwt = true no config.toml.

/** O token do cabeçalho Authorization, sem o "Bearer ". */
export function bearerDe(req: Request): string {
  return (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
}

/** O bearer é a PRÓPRIA service key do ambiente? Tempo constante (SHA-256 dos dois lados: nem o tamanho vaza). */
export async function chaveIgual(bearer: string, chave: string): Promise<boolean> {
  if (!bearer || !chave) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(bearer)),
    crypto.subtle.digest('SHA-256', enc.encode(chave)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let dif = 0;
  for (let i = 0; i < x.length; i++) dif |= x[i] ^ y[i];
  return dif === 0;
}

/** O `role` do payload de um JWT — SEM conferir a assinatura: só decide se vale perguntar ao banco. */
export function papelDoJwt(token: string): string | null {
  const parte = token.split('.')[1];
  if (!parte) return null;
  try {
    const json = atob(parte.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(parte.length / 4) * 4, '='));
    const role = (JSON.parse(json) as { role?: unknown }).role;
    return typeof role === 'string' ? role : null;
  } catch {
    return null;
  }
}

/** Pergunta ao PostgREST do projeto se o token lê bom_dia_gestores (só a service_role lê). */
export function criarConfirmacao(
  supabaseUrl: string,
  f: (url: string, init: RequestInit) => Promise<Response>,
  timeoutMs = 5000,
): (token: string) => Promise<boolean> {
  return async (token) => {
    if (!supabaseUrl || !token) return false;
    const r = await f(`${supabaseUrl}/rest/v1/bom_dia_gestores?select=organizacao_id&limit=1`, {
      headers: { apikey: token, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    await r.body?.cancel();
    return r.ok;
  };
}

/** Caminho 1 (chave igual) ou caminho 2 (JWT service_role confirmado pelo banco). Falha da confirmação = não. */
export async function ehServico(req: Request, d: {
  chave: string;
  confirmar?: (token: string) => Promise<boolean>;
}): Promise<boolean> {
  const bearer = bearerDe(req);
  if (await chaveIgual(bearer, d.chave)) return true;
  if (papelDoJwt(bearer) !== 'service_role' || !d.confirmar) return false;
  return await d.confirmar(bearer).catch(() => false);
}

// ------------------------------------------------------------------ validação

export type Pedido =
  | { acao: 'gerar'; texto: string; voz: string; estilo: string }
  | { acao: 'listar_vozes'; idioma: string; filtro: string | null }
  | { acao: 'desenhar_voz'; descricao: string; nome: string | null; idioma: string };

export type Validacao = { ok: true; pedido: Pedido } | { ok: false; detalhe: string };

/** voz pronta ('Gacrux'), da biblioteca ou desenhada ('voice_abc123') — só a forma; quem confere é o Google */
const VOZ_OK = /^[\p{L}\p{N}][\p{L}\p{N} ._\/-]{0,127}$/u;
const IDIOMA_OK = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/;

/** campo de texto: ausente/null → '' · não-texto → null (inválido) · espaços colapsados */
function campoTexto(v: unknown): string | null {
  if (v === undefined || v === null) return '';
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : null;
}

export const normalizarVoz = (v: string): string => PRONTAS.get(v.toLowerCase()) ?? v;

export function validarPedido(corpo: unknown): Validacao {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return { ok: false, detalhe: 'corpo JSON esperado' };
  const c = corpo as Record<string, unknown>;
  const falha = (detalhe: string): Validacao => ({ ok: false, detalhe });
  const idioma = campoTexto(c.idioma);
  const idiomaOk = idioma !== null && (!idioma || IDIOMA_OK.test(idioma));
  switch (c.acao) {
    case 'gerar': {
      const texto = campoTexto(c.texto);
      if (!texto || texto.length < 8 || texto.length > MAX_TEXTO) return falha(`texto: de 8 a ${MAX_TEXTO} caracteres`);
      const voz = campoTexto(c.voz);
      if (voz === null || (voz && !VOZ_OK.test(voz))) return falha('voz: nome de voz pronta, da biblioteca ou voice_...');
      const estilo = campoTexto(c.estilo);
      if (estilo === null || estilo.length > MAX_ESTILO) return falha(`estilo: texto em inglês até ${MAX_ESTILO} caracteres`);
      return {
        ok: true,
        pedido: { acao: 'gerar', texto, voz: normalizarVoz(voz || VOZ_PADRAO), estilo: estilo || ESTILO_ATENDIMENTO },
      };
    }
    case 'listar_vozes': {
      if (!idiomaOk) return falha('idioma: código BCP-47, ex.: pt-BR');
      const filtro = campoTexto(c.filtro);
      if (filtro === null || filtro.length > 100) return falha('filtro: texto até 100 caracteres');
      return { ok: true, pedido: { acao: 'listar_vozes', idioma: idioma || 'pt-BR', filtro: filtro || null } };
    }
    case 'desenhar_voz': {
      const descricao = campoTexto(c.descricao);
      if (!descricao || descricao.length < 10 || descricao.length > 1000) return falha('descricao: de 10 a 1000 caracteres');
      const nome = campoTexto(c.nome);
      if (nome === null || nome.length > 60 || (nome && !VOZ_OK.test(nome))) {
        return falha('nome: até 60 caracteres (letras, números, espaço, ponto, _, - e /)');
      }
      if (!idiomaOk) return falha('idioma: código BCP-47, ex.: pt-BR');
      return { ok: true, pedido: { acao: 'desenhar_voz', descricao, nome: nome || null, idioma: idioma || 'pt-BR' } };
    }
    default:
      return falha("acao: 'gerar', 'listar_vozes' ou 'desenhar_voz'");
  }
}

// ------------------------------------------------------------------ pedidos ao Google

/** o pedido de fala — o MESMO formato do bom-dia-voz (Interactions API) */
export function corpoFala(modelo: string, texto: string, voz: string, estilo: string) {
  return {
    model: modelo,
    input: [{
      type: 'user_input',
      content: [{ type: 'text', text: texto, annotations: [{ type: 'speech_metadata', style: estilo }] }],
    }],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice: voz }] },
    store: false,
  };
}

export function urlVozes(o: {
  idioma?: string;
  tipo?: string;
  busca?: string | null;
  pagina?: string | null;
  tamanho?: number;
}): string {
  const q = new URLSearchParams();
  if (o.idioma) q.set('language_code', o.idioma);
  if (o.tipo) q.set('type', o.tipo);
  if (o.busca) q.set('search', o.busca);
  q.set('page_size', String(o.tamanho ?? 1000));
  if (o.pagina) q.set('page_token', o.pagina);
  return `${API}/voices?${q}`;
}

/** Voice design: voz "prompted" guardada no projeto (store true é obrigatório para prompted) */
// A API recusa language_code dentro de prompted (400 "Unknown parameter 'language_code' at 'voice.prompted'", testado ao
// vivo 31/10): o idioma e o sotaque vão na própria descrição.
export function corpoDesenho(modelo: string, descricao: string, nome: string, _idioma: string) {
  return {
    voice: { type: 'prompted', display_name: nome, model: modelo, prompted: { input: descricao } },
    store: true,
  };
}

// ------------------------------------------------------------------ áudio

/** o áudio vem em steps[].content[] {type:'audio', data}; a busca é genérica (pega o ÚLTIMO) para não quebrar se o
    envelope mudar de lugar — e serve também para o sample_audio {mime_type, data} do Voice design */
export function acharAudio(j: unknown): string | null {
  let achado: string | null = null;
  const anda = (n: unknown): void => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) {
      n.forEach(anda);
      return;
    }
    const o = n as Record<string, unknown>;
    const mime = String(o.mime_type ?? o.mimeType ?? '');
    if (typeof o.data === 'string' && (o.type === 'audio' || mime.startsWith('audio/'))) achado = o.data;
    for (const v of Object.values(o)) anda(v);
  };
  anda(j);
  return achado;
}

export const ehWav = (b: Uint8Array): boolean =>
  b.length > 44 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46; // "RIFF"

/** PCM cru (s16le 24 kHz mono) → WAV */
export function wav(pcm: Uint8Array, taxa = 24000): Uint8Array {
  const out = new Uint8Array(44 + pcm.length);
  const v = new DataView(out.buffer);
  const s = (o: number, txt: string) => {
    for (let i = 0; i < txt.length; i++) out[o + i] = txt.charCodeAt(i);
  };
  s(0, 'RIFF');
  v.setUint32(4, 36 + pcm.length, true);
  s(8, 'WAVE');
  s(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, taxa, true);
  v.setUint32(28, taxa * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  s(36, 'data');
  v.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}

/** os bytes WAV da resposta (null se não veio áudio) */
export function audioDe(j: unknown): Uint8Array | null {
  const b64 = acharAudio(j);
  if (!b64) return null;
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64(b64);
  } catch {
    return null;
  }
  if (!bytes.length) return null;
  return ehWav(bytes) ? bytes : wav(bytes);
}

// ------------------------------------------------------------------ erros do Google (resumidos, sem a chave)

export type FalhaGoogle = { tipo: 'sem_credito' } | { tipo: 'google'; status: number; detalhe: string };

/** tira a chave (a exata e qualquer AIza...) e encurta */
export function limparDetalhe(s: string, chave: string): string {
  const semChave = chave ? s.split(chave).join('***') : s;
  return semChave.replace(/AIza[0-9A-Za-z_-]{20,}/g, '***').replace(/\s+/g, ' ').trim().slice(0, 200);
}

/** crédito esgotado vem como 402 desde 24/09 (antes 429 com "prepayment credits depleted") — ver ia-sdr */
export function resumirErroGoogle(status: number, corpo: string, chave: string): FalhaGoogle {
  if (status === 402 || (status === 429 && /credit|prepayment|depleted/i.test(corpo))) return { tipo: 'sem_credito' };
  let detalhe = corpo;
  try {
    const e = (JSON.parse(corpo) as { error?: { status?: unknown; message?: unknown } })?.error;
    const partes = [e?.status, e?.message].filter((x): x is string => typeof x === 'string' && !!x);
    if (partes.length) detalhe = partes.join(': ');
  } catch { /* não é JSON: fica o texto */ }
  return { tipo: 'google', status, detalhe: limparDetalhe(detalhe || `HTTP ${status}`, chave) };
}

// ------------------------------------------------------------------ biblioteca de vozes (resumo)

export interface VozResumo {
  /** o que vai no `voz` do 'gerar' */
  voz: string;
  id: string | null;
  nome: string | null;
  tipo: string | null;
  idioma: string | null;
  regiao: string | null;
  sotaque: string | null;
  genero: string | null;
  tom: string | null;
  persona: string | null;
  contexto: string | null;
  descricao: string | null;
  /** parece do Sul / gaúcha (sotaque, região, nome, persona ou descrição) */
  sul: boolean;
}

const SUL = /ga[úu]ch|porto alegre|rio grande do sul|\bsul\b|sulista|southern|south brazil|santa catarina|catarinense|paran[aá]|curitiba|florian[óo]polis|pampa|\brs\b/i;

/** Resume uma Voice da API. Os metadados podem vir na raiz ou num objeto dentro (prompted, …): olha a raiz e um nível
    abaixo, sem o sample_audio. */
export function resumirVoz(v: unknown): VozResumo {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
  const fontes = [o, ...Object.entries(o)
    .filter(([k, x]) => k !== 'sample_audio' && !!x && typeof x === 'object' && !Array.isArray(x))
    .map(([, x]) => x as Record<string, unknown>)];
  const campo = (...chaves: string[]): string | null => {
    for (const f of fontes) {
      for (const k of chaves) {
        const x = f[k];
        if (typeof x === 'string' && x.trim()) return x.trim();
        if (Array.isArray(x)) {
          const s = x.filter((y): y is string => typeof y === 'string' && !!y.trim()).join(', ');
          if (s) return s;
        }
      }
    }
    return null;
  };
  const r = {
    id: campo('id'),
    nome: campo('display_name', 'displayName'),
    tipo: campo('type'),
    idioma: campo('language_code', 'language_codes', 'languageCode'),
    regiao: campo('region_code', 'region_codes', 'regionCode'),
    sotaque: campo('accent', 'accents'),
    genero: campo('gender'),
    tom: campo('pitch'),
    persona: campo('persona', 'personas'),
    contexto: campo('context', 'contexts'),
    descricao: campo('description'),
  };
  const sul = SUL.test([r.nome, r.sotaque, r.regiao, r.persona, r.descricao].filter(Boolean).join(' | '));
  return { voz: r.id ?? r.nome ?? '', ...r, sul };
}

// ------------------------------------------------------------------ o tratamento do pedido HTTP

export interface Armazem {
  /** nomes dos arquivos da pasta ([] se a pasta ou o bucket ainda não existem; outro erro LANÇA: o teto não fura) */
  listar(pasta: string): Promise<string[]>;
  /** grava por cima (upsert) */
  guardar(caminho: string, bytes: Uint8Array): Promise<void>;
  /** cria SÓ se o arquivo ainda não existe — atômico no Storage (upsert false): true = criou; false = já existia
      (outro pedido pegou); qualquer outro erro LANÇA (o teto não fura) */
  reservar(caminho: string, bytes: Uint8Array): Promise<boolean>;
  /** link assinado (null se falhar) */
  assinar(caminho: string, segundos: number): Promise<string | null>;
}

export interface Dependencias {
  chaveServico: string;
  confirmar?: (token: string) => Promise<boolean>;
  /** GEMINI_API_KEY — só vai no cabeçalho x-goog-api-key dos pedidos ao Google */
  chaveGemini: string;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  armazem: Armazem;
  modelo?: string;
  agora?: () => Date;
  log?: (msg: string) => void;
}

const json = (corpo: unknown, status = 200): Response =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

/** 'AAAA-MM-DD' no fuso de SP */
export const diaSP = (d: Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);

export async function sha256(s: string): Promise<string> {
  return encodeHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
}

/** o nome do WAV no cache: modelo+voz+estilo+texto SEM ambiguidade (juntar com "|" colidia: estilo "x|y" + texto
    "z" = estilo "x" + texto "y|z" devolvia o áudio do outro — revisão 31/10) */
export async function chaveCache(modelo: string, voz: string, estilo: string, texto: string): Promise<string> {
  return (await sha256(JSON.stringify([modelo, voz, estilo, texto]))).slice(0, 32);
}

// ------------------------------------------------------------------ teto do dia (as vagas)
// Cada pedido NOVO ao Google que gera (fala ou Voice design) RESERVA uma das TETO_DIA vagas do dia ANTES de chamar:
// amostras/<dia>/vaga-00.wav … vaga-59.wav, criadas SÓ se ainda não existem (upsert false: o Storage não deixa dois
// pedidos criarem o mesmo arquivo). Contar os .wav prontos furava (revisão 31/10): pedidos em paralelo liam a mesma
// contagem; Google cobrado + Storage falhando depois não contava; Voice design sem prévia não contava; cache achado
// com a assinatura falhando gerava de novo sem contar. A vaga fica gasta mesmo se o Google recusar (um tempo
// esgotado pode ter sido cobrado). Cada vaga é um WAV VAZIO de 44 bytes (audio/wav, o mesmo tipo dos áudios: passa
// por qualquer restrição do bucket). A 1ª vaga tentada sai do hash do pedido: pedidos diferentes ao mesmo tempo
// quase nunca disputam a mesma.

export const nomeVaga = (i: number): string => `vaga-${String(i).padStart(2, '0')}.wav`;
const VAGA_VAZIA = wav(new Uint8Array(0));
type Vaga = 'reservada' | 'dia_cheio' | 'disputada';

type RespostaGoogle = { ok: true; corpo: unknown } | { ok: false; falha: FalhaGoogle };
type PedidoDe<A extends Pedido['acao']> = Extract<Pedido, { acao: A }>;

export function criarTratador(d: Dependencias): (req: Request) => Promise<Response> {
  const modelo = d.modelo || MODELO_PADRAO;
  const agora = d.agora ?? (() => new Date());
  const pastaDoDia = () => `amostras/${diaSP(agora())}`;

  /** reserva uma vaga do dia (`semente` = hex do pedido); `nomes` = a listagem da pasta já feita */
  async function reservarVaga(pasta: string, nomes: string[], semente: string): Promise<Vaga> {
    const tomadas = new Set(nomes);
    const inicio = (parseInt(semente.slice(0, 8), 16) || 0) % TETO_DIA;
    let disputas = 0;
    for (let k = 0; k < TETO_DIA; k++) {
      const vaga = nomeVaga((inicio + k) % TETO_DIA);
      if (tomadas.has(vaga)) continue;
      if (await d.armazem.reservar(`${pasta}/${vaga}`, VAGA_VAZIA)) return 'reservada';
      if (++disputas >= MAX_DISPUTAS) return 'disputada';
    }
    return 'dia_cheio';
  }

  const semVaga = (v: Exclude<Vaga, 'reservada'>): Response =>
    v === 'dia_cheio'
      ? json({ erro: 'limite_dia', teto: TETO_DIA }, 429)
      : json({ erro: 'ocupado', detalhe: 'muitos pedidos ao mesmo tempo: tente de novo' }, 503);

  async function google(url: string, metodo: 'GET' | 'POST', corpo: unknown, prazoMs: number): Promise<RespostaGoogle> {
    let r: Response;
    try {
      r = await d.fetch(url, {
        method: metodo,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': d.chaveGemini },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
        signal: AbortSignal.timeout(prazoMs),
      });
    } catch (e) {
      const motivo = (e as Error)?.name || 'rede';
      return { ok: false, falha: { tipo: 'google', status: 0, detalhe: `sem resposta do Google (${motivo})` } };
    }
    const t = await r.text().catch(() => '');
    if (!r.ok) return { ok: false, falha: resumirErroGoogle(r.status, t, d.chaveGemini) };
    try {
      return { ok: true, corpo: JSON.parse(t) };
    } catch {
      return { ok: false, falha: { tipo: 'google', status: r.status, detalhe: 'resposta do Google não é JSON' } };
    }
  }

  /** 404 nos endpoints de voz (biblioteca / Voice design) = o recurso não existe para esta chave → indisponivel */
  function respostaDaFalha(f: FalhaGoogle, como?: string): Response {
    if (f.tipo === 'sem_credito') return json({ erro: 'sem_credito' }, 503);
    d.log?.(`google ${f.status}: ${f.detalhe}`);
    if (como && f.status === 404) return json({ erro: 'indisponivel', como, detalhe: f.detalhe }, 501);
    return json({ erro: 'google', status: f.status, detalhe: f.detalhe }, 502);
  }

  async function gerar(p: PedidoDe<'gerar'>): Promise<Response> {
    const pasta = pastaDoDia();
    const chave = await chaveCache(modelo, p.voz, p.estilo, p.texto);
    const arquivo = `${chave}.wav`;
    const caminho = `${pasta}/${arquivo}`;
    // a mesma listagem serve de cache e de vagas do dia
    const nomes = await d.armazem.listar(pasta);
    if (nomes.includes(arquivo)) {
      const url = await d.armazem.assinar(caminho, VALIDADE_URL_S);
      if (url) return json({ url, voz: p.voz, cache: true });
    }
    const vaga = await reservarVaga(pasta, nomes, chave);
    if (vaga !== 'reservada') return semVaga(vaga);
    const r = await google(`${API}/interactions`, 'POST', corpoFala(modelo, p.texto, p.voz, p.estilo), 90_000);
    if (!r.ok) return respostaDaFalha(r.falha);
    const audio = audioDe(r.corpo);
    if (!audio) return json({ erro: 'google', status: 200, detalhe: `${modelo}: resposta sem áudio` }, 502);
    await d.armazem.guardar(caminho, audio);
    const url = await d.armazem.assinar(caminho, VALIDADE_URL_S);
    if (!url) return json({ erro: 'interno', detalhe: 'assinar o áudio' }, 500);
    return json({ url, voz: p.voz, cache: false });
  }

  async function listar(p: PedidoDe<'listar_vozes'>): Promise<Response> {
    const brutas: unknown[] = [];
    let pagina: string | null = null;
    for (let i = 0; i < 5; i++) {
      const r = await google(urlVozes({ idioma: p.idioma, busca: p.filtro, pagina }), 'GET', undefined, 20_000);
      if (!r.ok) return respostaDaFalha(r.falha, COMO_LISTAR);
      const c = (r.corpo ?? {}) as { voices?: unknown; next_page_token?: unknown };
      if (Array.isArray(c.voices)) brutas.push(...c.voices);
      pagina = typeof c.next_page_token === 'string' && c.next_page_token ? c.next_page_token : null;
      if (!pagina) break;
    }
    const vozes = brutas.map(resumirVoz).filter((v) => v.voz)
      .sort((a, b) => Number(b.sul) - Number(a.sul) || (a.nome ?? a.voz).localeCompare(b.nome ?? b.voz, 'pt-BR'));
    return json({ idioma: p.idioma, filtro: p.filtro, total: vozes.length, do_sul: vozes.filter((v) => v.sul).length, vozes });
  }

  async function desenhar(p: PedidoDe<'desenhar_voz'>): Promise<Response> {
    const nome = p.nome ?? `amostra-${(await sha256(`${p.idioma}|${p.descricao}`)).slice(0, 8)}`;
    // a mesma voz não é criada duas vezes: as desenhadas ficam guardadas no projeto (até 200, validade de 1 ano)
    const busca = await google(urlVozes({ tipo: 'prompted', busca: nome, tamanho: 50 }), 'GET', undefined, 20_000);
    if (!busca.ok) return respostaDaFalha(busca.falha, COMO_DESENHAR);
    const existentes = (busca.corpo as { voices?: unknown } | null)?.voices;
    const ja = Array.isArray(existentes) ? existentes.map(resumirVoz).find((v) => v.id && v.nome === nome) : undefined;
    if (ja?.id) return json({ id: ja.id, voz: ja.id, nome, reaproveitada: true, expira: null, url: null });

    const pasta = pastaDoDia();
    const vaga = await reservarVaga(pasta, await d.armazem.listar(pasta), await sha256(`desenho|${nome}`));
    if (vaga !== 'reservada') return semVaga(vaga);
    const r = await google(`${API}/voices`, 'POST', corpoDesenho(modelo, p.descricao, nome, p.idioma), 90_000);
    if (!r.ok) return respostaDaFalha(r.falha, COMO_DESENHAR);
    const v = (r.corpo ?? {}) as { id?: unknown; expire_time?: unknown; sample_audio?: unknown };
    const id = typeof v.id === 'string' && /^[\w.-]{1,200}$/.test(v.id) ? v.id : null;
    if (!id) return json({ erro: 'google', status: 200, detalhe: 'Voice design: resposta sem o id da voz' }, 502);
    // a prévia que o Google devolve fica junto das amostras do dia (a vaga já foi gasta acima, com ou sem prévia)
    let url: string | null = null;
    const previa = audioDe(v.sample_audio);
    if (previa) {
      const caminho = `${pasta}/desenho-${id}.wav`;
      await d.armazem.guardar(caminho, previa);
      url = await d.armazem.assinar(caminho, VALIDADE_URL_S);
    }
    const expira = typeof v.expire_time === 'string' ? v.expire_time : null;
    return json({ id, voz: id, nome, reaproveitada: false, expira, url });
  }

  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json({ erro: 'metodo' }, 405);
    try {
      if (!await ehServico(req, { chave: d.chaveServico, confirmar: d.confirmar })) {
        return json({ erro: 'nao_autenticado' }, 401);
      }
      const v = validarPedido(await req.json().catch(() => null));
      if (!v.ok) return json({ erro: 'pedido_invalido', detalhe: v.detalhe }, 400);
      if (!d.chaveGemini) return json({ erro: 'interno', detalhe: 'GEMINI_API_KEY ausente' }, 500);
      const p = v.pedido;
      if (p.acao === 'gerar') return await gerar(p);
      if (p.acao === 'listar_vozes') return await listar(p);
      return await desenhar(p);
    } catch (e) {
      const detalhe = limparDetalhe(String((e as Error)?.message ?? e), d.chaveGemini);
      d.log?.(`interno: ${detalhe}`);
      return json({ erro: 'interno', detalhe }, 500);
    }
  };
}
