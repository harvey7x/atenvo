/* HORA DE LIGAR (dono 16/12: "quando a pessoa fica sem ligar… aparece um aviso ali no sistema falando para a pessoa ligar"). Fica no alto
   de qualquer tela, sem voz, só para quem é o dono da ligação, até ele marcar o resultado. Passou de 10 minutos, entra a frase do grupo
   (texto do dono; é só o aviso, nada é enviado ao grupo). "Agora não" some por 10 minutos. Na tela Ligações não aparece: lá já está em destaque.
   18/12 (revisão): a faixa fica no alto do CONTEÚDO (não mais por cima da busca, do saldo e do Recarregar) e o conteúdo
   desce a altura dela enquanto ela aparece (--avl-h no <html>). Regras e botões iguais. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { diaSP, horaSP } from '@/data/agenda';
import { aPartirDoInicio, AVISO_FORTE_MIN, AVISO_GRUPO, foneBR, janelaDoDia, LIGACOES_REAL, linkTel, minutosAte, noExpediente, paraAvisar, useLigacoes, useResultadoLigacao } from '@/data/ligacoes';
import './avisoLigacao.css';

const ADIAR_MS = 10 * 60_000;

export function AvisoLigacao({ oculto }: { oculto: boolean }) {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setAgora(Date.now()), 15_000); return () => window.clearInterval(t); }, []);
  const [ini, fim] = janelaDoDia(diaSP(new Date(agora)));
  const { data } = useLigacoes(ini, fim);
  const marcar = useResultadoLigacao();
  const [adiadas, setAdiadas] = useState<Record<string, number>>({});

  const lista = paraAvisar(aPartirDoInicio(data?.ligacoes ?? []), agora, adiadas);
  const l = lista[0];
  const mostra = !(oculto || !l || /^\/agenda\/?$/.test(pathname) || (LIGACOES_REAL && !noExpediente(agora)));
  const caixa = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!mostra) return;
    const raiz = document.documentElement;
    const palco = document.querySelector<HTMLElement>('.v2 .palco');
    const pos = () => {
      const r = palco?.getBoundingClientRect();
      if (r && r.width) {
        raiz.style.setProperty('--avl-top', `${Math.round(r.top + 6)}px`);
        raiz.style.setProperty('--avl-x', `${Math.round(r.left + r.width / 2)}px`);
        raiz.style.setProperty('--avl-max', `${Math.round(Math.max(280, Math.min(980, r.width - 24)))}px`);
      }
      const el = caixa.current;
      if (el) raiz.style.setProperty('--avl-h', `${Math.ceil(el.getBoundingClientRect().height) + 12}px`);
    };
    pos();
    raiz.setAttribute('data-avl', '');
    const ro = new ResizeObserver(pos);
    if (caixa.current) ro.observe(caixa.current);
    if (palco) ro.observe(palco);
    window.addEventListener('resize', pos);
    return () => {
      ro.disconnect(); window.removeEventListener('resize', pos); raiz.removeAttribute('data-avl');
      for (const k of ['--avl-top', '--avl-x', '--avl-max', '--avl-h']) raiz.style.removeProperty(k);
    };
  }, [mostra]);
  if (!mostra || !l) return null;
  const atraso = -minutosAte(l.quando, agora);
  const forte = atraso >= AVISO_FORTE_MIN;
  const dar = (resultado: 'realizada' | 'nao_atendeu') => marcar.mutate({ origem: l.origem, id: l.id, resultado });
  return (
    <section ref={caixa} className="avl" data-forte={forte || undefined} role="alert" aria-label="Hora de ligar">
      <div className="avl-txt">
        <span>
          <b>{forte ? `Você ainda não ligou para ${l.cliente}` : `Está na hora de ligar para ${l.cliente}`}</b>
          <span className="num">{horaSP(l.quando)}</span>
          {l.telefone && <a className="num" href={linkTel(l.telefone)}>{foneBR(l.telefone)}</a>}
          {lista.length > 1 && <button type="button" onClick={() => nav('/agenda')}>e mais {lista.length - 1} para ligar</button>}
        </span>
        {forte && <em>{AVISO_GRUPO}</em>}
        {marcar.isError && <em>{(marcar.error as Error).message}</em>}
      </div>
      <div className="avl-ac">
        <button type="button" className="ok" disabled={marcar.isPending} onClick={() => dar('realizada')}>Ligação realizada</button>
        <button type="button" disabled={marcar.isPending} onClick={() => dar('nao_atendeu')}>Não atendeu</button>
        <button type="button" className="depois" onClick={() => { setAgora(Date.now()); setAdiadas((a) => ({ ...a, [l.id]: Date.now() + ADIAR_MS })); }}>Agora não</button>
      </div>
    </section>
  );
}
