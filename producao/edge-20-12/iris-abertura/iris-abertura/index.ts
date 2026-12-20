// iris-abertura — agendador diário da abertura da Iris (cron ~05:30 BRT, service key). NÃO envia nada: só grava linhas em mensagens_agendadas
// (o processador existente envia no horário). dry_run por padrão: só grava com { "aplicar": true }.
// Sequência por lead: saudação (texto) -> 3 áudios da Iris -> gancho (texto). Falha de áudio = lead PULADO (nunca cai para texto).
import {
  acaoSessaoExistente, linhaSessaoAbertura, diaBRT, estimarDuracao, ESTILO_VOZ, generoDoNome, gerarInicios, horariosBolhas, instanteBRT, primeiroNome, textosDoLead,
} from './logica.ts';

const ORG = 'de300000-0000-4000-8000-000000000001';
const MATHEUS = '4ac197b4-9600-4756-81aa-1ac29280df09';
const BUCKET = 'script-midia';
const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const H = () => ({ apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' });
const igual = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { ...H(), ...(init.headers ?? {}) } });
  const txt = await r.text();
  if (!r.ok) throw new Error(`rest ${path.split('?')[0]} ${r.status}: ${txt.slice(0, 200)}`);
  return txt ? JSON.parse(txt) : null;
}
const hhmm = (v: unknown, padrao: string) => {
  const s = String(v ?? '');
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?/);
  return m ? `${m[1].padStart(2, '0')}:${m[2] ?? '00'}` : padrao;
};

async function gerarAudio(texto: string): Promise<{ ogg: Uint8Array; dur: number } | null> {
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(`${URL_}/functions/v1/iris-voz`, { method: 'POST', headers: H(), body: JSON.stringify({ texto, estilo: ESTILO_VOZ }), signal: AbortSignal.timeout(170_000) });
      const j = await r.json();
      if (j?.ok && j.b64) return { ogg: Uint8Array.from(atob(j.b64), (c) => c.charCodeAt(0)), dur: Number(j.duracao_s) || estimarDuracao(texto) };
      if (j?.erro === 'sem_credito') throw new Error('SEM_CREDITO_VOZ');
    } catch (e) { if ((e as Error).message === 'SEM_CREDITO_VOZ') throw e; }
    await new Promise((r) => setTimeout(r, 4000 * (t + 1)));
  }
  return null;
}
async function subir(ogg: Uint8Array, caminho: string) {
  const r = await fetch(`${URL_}/storage/v1/object/${BUCKET}/${caminho}`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'audio/ogg', 'x-upsert': 'true' }, body: ogg as unknown as BodyInit });
  if (!r.ok) throw new Error(`storage ${r.status}`);
}
async function h8(t: string) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
  return [...d.slice(0, 4)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** ia_sessoes da conversa da carteira: ATIVA e dormente (processar_apos nulo). Não fala primeiro (abertura_enviada:true); o gatilho de
 *  mensagem do cliente a acorda e o ia-sdr a leva a `qualificacao_retomada`. Sessão existente: só a 'encerrada' é rearmada. */
async function armarSessao(conversaId: string, contatoId: string, canalId: string, lote: string) {
  const linha = linhaSessaoAbertura({ organizacaoId: ORG, canalId, conversaId, contatoId, lote });
  const ex = (await rest(`ia_sessoes?select=id,status,dados&conversa_id=eq.${conversaId}&limit=1`))?.[0];
  const acao = acaoSessaoExistente(ex?.status);
  if (acao === 'criar') await rest('ia_sessoes', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(linha) });
  else if (acao === 'rearmar') {
    await rest(`ia_sessoes?id=eq.${ex.id}&status=in.(encerrada,pausada,concluida)`, { method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ etapa: linha.etapa, status: 'ativa', processar_apos: null, tentativas_erro: 0, dados: { ...(ex.dados ?? {}), ...linha.dados }, atualizado_em: new Date().toISOString() }) });
  } // 'manter' (ativa/handoff): não mexe
}


