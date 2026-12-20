// ciclo.ts — a RODADA do monitor (cron a cada 30 min → index.ts). IO com o cliente do Supabase e o auditor entrando por
// parâmetro: os testes (tests/ciclo_test.ts) passam falsos. Nunca lança: o que der errado vira ciclo 'falhou' (e o aviso
// "monitor parado" sai pelo banco, iris_monitor_ciclo_fechar).
//
// UMA RODADA, por organização com a Iris ligada (iris_monitor_estado):
//  1. a JANELA (logica.ts → montarJanela): desde o fim do último ciclo ok; o banco abre o ciclo com advisory lock e lease
//     e recusa janela que pula (iris_monitor_ciclo_abrir). Outro ciclo rodando = 'ocupado' (nada a fazer);
//  2. as CHECAGENS OPERACIONAIS em SQL (iris_monitor_checagens) → gravadas (iris_monitor_registrar; o crítico avisa na
//     hora pelo gatilho do banco);
//  3. as CANDIDATAS do auditor (iris_monitor_candidatas) → o TETO com prioridade (selecionarConversas);
//  4. para cada conversa (até `concorrencia` juntas, dentro do orçamento de tempo): a conversa (iris_monitor_conversa) →
//     o pedido (auditor.ts) → o auditor → validarRespostaAuditor → grava os achados e marca a cobertura;
//  5. erro FATAL do auditor (402 crédito, 429, 5xx, chave, modelo) ou 3 conversas seguidas com resposta ruim → o ciclo
//     fecha 'falhou' com o motivo (o banco avisa "monitor parado"); senão fecha 'ok' com as contagens.
// dry_run (padrão): só LÊ — não abre ciclo, não grava achado nem cobertura e não chama o auditor (a não ser com
// "auditor": true, para testar o prompt; mesmo assim nada é gravado).

import { montarPedido, type PedidoAuditor } from './auditor.ts';
import {
  classificarErroGemini, conversasComAchado, deveParar, lerAchadosBanco, lerCandidatas, lerConversa, montarJanela,
  selecionarConversas, validarRespostaAuditor, CONTEXTO_MSGS, MAX_MSGS_AUDITAR, type Candidata, type ErroGemini, type Escopo,
} from './logica.ts';

// deno-lint-ignore no-explicit-any
type Admin = any;

export interface RespostaAuditor { json: unknown; tokensIn: number; tokensOut: number; modelo: string }
export type Auditor = (p: PedidoAuditor) => Promise<RespostaAuditor>;

export interface CtxRodada {
  admin: Admin;
  dryRun: boolean;
  escopo: Escopo;
  teto: number;
  /** no dry_run, chamar o auditor mesmo assim (nada é gravado) */
  auditorNoDry?: boolean;
  /** null = sem GEMINI_API_KEY */
  auditor: Auditor | null;
  modelo: string;
  agora?: () => number;
  /** não começa conversa nova depois disto (o pg_net do cron espera 150 s) */
  orcamentoMs?: number;
  concorrencia?: number;
  leaseSeg?: number;
}

export const ORCAMENTO_MS = 100_000;
export const CONCORRENCIA = 3;
export const LEASE_SEG = 600;

const curto = (e: unknown) => String((e as Error)?.message ?? e ?? '').slice(0, 300);

async function rpc(admin: Admin, fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: string | null }> {
  try {
    const { data, error } = await admin.rpc(fn, args);
    return { data, error: error ? String(error.message ?? 'erro') : null };
  } catch (e) {
    return { data: null, error: curto(e) };
  }
}

const erroDe = (data: unknown): string | null =>
  data && typeof data === 'object' && !Array.isArray(data) && typeof (data as Record<string, unknown>).erro === 'string'
    ? String((data as Record<string, unknown>).erro) : null;

export interface OrgEstado { organizacao_id: string; ultimo_ok_fim: string | null; primeiro_inicio: string | null; rodando: boolean }

