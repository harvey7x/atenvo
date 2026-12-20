// ia-credito-monitor — AVISO NO GRUPO QUANDO A IA (Gemini) FICA SEM CRÉDITO.
//
// Pedido do dono (29/10): "tem como avisar quando o bot acabar os créditos? avisar no grupo".
// Grupo: DOCUMENTOS CLIENTES CAF (IA_CREDITO_AVISO_DESTINO), pelo MURILLO CHIP via Evolution
// (enviadorDe de ../evolution-send/transporte.ts, igual à avaliacao-diaria).
//
// COMO DETECTA (cron a cada 5 min, migration 20261029235100):
//   1. sinal PASSIVO: RPC ia_credito_sinal — erros de CRÉDITO que o ia-sdr gravou em ia_eventos
//      (texto "Your prepayment credits are depleted"; 402 desde 24/09, 429 em 03-04/09) sem
//      resposta boa (gemini_call) depois. Um 429 de LIMITE DE TAXA não casa;
//   2. SONDA: uma chamada mínima ao Gemini com a MESMA chave (GEMINI_API_KEY) e o modelo que o
//      ia-sdr está usando — quando há suspeita, a cada 10 min com o episódio aberto (é o que
//      detecta a VOLTA mesmo sem lead na fila) e 1x por hora de rotina. Custo: ~20 tokens.
//   Decisão em ./logica.ts (puro, testado): abre com sonda sem_credito, ou com >= 3 erros de
//   crédito em 15 min sem resposta boa quando a sonda não decide; fecha só depois de 60 min sem
//   NENHUM erro de crédito e com resposta boa depois (perto do zero o Google deixa passar
//   chamadas soltas — sem a folga o mesmo apagão viraria dois avisos).
//
// QUANTOS AVISOS: UM por apagão. O episódio vive em ia_credito_episodios; o índice único parcial
// (provedor) where fechado_em is null impede dois episódios abertos (execuções simultâneas não
// duplicam). O aviso de "voltou" existe mas fica DESLIGADO (IA_CREDITO_AVISO_VOLTOU, padrão 'nao'
// — o dono pediu "só quando acabar os créditos").
//
// Travas:
//   - kill-switch IA_CREDITO_AVISO_ATIVO (padrão 'nao'), lido A CADA requisição: com 'nao' o
//     episódio abre com aviso 'bloqueado' e esse aviso NUNCA sai depois (ligar a chave no meio
//     de um apagão não manda o aviso atrasado — foi o "não manda nada agora" do dono);
//   - destino só JID de GRUPO (…@g.us); sem destino válido o aviso fica 'falhou' com o motivo;
//   - remetente validado: ativo, conectado, Evolution, sem envio_restrito, papel ≠ notificacao;
//   - reserva antes de enviar (aviso_status 'enviando' com update condicional); timeout/5xx →
//     'incerto' (pode ter saído: não repete); 4xx ou chip fora → 'falhou' (tenta de novo na
//     próxima rodada, até 12x, enquanto o episódio estiver aberto);
//   - não existe texto livre: a função só fala os dois textos de ./logica.ts.
//
// Auth: header x-ia-credito-secret == webhook_config.secret (chave 'ia_credito_monitor').
// Deploy SEMPRE com --no-verify-jwt (o cron chama sem Authorization).
//
// Body (POST, JSON):
//   {}                         → rodada normal (o que o cron manda)
//   {"previa":true}            → mostra sinal, episódio aberto, decisão e o texto que sairia,
//                                SONDANDO o Gemini; não grava nada e não envia nada
//   {"previa":true,"sonda":false} → idem, sem chamar o Gemini
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { enviadorDe } from '../evolution-send/transporte.ts';
import {
  classificarSonda, decidir, motivoSonda, textoAcabou, textoVoltou, type Sinal, type Sonda, type SondaGravada,
} from './logica.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