// service key: igual à do ambiente OU um JWT service_role que o banco aceita (mesmo critério da iris-voz); nunca devolve a chave
async function ehServico(token: string): Promise<boolean> {
  if (!token) return false;
  if (KEY && igual(token, KEY)) return true;
  try {
    const carga = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (carga?.role !== 'service_role') return false;
    const r = await fetch(`${URL_}/rest/v1/webhook_config?select=chave&limit=1`, { headers: { apikey: token, Authorization: `Bearer ${token}` } });
    return r.status === 200;
  } catch { return false; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, erro: 'metodo' }, 405);
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  let autorizado = !!KEY && (await ehServico(token));
  if (!autorizado) { // chamada do cron: mesmo segredo 'agendamento' que o processador de mensagens agendadas usa
    const seg = req.headers.get('x-agendamento-secret') ?? '';
    if (KEY && seg) { try { const w = await rest(`webhook_config?select=secret&chave=eq.agendamento&limit=1`); autorizado = !!w?.[0]?.secret && igual(seg, String(w[0].secret)); } catch { /* nega */ } }
  }
  if (!autorizado) return json({ ok: false, erro: 'nao_autorizado' }, 401);
  const corpo = await req.json().catch(() => ({}));
  const aplicar = corpo.aplicar === true;
  const agora = corpo.agora ? new Date(corpo.agora) : new Date(); // "agora" injetável só para ensaio
  try {
    const cfg = (await rest(`iris_abertura_config?select=*&limit=1`))?.[0];
    if (!cfg) return json({ ok: false, erro: 'sem_config' });
    if (cfg.ativo !== true) return json({ ok: true, ativo: false, motivo: 'desligada' });
    const dia = diaBRT(agora);
    const cota = Number(cfg.cota_dia ?? 40), intervalo = Number(cfg.intervalo_min_min ?? 15);
    const ini = instanteBRT(dia, hhmm(cfg.janela_ini, '06:00')), fim = instanteBRT(dia, hhmm(cfg.janela_fim, '22:00'));
    const canalId: string | undefined = cfg.canal_id;
    if (!canalId) return json({ ok: false, erro: 'config_sem_canal_id' });
    const canal = (await rest(`canais?select=id,nome_interno,numero_conectado,ativo,status_integracao,envio_restrito,conflito_com&id=eq.${canalId}`))?.[0];
    if (!canal || canal.ativo === false || String(canal.status_integracao) !== 'conectado' || canal.envio_restrito || canal.conflito_com) return json({ ok: false, erro: 'canal_inapto' });

    // o que o número já tem hoje e o que está pendente (qualquer dia)
    const dIni = instanteBRT(dia, '00:00').toISOString(), dFim = instanteBRT(dia, '24:00').toISOString();
    const hoje: { conversa_id: string; executar_em: string }[] = await rest(`mensagens_agendadas?select=conversa_id,executar_em&canal_id=eq.${canalId}&status=in.(agendada,processando,enviada)&executar_em=gte.${dIni}&executar_em=lt.${dFim}&limit=5000`);
    const pend: { conversa_id: string }[] = await rest(`mensagens_agendadas?select=conversa_id&status=in.(agendada,processando)&limit=10000`);
    const comPendencia = new Set(pend.map((p) => p.conversa_id));
    const leadsHoje = new Set(hoje.map((h) => h.conversa_id)).size;
    const restante = Math.max(0, cota - leadsHoje);
    const ocupados = hoje.map((h) => new Date(h.executar_em));

    const lim = Number(corpo.max) > 0 ? Math.min(restante, Math.floor(Number(corpo.max))) : restante; // lotes pequenos: a função tem limite de tempo
    const brutos: Record<string, unknown>[] = lim > 0 ? await rest(`rpc/iris_abertura_proximos`, { method: 'POST', body: JSON.stringify({ p_n: lim }) }) : [];
    const puladas: { conversa_id: unknown; motivo: string }[] = [];
    const aptos: { conversa_id: string; contato_id: string; nome: string; g: 'f' | 'm' }[] = [];
    for (const l of brutos ?? []) {
      const conversa_id = String(l.conversa_id ?? '');
      const nome = primeiroNome(String(l.nome ?? l.contato_nome ?? l.nome_contato ?? ''));
      if (!conversa_id) continue;
      if (comPendencia.has(conversa_id)) { puladas.push({ conversa_id, motivo: 'ja_tem_agendada' }); continue; }
      if (!nome) { puladas.push({ conversa_id, motivo: 'nome_invalido' }); continue; }
      const g = generoDoNome(nome);
      if (!g) { puladas.push({ conversa_id, motivo: 'genero_incerto' }); continue; }
      aptos.push({ conversa_id, contato_id: String(l.contato_id ?? ''), nome, g });
    }

    // áudios (só no aplicar): falhou -> pula o lead. No dry_run, durações estimadas.
    type Pronto = typeof aptos[number] & { audios: { path: string; arq: string; tam: number; dur: number }[] };
    const prontos: Pronto[] = [];
    const ref = textosDoLead('X', 'f', agora);
    for (const a of aptos) {
      if (!aplicar) { prontos.push({ ...a, audios: ref.audios.map((t) => ({ path: '', arq: '', tam: 0, dur: estimarDuracao(t) })) }); continue; }
      const tx = textosDoLead(a.nome, a.g, agora).audios; const audios: Pronto['audios'] = []; let falhou = false;
      const rs = await Promise.all([0, 1, 2].map((i) => gerarAudio(tx[i])));
      for (let i = 0; i < 3; i++) {
        const r = rs[i];
        if (!r) { falhou = true; break; }
        const path = `${ORG}/wa-midia/abertura-${a.contato_id.slice(0, 8)}-${dia}-a${i + 1}-${await h8(tx[i])}.ogg`;
        try { await subir(r.ogg, path); } catch { falhou = true; break; }
        audios.push({ path, arq: `iris-abertura-${a.contato_id.slice(0, 8)}-a${i + 1}.ogg`, tam: r.ogg.length, dur: r.dur });
      }
      if (falhou) puladas.push({ conversa_id: a.conversa_id, motivo: 'falha_audio' }); else prontos.push({ ...a, audios });
    }

    const inicios = gerarInicios({ agora, ini, fim, intervaloMin: intervalo, quantos: prontos.length, ocupados });
    const lote = `iris_abertura_${dia}`;
    const plano: Record<string, unknown>[] = [];
    for (let i = 0; i < prontos.length; i++) {
      const p = prontos[i];
      if (i >= inicios.length) { puladas.push({ conversa_id: p.conversa_id, motivo: 'sem_horario_hoje' }); continue; }
      const t = horariosBolhas(inicios[i], [p.audios[0].dur, p.audios[1].dur, p.audios[2].dur]);
      const tx = textosDoLead(p.nome, p.g, inicios[i]);
      const base = { organizacao_id: ORG, conversa_id: p.conversa_id, contato_id: p.contato_id, canal_id: canal.id, nome_canal_snapshot: canal.nome_interno, telefone_canal_snapshot: canal.numero_conectado, criado_por: MATHEUS, timezone: 'America/Sao_Paulo', status: 'agendada' };
      const meta = (bolha: string, extra = {}) => ({ lote, autor: 'iris', abertura: true, bolha, ...extra });
      const linhas = [
        { ...base, tipo: 'texto', texto: tx.saudacao, executar_em: t[0].toISOString(), metadados: meta('saudacao') },
        ...tx.audios.map((texto, k) => ({ ...base, tipo: 'audio', texto: null, storage_path: p.audios[k].path, mime_type: 'audio/ogg', nome_arquivo: p.audios[k].arq, tamanho_bytes: p.audios[k].tam, executar_em: t[k + 1].toISOString(), metadados: meta('audio' + (k + 1), { origem_audio: 'iris_voz_dinamica', transcricao: texto }) })),
        { ...base, tipo: 'texto', texto: tx.gancho, executar_em: t[4].toISOString(), metadados: meta('gancho') },
      ];
      plano.push({ conversa_id: p.conversa_id, contato_id: p.contato_id, nome: p.nome, genero: p.g, inicio: t[0].toISOString(), fim: t[4].toISOString(), linhas });
    }

    const resumo = { ok: true, aplicado: aplicar, lote, ativo: true, cota, ja_hoje: leadsHoje, restante, candidatos: (brutos ?? []).length, planejados: plano.length, puladas, janela: [ini.toISOString(), fim.toISOString()] };
    if (!aplicar) return json({ ...resumo, plano: plano.map((p) => ({ ...p, linhas: (p.linhas as { tipo: string; texto: string | null; executar_em: string }[]).map((l) => ({ tipo: l.tipo, executar_em: l.executar_em, texto: l.texto })) })) });

    const gravados: string[] = [];
    for (const p of plano) {
      try {
        await armarSessao(String(p.conversa_id), String(p.contato_id ?? ''), canal.id, lote); // 1º a sessão dormente: o bot-runner se cala e a Iris só acorda quando o cliente responde
        await rest('mensagens_agendadas', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify((p.linhas as Record<string, unknown>[]).map((l) => ({ texto: null, storage_path: null, mime_type: null, nome_arquivo: null, tamanho_bytes: null, ...l }))) }); // 5 linhas num só INSERT = atômico (mesmas chaves em todas)
        await rest(`iris_fila_abertura?conversa_id=eq.${p.conversa_id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'agendado' }) });
        await rest(`iris_carteira?conversa_id=eq.${p.conversa_id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ estado: 'abertura_agendada' }) });
        gravados.push(String(p.conversa_id));
      } catch (e) { puladas.push({ conversa_id: p.conversa_id, motivo: 'erro_gravar: ' + (e as Error).message.slice(0, 120) }); }
    }
    // leads sem nome/gênero utilizável saem da fila de abertura (ficam na carteira da Iris, sem abertura automática) para não travarem o próximo lote
    for (const x of puladas) {
      if (x.motivo === 'genero_incerto' || x.motivo === 'nome_invalido') {
        try { await rest(`iris_fila_abertura?conversa_id=eq.${x.conversa_id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'pulado' }) }); } catch { /* segue */ }
      }
    }
    return json({ ...resumo, gravados: gravados.length, gravados_ids: gravados });
  } catch (e) {
    return json({ ok: false, erro: (e as Error).message });
  }
});
