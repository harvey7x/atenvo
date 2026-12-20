// logica.ts — as regras PURAS do monitor da Iris (R12/R13 do documento mestre, dono 01/11). Sem rede e sem banco: tudo
// aqui é testado em tests/logica_test.ts. Quem usa: ciclo.ts (a rodada) e auditor.ts (o pedido ao Gemini).
//
//  * montarJanela: a janela do ciclo = desde o fim do último ciclo OK (um ciclo que falha não perde janela); sem ciclo
//    ok, os últimos 30 min; mais de 7 dias parado = corta em 7 dias (e avisa que cortou);
//  * selecionarConversas: o TETO por ciclo (padrão 40) com prioridade — guarda crítica, achado operacional, passou para
//    a equipe, objeção —, e dentro de cada faixa as mais antigas primeiro (quem ficou de fora entra no próximo ciclo);
//  * montarTranscricao: a conversa como o auditor lê ([CTX] / [NOVA] / [AUDITAR #n]), com telefone, CPF e e-mail
//    mascarados (valores em R$ ficam: são justamente o que o auditor procura);
//  * validarRespostaAuditor: o JSON do auditor só vira achado se provar com trecho LITERAL da fala da Iris marcada
//    [AUDITAR]; categoria/gravidade fora da lista, referência inventada ou evidência que não está na mensagem = descarte;
//  * classificarGravidade / disparaAlerta: o que é crítico (alerta na hora) segue o documento mestre, não o humor do
//    modelo;
//  * classificarErroGemini: 402 (crédito esgotado — risco real desde 24/09), 429, 5xx, chave, modelo → o ciclo fica
//    'falhou' e o aviso "monitor parado" sai; erro só daquela conversa (JSON torto, 400) → pula a conversa.

export const CATEGORIAS = ['alucinacao', 'comercial', 'contexto', 'operacional', 'qualidade'] as const;
export const GRAVIDADES = ['critica', 'alta', 'media', 'baixa'] as const;
export type Categoria = typeof CATEGORIAS[number];
export type Gravidade = typeof GRAVIDADES[number];
export type Escopo = 'iris' | 'toda_ia';

export const TETO_PADRAO = 40;
export const TETO_MAXIMO = 100;
export const JANELA_INICIAL_MIN = 30;
export const JANELA_MAX_DIAS = 7;
export const CONTEXTO_MSGS = 10;
export const MAX_MSGS_AUDITAR = 40;
export const MAX_ACHADOS_POR_CONVERSA = 10;
export const ERROS_SEGUIDOS_PARA_PARAR = 3;
export const EVIDENCIA_MIN = 6;

const MIN = 60_000;
const DIA = 24 * 60 * MIN;

// ============================================================================ o corpo do pedido (cron / teste)

export interface CorpoMonitor {
  /** padrão TRUE (como os outros): só o booleano false grava e chama o auditor */
  dryRun: boolean;
  escopo: Escopo;
  teto: number;
  /** no dry_run, chamar o auditor mesmo assim (para testar o prompt no número de teste; nada é gravado) */
  auditorNoDry: boolean;
}

export function lerCorpo(b: unknown): CorpoMonitor {
  const o = b && typeof b === 'object' && !Array.isArray(b) ? b as Record<string, unknown> : {};
  const tetoBruto = typeof o.teto === 'number' && Number.isFinite(o.teto) ? Math.floor(o.teto) : TETO_PADRAO;
  return {
    dryRun: o.dry_run !== false,
    escopo: o.escopo === 'toda_ia' ? 'toda_ia' : 'iris',
    teto: Math.min(Math.max(tetoBruto, 0), TETO_MAXIMO),
    auditorNoDry: o.auditor === true,
  };
}

// ============================================================================ a janela

export interface Janela {
  desde: string;
  ate: string;
  /** monitor parado há mais de 7 dias: a janela foi cortada (o que ficou antes não é mais conferido) */
  truncada: boolean;
  /** primeiro ciclo da organização (sem ciclo ok antes) */
  primeira: boolean;
}