/** Remetente padrão: MURILLO CHIP (o mesmo da avaliação diária, membro do DOCUMENTOS). */
const CANAL_PADRAO = '44ed5b38-9020-4c72-8c6a-3146dd454a79';
const JID_GRUPO = /^[0-9-]{10,40}@g\.us$/;
const TIMEOUT_ENVIO_MS = 25000;
const TIMEOUT_SONDA_MS = 20000;
const MAX_TENTATIVAS_AVISO = 12;
/** Alias que o Google mantém apontando pro flash atual — reserva se o modelo do ia-sdr der 404. */
const MODELO_RESERVA = 'gemini-flash-latest';
const CHAVE_SECRET = 'ia_credito_monitor';
const EPISODIOS = 'ia_credito_episodios';
const SONDAS = 'ia_credito_sondas';
const TAG = '[ia-credito-monitor]';

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });

type Config = { canalId: string; destino: string | null; destinoInvalido: boolean; ativo: boolean; voltou: boolean };

/** Lida A CADA requisição: um `secrets set IA_CREDITO_AVISO_ATIVO=nao` vale na hora. */
function lerConfig(): Config {
  const destinoBruto = (Deno.env.get('IA_CREDITO_AVISO_DESTINO') ?? '').trim();
  const destinoOk = JID_GRUPO.test(destinoBruto);
  return {
    canalId: (Deno.env.get('IA_CREDITO_AVISO_CANAL') ?? '').trim() || CANAL_PADRAO,
    destino: destinoOk ? destinoBruto : null,
    destinoInvalido: destinoBruto.length > 0 && !destinoOk,
    ativo: (Deno.env.get('IA_CREDITO_AVISO_ATIVO') ?? 'nao').trim().toLowerCase() === 'sim',
    voltou: (Deno.env.get('IA_CREDITO_AVISO_VOLTOU') ?? 'nao').trim().toLowerCase() === 'sim',
  };
}

type Canal = {
  id: string; nome_interno: string; transporte: string | null; instancia_externa: string | null;
  cloud_phone_number_id: string | null; status_integracao: string; ativo: boolean; envio_restrito: boolean;
  papel: string | null;
};

type Episodio = {
  id: string; aberto_em: string; primeiro_erro_em: string; confirmado_por: string;
  aviso_status: string; aviso_tentativas: number; volta_status: string | null;
};

/** Comparação em tempo constante (o secret não vaza por tempo de resposta). */
function iguais(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  if (ea.length !== eb.length || ea.length === 0) return false;
  let r = 0;
  for (let i = 0; i < ea.length; i++) r |= ea[i] ^ eb[i];
  return r === 0;
}

/** Nunca deixa a chave do Gemini escapar num erro gravado/logado. */
const semChave = (s: string) => s.replace(/key=[^&\s"']+/gi, 'key=***');

// ————— sonda —————

type ResultadoSonda = { resultado: Sonda; http: number | null; erro: string | null; modelo: string };

async function sondarModelo(modelo: string, key: string): Promise<ResultadoSonda> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_SONDA_MS);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent?key=${key}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'ok' }] }],
          generationConfig: { maxOutputTokens: 16, temperature: 0 },
        }),
        signal: ctrl.signal,
      },
    );
    const corpo = await res.text().catch(() => '');
    const resultado = classificarSonda(res.status, corpo);
    return { resultado, http: res.status, erro: res.ok ? null : semChave(corpo).slice(0, 300), modelo };
  } catch (e) {
    const erro = ctrl.signal.aborted ? 'timeout' : semChave(String((e as Error)?.message ?? e)).slice(0, 300);
    return { resultado: 'inconclusivo', http: null, erro, modelo };
  } finally {
    clearTimeout(t);
  }
}

async function sondar(modelo: string | null): Promise<ResultadoSonda> {
  const key = (Deno.env.get('GEMINI_API_KEY') ?? '').trim();
  const m = (modelo ?? '').trim() || MODELO_RESERVA;
  if (!key) return { resultado: 'inconclusivo', http: null, erro: 'sem GEMINI_API_KEY', modelo: m };
  const r = await sondarModelo(m, key);
  if (r.http === 404 && m !== MODELO_RESERVA) return await sondarModelo(MODELO_RESERVA, key);
  return r;
}

// ————— envio —————

// deno-lint-ignore no-explicit-any
async function lerCanal(admin: any, canalId: string): Promise<Canal | null> {
  const { data, error } = await admin.from('canais')
    .select('id, nome_interno, transporte, instancia_externa, cloud_phone_number_id, status_integracao, ativo, envio_restrito, papel')
    .eq('id', canalId).maybeSingle();
  if (error) throw new Error(`leitura do canal: ${error.message}`);
  return (data as Canal | null) ?? null;
}

