// juros-iniciar-caso — leitura de UMA mensagem do cliente (texto, áudio, figurinha, mídia).
// Regras determinísticas primeiro (regras.ts); o resto vai pro Gemini com JSON estrito.
// Puro (sem Deno.serve): o index.ts injeta o `gemini` e o `baixar` — os testes injetam falsos.

import { decidirTexto, simCurtoInequivoco, type Decisao } from './regras.ts';
import type { ParteGemini } from '../ia-sdr/gemini.ts';

export interface MsgCliente {
  id: string;
  tipo: string;                      // texto | audio | imagem | documento | video
  conteudo: string | null;
  criado_em: string;
  metadados: Record<string, unknown> | null;
}

export interface Leitura {
  decisao: Decisao;                  // confirmou | recusou | indefinido
  fonte: string;                     // regra | gemini_texto | gemini_audio | gemini_figurinha | midia | vazio
  detalhe: string;                   // curto, p/ auditoria (transcrição/motivo)
}

export type ChamarGemini = (p: { system: string; partes: ParteGemini[] }) => Promise<Record<string, unknown>>;
export type Baixar = (path: string) => Promise<Uint8Array>;

export const SCHEMA = {
  type: 'object',
  properties: {
    transcricao: { type: 'string', description: 'Se a última mensagem for ÁUDIO: o que o cliente falou, literal. Senão, vazio.' },
    intencao: { type: 'string', enum: ['confirmou', 'recusou', 'outro'] },
    motivo: { type: 'string', description: 'Até 12 palavras explicando a escolha.' },
  },
  required: ['intencao'],
};

export const SYSTEM = `Você lê a resposta de um cliente no WhatsApp e diz se ele CONFIRMOU que quer seguir.

Contexto: o consultor Matheus, do escritório CAF, mandou ao cliente um áudio se apresentando. No áudio ele diz que provavelmente o cliente tem empréstimos em financeiras (Agibank, BMG, Facta, Mercantil) e os cartões RMC/RCC descontados do benefício do INSS, que dá para buscar na justiça o ressarcimento do que foi descontado indevidamente, com justiça gratuita e 30% só no final. E pediu para o cliente responder. Logo depois perguntou por escrito: "Podemos iniciar seu caso?". Se o cliente confirmar, o próximo passo é o Matheus pedir os extratos do Meu INSS.

Classifique a ÚLTIMA mensagem do cliente (as anteriores, se houver, são só contexto):
- "confirmou": QUALQUER forma de concordância ou vontade de seguir agora, mesmo informal, curta ou implícita. Ex.: "sim", "pode", "claro", "quero", "vamos", "ok", "tá bom", "bora", "pode começar", "pode sim, como faço?", "o que eu preciso mandar?", "como faço pra começar?", "tenho sim, no BMG", "quero ver isso", "pode verificar", "sim, mas é seguro?", figurinha de joinha/positivo, áudio dizendo que pode seguir.
- "recusou": SÓ recusa explícita. Ex.: "não", "não quero", "sem interesse", "já tenho advogado", "já entrei com ação", "outro escritório já pegou meu caso", "pare de mandar", "é golpe, não quero", figurinha de negativo.
- "outro": todo o resto. Ex.: só saudação ou agradecimento ("boa tarde", "obrigado", "ok, obrigado pela atenção", "tá bom, obrigada"); pergunta sem concordar ("quanto custa?", "quem é você?", "é golpe?", "como funciona?", "posso ligar?", "qual o endereço?"); adiamento ("depois eu vejo", "agora não posso", "amanhã te respondo", "estou no trabalho", "vou pensar", "vou falar com meu filho"); "não sei", "não lembro", "não consegui ouvir o áudio", "não tenho empréstimo nessas financeiras"; resposta automática de empresa; assunto diferente; áudio sem fala ou que não dá para entender; figurinha que não é positivo nem negativo.
Concordância com ressalva que impede começar agora ("sim, mas já tenho advogado", "tá bom, mas não vou fazer por enquanto", "sim, mas agora não posso") NÃO é "confirmou".
Na dúvida entre "confirmou" e "outro", escolha "confirmou" só se houver sinal real de que o cliente quer seguir. Na dúvida entre "recusou" e "outro", escolha "outro".
Responda só o JSON pedido.`;

const LIMITE_AUDIO_BYTES = 8 * 1024 * 1024;   // mesmo teto do webhook p/ áudio
const LIMITE_AUDIO_SEG = 180;

