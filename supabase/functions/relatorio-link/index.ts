// relatorio-link — o "relatório do dia por link" gerado NA NUVEM (antes: Python no Mac, ~/Atenvo/relatorios-v3).
// Coleta (RPC relatorio_dia_bruto) → modelo (./modelo.ts, porta do relatorio.py) → HTML animado (./historia.ts, porta do
// historia.py) → arquivo no depósito público "relatorios" com nome difícil de adivinhar → link /r/?c=<código> (sem senha).
// Chamadas (POST, JSON):
//  · { acao: 'previa', dia? }  gera o relatório do dia (padrão: hoje em Brasília), guarda e devolve { ok, link }. NÃO envia nada.
//  · { acao: 'enviar', dia? }  faz o mesmo e manda UMA mensagem de texto com o link no grupo de equipe_aviso_config (mesmo
//    caminho do equipe-aviso: número do canal_id, Evolution sendText). Um envio por dia (relatorio_link_envios, dia único):
//    o dia repetido é recusado (409). Só funciona com o interruptor RELATORIO_LINK_ATIVO === 'sim' (padrão: desligado).
// Quem chama: agendador/manual com o cabeçalho x-relatorio-secret == webhook_config.secret (chave 'relatorio_link'), ou
// administrador logado. Esta função não tem cron e não mexe na avaliacao-diaria (o envio das 22:10 continua o de sempre).
// Nunca manda nada a cliente: só ao grupo configurado.
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { type DiaBruto, type Dolar, montarModelo, type Periodo } from './modelo.ts';
import { montarHtml } from './historia.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const EVO = (Deno.env.get('EVOLUTION_API_URL') ?? '').replace(/\/+$/, '');
const EVO_KEY = Deno.env.get('EVOLUTION_API_KEY') ?? '';
const DEPOSITO = 'relatorios';
const PAGINA = 'https://atenvo-cs4.pages.dev/r/?c=';
/** Texto que vai ao grupo (trocar aqui). {dia_semana} = "Sábado", {data} = "28/11", {link} = o endereço do relatório. */
const MENSAGEM = '📊 *Relatório do dia — {dia_semana}, {data}*\n\nAbre direto, sem senha:\n{link}';
const SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-relatorio-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
function seguroIgual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
/** erro da Evolution com o status HTTP (0 = não houve resposta: rede/tempo esgotado) */
class ErroEvo extends Error { constructor(public status: number, msg: string) { super(msg); } }
async function evo(path: string, init?: RequestInit): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(`${EVO}/${path}`, {
      ...init, headers: { 'Content-Type': 'application/json', apikey: EVO_KEY, ...((init?.headers as Record<string, string>) ?? {}) },
      signal: AbortSignal.timeout(25_000),
    });
  } catch (e) { throw new ErroEvo(0, 'evolution sem resposta: ' + String((e as Error)?.message ?? e).slice(0, 200)); }
  const txt = await res.text();
  let j: unknown = null; try { j = JSON.parse(txt); } catch { /* texto cru */ }
  if (!res.ok) throw new ErroEvo(res.status, `evolution ${res.status}: ${txt.slice(0, 240)}`);
  return (j ?? {}) as Record<string, unknown>;
}

