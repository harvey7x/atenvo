/* ============================================================================
   FLUXO DO KANBAN — área do painel da Allana (dono 20/12: "no dia, na semana, como é que ficou a questão do Kanban…
   quantas pessoas entraram no Novos, quantas foram passadas para documentação, para qualificação, aonde elas ficaram,
   quanto tempo foi para cada uma delas passar para cada etapa").
   Segue o período escolhido no topo do painel. Dados: kanban_fluxo (src/data/kanbanFluxo.ts).
   ============================================================================ */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { tempoAte } from '@/data/disparoResultados';
import { useFluxoKanban, type EtapaFluxo } from '@/data/kanbanFluxo';
import { diaCurto, fmt, fmtPct, pct } from '@/data/painelAllana';
import { BarrasDia, Cartao, Carregando, Funil, Icone, Seg, Vazio } from './allanaUi';
import { MapaFunil } from './MapaFunilKanban';

const ehNovo = (n: string) => /novo/i.test(n);
const ehQualif = (n: string) => /qualific/i.test(n);
const ehDoc = (n: string) => /document/i.test(n);
const ehFechado = (n: string) => /fechad/i.test(n);
const ehPerdido = (n: string) => /eleg|descart/i.test(n);
const tituloEtapa = (n: string) => n.charAt(0).toUpperCase() + n.slice(1).toLowerCase().replace('reuniao', 'reunião');

function diasEntre(de: string, ate: string): string[] {
  const out: string[] = [];
  const d = new Date(`${de}T12:00:00Z`), fim = new Date(`${ate}T12:00:00Z`);
  while (d <= fim && out.length < 125) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}

const COL = 'minmax(170px, 1.6fr) 90px 80px minmax(110px, 1fr) minmax(110px, 1fr) 90px 110px';

