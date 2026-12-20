// tick.ts — a RODADA do follow-up (cron a cada 15 min → index.ts). IO com o cliente do Supabase e o envio entrando
// por parâmetro: os testes (tests/tick_test.ts) passam falsos. Nunca lança: erro de leitura = não manda nada (falha
// para o lado seguro) e o lease solta.
//
// UMA RODADA:
//  1. iris_followup_reivindicar: os follow-ups devidos dos números com a Iris ligada, com advisory lock do tick e
//     lease por follow-up (dry_run: só lê, não grava nada);
//  2. para cada um, na ordem: o CALENDÁRIO (logica.ts: dias 1, 3 e 6; concluir/expirar) → o INTERRUPTOR (iris_config
//     + iris_ativa_para: "só teste" = numeros_teste) → os ecos atrasados do toque anterior → as GUARDAS do banco
//     (iris_followup_motivo_nao_tocar: opt-out, irritação, fechado, NE, cliente respondeu, humano, número, horário,
//     já tocou hoje, teto 1/dia e 3/semana) → o FREIO do número (bot_freio_canal; número de teste passa) → os
//     TEXTOS (iris_textos: rascunho só no número de teste) → o ENVIO;
//  3. o TOQUE = 3 mensagens, nesta ordem: a saudação curta em texto (F08/F09/F10, com o nome e 1 emoji) → a nota de
//     voz da Iris (F01–F06 pela campanha) → a pergunta de encerramento (F07, N7) com "Senhora"/"Senhor"/o nome;
//  4. sem o áudio (rascunho fora do teste, sem arquivo, arquivo inválido): NADA sai para cliente real (a saudação e a
//     pergunta sozinhas ficariam sem sentido) e fica o evento followup_sem_audio; no NÚMERO DE TESTE o texto do
//     áudio vai como texto marcado "[rascunho]";
//  5. depois do envio: iris_followup_registrar_toque. Só a 1ª mensagem do toque leva metadados.nudge (o teto da
//     casa — toques_automaticos — conta UM toque, não três).
import { lerIrisConfig, ehNumeroDeTeste, ehOgg, paraBase64, lerFeriados, AUDIO_MAX_BYTES, BUCKET_AUDIO } from '../bot-runner/iris_robo.ts';
import { adotarEco, adotarIncertos, ehEnvioIncerto, lerIncertos, type EnvioIncerto } from '../bot-runner/envio_incerto.ts';
import {
  PERGUNTA_ENCERRAMENTO, SAUDACOES, audioDoToque, decidirCalendario, lerItens, montarTexto, primeiroNome, saudacaoDoToque,
  textoRascunhoDoAudio, tratamento, type ItemFollowUp,
} from './logica.ts';

// deno-lint-ignore no-explicit-any
type Admin = any;
export interface Enviado { key?: { id?: string } }
export interface EnviadorFollowUp {
  sendText(numero: string, texto: string): Promise<Enviado>;
  sendWhatsAppAudio(numero: string, audioBase64: string): Promise<Enviado>;
}

/** Motivos das guardas do banco que ENCERRAM o follow-up (o mesmo CASE de iris_followup_encerrar_por_guarda; o
 *  teste confere). O resto só espera a próxima rodada. */
export const GUARDAS_DEFINITIVAS: ReadonlySet<string> = new Set([
  'optout', 'cliente_respondeu', 'humano_atendendo', 'fechado', 'nao_elegivel', 'irritacao', 'fora_rs',
]);

export const LIMITE_TOQUES_PADRAO = 3;          // toques por rodada (ritmo: nada de rajada)
export const LIMITE_TOQUES_MAXIMO = 10;
export const REIVINDICAR_POR_RODADA = 20;       // os devidos que a rodada olha (os que só esperam soltam na hora)
export const LEASE_SEG = 300;
export const ORCAMENTO_MS = 100_000;            // não começa toque novo depois disto (o pg_net espera 150 s)
export const PAUSAS = Object.freeze({ antesAudioMs: 4_000, antesPerguntaMs: 3_000, entreClientesMs: 15_000 });
export const ESPERA_ECO_MS = 8_000;

