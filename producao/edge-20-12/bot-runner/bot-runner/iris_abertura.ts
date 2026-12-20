// iris_abertura.ts — a ABERTURA DA IRIS no robô (dono 13/11: "a Iris já precisa mandar áudio já de início… a
// enrolação é muito grande… deixar o cliente engatilhado para não nos deixar no vácuo").
//
// O QUE É: no 1º contato (conversa SEM passo), em vez da imagem/vídeo + pergunta SIM/NÃO, o runner manda UMA nota de
// voz GRAVADA da Iris (iris_textos, a que o dono ouviu e escolheu: B no empréstimo, J no juros) e, embaixo, o gancho
// em texto (o pedido do nome, texto do dono). O motor (fluxo_video.ts) só decide "aqui entra o áudio"; este módulo
// confere se PODE sair e grava a mensagem. Nome → CPF → benefício seguem o MESMO trilho de sempre, com os textos de
// sempre, e o fecho (Lead Qualificado, etiqueta, distribuição, sessão da Iris) não muda.
//
// LIGA POR CANAL, pelo jsonb: bot_canal_config.mensagens.<fluxo>.iris_abertura = '<id em iris_textos>'. Sem a chave,
// nada muda (testes de equivalência em tests/iris_abertura_test.ts).
//
// QUANDO NÃO SAI (a abertura volta a ser a de sempre — NUNCA silêncio, NUNCA áudio sem a Iris atender): Iris desligada
// no número; "só teste" fora de numeros_teste; iris_ativa_para negou (escopo da Iris); texto ausente/sem áudio;
// rascunho (aprovado=false) fora do número de teste; arquivo que não baixa ou não é OGG/Opus de tamanho de áudio curto.
import { ehNumeroDeTeste, lerIrisConfig, ehOgg, paraBase64, BUCKET_AUDIO, AUDIO_MAX_BYTES, lerDestino, copiaParaInbox, gravarMensagem, dentroDoHorarioIris, lerFeriadosDoBanco } from './iris_robo.ts';
import { adotarEco, ehEnvioIncerto, juntarIncertos, lerIncertos, type EnvioIncerto } from './envio_incerto.ts';
import { lerPendente } from './envio_pendente.ts';

// deno-lint-ignore no-explicit-any
type Admin = any;

export interface AberturaIrisPronta {
  textoId: string;
  bytes: Uint8Array;
  transcricao: string | null;
  selo: string | null;
  aprovado: boolean;
  audioPath: string;
  duracaoS: number | null;
}
export type PreparoAbertura = { ok: true; pronta: AberturaIrisPronta } | { ok: false; motivo: string };

/** Confere TUDO antes de a abertura sair. Nunca lança. */
export async function prepararAberturaIris(
  admin: Admin, p: { conv: { canal_id: string; contato_id: string }; textoId: string },
): Promise<PreparoAbertura> {
  const nao = (motivo: string): PreparoAbertura => ({ ok: false, motivo });
  // só um id de fala fixa da Iris (T + 2 dígitos, o formato que o ia-sdr lê em irisFalaDa): id torto não vira "abertura"
  if (!/^T\d{2}$/.test(p.textoId)) return nao('id_invalido');
  try {
    const { data: cfgRow, error: eCfg } = await admin.from('bot_canal_config')
      .select('iris_config, numeros_teste').eq('canal_id', p.conv.canal_id).maybeSingle();
    if (eCfg) return nao('iris_config_indisponivel');
    const cfg = lerIrisConfig(cfgRow?.iris_config);
    if (!cfg.ativo) return nao('iris_desligada');
    const destino = await lerDestino(admin, p.conv.contato_id);
    if (!destino) return nao('sem_destino');
    const ehTeste = ehNumeroDeTeste(destino, cfgRow?.numeros_teste);
    if (cfg.somente_teste && !ehTeste) return nao('iris_so_teste');
    const { data: ativa, error: eAtiva } = await admin.rpc('iris_ativa_para', { p_canal: p.conv.canal_id, p_telefone: destino });
    if (eAtiva || ativa !== true) return nao(eAtiva ? 'iris_ativa_para_indisponivel' : 'iris_inativa_para_numero');

    const { data: tx, error: eTx } = await admin.from('iris_textos')
      .select('id, texto, tipo, selo, aprovado, audio_path, duracao_s').eq('id', p.textoId).maybeSingle();
    if (eTx) return nao('iris_textos_indisponivel');
    if (!tx) return nao('texto_ausente');
    if (tx.tipo !== 'audio' || !tx.audio_path) return nao('texto_sem_audio');
    if (tx.aprovado !== true && !ehTeste) return nao('rascunho_fora_do_teste');

    const { data: arq, error: eArq } = await admin.storage.from(BUCKET_AUDIO).download(String(tx.audio_path));
    if (eArq || !arq) return nao('audio_indisponivel');
    const bytes = new Uint8Array(await arq.arrayBuffer());
    if (!ehOgg(bytes) || bytes.length > AUDIO_MAX_BYTES) return nao('audio_invalido');

    const dur = typeof tx.duracao_s === 'number' ? tx.duracao_s : (tx.duracao_s != null ? Number(tx.duracao_s) : null);
    return {
      ok: true,
      pronta: {
        textoId: p.textoId, bytes, transcricao: typeof tx.texto === 'string' ? tx.texto : null,
        selo: typeof tx.selo === 'string' ? tx.selo : null, aprovado: tx.aprovado === true,
        audioPath: String(tx.audio_path), duracaoS: Number.isFinite(dur as number) ? dur : null,
      },
    };
  } catch {
    return nao('erro_interno');
  }
}

