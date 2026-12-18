/* A ALLANA GRANDE NA BARRA (dono 18/12: "eu quero a Allana da Reviza nessa parte aqui… aí tu pode remover o balãozinho
   dela. Quando a gente apertar ali na Allana vai aparecer o balão dela… e também vai entrar na área da Allana").
   Cópia do botão da Reviza (reviza-sist/wt-formato/src/v2/shell/BotaoAreaAllana.tsx). Um clique: abre o balão (o dia da
   pessoa e as perguntas, shell/AllanaDoDia.tsx) saindo daqui e, para o administrador, entra na área da Allana.
   O botão guarda o LUGAR na barra; o desenho vai numa camada por cima, presa nesse lugar, porque a barra corta o que passa.
   O número no ícone é o que é da pessoa e para agora (o mesmo que ficava no balãozinho do canto). */
import { useEffect, useRef, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { BalaoAllana } from '../components/MascoteAllana';
import './botao-area-allana.css';

export type AllanaNaBarra = {
  /** o administrador entra na área da Allana; a equipe só abre o balão */
  rota: string | null;
  /** o que é da pessoa e para agora (o número no ícone) */
  n: number;
  aberto: boolean;
  /** a pessoa está na área da Allana */
  ativo: boolean;
  aoAbrir: () => void;
};

export function BotaoAreaAllana({ allana, i, aoEscolher, aoPassar }: { allana: AllanaNaBarra; i: number; aoEscolher?: () => void; aoPassar: (el: HTMLElement | null) => void }) {
  const lugar = useRef<HTMLSpanElement>(null);
  const solto = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0, ate = 0;
    const pos = () => {
      const l = lugar.current, f = solto.current; if (!l || !f) return;
      const r = l.getBoundingClientRect();
      const trilho = l.closest('.cap-trilho')?.getBoundingClientRect();
      const meio = r.top + r.height / 2;
      const fora = !r.width || (trilho ? meio < trilho.top + 22 || meio > trilho.bottom - 22 : false)
        // celular: a barra fechada sai para fora da tela; o ícone não fica aparecendo na beirada
        || r.left + r.width / 2 < 8;
      f.style.transform = `translate(${Math.round(r.left + r.width / 2)}px, ${Math.round(meio)}px)`;
      f.style.opacity = fora ? '0' : '1';
      // barra aberta: o ícone encolhe para o tamanho de um item (senão os 58px saem da barra e cobrem o rótulo)
      f.toggleAttribute('data-x', l.closest('.cap-barra')?.getAttribute('data-x') === '1');
    };
    const rodar = () => { pos(); raf = performance.now() < ate ? requestAnimationFrame(rodar) : 0; };
    const acordar = (ms = 700) => { ate = Math.max(ate, performance.now() + ms); if (!raf) raf = requestAnimationFrame(rodar); };
    acordar(1500);
    const barra = document.getElementById('ba-barra');
    const ev = () => acordar();
    const deBarra = ['pointerenter', 'pointerleave', 'transitionrun', 'click', 'focusin'];
    // só a rolagem do trilho da barra muda o lugar do ícone (rolar as listas da página não: era trabalho à toa)
    const trilho = lugar.current?.closest('.cap-trilho');
    window.addEventListener('resize', ev); trilho?.addEventListener('scroll', ev, { passive: true });
    deBarra.forEach((t) => barra?.addEventListener(t, ev));
    const ro = new ResizeObserver(ev); if (barra) ro.observe(barra);
    // 18/12: o menu muda por dentro sem a barra mudar de tamanho (entrar na área da Allana troca os itens, pasta abre/fecha,
    // a barra abre/fecha): sem isto o ícone ficava no lugar antigo, solto por cima de outro item
    const mo = new MutationObserver(ev);
    if (barra) mo.observe(barra, { attributes: true, attributeFilter: ['data-x', 'data-aberta', 'class'], childList: true, subtree: true });
    const ro2 = new ResizeObserver(ev); if (trilho) { ro2.observe(trilho); Array.from(trilho.children).forEach((c) => ro2.observe(c)); }
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); ro2.disconnect();
      window.removeEventListener('resize', ev); trilho?.removeEventListener('scroll', ev);
      deBarra.forEach((t) => barra?.removeEventListener(t, ev));
    };
  }, []);
  const n = allana.n > 9 ? '9+' : String(allana.n);
  return (
    <>
      <button type="button" className="cap-i baa-item" style={{ '--i': i } as CSSProperties}
        aria-label={`Allana${allana.n > 0 ? `: ${allana.n} para agora` : ''}${allana.rota ? ' — abrir o balão e a área dela' : ' — abrir o balão dela'}`}
        aria-expanded={allana.aberto} aria-current={allana.ativo ? 'page' : undefined}
        onClick={() => { allana.aoAbrir(); aoEscolher?.(); }} onMouseEnter={(e) => aoPassar(e.currentTarget)} onFocus={(e) => aoPassar(e.currentTarget)}>
        <span ref={lugar} className="baa-lugar" data-allana-ancora aria-hidden />
        <span className="cap-fade cap-tx baa-tx"><b>Allana</b><small>{allana.n > 0 ? `${allana.n} para agora` : allana.rota ? 'O seu dia e a área dela' : 'O seu dia'}</small></span>
      </button>
      {createPortal(
        <span ref={solto} className="v2 baa-solto" aria-hidden>
          <span className="baa-q" data-aberto={allana.aberto || undefined}><span className="baa-m"><BalaoAllana tam={40} /></span>{allana.n > 0 && <span className="baa-n">{n}</span>}</span>
        </span>, document.body)}
    </>
  );
}