export interface CtxTick {
  admin: Admin;
  dryRun: boolean;
  /** o envio pelo transporte do número (index.ts: enviadorDe). null = transporte não suportado */
  enviador: (item: ItemFollowUp) => EnviadorFollowUp | null;
  /** BOT_FREIO_ATIVO === 'sim' (o mesmo portão do bot-runner) */
  freioAtivo?: boolean;
  limite?: unknown;
  agora?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  pausas?: Partial<typeof PAUSAS>;
  esperaEcoMs?: number;
  orcamentoMs?: number;
}

type Resultado = Record<string, unknown> & { id: string; resultado: string };

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)));
const curto = (e: unknown) => String((e as Error)?.message ?? e ?? '').slice(0, 200);

async function rpc(admin: Admin, fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: string | null }> {
  try {
    const { data, error } = await admin.rpc(fn, args);
    return { data, error: error ? String(error.message ?? 'erro') : null };
  } catch (e) {
    return { data: null, error: curto(e) };
  }
}

interface LinhaTexto { id: string; texto: string; tipo: string; selo: string | null; aprovado: boolean; audio_path: string | null; duracao_s: number | null }

async function lerTextos(admin: Admin, ids: string[]): Promise<Map<string, LinhaTexto> | null> {
  try {
    const { data, error } = await admin.from('iris_textos').select('id, texto, tipo, selo, aprovado, audio_path, duracao_s').in('id', ids);
    if (error) return null;
    const m = new Map<string, LinhaTexto>();
    for (const r of (data ?? []) as Array<Record<string, unknown>>) {
      if (typeof r.id !== 'string' || typeof r.texto !== 'string') continue;
      m.set(r.id, {
        id: r.id, texto: r.texto, tipo: String(r.tipo ?? ''), selo: (r.selo as string | null) ?? null, aprovado: r.aprovado === true,
        audio_path: typeof r.audio_path === 'string' && r.audio_path ? r.audio_path : null,
        duracao_s: r.duracao_s != null && Number.isFinite(Number(r.duracao_s)) ? Number(r.duracao_s) : null,
      });
    }
    return m;
  } catch { return null; }
}

/** A cópia do áudio na pasta da organização (a regra do bucket exige o id da org na 1ª pasta para o inbox tocar).
 *  O áudio já na pasta da org não é copiado. Falhou = a mensagem vai sem anexo tocável; o envio não depende disto. */
async function anexoParaInbox(admin: Admin, org: string, audioPath: string, bytes: Uint8Array): Promise<string | null> {
  if (audioPath.startsWith(`${org}/`)) return audioPath;
  const nome = (audioPath.split('/').pop() || 'audio.ogg').replace(/[^\w.-]/g, '');
  const caminho = `${org}/wa-midia/iris-${nome}`;
  try {
    const { error } = await admin.storage.from(BUCKET_AUDIO).upload(caminho, bytes, { contentType: 'audio/ogg', upsert: true });
    return error ? null : caminho;
  } catch { return null; }
}

/** Grava a mensagem enviada (origem 'bot', sem autor). O eco do webhook que chegou ANTES (mesmo id_externo, gravado
 *  como 'telefone') vira a linha do robô — senão ele contaria como gente e encerraria o follow-up na próxima rodada. */
async function gravarMensagem(admin: Admin, item: ItemFollowUp, tipo: 'texto' | 'audio', conteudo: string | null,
                              idExterno: string, meta: Record<string, unknown>): Promise<string | null> {
  try {
    const { data, error } = await admin.from('mensagens').insert({
      organizacao_id: item.organizacao_id, conversa_id: item.conversa_id, direcao: 'saida', tipo, conteudo,
      autor_id: null, origem: 'bot', status: 'enviada', id_externo: idExterno, metadados: meta,
    }).select('id').maybeSingle();
    if (!error) return (data?.id as string | undefined) ?? null;
    if (String(error.code ?? '') !== '23505') return null;
    const { data: up } = await admin.from('mensagens').update({ origem: 'bot', status: 'enviada', metadados: meta })
      .eq('id_externo', idExterno).eq('conversa_id', item.conversa_id).is('autor_id', null).select('id').maybeSingle();
    return (up?.id as string | undefined) ?? null;
  } catch { return null; }
}

interface Envio { ok: boolean; incerto?: EnvioIncerto | null; erro?: string; id_externo?: string | null; mensagem_id?: string | null }

