// Cliente da Evolution API v2. A apikey NUNCA sai do backend.
const BASE = (Deno.env.get('EVOLUTION_API_URL') ?? '').replace(/\/+$/, '');
const KEY = Deno.env.get('EVOLUTION_API_KEY') ?? '';
export function evolutionConfigured(): boolean { return BASE.length > 0 && KEY.length > 0; }
// MOTIVO REAL da falha. A Evolution v2 responde { status, error: "Bad Request", response: { message: [...] } }:
// o topo traz só o RÓTULO genérico e o porquê fica em response.message. Ler só o topo gravava
// "HTTP 400: Bad Request" em erro_envio e apagava a única pista útil — ficávamos cegos para depurar
// (incidente 08/09: 2 falhas sem causa apurável). Ordem: response.message > message > error > corpo cru.
function detalheErro(data: unknown, textoCru: string): string {
  const d = data as { message?: unknown; error?: unknown; response?: { message?: unknown } } | null;
  for (const c of [d?.response?.message, d?.message, d?.error]) {
    if (typeof c === 'string' && c.trim()) return c.trim().slice(0, 300);
    if (Array.isArray(c) && c.length) return c.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('; ').slice(0, 300);
    if (c && typeof c === 'object') return JSON.stringify(c).slice(0, 300);
  }
  return (textoCru || '').trim().slice(0, 300) || 'sem corpo';
}
async function call(path: string, method: string, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, { method, headers: { 'Content-Type': 'application/json', 'apikey': KEY }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${detalheErro(data, text)}`); // status preservado (não mascarar em 502 genérico)
  }
  return data;
}
export const evolution = {
  connect: (instanceName: string) => call(`/instance/connect/${instanceName}`, 'GET'),
  connectionState: (instanceName: string) => call(`/instance/connectionState/${instanceName}`, 'GET') as Promise<{ instance?: { state?: string } }>,
  whatsappNumbers: (instanceName: string, numbers: string[]) => call(`/chat/whatsappNumbers/${instanceName}`, 'POST', { numbers }) as Promise<Array<{ exists?: boolean; jid?: string; number?: string }>>,
  // `quoted` (opcional) = resposta a uma mensagem específica (reply/citação). Shape Evolution v2:
  // { key: { id, remoteJid, fromMe }, message: { conversation } }. Quando ausente, envio normal.
  sendText: (instanceName: string, number: string, text: string, quoted?: unknown) =>
    call(`/message/sendText/${instanceName}`, 'POST', { number, text, ...(quoted ? { quoted } : {}) }) as Promise<{ key?: { id?: string } }>,
  // Envio de mídia (imagem/vídeo/documento). `media` é uma URL temporária (a Evolution baixa o arquivo).
  sendMedia: (instanceName: string, number: string, mediatype: string, mimetype: string, media: string, fileName: string, caption?: string, quoted?: unknown) =>
    call(`/message/sendMedia/${instanceName}`, 'POST', { number, mediatype, mimetype, media, fileName, ...(caption ? { caption } : {}), ...(quoted ? { quoted } : {}) }) as Promise<{ key?: { id?: string } }>,
  // Áudio como nota de voz (PTT). `encoding:true` faz a Evolution converter p/ ogg/opus (formato do WhatsApp).
  // `audio` é uma URL temporária (a Evolution baixa o arquivo).
  sendWhatsAppAudio: (instanceName: string, number: string, audio: string, quoted?: unknown) =>
    call(`/message/sendWhatsAppAudio/${instanceName}`, 'POST', { number, audio, encoding: true, ...(quoted ? { quoted } : {}) }) as Promise<{ key?: { id?: string } }>,
  // Cartão de contato (vCard). Shape Evolution v2: contact[] com fullName/wuid (dígitos)/phoneNumber (+E164).
  sendContact: (instanceName: string, number: string, contact: Array<{ fullName: string; wuid: string; phoneNumber: string }>) =>
    call(`/message/sendContact/${instanceName}`, 'POST', { number, contact }) as Promise<{ key?: { id?: string } }>,
};