export function lerEstado(data: unknown): OrgEstado[] {
  const o = data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : {};
  const out: OrgEstado[] = [];
  for (const r of Array.isArray(o.orgs) ? o.orgs : []) {
    if (!r || typeof r !== 'object') continue;
    const x = r as Record<string, unknown>;
    if (typeof x.organizacao_id !== 'string' || !x.organizacao_id) continue;
    out.push({
      organizacao_id: x.organizacao_id,
      ultimo_ok_fim: typeof x.ultimo_ok_fim === 'string' ? x.ultimo_ok_fim : null,
      primeiro_inicio: typeof x.primeiro_inicio === 'string' ? x.primeiro_inicio : null,
      rodando: x.rodando === true,
    });
  }
  return out;
}

export interface ResultadoCiclo {
  organizacao_id: string;
  resultado: 'ok' | 'falhou' | 'ocupado' | 'simulado' | 'erro_abrir';
  ciclo_id: string | null;
  janela: { desde: string; ate: string; truncada: boolean } | null;
  checagens: number;
  achados_operacionais: number;
  candidatas: number;
  selecionadas: number;
  analisadas: number;
  mensagens_analisadas: number;
  pendentes: number;
  achados_auditor: number;
  descartados: number;
  erros_auditor: number;
  erro?: string | null;
  motivo?: string | null;
  /** dry_run: o que seria gravado (amostra) */
  amostra?: unknown[];
}

export interface ResultadoRodada {
  ok: boolean;
  dry_run: boolean;
  escopo: Escopo;
  modelo: string;
  ciclos: ResultadoCiclo[];
  motivo?: string;
  erro?: string;
}

/** A rodada inteira (todas as organizações com a Iris ligada). */
export async function rodarRodada(ctx: CtxRodada): Promise<ResultadoRodada> {
  const base = { dry_run: ctx.dryRun, escopo: ctx.escopo, modelo: ctx.modelo };
  const est = await rpc(ctx.admin, 'iris_monitor_estado', { p_escopo: ctx.escopo });
  if (est.error) return { ok: false, ...base, ciclos: [], erro: `estado: ${est.error}` };
  const orgs = lerEstado(est.data);
  // Iris desligada em todos os números: nada roda, nada é gravado, ninguém é avisado (o comportamento de hoje)
  if (!orgs.length) return { ok: true, ...base, ciclos: [], motivo: 'iris_desligada' };
  const ciclos: ResultadoCiclo[] = [];
  for (const org of orgs) ciclos.push(await rodarCicloOrg(ctx, org));
  return { ok: true, ...base, ciclos };
}