/** 14/11 (dono: "quem ficou sem resposta… responde, pede desculpa pela demora"): a REABERTURA marca a conversa com
 *  dados_qualificacao.iris_abertura_desculpa = true e a abertura sai com o gêmeo do mesmo áudio que pede desculpa pela
 *  demora (T80 → T85 empréstimo; T81 → T86 juros). Só vale se o gêmeo está pronto (existe, tem áudio, aprovado ou número
 *  de teste); senão a abertura normal (T80/T81) sai — a conversa nunca fica sem a Iris por falta do gêmeo. */
export const ABERTURA_COM_DESCULPA: Readonly<Record<string, string>> = Object.freeze({ T80: 'T85', T81: 'T86' });
/** motivos em que vale tentar a abertura normal no lugar do gêmeo com desculpa */
export const MOTIVOS_SEM_GEMEO: ReadonlySet<string> = new Set([
  'texto_ausente', 'texto_sem_audio', 'rascunho_fora_do_teste', 'audio_indisponivel', 'audio_invalido', 'iris_textos_indisponivel',
]);

/** A Iris PODE atender esta conversa? As mesmas leituras do prepararAberturaIris (Iris ligada no número, "só teste", iris_ativa_para),
 *  sem o áudio. A abertura B em texto (teste A/B de 14/11) só vale com a Iris ligada: a bolha diz "Me chamo Iris". Nunca lança. */
export async function irisPodeAtender(admin: Admin, p: { conv: { canal_id: string; contato_id: string } }): Promise<{ ok: true } | { ok: false; motivo: string }> {
  const nao = (motivo: string) => ({ ok: false as const, motivo });
  try {
    const { data: cfgRow, error: eCfg } = await admin.from('bot_canal_config').select('iris_config, numeros_teste').eq('canal_id', p.conv.canal_id).maybeSingle();
    if (eCfg) return nao('iris_config_indisponivel');
    const cfg = lerIrisConfig(cfgRow?.iris_config);
    if (!cfg.ativo) return nao('iris_desligada');
    const destino = await lerDestino(admin, p.conv.contato_id);
    if (!destino) return nao('sem_destino');
    if (cfg.somente_teste && !ehNumeroDeTeste(destino, cfgRow?.numeros_teste)) return nao('iris_so_teste');
    const { data: ativa, error: eAtiva } = await admin.rpc('iris_ativa_para', { p_canal: p.conv.canal_id, p_telefone: destino });
    if (eAtiva || ativa !== true) return nao(eAtiva ? 'iris_ativa_para_indisponivel' : 'iris_inativa_para_numero');
    return { ok: true };
  } catch {
    return nao('erro_interno');
  }
}

/** Os metadados da mensagem da abertura (o que o inbox toca + o que o ia-sdr lê para NÃO se apresentar de novo:
 *  metadados.iris.apresentacao = true; o texto_id fica em "usados"). Sem 'nudge': NÃO é toque automático, é resposta
 *  ao cliente que acabou de chamar (não entra no teto de 1 por dia / 3 por semana). */
export function metadadosAberturaIris(
  p: AberturaIrisPronta, o: { fluxoMeta: string; etapa: string; anexoPath: string | null },
): Record<string, unknown> {
  return {
    fluxo: o.fluxoMeta, etapa: o.etapa,
    ...(o.anexoPath ? { anexo_path: o.anexoPath } : {}), mime: 'audio/ogg', nome: `iris-${p.textoId}.ogg`, tamanho: p.bytes.length,
    ptt: true, ...(p.duracaoS != null ? { seconds: p.duracaoS } : {}),
    iris: {
      tipo: 'abertura', etapa: 'robo_abertura', texto_id: p.textoId, selo: p.selo, aprovado: p.aprovado,
      transcricao: p.transcricao, audio_path: p.audioPath, apresentacao: true,
    },
  };
}

/** Cópia do áudio na pasta da organização (o inbox toca) + a linha da mensagem. Falhar aqui NUNCA desfaz o envio. */
export async function gravarAberturaIris(
  admin: Admin, conv: { id: string; organizacao_id: string }, idExterno: string,
  p: AberturaIrisPronta, o: { fluxoMeta: string; etapa: string },
): Promise<string | null> {
  const anexo = await copiaParaInbox(admin, conv.organizacao_id, p.audioPath, p.bytes);
  return await gravarMensagem(admin, conv as Parameters<typeof gravarMensagem>[1], idExterno, metadadosAberturaIris(p, { ...o, anexoPath: anexo }));
}

export type EnvioAudioAbertura =
  | { res: 'enviado'; idExterno: string; mensagemId: string | null; ecoAdotado: boolean }
  | { res: 'incerto'; erro: string; alvo: EnvioIncerto }
  | { res: 'falhou'; erro: string };

/** O PRÉ-PASSO da abertura: manda a nota de voz (base64: a Evolution recusa link no sendWhatsAppAudio). Roda UMA vez
 *  por conversa (o runner marca antes) e ANTES do motor, para o runner poder voltar à abertura de sempre se ele falhar.
 *   - enviado: o transporte devolveu id (ou o eco apareceu logo depois de um TIMEOUT);
 *   - incerto: TIMEOUT sem eco — pode ter saído. Nunca reenvia: o eco que aparecer depois é adotado pela marca
 *     envio_incerto, e o funil segue como segue com mídia (o gancho sai e o passo grava);
 *   - falhou: erro CERTO (HTTP, sem id) — nada saiu; o runner abre como sempre abriu (nunca silêncio). */
