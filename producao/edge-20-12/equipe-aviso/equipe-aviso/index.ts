// equipe-aviso — avisos para a EQUIPE no grupo do WhatsApp da CAF.
// Dono 28/11: "essas notificações não saem mais no sistema, vão direto pro nosso grupo (documentos), pelo Murilo Chip,
// marcando o atendente: o cliente está sem resposta e está perguntando tal coisa".
// Chamadas:
//  · AGENDADOR (cabeçalho x-equipe-secret == webhook_config.equipe), a cada minuto: { acao: 'processar' } — manda os avisos
//    'aguardando' de equipe_avisos_grupo pelo número de equipe_aviso_config, com @menção do atendente (usuarios.telefone).
//  · ADMIN (segredo ou login de administrador): { acao: 'grupos' } lista os grupos do número; { acao: 'teste', texto }
//    manda um texto no grupo configurado (ou em grupo_jid).
// Nunca manda nada a cliente: só ao grupo configurado.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const EVO = (Deno.env.get('EVOLUTION_API_URL') ?? '').replace(/\/+$/, '');
const EVO_KEY = Deno.env.get('EVOLUTION_API_KEY') ?? '';
const LOTE = 8;          // mensagens por rodada (uma por cliente, ~3 s entre elas)
/** motivos que saem também no fim de semana e no feriado (dono 29/11) */
// 02/12 (dono): o aviso de NÚMERO SURDO (vigia numero_surdo_tick) também sai no fim de semana
const MOTIVOS_TODO_DIA = ['ligacao_marcada', 'emergencia_numero_surdo'];
const PAUSA_MS = 3000;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-equipe-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
function seguroIgual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function evo(path: string, init?: RequestInit): Promise<Record<string, unknown> | unknown[]> {
  const res = await fetch(`${EVO}/${path}`, {
    ...init, headers: { 'Content-Type': 'application/json', apikey: EVO_KEY, ...((init?.headers as Record<string, string>) ?? {}) },
    signal: AbortSignal.timeout(25_000),
  });
  const txt = await res.text();
  let j: unknown = null; try { j = JSON.parse(txt); } catch { /* texto cru */ }
  if (!res.ok) throw new Error(`evolution ${res.status}: ${txt.slice(0, 240)}`);
  return (j ?? {}) as Record<string, unknown>;
}
const jidDe = (tel: string) => tel.replace(/\D/g, '') + '@s.whatsapp.net';
/** chave do celular brasileiro sem o nono dígito (o WhatsApp guarda 55 51 9xxxx-xxxx de muitos números como 55 51 xxxx-xxxx) */
const chaveTel = (t: string) => { const d = String(t ?? '').replace(/\D/g, ''); return d.length === 13 && d.startsWith('55') && d[4] === '9' ? d.slice(0, 4) + d.slice(5) : d; };
/** 28/11: o grupo DOCUMENTOS CLIENTES CAF é endereçado por LID (identificador oculto): para a marcação aparecer como
 *  "@Juliana", o texto leva "@<lid>" e o mentioned leva "<lid>@lid". O participante traz os dois (id = lid, phoneNumber). */
async function lidsDoGrupo(instancia: string, grupoJid: string): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  try {
    // (o /group/participants desta Evolution não traz o telefone; o fetchAllGroups com participantes traz id = lid + phoneNumber)
    const todos = await evo(`group/fetchAllGroups/${encodeURIComponent(instancia)}?getParticipants=true`, { method: 'GET' });
    const g = (Array.isArray(todos) ? todos : []).find((x) => (x as Record<string, unknown>)?.id === grupoJid) as Record<string, unknown> | undefined;
    const ps = (Array.isArray(g?.participants) ? g!.participants : []) as Array<Record<string, unknown>>;
    for (const p of ps) {
      const id = String(p.id ?? ''); const tel = String(p.phoneNumber ?? '').split('@')[0].replace(/\D/g, '');
      if (id.endsWith('@lid') && tel) mapa.set(chaveTel(tel), id);
    }
  } catch { /* sem o mapa: a marcação vai pelo telefone */ }
  return mapa;
}

