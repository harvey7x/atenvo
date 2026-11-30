// planilha-dia-envio — a PLANILHA DE CLIENTES de cada atendente no grupo da equipe às 22:12, logo depois do relatório do
// dia das 22:10 (dono 28/11/2026; era 18:30 até 30/11: "a lista deve ser enviada às 22h, junto com o relatório").
// "Às 6h30 [18h30], a gente vai entregar as planilhas de cada atendente no nosso grupo de WhatsApp"; "esse envio tem que
// ser de segunda a sexta... sábado e domingo não conta. Porque segunda vai ir até os clientes que foram de sábado e domingo".
// Chamadas (cabeçalho x-planilha-secret == webhook_config.planilha_dia):
//  · AGENDADOR, seg–sex 22:12 de Brasília (cron '12 1 * * 2-6' em GMT): { acao: 'enviar' } — só com planilha_dia_envio_config.ativo, só em DIA ÚTIL
//    (planilha_dia_util: feriado não manda) e depois das 18:00 do dia (a planilha do dia já fechou).
//  · { acao: 'previa', dia? } devolve os PDFs (base64) sem mandar nada.
// Um PDF por atendente (quem teve cliente do dia, mexeu em "Para resolver" ou teve Remarketing no dia), 6 s entre eles, pelo número e no grupo
// de planilha_dia_envio_config. Nunca manda nada a cliente. Um envio por atendente por dia (planilha_dia_envios: a vaga
// 'enviando'/'enviado'/'incerto' é única; 'falhou' deixa tentar de novo).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { legendaDe, linhasDoPdf, montarPdf, nomeArquivoDe, recebe, type DadosDia } from './pdf.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const EVO = (Deno.env.get('EVOLUTION_API_URL') ?? '').replace(/\/+$/, '');
const EVO_KEY = Deno.env.get('EVOLUTION_API_KEY') ?? '';
const PAUSA_MS = 6000;

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
function seguroIgual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function paraBase64(b: Uint8Array): string {
  let s = ''; const passo = 0x8000;
  for (let i = 0; i < b.length; i += passo) s += String.fromCharCode(...b.subarray(i, i + passo));
  return btoa(s);
}
/** o dia e a hora em Brasília (UTC−3 fixo) */
const agoraSP = () => { const d = new Date(Date.now() - 3 * 3_600_000).toISOString(); return { dia: d.slice(0, 10), hora: d.slice(11, 16) }; };

