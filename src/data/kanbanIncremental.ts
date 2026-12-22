/* Kanban leve (21/12): a cada 8 s o quadro baixava TODOS os cards da pessoa (~5 mil) para achar 1 ou 2 mudanças.
   Agora baixa tudo uma vez e, depois, só o que mudou (`atualizado_em`, que o banco carimba em todo UPDATE).
   A leitura completa volta a cada CHEIA_MS (apagados e dados do contato embutidos) e quando algo invalida a consulta. */
export const CHEIA_MS = 5 * 60_000;
/** folga antes da última marca: um UPDATE carimba o INÍCIO da transação e pode aparecer alguns segundos depois */
export const FOLGA_MS = 30_000;
/** mudou mais que isto de uma vez (importação, remanejamento): lê tudo de novo */
export const TETO_MUDANCAS = 500;

interface CardMinimo { id: string; respId: string | null; status: string; ordem: number; criadoEm: string; atualizadoEm: string }
export interface MarcaKanban { marca: string; cheiaEm: number }

const VISIVEIS = ['em_andamento', 'ganho', 'perdido'];

/** ordem asc (vazio por último), criado_em asc — a mesma do quadro */
export function compararCards(a: Pick<CardMinimo, 'ordem' | 'criadoEm'>, b: Pick<CardMinimo, 'ordem' | 'criadoEm'>): number {
  const oa = a.ordem ?? Number.POSITIVE_INFINITY, ob = b.ordem ?? Number.POSITIVE_INFINITY;
  if (oa !== ob) return oa - ob;
  return String(a.criadoEm ?? '').localeCompare(String(b.criadoEm ?? ''));
}

export function precisaCheia(m: MarcaKanban | undefined, temDados: boolean, invalidada: boolean, agora: number): boolean {
  return !temDados || !m || !m.marca || invalidada || agora - m.cheiaEm >= CHEIA_MS;
}

export function desdeDaMarca(marca: string): string {
  return new Date(new Date(marca).getTime() - FOLGA_MS).toISOString();
}

export function maiorMarca(atual: string, cards: Pick<CardMinimo, 'atualizadoEm'>[]): string {
  let m = atual;
  for (const c of cards) if (c.atualizadoEm && (!m || new Date(c.atualizadoEm) > new Date(m))) m = c.atualizadoEm;
  return m;
}

/** Aplica as mudanças: entra/troca quem ainda é do quadro, sai quem mudou de dono ou de status.
 *  Nada mudou de fato = devolve a MESMA lista (o quadro não redesenha). */
export function mesclarMudancas<T extends CardMinimo>(atual: T[], mudancas: T[], soDe: string | null): T[] {
  if (!mudancas.length) return atual;
  const porId = new Map(atual.map((c) => [c.id, c]));
  let mudou = false;
  for (const n of mudancas) {
    const v = porId.get(n.id);
    const fica = VISIVEIS.includes(n.status) && (!soDe || n.respId === soDe);
    if (!fica) { if (v) { porId.delete(n.id); mudou = true; } continue; }
    if (v && v.atualizadoEm === n.atualizadoEm) continue;
    porId.set(n.id, n); mudou = true;
  }
  return mudou ? [...porId.values()].sort(compararCards) : atual;
}
