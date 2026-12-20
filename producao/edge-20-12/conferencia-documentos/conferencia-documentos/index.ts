// CONFERÊNCIA (dono 18/12): o que a Allana já leu de cada foto ou arquivo que o cliente mandou (identidade, conta de luz, boleto…),
// para a tela Conferências dizer o que é cada arquivo. Quem chama precisa poder ver a conferência (o banco confere pelo token dele).
// Só leitura: não manda nada a cliente nem mexe na Allana.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ALLANA_URL = (Deno.env.get('ALLANA_URL') ?? '').replace(/\/+$/, '');
const ALLANA_CHAVE = Deno.env.get('ALLANA_CHAVE') ?? '';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ erro: 'metodo_invalido' }, 405);
  const auth = req.headers.get('authorization') ?? '';
  if (!/^Bearer\s+\S+/.test(auth)) return json({ erro: 'sem_login' }, 401);
  const b = await req.json().catch(() => null) as { conferencia_id?: string } | null;
  const id = String(b?.conferencia_id ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ erro: 'conferencia_invalida' }, 400);
  const db = createClient(SUPABASE_URL, ANON, { global: { headers: { authorization: auth } }, auth: { persistSession: false } });
  const { data: conversa, error } = await db.rpc('conferencia_conversa', { p_id: id });
  if (error || !conversa) return json({ erro: 'sem_acesso' }, 403);
  if (!ALLANA_URL || !ALLANA_CHAVE) return json({ ok: true, documentos: [], allana: false });
  try {
    const r = await fetch(`${ALLANA_URL}/documentos`, {
      method: 'POST', headers: { authorization: `Bearer ${ALLANA_CHAVE}`, 'content-type': 'application/json' },
      body: JSON.stringify({ contato_id: conversa }), signal: AbortSignal.timeout(15000),
    });
    const d = await r.json().catch(() => ({})) as { documentos?: { id: string; leitura: string; em: string }[] };
    if (!r.ok) return json({ ok: true, documentos: [], allana: false });
    return json({ ok: true, allana: true, documentos: (d.documentos ?? []).filter((x) => /^[0-9a-f-]{36}$/i.test(x.id)).map((x) => ({ id: x.id, leitura: String(x.leitura ?? '').slice(0, 500), em: x.em })) });
  } catch {
    return json({ ok: true, documentos: [], allana: false });
  }
});