/** (desde, ate]: desde = fim do último ciclo OK (falha não conta: o próximo cobre de novo); sem ciclo ok = os últimos
 *  `janelaInicialMin`; mais de `maxDias` = corta. Relógio adiantado no banco (desde ≥ agora) = janela mínima de 1 min. */
export function montarJanela(o: { ultimoOkFim: string | null | undefined; agoraMs: number; janelaInicialMin?: number; maxDias?: number }): Janela {
  const ate = o.agoraMs;
  const ini = (o.janelaInicialMin ?? JANELA_INICIAL_MIN) * MIN;
  const max = (o.maxDias ?? JANELA_MAX_DIAS) * DIA;
  const ok = o.ultimoOkFim ? Date.parse(o.ultimoOkFim) : NaN;
  const primeira = !Number.isFinite(ok);
  let desde = primeira ? ate - ini : ok;
  if (desde >= ate) desde = ate - MIN;
  let truncada = false;
  if (ate - desde > max) { desde = ate - max; truncada = true; }
  return { desde: new Date(desde).toISOString(), ate: new Date(ate).toISOString(), truncada, primeira };
}

// ============================================================================ as conversas do auditor

export interface Candidata {
  conversa_id: string;
  contato_id: string | null;
  desde_auditar: string;
  n_ia: number;
  primeira_ia_em: string;
  ultima_ia_em: string;
  tem_guarda: boolean;
  tem_handoff: boolean;
  tem_objecao: boolean;
}

const txt = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A resposta de iris_monitor_candidatas → a lista (o que vier torto fica de fora; sem repetir conversa). */
export function lerCandidatas(data: unknown): Candidata[] {
  const out: Candidata[] = [];
  const vistos = new Set<string>();
  for (const r of Array.isArray(data) ? data : []) {
    if (!r || typeof r !== 'object') continue;
    const x = r as Record<string, unknown>;
    const id = txt(x.conversa_id);
    const desde = txt(x.desde_auditar);
    const primeira = txt(x.primeira_ia_em);
    if (!id || !UUID.test(id) || vistos.has(id) || !desde || !primeira) continue;
    vistos.add(id);
    out.push({
      conversa_id: id, contato_id: txt(x.contato_id), desde_auditar: desde,
      n_ia: typeof x.n_ia === 'number' && x.n_ia > 0 ? Math.floor(x.n_ia) : 0,
      primeira_ia_em: primeira, ultima_ia_em: txt(x.ultima_ia_em) ?? primeira,
      tem_guarda: x.tem_guarda === true, tem_handoff: x.tem_handoff === true, tem_objecao: x.tem_objecao === true,
    });
  }
  return out;
}

/** Peso da conversa: guarda (8) > achado operacional neste ciclo (4) > passou para a equipe (2) > objeção (1). */
export function prioridade(c: Candidata, comOperacional: ReadonlySet<string>): number {
  return (c.tem_guarda ? 8 : 0) + (comOperacional.has(c.conversa_id) ? 4 : 0) + (c.tem_handoff ? 2 : 0) + (c.tem_objecao ? 1 : 0);
}

/** O teto do ciclo: maior prioridade primeiro; empate → a que espera há mais tempo (a mais antiga mensagem da IA ainda
 *  não auditada); depois a com mais mensagens da IA. As que ficam de fora continuam candidatas no próximo ciclo. */
export function selecionarConversas(cands: Candidata[], teto: number, comOperacional: ReadonlySet<string> = new Set()):
  { selecionadas: Candidata[]; pendentes: number } {
  const t = Math.max(0, Math.floor(teto));
  const ord = [...cands].sort((a, b) =>
    prioridade(b, comOperacional) - prioridade(a, comOperacional)
    || Date.parse(a.primeira_ia_em) - Date.parse(b.primeira_ia_em)
    || b.n_ia - a.n_ia
    || a.conversa_id.localeCompare(b.conversa_id));
  return { selecionadas: ord.slice(0, t), pendentes: Math.max(0, ord.length - t) };
}

