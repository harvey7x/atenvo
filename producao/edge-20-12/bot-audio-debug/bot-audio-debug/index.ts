// bot-audio-debug — ARNÊS DESCARTÁVEL de teste (NÃO é produção; deletar após uso).
// Replica o caminho de áudio do bot-runner usando os MÓDULOS IDÊNTICOS (transcreverAudio, systemMatheo,
// pareceDificil, gerarResposta, guardrail, parseEstado), em dry_run puro: NÃO escreve em banco, NÃO envia
// nada, NÃO liga master. Só ECOA o cru (transcrição literal, saída do modelo, <estado>, guardrail, outbox).
// Secret-gated pelo mesmo x-bot-secret do bot_runner. Existe só pra inspecionar 1 áudio virando resposta.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { gerarResposta, transcreverAudio, pareceDificil, parseEstado, type Msg } from '../bot-runner/ia.ts';
import { systemMatheo } from '../bot-runner/prompt.ts';
import { saidaSuja } from '../bot-runner/guardrail.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, x-bot-secret', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b, null, 2), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const secretHeader = req.headers.get('x-bot-secret') ?? '';
    const { data: wc } = await admin.from('webhook_config').select('secret').eq('chave', 'bot_runner').maybeSingle();
    if (!wc?.secret || secretHeader !== wc.secret) return json({ error: 'unauthorized' }, 401);

    const body = await req.json().catch(() => ({})) as {
      audio_b64?: string; mime?: string; inbound_text?: string; contexto?: string | null;
    };

    // 1) TRANSCRIÇÃO (Gemini) — literal, como o runner faria
    let transcricao: string | null = null;
    if (body.audio_b64) transcricao = await transcreverAudio(body.audio_b64, body.mime ?? 'audio/ogg');
    const inbound = (body.inbound_text ?? transcricao ?? '').trim();
    if (!inbound) return json({ erro: 'sem_texto', transcricao, nota: 'transcrição vazia/nula (Gemini falhou ou áudio sem fala)' });

    // 2) GERAÇÃO — mesma montagem do tratarComIA (histórico vazio: turno de abertura)
    const messages: Msg[] = [{ role: 'user', content: inbound }];
    const system = systemMatheo(body.contexto ?? null);
    const dificil = pareceDificil(inbound, {}, messages);
    const modelo_raw_1 = await gerarResposta({ messages, system, dificil });

    // 3) GUARDRAIL — separa texto/estado; sujo → regenera 1x com reforço; ainda sujo → descarta
    const guardrail: Array<Record<string, unknown>> = [];
    let { texto, estado } = parseEstado(modelo_raw_1);
    let modelo_raw_2: string | null = null;
    let descartado = false;
    let v = saidaSuja(texto);
    if (v) {
      guardrail.push({ tentativa: 1, violacao: v, texto_barrado: texto });
      const reforco = system + `\n\n⚠️ Você violou uma trava (${v}): nunca cite valores, percentuais, prazos ou garantias. Reescreva sem isso.`;
      modelo_raw_2 = await gerarResposta({ messages, system: reforco, dificil: true });
      ({ texto, estado } = parseEstado(modelo_raw_2));
      const v2 = saidaSuja(texto);
      if (v2) { guardrail.push({ tentativa: 2, violacao: v2, descartado: true, texto_barrado: texto }); descartado = true; }
      else guardrail.push({ tentativa: 2, violacao: null, regenerado_ok: true });
    }

    // 4) OUTBOX — os balões que TERIAM sido enfileirados, na ordem (dry_run: nada é gravado/enviado)
    const outbox = descartado ? ['(descartado pelo guardrail → cairia no copy determinístico)']
      : texto.split(/\s*\|\|\s*/).map((s) => s.trim()).filter(Boolean).slice(0, 4);

    return json({
      dry_run: true,
      transcricao,                       // 1) literal do Gemini
      roteador: { dificil, modelo: dificil ? 'claude (primário)' : 'gemini (primário)' },
      estado,                            // 2) <estado> extraído (bruto)
      outbox,                            // 3) mensagens na ordem
      guardrail,                         // 4) o que foi barrado/regenerado (vazio = passou limpo de primeira)
      modelo_raw: { tentativa_1: modelo_raw_1, tentativa_2: modelo_raw_2 },
    });
  } catch (e) { return json({ error: (e as Error)?.message ?? 'erro' }, 500); }
});
