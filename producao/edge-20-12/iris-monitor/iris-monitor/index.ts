// iris-monitor — o MONITOR DE QUALIDADE da Iris (documento mestre do dono, 01/11: R12 "monitoramento 24/7 a cada 30
// min" e R13 "melhoria contínua"). Chamado pelo cron a cada 30 min. Uma rodada: ciclo.ts. As regras puras: logica.ts.
// O prompt do auditor: auditor.ts. O banco (migration 20261101230000_iris_monitor.sql): ciclos, achados, sugestões,
// checagens operacionais em SQL, o alerta imediato da guarda crítica e a tela "Qualidade da Iris".
//
//  * dry_run=true por PADRÃO (como o bot-runner e o iris-followup): sem `"dry_run": false` no corpo, nada é gravado e o
//    auditor não é chamado — a resposta mostra a janela, as checagens e as conversas que seriam conferidas.
//    `"auditor": true` no dry_run chama o Gemini mesmo assim (para testar o prompt no número de teste) sem gravar nada;
//  * auth: cabeçalho x-bot-secret == webhook_config 'iris_monitor' (a migration cria o segredo). Deploy com
//    --no-verify-jwt (o cron chama sem JWT);
//  * Iris desligada em todos os números (escopo padrão 'iris'): a 1ª consulta volta vazia e nada mais roda;
//  * o auditor: Gemini (GEMINI_API_KEY), modelo GEMINI_MODEL_MONITOR → GEMINI_MODEL_PRO → 'gemini-pro-latest' (o "pro"
//    da ia-sdr). 402/429/5xx/chave/modelo = o ciclo fecha 'falhou' e o aviso "monitor parado" vai para o sino do admin.
//  * o monitor NUNCA altera prompt, regra ou texto em produção: só grava achados e sugestões em RASCUNHO.
//
// POST {}                                   → simulação (dry_run)
// POST {"dry_run": false}                   → a rodada de verdade (o cron)
// POST {"dry_run": false, "teto": 20}       → no máximo 20 conversas no auditor (padrão 40; teto 100)
// POST {"escopo": "toda_ia"}                → toda a IA de vendas, não só as conversas com a Iris (escolha do dono)
// POST {"auditor": true}                    → dry_run chamando o auditor (nada é gravado)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { chamarGeminiJson, comRetry, ehErro404Modelo, parseSugestaoModelo, temChaveGemini } from '../ia-sdr/gemini.ts';
import { SCHEMA_AUDITOR, type PedidoAuditor } from './auditor.ts';
import { rodarRodada, type Auditor } from './ciclo.ts';
import { lerCorpo, modeloDoMonitor } from './logica.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, x-bot-secret', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

function seguroIgual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** O auditor de verdade: Gemini com JSON estrito, retry nos transitórios (2 s, 8 s) e, no 404 de modelo com sugestão
 *  no corpo (rename do Google), uma tentativa no modelo sugerido (vale para o resto da rodada). */
function auditorGemini(modeloInicial: string): Auditor {
  let modelo = modeloInicial;
  return async (p: PedidoAuditor) => {
    const chamar = (m: string) => comRetry(() => chamarGeminiJson(m, {
      system: p.system, partes: [{ text: p.user }], schema: SCHEMA_AUDITOR, temperatura: 0.1, maxTokens: 8192,
    }));
    try {
      const r = await chamar(modelo);
      return { json: r.json, tokensIn: r.tokensIn, tokensOut: r.tokensOut, modelo };
    } catch (e) {
      const msg = String((e as Error)?.message ?? '');
      const sugestao = ehErro404Modelo(msg) ? parseSugestaoModelo(msg, modelo) : null;
      if (!sugestao) throw e;
      const r = await chamar(sugestao);
      modelo = sugestao;
      return { json: r.json, tokensIn: r.tokensIn, tokensOut: r.tokensOut, modelo };
    }
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    const segredo = req.headers.get('x-bot-secret') ?? '';
    const { data: wc } = await admin.from('webhook_config').select('secret').eq('chave', 'iris_monitor').maybeSingle();
    if (!wc?.secret || !seguroIgual(segredo, String(wc.secret))) return json({ error: 'unauthorized' }, 401);

    const corpo = lerCorpo(await req.json().catch(() => ({})));
    const modelo = modeloDoMonitor((k) => Deno.env.get(k));
    const r = await rodarRodada({
      admin, dryRun: corpo.dryRun, escopo: corpo.escopo, teto: corpo.teto, auditorNoDry: corpo.auditorNoDry,
      auditor: temChaveGemini() ? auditorGemini(modelo) : null, modelo,
    });
    return json(r, r.ok ? 200 : 500);
  } catch (e) {
    return json({ ok: false, erro: String((e as Error)?.message ?? e).slice(0, 300) }, 500);
  }
});