/** Motivo pelo qual o canal NÃO pode enviar (null = pode). */
function motivoCanalInvalido(c: Canal | null, canalId: string): string | null {
  if (!c) return `canal remetente ${canalId} não encontrado`;
  if (!c.ativo) return `canal ${c.nome_interno} está inativo`;
  if (c.status_integracao !== 'conectado') return `canal ${c.nome_interno} não está conectado (${c.status_integracao})`;
  if (c.transporte !== 'evolution') return `canal ${c.nome_interno} não é Evolution (${c.transporte ?? 'nulo'})`;
  if (c.envio_restrito) return `canal ${c.nome_interno} está com envio restrito`;
  if (c.papel === 'notificacao') return `canal ${c.nome_interno} é de notificação`;
  if (!c.instancia_externa) return `canal ${c.nome_interno} sem instância`;
  if (!(Deno.env.get('EVOLUTION_API_URL') ?? '').trim() || !(Deno.env.get('EVOLUTION_API_KEY') ?? '').trim()) {
    return 'Evolution não configurada (EVOLUTION_API_URL/EVOLUTION_API_KEY)';
  }
  return null;
}

/** A Evolution não tem timeout próprio: corrida com relógio. O fetch não é abortado — por isso
 *  timeout vira 'incerto', nunca 'falhou'. */
async function comTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const relogio = new Promise<never>((_, rej) => {
    t = setTimeout(() => rej(new Error(`tempo esgotado (${ms / 1000}s) — a mensagem PODE ter saído`)), ms);
  });
  try {
    return await Promise.race([p, relogio]);
  } finally {
    clearTimeout(t);
  }
}

type ResultadoEnvio = { status: 'enviado' | 'incerto' | 'falhou'; id: string | null; erro: string | null; destino: string | null };

// deno-lint-ignore no-explicit-any
async function enviarAoGrupo(admin: any, cfg: Config, texto: string): Promise<ResultadoEnvio> {
  if (!cfg.destino) {
    const erro = cfg.destinoInvalido ? 'IA_CREDITO_AVISO_DESTINO não é JID de grupo (…@g.us)' : 'IA_CREDITO_AVISO_DESTINO não configurado';
    return { status: 'falhou', id: null, erro, destino: null };
  }
  let canal: Canal | null;
  try { canal = await lerCanal(admin, cfg.canalId); } catch (e) {
    return { status: 'falhou', id: null, erro: String((e as Error).message), destino: cfg.destino };
  }
  const invalido = motivoCanalInvalido(canal, cfg.canalId);
  if (invalido) return { status: 'falhou', id: null, erro: invalido, destino: cfg.destino };
  try {
    const sent = await comTimeout(enviadorDe(canal!).sendText(cfg.destino, texto), TIMEOUT_ENVIO_MS);
    return { status: 'enviado', id: sent?.key?.id ?? null, erro: null, destino: cfg.destino };
  } catch (e) {
    const erro = String((e as Error)?.message ?? e).slice(0, 1000);
    // só um HTTP 4xx explícito da Evolution prova que NADA saiu
    return { status: /^HTTP 4\d\d\b/.test(erro) ? 'falhou' : 'incerto', id: null, erro, destino: cfg.destino };
  }
}

// ————— banco —————

// deno-lint-ignore no-explicit-any
async function episodioAberto(admin: any): Promise<Episodio | null> {
  const { data, error } = await admin.from(EPISODIOS)
    .select('id, aberto_em, primeiro_erro_em, confirmado_por, aviso_status, aviso_tentativas, volta_status')
    .eq('provedor', 'gemini').is('fechado_em', null).maybeSingle();
  if (error) throw new Error(`leitura do episódio: ${error.message}`);
  return (data as Episodio | null) ?? null;
}

// deno-lint-ignore no-explicit-any
async function lerSinal(admin: any, desde: string | null): Promise<Sinal> {
  const { data, error } = await admin.rpc('ia_credito_sinal', { p_desde: desde });
  if (error) throw new Error(`ia_credito_sinal: ${error.message}`);
  const s = (data ?? {}) as Partial<Sinal>;
  return {
    erros_recentes: Number(s.erros_recentes ?? 0) || 0,
    primeiro_erro: s.primeiro_erro ?? null, ultimo_erro: s.ultimo_erro ?? null,
    ultimo_ok: s.ultimo_ok ?? null, primeiro_ok_apos: s.primeiro_ok_apos ?? null, modelo: s.modelo ?? null,
  };
}

