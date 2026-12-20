/* ============================================================================
   MAPA DO FUNIL (dono 20/12: "algo mais completo, mais profissional, até ilustrativo, mostrando etapinhas que voltou,
   retornou"). As etapas do Kanban lado a lado, como caixas; entre elas:
     · seta reta ........ quem passou para a etapa seguinte (quantos e o tempo mediano antes de passar)
     · arco por cima .... quem pulou etapas para frente
     · arco por baixo ... quem VOLTOU para uma etapa anterior (âmbar)
     · embaixo da caixa . quantos saíram do funil dali (não elegível / descartado) e quantos foram reabertos
   Passar o mouse em qualquer seta mostra "de → para · vezes · tempo". Embaixo, a tabela com todos os movimentos.
   Dados: kanban_fluxo.movimentos (src/data/kanbanFluxo.ts).
   ============================================================================ */
import { useMemo, useState } from 'react';
import { tempoAte } from '@/data/disparoResultados';
import type { EtapaFluxo, FluxoKanban, MovFluxo } from '@/data/kanbanFluxo';
import { fmt } from '@/data/painelAllana';
import { Cartao, Selo, Vazio, type TomSelo } from './allanaUi';
import './mapa-funil.css';

type Papel = 'fluxo' | 'fim' | 'saida' | 'lado';
export function papelDaEtapa(nome: string): Papel {
  if (/eleg|descart|perdid/i.test(nome)) return 'saida';
  if (/fechad|ganho/i.test(nome)) return 'fim';
  if (/remarketing|disparo|\bclt\b|representante|crefaz/i.test(nome)) return 'lado';
  return 'fluxo';
}
// a ordem do Kanban nem sempre é a ordem do atendimento (na Reviza "Atendimento IA" fica no fim da tela)
const ordemReal = (e: EtapaFluxo) => (/atendimento ia/i.test(e.nome) ? 0.5 : e.ordem);
const nomeBonito = (n: string) => n.charAt(0).toUpperCase() + n.slice(1).toLowerCase().replace('reuniao', 'reunião');
const curto = (n: string, max = 19) => (n.length > max ? n.slice(0, max - 1).trimEnd() + '…' : n);

export type TipoMov = 'entrou' | 'avancou' | 'voltou' | 'saiu' | 'reabriu' | 'lado';
export function tipoDoMovimento(m: MovFluxo, ordemDe: number | null, ordemPara: number | null, papelDe: Papel | null, papelPara: Papel): TipoMov {
  if (m.deId == null) return 'entrou';
  if (papelPara === 'saida') return 'saiu';
  if (papelDe === 'saida') return 'reabriu';
  if (papelPara === 'lado' || papelDe === 'lado') return 'lado';
  if (papelDe === 'fim') return 'voltou';
  if (papelPara === 'fim') return 'avancou';
  return (ordemPara ?? 0) >= (ordemDe ?? 0) ? 'avancou' : 'voltou';
}
const TIPO: Record<TipoMov, { rot: string; tom: TomSelo }> = {
  entrou: { rot: 'Entrou', tom: 'info' }, avancou: { rot: 'Avançou', tom: 'bom' }, voltou: { rot: 'Voltou', tom: 'alerta' },
  saiu: { rot: 'Saiu do funil', tom: 'ruim' }, reabriu: { rot: 'Reaberto', tom: 'info' }, lado: { rot: 'Outra lista', tom: 'neutro' },
};


type Ligacao = { i: number; j: number; mv: MovFluxo };
const MAX_ARCOS = 6;          // por lado (pulos em cima, voltas embaixo): o resto fica na tabela e no detalhe da etapa