export function paraBase64(bytes: Uint8Array): string {
  let bin = ''; const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(bin);
}

function meta(m: MsgCliente): Record<string, unknown> { return (m.metadados ?? {}) as Record<string, unknown>; }
export function ehFigurinha(m: MsgCliente): boolean {
  const md = meta(m);
  return m.tipo === 'imagem' && (String(md.nome ?? '') === 'sticker.webp' || String(md.mime ?? '') === 'image/webp');
}

/** Linha de contexto (o que o cliente mandou ANTES, nesta conversa, depois do áudio 1). */
export function resumo(m: MsgCliente, transcricao?: string): string {
  if (m.tipo === 'texto') return `cliente (texto): ${(m.conteudo ?? '').slice(0, 300)}`;
  if (m.tipo === 'audio') return `cliente (áudio): ${transcricao ? transcricao.slice(0, 300) : '[áudio]'}`;
  if (ehFigurinha(m)) return 'cliente: [figurinha]';
  const leg = (m.conteudo ?? '').trim();
  return `cliente: [${m.tipo}]${leg ? ' legenda: ' + leg.slice(0, 200) : ''}`;
}

function mapear(j: Record<string, unknown>): Decisao {
  const i = String(j.intencao ?? '').toLowerCase();
  return i === 'confirmou' ? 'confirmou' : i === 'recusou' ? 'recusou' : 'indefinido';
}

/** Lê UMA mensagem. Lança erro em falha técnica (Gemini/storage) — o chamador registra 'erro' e tenta de novo. */
export interface Opcoes {
  /** O cliente já tinha RECUSADO: um "sim" pela regra não basta — o Gemini confirma olhando o contexto. */
  confirmarComIA?: boolean;
  /** Date.now() limite: passou disso, para de ler (o resto fica p/ o próximo minuto — nunca invade o lease). */
  prazo?: number;
}

export async function lerMensagem(m: MsgCliente, contexto: string[], gemini: ChamarGemini, baixar: Baixar, op: Opcoes = {}): Promise<Leitura & { transcricao?: string }> {
  const ctx = contexto.length ? `Mensagens anteriores do cliente (contexto):\n${contexto.slice(-6).join('\n')}\n\n` : '';
  const md = meta(m);

  // TEXTO (ou legenda de mídia): regra → Gemini
  const texto = (m.conteudo ?? '').trim();
  if (m.tipo === 'texto' || (texto && !ehFigurinha(m) && m.tipo !== 'audio')) {
    if (!texto) return { decisao: 'indefinido', fonte: 'vazio', detalhe: '' };
    const r = decidirTexto(texto);
    if (r !== 'indefinido' && !(r === 'confirmou' && op.confirmarComIA)) return { decisao: r, fonte: 'regra', detalhe: texto.slice(0, 200) };
    const j = await gemini({ system: SYSTEM, partes: [{ text: `${ctx}ÚLTIMA mensagem do cliente (texto): ${texto.slice(0, 1500)}` }] });
    return { decisao: mapear(j), fonte: 'gemini_texto', detalhe: `${texto.slice(0, 160)} → ${String(j.motivo ?? '').slice(0, 120)}` };
  }

  // ÁUDIO: transcreve e classifica na MESMA chamada
  if (m.tipo === 'audio') {
    const path = String(md.anexo_path ?? '');
    const seg = Number(md.seconds ?? 0) || 0;
    const tam = Number(md.tamanho ?? 0) || 0;
    if (!path) return { decisao: 'indefinido', fonte: 'midia', detalhe: 'áudio sem arquivo' };
    if (seg > LIMITE_AUDIO_SEG || tam > LIMITE_AUDIO_BYTES) return { decisao: 'indefinido', fonte: 'midia', detalhe: `áudio longo (${seg}s)` };
    const bytes = await baixar(path);
    if (bytes.length > LIMITE_AUDIO_BYTES) return { decisao: 'indefinido', fonte: 'midia', detalhe: 'áudio grande' };
    const mime = String(md.mime ?? 'audio/ogg') || 'audio/ogg';
    const j = await gemini({
      system: SYSTEM,
      partes: [
        { text: `${ctx}A ÚLTIMA mensagem do cliente é o ÁUDIO abaixo. Transcreva em "transcricao" e classifique.` },
        { inline_data: { mime_type: mime.split(';')[0], data: paraBase64(bytes) } },
      ],
    });
    const tr = String(j.transcricao ?? '').trim();
    // áudio: o Gemini manda. Só um sim CURTO e inequívoco na transcrição promove um "outro" a "confirmou"
    // (nunca frase com ressalva — "ok, vou pensar" —, nunca para "recusou").
    let d = mapear(j);
    if (d === 'indefinido' && !op.confirmarComIA && simCurtoInequivoco(tr)) d = 'confirmou';
    return { decisao: d, fonte: 'gemini_audio', detalhe: `"${tr.slice(0, 200)}" → ${String(j.motivo ?? '').slice(0, 100)}`, transcricao: tr };
  }

  // FIGURINHA: o Gemini olha a imagem (joinha = confirmou)
  if (ehFigurinha(m)) {
    const path = String(md.anexo_path ?? '');
    if (!path) return { decisao: 'indefinido', fonte: 'midia', detalhe: 'figurinha sem arquivo' };
    const bytes = await baixar(path);
    if (bytes.length > 2 * 1024 * 1024) return { decisao: 'indefinido', fonte: 'midia', detalhe: 'figurinha grande' };
    const j = await gemini({
      system: SYSTEM,
      partes: [
        { text: `${ctx}A ÚLTIMA mensagem do cliente é a FIGURINHA (sticker) abaixo. Ela expressa concordância, recusa ou outra coisa?` },
        { inline_data: { mime_type: 'image/webp', data: paraBase64(bytes) } },
      ],
    });
    return { decisao: mapear(j), fonte: 'gemini_figurinha', detalhe: String(j.motivo ?? '').slice(0, 160) };
  }

  // foto/documento/vídeo sem legenda: não é confirmação (o Matheus vê a conversa)
  return { decisao: 'indefinido', fonte: 'midia', detalhe: `[${m.tipo}]` };
}

