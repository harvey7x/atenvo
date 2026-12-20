// juros-iniciar-caso — leitura DETERMINÍSTICA da resposta do cliente a "Podemos iniciar seu caso?".
// Só decide o que é INEQUÍVOCO (alta precisão). Tudo que sobra vai pro Gemini (index.ts) — e, se o
// Gemini falhar, fica 'indefinido' (o Matheus vê a conversa normalmente; nada é enviado no escuro).

export type Decisao = 'confirmou' | 'recusou' | 'indefinido';

/** minúsculas, sem acento, sem pontuação, letras esticadas colapsadas ("siiim" → "sim", "okkk" → "ok"). */
export function normalizar(t: string): string {
  return (t ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/([a-z])\1{2,}/g, '$1')               // 3+ iguais → 1 ("simmmm" → "sim", "nnnn" → "n")
    .replace(/([aeiou])\1/g, '$1')                 // vogal dobrada → 1 ("siim" → "sim", "beleeza" → "beleza")
    .replace(/\bsimm\b/g, 'sim')
    .replace(/\bo+k+\b/g, 'ok')                    // "okk" → "ok"
    .replace(/\s+/g, ' ')
    .trim();
}

// Saudação/polidez que NÃO muda o sentido — sai do começo e do fim antes de decidir.
// (Fora daqui de propósito: "beleza"/"blz" — sozinhos são confirmação.)
const SAUDACAO = /^(?:(?:oie|oi|ola|opa|ei|eai|e ai|bom dia|boa tarde|boa noite|tudo bem|tudo bom|td bem|matheus|mateus|doutor|dr|senhor|moco|amigo|querido|obrigad[oa]|muito obrigad[oa]|grat[oa])\b\s*)+/;
const CAUDA = /(?:\s*(?:por favor|pfv|pf|obrigad[oa]|muito obrigad[oa]|obg|obgd|obgda|brigad[oa]|vlw|valeu|tmj|boa noite|bom dia|boa tarde|ate mais|ate logo|matheus|mateus|amem|amen|deus abencoe|grat[oa]|tchau|abraco|bjs|beijos))+$/;

// SIM inequívoco — a mensagem inteira (já sem saudação/polidez) é uma confirmação.
const SIM_INTEIRO = new RegExp('^(?:' + [
  's', 'ss', 'sim', 'si', 'yes', 'ok', 'okay', 'okey', 'oki', 'blz', 'beleza', 'claro', 'claro que sim',
  'com certeza', 'ctz', 'certeza', 'certo', 'ta certo', 'isso', 'isso mesmo', 'exato', 'positivo', 'afirmativo',
  'pode', 'pode sim', 'pode ser', 'podemos', 'podemos sim', 'pode iniciar', 'pode comecar', 'pode continuar',
  'pode dar continuidade', 'pode seguir', 'vamos', 'vamos sim', 'vamo', 'vamos la', 'bora', 'bora la',
  'quero', 'quero sim', 'eu quero', 'tenho interesse', 'tenho sim interesse', 'aceito', 'perfeito', 'otimo',
  'show', 'fechado', 'combinado', 'ta bom', 'tabom', 'ta', 'uhum', 'aham', 'ahan', 'demorou', 'manda',
  'pode mandar', 'sim senhor', 'sim senhora', 'gostaria', 'gostaria sim', 'desejo', 'quero continuar',
  'quero dar continuidade', 'vamos iniciar', 'vamos comecar', 'pode fazer', 'faz', 'faca', 'pode verificar',
  'pode consultar', 'tenho', 'tenho sim', 'sim tenho', 'ta bem', 'esta bem', 'ta ok', 'pode ser sim', 'podemos continuar', 'vamos fazer', 'vamos fazer sim', 'pode fazer sim', 'pode dar andamento', 'pode da andamento', 'eu tenho interesse', 'tenho muito interesse', 'eu tenho interesse sim', 'quero fazer', 'sim quero fazer', 'sim pode', 'sim podemos', 'sim quero', 'sim vamos', 'sim claro', 'sim pode comecar', 'sim pode iniciar', 'sim pode sim', 'eu quero sim', 'quero sim quero', 'sim eu quero', 'eu tenho sim',
].join('|') + ')$');

// Começa com uma confirmação clara seguida de qualquer coisa ("sim, o que preciso mandar?", "pode sim, quando?").
const SIM_INICIO = /^(?:sim|claro|com certeza|pode sim|podemos sim|quero sim|eu quero sim|eu quero|tenho sim|eu tenho sim|tenho interesse sim|vamos sim|pode iniciar|pode comecar|pode continuar|tenho interesse|aceito|quero continuar|quero dar continuidade|bora|vamos la|ok|okay|beleza|blz|perfeito|certo|ta bom|combinado|fechado)\b/;