const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const maisDias = (dia: string, k: number) => { const d = new Date(dia + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
const brData = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
const hex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
function textoDoGrupo(dia: string, link: string): string {
  return MENSAGEM.replace('{dia_semana}', SEMANA[new Date(dia + 'T00:00:00Z').getUTCDay()]).replace('{data}', `${dia.slice(8, 10)}/${dia.slice(5, 7)}`).replace('{link}', link);
}

/** Dólar do Banco Central (série 1), de 14 dias antes até o dia: cobre a janela do dia e a da semana anterior. Falhou → [] (custo sai zerado, como no Python). */
async function dolarBcb(dia: string): Promise<Dolar> {
  try {
    const u = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados?formato=json&dataInicial=${brData(maisDias(dia, -14))}&dataFinal=${brData(dia)}`;
    const r = await fetch(u, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return [];
    const j = await r.json();
    return Array.isArray(j) ? j as Dolar : [];
  } catch { return []; }
}
/** as cotações de 7 dias antes até o dia (a mesma janela que o coleta.py pede para cada período) */
function janelaDolar(serie: Dolar, dia: string): Dolar {
  const ini = maisDias(dia, -7);
  return serie.filter((r) => { const [d, m, a] = String(r.data).split('/'); const k = `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`; return k >= ini && k <= dia; });
}

type Bruto = { dia: DiaBruto; periodo: Periodo };
async function bruto(admin: SupabaseClient, dia: string): Promise<Bruto> {
  const { data, error } = await admin.rpc('relatorio_dia_bruto', { p_dia: dia });
  if (error) throw new Error('relatorio_dia_bruto(' + dia + '): ' + error.message);
  const b = data as Bruto | null;
  if (!b?.dia?.dados || !b?.dia?.extras || !b?.periodo) throw new Error('relatorio_dia_bruto(' + dia + ') veio vazio');
  return b;
}

/** gera o relatório do dia e guarda no depósito; devolve o código (o ?c= do link) */
async function gerar(admin: SupabaseClient, dia: string, codigo: string): Promise<{ link: string; comparacao: boolean; dolar: number; bytes: number }> {
  const atual = await bruto(admin, dia);
  // a semana anterior é só para os selos de variação: sem ela o relatório sai sem comparação (como no Python sem o arquivo)
  const ant = maisDias(dia, -7);
  let anterior: Bruto | null = null;
  try { anterior = await bruto(admin, ant); } catch (e) { console.error('[relatorio-link] sem comparação:', String((e as Error)?.message ?? e).slice(0, 200)); }
  const serie = await dolarBcb(dia);
  const dolar = janelaDolar(serie, dia);
  const J = montarModelo(atual.dia, { ...atual.periodo, dolar }, anterior?.dia ?? null, anterior ? { ...anterior.periodo, dolar: janelaDolar(serie, ant) } : null, dolar, new Date());
  const html = montarHtml(J);
  const corpo = new TextEncoder().encode(html);
  const { error } = await admin.storage.from(DEPOSITO).upload(`${codigo}.html`, corpo, { contentType: 'text/html; charset=utf-8', upsert: false });
  if (error) throw new Error('depósito: ' + error.message);
  return { link: PAGINA + codigo, comparacao: !!anterior, dolar: dolar.length, bytes: corpo.length };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    const body = await req.json().catch(() => ({})) as { acao?: string; dia?: string; organizacao_id?: string };
    const acao = String(body.acao ?? 'previa');

    // ---- quem chama: agendador/manual (segredo) ou administrador logado ----
    let orgDoAdmin: string | null = null;
    const segredo = req.headers.get('x-relatorio-secret');
    if (segredo !== null) {
      const { data: wc } = await admin.from('webhook_config').select('secret').eq('chave', 'relatorio_link').maybeSingle();
      if (!wc?.secret || !seguroIgual(segredo, wc.secret as string)) return json({ error: 'unauthorized' }, 401);
    } else {
      const usuario = createClient(SUPABASE_URL, ANON, {
        global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false },
      });
      const { data: quem } = await usuario.auth.getUser();
      if (!quem?.user) return json({ error: 'Faça login de novo.' }, 401);
      const { data: m } = await admin.from('organizacao_usuarios').select('organizacao_id, role').eq('usuario_id', quem.user.id).eq('role', 'admin').limit(1).maybeSingle();
      if (!m) return json({ error: 'Só o administrador.' }, 403);
      orgDoAdmin = m.organizacao_id as string;
    }

    if (acao !== 'previa' && acao !== 'enviar') return json({ error: 'Ação desconhecida: use "previa" ou "enviar".' }, 400);
    const hoje = hojeSP();
    const dia = String(body.dia ?? hoje);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || Number.isNaN(new Date(dia + 'T00:00:00Z').getTime()) || maisDias(dia, 0) !== dia) return json({ error: 'Dia inválido: use AAAA-MM-DD.' }, 400);
    if (dia > hoje) return json({ error: 'Esse dia ainda não chegou.' }, 400);
    const codigo = `dia-${dia}-${hex(10)}`;   // 20 hex aleatórios: o nome do arquivo é o segredo do link

    if (acao === 'previa') {
      const r = await gerar(admin, dia, codigo);
      return json({ ok: true, dia, link: r.link, comparacao: r.comparacao, cotacoes_dolar: r.dolar, bytes: r.bytes });
    }

    // ---- enviar: interruptor, grupo, um envio por dia ----
    if (Deno.env.get('RELATORIO_LINK_ATIVO') !== 'sim') return json({ error: 'Envio do relatório por link desligado (RELATORIO_LINK_ATIVO).', bloqueado: true }, 403);
    if (!EVO || !EVO_KEY) return json({ error: 'Servidor do WhatsApp não configurado.' }, 503);
    let cfgQ = admin.from('equipe_aviso_config').select('organizacao_id, canal_id, grupo_jid, grupo_nome');
    if (orgDoAdmin) cfgQ = cfgQ.eq('organizacao_id', orgDoAdmin);
    else if (body.organizacao_id) cfgQ = cfgQ.eq('organizacao_id', body.organizacao_id);
    const { data: cfgs, error: cfgErr } = await cfgQ.limit(1);
    if (cfgErr) return json({ error: 'equipe_aviso_config: ' + cfgErr.message }, 500);
    const cfg = ((cfgs ?? []) as Array<{ canal_id: string | null; grupo_jid: string | null; grupo_nome: string | null }>)[0] ?? null;
    if (!cfg?.canal_id) return json({ error: 'Configure o número do aviso (equipe_aviso_config.canal_id).' }, 400);
    if (!String(cfg.grupo_jid ?? '').endsWith('@g.us')) return json({ error: 'Grupo não configurado.' }, 400);
    const { data: canal } = await admin.from('canais').select('id, instancia_externa, status_integracao').eq('id', cfg.canal_id).maybeSingle();
    const instancia = String(canal?.instancia_externa ?? '');
    if (!instancia) return json({ error: 'Número sem instância na Evolution.' }, 400);
    if (String(canal?.status_integracao ?? '') !== 'conectado') return json({ error: 'Número do aviso desconectado.' }, 409);

    // reserva o dia ANTES de gerar e de mandar: a segunda chamada do mesmo dia bate no único (23505) e não envia
    const { data: reserva, error: resErr } = await admin.from('relatorio_link_envios').insert({ dia, codigo, status: 'enviando' }).select('id').single();
    if (resErr) {
      if (resErr.code === '23505') {
        const { data: ja } = await admin.from('relatorio_link_envios').select('codigo, status, criado_em').eq('dia', dia).maybeSingle();
        return json({ error: 'O relatório deste dia já foi enviado.', dia, status: ja?.status ?? null, link: ja?.codigo ? PAGINA + ja.codigo : null }, 409);
      }
      return json({ error: 'relatorio_link_envios: ' + resErr.message }, 500);
    }
    const soltar = () => admin.from('relatorio_link_envios').delete().eq('id', reserva.id);
    let r: Awaited<ReturnType<typeof gerar>>;
    try { r = await gerar(admin, dia, codigo); } catch (e) { await soltar(); throw e; }   // nada saiu: libera o dia

    try {
      const resp = await evo(`message/sendText/${encodeURIComponent(instancia)}`, { method: 'POST', body: JSON.stringify({ number: cfg.grupo_jid, text: textoDoGrupo(dia, r.link) }) });
      const id = (resp as Record<string, { id?: string }>)?.key?.id ?? null;
      await admin.from('relatorio_link_envios').update({ status: 'enviado', id_mensagem: id }).eq('id', reserva.id);
      return json({ ok: true, dia, link: r.link, enviado: true, grupo: cfg.grupo_nome, id_mensagem: id, comparacao: r.comparacao, cotacoes_dolar: r.dolar });
    } catch (e) {
      const st = e instanceof ErroEvo ? e.status : 0; const msg = String((e as Error)?.message ?? e).slice(0, 300);
      // recusa clara (4xx): não saiu, libera o dia. Sem resposta ou 5xx: pode ter saído — fica 'incerto' e segura o dia (conferir no grupo)
      if (st >= 400 && st < 500) { await soltar(); return json({ error: msg, dia, link: r.link, enviado: false }, 502); }
      await admin.from('relatorio_link_envios').update({ status: 'incerto' }).eq('id', reserva.id);
      return json({ error: msg, dia, link: r.link, enviado: null, status: 'incerto' }, 502);
    }
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e).slice(0, 300) }, 500);
  }
});
