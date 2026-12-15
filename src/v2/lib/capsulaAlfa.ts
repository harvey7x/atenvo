/* FORMATO CÁPSULA da Reviza (dono 14/12: "copiar todo esse site… até o mesmo formato"; referência: o
   painel novo do sistema que a Reviza usava antes). Copia o FORMATO, não a marca:
   - chão claro creme + cartões brancos de cantos bem redondos, botões e rótulos em pílula;
   - barra lateral = trilho escuro flutuante em cápsula, só com ícones, e a conta numa cápsula embaixo;
   - topo = cápsulas soltas (relógio, busca ⌘K e o botão de Conversas na cor de destaque);
   - página de Início com cartões grandes, a faixa grande "O que mudou" e a Allana no canto.
   [data-capsula] na RAIZ (<html>), só com [data-barra-alfa] (a Reviza e a demo). Padrão LIGADO.
   A COR DE DESTAQUE mora numa variável só (--cap-acento): padrão verde-limão, troca no painel "Cores e logo".
   Atributo ausente = o visual de antes (grafite), idêntico. */
import { semTransicao } from './semTransicao';

export const CHAVE_CAPSULA = 'reviza.capsula';

export function lerCapsula(): boolean {
  // sem o selo (que tinha o Antes/Depois) o formato novo é sempre o ligado
  return true;
}

export function aplicarCapsula(ligada: boolean): void {
  const raiz = document.documentElement;
  if (raiz.hasAttribute('data-capsula') === ligada) return;
  semTransicao(() => {
    if (ligada) raiz.setAttribute('data-capsula', '');
    else raiz.removeAttribute('data-capsula');
  });
}

export function salvarCapsula(ligada: boolean): void {
  try { localStorage.setItem(CHAVE_CAPSULA, ligada ? '1' : '0'); } catch { /* vale até recarregar */ }
  aplicarCapsula(ligada);
}

/* ---------- A COR DE DESTAQUE (dono 14/12: "deixa o mesmo verde… e coloca no sistema para alterar as cores")
   Qualquer cor: o padrão é o verde-limão; a pessoa troca no painel "Cores e logo" (PainelAparencia).
   Vai como variável no <html> (--cap-acento, --cap-acento-rgb e a tinta do texto por cima dela). */
export const CHAVE_COR = 'reviza.cor';
// Atenvo (dono 14/12: "uma cor bonita, viva"): azul vivo, com um toque violeta nos botões (atenvo-polimento.css)
export const COR_PADRAO = '#4F6BFF';
export const CORES_PRONTAS: { nome: string; hex: string }[] = [
  { nome: 'Azul vivo', hex: '#4F6BFF' },
  { nome: 'Verde-limão', hex: '#B5E24E' },
  { nome: 'Laranja Reviza', hex: '#F48349' },
  { nome: 'Azul névoa', hex: '#C9D6FF' },
  { nome: 'Lilás', hex: '#B9A8FF' },
  { nome: 'Rosa', hex: '#F7A8C8' },
  { nome: 'Amarelo', hex: '#F6D55C' },
  { nome: 'Turquesa', hex: '#5FD6C6' },
  { nome: 'Azul', hex: '#5B8DEF' },
];

function hexValido(h: string | null | undefined): h is string { return !!h && /^#[0-9a-f]{6}$/i.test(h); }

export function lerCor(): string {
  try { const h = localStorage.getItem(CHAVE_COR); return hexValido(h) ? h.toUpperCase() : COR_PADRAO; } catch { return COR_PADRAO; }
}

/** a tinta do texto em cima da cor: escura nas cores claras, branca nas escuras */
export function tintaDe(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.36 ? '#0C0C0F' : '#FFFFFF';
}

export function aplicarCor(hex: string): void {
  const h = hexValido(hex) ? hex : COR_PADRAO;
  const st = document.documentElement.style;
  st.setProperty('--cap-acento', h);
  st.setProperty('--cap-acento-rgb', [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(', '));
  st.setProperty('--cap-acento-tinta', tintaDe(h));
}

export function salvarCor(hex: string): void {
  try { localStorage.setItem(CHAVE_COR, hex); } catch { /* vale até recarregar */ }
  aplicarCor(hex);
  window.dispatchEvent(new Event('reviza-aparencia'));
}

/* ---------- A LOGO DA EMPRESA no alto da barra (dono 14/12: "tira aquele ícone… coloca inserir foto, e eles
   colocam a logo deles"). Guardada reduzida (no máximo 256px) neste aparelho. */
export const CHAVE_LOGO = 'reviza.logo-empresa';

export function lerLogo(): string | null {
  try { return localStorage.getItem(CHAVE_LOGO); } catch { return null; }
}

export function salvarLogo(dataUrl: string | null): void {
  try { if (dataUrl) localStorage.setItem(CHAVE_LOGO, dataUrl); else localStorage.removeItem(CHAVE_LOGO); } catch { /* sem espaço: fica só nesta sessão */ }
  window.dispatchEvent(new Event('reviza-aparencia'));
}

/** lê a foto escolhida e devolve reduzida (PNG, até 256px no lado maior), mantendo o fundo transparente */
export function reduzirFoto(arquivo: File): Promise<string> {
  return new Promise((ok, falha) => {
    if (!arquivo.type.startsWith('image/')) { falha(new Error('Escolha uma imagem (PNG, JPG, SVG ou WEBP).')); return; }
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => {
      const lado = 256; const k = Math.min(1, lado / Math.max(img.width || lado, img.height || lado));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round((img.width || lado) * k)); c.height = Math.max(1, Math.round((img.height || lado) * k));
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok(c.toDataURL('image/png'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); falha(new Error('Não deu para abrir essa imagem.')); };
    img.src = url;
  });
}