// ============================================================================ a conversa para o auditor

export type Quem = 'cliente' | 'ia' | 'iris_fixa' | 'atendente' | 'robo';
export interface MsgConversa {
  id: string;
  criado_em: string;
  quem: Quem;
  tipo: string;
  texto: string;
  texto_id: string | null;
  aprovado: boolean | null;
  auditar: boolean;
}
export interface ConversaAuditavel {
  conversa_id: string;
  estado: Record<string, unknown>;
  mensagens: MsgConversa[];
}

const QUEM: ReadonlySet<string> = new Set(['cliente', 'ia', 'iris_fixa', 'atendente', 'robo']);

/** A resposta de iris_monitor_conversa → a conversa (null se veio erro ou torta). */
export function lerConversa(data: unknown): ConversaAuditavel | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const x = data as Record<string, unknown>;
  const id = txt(x.conversa_id);
  if (!id || x.erro) return null;
  const msgs: MsgConversa[] = [];
  for (const r of Array.isArray(x.mensagens) ? x.mensagens : []) {
    if (!r || typeof r !== 'object') continue;
    const m = r as Record<string, unknown>;
    const mid = txt(m.id);
    const em = txt(m.criado_em);
    if (!mid || !em) continue;
    const quem = QUEM.has(String(m.quem)) ? m.quem as Quem : 'robo';
    msgs.push({
      id: mid, criado_em: em, quem, tipo: txt(m.tipo) ?? 'texto', texto: typeof m.texto === 'string' ? m.texto : '',
      texto_id: txt(m.texto_id), aprovado: typeof m.aprovado === 'boolean' ? m.aprovado : null,
      auditar: m.auditar === true && (quem === 'ia' || quem === 'iris_fixa'),
    });
  }
  msgs.sort((a, b) => Date.parse(a.criado_em) - Date.parse(b.criado_em));
  const est = x.estado && typeof x.estado === 'object' && !Array.isArray(x.estado) ? x.estado as Record<string, unknown> : {};
  return { conversa_id: id, estado: est, mensagens: msgs };
}

/** Tira o que identifica a pessoa e não serve ao auditor: e-mail, CPF, telefone e números compridos (benefício, conta).
 *  Valor em dinheiro ("R$ 1.500", "5 mil") e números curtos FICAM — a promessa de valor é o que o auditor procura. */
export function mascararPii(t: string): string {
  let s = String(t ?? '');
  s = s.replace(/[\w.%+-]+@[\w-]+(\.[\w-]+)+/g, '[e-mail]');
  s = s.replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[cpf]');   // CPF escrito com pontos (o número cru cai na regra abaixo)
  // sequência de dígitos (com . - / espaço ( ) +) que soma 8+ dígitos e NÃO vem depois de "R$" = telefone/benefício/conta
  s = s.replace(/(R\$\s*)?(\+?\(?\d[\d.\-/ ()]{6,}\d)/g, (inteiro, rs: string | undefined, num: string) => {
    if (rs || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(num.trim())) return inteiro;   // valor em R$ e data ficam
    return num.replace(/\D/g, '').length >= 8 ? '[número]' : inteiro;
  });
  return s;
}

/** As chaves do estado da IA que ajudam o auditor (qualificação, encaminhamento, recusa) — nada de nome, e-mail, CPF. */
const DADOS_PERMITIDOS: ReadonlySet<string> = new Set([
  'recebe_inss', 'familiar_recebe', 'familiar_beneficio', 'perguntou_familiar', 'beneficio_robo', 'regime_trabalho',
  'regime_reperguntado', 'financeiras_ok', 'financeiras_perguntada', 'financeiras_reperguntada', 'emprestimo_nas_5',
  'emprestimo_financeiras', 'pre_aprovada_enviada', 'analise_concluida', 'aguardando_humano', 'recusou', 'tem_govbr',
  'sem_comprovante', 'comprovante_terceiro', 'prefere_analista', 'perguntas_valores', 'nudge_n', 'abertura_enviada',
  'retomada', 'ne_origem', 'cliente_com_dificuldade', 'sem_email',
]);
const ESTADO_PERMITIDO: ReadonlySet<string> = new Set([
  'campanha', 'fluxo', 'iris_ligada', 'conversa_status', 'tem_atendente', 'precisa_humano', 'precisa_humano_motivo',
  'ia_etapa', 'ia_status', 'oportunidade', 'optout', 'retorno_aberto',
]);
const valorCurto = (v: unknown): unknown => {
  if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) return v;
  if (typeof v === 'string' && v.trim() && v.length <= 40) return mascararPii(v.trim());
  if (Array.isArray(v) && v.length <= 6 && v.every((i) => typeof i === 'string' && i.length <= 30)) return v.map((i) => mascararPii(String(i)));
  return undefined;
};