export function MapaFunil({ f }: { f: FluxoKanban }) {
  const [todos, setTodos] = useState(false);
  const [foco, setFoco] = useState<number | null>(null);      // etapa sob o mouse: só os caminhos dela acesos
  const [aberta, setAberta] = useState<number | null>(null);  // etapa clicada: detalhe embaixo do mapa
  const m = useMemo(() => {
    const porId = new Map(f.etapas.map((e) => [e.id, e]));
    const tocadas = new Set(f.movimentos.flatMap((x) => [x.deId, x.paraId]));
    const fluxo = f.etapas.filter((e) => papelDaEtapa(e.nome) === 'fluxo' && (e.entraram > 0 || e.agora > 0 || tocadas.has(e.id)))
      .sort((a, b) => ordemReal(a) - ordemReal(b));
    const fim = f.etapas.filter((e) => papelDaEtapa(e.nome) === 'fim');
    const nos = [...fluxo, ...fim];
    const idx = new Map(nos.map((e, i) => [e.id, i]));
    const ordemDe = (id: string | null) => { if (id && idx.has(id)) return idx.get(id)!; const e = id ? porId.get(id) : undefined; return e ? ordemReal(e) : null; };
    const papelDe = (id: string | null) => { const e = id ? porId.get(id) : undefined; return e ? papelDaEtapa(e.nome) : null; };

    const adj = new Map<number, MovFluxo>();
    const pulos: Ligacao[] = [], voltas: Ligacao[] = [];
    const saiu = new Map<number, number>(), reab = new Map<number, number>();
    const tot = { avancou: 0, voltou: 0, saiu: 0, reabriu: 0, lado: 0, entrou: 0 };
    const linhas: (MovFluxo & { tipo: TipoMov })[] = [];
    for (const mv of f.movimentos) {
      const tipo = tipoDoMovimento(mv, ordemDe(mv.deId), ordemDe(mv.paraId), papelDe(mv.deId), papelDe(mv.paraId) ?? 'fluxo');
      tot[tipo] += mv.n;
      linhas.push({ ...mv, tipo });
      const i = mv.deId ? idx.get(mv.deId) : undefined, j = idx.get(mv.paraId);
      if (tipo === 'saiu' && i != null) saiu.set(i, (saiu.get(i) ?? 0) + mv.n);
      if (tipo === 'reabriu' && j != null) reab.set(j, (reab.get(j) ?? 0) + mv.n);
      if (i == null || j == null || i === j) continue;
      if (j === i + 1 && tipo === 'avancou') adj.set(i, mv);
      else if (j > i) pulos.push({ i, j, mv });
      else voltas.push({ i, j, mv });
    }
    const principais = (l: Ligacao[]) => [...l].sort((a, b) => b.mv.n - a.mv.n).slice(0, MAX_ARCOS);
    const pulosV = principais(pulos), voltasV = principais(voltas);
    const escondidos = pulos.length + voltas.length - pulosV.length - voltasV.length;
    const maxN = Math.max(1, ...[...adj.values()].map((x) => x.n), ...pulosV.map((p) => p.mv.n), ...voltasV.map((p) => p.mv.n));
    return { nos, idx, adj, pulosV, voltasV, escondidos, saiu, reab, tot, linhas: linhas.sort((a, b) => b.n - a.n), maxN };
  }, [f]);

  if (!m.nos.length) return <Cartao titulo="Mapa do funil"><Vazio icone="info" texto="Sem movimento no Kanban neste período." /></Cartao>;

  // ---- geometria: etapas empilhadas; idas para frente em arcos à esquerda, voltas em arcos à direita ----
  const W = 1000, ESQ = 232, DIR = 878, ROW = 60, ALT = 46, TOPO = 10;
  const yc = (i: number) => TOPO + i * ROW + ALT / 2;
  const H = TOPO * 2 + (m.nos.length - 1) * ROW + ALT;
  const esp = (n: number) => 1.3 + 6.5 * Math.sqrt(n / m.maxN);
  const maxEntr = Math.max(1, ...m.nos.map((e) => e.entraram));
  const frente: Ligacao[] = [...[...m.adj.entries()].map(([i, mv]) => ({ i, j: i + 1, mv })), ...m.pulosV];
  // pontas espalhadas no mesmo card, para as linhas não virarem um feixe
  const espalha = (lista: Ligacao[], ponta: 'i' | 'j') => {
    const r = new Map<Ligacao, number>(), grupos = new Map<number, Ligacao[]>();
    for (const l of lista) grupos.set(l[ponta], [...(grupos.get(l[ponta]) ?? []), l]);
    for (const g of grupos.values()) g.sort((a, b) => Math.abs(a.j - a.i) - Math.abs(b.j - b.i)).forEach((l, k) => r.set(l, (k - (g.length - 1) / 2) * 5));
    return r;
  };
  const fSai = espalha(frente, 'i'), fChega = espalha(frente, 'j'), vSai = espalha(m.voltasV, 'i'), vChega = espalha(m.voltasV, 'j');
  const curva = Math.min(1, 170 / (24 + Math.max(1, ...frente.map((l) => l.j - l.i)) * 22));
  const bojo = (s: number) => (24 + s * 22) * curva;
  const aceso = (l: { i: number; j: number }) => foco == null || l.i === foco || l.j === foco;
  const dica = (mv: MovFluxo) => `${nomeBonito(mv.de)} → ${nomeBonito(mv.para)}: ${fmt(mv.n)} ${mv.n === 1 ? 'vez' : 'vezes'}${mv.minAntes != null ? ` · ficou ${tempoAte(mv.minAntes)} antes de mudar (mediana)` : ''}`;
  const lista = todos ? m.linhas : m.linhas.slice(0, 10);
  const sel = aberta != null ? m.nos[aberta] : null;
  const arco = (l: Ligacao, lado: 'e' | 'd') => {
    const x = lado === 'e' ? ESQ - 4 : DIR + 4, s = Math.abs(l.j - l.i);
    const y1 = yc(l.i) + (lado === 'e' ? fSai : vSai).get(l)! , y2 = yc(l.j) + (lado === 'e' ? fChega : vChega).get(l)!;
    const b = lado === 'e' ? -bojo(s) : Math.min(140, 22 + s * 20);
    const cxp = x + b * 1.33, meioY = (y1 + y2) / 2;
    return { d: `M${x} ${y1} C ${cxp} ${y1}, ${cxp} ${y2}, ${x + (lado === 'e' ? -1 : 1)} ${y2}`, lx: x + b, ly: meioY };
  };

  return (
    <>
      <Cartao titulo="Mapa do funil" dica="Cada etapa do Kanban e como os clientes andaram entre elas. Clique numa etapa para ver de onde vieram e para onde foram">
        <div className="fk-resumo">
          <span><i data-tom="acc" />Avançaram <b>{fmt(m.tot.avancou)}</b></span>
          <span><i data-tom="warn" />Voltaram <b>{fmt(m.tot.voltou)}</b></span>
          <span><i data-tom="err" />Saíram do funil <b>{fmt(m.tot.saiu)}</b></span>
          <span><i data-tom="info" />Reabertos <b>{fmt(m.tot.reabriu)}</b></span>
          {m.tot.lado > 0 && <span><i data-tom="mudo" />Outras listas <b>{fmt(m.tot.lado)}</b></span>}
        </div>
        <div className="fk-rolar">
          <svg className="fk-svg" viewBox={`0 0 ${W} ${H}`} style={{ minWidth: 760 }} role="img" aria-label="Mapa do funil: etapas e os movimentos entre elas">
            <defs>
              {(['acc', 'warn'] as const).map((t) => (
                <marker key={t} id={`fk-ponta-${t}`} viewBox="0 0 10 10" refX="8" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto-start-reverse">
                  <path d="M0 1 L10 5 L0 9 z" className={`fk-ponta-${t}`} />
                </marker>
              ))}
            </defs>
            <text x={ESQ - 10} y={8} className="fk-cab-lado" textAnchor="end">avançou</text>
            <text x={DIR + 10} y={8} className="fk-cab-lado">voltou</text>

            {frente.map((l) => {
              const a = arco(l, 'e');
              return (
                <g key={`f${l.i}-${l.j}`} className={'fk-arco ' + (l.j === l.i + 1 ? 'fk-passo' : 'fk-pulo')} data-apagado={!aceso(l) || undefined}>
                  <title>{dica(l.mv)}</title>
                  <path d={a.d} strokeWidth={esp(l.mv.n)} markerEnd="url(#fk-ponta-acc)" />
                  <text x={a.lx - 5} y={a.ly + 4} textAnchor="end" className="fk-rot-arco">{fmt(l.mv.n)}{l.j === l.i + 1 && l.mv.minAntes != null ? <tspan className="fk-rot-tempo"> · {tempoAte(l.mv.minAntes)}</tspan> : null}</text>
                </g>
              );
            })}
            {m.voltasV.map((l) => {
              const a = arco(l, 'd');
              return (
                <g key={`v${l.i}-${l.j}`} className="fk-arco fk-volta" data-apagado={!aceso(l) || undefined}>
                  <title>{dica(l.mv)}</title>
                  <path d={a.d} strokeWidth={esp(l.mv.n)} markerEnd="url(#fk-ponta-warn)" />
                  <text x={a.lx + 5} y={a.ly + 4} className="fk-rot-volta">{fmt(l.mv.n)}</text>
                </g>
              );
            })}

            {m.nos.map((e, i) => {
              const y = TOPO + i * ROW, fim = papelDaEtapa(e.nome) === 'fim';
              const s = m.saiu.get(i) ?? 0, r = m.reab.get(i) ?? 0, larg = DIR - ESQ;
              const bw = 120 * (e.entraram / maxEntr);
              return (
                <g key={e.id} className={'fk-no' + (fim ? ' fk-fim' : '') + (aberta === i ? ' fk-sel' : '')} data-apagado={foco != null && foco !== i || undefined}
                  onMouseEnter={() => setFoco(i)} onMouseLeave={() => setFoco(null)} onClick={() => setAberta((a) => (a === i ? null : i))}
                  role="button" tabIndex={0} aria-label={`Ver o detalhe de ${nomeBonito(e.nome)}`}
                  onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setAberta((a) => (a === i ? null : i)); } }}>
                  <rect x={ESQ} y={y} width={larg} height={ALT} rx={12} />
                  <text x={ESQ + 16} y={y + 28} className="fk-no-nome">{curto(nomeBonito(e.nome), 24)}</text>
                  <text x={ESQ + 236} y={y + 30} className="fk-no-num" textAnchor="end">{fmt(e.entraram)}</text>
                  <rect x={ESQ + 250} y={y + 19} width={120} height={8} rx={4} className="fk-no-trilho" />
                  {bw > 0 && <rect x={ESQ + 250} y={y + 19} width={Math.max(4, bw)} height={8} rx={4} className="fk-no-barra" />}
                  <text x={ESQ + 390} y={y + 21} className="fk-no-pe">
                    {fim ? (e.ateChegarMin != null ? `chegam em ${tempoAte(e.ateChegarMin)}` : 'fechados') : `${fmt(e.agora)} agora`}
                  </text>
                  {!fim && e.parados > 0 && <text x={ESQ + 390} y={y + 36} className="fk-no-pe fk-t-warn">{fmt(e.parados)} parados +24 h</text>}
                  {!fim && e.parados === 0 && e.naEtapaMin != null && <text x={ESQ + 390} y={y + 36} className="fk-no-pe">ficam {tempoAte(e.naEtapaMin)}</text>}
                  {s > 0 && <text x={DIR - 14} y={r > 0 ? y + 21 : y + 28} className="fk-no-saida fk-t-err">{fmt(s)} {s === 1 ? "saiu" : "saíram"}</text>}
                  {r > 0 && <text x={DIR - 14} y={s > 0 ? y + 36 : y + 28} className="fk-no-saida fk-t-info">{fmt(r)} {r === 1 ? "reaberto" : "reabertos"}</text>}
                </g>
              );
            })}
          </svg>
        </div>
        <div className="fk-legenda">
          <span><i className="fk-l-seta" />avançou (número · tempo até mudar)</span>
          <span><i className="fk-l-pulo" />pulou etapas</span>
          <span><i className="fk-l-volta" />voltou para trás</span>
          {m.escondidos > 0 && <span className="fk-l-nota">{fmt(m.escondidos)} {m.escondidos === 1 ? 'caminho menor fica' : 'caminhos menores ficam'} na tabela</span>}
        </div>

        {sel && aberta != null && <DetalheEtapa e={sel} linhas={m.linhas} aoFechar={() => setAberta(null)} />}
      </Cartao>

      <Cartao semPad titulo="Todos os movimentos" dica="De onde para onde os cards foram, quantas vezes, e quanto tempo ficaram antes de mudar (mediana)"
        acao={m.linhas.length > 10 ? <button type="button" className="al-btn" onClick={() => setTodos((v) => !v)}>{todos ? 'Ver menos' : `Ver todos (${m.linhas.length})`}</button> : undefined}>
        <div className="al-tab-rolar" style={{ marginTop: 8 }}>
          <div className="al-tab" role="table" aria-label="Movimentos entre etapas">
            <div className="al-tl al-tcab" role="row" style={{ gridTemplateColumns: COL_MOV }}>
              <span role="columnheader">De → para</span><span role="columnheader">Tipo</span><span role="columnheader">Vezes</span><span role="columnheader">Tempo antes de mudar</span>
            </div>
            {lista.map((l) => (
              <div key={`${l.deId}-${l.paraId}`} className="al-tl" role="row" style={{ gridTemplateColumns: COL_MOV }}>
                <span role="cell" className="fk-mov"><span>{nomeBonito(l.de)}</span><em aria-hidden>→</em><b>{nomeBonito(l.para)}</b></span>
                <span role="cell"><Selo tom={TIPO[l.tipo].tom}>{TIPO[l.tipo].rot}</Selo></span>
                <span role="cell" className="al-num al-t-forte">{fmt(l.n)}</span>
                <span role="cell" className="al-num">{l.tipo === 'entrou' ? '—' : tempoAte(l.minAntes)}</span>
              </div>
            ))}
          </div>
        </div>
      </Cartao>
    </>
  );
}
const COL_MOV = 'minmax(260px, 2.4fr) 150px 90px minmax(150px, 1fr)';