/** O ciclo de UMA organização. */
export async function rodarCicloOrg(ctx: CtxRodada, org: OrgEstado): Promise<ResultadoCiclo> {
  const agora = ctx.agora ?? (() => Date.now());
  const t0 = agora();
  const r: ResultadoCiclo = {
    organizacao_id: org.organizacao_id, resultado: ctx.dryRun ? 'simulado' : 'ok', ciclo_id: null, janela: null,
    checagens: 0, achados_operacionais: 0, candidatas: 0, selecionadas: 0, analisadas: 0, mensagens_analisadas: 0,
    pendentes: 0, achados_auditor: 0, descartados: 0, erros_auditor: 0,
  };
  if (org.rodando) return { ...r, resultado: 'ocupado' };

  const j = montarJanela({ ultimoOkFim: org.ultimo_ok_fim, agoraMs: t0 });
  r.janela = { desde: j.desde, ate: j.ate, truncada: j.truncada };

  // 1) abre o ciclo (o banco segura: lock, lease, janela que não pula)
  if (!ctx.dryRun) {
    const ab = await rpc(ctx.admin, 'iris_monitor_ciclo_abrir', {
      p_org: org.organizacao_id, p_desde: j.desde, p_ate: j.ate, p_escopo: ctx.escopo, p_lease_seg: ctx.leaseSeg ?? LEASE_SEG,
      p_detalhe: { janela_truncada: j.truncada, primeira: j.primeira, modelo: ctx.modelo, teto: ctx.teto },
    });
    const d = ab.data as Record<string, unknown> | null;
    if (ab.error) return { ...r, resultado: 'erro_abrir', erro: ab.error };
    if (d?.ocupado === true) return { ...r, resultado: 'ocupado' };
    if (erroDe(d) || typeof d?.ciclo_id !== 'string') return { ...r, resultado: 'erro_abrir', erro: erroDe(d) ?? 'sem_ciclo' };
    r.ciclo_id = d.ciclo_id;
  }

  let tokensIn = 0;
  let tokensOut = 0;
  let mensagensIa = 0;
  let modeloUsado = ctx.modelo;
  const amostra: unknown[] = [];

  const fechar = async (status: 'ok' | 'falhou', erro: string | null, motivo: string | null): Promise<ResultadoCiclo> => {
    r.resultado = ctx.dryRun ? 'simulado' : status;
    r.erro = erro;
    r.motivo = motivo;
    if (ctx.dryRun) {
      if (status === 'falhou') r.resultado = 'falhou';
      return { ...r, amostra: amostra.slice(0, 30) };
    }
    const f = await rpc(ctx.admin, 'iris_monitor_ciclo_fechar', {
      p_ciclo: r.ciclo_id, p_status: status,
      p_contagens: {
        conversas_analisadas: r.analisadas, mensagens_analisadas: r.mensagens_analisadas, mensagens_ia: mensagensIa,
        conversas_pendentes: r.pendentes, tokens_in: tokensIn, tokens_out: tokensOut, modelo: modeloUsado,
        detalhe: { checagens: r.checagens, candidatas: r.candidatas, descartados: r.descartados, erros_auditor: r.erros_auditor },
      },
      p_erro: erro, p_motivo: motivo,
    });
    if (f.error || erroDe(f.data)) r.erro = [erro, `fechar: ${f.error ?? erroDe(f.data)}`].filter(Boolean).join(' · ');
    return r;
  };

  const registrar = async (achados: unknown[]): Promise<{ ok: boolean; inseridos: number; erro?: string }> => {
    if (!achados.length) return { ok: true, inseridos: 0 };
    if (ctx.dryRun) { amostra.push(...achados); return { ok: true, inseridos: 0 }; }
    const g = await rpc(ctx.admin, 'iris_monitor_registrar', { p_ciclo: r.ciclo_id, p_achados: achados });
    if (g.error || erroDe(g.data)) return { ok: false, inseridos: 0, erro: g.error ?? erroDe(g.data) ?? 'erro' };
    return { ok: true, inseridos: Number((g.data as Record<string, unknown>)?.inseridos ?? 0) || 0 };
  };

  try {
    // 2) checagens operacionais (SQL)
    const ch = await rpc(ctx.admin, 'iris_monitor_checagens', { p_org: org.organizacao_id, p_desde: j.desde, p_ate: j.ate, p_escopo: ctx.escopo });
    if (ch.error) return await fechar('falhou', `checagens: ${ch.error}`, 'A checagem operacional falhou no banco.');
    const operacionais = lerAchadosBanco(ch.data);
    r.checagens = operacionais.length;
    const g1 = await registrar(operacionais);
    if (!g1.ok) return await fechar('falhou', `registrar: ${g1.erro}`, 'Não deu para gravar os achados no banco.');
    r.achados_operacionais = g1.inseridos;

    // 3) as candidatas do auditor e o teto
    const ca = await rpc(ctx.admin, 'iris_monitor_candidatas', {
      p_org: org.organizacao_id, p_ate: j.ate, p_escopo: ctx.escopo, p_inicio_monitor: org.primeiro_inicio ?? j.desde, p_limite: 300,
    });
    if (ca.error) return await fechar('falhou', `candidatas: ${ca.error}`, 'A leitura das conversas falhou no banco.');
    const cands = lerCandidatas(ca.data);
    r.candidatas = cands.length;
    mensagensIa = cands.reduce((s, c) => s + c.n_ia, 0);
    const { selecionadas, pendentes } = selecionarConversas(cands, ctx.teto, conversasComAchado(operacionais));
    r.selecionadas = selecionadas.length;
    r.pendentes = pendentes;

    const vaiAuditar = selecionadas.length > 0 && (!ctx.dryRun || ctx.auditorNoDry === true);
    if (!vaiAuditar) {
      if (ctx.dryRun) r.pendentes = cands.length;
      return await fechar('ok', null, null);
    }
    // sem chave do Gemini com conversa para conferir = auditor cego
    if (!ctx.auditor) {
      r.pendentes = cands.length;
      const e = classificarErroGemini('sem_api_key');
      return await fechar('falhou', 'auditor: sem_api_key', e.motivo);
    }

    // 4) o auditor, conversa a conversa (até `concorrencia` juntas, dentro do orçamento)
    const fila: Candidata[] = [...selecionadas];
    const orcamento = ctx.orcamentoMs ?? ORCAMENTO_MS;
    let parar: ErroGemini | null = null;
    let errosSeguidos = 0;
    let ultimoErro = '';
    let feitas = 0;

    const auditarUma = async (c: Candidata): Promise<void> => {
      const cv = await rpc(ctx.admin, 'iris_monitor_conversa', {
        p_conversa: c.conversa_id, p_desde: c.desde_auditar, p_ate: j.ate, p_contexto: CONTEXTO_MSGS, p_max: MAX_MSGS_AUDITAR,
      });
      const conversa = cv.error ? null : lerConversa(cv.data);
      if (!conversa) { r.erros_auditor++; ultimoErro = `conversa: ${cv.error ?? erroDe(cv.data) ?? 'torta'}`; return; }
      const pedido = montarPedido(conversa);
      if (pedido.transcricao.nAuditar === 0) {
        // nada da IA no intervalo (a mensagem saiu antes do /clean, por exemplo): só marca a cobertura
        if (!ctx.dryRun) await rpc(ctx.admin, 'iris_monitor_cobertura_marcar', { p_ciclo: r.ciclo_id, p_conversas: [c.conversa_id], p_ate: j.ate });
        feitas++;
        return;
      }
      let resp;
      try {
        resp = await ctx.auditor!(pedido);
      } catch (e) {
        const cls = classificarErroGemini(curto(e));
        r.erros_auditor++;
        ultimoErro = curto(e);
        if (cls.fatal) { parar = parar ?? cls; return; }
        errosSeguidos++;
        if (deveParar(errosSeguidos)) parar = parar ?? { tipo: cls.tipo, fatal: true, motivo: `${cls.motivo} (3 conversas seguidas).` };
        return;
      }
      tokensIn += resp.tokensIn || 0;
      tokensOut += resp.tokensOut || 0;
      if (resp.modelo) modeloUsado = resp.modelo;
      const v = validarRespostaAuditor(resp.json, pedido.transcricao, c.conversa_id);
      r.descartados += v.descartados.length;
      if (!v.valido) {
        r.erros_auditor++;
        ultimoErro = 'resposta_invalida';
        errosSeguidos++;
        if (deveParar(errosSeguidos)) parar = parar ?? { tipo: 'resposta', fatal: true, motivo: 'O auditor devolveu respostas que não deu para ler em 3 conversas seguidas.' };
        return;
      }
      errosSeguidos = 0;
      const g = await registrar(v.achados);
      if (!g.ok) { r.erros_auditor++; ultimoErro = `registrar: ${g.erro}`; return; }
      r.achados_auditor += ctx.dryRun ? v.achados.length : g.inseridos;
      if (!ctx.dryRun) {
        const cb = await rpc(ctx.admin, 'iris_monitor_cobertura_marcar', { p_ciclo: r.ciclo_id, p_conversas: [c.conversa_id], p_ate: j.ate });
        if (cb.error) ultimoErro = `cobertura: ${cb.error}`;
      }
      r.analisadas++;
      r.mensagens_analisadas += pedido.transcricao.nAuditar;
      feitas++;
    };

    const trabalhador = async () => {
      while (fila.length && !parar && agora() - t0 < orcamento) {
        const c = fila.shift()!;
        await auditarUma(c);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(ctx.concorrencia ?? CONCORRENCIA, 8)) }, trabalhador));
    r.pendentes = pendentes + (selecionadas.length - feitas);

    if (parar) {
      const p = parar as ErroGemini;
      return await fechar('falhou', `auditor ${p.tipo}: ${ultimoErro}`.slice(0, 480), p.motivo);
    }
    return await fechar('ok', ultimoErro ? `aviso: ${ultimoErro}`.slice(0, 480) : null, null);
  } catch (e) {
    return await fechar('falhou', `inesperado: ${curto(e)}`, 'O monitor parou com um erro inesperado.');
  }
}