type Cfg = { organizacao_id: string; canal_id: string | null; grupo_jid: string | null; grupo_nome: string | null; ativo: boolean };
type Aviso = { id: string; atendente_id: string | null; texto: string; tentativas: number };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  try {
    if (!EVO || !EVO_KEY) return json({ error: 'Servidor do WhatsApp não configurado.' }, 503);
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    const body = await req.json().catch(() => ({})) as { acao?: string; texto?: string; grupo_jid?: string; organizacao_id?: string };
    const acao = String(body.acao ?? 'processar');

    // ---- quem chama: agendador (segredo) ou administrador logado ----
    let autorizado = false; let orgDoAdmin: string | null = null;
    const segredo = req.headers.get('x-equipe-secret');
    if (segredo !== null) {
      const { data: wc } = await admin.from('webhook_config').select('secret').eq('chave', 'equipe').maybeSingle();
      if (!wc?.secret || !seguroIgual(segredo, wc.secret as string)) return json({ error: 'unauthorized' }, 401);
      autorizado = true;
    } else {
      const usuario = createClient(SUPABASE_URL, ANON, {
        global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false },
      });
      const { data: quem } = await usuario.auth.getUser();
      if (!quem?.user) return json({ error: 'Faça login de novo.' }, 401);
      const { data: m } = await admin.from('organizacao_usuarios').select('organizacao_id, role').eq('usuario_id', quem.user.id).eq('role', 'admin').limit(1).maybeSingle();
      if (!m) return json({ error: 'Só o administrador.' }, 403);
      autorizado = true; orgDoAdmin = m.organizacao_id as string;
    }
    if (!autorizado) return json({ error: 'unauthorized' }, 401);

    // ---- configuração (uma organização: a CAF) ----
    let cfgQ = admin.from('equipe_aviso_config').select('organizacao_id, canal_id, grupo_jid, grupo_nome, ativo');
    if (orgDoAdmin) cfgQ = cfgQ.eq('organizacao_id', orgDoAdmin);
    else if (body.organizacao_id) cfgQ = cfgQ.eq('organizacao_id', body.organizacao_id);
    const { data: cfgs, error: cfgErr } = await cfgQ.limit(1);
    if (cfgErr) return json({ error: 'equipe_aviso_config: ' + cfgErr.message }, 500);
    const cfg = ((cfgs ?? []) as Cfg[])[0] ?? null;
    if (!cfg?.canal_id) return json({ error: 'Configure o número do aviso (equipe_aviso_config.canal_id).', encontrados: (cfgs ?? []).length }, 400);
    const { data: canal } = await admin.from('canais').select('id, instancia_externa, status_integracao, nome_interno').eq('id', cfg.canal_id).maybeSingle();
    const instancia = String(canal?.instancia_externa ?? '');
    if (!instancia) return json({ error: 'Número sem instância na Evolution.' }, 400);

    if (acao === 'grupos') {
      const r = await evo(`group/fetchAllGroups/${encodeURIComponent(instancia)}?getParticipants=true`, { method: 'GET' });
      const lista = (Array.isArray(r) ? r : []) as Array<Record<string, unknown>>;
      return json({
        ok: true, numero: canal?.nome_interno, grupos: lista.map((g) => ({
          id: g.id, nome: g.subject, tamanho: g.size ?? (Array.isArray(g.participants) ? (g.participants as unknown[]).length : null),
          // (28/11: o grupo é por LID — o participante traz o identificador oculto e, nas versões novas, o telefone junto)
          participantes: (Array.isArray(g.participants) ? g.participants as Array<Record<string, unknown>> : []),
        })),
      });
    }

    // LID de cada número (o grupo marca as pessoas pelo identificador oculto, não pelo telefone) — só consulta, não envia
    if (acao === 'numeros') {
      const nums = (Array.isArray((body as { numeros?: unknown }).numeros) ? (body as { numeros: unknown[] }).numeros : []).map((n) => String(n).replace(/\D/g, '')).filter((n) => n.length >= 10);
      const r = await evo(`chat/whatsappNumbers/${encodeURIComponent(instancia)}`, { method: 'POST', body: JSON.stringify({ numbers: nums }) });
      return json({ ok: true, resultado: r });
    }

    if (acao === 'marcacoes') {
      if (!cfg.grupo_jid) return json({ error: 'Grupo não configurado.' }, 400);
      const lids = await lidsDoGrupo(instancia, cfg.grupo_jid);
      const { data: us } = await admin.from('usuarios').select('nome, telefone').eq('ativo', true);
      return json({ ok: true, participantes_com_lid: lids.size, usuarios: ((us ?? []) as Array<{ nome: string; telefone: string | null }>).map((u) => {
        const tel = String(u.telefone ?? '').replace(/\D/g, '');
        return { nome: u.nome, tem_telefone: tel.length >= 10, no_grupo: !!lids.get(chaveTel(tel)) };
      }) });
    }

    if (acao === 'teste') {
      const alvo = String(body.grupo_jid ?? cfg.grupo_jid ?? '');
      if (!alvo.endsWith('@g.us')) return json({ error: 'Grupo não configurado.' }, 400);
      const texto = String(body.texto ?? 'Teste do aviso da equipe (Atenvo).');
      const r = await evo(`message/sendText/${encodeURIComponent(instancia)}`, { method: 'POST', body: JSON.stringify({ number: alvo, text: texto }) });
      return json({ ok: true, id: (r as Record<string, { id?: string }>)?.key?.id ?? null });
    }

    // ---- processar a fila: UMA mensagem por cliente, no formato do Theo (dono 28/11), com a @menção do atendente ----
    if (!cfg.ativo || !cfg.grupo_jid) return json({ ok: true, pulado: 'aviso de equipe desligado ou sem grupo' });
    // dono 28/11: nada de aviso no sábado, no domingo ou em feriado — só de segunda a sexta (calendário do Dashboard).
    // Exceção (dono 29/11, "se sair nos finais de semana, pode colocar… isso é muito importante"): a LIGAÇÃO MARCADA pela Iris sai todo dia.
    const { data: util } = await admin.rpc('dia_util_sp');
    const diaUtil = util === true;
    if (String(canal?.status_integracao ?? '') !== 'conectado') return json({ ok: true, pulado: 'número desconectado' });
    let q = admin.from('equipe_avisos_grupo').select('id, atendente_id, texto, tentativas')
      .eq('organizacao_id', cfg.organizacao_id).eq('status', 'aguardando').lt('tentativas', 5);
    if (!diaUtil) q = q.in('motivo', MOTIVOS_TODO_DIA);
    const { data: pend } = await q.order('criado_em', { ascending: true }).limit(LOTE);
    if (!diaUtil && !(pend ?? []).length) return json({ ok: true, pulado: 'fim de semana ou feriado' });
    let enviados = 0; let falhas = 0;
    const lids = (pend ?? []).length ? await lidsDoGrupo(instancia, cfg.grupo_jid) : new Map<string, string>();
    for (const [i, a] of ((pend ?? []) as Aviso[]).entries()) {
      if (i > 0) await dormir(PAUSA_MS);
      let mencionados: string[] = []; let texto = a.texto;
      if (a.atendente_id) {
        const { data: u } = await admin.from('usuarios').select('telefone').eq('id', a.atendente_id).maybeSingle();
        const tel = String(u?.telefone ?? '').replace(/\D/g, '');
        if (tel.length >= 10 && texto.includes('@' + tel)) {
          const lid = lids.get(chaveTel(tel));
          if (lid) { texto = texto.split('@' + tel).join('@' + lid.split('@')[0]); mencionados = [lid]; }
          else mencionados = [jidDe(tel)];
        }
      }
      try {
        const r = await evo(`message/sendText/${encodeURIComponent(instancia)}`, {
          method: 'POST', body: JSON.stringify({ number: cfg.grupo_jid, text: texto, ...(mencionados.length ? { mentioned: mencionados } : {}) }),
        });
        const id = (r as Record<string, { id?: string }>)?.key?.id ?? null;
        await admin.from('equipe_avisos_grupo').update({ status: 'enviado', enviado_em: new Date().toISOString(), message_id: id, erro: null, tentativas: a.tentativas + 1 }).eq('id', a.id);
        enviados++;
      } catch (e) {
        const msg = String((e as Error)?.message ?? e).slice(0, 300);
        await admin.from('equipe_avisos_grupo').update({ erro: msg, tentativas: a.tentativas + 1, status: a.tentativas + 1 >= 5 ? 'falhou' : 'aguardando' }).eq('id', a.id);
        falhas++;
      }
    }
    return json({ ok: true, enviados, falhas, grupo: cfg.grupo_nome });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e).slice(0, 300) }, 500);
  }
});