/** Manda UMA mensagem e grava. TIMEOUT do transporte = envio incerto (pode ter saído): procura o eco e o adota; sem
 *  eco ainda, devolve a marca (vai no registro do toque e a rodada seguinte adota). Nunca reenvia. */
async function enviarUma(c: CtxTick, item: ItemFollowUp, destino: string, tipo: 'texto' | 'audio', conteudo: string | null,
                         enviar: () => Promise<Enviado>, meta: Record<string, unknown>, segundos: number | null): Promise<Envio> {
  const inicio = (c.agora ? c.agora() : new Date()).toISOString();
  let idExterno: string | null = null;
  let erro: string | null = null;
  try {
    const r = await enviar();
    idExterno = r?.key?.id ?? null;
    if (!idExterno) erro = 'sem_id_retorno';
  } catch (e) {
    erro = curto(e);
  }
  if (!erro && idExterno) {
    const mensagem_id = await gravarMensagem(c.admin, item, tipo, conteudo, idExterno, meta);
    return { ok: true, id_externo: idExterno, mensagem_id };
  }
  if (ehEnvioIncerto(erro)) {
    const alvo: EnvioIncerto = { tipo, conteudo, em: inicio, segundos, meta };
    const eco = await adotarEco(c.admin, item.conversa_id, alvo, {
      esperarMs: c.esperaEcoMs ?? ESPERA_ECO_MS, sleep: c.sleep, ...(c.agora ? { agora: () => c.agora!().getTime() } : {}),
    });
    return { ok: true, erro: erro ?? undefined, incerto: eco ? null : alvo, mensagem_id: eco?.id ?? null, id_externo: eco?.id_externo ?? null };
  }
  return { ok: false, erro: erro ?? 'falha_envio' };
}