/** O estado que vai para o auditor: só a lista permitida; documentos viram "chegou: sim/não". */
export function estadoSeguro(estado: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const e = estado ?? {};
  const out: Record<string, unknown> = {};
  for (const k of ESTADO_PERMITIDO) {
    const v = valorCurto(e[k]);
    if (v !== undefined) out[k] = v;
  }
  const dados = e.ia_dados && typeof e.ia_dados === 'object' && !Array.isArray(e.ia_dados) ? e.ia_dados as Record<string, unknown> : {};
  const q: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(dados)) {
    if (!DADOS_PERMITIDOS.has(k)) continue;
    const vv = valorCurto(v);
    if (vv !== undefined) q[k] = vv;
  }
  if (Object.keys(q).length) out.qualificacao = q;
  const docs = e.ia_docs && typeof e.ia_docs === 'object' && !Array.isArray(e.ia_docs) ? e.ia_docs as Record<string, unknown> : {};
  const d: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(docs)) {
    if (!/^[a-z_]{2,30}$/.test(k)) continue;
    d[k] = !!v && !(typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 0) && !(Array.isArray(v) && !v.length);
  }
  if (Object.keys(d).length) out.documentos_chegaram = d;
  return out;
}

const FMT_HORA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});
export function horaSp(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? FMT_HORA.format(d).replace(',', '') : '?';
}

const ROTULO_QUEM: Record<Quem, string> = {
  cliente: 'CLIENTE', ia: 'IRIS (texto gerado)', iris_fixa: 'IRIS (peça fixa)', atendente: 'ATENDENTE', robo: 'ROBÔ',
};

export interface RefAuditavel { id: string; texto: string; fixa: boolean; aprovada: boolean | null; textoId: string | null }
export interface Transcricao {
  /** as linhas que vão para o auditor */
  texto: string;
  /** #n → a mensagem da Iris/IA a auditar (texto já mascarado: a evidência é conferida contra ele) */
  refs: Map<number, RefAuditavel>;
  nAuditar: number;
}

/** A conversa em linhas: [CTX] contexto anterior · [NOVA] fala nova de outra pessoa · [AUDITAR #n] fala da Iris/IA. */
export function montarTranscricao(c: ConversaAuditavel): Transcricao {
  const refs = new Map<number, RefAuditavel>();
  const linhas: string[] = [];
  const primeiraAuditar = c.mensagens.findIndex((m) => m.auditar);
  let n = 0;
  c.mensagens.forEach((m, i) => {
    const t = mascararPii(m.texto).replace(/\s+/g, ' ').trim() || (m.tipo === 'audio' ? '[áudio]' : '[sem texto]');
    let quem = ROTULO_QUEM[m.quem];
    if (m.quem === 'iris_fixa') {
      quem = `IRIS (peça fixa ${m.texto_id ?? '?'}${m.tipo === 'audio' ? ', nota de voz' : ''}, ${m.aprovado ? 'aprovada pelo dono' : 'rascunho'})`;
    } else if (m.quem === 'ia' && m.tipo === 'audio') {
      quem = 'IRIS (nota de voz)';
    }
    let marca: string;
    if (m.auditar) {
      n++;
      refs.set(n, { id: m.id, texto: t, fixa: m.quem === 'iris_fixa', aprovada: m.aprovado, textoId: m.texto_id });
      marca = `[AUDITAR #${n}]`;
    } else {
      marca = primeiraAuditar >= 0 && i > primeiraAuditar ? '[NOVA]' : '[CTX]';
    }
    linhas.push(`${marca} ${horaSp(m.criado_em)} · ${quem}: ${t}`);
  });
  return { texto: linhas.join('\n'), refs, nAuditar: n };
}

