// iris-transcrever — SÓ LEITURA, temporária (02/11): transcreve áudios de clientes (mensagens.metadados.anexo_path) com o
// Gemini e DEVOLVE o texto. Não grava nada, não envia mensagem. Auth: service key (igual à do ambiente). Deploy --no-verify-jwt.
const url = Deno.env.get('SUPABASE_URL') ?? '';
const svc = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const gem = Deno.env.get('GEMINI_API_KEY') ?? '';
const modelo = (Deno.env.get('GEMINI_MODEL') ?? '').trim() || 'gemini-2.5-flash';

function igual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

async function ehServico(token: string): Promise<boolean> {
  if (!token) return false;
  if (svc && igual(token, svc)) return true;
  try {
    const carga = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (carga?.role !== 'service_role') return false;
    const r = await fetch(`${url}/rest/v1/webhook_config?select=chave&limit=1`, { headers: { apikey: token, Authorization: `Bearer ${token}` } });
    return r.status === 200;
  } catch { return false; }
}

Deno.serve(async (req) => {
  const tok = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!(await ehServico(tok))) return new Response(JSON.stringify({ erro: 'nao_autorizado' }), { status: 401 });
  let ids: string[] = [];
  try { ids = ((await req.json()).mensagens ?? []).slice(0, 25); } catch { return new Response(JSON.stringify({ erro: 'json' }), { status: 400 }); }
  const H = { apikey: svc, Authorization: `Bearer ${svc}` };
  const saida: Array<{ id: string; texto?: string; erro?: string }> = [];
  for (const id of ids) {
    try {
      const r = await fetch(`${url}/rest/v1/mensagens?id=eq.${encodeURIComponent(id)}&select=metadados`, { headers: H });
      const meta = (await r.json())?.[0]?.metadados ?? {};
      const path = String(meta.anexo_path ?? '');
      if (!path) { saida.push({ id, erro: 'sem_anexo' }); continue; }
      const d = await fetch(`${url}/storage/v1/object/script-midia/${path}`, { headers: H });
      if (!d.ok) { saida.push({ id, erro: `download_${d.status}` }); continue; }
      const bytes = new Uint8Array(await d.arrayBuffer());
      if (bytes.length > 8 * 1024 * 1024) { saida.push({ id, erro: 'grande' }); continue; }
      const g = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${gem}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [
          { text: 'Transcreva este áudio de WhatsApp em português do Brasil, palavra por palavra, sem comentar nem resumir. Se não der para entender, escreva [inaudível].' },
          { inline_data: { mime_type: String(meta.mime ?? 'audio/ogg'), data: b64(bytes) } },
        ] }], generationConfig: { temperature: 0 } }),
      });
      const j = await g.json();
      const texto = j?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('').trim();
      saida.push(texto ? { id, texto } : { id, erro: `gemini_${g.status}` });
    } catch (e) { saida.push({ id, erro: String((e as Error).message).slice(0, 80) }); }
  }
  return new Response(JSON.stringify({ transcricoes: saida }), { headers: { 'content-type': 'application/json' } });
});