/** UM follow-up reivindicado. Devolve o que aconteceu; sempre solta o lease (registrar_toque, liberar ou encerrar). */
async function processar(c: CtxTick, item: ItemFollowUp, feriados: ReadonlySet<string>, agora: Date): Promise<Resultado> {
  const { admin, dryRun } = c;
  const base = { id: item.id, conversa_id: item.conversa_id };
  const liberar = async (motivo: string, extra: Record<string, unknown> = {}): Promise<Resultado> => {
    if (!dryRun) await rpc(admin, 'iris_followup_liberar', { p_followup: item.id, p_motivo: motivo, p_detalhe: extra });
    return { ...base, resultado: 'esperar', motivo, ...extra };
  };
  const encerrar = async (motivo: string, extra: Record<string, unknown> = {}): Promise<Resultado> => {
    if (dryRun) return { ...base, resultado: 'encerraria', motivo, ...extra };
    const r = await rpc(admin, 'iris_followup_encerrar_por_guarda', { p_followup: item.id, p_motivo: motivo });
    const d = (r.data ?? {}) as Record<string, unknown>;
    return { ...base, resultado: d.encerrado === true ? 'encerrado' : 'esperar', motivo, status: d.status ?? null, ...(r.error ? { erro: r.error } : {}), ...extra };
  };
  const evento = async (tipo: string, detalhe: Record<string, unknown>, textoId: string | null = null) => {
    if (!dryRun) await rpc(admin, 'iris_followup_registrar_evento', { p_followup: item.id, p_tipo: tipo, p_detalhe: detalhe, p_texto_id: textoId });
  };

  try {
    // 1) o calendário
    const cal = decidirCalendario({ inicioEm: item.inicio_em, toquesEnviados: item.toques_enviados, ultimoToqueEm: item.ultimo_toque_em, agora, feriados });
    if (cal.acao === 'concluir') return await encerrar('sem_resposta');
    if (cal.acao === 'expirar') return await encerrar('prazo_expirado');
    if (cal.acao === 'esperar') return await liberar(cal.motivo, cal.proximo ? { proximo: cal.proximo } : {});
    const n = cal.n;

    // 2) o interruptor do número: a trava local (iris_config) vale JUNTO com a iris_ativa_para
    const cfg = lerIrisConfig(item.iris_config);
    if (!cfg.ativo) return await liberar('iris_desligada');
    if (!item.destino || !item.canal_id) return await liberar('sem_destino');
    const ehTeste = ehNumeroDeTeste(item.destino, item.numeros_teste);
    if (cfg.somente_teste && !ehTeste) return await liberar('iris_so_teste');
    const ativa = await rpc(admin, 'iris_ativa_para', { p_canal: item.canal_id, p_telefone: item.destino });
    if (ativa.error || ativa.data !== true) return await liberar(ativa.error ? 'iris_ativa_para_indisponivel' : 'iris_inativa_para_numero');

    // 3) o eco atrasado do toque anterior (TIMEOUT sem eco na hora): adota ANTES da guarda de humano
    if (!dryRun && item.toques_enviados > 0) {
      try {
        const { data: ev } = await admin.from('iris_eventos').select('detalhe, criado_em')
          .eq('conversa_id', item.conversa_id).eq('tipo', 'followup_toque').order('criado_em', { ascending: false }).limit(1);
        const det = ((ev ?? [])[0]?.detalhe ?? {}) as Record<string, unknown>;
        const marcas = lerIncertos(det.incertos);
        if (marcas.length) await adotarIncertos(admin, item.conversa_id, marcas, agora.getTime());
      } catch { /* best-effort */ }
    }

    // 4) as guardas do banco
    const g = await rpc(admin, 'iris_followup_motivo_nao_tocar', { p_followup: item.id });
    if (g.error) return await liberar('guarda_indisponivel', { erro: g.error });
    if (typeof g.data === 'string' && g.data) {
      return GUARDAS_DEFINITIVAS.has(g.data) ? await encerrar(g.data) : await liberar(g.data);
    }

    // 5) o freio do número (rajada derruba número; o de teste passa — volume desprezível)
    if (!ehTeste && c.freioAtivo) {
      const fr = await rpc(admin, 'bot_freio_canal', { p_conversa: item.conversa_id });
      if (fr.error) return await liberar('freio_indisponivel');
      if ((fr.data as { liberado?: unknown } | null)?.liberado === false) return await liberar('freio_canal');
    }

    // 6) o transporte (só Evolution: na API oficial, dias depois da última fala do cliente, só modelo aprovado passa)
    if (item.transporte !== 'evolution' && item.transporte != null) return await liberar('transporte_nao_suportado');
    const env = c.enviador(item);
    if (!env) return await liberar('transporte_nao_suportado');

    // 7) os textos (rascunho só para o número de teste)
    const idAudio = audioDoToque(item.campanha, n);
    const textos = await lerTextos(admin, [...SAUDACOES, idAudio, PERGUNTA_ENCERRAMENTO]);
    if (!textos) return await liberar('textos_indisponiveis');
    const liberado = (id: string) => { const t = textos.get(id); return !!t && (t.aprovado || ehTeste); };
    const idSaud = saudacaoDoToque(n, liberado);
    const tSaud = textos.get(idSaud);
    const tPerg = textos.get(PERGUNTA_ENCERRAMENTO);
    if (!tSaud || !liberado(idSaud) || !tPerg || !liberado(PERGUNTA_ENCERRAMENTO)) return await liberar('texto_indisponivel');
    const tAudio = textos.get(idAudio) ?? null;
    const audioLiberado = !!tAudio && tAudio.tipo === 'audio' && liberado(idAudio);
    let motivoSemAudio: string | null = !tAudio ? 'texto_ausente' : !audioLiberado ? 'rascunho_fora_do_teste'
      : !tAudio.audio_path ? 'sem_arquivo' : null;

    const nome1 = primeiroNome(item.contato_nome);
    const saudacao = montarTexto(tSaud.texto, { primeiro_nome: nome1 });
    const pergunta = montarTexto(tPerg.texto, { tratamento: tratamento(item.contato_nome) });

    // 8) o arquivo do áudio (OGG de verdade, tamanho de áudio curto) — no dry_run não baixa
    let bytes: Uint8Array | null = null;
    if (!motivoSemAudio && !dryRun) {
      try {
        const { data: arq, error: eArq } = await admin.storage.from(BUCKET_AUDIO).download(String(tAudio!.audio_path));
        if (eArq || !arq) motivoSemAudio = 'arquivo_indisponivel';
        else {
          bytes = new Uint8Array(await arq.arrayBuffer());
          if (!ehOgg(bytes) || bytes.length > AUDIO_MAX_BYTES) { motivoSemAudio = 'arquivo_invalido'; bytes = null; }
        }
      } catch { motivoSemAudio = 'arquivo_indisponivel'; }
    }
    if (motivoSemAudio) {
      // cliente real: sem o áudio, o toque não sai (a saudação e a pergunta sozinhas não têm sentido). O banco registra
      // followup_sem_audio uma vez por dia (iris_followup_liberar), não a cada 15 min
      if (!ehTeste) return await liberar('sem_audio', { texto_id: idAudio, sem_audio: motivoSemAudio, n });
      await evento('followup_sem_audio', { motivo: motivoSemAudio, texto_id: idAudio, n, numero_teste: true }, idAudio);
    }
    const rascunhoAudio = motivoSemAudio && tAudio ? textoRascunhoDoAudio(tAudio.texto) : null;

    const plano = {
      n, dia: cal.dia, numero_teste: ehTeste, saudacao: { texto_id: idSaud, texto: saudacao },
      audio: motivoSemAudio ? { texto_id: idAudio, sem_audio: motivoSemAudio, rascunho: rascunhoAudio } : { texto_id: idAudio, aprovado: tAudio!.aprovado },
      pergunta: { texto_id: PERGUNTA_ENCERRAMENTO, texto: pergunta },
    };
    if (dryRun) return { ...base, resultado: 'simulado', plano };

    // 9) o envio: saudação → nota de voz (ou o rascunho, só no teste) → pergunta
    const sleep = c.sleep ?? dormir;
    const p = { ...PAUSAS, ...(c.pausas ?? {}) };
    // metadados.iris: o mesmo formato da retomada do robô (a IA lê iris.transcricao quando volta a atender)
    const metaBase = (peca: string, textoId: string, t: LinhaTexto | null | undefined, transcricao: string | null = null) => ({
      fluxo: 'iris_followup',
      iris: {
        tipo: 'followup', followup_id: item.id, n, peca, texto_id: textoId, selo: t?.selo ?? null, aprovado: t?.aprovado === true,
        ...(transcricao ? { transcricao } : {}),
      },
    });
    const incertos: EnvioIncerto[] = [];
    const enviados: Array<Record<string, unknown>> = [];

    const m1 = await enviarUma(c, item, item.destino, 'texto', saudacao, () => env.sendText(item.destino!, saudacao), {
      ...metaBase('saudacao', idSaud, tSaud),
      // toque automático: entra no teto de 1 por dia e 3 por semana (toques_automaticos lê metadados ? 'nudge') — UMA vez
      nudge: { tipo: 'iris_followup', n, followup_id: item.id },
    }, null);
    if (!m1.ok) {
      await evento('followup_falha_envio', { n, peca: 'saudacao', erro: m1.erro ?? null });
      return await liberar('falha_envio', { erro: m1.erro });
    }
    if (m1.incerto) incertos.push(m1.incerto);
    enviados.push({ peca: 'saudacao', texto_id: idSaud, id_externo: m1.id_externo ?? null, mensagem_id: m1.mensagem_id ?? null, incerto: !!m1.incerto });

    await sleep(p.antesAudioMs);
    let m2: Envio;
    let audioSaiu = false;
    if (bytes) {
      const anexo = await anexoParaInbox(admin, item.organizacao_id, String(tAudio!.audio_path), bytes);
      const seg = tAudio!.duracao_s;
      const b64 = paraBase64(bytes);
      m2 = await enviarUma(c, item, item.destino, 'audio', null, () => env.sendWhatsAppAudio(item.destino!, b64), {
        ...metaBase('audio', idAudio, tAudio, tAudio!.texto),
        ...(anexo ? { anexo_path: anexo } : {}), mime: 'audio/ogg', nome: `iris-${idAudio}.ogg`, tamanho: bytes.length, ptt: true,
        ...(seg != null ? { seconds: seg } : {}),
        audio_path: tAudio!.audio_path,
      }, seg);
      audioSaiu = m2.ok;
    } else {
      // só chega aqui no número de teste: o texto do áudio, marcado como rascunho
      const r = rascunhoAudio ?? textoRascunhoDoAudio('(áudio sem texto)');
      m2 = await enviarUma(c, item, item.destino, 'texto', r, () => env.sendText(item.destino!, r), metaBase('rascunho_audio', idAudio, tAudio), null);
    }
    if (m2.incerto) incertos.push(m2.incerto);
    enviados.push({ peca: bytes ? 'audio' : 'rascunho_audio', texto_id: idAudio, ok: m2.ok, id_externo: m2.id_externo ?? null, mensagem_id: m2.mensagem_id ?? null, erro: m2.erro ?? null });

    let m3: Envio | null = null;
    if (m2.ok) {
      await sleep(p.antesPerguntaMs);
      m3 = await enviarUma(c, item, item.destino, 'texto', pergunta, () => env.sendText(item.destino!, pergunta), metaBase('pergunta', PERGUNTA_ENCERRAMENTO, tPerg), null);
      if (m3.incerto) incertos.push(m3.incerto);
      enviados.push({ peca: 'pergunta', texto_id: PERGUNTA_ENCERRAMENTO, ok: m3.ok, id_externo: m3.id_externo ?? null, mensagem_id: m3.mensagem_id ?? null, erro: m3.erro ?? null });
    }
    const parcial = !m2.ok || !m3?.ok;
    if (parcial) await evento('followup_envio_parcial', { n, enviados });

    // 10) o registro do toque (a saudação chegou: conta — nunca vai de novo no mesmo dia)
    const reg = await rpc(admin, 'iris_followup_registrar_toque', {
      p_followup: item.id, p_n: n, p_texto_id: audioSaiu ? idAudio : null,
      p_detalhe: { dia: cal.dia, numero_teste: ehTeste, sem_audio: motivoSemAudio, parcial, enviados, incertos },
    });
    return { ...base, resultado: parcial ? 'enviado_parcial' : 'enviado', n, registro: reg.data ?? null, ...(reg.error ? { erro_registro: reg.error } : {}) };
  } catch (e) {
    return await liberar('erro_interno', { erro: curto(e) });
  }
}