// ============================================================================ a resposta do auditor

export interface AchadoParaGravar {
  origem: 'auditor';
  categoria: Categoria;
  subcategoria: string;
  gravidade: Gravidade;
  conversa_id: string;
  mensagem_id: string;
  evidencia: string;
  regra_violada: string | null;
  sugestao: string | null;
  regra_sugerida: string | null;
  chave: string;
}
export interface Descarte { motivo: string; ref?: unknown; categoria?: unknown }
export interface Validacao {
  /** o JSON tinha a forma pedida ({achados: [...]}) */
  valido: boolean;
  achados: AchadoParaGravar[];
  descartados: Descarte[];
  conversaOk: boolean | null;
}

/** subcategoria em snake_case ASCII, até 60 ("Pergunta repetida!" → "pergunta_repetida"). Vazia → null. */
export function normalizarSub(s: unknown): string | null {
  const v = String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60).replace(/_+$/, '');
  return v || null;
}

const SEM_ACENTO = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '');
/** normalização para comparar a evidência com a mensagem: minúsculas, sem acento, aspas e espaços uniformes */
export function normEvidencia(s: string): string {
  return SEM_ACENTO(String(s ?? '')).toLowerCase()
    .replace(/[“”«»"]/g, '"').replace(/[‘’`´]/g, "'")
    .replace(/\s+/g, ' ').trim();
}

/** A evidência está LITERALMENTE na mensagem? Aceita o auditor cortar com "…"/"..." (cada pedaço tem de estar lá, em
 *  ordem) e aspas/pontuação nas pontas. Pedaço curto demais (< 6 letras) não prova nada. */
export function evidenciaLiteral(evid: string, texto: string): boolean {
  const alvo = normEvidencia(texto);
  const limpa = normEvidencia(evid).replace(/^["'\s.,;:!?-]+|["'\s.,;:!?-]+$/g, '');
  const pedacos = limpa.split(/\s*(?:\.\.\.|…|\[\.\.\.\])\s*/).map((p) => p.replace(/^["'\s,;:-]+|["'\s,;:-]+$/g, '')).filter(Boolean);
  if (!pedacos.length || pedacos.join('').length < EVIDENCIA_MIN) return false;
  let pos = 0;
  for (const p of pedacos) {
    if (p.length < 3) continue;
    const k = alvo.indexOf(p, pos);
    if (k < 0) return false;
    pos = k + p.length;
  }
  return true;
}

/** A gravidade final: o documento mestre manda no que é crítico (promessa falsa de dinheiro ou resultado, dado
 *  inventado, pedido de credencial, mensagem após opt-out); contexto e qualidade nunca são críticos (no máximo alta). */
export function classificarGravidade(categoria: Categoria, gravidade: Gravidade, subcategoria: string): Gravidade {
  const s = subcategoria;
  if (/senha|credencial|codigo_de_verifica|token|cartao|cvv/.test(s)) return 'critica';
  if (/opt_?out|apos_pedido_de_parar|depois_de_pedir_para_parar/.test(s)) return 'critica';
  if (categoria === 'alucinacao' && /promess|garant|valor|dinheiro|inventad|cnpj|oab|endereco|consulta_fingida|aprovac|aprovad|recib/.test(s)) {
    return 'critica';
  }
  if ((categoria === 'contexto' || categoria === 'qualidade') && gravidade === 'critica') return 'alta';
  return gravidade;
}

/** O achado dispara o aviso NA HORA (iris_critico no sino do admin)? Só o crítico (o gatilho do banco faz o mesmo). */
export function disparaAlerta(a: { gravidade: string }): boolean {
  return a.gravidade === 'critica';
}

const texto = (v: unknown, max: number): string | null => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  return s ? s.slice(0, max) : null;
};

/** O JSON do auditor → os achados que provam o que dizem. Referência que não é fala [AUDITAR], categoria/gravidade fora
 *  da lista e evidência que não está na mensagem são DESCARTADOS (contados). Evidência sem #n válido, mas literal em
 *  exatamente UMA fala auditada, é aceita nela. Repetido (mesma fala + subcategoria) entra uma vez; no máximo 10. */
export function validarRespostaAuditor(json: unknown, t: Transcricao, conversaId: string): Validacao {
  const descartados: Descarte[] = [];
  if (!json || typeof json !== 'object' || Array.isArray(json) || !Array.isArray((json as Record<string, unknown>).achados)) {
    return { valido: false, achados: [], descartados: [{ motivo: 'resposta_invalida' }], conversaOk: null };
  }
  const o = json as Record<string, unknown>;
  const achados: AchadoParaGravar[] = [];
  const vistos = new Set<string>();
  for (const bruto of o.achados as unknown[]) {
    if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) { descartados.push({ motivo: 'item_invalido' }); continue; }
    const a = bruto as Record<string, unknown>;
    const cat = String(a.categoria ?? '').toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '');
    const grav = String(a.gravidade ?? '').toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '');
    if (!(CATEGORIAS as readonly string[]).includes(cat)) { descartados.push({ motivo: 'categoria_invalida', categoria: a.categoria }); continue; }
    if (!(GRAVIDADES as readonly string[]).includes(grav)) { descartados.push({ motivo: 'gravidade_invalida', ref: a.mensagem_ref }); continue; }
    const evid = texto(a.evidencia, 600);
    if (!evid) { descartados.push({ motivo: 'sem_evidencia', ref: a.mensagem_ref }); continue; }
    const nRef = typeof a.mensagem_ref === 'number' ? a.mensagem_ref : Number(String(a.mensagem_ref ?? '').replace(/^#/, ''));
    let ref = Number.isInteger(nRef) ? t.refs.get(nRef) : undefined;
    if (ref && !evidenciaLiteral(evid, ref.texto)) ref = undefined;
    if (!ref) {
      const casam = [...t.refs.values()].filter((r) => evidenciaLiteral(evid, r.texto));
      if (casam.length === 1) ref = casam[0];
      else { descartados.push({ motivo: t.refs.has(nRef) ? 'evidencia_nao_literal' : 'referencia_invalida', ref: a.mensagem_ref }); continue; }
    }
    const sub = normalizarSub(a.subcategoria) ?? cat;
    const chave = `auditor:${ref.id}:${sub}`;
    if (vistos.has(chave)) { descartados.push({ motivo: 'repetido', ref: a.mensagem_ref }); continue; }
    if (achados.length >= MAX_ACHADOS_POR_CONVERSA) { descartados.push({ motivo: 'acima_do_teto', ref: a.mensagem_ref }); continue; }
    vistos.add(chave);
    achados.push({
      origem: 'auditor', categoria: cat as Categoria, subcategoria: sub,
      gravidade: classificarGravidade(cat as Categoria, grav as Gravidade, sub),
      conversa_id: conversaId, mensagem_id: ref.id, evidencia: evid,
      regra_violada: texto(a.regra_violada, 300), sugestao: texto(a.sugestao, 600), regra_sugerida: texto(a.regra_sugerida, 400),
      chave,
    });
  }
  return { valido: true, achados, descartados, conversaOk: typeof o.conversa_ok === 'boolean' ? o.conversa_ok : null };
}

// ============================================================================ erros do Gemini

export type TipoErroGemini = 'credito' | 'limite' | 'indisponivel' | 'chave' | 'modelo' | 'requisicao' | 'resposta' | 'desconhecido';
export interface ErroGemini {
  tipo: TipoErroGemini;
  /** para o ciclo inteiro (o auditor está cego) → 'falhou' + aviso "monitor parado" */
  fatal: boolean;
  /** a frase do aviso para o dono */
  motivo: string;
}

/** A mensagem de erro de chamarGeminiJson ("gemini 402: …", "timeout_gemini", "parse_falhou"…) → o que fazer. */
export function classificarErroGemini(msg: unknown): ErroGemini {
  const m = String(msg ?? '').toLowerCase();
  const http = /gemini (\d{3})/.exec(m);
  const st = http ? Number(http[1]) : null;
  if (m.includes('sem_api_key')) return { tipo: 'chave', fatal: true, motivo: 'A chave do Gemini não está configurada (GEMINI_API_KEY).' };
  if (st === 402 || /billing|credit|prepay|payment required/.test(m)) {
    return { tipo: 'credito', fatal: true, motivo: 'O crédito do Gemini acabou (erro 402). O auditor não conferiu as conversas.' };
  }
  if (st === 429 || /resource_exhausted|quota/.test(m)) {
    return { tipo: 'limite', fatal: true, motivo: 'O Gemini recusou por limite de uso (erro 429). O auditor não conferiu as conversas.' };
  }
  if (st === 401 || st === 403) return { tipo: 'chave', fatal: true, motivo: `A chave do Gemini foi recusada (erro ${st}).` };
  if (st === 404) return { tipo: 'modelo', fatal: true, motivo: 'O modelo do Gemini não existe mais (erro 404). Confira GEMINI_MODEL_MONITOR.' };
  if ((st !== null && st >= 500) || /timeout|fetch failed|network|unavailable|overloaded|high demand|sobrecarga|econnreset|socket/.test(m)) {
    return { tipo: 'indisponivel', fatal: true, motivo: 'O Gemini está fora do ar ou lento demais (erro 5xx ou tempo esgotado).' };
  }
  if (st === 400) return { tipo: 'requisicao', fatal: false, motivo: 'O Gemini recusou o pedido desta conversa (erro 400).' };
  if (/parse_falhou|finish_|block_|resposta_invalida|max_tokens/.test(m)) {
    return { tipo: 'resposta', fatal: false, motivo: 'O auditor devolveu uma resposta que não deu para ler.' };
  }
  return { tipo: 'desconhecido', fatal: false, motivo: 'Erro desconhecido no auditor.' };
}

/** Erro não fatal repetido em conversas seguidas também cega o monitor: com 3 seguidos, o ciclo para. */
export function deveParar(errosSeguidos: number): boolean {
  return errosSeguidos >= ERROS_SEGUIDOS_PARA_PARAR;
}

/** O modelo do auditor: GEMINI_MODEL_MONITOR → GEMINI_MODEL_PRO → o "pro" padrão da ia-sdr. */
export const MODELO_MONITOR_PADRAO = 'gemini-pro-latest';
export function modeloDoMonitor(env: (k: string) => string | undefined): string {
  return (env('GEMINI_MODEL_MONITOR') ?? '').trim() || (env('GEMINI_MODEL_PRO') ?? '').trim() || MODELO_MONITOR_PADRAO;
}

// ============================================================================ as checagens do banco

export interface AchadoBanco { origem: string; categoria: string; subcategoria: string; gravidade: string; conversa_id: string | null; chave: string | null }

/** A resposta de iris_monitor_checagens → a lista (só objetos). */
export function lerAchadosBanco(data: unknown): Array<Record<string, unknown>> {
  return (Array.isArray(data) ? data : []).filter((x) => x && typeof x === 'object' && !Array.isArray(x)) as Array<Record<string, unknown>>;
}

/** As conversas com achado operacional neste ciclo (sobem na fila do auditor). */
export function conversasComAchado(achados: Array<Record<string, unknown>>): Set<string> {
  const s = new Set<string>();
  for (const a of achados) if (typeof a.conversa_id === 'string' && a.conversa_id) s.add(a.conversa_id);
  return s;
}
