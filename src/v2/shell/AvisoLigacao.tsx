/* HORA DE LIGAR (dono 16/12: "quando a pessoa fica sem ligar… aparece um aviso ali no sistema falando para a pessoa ligar"). Fica no alto
   de qualquer tela, sem voz, só para quem é o dono da ligação, até ele marcar o resultado. Passou de 10 minutos, entra a frase do grupo
   (texto do dono; é só o aviso, nada é enviado ao grupo). "Agora não" some por 10 minutos. Na tela Ligações não aparece: lá já está em destaque.
   18/12 (dono: "melhore o aviso, deixe um pouco mais profissional… mais bonito, atraente"): virou um CARTÃO no desenho da Allana
   (superfície do tema, fio fino, faixa e ícone de telefone em vermelho só na beirada), e mora DENTRO do palco (portal no .palco),
   no alto do conteúdo: a barra lateral, a busca e o saldo ficam por cima/fora dele, então ele nunca cobre nada. Enquanto ele
   aparece, a página desce a altura dele (--avl-h no <html>). Regras e botões iguais. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { diaSP, horaSP } from '@/data/agenda';
import { aPartirDoInicio, AVISO_FORTE_MIN, AVISO_GRUPO, foneBR, janelaDoDia, LIGACOES_REAL, linkTel, minutosAte, noExpediente, paraAvisar, useLigacoes, useResultadoLigacao } from '@/data/ligacoes';
import './avisoLigacao.css';

const ADIAR_MS = 10 * 60_000;

const IcFone = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
    <path d="M5.2 3.5h3.1l1.6 4.1-2.1 1.3a11.6 11.6 0 0 0 5.3 5.3l1.3-2.1 4.1 1.6v3.1a2 2 0 0 1-2.2 2A16.6 16.6 0 0 1 3.2 5.7a2 2 0 0 1 2-2.2z" />
  </svg>
);

/** 12 min · 1 h 05 min */
const tempo = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, '0')} min` : ''}`);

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
  // o palco (a área do conteúdo) é de onde o cartão sai; fica montado enquanto o shell estiver na tela
  const [palco, setPalco] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!mostra) return;
    const p = document.querySelector<HTMLElement>('.v2 .palco');
    if (p !== palco) setPalco(p);
  }, [mostra, pathname, palco]);
  const caixa = useRef<HTMLElement>(null);
  const noAr = mostra && !!palco;
  useLayoutEffect(() => {
    if (!noAr) return;
    const raiz = document.documentElement;
    const medir = () => { const el = caixa.current; if (el) raiz.style.setProperty('--avl-h', `${el.offsetHeight}px`); };   // offsetHeight: em px do CSS (a tela pode estar em escala)
    medir();
    raiz.setAttribute('data-avl', '');
    const ro = new ResizeObserver(medir);
    if (caixa.current) ro.observe(caixa.current);
    return () => { ro.disconnect(); raiz.removeAttribute('data-avl'); raiz.style.removeProperty('--avl-h'); };
  }, [noAr]);
  if (!noAr || !l || !palco) return null;
  const atraso = Math.max(0, -minutosAte(l.quando, agora));
  const forte = atraso >= AVISO_FORTE_MIN;
  const dar = (resultado: 'realizada' | 'nao_atendeu') => marcar.mutate({ origem: l.origem, id: l.id, resultado });
  return createPortal(
    <section ref={caixa} className="avl" data-forte={forte || undefined} role="alert" aria-label="Hora de ligar">
      <div className="avl-cartao">
        <span className="avl-ico" aria-hidden><IcFone /></span>
        <div className="avl-corpo">
          <span className="avl-sobre">{forte ? `Ligação atrasada · ${tempo(atraso)}` : 'Hora de ligar'}</span>
          <h2 className="avl-tit">Ligar agora para <b>{l.cliente}</b></h2>
          <div className="avl-meta">
            <span className="avl-hora"><span>Combinado</span> <b className="num">{horaSP(l.quando)}</b></span>
            {l.telefone && <a className="avl-fone num" href={linkTel(l.telefone)} aria-label={`Ligar para ${foneBR(l.telefone)}`}>{foneBR(l.telefone)}</a>}
            {lista.length > 1 && <button type="button" className="avl-mais" onClick={() => nav('/agenda')}>e mais {lista.length - 1} para ligar</button>}
          </div>
          {forte && <p className="avl-resp">{AVISO_GRUPO}</p>}
          {marcar.isError && <p className="avl-erro">{(marcar.error as Error).message}</p>}
        </div>
        <div className="avl-ac">
          <button type="button" className="avl-bt avl-ok" disabled={marcar.isPending} onClick={() => dar('realizada')}>Ligação realizada</button>
          <button type="button" className="avl-bt" disabled={marcar.isPending} onClick={() => dar('nao_atendeu')}>Não atendeu</button>
          <button type="button" className="avl-bt avl-depois" onClick={() => { setAgora(Date.now()); setAdiadas((a) => ({ ...a, [l.id]: Date.now() + ADIAR_MS })); }}>Agora não</button>
        </div>
      </div>
    </section>,
    palco,
  );
}