export async function enviarAudioAberturaIris(c: {
  admin: Admin; conv: { id: string; organizacao_id: string };
  tx: { sendWhatsAppAudio(numero: string, audio: string, quoted?: unknown, mime?: string): Promise<{ key?: { id?: string } }> };
  destino: string; pronta: AberturaIrisPronta; fluxoMeta: string; etapa: string; esperaEcoMs?: number;
}): Promise<EnvioAudioAbertura> {
  const inicio = new Date().toISOString();   // o eco desta tentativa não é anterior a isto
  let idExterno: string | null = null;
  try {
    const sent = await c.tx.sendWhatsAppAudio(c.destino, paraBase64(c.pronta.bytes), undefined, 'audio/ogg');
    idExterno = sent?.key?.id ?? null;
    if (!idExterno) throw new Error('sem_id_retorno');
  } catch (e) {
    const erro = String((e as Error)?.message ?? 'falha_envio').slice(0, 300);
    // resposta 2xx SEM id: a Evolution pode ter enfileirado a nota de voz — tratar como TIMEOUT (incerto), nunca como falha
    // certa (senão a abertura de sempre sai por cima de um áudio que chegou)
    if (!ehEnvioIncerto(erro) && erro !== 'sem_id_retorno') return { res: 'falhou', erro };
    const alvo: EnvioIncerto = {
      tipo: 'audio', conteudo: null, em: inicio, segundos: c.pronta.duracaoS,
      meta: metadadosAberturaIris(c.pronta, { fluxoMeta: c.fluxoMeta, etapa: c.etapa, anexoPath: null }),
    };
    const eco = await adotarEco(c.admin, c.conv.id, alvo, { esperarMs: c.esperaEcoMs ?? 8_000 });
    if (eco) return { res: 'enviado', idExterno: eco.id_externo ?? '', mensagemId: eco.id ?? null, ecoAdotado: true };
    return { res: 'incerto', erro, alvo };
  }
  const mensagemId = await gravarAberturaIris(c.admin, c.conv, idExterno, c.pronta, { fluxoMeta: c.fluxoMeta, etapa: c.etapa });
  return { res: 'enviado', idExterno, mensagemId, ecoAdotado: false };
}

// =====================================================================================================================
// O LEMBRETE (13/11, dono: "prepara o lembrete" para quem ouviu o áudio da Iris e não respondeu)
//
// UMA mensagem de TEXTO, no máximo, para quem a Iris abriu (dados.iris_abertura_ok) e que continua parado no pedido do
// nome sem ter escrito nada depois. Texto, e não áudio, por duas razões: a regra "nunca 2 áudios da Iris seguidos sem
// o cliente responder" e o jeito do dono (áudio leva a fala, o texto é o gancho curto).
//
// POR QUE NÃO USA A RETOMADA DE SEMPRE (iris_robo.ts): a regra do banco (iris_motivo_nao_tocar 'retomada') EXCLUI de
// propósito quem "só mandou a mensagem do anúncio e nunca respondeu" ('nunca_respondeu') — exatamente este público —,
// e a retomada só manda áudio. Aqui valem as proibições gerais do banco (iris_pode_tocar 'agendamento': opt-out,
// irritado, fechado, não elegível, fora do RS, Iris desligada para o número) + o TETO DE TOQUES do contato
// (toque_automatico_permitido: 1 por dia, 3 por semana — o lembrete CONFERE o teto mas NÃO o consome) + os limites daqui.
//
// LIMITES: liga por número (iris_config.lembrete_abertura === true; sem a chave nada roda); seg–sex 9h–18h (sem
// feriado); só depois de lembrete_min (30 min) de silêncio e só dentro de 22 h da última fala do cliente (a janela de
// 24 h do WhatsApp, com folga); no máximo lembrete_por_hora (6) por número por hora; UMA vez por conversa (marca
// gravada ANTES do envio); rascunho (aprovado=false) só vai para número de teste; a varredura manda 1 por rodada.
// =====================================================================================================================

/** O texto do lembrete de cada abertura: T80 (empréstimo) → T82; T81 (juros) → T83. */
export const LEMBRETE_POR_ABERTURA: Readonly<Record<string, string>> = Object.freeze({ T80: 'T82', T81: 'T83', T85: 'T82', T86: 'T83' });
export const LEMBRETE_ETAPA = 'robo_lembrete_nome';
export const LEMBRETE_MIN_PADRAO = 30;
export const LEMBRETE_JANELA_H_PADRAO = 22;
export const LEMBRETE_JANELA_MS = LEMBRETE_JANELA_H_PADRAO * 60 * 60_000;
export const LEMBRETE_POR_HORA_PADRAO = 6;
export const LEMBRETE_TENTATIVAS_POR_RODADA = 10;
export const LEMBRETE_TENTATIVAS_POR_CANAL = 3;

export interface LembreteConfig { ligado: boolean; minutos: number; porHora: number; janelaH: number }
/** iris_config do número → regras do lembrete. Só o booleano JSON true liga (a string "true" não). */
export function lerLembreteConfig(v: unknown): LembreteConfig {
  const o = (v && typeof v === 'object' && !Array.isArray(v)) ? v as Record<string, unknown> : {};
  const n = (x: unknown, pad: number, min: number, max: number) => (typeof x === 'number' && Number.isFinite(x) && x > 0) ? Math.min(Math.max(Math.round(x), min), max) : pad;
  return {
    ligado: o.lembrete_abertura === true, minutos: n(o.lembrete_min, LEMBRETE_MIN_PADRAO, 5, 240), porHora: n(o.lembrete_por_hora, LEMBRETE_POR_HORA_PADRAO, 1, 20),
    // até quantas horas depois da última fala do cliente o lembrete ainda vale (22 = a janela de 24 h do WhatsApp com folga; o dono pode alargar)
    janelaH: n(o.lembrete_janela_h, LEMBRETE_JANELA_H_PADRAO, 1, 72),
  };
}

