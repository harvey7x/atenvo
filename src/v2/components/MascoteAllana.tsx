/* A MASCOTE DA ALLANA (dono 14/12: "o ícone que fica ali embaixo quando a gente aperta nela… na cor verde"):
   o balão com o visor escuro e os dois olhos que piscam — o mesmo desenho do botão da Allana, pintado de VERDE.
   mono = só o contorno na cor do texto (para o item da barra). */
import { useEffect, useId, useRef } from 'react';

export function MascoteAllana({ tam = 30, mono = false }: { tam?: number; mono?: boolean }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={mono ? 'mc-allana mono' : 'mc-allana'} width={tam} height={tam} viewBox="0 0 100 100" aria-hidden focusable="false">
      {!mono && (
        <defs>
          <linearGradient id={`${id}g`} x1="18" y1="14" x2="82" y2="88" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#FFFFFF" />
            <stop offset="0.5" stopColor="#E4F7B4" />
            <stop offset="1" stopColor="#B5E24E" />
          </linearGradient>
        </defs>
      )}
      <path className="mc-corpo" fill={mono ? 'currentColor' : `url(#${id}g)`} d="M51 11C75 11 91 28 91 49.5C91 71 75 86 51 86C43 86 35.5 85 29 82.5C22.5 86 14 88.5 8.5 87C11.5 82 13.5 76 14 70C11 64 9.5 57 9.5 49.5C9.5 28 26 11 51 11Z" />
      <rect className="mc-visor" x="22.5" y="33" width="58" height="36" rx="18" />
      <rect className="mc-olho" x="38.5" y="43.5" width="7" height="15" rx="3.5" />
      <rect className="mc-olho r" x="57.5" y="43.5" width="7" height="15" rx="3.5" />
    </svg>
  );
}

/* O BALÃOZINHO DO BOTÃO FLUTUANTE (dono 14/12: "o mesmo ícone idêntico", "da cor que o cliente escolher"):
   CÓPIA EXATA da mascote do botão da Allana (allana-ia/src/components/Assistant.tsx → Mascot): o mesmo balão, o mesmo
   visor escuro, os mesmos olhos que piscam e seguem o mouse. Só o degradê do balão troca o lilás da Allana pela COR DE
   DESTAQUE do cliente (--cap-acento): branco → claro → a cor. */
export function BalaoAllana({ tam = 46 }: { tam?: number }) {
  const id = useId().replace(/:/g, '');
  const ref = useRef<SVGSVGElement>(null);
  // os olhos acompanham o cursor (como na Allana: só muda variáveis CSS, sem re-render)
  useEffect(() => {
    let raf = 0;
    const h = (e: PointerEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const el = ref.current; if (!el) return;
        const r = el.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2); const dy = e.clientY - (r.top + r.height / 2);
        const d = Math.hypot(dx, dy) || 1; const k = Math.min(1, d / 260);
        el.style.setProperty('--ex', `${((dx / d) * 3.2 * k).toFixed(2)}px`);
        el.style.setProperty('--ey', `${((dy / d) * 2.4 * k).toFixed(2)}px`);
      });
    };
    window.addEventListener('pointermove', h, { passive: true });
    return () => { window.removeEventListener('pointermove', h); cancelAnimationFrame(raf); };
  }, []);
  return (
    <svg ref={ref} className="mc-balao" width={tam} height={tam} viewBox="0 0 100 100" aria-hidden focusable="false">
      <defs>
        <linearGradient id={`${id}b`} x1="18" y1="14" x2="82" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.55" style={{ stopColor: 'color-mix(in srgb, var(--cap-acento, #B5E24E) 42%, #ffffff)' }} />
          <stop offset="1" style={{ stopColor: 'var(--cap-acento, #B5E24E)' }} />
        </linearGradient>
      </defs>
      <path fill={`url(#${id}b)`} d="M51 11C75 11 91 28 91 49.500C91 71 75 86 51 86C43 86 35.5 85 29 82.500C22.5 86 14 88.5 8.5 87C11.5 82 13.5 76 14 70C11 64 9.5 57 9.5 49.500C9.5 28 26 11 51 11Z" />
      <rect x="22.5" y="33" width="58" height="36" rx="18" fill="#0d0f1a" />
      <g className="mc-balao-olhos" fill="#f3f4ff">
        <rect className="mc-balao-olho" x="38.5" y="43.5" width="7" height="15" rx="3.5" />
        <rect className="mc-balao-olho r" x="57.5" y="43.5" width="7" height="15" rx="3.5" />
      </g>
    </svg>
  );
}

/** O símbolo da Allana carregando (dono 14/12: "quando uma tela estiver carregando, coloca o símbolo da Alana…
    com uma animação de carregamento"). O mesmo botão do canto, com um anel na cor de destaque girando em volta,
    o mascote respirando e os olhos piscando. Usado em todos os cartões de "Carregando…". */
export function AllanaCarregando({ tam = 76 }: { tam?: number }) {
  return (
    <span className="alc" style={{ width: tam, height: tam }} aria-hidden>
      <svg className="alc-anel" viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="46" className="alc-trilho" />
        <circle cx="50" cy="50" r="46" className="alc-arco" pathLength={100} />
      </svg>
      <span className="alc-bola"><BalaoAllana tam={Math.round(tam * 0.56)} /></span>
    </span>
  );
}