type Cfg = { organizacao_id: string; ativo: boolean; canal_id: string | null; grupo_jid: string | null; grupo_nome: string | null };

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    const segredo = req.headers.get('x-planilha-secret') ?? '';
    const { data: wc } = await admin.from('webhook_config').select('secret').eq('chave', 'planilha_dia').maybeSingle();
    if (!wc?.secret || !segredo || !seguroIgual(segredo, wc.secret as string)) return json({ error: 'unauthorized' }, 401);
    const body = await req.json().catch(() => ({})) as { acao?: string; dia?: string };
    const acao = String(body.acao ?? 'enviar');

    const { data: cfgs, error: cfgErr } = await admin.from('planilha_dia_envio_config')
      .select('organizacao_id, ativo, canal_id, grupo_jid, grupo_nome').limit(1);
    if (cfgErr) return json({ error: 'planilha_dia_envio_config: ' + cfgErr.message }, 500);
    const cfg = ((cfgs ?? []) as Cfg[])[0];
    if (!cfg) return json({ error: 'sem configuração' }, 400);

    const agora = agoraSP();
    const dia = /^\d{4}-\d{2}-\d{2}$/.test(String(body.dia ?? '')) ? String(body.dia) : agora.dia;
    if (acao === 'enviar') {
      if (!cfg.ativo) return json({ ok: true, desligado: true });
      const { data: util } = await admin.rpc('planilha_dia_util', { p_dia: dia });
      if (util !== true) return json({ ok: true, fora_do_dia_util: dia });
      if (dia === agora.dia && agora.hora < '18:00') return json({ ok: true, cedo: agora.hora });
    } else if (acao !== 'previa') return json({ error: 'acao inválida' }, 400);

    const { data: dados, error: dErr } = await admin.rpc('planilha_dia_envio_dados', { p_org: cfg.organizacao_id, p_dia: dia });
    if (dErr) return json({ error: 'planilha_dia_envio_dados: ' + dErr.message }, 500);
    const d = dados as DadosDia;
    const geradoEm = new Date().toISOString();
    const quem = (d.atendentes ?? []).filter(recebe);

    if (acao === 'previa') {
      const arquivos = [];
      for (const a of quem) {
        const pdf = await montarPdf(d, a, geradoEm);
        arquivos.push({ atendente: a.atendente, nome: nomeArquivoDe(a.atendente, d.dia), legenda: legendaDe(a.atendente, d.dia),
          linhas: linhasDoPdf(a), pdf_base64: paraBase64(pdf) });
      }
      return json({ ok: true, dia: d.dia, arquivos });
    }

    // ---- enviar: o número (instância da Evolution) e o grupo ----
    if (!EVO || !EVO_KEY) return json({ error: 'Servidor do WhatsApp não configurado.' }, 503);
    if (!cfg.canal_id || !cfg.grupo_jid) return json({ error: 'Configure o número e o grupo (planilha_dia_envio_config).' }, 400);
    const { data: canal } = await admin.from('canais').select('instancia_externa').eq('id', cfg.canal_id).maybeSingle();
    const instancia = String(canal?.instancia_externa ?? '');
    if (!instancia) return json({ error: 'Número sem instância na Evolution.' }, 400);

    const res: Array<Record<string, unknown>> = [];
    let primeiro = true;
    for (const a of quem) {
      // a vaga: um envio por atendente por dia (outra chamada no mesmo dia pula)
      const { data: vaga, error: vErr } = await admin.from('planilha_dia_envios')
        .insert({ organizacao_id: cfg.organizacao_id, dia: d.dia, atendente_id: a.atendente_id, status: 'enviando',
                  linhas: linhasDoPdf(a) })
        .select('id').maybeSingle();
      if (vErr || !vaga) { res.push({ atendente: a.atendente, pulou: vErr?.code === '23505' ? 'ja_enviado' : (vErr?.message ?? 'sem_vaga') }); continue; }
      try {
        if (!primeiro) await dormir(PAUSA_MS);
        primeiro = false;
        const pdf = await montarPdf(d, a, geradoEm);
        const r = await fetch(`${EVO}/message/sendMedia/${encodeURIComponent(instancia)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: EVO_KEY },
          body: JSON.stringify({ number: cfg.grupo_jid, mediatype: 'document', mimetype: 'application/pdf', media: paraBase64(pdf),
                                 fileName: nomeArquivoDe(a.atendente, d.dia), caption: legendaDe(a.atendente, d.dia) }),
          signal: AbortSignal.timeout(45_000),
        });
        const txt = await r.text();
        if (!r.ok) throw new Error(`evolution ${r.status}: ${txt.slice(0, 200)}`);
        let id: string | null = null;
        try { id = (JSON.parse(txt) as { key?: { id?: string } })?.key?.id ?? null; } catch { /* sem id */ }
        await admin.from('planilha_dia_envios').update({ status: 'enviado', message_id: id, enviado_em: new Date().toISOString() }).eq('id', vaga.id);
        res.push({ atendente: a.atendente, enviado: true });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        // sem resposta (tempo esgotado): pode ter chegado — fica 'incerto' (não manda de novo sozinho)
        const incerto = /timed? ?out|aborted|TimeoutError/i.test(msg);
        await admin.from('planilha_dia_envios').update({ status: incerto ? 'incerto' : 'falhou', erro: msg.slice(0, 500) }).eq('id', vaga.id);
        res.push({ atendente: a.atendente, erro: msg.slice(0, 200), incerto });
      }
    }
    return json({ ok: true, dia: d.dia, grupo: cfg.grupo_nome, resultado: res });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
