/* ============================================================================
   MAPA DO FUNIL (dono 20/12: "um quadrado do lado do outro… linhas finas… bem explicativo quantos voltou, quantos
   saíram… cada parte do funil"). Cada etapa do Kanban é um quadrado, lado a lado, na ordem do atendimento:
     · entraram (número grande) e, escrito, quantos avançaram, voltaram, saíram do funil, foram reabertos,
       estão agora e estão parados há mais de 24 h. Passar o mouse numa dessas linhas diz para onde foram.
     · entre um quadrado e outro, uma linha fina com quantos passaram direto para a etapa seguinte.
     · clicar no quadrado abre "Vieram de / Foram para", com o tempo de cada caminho.
   Embaixo, a tabela com todos os movimentos. Dados: kanban_fluxo.movimentos (src/data/kanbanFluxo.ts).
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
const nomeBonito = (n: string) => { const t = n.toLowerCase().replace(/reuniao/g, 'reunião').replace(/negociacao/g, 'negociação'); return t.charAt(0).toUpperCase() + t.slice(1); };
// no quadrado o nome precisa caber em duas linhas: "Coleta de documentação" vira "Documentação"
const nomeQuadro = (n: string) => nomeBonito(n.replace(/^coleta de /i, ''));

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



export function MapaFunil({ f }: { f: FluxoKanban }) {
  const [todos, setTodos] = useState(false);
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
    const tot = { avancou: 0, voltou: 0, saiu: 0, reabriu: 0, lado: 0, entrou: 0 };
    const linhas: (MovFluxo & { tipo: TipoMov })[] = [];
    for (const mv of f.movimentos) {
      const tipo = tipoDoMovimento(mv, ordemDe(mv.deId), ordemDe(mv.paraId), papelDe(mv.deId), papelDe(mv.paraId) ?? 'fluxo');
      tot[tipo] += mv.n;
      linhas.push({ ...mv, tipo });
      const i = mv.deId ? idx.get(mv.deId) : undefined, j = idx.get(mv.paraId);
      if (i != null && j === i + 1 && tipo === 'avancou') adj.set(i, mv);
    }
    type Saida = { n: number; para: { nome: string; n: number }[] };
    const vazio = (): Saida => ({ n: 0, para: [] });
    const por = nos.map(() => ({ av: vazio(), vo: vazio(), sa: vazio(), re: vazio() }));
    for (const l of linhas) {
      const i = l.deId ? idx.get(l.deId) : undefined, j = idx.get(l.paraId);
      const somar = (x: Saida, nome: string) => { x.n += l.n; x.para.push({ nome, n: l.n }); };
      if (i != null && l.tipo === 'avancou') somar(por[i].av, l.para);
      if (i != null && l.tipo === 'voltou') somar(por[i].vo, l.para);
      if (i != null && l.tipo === 'saiu') somar(por[i].sa, l.para);
      if (j != null && l.tipo === 'reabriu') somar(por[j].re, l.de);
    }
    for (const p of por) for (const x of Object.values(p)) x.para.sort((a, b) => b.n - a.n);
    return { nos, adj, tot, por, linhas: linhas.sort((a, b) => b.n - a.n) };
  }, [f]);

  if (!m.nos.length) return <Cartao titulo="Mapa do funil"><Vazio icone="info" texto="Sem movimento no Kanban neste período." /></Cartao>;

  const dica = (mv: MovFluxo) => `${nomeBonito(mv.de)} → ${nomeBonito(mv.para)}: ${fmt(mv.n)} ${mv.n === 1 ? 'vez' : 'vezes'}${mv.minAntes != null ? ` · ficou ${tempoAte(mv.minAntes)} antes de mudar (mediana)` : ''}`;
  const lista = todos ? m.linhas : m.linhas.slice(0, 10);
  const sel = aberta != null ? m.nos[aberta] : null;
  const temReab = m.por.some((p) => p.re.n > 0);
  const explica = (rot: string, x: { n: number; para: { nome: string; n: number }[] }, prep = 'para') =>
    x.n ? `${rot} ${fmt(x.n)}:\n` + x.para.map((p) => `  ${prep} ${nomeBonito(p.nome)}: ${fmt(p.n)}`).join('\n') : `${rot}: nenhum`;
  const Linha = ({ rot, n, tom, dica }: { rot: string; n: number; tom?: string; dica?: string }) => (
    <div className="fk-q-lin" data-tom={n > 0 ? tom : undefined} title={dica}><span>{rot}</span><b>{fmt(n)}</b></div>
  );

  return (
    <>
      <Cartao titulo="Mapa do funil" dica="Cada etapa do Kanban, quantos entraram, avançaram, voltaram e saíram. Clique numa etapa para ver de onde vieram e para onde foram">
        <div className="fk-resumo">
          <span><i data-tom="acc" />Avançaram <b>{fmt(m.tot.avancou)}</b></span>
          <span><i data-tom="warn" />Voltaram <b>{fmt(m.tot.voltou)}</b></span>
          <span><i data-tom="err" />Saíram do funil <b>{fmt(m.tot.saiu)}</b></span>
          <span><i data-tom="info" />Reabertos <b>{fmt(m.tot.reabriu)}</b></span>
          {m.tot.lado > 0 && <span><i data-tom="mudo" />Outras listas <b>{fmt(m.tot.lado)}</b></span>}
        </div>

        <div className="fk-trilha" role="list" aria-label="Etapas do funil">
          {m.nos.map((e, i) => {
            const p = m.por[i], fim = papelDaEtapa(e.nome) === 'fim', prox = m.adj.get(i);
            return (
              <div key={e.id} className="fk-par" role="listitem">
                <button type="button" className={'fk-q' + (fim ? ' fk-q-fim' : '') + (aberta === i ? ' fk-q-sel' : '')}
                  aria-label={`Ver o detalhe de ${nomeBonito(e.nome)}`} aria-pressed={aberta === i} onClick={() => setAberta((a) => (a === i ? null : i))}>
                  <span className="fk-q-nome" title={nomeBonito(e.nome)}>{nomeQuadro(e.nome)}</span>
                  <b className="fk-q-num">{fmt(e.entraram)}</b>
                  <small className="fk-q-sub">entraram</small>
                  <div className="fk-q-lista">
                    <Linha rot="Avançou" n={p.av.n} tom="acc" dica={explica('Avançaram', p.av)} />
                    <Linha rot="Voltou" n={p.vo.n} tom="warn" dica={explica('Voltaram', p.vo)} />
                    <Linha rot="Saiu" n={p.sa.n} tom="err" dica={explica('Saíram do funil', p.sa)} />
                    {temReab && <Linha rot="Reaberto" n={p.re.n} tom="info" dica={explica('Reabertos', p.re, 'vindos de')} />}
                    <i className="fk-q-fio" aria-hidden />
                    <Linha rot="Agora" n={e.agora} />
                    <Linha rot="+24 h" n={e.parados} tom="warn" />
                  </div>
                  <span className="fk-q-tempo">{fim ? (e.ateChegarMin != null ? `em ${tempoAte(e.ateChegarMin)}` : '\u00a0') : e.naEtapaMin != null ? `ficam ${tempoAte(e.naEtapaMin)}` : '\u00a0'}</span>
                </button>
                {i < m.nos.length - 1 && (
                  <div className="fk-con" title={prox ? dica(prox) : 'Ninguém passou direto para a etapa seguinte'} data-vazio={!prox || undefined}>
                    <span>{prox ? fmt(prox.n) : ''}</span><i aria-hidden />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="fk-legenda">
          <span><i className="fk-l-seta" />linha entre as etapas = quantos passaram direto para a seguinte</span>
          <span>+24 h = parados há mais de 24 h na etapa · ficam = tempo que costumam ficar · passe o mouse em Avançou, Voltou ou Saiu para ver para onde foram</span>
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