export interface EntradaLembrete {
  passo: unknown;                       // dados_qualificacao.passo_<prefixo>
  abertura: unknown;                    // dados_qualificacao.iris_abertura_ok
  aberturaTexto: unknown;               // dados_qualificacao.iris_abertura_texto
  tentativas: unknown;                  // dados_qualificacao.iris_robo
  pendente: unknown;                    // dados_qualificacao.envio_pendente_<prefixo>
  ultimaSaida: { em: string; doRobo: boolean } | null;
  ultimaEntradaEm: string | null;
  /** dados_qualificacao.iris_abertura_em: quando a Iris abriu (marca gravada antes do áudio) */
  aberturaEm?: string | null;
  agora: Date;
  feriados: ReadonlySet<string>;
  minutos: number;
  /** janela em ms da última fala do cliente (default: LEMBRETE_JANELA_MS) */
  janelaMs?: number;
}
export type DecisaoLembrete =
  | { acao: 'enviar'; textoId: string; parado_ms: number }
  | { acao: 'nada'; motivo: string; definitivo: boolean };

/** A decisão (pura): vale mandar o lembrete AGORA? */
export function decidirLembrete(e: EntradaLembrete, prefixoPendente = ''): DecisaoLembrete {
  const nada = (motivo: string, definitivo = false): DecisaoLembrete => ({ acao: 'nada', motivo, definitivo });
  if (e.passo !== 'aguardando_nome') return nada('fora_do_passo');
  if (e.abertura !== true) return nada('nao_aberta_pela_iris', true);
  const textoId = LEMBRETE_POR_ABERTURA[String(e.aberturaTexto ?? '')];
  if (!textoId) return nada('sem_lembrete_para_a_abertura', true);
  const tent = (e.tentativas && typeof e.tentativas === 'object') ? e.tentativas as Record<string, unknown> : {};
  if (tent[textoId] != null) return nada('ja_tentou', true);
  const pend = lerPendente(e.pendente);
  if (pend && pend.passo === e.passo) return nada('pergunta_nao_chegou');
  if (!e.ultimaSaida) return nada('sem_fala_do_robo', true);
  if (!e.ultimaSaida.doRobo) return nada('ultima_fala_nao_e_do_robo', true);
  const saidaMs = Date.parse(e.ultimaSaida.em);
  if (!Number.isFinite(saidaMs)) return nada('sem_fala_do_robo', true);
  const entradaMs = e.ultimaEntradaEm ? Date.parse(e.ultimaEntradaEm) : Number.NaN;
  if (!Number.isFinite(entradaMs)) return nada('sem_fala_do_cliente', true);
  // o cliente escreveu DEPOIS da nossa última fala: ele respondeu (ou o robô ainda não processou) — não é silêncio
  if (entradaMs > saidaMs) return nada('cliente_escreveu_depois', true);
  // "sem escrever nada depois" do áudio: a última fala do cliente é ANTERIOR à abertura (a mensagem do anúncio). Quem já
  // respondeu qualquer coisa (uma pergunta, um áudio fora do trilho) não é silêncio e não recebe o lembrete.
  const aberturaMs = e.aberturaEm ? Date.parse(e.aberturaEm) : Number.NaN;
  if (!Number.isFinite(aberturaMs)) return nada('sem_marca_de_abertura', true);
  if (entradaMs > aberturaMs) return nada('cliente_respondeu', true);
  // a janela do WhatsApp conta da última fala do CLIENTE
  if (e.agora.getTime() - entradaMs > (e.janelaMs ?? LEMBRETE_JANELA_MS)) return nada('janela_24h', true);
  if (!dentroDoHorarioIris(e.agora, e.feriados)) return nada('fora_do_horario_iris');
  const parado = e.agora.getTime() - saidaMs;
  if (parado < e.minutos * 60_000) return nada('cedo');
  return { acao: 'enviar', textoId, parado_ms: parado };
}

type Cliente = { sendText(numero: string, texto: string): Promise<{ key?: { id?: string } }> };
export interface CtxLembrete {
  admin: Admin;
  conversaId: string;
  conv: { id: string; organizacao_id: string; contato_id: string; canal_id: string };
  perfil: { prefixo: string; fluxoMeta: string };
  estado: { dados_qualificacao?: unknown };
  tx: Cliente | null;     // null = canal sem transporte utilizável
  dryRun: boolean;
  logRunner: (outcome: string, motivo?: string | null, extra?: Record<string, unknown>) => Promise<void>;
  agora?: () => Date;
  esperaEcoMs?: number;
}

/** O lembrete de UMA conversa. Chamado pelo runner depois de todas as guardas de uma mensagem do cliente (pausa, lock,
 *  humano, bot_pode_atuar, freio). Nunca lança: na dúvida não manda. */