export function FluxoKanban({ de, ate }: { de: string; ate: string }) {
  const nav = useNavigate();
  const q = useFluxoKanban(de, ate);
  const f = q.data;
  const etapas = useMemo(() => (f?.etapas ?? []).filter((e) => e.entraram > 0 || e.agora > 0), [f]);
  const achar = (teste: (n: string) => boolean) => etapas.find((e) => teste(e.nome));
  const novo = achar(ehNovo), qualif = achar(ehQualif), doc = achar(ehDoc), fechado = achar(ehFechado);

  // barras por dia: a etapa escolhida
  const opcoesDia = [novo, qualif, doc, fechado].filter((e): e is EtapaFluxo => !!e);
  const [etapaDia, setEtapaDia] = useState<string>('');
  const sel = opcoesDia.find((e) => e.id === etapaDia) ?? opcoesDia[0];
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const barras = useMemo(() => {
    if (!f || !sel) return [];
    const por = new Map(f.porDia.filter((d) => d.coluna === sel.id).map((d) => [d.dia, d.n]));
    return diasEntre(de, ate).map((d) => ({ chave: d, rotulo: diaCurto(d), valor: por.get(d) ?? 0, cls: d === hoje ? 'al-hoje' : undefined }));
  }, [f, sel, de, ate, hoje]);

  // onde ficaram os cards criados no período
  const coorte = useMemo(() => {
    const m = new Map<string, { nome: string; ordem: number; n: number; tom?: 'bom' | 'ruim' }>();
    for (const c of f?.coorte ?? []) {
      const nome = c.status === 'ganho' ? 'Fechado' : c.status === 'perdido' || c.status === 'cancelado' ? (ehPerdido(c.nome) ? tituloEtapa(c.nome) : 'Perdido') : tituloEtapa(c.nome);
      const ordem = c.status === 'ganho' ? 900 : c.status === 'perdido' || c.status === 'cancelado' ? 950 : c.ordem ?? 800;
      const at = m.get(nome) ?? { nome, ordem, n: 0, tom: c.status === 'ganho' ? 'bom' as const : c.status === 'perdido' || c.status === 'cancelado' ? 'ruim' as const : undefined };
      at.n += c.n; m.set(nome, at);
    }
    return [...m.values()].sort((a, b) => a.ordem - b.ordem);
  }, [f]);

  return (
    <>
      {q.isError && !f ? (
        <Cartao><Vazio icone="alerta" titulo="Não carregou o Kanban" texto={q.error instanceof Error ? q.error.message : ''} /></Cartao>
      ) : !f ? <Carregando blocos={[90, 220]} /> : (
        <>
          <Cartao titulo="Como os clientes andaram no Kanban" dica="Quantos chegaram em cada etapa no período e quanto tempo levaram"
            acao={<button type="button" className="al-btn" onClick={() => nav('/kanban')}><Icone nome="abrir" />Abrir o Kanban</button>}>
            <div className="al-trio">
              {[['Entraram em Novos', novo], ['Foram para qualificação', qualif], ['Foram para documentação', doc]].map(([rot, e]) => {
                const et = e as EtapaFluxo | undefined;
                return (
                  <button key={rot as string} type="button" onClick={() => et && setEtapaDia(et.id)}>
                    <span>{rot as string}</span><b>{fmt(et?.entraram ?? 0)}</b>
                    <small>{et && et !== novo ? `${tempoAte(et.ateChegarMin)} depois de entrar` : `${fmt(f.criados)} cards novos`}</small>
                  </button>
                );
              })}
            </div>
            {fechado && (
              <p className="al-dica" style={{ marginTop: 10 }}>
                {fmt(fechado.entraram)} fecharam no período · {fmtPct(pct(doc?.entraram ?? 0, novo?.entraram ?? 0))} dos que entraram chegaram na documentação
              </p>
            )}
          </Cartao>

          <MapaFunil f={f} />

          <Cartao semPad titulo="Cada etapa" dica="Tempo = mediana: metade dos clientes levou menos que isso">
            <div className="al-tab-rolar" style={{ marginTop: 8 }}>
              <div className="al-tab" role="table" aria-label="Cada etapa do Kanban">
                <div className="al-tl al-tcab" role="row" style={{ gridTemplateColumns: COL }}>
                  <span role="columnheader">Etapa</span><span role="columnheader">Entraram</span><span role="columnheader">Saíram</span>
                  <span role="columnheader">Até chegar</span><span role="columnheader">Ficaram na etapa</span>
                  <span role="columnheader">Estão agora</span><span role="columnheader">Parados +24 h</span>
                </div>
                {etapas.map((e) => (
                  <div key={e.id} className="al-tl" role="row" style={{ gridTemplateColumns: COL }}>
                    <span role="cell" className="al-t-forte" style={{ fontWeight: 550 }}>{tituloEtapa(e.nome)}</span>
                    <span role="cell" className="al-num al-t-forte">{fmt(e.entraram)}</span>
                    <span role="cell" className="al-num">{fmt(e.sairam)}</span>
                    <span role="cell" className="al-num">{ehNovo(e.nome) ? '—' : tempoAte(e.ateChegarMin)}</span>
                    <span role="cell" className="al-num">{tempoAte(e.naEtapaMin)}</span>
                    <span role="cell" className="al-num">{ehFechado(e.nome) || ehPerdido(e.nome) ? '—' : fmt(e.agora)}</span>
                    <span role="cell" className={'al-num' + (e.parados > 0 && !ehFechado(e.nome) && !ehPerdido(e.nome) ? ' al-t-forte' : ' al-t-mudo')}>
                      {ehFechado(e.nome) || ehPerdido(e.nome) ? '—' : fmt(e.parados)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </Cartao>

          <div className="al-grade al-g2">
            <Cartao titulo="Onde ficaram" dica={`Os ${fmt(f.criados)} cards criados no período, onde estão agora`}>
              {coorte.length ? (
                <Funil topo={Math.max(1, ...coorte.map((c) => c.n))} passos={coorte.map((c) => ({ chave: c.nome, rotulo: c.nome, valor: c.n, taxa: fmtPct(pct(c.n, f.criados)), tom: c.tom }))} />
              ) : <Vazio icone="info" texto="Nenhum card novo no período." />}
            </Cartao>
            <Cartao titulo="Por dia" dica="Chegadas na etapa"
              acao={opcoesDia.length > 1 ? <Seg pequeno rotulo="Etapa" valor={sel?.id ?? ''} aoMudar={setEtapaDia} opcoes={opcoesDia.map((e) => ({ valor: e.id, rotulo: ehNovo(e.nome) ? 'Novos' : ehQualif(e.nome) ? 'Qualificação' : ehDoc(e.nome) ? 'Documentação' : 'Fechados' }))} /> : undefined}>
              {sel ? <BarrasDia itens={barras} rotulo={`Chegaram em ${tituloEtapa(sel.nome)} por dia`} /> : <Vazio icone="info" texto="Sem movimento no período." />}
            </Cartao>
          </div>
        </>
      )}
    </>
  );
}
