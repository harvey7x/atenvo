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
const curtoNum = (n: number) => (n >= 1000 ? `${(n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : fmt(n));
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
  const sel = aberta != null ? m.nos[aberta] : null;
  const resumoEtapa = (e: EtapaFluxo, p: (typeof m.por)[number]) =>
    `${nomeBonito(e.nome)}\n${fmt(e.entraram)} entraram · ${fmt(p.av.n)} avançaram · ${fmt(p.vo.n)} voltaram · ${fmt(p.sa.n)} saíram\n${fmt(e.agora)} estão agora · ${fmt(e.parados)} parados há mais de 24 h\nClique para ver o detalhe`;

  return (
    <Cartao titulo="Mapa do funil" dica="Cada etapa do Kanban no período. Clique numa etapa para ver o detalhe"
      acao={<button type="button" className="al-btn" onClick={() => setTodos((v) => !v)}>{todos ? 'Esconder movimentos' : 'Todos os movimentos'}</button>}>
      <div className="fk-resumo">
        <span><i data-tom="acc" />Avançaram <b>{fmt(m.tot.avancou)}</b></span>
        <span><i data-tom="warn" />Voltaram <b>{fmt(m.tot.voltou)}</b></span>
        <span><i data-tom="err" />Saíram do funil <b>{fmt(m.tot.saiu)}</b></span>
      </div>

      <div className="fk-trilha" role="list" aria-label="Etapas do funil">
        {m.nos.map((e, i) => {
          const p = m.por[i], fim = papelDaEtapa(e.nome) === 'fim', prox = m.adj.get(i);
          const base = Math.max(1, e.entraram, p.av.n + p.vo.n + p.sa.n);
          const pc = (n: number) => `${(n / base) * 100}%`;
          return (
            <div key={e.id} className="fk-par" role="listitem">
              <button type="button" className={'fk-q' + (fim ? ' fk-q-fim' : '') + (aberta === i ? ' fk-q-sel' : '')} title={resumoEtapa(e, p)}
                aria-label={`Ver o detalhe de ${nomeBonito(e.nome)}`} aria-pressed={aberta === i} onClick={() => setAberta((a) => (a === i ? null : i))}>
                <span className="fk-q-nome">{nomeQuadro(e.nome)}</span>
                <b className="fk-q-num">{fmt(e.entraram)}</b>
                {!fim && (
                  <span className="fk-q-emp" aria-hidden>
                    {p.av.n > 0 && <i data-tom="acc" style={{ width: pc(p.av.n) }} />}
                    {p.vo.n > 0 && <i data-tom="warn" style={{ width: pc(p.vo.n) }} />}
                    {p.sa.n > 0 && <i data-tom="err" style={{ width: pc(p.sa.n) }} />}
                  </span>
                )}
                <span className="fk-q-pe" data-alerta={!fim && e.parados > 0 || undefined}>
                  {fim ? 'fechados' : e.parados > 0 ? `${curtoNum(e.parados)} parados` : `${curtoNum(e.agora)} na etapa`}
                </span>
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
      <p className="fk-legenda">Número grande = quantos entraram · barra = quantos avançaram, voltaram e saíram · parados = há mais de 24 h na etapa</p>

      {sel && aberta != null && <DetalheEtapa e={sel} p={m.por[aberta]} linhas={m.linhas} aoFechar={() => setAberta(null)} />}

      {todos && (
        <div className="al-tab-rolar fk-movs">
          <div className="al-tab" role="table" aria-label="Movimentos entre etapas">
            <div className="al-tl al-tcab" role="row" style={{ gridTemplateColumns: COL_MOV }}>
              <span role="columnheader">De → para</span><span role="columnheader">Tipo</span><span role="columnheader">Vezes</span><span role="columnheader">Tempo antes de mudar</span>
            </div>
            {m.linhas.map((l) => (
              <div key={`${l.deId}-${l.paraId}`} className="al-tl" role="row" style={{ gridTemplateColumns: COL_MOV }}>
                <span role="cell" className="fk-mov"><span>{l.deId == null ? 'Card novo' : nomeBonito(l.de)}</span><em aria-hidden>→</em><b>{nomeBonito(l.para)}</b></span>
                <span role="cell"><Selo tom={TIPO[l.tipo].tom}>{TIPO[l.tipo].rot}</Selo></span>
                <span role="cell" className="al-num al-t-forte">{fmt(l.n)}</span>
                <span role="cell" className="al-num">{l.tipo === 'entrou' ? '—' : tempoAte(l.minAntes)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Cartao>
  );
}
const COL_MOV = 'minmax(260px, 2.4fr) 150px 90px minmax(150px, 1fr)';

/* Detalhe da etapa clicada: de onde os clientes vieram e para onde foram, em barras deitadas */
type PorEtapa = { av: { n: number }; vo: { n: number }; sa: { n: number }; re: { n: number } };
function DetalheEtapa({ e, p, linhas, aoFechar }: { e: EtapaFluxo; p: PorEtapa; linhas: (MovFluxo & { tipo: TipoMov })[]; aoFechar: () => void }) {
  const vieram = linhas.filter((l) => l.paraId === e.id && l.deId !== e.id);
  const foram = linhas.filter((l) => l.deId === e.id && l.paraId !== e.id);
  const Lado = ({ titulo, itens, nome }: { titulo: string; itens: typeof linhas; nome: (l: MovFluxo) => string }) => {
    const total = itens.reduce((s, l) => s + l.n, 0), topo = Math.max(1, ...itens.map((l) => l.n));
    return (
      <div className="fk-det-lado">
        <div className="fk-det-tit"><span>{titulo}</span><b>{fmt(total)}</b></div>
        {itens.length ? itens.slice(0, 7).map((l) => (
          <div key={`${l.deId}-${l.paraId}`} className="fk-det-lin" title={l.minAntes != null && l.tipo !== 'entrou' ? `ficou ${tempoAte(l.minAntes)} antes de mudar (mediana)` : undefined}>
            <span className="fk-det-nome">{l.deId == null && nome(l) === l.de ? 'Card novo' : nomeBonito(nome(l))}</span>
            <span className="al-hbar"><i style={{ width: `${Math.max(3, (l.n / topo) * 100)}%` }} data-tom={l.tipo === 'saiu' ? 'ruim' : l.tipo === 'avancou' ? 'bom' : l.tipo === 'voltou' ? 'alerta' : undefined} /></span>
            <b className="al-num">{fmt(l.n)}</b>
            <span className="fk-det-tempo">{l.tipo === 'entrou' ? '—' : tempoAte(l.minAntes)}</span>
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
          <p>{e.naEtapaMin != null ? `Os clientes costumam ficar ${tempoAte(e.naEtapaMin)} nesta etapa` : 'No período escolhido'}</p>
        </div>
        <button type="button" className="al-btn" onClick={aoFechar}>Fechar</button>
      </div>
      <div className="fk-det-nums">
        {[['Entraram', e.entraram, ''], ['Avançaram', p.av.n, 'acc'], ['Voltaram', p.vo.n, 'warn'], ['Saíram do funil', p.sa.n, 'err'], ['Reabertos', p.re.n, ''], ['Estão agora', e.agora, ''], ['Parados +24 h', e.parados, 'warn']]
          .map(([rot, n, tom]) => <div key={rot as string} data-tom={(n as number) > 0 && tom ? tom : undefined}><span>{rot}</span><b>{fmt(n as number)}</b></div>)}
      </div>
      <div className="fk-det-grade">
        <Lado titulo="Vieram de" itens={vieram} nome={(l) => l.de} />
        <Lado titulo="Foram para" itens={foram} nome={(l) => l.para} />
      </div>
    </div>
  );
}