export async function tratarIrisLembrete(c: CtxLembrete): Promise<Record<string, unknown>> {
  const { admin, conversaId, conv, perfil, dryRun } = c;
  const agora = c.agora ? c.agora() : new Date();
  // o estado que o runner leu é de ANTES do lock da conversa: relê agora (já com o lock) para ver a marca de outra execução
  let dq = (c.estado.dados_qualificacao && typeof c.estado.dados_qualificacao === 'object' ? c.estado.dados_qualificacao : {}) as Record<string, unknown>;
  const passo0 = dq[`passo_${perfil.prefixo}`];
  const passoLog = () => (typeof passo0 === 'string' ? passo0 : null);
  const passo = passo0;
  const fim = async (resultado: string, extra: Record<string, unknown> = {}) => {
    await c.logRunner('iris_lembrete', resultado, { dry_run: dryRun, passo: passoLog(), ...extra });
    return { ok: true, iris: 'lembrete', resultado, dry_run: dryRun, conversa_id: conversaId, ...extra };
  };
  try {
    const { data: fresco, error: eFresco } = await admin.from('bot_conversa_estado').select('dados_qualificacao').eq('conversa_id', conversaId).maybeSingle();
    if (eFresco) return await fim('nada', { motivo: 'estado_indisponivel' });
    if (fresco?.dados_qualificacao && typeof fresco.dados_qualificacao === 'object') dq = fresco.dados_qualificacao as Record<string, unknown>;
    // 1) o interruptor do número (a chave do lembrete + a Iris ligada para ESTE telefone)
    const { data: cfgRow, error: eCfg } = await admin.from('bot_canal_config').select('iris_config, numeros_teste').eq('canal_id', conv.canal_id).maybeSingle();
    if (eCfg) return await fim('nada', { motivo: 'iris_config_indisponivel' });
    const cfg = lerIrisConfig(cfgRow?.iris_config);
    const lem = lerLembreteConfig(cfgRow?.iris_config);
    if (!cfg.ativo) return await fim('nada', { motivo: 'iris_desligada' });
    if (!lem.ligado) return await fim('nada', { motivo: 'lembrete_desligado' });
    const destino = await lerDestino(admin, conv.contato_id);
    if (!destino) return await fim('nada', { motivo: 'sem_destino' });
    const ehTeste = ehNumeroDeTeste(destino, cfgRow?.numeros_teste);
    if (cfg.somente_teste && !ehTeste) return await fim('nada', { motivo: 'iris_so_teste' });
    const { data: ativa, error: eAtiva } = await admin.rpc('iris_ativa_para', { p_canal: conv.canal_id, p_telefone: destino });
    if (eAtiva || ativa !== true) return await fim('nada', { motivo: eAtiva ? 'iris_ativa_para_indisponivel' : 'iris_inativa_para_numero' });

    // 2) o relógio e a conversa
    const feriados = await lerFeriadosDoBanco(admin);
    if (!feriados) return await fim('nada', { motivo: 'feriados_indisponiveis' });
    const { data: saidas, error: eS } = await admin.from('mensagens').select('id, origem, autor_id, tipo, criado_em').eq('conversa_id', conversaId).eq('direcao', 'saida').order('criado_em', { ascending: false }).limit(10);
    const { data: entradas, error: eE } = await admin.from('mensagens').select('id, criado_em').eq('conversa_id', conversaId).eq('direcao', 'entrada').order('criado_em', { ascending: false }).limit(1);
    if (eS || eE) return await fim('nada', { motivo: 'mensagens_indisponiveis' });
    const ult = ((saidas ?? []) as Array<Record<string, unknown>>).find((m) => !['sistema', 'nota_interna'].includes(String(m.tipo ?? '')));
    const d = decidirLembrete({
      passo: dq[`passo_${perfil.prefixo}`], abertura: dq.iris_abertura_ok, aberturaTexto: dq.iris_abertura_texto, tentativas: dq.iris_robo,
      pendente: dq[`envio_pendente_${perfil.prefixo}`], aberturaEm: typeof dq.iris_abertura_em === 'string' ? dq.iris_abertura_em : null,
      ultimaSaida: ult ? { em: String(ult.criado_em ?? ''), doRobo: ult.origem === 'bot' && ult.autor_id == null } : null,
      ultimaEntradaEm: ((entradas ?? [])[0]?.criado_em as string | undefined) ?? null,
      agora, feriados, minutos: lem.minutos, janelaMs: lem.janelaH * 3_600_000,
    });
    // situação que não melhora sozinha: marca a conversa e a varredura para de olhá-la (senão ela ficaria na cabeça da fila)
    const pular = async (motivo: string) => {
      const textoPulo = LEMBRETE_POR_ABERTURA[String(dq.iris_abertura_texto ?? '')];
      if (!textoPulo || dryRun) return;
      const atual = (dq.iris_robo && typeof dq.iris_robo === 'object' && !Array.isArray(dq.iris_robo)) ? dq.iris_robo as Record<string, unknown> : {};
      if (atual[textoPulo] != null) return;
      const prox = { ...atual, [textoPulo]: { em: agora.toISOString(), resultado: `pulou:${motivo}` } };
      dq.iris_robo = prox;
      try { await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: null, p_dados: { iris_robo: prox } }); } catch { /* best-effort */ }
    };
    if (d.acao === 'nada') {
      if (d.definitivo && d.motivo !== 'ja_tentou' && d.motivo !== 'nao_aberta_pela_iris' && d.motivo !== 'sem_lembrete_para_a_abertura') await pular(d.motivo);
      return await fim('nada', { motivo: d.motivo });
    }

    // 3) as regras da Iris no banco: as proibições gerais + o teto de toques do contato
    const { data: pode, error: ePode } = await admin.rpc('iris_pode_tocar', { p_conversa: conversaId, p_etapa: LEMBRETE_ETAPA, p_tipo: 'agendamento' });
    if (ePode || pode !== true) {
      if (!ePode) await pular('iris_nao_pode_tocar');
      return await fim('nada', { motivo: ePode ? 'iris_pode_tocar_indisponivel' : 'iris_nao_pode_tocar' });
    }
    const { data: teto, error: eTeto } = await admin.rpc('toque_automatico_permitido', { p_contato: conv.contato_id });
    if (eTeto || teto !== true) return await fim('nada', { motivo: eTeto ? 'teto_indisponivel' : 'teto_toques' });
    // o limite por hora do NÚMERO (ritmo: nunca uma rajada de lembretes)
    const desde = new Date(agora.getTime() - 3_600_000).toISOString();
    const { data: recentes, error: eRec } = await admin.from('mensagens').select('id, conversas!inner(canal_id)')
      .eq('conversas.canal_id', conv.canal_id).eq('direcao', 'saida').gte('criado_em', desde).eq('metadados->iris->>tipo', 'lembrete').limit(100);
    if (eRec) return await fim('nada', { motivo: 'orcamento_indisponivel' });
    if (((recentes ?? []) as unknown[]).length >= lem.porHora) return await fim('nada', { motivo: 'orcamento_hora' });

    // 4) o texto: rascunho só no número de teste
    const { data: tx, error: eTx } = await admin.from('iris_textos').select('id, texto, tipo, selo, aprovado').eq('id', d.textoId).maybeSingle();
    if (eTx) return await fim('nada', { motivo: 'iris_textos_indisponivel', texto_id: d.textoId });
    if (!tx) return await fim('nada', { motivo: 'texto_ausente', texto_id: d.textoId });
    const texto = typeof tx.texto === 'string' ? tx.texto.trim() : '';
    if (tx.tipo !== 'texto' || !texto) return await fim('nada', { motivo: 'texto_invalido', texto_id: d.textoId });
    if (tx.aprovado !== true && !ehTeste) return await fim('nada', { motivo: 'rascunho_fora_do_teste', texto_id: d.textoId });
    if (!c.tx) return await fim('nada', { motivo: 'transporte_nao_suportado', texto_id: d.textoId });
    if (dryRun) return await fim('simulada', { texto_id: d.textoId, aprovado: tx.aprovado === true, parado_min: Math.round(d.parado_ms / 60_000) });

    // 5) marca ANTES de enviar (e confere que gravou): daqui em diante esta conversa nunca recebe este lembrete de novo
    const atual = (dq.iris_robo && typeof dq.iris_robo === 'object' && !Array.isArray(dq.iris_robo)) ? dq.iris_robo as Record<string, unknown> : {};
    const marca = { passo: 'aguardando_nome', em: agora.toISOString(), resultado: 'tentando' };
    const prox = { ...atual, [d.textoId]: marca };
    const { error: eMarca } = await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: null, p_dados: { iris_robo: prox } });
    if (eMarca) return await fim('nada', { motivo: 'marca_nao_gravada', texto_id: d.textoId });
    dq.iris_robo = prox;
    const fecharMarca = async (resultado: string, extra: Record<string, unknown> = {}, dadosExtra: Record<string, unknown> = {}) => {
      dq.iris_robo = { ...prox, [d.textoId]: { ...marca, resultado, ...extra } };
      try { await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: null, p_dados: { iris_robo: dq.iris_robo, ...dadosExtra } }); } catch { /* best-effort: a marca "tentando" já impede o 2º */ }
    };

    // 6) o envio
    const meta: Record<string, unknown> = {
      fluxo: perfil.fluxoMeta, etapa: 'aguardando_nome',
      // SEM 'nudge' DE PROPÓSITO (revisão 13/11): o teto de toques (toques_automaticos lê metadados ? 'nudge') faria quem
      // responde ao lembrete perder o "Podemos iniciar seu caso?", o pós-fluxo e o follow-up da Iris por 24 h (e acenderia
      // precisa_humano 'retorno_manual_teto_de_toques'). O lembrete RESPEITA o teto (confere antes de mandar) mas não o consome.
      iris: { tipo: 'lembrete', etapa: LEMBRETE_ETAPA, texto_id: d.textoId, selo: tx.selo ?? null, aprovado: tx.aprovado === true, transcricao: texto },
    };
    const inicio = new Date().toISOString();   // o eco desta tentativa não é anterior a isto
    let erro: string | null = null;
    let idExterno: string | null = null;
    try {
      const sent = await c.tx.sendText(destino, texto);
      idExterno = sent?.key?.id ?? null;
      if (!idExterno) erro = 'sem_id_retorno';
    } catch (e) {
      erro = String((e as Error)?.message ?? 'falha_envio').slice(0, 300);
    }
    if (!erro && idExterno) {
      const msgId = await gravarMensagemTexto(admin, conv, idExterno, texto, meta);
      await fecharMarca('enviado', { id_externo: idExterno });
      return await fim('enviado', { texto_id: d.textoId, id_externo: idExterno, mensagem_id: msgId });
    }
    // TIMEOUT do transporte (ou 2xx sem id): pode ter saído — nunca reenvia; o eco que aparecer vira a linha do robô
    if (erro === 'sem_id_retorno' || ehEnvioIncerto(erro)) {
      const alvo: EnvioIncerto = { tipo: 'texto', conteudo: texto, em: inicio, meta };
      const eco = await adotarEco(admin, conversaId, alvo, { esperarMs: c.esperaEcoMs ?? 8_000 });
      await fecharMarca(eco ? 'enviado' : 'incerto', { erro }, eco ? {} : { envio_incerto: juntarIncertos(lerIncertos(dq.envio_incerto), [alvo]) });
      return await fim(eco ? 'enviado_apos_timeout' : 'incerto', { texto_id: d.textoId, erro, ...(eco ? { mensagem_id: eco.id } : {}) });
    }
    await fecharMarca('falhou', { erro });
    return await fim('falhou', { texto_id: d.textoId, erro });
  } catch (e) {
    return await fim('nada', { motivo: 'erro_interno', erro: String((e as Error)?.message ?? e).slice(0, 200) });
  }
}

