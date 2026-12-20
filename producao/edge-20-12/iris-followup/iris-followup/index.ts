// iris-followup — o FOLLOW-UP DE 7 DIAS da Iris (dono 01/11: N4, N6, N7). Chamado pelo cron (a cada 15 min; o
// código confere de novo o dia útil e o horário 9h–18h). Uma rodada: tick.ts. As regras puras: logica.ts.
// O banco (migration 20261101220000_iris_followup.sql): iris_followups, as guardas e o gatilho da resposta do cliente.
//
//  * dry_run=true por PADRÃO (como o bot-runner): sem `"dry_run": false` no corpo, nada é enviado nem gravado — a
//    resposta mostra o que sairia (a saudação, o áudio e a pergunta de cada follow-up devido);
//  * auth: cabeçalho x-bot-secret == webhook_config 'iris_followup' (a migration cria o segredo). Deploy com
//    --no-verify-jwt (o cron chama sem JWT);
//  * Iris desligada em todos os números: a 1ª consulta volta vazia e nada mais roda.
//
// POST {}                          → simulação (dry_run)
// POST {"dry_run": false}          → a rodada de verdade
// POST {"dry_run": false, "limite": 2} → no máximo 2 toques nesta rodada (padrão 3; teto 10)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { enviadorDe } from '../evolution-send/transporte.ts';
import { rodarTick } from './tick.ts';
import { lerCorpo } from './logica.ts';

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    const segredo = req.headers.get('x-bot-secret') ?? '';
    const { data: wc } = await admin.from('webhook_config').select('secret').eq('chave', 'iris_followup').maybeSingle();
    if (!wc?.secret || !seguroIgual(segredo, String(wc.secret))) return json({ error: 'unauthorized' }, 401);

    const { dryRun, limite } = lerCorpo(await req.json().catch(() => ({})));
    const r = await rodarTick({
      admin, dryRun, limite,
      freioAtivo: Deno.env.get('BOT_FREIO_ATIVO') === 'sim',
      // só Evolution (número por QR): na API oficial, dias depois da última fala do cliente, só modelo aprovado passa
      enviador: (item) => {
        if ((item.transporte ?? 'evolution') !== 'evolution' || !item.instancia_externa) return null;
        const e = enviadorDe({ transporte: 'evolution', instancia_externa: item.instancia_externa, cloud_phone_number_id: null });
        return {
          sendText: (numero, texto) => e.sendText(numero, texto),
          sendWhatsAppAudio: (numero, b64) => e.sendWhatsAppAudio(numero, b64, undefined, 'audio/ogg'),
        };
      },
    });
    // o registro de cada follow-up fica em iris_eventos (followup_*), pelas RPCs; aqui só a resposta da rodada
    return json(r);
  } catch (e) {
    return json({ ok: false, erro: String((e as Error)?.message ?? e).slice(0, 300) }, 500);
  }
});
