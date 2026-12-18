/* O RASCUNHO DA CORREÇÃO (dono 18/12: "um botão de captura de tela… eles não sabem capturar a tela, salvar e depois colocar ali").
   A câmera do topo tira o print de qualquer tela e deixa aqui; a aba Correções pega ao abrir (ou na hora, se já estiver aberta).
   O que a pessoa já escreveu também fica guardado enquanto ela vai buscar outra tela. Só na memória da aba: recarregou, some. */
import type { TipoCorrecao } from './correcoes';

export type Rascunho = { tipo: TipoCorrecao; texto: string; cliente: { id: string; nome: string } | null; prints: File[] };
const EVENTO = 'correcoes:print';
let rascunho: Rascunho = { tipo: 'ia', texto: '', cliente: null, prints: [] };
let pendentes: File[] = [];

export const lerRascunho = (): Rascunho => rascunho;
export const guardarRascunho = (r: Rascunho) => { rascunho = r; };
export const limparRascunho = () => { rascunho = { tipo: rascunho.tipo, texto: '', cliente: null, prints: [] }; pendentes = []; };

/** a câmera deixou um print: a aba Correções aberta recebe na hora */
export function deixarPrint(f: File) { pendentes = [...pendentes, f]; window.dispatchEvent(new Event(EVENTO)); }
/** os prints que a câmera deixou (e esquece deles: quem pegou cuida) */
export function pegarPrints(): File[] { const p = pendentes; pendentes = []; return p; }
export function aoChegarPrint(fn: () => void): () => void { window.addEventListener(EVENTO, fn); return () => window.removeEventListener(EVENTO, fn); }

/** "print-1218-1432.jpg" */
export const nomeDoPrint = (d = new Date()) => `print-${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}.jpg`;
