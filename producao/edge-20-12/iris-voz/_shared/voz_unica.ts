/**
 * A VOZ ÚNICA DA IRIS — FONTE ÚNICA, REGRA DO DONO (11/11/2026):
 *   "a gente tem que definir essa voz, o mesmo tom para tudo, não pode alterar. Hoje vai ser uma voz, amanhã outra, não.
 *    É essa definitiva."
 *
 * Voz: pt-br-assistant-1 (biblioteca do Google, "descontraída, 38 anos"). Tom: o estilo natural abaixo.
 *
 * REGRAS (valem para qualquer pessoa ou IA que mexer neste projeto):
 *  1. TODA fala do sistema (áudio da Iris para cliente, bom dia, lembretes, assistente de voz) usa ESTAS constantes.
 *     Nenhuma função declara voz ou estilo por conta própria.
 *  2. NÃO existe variável de ambiente, parâmetro de requisição nem campo de banco que troque a voz ou o estilo.
 *  3. Só o dono pode mudar a voz, pedindo com todas as letras. Mudar = editar ESTE arquivo + o teste voz_unica_test.ts
 *     (que protege contra mudança por acidente) + avisar o dono.
 *  4. Amostras de outras vozes (testes de escuta) ficam FORA do código do sistema (ferramenta voz-amostras, só service key).
 */
export const VOZ_UNICA = 'pt-br-assistant-1';

/** Tom da Iris falando com o CLIENTE (nota de voz de WhatsApp). Inglês, como o Gemini pede; sem idade/gênero/sotaque. */
export const ESTILO_UNICO_CLIENTE =
  'a real Brazilian woman recording a casual WhatsApp voice note to an older client, relaxed, warm and genuinely friendly, talking to someone she likes; natural conversational energy, slightly uneven rhythm, small breaths; no announcer intonation, no exaggerated pitch swings, not salesy; never robotic';

/** O MESMO tom, para o bom dia, os lembretes e a assistente (a equipe em vez do cliente). */
export const ESTILO_UNICO_GERAL =
  'a real Brazilian woman recording a casual WhatsApp voice note, relaxed, warm and genuinely friendly, talking to someone she likes; natural conversational energy, slightly uneven rhythm, small breaths; no announcer intonation, no exaggerated pitch swings, not salesy; never robotic';

/**
 * 28/11/2026 — o dono AUTORIZOU duas vozes novas, uma para cada agente novo ("a gente tem que criar uma segunda voz para eles"):
 *  · HENRIQUE (remarketing, MURILLO CHIP): escolhida pelo dono na rodada 3 ("H2 Henrique vendedor") — grave, vendedor experiente.
 *  · HELENA (pós-venda): escolhida pelo dono na rodada 4 ("L6 Helena") — profissional, articulada, bem diferente da Iris.
 * A Iris continua com VOZ_UNICA. As mesmas regras valem: só estas constantes, nada de ambiente/parâmetro de voz; a requisição só diz
 * QUAL AGENTE fala (iris | henrique | helena) e a voz sai daqui.
 */
export type AgenteVoz = 'iris' | 'henrique' | 'helena';
export const VOZ_HENRIQUE = 'pt-br-advisor-4';
export const ESTILO_HENRIQUE =
  'a real Brazilian man with a deep voice recording a WhatsApp voice note to an older client; an experienced, confident salesman: serious and trustworthy, but warm and a bit relaxed, with a light easy-going touch at the right moments; builds rapport, speaks with conviction, a hint of a smile when he reassures; persuasive without pressure; natural human delivery with small breaths, short pauses and varied rhythm; never an announcer, never reading a script, never pushy, never robotic';
export const VOZ_HELENA = 'pt-br-techagent-2';
export const ESTILO_HELENA =
  'a polished, professional Brazilian woman from the after-sales department recording a WhatsApp voice note to an older client; articulate and elegant, crisp clear diction, slightly formal but kind and attentive; confident, organized and reassuring, like a senior relationship manager at a law office; steady rhythm, natural small breaths; not casual, not chatty, not giggly; sounds like a real person talking, never an announcer, never robotic';
/** A voz e o tom de cada agente (o que não for henrique/helena é a Iris). */
export function vozDoAgente(agente: unknown): { voz: string; estilo: string } {
  if (agente === 'henrique') return { voz: VOZ_HENRIQUE, estilo: ESTILO_HENRIQUE };
  if (agente === 'helena') return { voz: VOZ_HELENA, estilo: ESTILO_HELENA };
  return { voz: VOZ_UNICA, estilo: ESTILO_UNICO_CLIENTE };
}