/** A rodada inteira. */
export async function rodarTick(c: CtxTick): Promise<Record<string, unknown>> {
  const { admin, dryRun } = c;
  const t0 = Date.now();
  const relogio = () => (c.agora ? c.agora() : new Date());
  const lim = Number(c.limite);
  const limite = Number.isFinite(lim) && lim > 0 ? Math.min(Math.round(lim), LIMITE_TOQUES_MAXIMO) : LIMITE_TOQUES_PADRAO;
  const orcamento = c.orcamentoMs ?? ORCAMENTO_MS;
  const sleep = c.sleep ?? dormir;
  const p = { ...PAUSAS, ...(c.pausas ?? {}) };

  const r = await rpc(admin, 'iris_followup_reivindicar', { p_limite: REIVINDICAR_POR_RODADA, p_lease_seg: LEASE_SEG, p_reivindicar: !dryRun });
  if (r.error) return { ok: false, dry_run: dryRun, erro: r.error };
  if ((r.data as { ocupado?: unknown } | null)?.ocupado === true) return { ok: true, dry_run: dryRun, skipped: 'tick_ocupado' };
  const itens = lerItens(r.data);
  if (!itens.length) return { ok: true, dry_run: dryRun, itens: 0, processados: [] };

  const soltar = async (lista: ItemFollowUp[]) => { if (!dryRun) for (const it of lista) await rpc(admin, 'iris_followup_liberar', { p_followup: it.id, p_motivo: null }); };
  const fer = await rpc(admin, 'dash_v5s_feriados', {});
  const feriados = fer.error ? null : lerFeriados(fer.data);
  if (!feriados) { await soltar(itens); return { ok: true, dry_run: dryRun, skipped: 'feriados_indisponiveis' }; }

  const processados: Resultado[] = [];
  let toques = 0;
  for (let i = 0; i < itens.length; i++) {
    const it = itens[i];
    if (toques >= limite || Date.now() - t0 > orcamento) {
      await soltar(itens.slice(i));
      processados.push(...itens.slice(i).map((x) => ({ id: x.id, conversa_id: x.conversa_id, resultado: 'adiado' })));
      break;
    }
    const res = await processar(c, it, feriados, relogio());
    processados.push(res);
    if (res.resultado === 'enviado' || res.resultado === 'enviado_parcial' || res.resultado === 'simulado') {
      toques++;
      // ritmo entre clientes (dry_run não espera; depois do último toque da rodada, também não)
      if (!dryRun && toques < limite && i < itens.length - 1) await sleep(p.entreClientesMs);
    }
  }
  return { ok: true, dry_run: dryRun, itens: itens.length, toques, processados };
}
