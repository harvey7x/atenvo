import { useCallback, useSyncExternalStore } from 'react';

/* LISTA LEVE (dono 21/12: "deixar ele bem levezinho"): no computador a lista de conversas baixava a carteira INTEIRA
   (5,4 mil da Juliana, metade parada ou arquivada) na abertura e de novo a cada 4 minutos.
   Agora baixa as RECENTES — últimos 30 dias, mais tudo que tem mensagem não lida, está fixado ou pede uma pessoa — e as
   ANTIGAS só quando alguém precisa delas: aba Arquivadas/Perdidos/Pendentes, filtros, Pós-venda, Supervisão ou o botão no
   fim da lista. A busca por nome/telefone acha as antigas direto no banco, sem baixar o resto.
   Depois de baixadas elas ficam na tela; a conferência de fundo passa a ser só a das recentes. */
export const JANELA_RECENTES_MS = 30 * 24 * 60 * 60_000;
/** com as antigas na tela, de quanto em quanto tempo a carteira inteira é conferida de novo */
export const REVER_INTEIRA_MS = 30 * 60_000;

export interface Alcance { querTudo: boolean; tudoEm: number }
const VAZIO: Alcance = { querTudo: false, tudoEm: 0 };
const estado = new Map<string, Alcance>();
const ouvintes = new Set<() => void>();
const avisar = () => { for (const f of ouvintes) f(); };

export const lerAlcance = (chave: string): Alcance => estado.get(chave) ?? VAZIO;
/** a chave leva a pessoa junto: outro login na mesma aba começa do zero */
export const chaveAlcance = (orgId: string, soDe: string | null) => orgId + '|' + (soDe ?? 'todos');

/** true = acabou de pedir (quem chama manda recarregar) */
export function pedirInteira(chave: string): boolean {
  const a = lerAlcance(chave);
  if (a.querTudo) return false;
  estado.set(chave, { ...a, querTudo: true }); avisar();
  return true;
}
export function marcarInteira(chave: string, em = Date.now()): void {
  estado.set(chave, { querTudo: true, tudoEm: em }); avisar();
}
/** `semLista` = nada na memória (1ª carga, ou ela foi limpa depois de 30 min fora da tela): as antigas também se foram */
export function cargaInteira(a: Alcance, agora: number, semLista = false): boolean {
  return a.querTudo && (semLista || !a.tudoEm || agora - a.tudoEm >= REVER_INTEIRA_MS);
}

export function useAlcance(chave: string): Alcance {
  const assinar = useCallback((f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, []);
  return useSyncExternalStore(assinar, () => lerAlcance(chave), () => VAZIO);
}

interface Cartao { arquivada?: boolean; unread?: number; fixada?: boolean; precisaHumano?: boolean; lastAtMs?: number }
/** a carga das recentes não traz esta conversa — a falta dela na carga NÃO quer dizer que sumiu do banco */
export function foraDasRecentes(c: Cartao, corteMs: number): boolean {
  if (c.arquivada) return true;
  if ((c.unread ?? 0) > 0 || c.fixada || c.precisaHumano) return false;
  return (c.lastAtMs ?? 0) < corteMs;
}
/** o mesmo corte, na língua do PostgREST (sempre junto com arquivada_em nula) */
export function filtroRecentes(corteMs: number): string {
  return `ultima_interacao_em.gte.${new Date(corteMs).toISOString()},ultima_interacao_em.is.null,nao_lidas.gt.0,fixada_em.not.is.null,precisa_humano.is.true`;
}
/** Carga das recentes pousando: as antigas que já estavam na tela continuam nela. */
export function manterAntigas<T extends Cartao & { id: string }>(atual: T[] | undefined, lista: T[], corteMs: number): T[] {
  if (!atual?.length) return lista;
  const tem = new Set(lista.map((c) => c.id));
  const antigas = atual.filter((c) => !tem.has(c.id) && foraDasRecentes(c, corteMs));
  return antigas.length ? [...lista, ...antigas] : lista;
}
/** termo digitado → padrão seguro para o ilike do PostgREST (vírgula, parênteses e curingas quebram o filtro) */
export function termoSeguro(t: string): string {
  return t.replace(/[,()*%"\\_:]/g, ' ').replace(/\s+/g, ' ').trim();
}
