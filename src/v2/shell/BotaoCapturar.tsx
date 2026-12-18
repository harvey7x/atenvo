/* CÂMERA DO TOPO (dono 18/12): um clique tira o print da tela que a pessoa está vendo e abre a aba Correções com ele anexado.
   Desenha a própria página (modern-screenshot): o navegador não pergunta nada. Carrega a biblioteca só no 1º clique. */
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { deixarPrint, nomeDoPrint } from '@/data/correcoesRascunho';
import './botaoCapturar.css';

export const ROTA_CORRECOES = '/correcoes';

/** a biblioteca desenha cada lista do começo: marca onde a pessoa rolou para o print mostrar o mesmo pedaço */
function marcarRolagem(): Element[] {
  const l: Element[] = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (el.scrollTop > 0 || el.scrollLeft > 0) { el.setAttribute('data-print-rolagem', `${el.scrollTop},${el.scrollLeft}`); l.push(el); }
  }
  return l;
}
function rolarNoClone(n: Node) {
  if (!(n instanceof HTMLElement)) return;
  const v = n.getAttribute('data-print-rolagem');
  if (!v) return;
  const [top, esq] = v.split(',').map(Number);
  n.style.overflow = 'hidden';
  for (const c of n.children) if (c instanceof HTMLElement || c instanceof SVGElement) c.style.translate = `${-esq}px ${-top}px`;
}

async function tirarPrint(): Promise<File> {
  const { domToBlob } = await import('modern-screenshot');
  const w = window.innerWidth, h = window.innerHeight;
  // só as propriedades normais: as variáveis de cor já vêm resolvidas, e copiar todas deixa o print bem mais lento
  const props = [...getComputedStyle(document.body)].filter((p) => !p.startsWith('--'));
  const marcados = marcarRolagem();
  try {
    const blob = await domToBlob(document.body, {
      width: w, height: h, scale: Math.min(window.devicePixelRatio || 1, 2), type: 'image/jpeg', quality: 0.85,
      backgroundColor: getComputedStyle(document.body).backgroundColor || '#fff',
      filter: (n) => !(n instanceof Element && n.hasAttribute('data-sem-print')),
      onCloneEachNode: rolarNoClone,
      includeStyleProperties: props,
      timeout: 2500, // imagem que não carrega não segura o print
    });
    if (!blob) throw new Error('vazio');
    return new File([blob], nomeDoPrint(), { type: 'image/jpeg' });
  } finally { marcados.forEach((el) => el.removeAttribute('data-print-rolagem')); }
}

export function BotaoCapturar() {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [tirando, setTirando] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const clicar = async () => {
    if (tirando) return;
    setTirando(true); setFalhou(false);
    try {
      deixarPrint(await tirarPrint());
      if (pathname !== ROTA_CORRECOES) nav(ROTA_CORRECOES);
    } catch { setFalhou(true); window.setTimeout(() => setFalhou(false), 4000); }
    finally { setTirando(false); }
  };
  const rot = tirando ? 'Tirando o print…' : falhou ? 'Não deu para tirar o print. Tente de novo.' : 'Tirar print desta tela e registrar um erro';
  return (
    <button type="button" className="ib" data-sem-print data-capturar={tirando ? 'tirando' : falhou ? 'falhou' : undefined} aria-label={rot} title={rot} aria-busy={tirando} onClick={clicar}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.4-2h5l1.4 2h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z" />
        <circle cx="12" cy="12.5" r="3.4" />
      </svg>
    </button>
  );
}
