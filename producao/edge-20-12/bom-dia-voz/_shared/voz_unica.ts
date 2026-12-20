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
