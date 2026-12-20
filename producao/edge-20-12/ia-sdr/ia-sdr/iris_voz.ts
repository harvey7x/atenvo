// IRIS — VOZ DINÂMICA, lado da ia-sdr (dono 01/11: "eu não queria áudios fixos… a Iris fazer o áudio, falar o nome do
// cliente"). A voz é gerada pela função iris-voz (Gemini TTS + Opus). Aqui só o cliente HTTP e as regras de QUANDO falar.
// Qualquer falha devolve null e quem chama manda o texto de sempre (nunca silêncio).
export interface VozPronta { b64: string; duracaoS: number }
export type FalarFn = (texto: string, agente?: 'iris' | 'henrique' | 'helena') => Promise<VozPronta | null>;

export const VOZ_MIN_CHARS = 8;
export const VOZ_MAX_CHARS = 600;
/** Só vira áudio o que passa disto: confirmação curta ("Certo!", "Combinado.") continua texto. */
// 10/12 (dono: "Curtas viram texto", corte de custo): 45 → 150 (~10 s de fala). Áudio fica para o que importa; confirmação vai em texto.
export const VOZ_LIMIAR_CHARS = 150;

export class SemCreditoVoz extends Error { constructor() { super('sem_credito'); } }

/** Chama a função iris-voz com a service key. null = não deu. Crédito esgotado lança SemCreditoVoz. */
export const falarViaFuncao: FalarFn = async (texto, agente = 'iris') => {
  const base = Deno.env.get('SUPABASE_URL'); const chave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!base || !chave) return null;
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const r = await fetch(`${base}/functions/v1/iris-voz`, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chave}` },
      body: JSON.stringify({ texto, ...(agente !== 'iris' ? { agente } : {}) }),
    });
    const j = await r.json().catch(() => ({})) as { ok?: boolean; b64?: string; duracao_s?: number; erro?: string };
    if (j.erro === 'sem_credito') throw new SemCreditoVoz();
    if (!r.ok || !j.ok || !j.b64) return null;
    return { b64: j.b64, duracaoS: Number(j.duracao_s ?? 0) };
  } catch (e) {
    if (e instanceof SemCreditoVoz) throw e;
    return null;
  } finally { clearTimeout(t); }
};

/** Limpa o texto para FALAR: sem emoji, sem marcação (*negrito*), sem URL, espaços normais. */
export function textoParaFalar(t: string): string {
  return (t ?? '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_~`]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Quais bolhas GERADAS viram um áudio só (e quais ficam texto)? Devolve o texto a falar ou null (fica tudo texto). */
export function planejarVoz(geradas: string[], o: { soTexto: boolean; copiaFixa: boolean; temOutroAudio: boolean }): string | null {
  if (o.soTexto || o.copiaFixa || o.temOutroAudio || !geradas.length) return null;
  const falar = textoParaFalar(geradas.join(' '));
  if (falar.length < VOZ_LIMIAR_CHARS || falar.length > VOZ_MAX_CHARS) return null;
  // dado que precisa ficar escrito para o cliente copiar/conferir (e-mail, número longo, endereço) não vira áudio
  if (/@|\d{6,}|https?:/i.test(geradas.join(' '))) return null;
  return falar;
}

// ---- O GANCHO (técnica do dono, 01/11): "quando eu mando um áudio, mando um texto depois" ----
// "…aí eu gravo esse áudio e embaixo eu mando uma mensagem, tipo 'a senhora consegue me confirmar?' — um gancho para que
// ela escute o meu áudio." O áudio leva a fala; a ÚLTIMA bolha curta fica escrita embaixo, como gancho.
export const GANCHO_MAX_CHARS = 90;
// (sem frases de reserva: "escuta o áudio" NÃO é gancho — o dono 01/11: o gancho puxa o ASSUNTO do áudio com uma pergunta)
export const GANCHOS_RESERVA: string[] = [];
/** Gancho que só manda ouvir o áudio não serve: some (o dono quer uma pergunta sobre o assunto). */
export const RE_GANCHO_RUIM = /(escut|ouv|clica|toca|aperta|d[aá] (uma )?ouvidinha).{0,40}(\u00e1udio|audio|nota de voz)|(\u00e1udio|audio) (acima|abaixo)/i;

/** Separa o que vira FALA do que fica como GANCHO escrito. Duas bolhas geradas: a última curta é o gancho. Uma bolha só:
 *  se termina em pergunta curta, a pergunta vira o gancho. Sem gancho do modelo, usa um da reserva (alternando por semente). */
export function separarGancho(geradas: string[], _semente = 0): { fala: string[]; gancho: string } {
  const g = geradas.map((x) => (x ?? '').trim()).filter(Boolean);
  if (g.length >= 2 && g[g.length - 1].length <= GANCHO_MAX_CHARS) {
    return { fala: g.slice(0, -1), gancho: RE_GANCHO_RUIM.test(g[g.length - 1]) ? '' : g[g.length - 1] };
  }
  if (g.length === 1) {
    const frases = g[0].split(/(?<=[.!?])\s+/).filter(Boolean);
    const ult = frases[frases.length - 1] ?? '';
    if (frases.length > 1 && ult.endsWith('?') && ult.length <= GANCHO_MAX_CHARS) return { fala: [frases.slice(0, -1).join(' ')], gancho: ult };
  }
  return { fala: g, gancho: '' };
}