/** A linha da mensagem de texto do lembrete. Se o eco do webhook chegou ANTES (mesmo id_externo, gravado como
 *  'telefone'), a linha dele vira a do robô. */
async function gravarMensagemTexto(
  admin: Admin, conv: { id: string; organizacao_id: string }, idExterno: string, texto: string, meta: Record<string, unknown>,
): Promise<string | null> {
  try {
    const { data, error } = await admin.from('mensagens').insert({
      organizacao_id: conv.organizacao_id, conversa_id: conv.id, direcao: 'saida', tipo: 'texto', conteudo: texto,
      autor_id: null, origem: 'bot', status: 'enviada', id_externo: idExterno, metadados: meta,
    }).select('id').maybeSingle();
    if (!error) return (data?.id as string | undefined) ?? null;
    if (String(error.code ?? '') !== '23505') return null;
    const { data: up } = await admin.from('mensagens').update({ origem: 'bot', status: 'enviada', metadados: meta })
      .eq('id_externo', idExterno).eq('conversa_id', conv.id).is('autor_id', null).select('id').maybeSingle();
    return (up?.id as string | undefined) ?? null;
  } catch { return null; }
}

export interface CtxLembreteVarredura {
  admin: Admin;
  dryRun: boolean;
  limite?: unknown;
  /** o lembrete de UMA conversa pelo próprio runner (index.ts: em processo, com as mesmas guardas) */
  chamar: (corpo: Record<string, unknown>) => Promise<unknown>;
  agora?: () => Date;
}

