/* TAMANHO DA TELA (dono 15/12: "era o nosso sistema nessa mesma proporção aí que eu deixei 90… coloca padrão
   no próprio sistema"). O zoom vai no #root — o conteúdo do sistema —, e NÃO no <html>: modais, menus e balões
   montam fora do #root (portais no body) e se posicionam pelas coordenadas que o navegador já devolve na
   escala da tela; com o zoom no <html> eles saíam do lugar. Alturas de tela cheia (100vh/100dvh) dividem por
   --zs, para o sistema continuar ocupando a tela inteira. Celular/tablet de toque: sempre 100%. */
export const ZOOM_PADRAO = 0.9;
export const ZOOMS = [
  { valor: 0.8, rotulo: '80%' },
  { valor: 0.9, rotulo: '90% (padrão)' },
  { valor: 1, rotulo: '100%' },
] as const;
const CHAVE = 'atenvo:zoom';
const EVENTO = 'atenvo:zoom';

export function lerZoom(): number {
  try {
    const v = Number(localStorage.getItem(CHAVE));
    if (ZOOMS.some((z) => z.valor === v)) return v;
  } catch { /* sem localStorage */ }
  return ZOOM_PADRAO;
}

function zoomEfetivo(z: number): number {
  if (typeof window === 'undefined') return 1;
  const toque = window.matchMedia?.('(pointer: coarse)').matches;
  return toque || window.innerWidth < 900 ? 1 : z;
}

export function aplicarZoom(z = lerZoom()): void {
  const root = document.getElementById('root');
  if (!root) return;
  const ef = zoomEfetivo(z);
  if (ef === 1) { root.style.removeProperty('zoom'); root.style.removeProperty('--zs'); return; }
  root.style.setProperty('zoom', String(ef));
  root.style.setProperty('--zs', String(ef));
}

export function salvarZoom(z: number): void {
  try { localStorage.setItem(CHAVE, String(z)); } catch { /* ok */ }
  aplicarZoom(z);
  window.dispatchEvent(new Event(EVENTO));
}

let ligado = false;
export function ligarZoom(): void {
  if (ligado || typeof window === 'undefined') return;
  ligado = true;
  aplicarZoom();
  let t = 0;
  window.addEventListener('resize', () => { window.clearTimeout(t); t = window.setTimeout(() => aplicarZoom(), 150); });
}