// deno-lint-ignore no-explicit-any
async function ultimaSondaMs(admin: any): Promise<number | null> {
  const { data } = await admin.from(SONDAS).select('criado_em').order('criado_em', { ascending: false }).limit(1).maybeSingle();
  return data?.criado_em ? Date.parse(String(data.criado_em)) : null;
}

/** As sondas MAIS RECENTES desde a abertura do episódio, em ordem cronológica (a decisão de fechar
 *  olha a última falha e as respostas boas depois dela; 200 sondas = ~33 h a cada 10 min). */
// deno-lint-ignore no-explicit-any
async function sondasDesde(admin: any, desde: string): Promise<SondaGravada[]> {
  const { data, error } = await admin.from(SONDAS).select('criado_em, resultado')
    .gte('criado_em', desde).order('criado_em', { ascending: false }).limit(200);
  if (error) throw new Error(`leitura das sondas: ${error.message}`);
  return ((data ?? []) as { criado_em: string; resultado: Sonda }[])
    .map((s) => ({ em: s.criado_em, resultado: s.resultado })).reverse();
}

/** Tenta o aviso de "acabou" de um episódio aberto (reserva → envia → grava). */
// deno-lint-ignore no-explicit-any
async function tentarAviso(admin: any, cfg: Config, ep: Episodio): Promise<string> {
  if (!['pendente', 'falhou'].includes(ep.aviso_status)) return `aviso ${ep.aviso_status}`;
  if (ep.aviso_tentativas >= MAX_TENTATIVAS_AVISO) return `aviso desistiu após ${ep.aviso_tentativas} tentativas`;
  if (!cfg.ativo) return 'aviso aguardando (kill-switch desligado)';
  const { data: reservado } = await admin.from(EPISODIOS)
    .update({ aviso_status: 'enviando', aviso_tentativas: ep.aviso_tentativas + 1 })
    .eq('id', ep.id).eq('aviso_status', ep.aviso_status).eq('aviso_tentativas', ep.aviso_tentativas)
    .is('fechado_em', null).select('id');
  if (!reservado?.length) return 'aviso já reservado por outra execução';
  const texto = textoAcabou(ep.primeiro_erro_em);
  const r = await enviarAoGrupo(admin, cfg, texto);
  const { error } = await admin.from(EPISODIOS).update({
    aviso_status: r.status, aviso_em: new Date().toISOString(), aviso_destino: r.destino, aviso_texto: texto,
    aviso_id_mensagem: r.id, aviso_erro: r.erro,
  }).eq('id', ep.id);
  if (error) console.error(TAG, 'falha ao gravar o aviso:', error.message);
  if (r.status !== 'enviado') console.error(TAG, `aviso ${r.status}:`, r.erro);
  return `aviso ${r.status}`;
}

/** Fecha o episódio e, se o aviso de "acabou" saiu e o de "voltou" está ligado, manda este. */
// deno-lint-ignore no-explicit-any
async function fechar(admin: any, cfg: Config, ep: Episodio, por: 'sonda' | 'passivo', voltouEm: string): Promise<string> {
  const voltaStatus = ep.aviso_status !== 'enviado' ? 'nao_aplica' : cfg.voltou ? 'enviando' : 'desligado';
  const { data: fechado } = await admin.from(EPISODIOS)
    .update({ fechado_em: new Date().toISOString(), fechado_por: por, voltou_em: voltouEm, volta_status: voltaStatus })
    .eq('id', ep.id).is('fechado_em', null).select('id');
  if (!fechado?.length) return 'episódio já fechado por outra execução';
  if (voltaStatus !== 'enviando') return `fechado (${por}); aviso de volta ${voltaStatus}`;
  const texto = textoVoltou(ep.primeiro_erro_em, voltouEm);
  const r = await enviarAoGrupo(admin, cfg, texto);
  await admin.from(EPISODIOS).update({
    volta_status: r.status, volta_em: new Date().toISOString(), volta_texto: texto,
    volta_id_mensagem: r.id, volta_erro: r.erro,
  }).eq('id', ep.id);
  return `fechado (${por}); aviso de volta ${r.status}`;
}