/** A VARREDURA do lembrete (cron): acha quem a Iris abriu e está parado no nome, nos números com a chave ligada, e pede o
 *  lembrete de UM por rodada (o ritmo é do cron + do limite por hora). Sem número ligado, sai na 1ª consulta. */
export async function irisLembreteVarredura(c: CtxLembreteVarredura): Promise<Record<string, unknown>> {
  const { admin, dryRun } = c;
  const agora = c.agora ? c.agora() : new Date();
  const limite = Math.min(Math.max(Math.trunc(Number(c.limite)) || 1, 1), 3);
  const sai = (skipped: string, extra: Record<string, unknown> = {}) => ({ ok: true, iris: 'lembrete_varredura', dry_run: dryRun, skipped, ...extra });

  const { data: cfgs, error: eCfg } = await admin.from('bot_canal_config').select('canal_id, iris_config, numeros_teste').eq('iris_config->>ativo', 'true');
  if (eCfg) return sai('iris_config_indisponivel');
  const canais = new Map<string, { somenteTeste: boolean; numeros: unknown; minutos: number; janelaH: number }>();
  for (const r of (cfgs ?? []) as Array<Record<string, unknown>>) {
    const cfg = lerIrisConfig(r.iris_config); const lem = lerLembreteConfig(r.iris_config);
    if (cfg.ativo && lem.ligado && typeof r.canal_id === 'string') canais.set(r.canal_id, { somenteTeste: cfg.somente_teste, numeros: r.numeros_teste, minutos: lem.minutos, janelaH: lem.janelaH });
  }
  if (!canais.size) return sai('lembrete_desligado');

  const feriados = await lerFeriadosDoBanco(admin);
  if (!feriados) return sai('feriados_indisponiveis');
  if (!dentroDoHorarioIris(agora, feriados)) return sai('fora_do_horario_iris');

  const { data: cns, error: eCn } = await admin.from('canais').select('id, status_integracao, envio_restrito, health_check_status').in('id', [...canais.keys()]);
  if (eCn) return sai('canais_indisponiveis');
  const vistos = new Set<string>();
  for (const cn of (cns ?? []) as Array<Record<string, unknown>>) {
    vistos.add(String(cn.id));
    const ok = cn.status_integracao === 'conectado' && cn.envio_restrito !== true && !['restrito', 'falha'].includes(String(cn.health_check_status ?? ''));
    if (!ok) canais.delete(String(cn.id));
  }
  for (const id of [...canais.keys()]) if (!vistos.has(id)) canais.delete(id);
  if (!canais.size) return sai('numero_fora_do_ar');

  const minMin = Math.min(...[...canais.values()].map((x) => x.minutos));
  const maxJanelaMs = Math.max(...[...canais.values()].map((x) => x.janelaH)) * 3_600_000;
  const { data: est, error: eEst } = await admin.from('bot_conversa_estado')
    .select('conversa_id, dados_qualificacao, ultima_atividade_em, conversas!inner(canal_id, contato_id, precisa_humano, arquivada_em, status)')
    .eq('pausado', false).in('conversas.canal_id', [...canais.keys()])
    .or('dados_qualificacao->>passo_emprestimo.eq.aguardando_nome,dados_qualificacao->>passo_video.eq.aguardando_nome')
    .eq('dados_qualificacao->>iris_abertura_ok', 'true')
    .lte('ultima_atividade_em', new Date(agora.getTime() - minMin * 60_000).toISOString())
    .gte('ultima_atividade_em', new Date(agora.getTime() - maxJanelaMs).toISOString())
    .order('ultima_atividade_em', { ascending: true }).limit(300);   // a mais antiga primeiro: é a que perde a janela de 24 h antes (300: folga para as já tentadas, que o código descarta depois)
  if (eEst) return sai('estados_indisponiveis');

  type Cand = { conversaId: string; canalId: string; contatoId: string };
  let cands: Cand[] = [];
  for (const r of (est ?? []) as Array<Record<string, unknown>>) {
    const cv = (Array.isArray(r.conversas) ? r.conversas[0] : r.conversas) as Record<string, unknown> | undefined;
    const canalId = cv?.canal_id as string | undefined;
    if (!cv || !canalId || !canais.has(canalId) || cv.precisa_humano === true) continue;
    if (cv.arquivada_em != null || (cv.status != null && cv.status !== 'aberta')) continue;
    const dq = (r.dados_qualificacao && typeof r.dados_qualificacao === 'object' ? r.dados_qualificacao : {}) as Record<string, unknown>;
    // defesa em profundidade: o filtro do banco já pede isto, mas quem decide é o código (jsonb no PostgREST engana)
    if (dq.iris_abertura_ok !== true || (dq.passo_emprestimo !== 'aguardando_nome' && dq.passo_video !== 'aguardando_nome')) continue;
    const textoId = LEMBRETE_POR_ABERTURA[String(dq.iris_abertura_texto ?? '')];
    const tent = (dq.iris_robo && typeof dq.iris_robo === 'object') ? dq.iris_robo as Record<string, unknown> : {};
    if (!textoId || tent[textoId] != null) continue;
    cands.push({ conversaId: String(r.conversa_id), canalId, contatoId: String(cv.contato_id ?? '') });
  }

  // número "só teste": só os telefones da lista
  const soTeste = cands.filter((x) => canais.get(x.canalId)!.somenteTeste);
  if (soTeste.length) {
    const { data: ids, error: eId } = await admin.from('contato_identidades').select('contato_id, valor_normalizado, principal')
      .in('contato_id', [...new Set(soTeste.map((x) => x.contatoId))]).eq('tipo', 'whatsapp').not('valor_normalizado', 'is', null);
    if (eId) return sai('identidades_indisponiveis');
    const tels = new Map<string, string[]>();
    for (const r of (ids ?? []) as Array<Record<string, unknown>>) {
      const k = String(r.contato_id); const v = String(r.valor_normalizado ?? '');
      if (v) tels.set(k, [...(tels.get(k) ?? []), v]);
    }
    cands = cands.filter((x) => !canais.get(x.canalId)!.somenteTeste || (tels.get(x.contatoId) ?? []).some((t) => ehNumeroDeTeste(t, canais.get(x.canalId)!.numeros)));
  }

  // conversa com sessão de IA não é do robô
  if (cands.length) {
    const { data: ses, error: eSes } = await admin.from('ia_sessoes').select('conversa_id').in('conversa_id', cands.map((x) => x.conversaId)).neq('status', 'encerrada');
    if (eSes) return sai('ia_sessoes_indisponiveis');
    const comIa = new Set(((ses ?? []) as Array<{ conversa_id: string }>).map((x) => x.conversa_id));
    cands = cands.filter((x) => !comIa.has(x.conversaId));
  }

  // número em FREIO de segurança (queda, aquecimento, teto de aberturas): as conversas dele não entram na fila — senão a
  // mais antiga voltaria toda rodada e travaria os lembretes dos outros números. Erro na consulta: segue (o runner decide).
  const emFreio: string[] = [];
  for (const canalId of [...new Set(cands.map((x) => x.canalId))]) {
    const primeira = cands.find((x) => x.canalId === canalId)!;
    try {
      const { data: fr, error: eFr } = await admin.rpc('bot_freio_canal', { p_conversa: primeira.conversaId });
      if (!eFr && fr && typeof fr === 'object' && (fr as Record<string, unknown>).liberado === false) emFreio.push(canalId);
    } catch { /* o runner confere de novo */ }
  }
  if (emFreio.length) cands = cands.filter((x) => !emFreio.includes(x.canalId));

  // percorre a fila até ENVIAR `limite` (no máximo TENTATIVAS_MAX conversas por rodada): quem o runner recusa não pode
  // ocupar o lugar de quem pode receber
  const processadas: Array<Record<string, unknown>> = [];
  const USOU_A_VEZ = new Set(['enviado', 'enviado_apos_timeout', 'incerto', 'falhou', 'simulada']);
  let usadas = 0; let tentativas = 0;
  // um número que está barrando (orçamento da hora, teto) não pode gastar a rodada e atrasar os outros: no máximo
  // LEMBRETE_TENTATIVAS_POR_CANAL conversas dele por rodada, e se ele já bateu o orçamento da hora sai da fila da rodada
  const porCanal = new Map<string, number>();
  const saturados = new Set<string>();
  for (const x of cands) {
    if (usadas >= limite || tentativas >= LEMBRETE_TENTATIVAS_POR_RODADA) break;
    if (saturados.has(x.canalId) || (porCanal.get(x.canalId) ?? 0) >= LEMBRETE_TENTATIVAS_POR_CANAL) continue;
    porCanal.set(x.canalId, (porCanal.get(x.canalId) ?? 0) + 1);
    tentativas++;
    let r: unknown;
    try { r = await c.chamar({ conversa_id: x.conversaId, iris_lembrete: true, dry_run: dryRun }); }
    catch (e) { r = { ok: false, erro: String((e as Error)?.message ?? e).slice(0, 200) }; }
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    const eleg = (o.elegibilidade && typeof o.elegibilidade === 'object' ? o.elegibilidade : {}) as Record<string, unknown>;
    const motivo = o.motivo ?? eleg.motivo ?? null;
    const resultado = String(o.resultado ?? o.skipped ?? o.paused ?? (o.ok === false ? 'erro' : 'nada'));
    processadas.push({ conversa_id: x.conversaId, resultado, ...(motivo ? { motivo } : {}) });
    if (USOU_A_VEZ.has(resultado)) usadas++;
    if (motivo === 'orcamento_hora') saturados.add(x.canalId);
  }
  return { ok: true, iris: 'lembrete_varredura', dry_run: dryRun, canais: canais.size, candidatas: cands.length, ...(emFreio.length ? { canais_em_freio: emFreio.length } : {}), processadas };
}