export interface ResultadoConversa {
  decisao: Decisao;              // a ÚLTIMA decisão firme da leva (o cliente pode mudar de ideia: "sim" → "não, errei")
  msg?: MsgCliente;              // a mensagem que deu essa decisão
  fonte?: string;
  detalhe?: string;
  avaliadaAte: string | null;    // criado_em da última mensagem LIDA com sucesso
  lidas: string[];
  erro?: { msg: MsgCliente; mensagem: string };   // falha técnica nesta mensagem (as anteriores valem)
}

/** Lê TODAS as mensagens novas (já filtradas pelo banco, em ordem). A última firme vence.
 *  Falha técnica numa mensagem: para ali e devolve o que já leu + o erro (o chamador registra os dois). */
export async function decidirConversa(
  novas: MsgCliente[], contextoAnterior: string[], gemini: ChamarGemini, baixar: Baixar, op: Opcoes = {},
): Promise<ResultadoConversa> {
  const contexto = [...contextoAnterior];
  const lidas: string[] = [];
  let avaliadaAte: string | null = null;
  let firme: { decisao: Decisao; msg: MsgCliente; fonte: string; detalhe: string } | null = null;
  let ultimoDetalhe = '';
  for (const m of novas) {
    if (op.prazo && Date.now() > op.prazo) break;
    let l: Leitura & { transcricao?: string };
    // depois de uma recusa (antes ou NESTA leva), "sim" pela regra precisa do aval do Gemini
    const confirmarComIA = !!op.confirmarComIA || firme?.decisao === 'recusou';
    try { l = await lerMensagem(m, contexto, gemini, baixar, { confirmarComIA }); }
    catch (e) {
      const base = firme ? { decisao: firme.decisao, msg: firme.msg, fonte: firme.fonte, detalhe: firme.detalhe } : { decisao: 'indefinido' as Decisao, detalhe: ultimoDetalhe };
      return { ...base, avaliadaAte, lidas, erro: { msg: m, mensagem: String((e as Error)?.message ?? e) } };
    }
    lidas.push(`${l.fonte}:${l.decisao}`);
    avaliadaAte = m.criado_em;
    ultimoDetalhe = l.detalhe;
    if (l.decisao !== 'indefinido') firme = { decisao: l.decisao, msg: m, fonte: l.fonte, detalhe: l.detalhe };
    contexto.push(resumo(m, l.transcricao));
  }
  if (firme) return { decisao: firme.decisao, msg: firme.msg, fonte: firme.fonte, detalhe: firme.detalhe, avaliadaAte, lidas };
  return { decisao: 'indefinido', detalhe: ultimoDetalhe, avaliadaAte, lidas };
}
