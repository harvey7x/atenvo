import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { DashV5 } from '@/data/dashboardV5.tipos';
import { fmtDuracaoH, fmtInt, fmtTelefone, rotuloMotivoNe } from '@/data/dashboardV5.formato';
import { addDias } from '@/data/relatorios';

/* ------------------------------------------------------------------
   Destaque da Visão geral (dono 14/12: "recria o nosso dashboard… completamente profissional, seguindo o
   designer e profissionalismo da Lana"). O topo do painel da Allana: à esquerda o cartão grande com o olho,
   a frase do período, o número grande que conta e as barras (só barras — regra do dono); à direita "O que
   chama atenção", tirado dos mesmos números da tela (nada inventado).
   ------------------------------------------------------------------ */

/** o número sobe de 0 até o valor quando aparece (a Allana faz igual) */
export function Conta({ valor, fmt }: { valor: number; fmt?: (n: number) => string }) {
  const [v, setV] = useState(0);
  const de = useRef(0);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setV(valor); return; }
    const ini = performance.now(); const a = de.current; const dur = 900;
    let id = 0;
    const passo = (t: number) => {
      const p = Math.min(1, (t - ini) / dur); const e = 1 - Math.pow(1 - p, 3);
      setV(Math.round(a + (valor - a) * e));
      if (p < 1) id = requestAnimationFrame(passo); else de.current = valor;
    };
    id = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(id);
  }, [valor]);
  return <>{fmt ? fmt(v) : fmtInt(v)}</>;
}

const DIA_CURTO = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export function Destaque({ d, hoje, rotuloPeriodo, umDia }: { d: DashV5; hoje: string; rotuloPeriodo: string; umDia: boolean }) {
  const nav = useNavigate();
  const k = d.kpis;
  const conv = k.entradas ? Math.round((k.ganhos / k.entradas) * 100) : null;

  /* barras: num dia só, as horas (7h–21h); no período, os 7 últimos dias do mapa */
  const barras = useMemo(() => {
    if (umDia) {
      const dia = d.mapa.some((c) => c.dia === hoje) ? hoje : (d.mapa[d.mapa.length - 1]?.dia ?? hoje);
      return Array.from({ length: 15 }, (_, i) => {
        const h = 7 + i;
        const n = d.mapa.filter((c) => c.dia === dia && c.hora === h).reduce((s, c) => s + c.entradas, 0);
        return { chave: `h${h}`, rot: `${h}h`, n, atual: dia === hoje && new Date().getHours() === h };
      });
    }
    return Array.from({ length: 7 }, (_, i) => {
      const dia = addDias(hoje, i - 6);
      const n = d.mapa.filter((c) => c.dia === dia).reduce((s, c) => s + c.entradas, 0);
      return { chave: dia, rot: DIA_CURTO[new Date(`${dia}T12:00:00Z`).getUTCDay()]!, n, atual: dia === hoje };
    });
  }, [d.mapa, hoje, umDia]);
  const teto = Math.max(1, ...barras.map((b) => b.n));

  /* o que chama atenção — só com os números que a tela já tem */
  const conectados = d.canais.filter((c) => c.situacao === 'conectado');
  const melhor = [...conectados].sort((a, b) => b.entradas - a.entradas)[0];
  const maisFecha = [...conectados].filter((c) => c.ganhos > 0).sort((a, b) => b.ganhos - a.ganhos)[0];
  const parados = conectados.filter((c) => c.entradas === 0);
  const motivo = d.ne.motivos[0];
  const itens: { chave: string; tom: string; titulo: string; sub: string; ir?: string }[] = [];
  if (melhor && melhor.entradas > 0) itens.push({ chave: 'melhor', tom: 'acento', titulo: `${melhor.nome} trouxe mais clientes`, sub: `${fmtInt(melhor.entradas)} entradas · ${melhor.numero ? fmtTelefone(melhor.numero) : ''}` });
  if (maisFecha) itens.push({ chave: 'fecha', tom: 'ok', titulo: `${maisFecha.nome} fechou mais`, sub: `${fmtInt(maisFecha.ganhos)} ${maisFecha.ganhos === 1 ? 'fechado' : 'fechados'} no período` });
  if (parados.length) itens.push({ chave: 'parados', tom: 'atencao', titulo: `${parados.length} ${parados.length === 1 ? 'número sem entrada' : 'números sem entrada'}`, sub: parados.slice(0, 3).map((c) => c.nome).join(', '), ir: '/config/whatsapp' });
  if (motivo && motivo.qtd > 0) itens.push({ chave: 'ne', tom: 'erro', titulo: `Maior motivo de não elegível`, sub: `${rotuloMotivoNe(motivo.motivo)} · ${fmtInt(motivo.qtd)} de ${fmtInt(d.ne.total)}`, ir: '/kanban' });
  itens.push({ chave: 'pres', tom: 'neutro', titulo: 'Presenciais', sub: 'Marque quem compareceu e quem faltou', ir: '/presenciais' });

  const frase = k.entradas === 0
    ? <>Nenhum cliente entrou {umDia ? 'hoje' : 'no período'} <span>ainda.</span></>
    : <>{fmtInt(k.entradas)} {k.entradas === 1 ? 'cliente entrou' : 'clientes entraram'}<span> e {fmtInt(k.ganhos)} {k.ganhos === 1 ? 'fechou' : 'fecharam'}.</span></>;

  return (
    <section className="d5-dest">
      <div className="d5-dest-hero">
        <div className="d5-dest-olho"><i aria-hidden />Visão geral · {rotuloPeriodo}</div>
        <h2 className="d5-dest-h">{frase}</h2>
        <div className="d5-dest-baixo">
          <div className="d5-dest-num">
            <b className="num"><Conta valor={k.entradas} /></b>
            <span>Entradas de clientes</span>
            <div className="d5-dest-mini">
              <div><small>Fechados</small><b className="num">{fmtInt(k.ganhos)}</b></div>
              <div><small>Conversão</small><b className="num">{conv == null ? '—' : `${conv}%`}</b></div>
              <div><small>Tempo p/ fechar</small><b className="num">{k.fechMedianaH == null ? '—' : fmtDuracaoH(k.fechMedianaH)}</b></div>
            </div>
          </div>
          <div className="d5-dest-barras" role="img" aria-label={`Entradas ${umDia ? 'por hora' : 'por dia, últimos 7 dias'}`}>
            {barras.map((b, i) => (
              <div key={b.chave} className={b.atual ? 'atual' : ''}>
                <span className="v num">{b.n || ''}</span>
                <i style={{ height: `${Math.max(4, (b.n / teto) * 100)}%`, animationDelay: `${0.15 + i * 0.035}s` }} />
                <small>{b.rot}</small>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="d5-dest-fila">
        <div className="d5-dest-fila-cab">
          <div><h3>O que chama atenção</h3><p>Tirado dos números desta tela</p></div>
          <span className="num">{itens.length}</span>
        </div>
        <ul>
          {itens.map((it, i) => {
            const conteudo = (
              <>
                <span className="idx num">{String(i + 1).padStart(2, '0')}</span>
                <span className={`pt t-${it.tom}`} aria-hidden />
                <span className="tx"><b>{it.titulo}</b><small>{it.sub}</small></span>
                {it.ir && <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>}
              </>
            );
            return (
              <li key={it.chave} style={{ animationDelay: `${0.12 + i * 0.05}s` }}>
                {it.ir ? <button type="button" onClick={() => nav(it.ir!)}>{conteudo}</button> : <div>{conteudo}</div>}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