// ————— handler —————

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'use POST' }, 405);

  const cfg = lerConfig();
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  const secretHeader = req.headers.get('x-ia-credito-secret') ?? '';
  const { data: wc, error: erroWc } = await admin.from('webhook_config').select('secret').eq('chave', CHAVE_SECRET).maybeSingle();
  if (erroWc) console.error(TAG, 'leitura do webhook_config falhou:', erroWc.message);
  if (!wc?.secret || !iguais(secretHeader, String(wc.secret))) return json({ error: 'unauthorized' }, 401);

  const lido = await req.json().catch(() => ({}));
  const body = lido && typeof lido === 'object' && !Array.isArray(lido) ? lido as Record<string, unknown> : {};
  const previa = body.previa === true;
  const agoraIso = new Date().toISOString();

  try {
    let aberto = await episodioAberto(admin);
    const sinal = await lerSinal(admin, aberto?.aberto_em ?? null);
    const ultima = await ultimaSondaMs(admin);
    // na prévia a sonda roda sempre (é o teste), a menos que "sonda":false
    const motivo = previa
      ? (body.sonda === false ? null : (aberto ? 'episodio_aberto' : 'previa'))
      : motivoSonda({ aberto: !!aberto, sinal, ultimaSondaMs: ultima, agoraMs: Date.now() });
    const sonda = motivo ? await sondar(sinal.modelo) : null;
    const sondasAnteriores = aberto ? await sondasDesde(admin, aberto.aberto_em) : [];
    const decisao = decidir({ aberto, sinal, sonda: sonda?.resultado ?? null, sondasAnteriores, agoraIso });

    if (previa) {
      const textoQueSairia = decisao.acao === 'abrir' ? textoAcabou(decisao.primeiroErroEm)
        : aberto ? textoAcabou(aberto.primeiro_erro_em) : null;
      return json({
        previa: true, config: { ativo: cfg.ativo, voltou: cfg.voltou, destino: cfg.destino, destino_invalido: cfg.destinoInvalido },
        sinal, episodio_aberto: aberto, sonda, decisao,
        texto_acabou: textoQueSairia,
        texto_voltou_exemplo: textoVoltou(sinal.primeiro_erro ?? agoraIso, agoraIso),
        nota: 'prévia: nada foi gravado nem enviado',
      });
    }

    if (motivo && sonda) {
      const { error } = await admin.from(SONDAS).insert({
        motivo, resultado: sonda.resultado, http: sonda.http, modelo: sonda.modelo, erro: sonda.erro,
      });
      if (error) console.error(TAG, 'falha ao gravar a sonda:', error.message);
    }

    let resultado = decisao.acao === 'nada' ? decisao.motivo : decisao.acao;
    if (decisao.acao === 'abrir') {
      const { error } = await admin.from(EPISODIOS).insert({
        primeiro_erro_em: decisao.primeiroErroEm, confirmado_por: decisao.por,
        aviso_status: cfg.ativo ? 'pendente' : 'bloqueado',
        detalhe: { sinal, sonda },
      });
      if (error && error.code !== '23505') throw new Error(`abrir episódio: ${error.message}`);
      aberto = await episodioAberto(admin);
      resultado = error ? 'outra execução abriu o episódio' : `aberto (${decisao.por})`;
      console.log(TAG, `SEM CRÉDITO — episódio aberto (${decisao.por}), 1º erro ${decisao.primeiroErroEm}`);
    } else if (decisao.acao === 'fechar' && aberto) {
      resultado = await fechar(admin, cfg, aberto, decisao.por, decisao.voltouEm);
      console.log(TAG, `crédito de volta — ${resultado}`);
      aberto = null;
    }
    if (aberto) resultado += `; ${await tentarAviso(admin, cfg, aberto)}`;

    // faxina do rastro das sondas (> 30 dias)
    if (motivo === 'rotina') {
      await admin.from(SONDAS).delete().lt('criado_em', new Date(Date.now() - 30 * 86_400_000).toISOString());
    }

    return json({ ok: true, resultado, sonda: sonda?.resultado ?? null, motivo_sonda: motivo, sinal });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    console.error(TAG, msg);
    return json({ error: msg }, 500);
  }
});