// Depois de um "sim/ok/claro…" inicial, qualquer destes = NÃO é inequívoco → Gemini.
const RESSALVA = /\b(?:nao|n|nem|nunca|jamais|depois|amanha|mais tarde|outra hora|outro dia|por enquanto|pensar|vou ver|ver com|falar com|golpe|advogad\w*|processo|justica|acao|outr[oa]|ja|atencao|desculp\w*|agradec\w*|mas|mais|so que|porem|se der|quem|qdo|quando der|assim que|parar|pare|sair|tira|remov\w*|outro escritorio|obrigad\w*|informac\w*|trabalh\w*|ocupad\w*|conversar com|consultar|dirigindo|liga|ligar|ligacao)\b/;
const FRACO = /^(?:ok|okay|okey|oki|ta|ta bom|tabom|ta certo|certo|beleza|blz|show|otimo|perfeito|fechado|combinado)$/;
// NÃO inequívoco.
const NAO_INTEIRO = /^(?:n|nao|no|nope|nao obrigad[oa]|nao quero|nao tenho interesse|sem interesse|pare|parar|sair|stop|cancelar|cancela|nao precisa|deus me livre|nao vou|nem pensar|to fora)$/;
const NAO_INICIO = /^(?:nao (?:obrigad[oa]|quero|tenho interesse|tenho mais interesse|vou querer|me interessa)|sem interesse|pare de|para de|nao me mande|nao mande|ja tenho advogad|ja estou com advogad|ja (?:esta|to|estou) (?:com|num|em) advogad|me tira|me remove|remover meu)/;

// Emoji de "positivo"/"negativo" SOZINHO na mensagem (com ou sem tom de pele).
const TOM = '[\\u{1F3FB}-\\u{1F3FF}]?';
const EMOJI_SIM = new RegExp(`^(?:\\s|\\u{1F44D}${TOM}\\uFE0F?|\\u{1F44C}${TOM}\\uFE0F?|\\u2705|\\u2714\\uFE0F?|\\u{1F91D}${TOM}|\\u{1F197})+$`, 'u');
const EMOJI_NAO = new RegExp(`^(?:\\s|\\u{1F44E}${TOM}|\\u274C|\\u{1F6AB})+$`, 'u');

/** Decide UMA mensagem de texto. 'indefinido' = não é inequívoco (vai pro Gemini). */
export function decidirTexto(bruto: string): Decisao {
  const cru = (bruto ?? '').trim();
  if (!cru) return 'indefinido';
  if (EMOJI_SIM.test(cru)) return 'confirmou';
  if (EMOJI_NAO.test(cru)) return 'recusou';
  const t0 = normalizar(cru);
  if (!t0) return 'indefinido';                    // só emoji/símbolo que não é 👍/👎 → Gemini
  const semSaud = t0.replace(SAUDACAO, '').trim();
  const t = semSaud.replace(CAUDA, '').trim();
  if (!t) return 'indefinido';                     // só saudação/agradecimento ("boa tarde", "obrigado")
  if ((t !== semSaud || /[\u{1F64F}\u{1F64C}]/u.test(cru)) && FRACO.test(t)) return 'indefinido';   // "ok obrigado", "tá bom obrigada" = despedida? → Gemini
  if (NAO_INTEIRO.test(t) || NAO_INICIO.test(t)) return 'recusou';   // negação vence
  if (/^nao\b/.test(t)) return 'indefinido';       // "não sei", "não entendi", "não tenho empréstimo" → Gemini
  // "Sim?" / "Pode?" com interrogação = o cliente está perguntando ("quem é?"), não confirmando → Gemini
  if (/\?\s*$/.test(cru) && SIM_INTEIRO.test(t)) return 'indefinido';
  if (SIM_INTEIRO.test(t)) return 'confirmou';
  if (SIM_INICIO.test(t) && !RESSALVA.test(t.replace(SIM_INICIO, ''))) return 'confirmou';
  return 'indefinido';
}

/** Áudio: a transcrição só pode PROMOVER um "outro" do Gemini a "confirmou" quando for um sim CURTO e
 *  inequívoco ("sim", "pode sim", "pode começar") — nunca uma frase longa com ressalva, nunca a "recusou". */
export function simCurtoInequivoco(texto: string): boolean {
  const cru = (texto ?? '').trim();
  if (!cru || /\?\s*$/.test(cru)) return false;
  const t = normalizar(cru).replace(SAUDACAO, '').replace(CAUDA, '').trim();
  return !!t && t.split(' ').length <= 4 && SIM_INTEIRO.test(t) && !FRACO.test(t);
}
