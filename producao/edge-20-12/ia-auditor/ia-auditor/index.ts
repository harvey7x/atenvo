// ia-auditor (28/11): audita conversas das IAs (detector + verificador). Só leitura. Só a chave de serviço.
//   { acao:'auditar', conversas: [uuid…], desde: iso }  → para cada conversa, os erros CONFIRMADOS (o detector aponta, o verificador confirma)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { chamarGeminiJson, MODELO_DEFAULT, modeloEnvChat } from '../ia-sdr/gemini.ts';
import { SYSTEM_DETECTOR, SCHEMA_DETECTOR, SYSTEM_VERIFICADOR, SCHEMA_VERIFICADOR } from './regras.ts';

type Msg = { direcao: string; tipo: string; conteudo: string | null; metadados: Record<string, unknown> | null; criado_em: string; autor_id: string | null; origem: string | null };
const modelo = () => modeloEnvChat() || MODELO_DEFAULT;

Deno.serve(async (req) => {
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  // quem chama: o agendador (segredo 'equipe') ou a chave de serviço
  const seg = req.headers.get('x-equipe-secret');
  let ok = false;
  if (seg) { const { data: wc } = await admin.from('webhook_config').select('secret').eq('chave', 'equipe').maybeSingle(); ok = !!wc?.secret && wc.secret === seg; }
  else { const tok = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, ''); try { ok = JSON.parse(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch { ok = false; } }
  if (!ok) return new Response('nao', { status: 401 });
  const corpo = await req.json().catch(() => ({})) as { acao?: string; conversas?: string[]; desde?: string; limite?: number };
  // 28/11: LOTE do dia (agendador da noite): as conversas do dia (SP) ainda não lidas → audita → grava em ia_auditoria
  let conversas = corpo.conversas ?? [];
  let desde = corpo.desde ?? new Date(Date.now() - 24 * 3600_000).toISOString();
  const diaSP = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  if (corpo.acao === 'lote') {
    const { data: pend } = await admin.rpc('ia_auditoria_pendentes', { p_dia: diaSP, p_limite: Math.min(40, corpo.limite ?? 30) });
    conversas = ((pend ?? []) as { conversa_id: string }[]).map((x) => x.conversa_id);
    desde = new Date(`${diaSP}T03:00:00Z`).toISOString();
    if (!conversas.length) return new Response(JSON.stringify({ lote: 0, fim: true }), { headers: { 'content-type': 'application/json' } });
  }
  const out: unknown[] = new Array(conversas.length);
  let i = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (i < conversas.length) {
      const k = i++; const cid = conversas[k];
      try {
        const { data: ms } = await admin.from('mensagens').select('direcao, tipo, conteudo, metadados, criado_em, autor_id, origem')
          .eq('conversa_id', cid).gte('criado_em', new Date(new Date(desde).getTime() - 6 * 3600_000).toISOString())
          .not('tipo', 'in', '(nota_interna,sistema)').order('criado_em', { ascending: false }).limit(40);
        const linhas = ((ms ?? []) as Msg[]).reverse().map((m) => {
          const tx = String((m.metadados?.transcricao as string) || m.conteudo || `(${m.tipo})`).replace(/\s+/g, ' ').slice(0, 400);
          const quem = m.direcao === 'entrada' ? '[cliente]' : (m.metadados?.fluxo === 'ia_sdr' ? `[IA:${(m.metadados?.agente as string) || 'iris'}]` : (m.autor_id || m.origem === 'telefone' ? '[equipe]' : '[sistema/robô]'));
          return `${quem}${m.tipo === 'audio' && m.direcao !== 'entrada' ? ' (áudio)' : ''} ${tx}`;
        }).join('\n');
        if (!linhas.includes('[cliente]') || !linhas.includes('[IA:')) { out[k] = { conversa_id: cid, erros: [], pulou: true }; continue; }
        const d = await chamarGeminiJson(modelo(), { system: SYSTEM_DETECTOR, partes: [{ text: `CONVERSA:\n${linhas.slice(-9000)}` }], schema: SCHEMA_DETECTOR, temperatura: 0, maxTokens: 4096, orcamentoPensar: 1024 });
        const achados = (Array.isArray((d.json as { erros?: unknown[] }).erros) ? (d.json as { erros: Record<string, string>[] }).erros : []).filter((e) => e.gravidade !== 'baixa').slice(0, 4);
        const conf: unknown[] = [];
        for (const e of achados) {
          const v = await chamarGeminiJson(modelo(), { system: SYSTEM_VERIFICADOR, partes: [{ text: `CONVERSA:\n${linhas.slice(-9000)}\n\nERRO APONTADO:\n${JSON.stringify(e)}` }], schema: SCHEMA_VERIFICADOR, temperatura: 0, maxTokens: 2048, orcamentoPensar: 768 });
          if ((v.json as { confirmado?: boolean }).confirmado === true) conf.push({ ...e, verificador: String((v.json as { motivo?: string }).motivo ?? '').slice(0, 220) });
        }
        out[k] = { conversa_id: cid, apontados: achados.length, erros: conf };
      } catch (e) { out[k] = { conversa_id: cid, erro: String((e as Error).message).slice(0, 120) }; }
    }
  }));
  if (corpo.acao === 'lote') {
    const rows = (out as { conversa_id: string; apontados?: number; erros?: unknown[]; erro?: string }[]).filter((x) => x && !x.erro)
      .map((x) => ({ dia: diaSP, conversa_id: x.conversa_id, apontados: x.apontados ?? 0, erros: x.erros ?? [] }));
    if (rows.length) await admin.from('ia_auditoria').upsert(rows, { onConflict: 'dia,conversa_id' });
    return new Response(JSON.stringify({ lote: rows.length, com_erro: rows.filter((r) => (r.erros as unknown[]).length).length }), { headers: { 'content-type': 'application/json' } });
  }
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
});
