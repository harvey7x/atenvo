/* A cor de destaque escolhida em "Cores e logo" (formato da Allana, 14/12), para os gráficos que pintam em SVG
   (atributos de SVG não aceitam var(--…)). null = o formato não está ligado: o gráfico usa a cor de antes. */
import { useEffect, useState } from 'react';
import { lerCor } from './capsulaAlfa';

const ler = (): string | null => (typeof document !== 'undefined' && document.documentElement.hasAttribute('data-capsula') ? lerCor() : null);

export function useCorAcento(): string | null {
  const [cor, setCor] = useState(ler);
  useEffect(() => {
    const f = () => setCor(ler());
    window.addEventListener('reviza-aparencia', f);
    window.addEventListener('storage', f);
    return () => { window.removeEventListener('reviza-aparencia', f); window.removeEventListener('storage', f); };
  }, []);
  return cor;
}
