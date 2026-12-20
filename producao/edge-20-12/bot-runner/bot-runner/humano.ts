// humano.ts — "algum HUMANO já respondeu nesta conversa?" (guarda humanoRespondeu do bot-runner).
// Puro (sem Deno/DB) — testado por vitest (src/data/botFluxoVideo.test.ts), como fluxo_video.ts.
//
// Regra de sempre: saída com autor (painel; fora sistema/nota interna) OU saída sem autor com
// origem='telefone' (digitada no celular do canal). EXCEÇÃO (09/10): a resposta automática que o
// WhatsApp do celular manda depois do formulário do anúncio ("Agradecemos o envio do formulário…")
// chega como fromMe e era gravada como 'telefone' — o robô pausava com humano_assumiu e o lead
// ficava sem ninguém. O evolution-webhook v36 já grava essa mensagem como origem='bot' +
// metadados.via='formulario_auto'; aqui é a DEFESA para as linhas antigas e para o caso em que o
// webhook não conseguiu reconhecer (formulário fora da janela / não gravado): o texto exato basta.
import { ehRespostaAutoFormulario } from '../evolution-webhook/formulario.ts';

export interface MsgSaidaMin {
  autor_id: string | null;
  origem: string | null;
  tipo: string | null;
  conteudo?: string | null;
  metadados?: unknown;
}

/** A saída é a resposta automática do WhatsApp ao formulário (marcada pelo webhook ou pelo texto)? */
export function ehRespostaAutoDoFormulario(m: MsgSaidaMin): boolean {
  const meta = (m.metadados && typeof m.metadados === 'object' ? m.metadados : {}) as Record<string, unknown>;
  if (meta.via === 'formulario_auto') return true;
  return m.autor_id == null && (m.tipo ?? 'texto') === 'texto' && ehRespostaAutoFormulario(m.conteudo);
}

/** Saída feita por GENTE (painel ou celular). */
export function ehSaidaHumana(m: MsgSaidaMin): boolean {
  if (ehRespostaAutoDoFormulario(m)) return false;
  if (m.autor_id != null) return !['sistema', 'nota_interna'].includes(m.tipo ?? '');
  return m.origem === 'telefone';
}

export function humanoRespondeuEm(saidas: MsgSaidaMin[] | null | undefined): boolean {
  return (saidas ?? []).some(ehSaidaHumana);
}

/** Folga de 24 h: humano que o robô "passou por cima" há mais que isso é velho. */
export const HUMANO_VELHO_MS = 24 * 3_600_000;

/**
 * (15/11, leitura da Iris — "humano_assumiu" FALSO) Tira da régua a saída HUMANA que o robô já deixou para trás: se o robô falou (mensagem de verdade, origem 'bot')
 * mais de 24 h DEPOIS dela, quem a mandou não está mais no comando — a conversa foi reaberta pelo sistema (retomada, abertura da Iris…) e o cliente respondeu à
 * reabertura. Sem isso, a saída humana de dias/meses atrás (14/10, 03/11, 05/08) voltava a valer e o robô se pausava e calava. Em 8–15/11: 16 de 76 pausas eram
 * assim; nenhuma tinha fala humana nas últimas 24 h (a janela de 24 h protege o humano de agora e a corrida de "o humano escreve enquanto o robô envia balões").
 * Fala do robô = origem 'bot', fora nota interna/sistema e fora a resposta automática do WhatsApp ao formulário. Sem fala do robô, nada muda.
 */
export function saidasSemHumanoVelho<T extends MsgSaidaMin & { criado_em?: string | null }>(saidas: T[] | null | undefined, folgaMs = HUMANO_VELHO_MS): T[] {
  const lista = saidas ?? [];
  const hora = (m: T): number => Date.parse(String(m.criado_em ?? ''));
  const falaDoRobo = (m: T): boolean => m.origem === 'bot' && !['nota_interna', 'sistema'].includes(m.tipo ?? '') && !ehRespostaAutoDoFormulario(m);
  let ultimaRobo = -Infinity;
  for (const m of lista) if (falaDoRobo(m)) { const t = hora(m); if (Number.isFinite(t) && t > ultimaRobo) ultimaRobo = t; }
  if (ultimaRobo === -Infinity) return lista;
  return lista.filter((m) => {
    if (!ehSaidaHumana(m)) return true;
    const t = hora(m);
    return !Number.isFinite(t) || t >= ultimaRobo - folgaMs;
  });
}