/* Detalhe da etapa clicada: de onde os clientes vieram e para onde foram, em barras deitadas */
function DetalheEtapa({ e, linhas, aoFechar }: { e: EtapaFluxo; linhas: (MovFluxo & { tipo: TipoMov })[]; aoFechar: () => void }) {
  const vieram = linhas.filter((l) => l.paraId === e.id && l.deId !== e.id);
  const foram = linhas.filter((l) => l.deId === e.id && l.paraId !== e.id);
  const Lado = ({ titulo, itens, nome }: { titulo: string; itens: typeof linhas; nome: (l: MovFluxo) => string }) => {
    const total = itens.reduce((s, l) => s + l.n, 0), topo = Math.max(1, ...itens.map((l) => l.n));
    return (
      <div className="fk-det-lado">
        <div className="fk-det-tit"><span>{titulo}</span><b>{fmt(total)}</b></div>
        {itens.length ? itens.slice(0, 7).map((l) => (
          <div key={`${l.deId}-${l.paraId}`} className="fk-det-lin" title={l.minAntes != null && l.tipo !== 'entrou' ? `ficou ${tempoAte(l.minAntes)} antes de mudar (mediana)` : undefined}>
            <span className="fk-det-nome">{nomeBonito(nome(l))}</span>
            <span className="al-hbar"><i style={{ width: `${Math.max(3, (l.n / topo) * 100)}%` }} data-tom={l.tipo === 'saiu' ? 'ruim' : l.tipo === 'avancou' ? 'bom' : l.tipo === 'voltou' ? 'alerta' : undefined} /></span>
            <b className="al-num">{fmt(l.n)}</b>
            <span className="fk-det-tempo">{l.tipo === 'entrou' ? 'novo' : tempoAte(l.minAntes)}</span>
          </div>
        )) : <p className="fk-det-vazio">Nenhum no período.</p>}
      </div>
    );
  };
  return (
    <div className="fk-det" role="region" aria-label={`Detalhe de ${nomeBonito(e.nome)}`}>
      <div className="fk-det-cab">
        <div>
          <h4>{nomeBonito(e.nome)}</h4>
          <p>{fmt(e.entraram)} entraram · {fmt(e.agora)} estão agora{e.parados > 0 ? ` · ${fmt(e.parados)} parados há mais de 24 h` : ''}{e.naEtapaMin != null ? ` · ficam ${tempoAte(e.naEtapaMin)} (mediana)` : ''}</p>
        </div>
        <button type="button" className="al-btn" onClick={aoFechar}>Fechar</button>
      </div>
      <div className="fk-det-grade">
        <Lado titulo="Vieram de" itens={vieram} nome={(l) => l.de} />
        <Lado titulo="Foram para" itens={foram} nome={(l) => l.para} />
      </div>
    </div>
  );
}
