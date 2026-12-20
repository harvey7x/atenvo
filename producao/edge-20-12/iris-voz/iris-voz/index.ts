// iris-voz — a VOZ da Iris sob demanda (dono 01/11). Recebe o texto, devolve a nota de voz (OGG/Opus em base64).
// Quem chama é a ia-sdr, com a service key no Authorization. Deploy --no-verify-jwt (a checagem é a do código).
// Fica numa função própria para o codificador Opus (WASM) não pesar nem quebrar a ia-sdr: se esta função cair, a ia-sdr
// manda o texto de sempre.
import { falarIris, SemCreditoVoz } from './voz.ts';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

// comparação em tempo constante
function igual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// service key: igual à do ambiente OU um JWT service_role que o banco aceita (webhook_config só a service_role lê).
// Nunca devolve nem registra a chave.
async function ehServico(token: string): Promise<boolean> {
  if (!token) return false;
  const env = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (env && igual(token, env)) return true;
  try {
    const carga = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (carga?.role !== 'service_role') return false;
    const url = Deno.env.get('SUPABASE_URL');
    if (!url) return false;
    const r = await fetch(`${url}/rest/v1/webhook_config?select=chave&limit=1`, { headers: { apikey: token, Authorization: `Bearer ${token}` } });
    return r.status === 200;
  } catch { return false; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, erro: 'metodo' }, 405);
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!(await ehServico(token))) return json({ ok: false, erro: 'nao_autorizado' }, 401);
  const corpo = await req.json().catch(() => ({}));
  const texto = typeof corpo.texto === 'string' ? corpo.texto : '';
  try {
    // VOZ ÚNICA (dono 11/11): nenhuma chamada escolhe voz nem estilo — só o texto. Ver _shared/voz_unica.ts
    // 28/11: a requisição só diz QUAL AGENTE fala; a voz vem de _shared/voz_unica.ts (vozDoAgente)
    const agente = corpo.agente === 'henrique' || corpo.agente === 'helena' ? corpo.agente : 'iris';
    const v = await falarIris(texto, { agente });
    if (!v) return json({ ok: false, erro: 'sem_audio' });
    return json({ ok: true, b64: v.b64, duracao_s: v.duracaoS });
  } catch (e) {
    if (e instanceof SemCreditoVoz) return json({ ok: false, erro: 'sem_credito' });
    return json({ ok: false, erro: 'falha' });
  }
});
