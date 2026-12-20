// crise-vigia (28/11): acha os clientes INSATISFEITOS (busca por palavras → a IA lê a conversa e confirma), avisa a equipe pelo Theo no grupo
// e PAUSA a IA naquela conversa. Ações (só com o segredo 'equipe' ou a chave de serviço):
//   { acao:'varredura', dias, gravar }   → classifica os candidatos dos últimos N dias; gravar=true guarda em crise_casos (NADA é enviado)
//   { acao:'avisar_varredura' }          → os casos 'novo' da varredura viram aviso do Theo (+ IA pausada se ela ainda está ativa)
//   { acao:'processar' }                 → (agendador) o vigia ao vivo, só com crise_config.ativo
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { chamarGeminiJson, MODELO_DEFAULT, modeloEnvChat } from '../ia-sdr/gemini.ts';
import { SYSTEM_CRISE, SCHEMA_CRISE, normalizar, type Classificacao } from './crise.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
type Cand = { conversa_id: string; contato_id: string; mensagem_id: string; mensagem_em: string; frase: string; nome: string; agente: string; trecho: string; situacao: string };

async function classificar(c: Cand): Promise<Classificacao | null> {
  try {
    const r = await chamarGeminiJson(modeloEnvChat() || MODELO_DEFAULT, {
      system: SYSTEM_CRISE,
      partes: [{ text: `Cliente: ${c.nome || '(sem nome)'}\nSituação do cliente: ${c.situacao || '—'}\n\nTRECHO DA CONVERSA (mais antigo em cima):\n${(c.trecho ?? '').slice(-6000)}\n\nMENSAGEM QUE ACENDEU O ALERTA: ${c.frase}` }],
      schema: SCHEMA_CRISE, temperatura: 0, maxTokens: 2048, orcamentoPensar: 512,
    });
    return normalizar(r.json, c.frase);
  } catch { return null; }
}
async function emLotes<T, R>(itens: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(itens.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < itens.length) { const k = i++; out[k] = await f(itens[k]); } }));
  return out;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST' }, 405);
  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  // quem chama: o agendador (segredo 'equipe') ou a chave de serviço
  const seg = req.headers.get('x-equipe-secret');
  let ok = false;
  if (seg) { const { data: wc } = await admin.from('webhook_config').select('secret').eq('chave', 'equipe').maybeSingle(); ok = !!wc?.secret && wc.secret === seg; }
  else { const tok = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, ''); try { ok = JSON.parse(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role' || tok === SERVICE; } catch { ok = tok === SERVICE; } }
  if (!ok) return json({ error: 'unauthorized' }, 401);
  const body = await req.json().catch(() => ({})) as { acao?: string; dias?: number; gravar?: boolean; limite?: number };
  const { data: cfg } = await admin.from('crise_config').select('organizacao_id, ativo, ultimo_checado').limit(1).maybeSingle();
  if (!cfg) return json({ error: 'sem crise_config' }, 500);

  if (body.acao === 'varredura') {
    const dias = Math.min(120, Math.max(1, Number(body.dias ?? 60)));
    const { data: cands, error } = await admin.rpc('crise_candidatos', { p_desde: new Date(Date.now() - dias * 86400000).toISOString(), p_ate: new Date().toISOString(), p_limite: Math.min(400, Number(body.limite ?? 300)) });
    if (error) return json({ error: error.message }, 500);
    const lista = (cands ?? []) as Cand[];
    const cls = await emLotes(lista, 4, classificar);
    const linhas = lista.map((c, i) => ({ c, k: cls[i] }));
    if (body.gravar) {
      const rows = linhas.filter((x) => x.k).map(({ c, k }) => ({
        organizacao_id: cfg.organizacao_id, conversa_id: c.conversa_id, contato_id: c.contato_id, mensagem_id: c.mensagem_id, mensagem_em: c.mensagem_em,
        frase: k!.frase, motivo: k!.motivo, orientacao: k!.orientacao, gravidade: k!.gravidade, insatisfeito: k!.insatisfeito, agente: c.agente || null, origem: 'varredura',
        status: k!.insatisfeito ? 'novo' : 'descartado',
      }));
      for (let i = 0; i < rows.length; i += 100) { const { error: e } = await admin.from('crise_casos').insert(rows.slice(i, i + 100)); if (e) return json({ error: 'gravar: ' + e.message }, 500); }
    }
    return json({
      candidatos: lista.length, classificados: cls.filter(Boolean).length,
      alta: cls.filter((k) => k?.gravidade === 'alta' && k.insatisfeito).length, media: cls.filter((k) => k?.gravidade === 'media' && k.insatisfeito).length,
      baixa: cls.filter((k) => k && !k.insatisfeito).length,
      casos: linhas.filter((x) => x.k?.insatisfeito).map(({ c, k }) => ({ conversa: c.conversa_id, nome: c.nome, agente: c.agente, em: c.mensagem_em, gravidade: k!.gravidade, frase: k!.frase, motivo: k!.motivo })),
    });
  }

  // os casos 'novo' da varredura ganham a orientação da ligação (relê a conversa com a situação de hoje)
  if (body.acao === 'completar') {
    const { data: casos } = await admin.from('crise_casos').select('id, conversa_id').eq('status', 'novo').is('orientacao', null).limit(200);
    const ids = new Set(((casos ?? []) as { conversa_id: string }[]).map((x) => x.conversa_id));
    const { data: cands } = await admin.rpc('crise_candidatos', { p_desde: new Date(Date.now() - 120 * 86400000).toISOString(), p_ate: new Date().toISOString(), p_limite: 2000, p_com_casos: true });
    const lista = ((cands ?? []) as Cand[]).filter((c) => ids.has(c.conversa_id));
    const cls = await emLotes(lista, 4, classificar);
    let n = 0;
    for (let i = 0; i < lista.length; i++) {
      const k = cls[i]; if (!k?.orientacao) continue;
      await admin.from('crise_casos').update({ orientacao: k.orientacao }).eq('conversa_id', lista[i].conversa_id).eq('status', 'novo'); n++;
    }
    return json({ casos: ids.size, completados: n });
  }

  if (body.acao === 'avisar_varredura') {
    const { data: casos } = await admin.from('crise_casos').select('id, conversa_id, frase, motivo, orientacao, agente, mensagem_em').eq('origem', 'varredura').eq('status', 'novo').order('mensagem_em', { ascending: false }).limit(Number(body.limite ?? 200));
    let avisados = 0, pausadas = 0;
    for (const k of (casos ?? []) as { id: string; conversa_id: string; frase: string; motivo: string; orientacao: string | null; agente: string | null; mensagem_em: string }[]) {
      const { data: avisoId } = await admin.rpc('equipe_aviso_crise', { p_conversa: k.conversa_id, p_frase: k.frase, p_motivo: k.motivo, p_agente: k.agente, p_orientacao: k.orientacao });
      const { data: pausou } = await admin.rpc('crise_pausar_ia', { p_conversa: k.conversa_id, p_motivo: k.motivo });
      await admin.from('crise_casos').update({ status: 'avisado', aviso_id: avisoId ?? null, ia_pausada: !!pausou }).eq('id', k.id);
      avisados++; if (pausou) pausadas++;
    }
    return json({ avisados, pausadas });
  }

  // ---- o vigia ao vivo (agendador) ----
  if (!cfg.ativo) return json({ desligado: true });
  const desde = new Date(new Date(cfg.ultimo_checado as string).getTime() - 60_000).toISOString();
  const agora = new Date().toISOString();
  const { data: cands, error } = await admin.rpc('crise_candidatos', { p_desde: desde, p_ate: agora, p_limite: 40 });
  if (error) return json({ error: error.message }, 500);
  const lista = (cands ?? []) as Cand[];
  const cls = await emLotes(lista, 4, classificar);
  let avisos = 0;
  for (let i = 0; i < lista.length; i++) {
    const c = lista[i]; const k = cls[i];
    if (!k) continue;   // a IA falhou: tenta de novo na próxima rodada (o checado não anda por causa dela)
    if (!k.insatisfeito) {
      await admin.from('crise_casos').insert({ organizacao_id: cfg.organizacao_id, conversa_id: c.conversa_id, contato_id: c.contato_id, mensagem_id: c.mensagem_id, mensagem_em: c.mensagem_em, frase: k.frase, motivo: k.motivo, orientacao: k.orientacao, gravidade: k.gravidade, insatisfeito: false, agente: c.agente || null, origem: 'ao_vivo', status: 'descartado' });
      continue;
    }
    const { data: avisoId } = await admin.rpc('equipe_aviso_crise', { p_conversa: c.conversa_id, p_frase: k.frase, p_motivo: k.motivo, p_agente: c.agente || null, p_orientacao: k.orientacao });
    const { data: pausou } = await admin.rpc('crise_pausar_ia', { p_conversa: c.conversa_id, p_motivo: k.motivo });
    await admin.from('crise_casos').insert({ organizacao_id: cfg.organizacao_id, conversa_id: c.conversa_id, contato_id: c.contato_id, mensagem_id: c.mensagem_id, mensagem_em: c.mensagem_em, frase: k.frase, motivo: k.motivo, orientacao: k.orientacao, gravidade: k.gravidade, insatisfeito: true, agente: c.agente || null, origem: 'ao_vivo', status: 'avisado', aviso_id: avisoId ?? null, ia_pausada: !!pausou });
    avisos++;
  }
  const falhou = cls.some((k) => !k);
  if (!falhou) await admin.from('crise_config').update({ ultimo_checado: agora, atualizado_em: agora }).eq('organizacao_id', cfg.organizacao_id);
  return json({ candidatos: lista.length, avisos, falhou });
});
