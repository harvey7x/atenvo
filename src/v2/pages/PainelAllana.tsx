/* ============================================================================
   RESULTADOS DA ALLANA (dono 18/12): "um dashboard da Allana em que a gente consiga ver a conversão dela, quantos clientes
   ela marcou, quantos clientes vieram, quantos clientes ela repassou, quantos clientes ela conseguiu por follow-up…
   de um modo bem completo, que a gente consiga visualizar e ver realmente como ela está se sobressaindo."
   Só leitura: allana_resultados (src/data/painelAllana.ts). Gráficos SEMPRE em barras (regra do dono), como os
   cartões do Painel; títulos de coluna centralizados; palavras simples.
   Cada número conta CLIENTES (o mesmo cliente uma vez no período). As definições ficam no rodapé da tela.
   ============================================================================ */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CardVidro, EstadoErro, Segmentado, Skeleton } from '../components';
import { CartaoMetrica, CartaoMetricaFixo, GradeMetricas, TituloBloco, diaDoBalao, type IconeMetrica, type SeriesPoint } from '../components/CartaoMetrica';
import {
  comparecimento, diaCurto, fmt, fmtPct, hojeSP, intervalo, passosFunil, pct, rotuloPeriodo, somaDias, useResultadosAllana, variacao,
  type ChaveDia, type ChaveTotal, type Escolha, type ResultadosAllana, type Totais,
} from '@/data/painelAllana';
import { usePessoasAllana, type Filtro } from '@/data/allanaCustos';
import { BlocoCusto, ListaPessoas } from './PessoasAllana';
import './painelAllana.css';

const CHAVE_ESCOLHA = 'atenvo-allana-resultados-periodo';
const palavra = (um: string, varios: string) => (v: number) => `${fmt(v)} ${v === 1 ? um : varios}`;

/* ---- a comparação com o período anterior, no pé de cada cartão ---- */
function Comparacao({ atual, anterior, menorMelhor }: { atual: number; anterior: number; menorMelhor?: boolean }) {
  const v = variacao(atual, anterior, menorMelhor);
  return (
    <span className="pa-comp">
      {v.chip && <span className={`rvm-var rvm-t-${v.tom}`}>{v.seta === 'up' ? '↑' : '↓'} {v.chip}</span>}
      <span className="pa-comp-tx">{v.contexto}</span>
    </span>
  );
}

/* ---- o funil em barras deitadas: cada passo dentro do anterior ---- */
function Funil({ r }: { r: ResultadosAllana }) {
  const passos = passosFunil(r.funil);
  const topo = Math.max(1, r.funil.atendidos);
  return (
    <CardVidro sobe atraso={0.08} className="pa-sec">
      <div className="pa-funil" role="table" aria-label="Funil da Allana">
        <div className="pa-funil-l pa-funil-cab" role="row">
          <span role="columnheader">Passo</span><span role="columnheader" aria-hidden /><span role="columnheader">Clientes</span><span role="columnheader">Conversão</span>
        </div>
        {passos.map((p, i) => (
          <div key={p.chave} className="pa-funil-l" role="row">
            <div className="pa-funil-rot" role="rowheader"><span>{p.rotulo}</span><small>{p.sub}</small></div>
            <div className="pa-funil-barra" role="cell" aria-label={`${fmt(p.n)} clientes`}>
              <i className={p.chave === 'fecharam' ? 'fim' : ''} style={{ width: `${Math.max(p.n > 0 ? 1.5 : 0, (p.n / topo) * 100)}%` }} />
            </div>
            <div className="pa-funil-n num" role="cell">{fmt(p.n)}</div>
            <div className="pa-funil-p" role="cell">
              {i === 0 ? <span className="pa-mudo">—</span> : <><b className="num">{fmtPct(p.doAnterior)}</b><small>{p.rotuloBase}</small></>}
            </div>
          </div>
        ))}
      </div>
      <p className="pa-nota">
        De cada 100 clientes que ela atendeu, <b>{fmtPct(pct(r.funil.qualificados, r.funil.atendidos))}</b> ficaram qualificados
        e <b>{fmtPct(pct(r.funil.fecharam, r.funil.atendidos))}</b> fecharam.
      </p>
    </CardVidro>
  );
}

/* ---- barras por dia: um quadro por indicador, cada um na sua escala ---- */
const QUADROS_DIA: { chave: ChaveDia; titulo: string }[] = [
  { chave: 'atendidos', titulo: 'Atendidos' },
  { chave: 'visitas_marcadas', titulo: 'Visitas marcadas' },
  { chave: 'vieram', titulo: 'Vieram à visita' },
  { chave: 'repassados', titulo: 'Repassados à equipe' },
];
function BarrasDia({ r, hoje }: { r: ResultadosAllana; hoje: string }) {
  const n = r.porDia.length;
  const passo = n > 16 ? Math.ceil(n / 8) : 1;   // 30 dias: um rótulo a cada poucos dias
  return (
    <div className="pa-dias">
      {QUADROS_DIA.map((q, qi) => {
        const max = Math.max(0, ...r.porDia.map((d) => d[q.chave]));
        return (
          <CardVidro key={q.chave} sobe atraso={0.06 * qi} className="pa-dia-q">
            <div className="pa-dia-cab"><h3>{q.titulo}</h3><span>maior dia <b className="num">{fmt(max)}</b></span></div>
            <div className={'pa-dia-barras' + (n > 16 ? ' denso' : '')} role="img"
              aria-label={`${q.titulo} por dia: ${r.porDia.map((d) => `${diaCurto(d.dia)} ${d[q.chave]}`).join(', ')}`}>
              {r.porDia.map((d, i) => (
                <div key={d.dia} className={'pa-dia-col' + (d.dia === hoje ? ' hoje' : '')} title={`${diaDoBalao(d.dia, hoje)}: ${fmt(d[q.chave])}`}>
                  <span className="pa-dia-v num">{n <= 16 && d[q.chave] > 0 ? fmt(d[q.chave]) : ''}</span>
                  <i style={{ height: `${d[q.chave] > 0 ? Math.max(3, (d[q.chave] / Math.max(1, max)) * 100) : 0}%` }} />
                  <span className="pa-dia-d">{i % passo === 0 || i === n - 1 ? diaCurto(d.dia).replace(/\/.*/, '') : ''}</span>
                </div>
              ))}
            </div>
          </CardVidro>
        );
      })}
    </div>
  );
}

/* ---- três números grandes lado a lado ---- */
type Abrir = (f: Filtro) => void;
/** o que abre a lista de clientes ao clicar (ou Enter/espaço) */
type PropsClique = { role?: 'button'; tabIndex?: number; className?: string; title?: string; 'aria-label'?: string; onClick?: () => void; onKeyDown?: (e: KeyboardEvent) => void };
function clicavel(abrir: Abrir | undefined, f: Filtro | undefined, rotulo: string): PropsClique {
  if (!abrir || !f) return {};
  return {
    role: 'button', tabIndex: 0, className: 'ac-clicavel', title: `Ver a lista: ${rotulo}`, 'aria-label': `Ver a lista de clientes: ${rotulo}`,
    onClick: () => abrir(f),
    onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(f); } },
  };
}

function Trio({ itens, abrir }: { itens: { rotulo: string; valor: string; sub?: ReactNode; filtro?: Filtro }[]; abrir?: Abrir }) {
  return (
    <dl className="pa-trio">
      {itens.map((x) => {
        const c = clicavel(abrir, x.filtro, x.rotulo);
        return <div key={x.rotulo} {...c}><dt>{x.rotulo}</dt><dd className="num">{x.valor}</dd>{x.sub && <p>{x.sub}</p>}</div>;
      })}
    </dl>
  );
}

/* ---- follow-up e retomadas ---- */
function Recuperacao({ r, abrir }: { r: ResultadosAllana; abrir: Abrir }) {
  const t = r.totais;
  const linhas: [string, string, ChaveTotal, ChaveTotal, ChaveTotal][] = [
    ['Retomadas', 'ela chamou cliente parado (fila de retomada, recuperação por ligação, quem faltou, pós-visita)', 'retomada', 'retomada_respondeu', 'retomada_avancou'],
    ['Follow-up', 'o cliente parou de responder e ela mandou outra mensagem', 'followup', 'followup_respondeu', 'followup_avancou'],
  ];
  return (
    <CardVidro sobe atraso={0.06} className="pa-sec">
      <Trio abrir={abrir} itens={[
        { rotulo: 'Clientes chamados', valor: fmt(t.chamados), sub: <Comparacao atual={t.chamados} anterior={r.totaisAnterior.chamados} />, filtro: 'chamados' },
        { rotulo: 'Responderam', valor: fmt(t.chamados_responderam), sub: <>{fmtPct(pct(t.chamados_responderam, t.chamados))} dos chamados</>, filtro: 'recuperados' },
        { rotulo: 'Avançaram', valor: fmt(t.chamados_avancaram), sub: <>{fmtPct(pct(t.chamados_avancaram, t.chamados))} dos chamados</>, filtro: 'avancaram' },
      ]} />
      <table className="pa-tab">
        <thead><tr><th className="pa-c1">Como ela chamou</th><th>Chamados</th><th>Responderam</th><th>Avançaram</th></tr></thead>
        <tbody>
          {linhas.map(([rot, sub, kc, kr, ka]) => (
            <tr key={rot}>
              <td className="pa-c1"><span>{rot}</span><small>{sub}</small></td>
              <td className="num">{fmt(t[kc])}</td>
              <td><span className="num">{fmt(t[kr])}</span> <small className="pa-mudo">{fmtPct(pct(t[kr], t[kc]))}</small></td>
              <td><span className="num">{fmt(t[ka])}</span> <small className="pa-mudo">{fmtPct(pct(t[ka], t[kc]))}</small></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="pa-nota">
        <b>Respondeu</b> = o cliente escreveu em até 24 h depois da mensagem dela. <b>Avançou</b> = em até 7 dias depois ela repassou o cliente
        com o atendimento feito, marcou visita ou marcou ligação. O mesmo cliente chamado das duas formas conta uma vez no total.
      </p>
    </CardVidro>
  );
}

/* ---- a barra empilhada (vieram / faltaram / sem presença marcada) ---- */
function Empilhada({ partes, rotulo }: { partes: { n: number; cls: string; rotulo: string }[]; rotulo: string }) {
  const total = partes.reduce((s, p) => s + p.n, 0);
  return (
    <div className="pa-emp">
      <div className="pa-emp-barra" role="img" aria-label={`${rotulo}: ${partes.map((p) => `${p.rotulo} ${p.n}`).join(', ')}`}>
        {total === 0 ? <i className="vazio" style={{ width: '100%' }} /> : partes.filter((p) => p.n > 0).map((p) => <i key={p.cls} className={p.cls} style={{ width: `${(p.n / total) * 100}%` }} />)}
      </div>
      <ul className="pa-emp-leg">
        {partes.map((p) => <li key={p.cls}><i className={p.cls} aria-hidden />{p.rotulo} <b className="num">{fmt(p.n)}</b></li>)}
      </ul>
    </div>
  );
}

function Visitas({ r, abrir }: { r: ResultadosAllana; abrir: Abrir }) {
  const t = r.totais;
  return (
    <CardVidro sobe atraso={0.08} className="pa-sec pa-meio">
      <h3 className="pa-sec-tit">Visitas no escritório</h3>
      <Trio abrir={abrir} itens={[
        { rotulo: 'Marcadas', valor: fmt(t.visita_marcada), sub: <Comparacao atual={t.visita_marcada} anterior={r.totaisAnterior.visita_marcada} />, filtro: 'visita' },
        { rotulo: 'Vieram', valor: fmt(t.veio), sub: <Comparacao atual={t.veio} anterior={r.totaisAnterior.veio} />, filtro: 'vieram' },
        { rotulo: 'Comparecimento', valor: fmtPct(comparecimento(t)), sub: 'dos que tiveram a presença marcada' },
      ]} />
      <Empilhada rotulo="Visitas do período" partes={[
        { n: t.veio, cls: 'ok', rotulo: 'Vieram' },
        { n: t.faltou, cls: 'ruim', rotulo: 'Faltaram' },
        { n: t.visita_sem_registro, cls: 'neutro', rotulo: 'Sem presença marcada' },
      ]} />
      <dl className="pa-lista">
        <div><dt>Desmarcaram</dt><dd className="num">{fmt(t.visita_desmarcada)}</dd></div>
        <div><dt>Pedidos de confirmação e lembretes</dt><dd className="num">{fmt(t.lembrete_visita)}</dd></div>
      </dl>
      <p className="pa-nota"><b>Marcadas</b> pelo dia em que ela marcou; <b>vieram</b> e <b>faltaram</b> pelo dia da visita. "Sem presença marcada" = a visita já passou e ninguém marcou se o cliente veio.</p>
    </CardVidro>
  );
}

function Ligacoes({ r, abrir }: { r: ResultadosAllana; abrir: Abrir }) {
  const t = r.totais;
  return (
    <CardVidro sobe atraso={0.1} className="pa-sec pa-meio">
      <h3 className="pa-sec-tit">Ligações</h3>
      <Trio abrir={abrir} itens={[
        { rotulo: 'Marcadas', valor: fmt(t.ligacao_marcada), sub: <Comparacao atual={t.ligacao_marcada} anterior={r.totaisAnterior.ligacao_marcada} />, filtro: 'ligacao' },
        { rotulo: 'Feitas', valor: fmt(t.ligacao_feita), sub: <Comparacao atual={t.ligacao_feita} anterior={r.totaisAnterior.ligacao_feita} />, filtro: 'ligacao_feita' },
        { rotulo: 'Atenderam', valor: fmtPct(pct(t.ligacao_feita, t.ligacao_feita + t.ligacao_nao_atendeu)), sub: 'das ligações com resultado' },
      ]} />
      <Empilhada rotulo="Resultado das ligações" partes={[
        { n: t.ligacao_feita, cls: 'ok', rotulo: 'Feitas' },
        { n: t.ligacao_nao_atendeu, cls: 'ruim', rotulo: 'Não atendeu' },
      ]} />
      <p className="pa-nota"><b>Marcadas</b> pelo dia em que ela combinou com o cliente; <b>feitas</b> e <b>não atendeu</b> pelo dia em que a equipe deu o resultado na tela Ligações.</p>
    </CardVidro>
  );
}

/* ---- como cada número é contado ---- */
const DEFINICOES: [string, string][] = [
  ['Atendidos', 'clientes com quem a Allana falou no período (pelo menos uma mensagem dela).'],
  ['Responderam', 'o cliente escreveu depois da primeira mensagem dela no período.'],
  ['Qualificados', 'ela terminou o trabalho com o cliente: repassou à equipe com o atendimento feito, marcou visita ou marcou ligação.'],
  ['Repassados à equipe', 'ela passou o cliente para um atendente (desde 16/12, só com a documentação completa ou quando o cliente pede uma pessoa). Não entram os que a equipe pegou por conta própria nem as falhas.'],
  ['Visitas marcadas', 'visitas no escritório que ela marcou ou remarcou com o cliente.'],
  ['Vieram / faltaram', 'a presença que a equipe marcou nas visitas que ela marcou, pelo dia da visita.'],
  ['Ligações marcadas', 'ligações que ela combinou com o cliente (dia e hora).'],
  ['Fecharam', 'card em Fechado no período, de cliente que ela repassou, marcou visita ou ligação antes do fechamento.'],
  ['Não elegíveis', 'clientes que ela marcou como "não elegível".'],
  ['Esperando, que ela assumiu', 'clientes que escreveram e estavam sem resposta da equipe; ela assumiu e respondeu.'],
  ['Gasto no período', 'tudo o que saiu do saldo da Allana nos dias do período, pelo extrato dela (conversas com clientes, conferência de qualidade, a Allana respondendo a equipe, avisos falados, montagem e testes). O Atenvo copia o extrato a cada 10 minutos.'],
  ['Custo de cada cliente', 'o que a conversa do cliente gastou do saldo nos dias do período. A soma dos clientes mais o "sem cliente" dá o gasto do período.'],
  ['Custo por resultado', 'o gasto do período inteiro dividido pelo número de clientes com aquele resultado (ex.: custo por visita marcada = gasto ÷ visitas marcadas).'],
  ['Período anterior', 'o mesmo número de dias logo antes do período escolhido. A Allana começou em 15/12.'],
];

/* ---- o seletor do período ---- */
function lerEscolha(): Escolha {
  try { const v = localStorage.getItem(CHAVE_ESCOLHA); return v === 'hoje' || v === '7' || v === '30' || v === 'personalizado' ? v : '7'; } catch { return '7'; }
}

export default function PainelAllana() {
  const hoje = hojeSP();
  const [escolha, setEscolha] = useState<Escolha>(lerEscolha);
  const [pers, setPers] = useState(() => ({ de: somaDias(hoje, -13), ate: hoje }));
  useEffect(() => { try { localStorage.setItem(CHAVE_ESCOLHA, escolha); } catch { /* aba privada */ } }, [escolha]);
  const { de, ate } = intervalo(escolha, hoje, pers);
  const q = useResultadosAllana(de, ate);
  const qp = usePessoasAllana(de, ate);
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const listaRef = useRef<HTMLDivElement>(null);
  const abrir = useCallback((f: Filtro) => {
    setFiltro(f);
    window.requestAnimationFrame(() => { listaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); listaRef.current?.focus({ preventScroll: true }); });
  }, []);
  const r = q.data;   // enquanto troca o período, fica o anterior na tela (os cartões avisam)
  const trocando = q.isFetching && !!q.data && (q.data.periodo.de !== de || q.data.periodo.ate !== ate);

  const serie = (k: ChaveDia): SeriesPoint[] => (r?.porDia ?? []).map((d) => ({ date: d.dia, value: d[k] }));
  const s = useMemo(() => ({
    atendidos: serie('atendidos'), qualificados: serie('qualificados'), repassados: serie('repassados'), fechados: serie('fechados'),
    visitas: serie('visitas_marcadas'), vieram: serie('vieram'), ligacoes: serie('ligacoes_marcadas'), recuperados: serie('recuperados'),
  }), [r]); // eslint-disable-line react-hooks/exhaustive-deps

  const comuns = { formatarData: (d: string) => diaDoBalao(d, hoje), variacao: false as const, tom: 'neutro' as const };
  const rotPeriodo = r ? rotuloPeriodo(r.periodo.de, r.periodo.ate, hoje) : '';
  const rotAnterior = r ? rotuloPeriodo(r.anterior.de, r.anterior.ate, hoje) : '';

  const cartao = (icone: IconeMetrica, titulo: string, data: SeriesPoint[], k: ChaveTotal, un: [string, string], numSub: ReactNode, f: Filtro, menorMelhor = false) => r && (
    <div {...clicavel(abrir, f, titulo)}>
      <CartaoMetrica icone={icone} titulo={titulo} data={data} total={fmt(r.totais[k])} formatar={palavra(un[0], un[1])} {...comuns}
        numSub={numSub} rodape={<Comparacao atual={r.totais[k]} anterior={r.totaisAnterior[k]} menorMelhor={menorMelhor} />} carregando={trocando} />
    </div>
  );
  const fixo = (f: Filtro, titulo: string, el: ReactNode) => <div {...clicavel(abrir, f, titulo)}>{el}</div>;
  const t: Totais | undefined = r?.totais;

  return (
    <div className="pa-pagina" data-painel-allana>
      <div className="ph sobe pa-ph">
        <div>
          <h2>Resultados da Allana</h2>
          <p className="pa-sub">Quem ela atendeu, o que aconteceu com cada cliente e quanto custou. Clique em qualquer número para ver a lista das pessoas.</p>
        </div>
        <div className="acoes">
          <Segmentado<Escolha> rotulo="Período" valor={escolha} aoMudar={setEscolha}
            opcoes={[{ valor: 'hoje', rotulo: 'Hoje' }, { valor: '7', rotulo: '7 dias' }, { valor: '30', rotulo: '30 dias' }, { valor: 'personalizado', rotulo: 'Escolher datas' }]} />
          {escolha === 'personalizado' && (
            <div className="pa-datas">
              <label>De <input className="inp num" type="date" value={pers.de} max={hoje} onChange={(e) => e.target.value && setPers((p) => ({ ...p, de: e.target.value }))} /></label>
              <label>até <input className="inp num" type="date" value={pers.ate} max={hoje} onChange={(e) => e.target.value && setPers((p) => ({ ...p, ate: e.target.value }))} /></label>
            </div>
          )}
        </div>
      </div>

      {q.isError && !r && (
        <CardVidro sobe className="pa-sec"><EstadoErro descricao={q.error instanceof Error ? q.error.message : 'Não foi possível carregar os resultados da Allana.'} aoTentarDeNovo={() => void q.refetch()} /></CardVidro>
      )}
      {!r && !q.isError && (
        <div className="pa-carregando" aria-busy><Skeleton altura={120} raio={14} /><Skeleton altura={120} raio={14} /><Skeleton altura={260} raio={14} /></div>
      )}

      {r && t && (
        <>
          <p className="pa-faixa">
            <b>{rotPeriodo.replace(/^./, (c) => c.toUpperCase())}</b>{r.periodo.dias > 1 ? ` (${r.periodo.dias} dias)` : ''}
            <span aria-hidden> · </span>comparado com {rotAnterior}
            {q.isFetching && <span className="pa-atualizando"> · atualizando…</span>}
          </p>

          <div className="rvm-bloco">
            <GradeMetricas rotulo="Os números principais da Allana">
              {cartao('balao', 'Atendidos', s.atendidos, 'falou', ['cliente', 'clientes'], <><b>{fmtPct(pct(t.respondeu, t.falou))}</b> responderam</>, 'atendidos')}
              {cartao('certo', 'Qualificados', s.qualificados, 'qualificados', ['cliente', 'clientes'], <><b>{fmtPct(pct(t.qualificados, t.falou))}</b> dos atendidos</>, 'qualificados')}
              {cartao('entra', 'Repassados à equipe', s.repassados, 'repassado', ['cliente', 'clientes'], <>{fmt(t.nao_elegivel)} não elegíveis</>, 'repassados')}
              {cartao('trofeu', 'Fecharam', s.fechados, 'fechou', ['fechado', 'fechados'], <><b>{fmtPct(pct(t.fechou, t.qualificados))}</b> dos qualificados</>, 'fechou')}
              {cartao('calendario', 'Visitas marcadas', s.visitas, 'visita_marcada', ['visita', 'visitas'], <>{fmt(t.visita_desmarcada)} desmarcaram</>, 'visita')}
              {cartao('pessoas', 'Vieram à visita', s.vieram, 'veio', ['cliente', 'clientes'], <><b>{fmtPct(comparecimento(t))}</b> compareceram</>, 'vieram')}
              {cartao('telefone', 'Ligações marcadas', s.ligacoes, 'ligacao_marcada', ['ligação', 'ligações'], <>{fmt(t.ligacao_feita)} feitas</>, 'ligacao')}
              {cartao('repete', 'Recuperados', s.recuperados, 'chamados_responderam', ['cliente', 'clientes'], <><b>{fmtPct(pct(t.chamados_responderam, t.chamados))}</b> de {fmt(t.chamados)} chamados</>, 'recuperados')}
            </GradeMetricas>
          </div>

          <TituloBloco titulo="Quanto custou" sub={`Gasto real do saldo da Allana (${rotPeriodo}) e quanto saiu cada resultado. Clique para ver os clientes.`} />
          <BlocoCusto dados={qp.data} totais={t} aoAbrir={abrir} />

          <TituloBloco titulo="Do primeiro contato ao fechamento" sub={`Os clientes que ela atendeu (${rotPeriodo}) e até onde cada um chegou no período.`} />
          <Funil r={r} />

          <TituloBloco titulo="Dia a dia" sub="Cada quadro na sua própria escala. Passe o mouse na barra para ver o dia." />
          {r.periodo.dias > 1
            ? <BarrasDia r={r} hoje={hoje} />
            : <CardVidro sobe className="pa-sec"><p className="pa-vazio">Escolha 7 dias, 30 dias ou outras datas para ver as barras dia a dia.</p></CardVidro>}

          <TituloBloco titulo="Follow-up e retomadas" sub="Quando o cliente para de responder ou ficou parado, ela chama de novo." />
          <Recuperacao r={r} abrir={abrir} />

          <TituloBloco titulo="Visitas e ligações" sub="O que ela marcou e o que aconteceu." />
          <div className="pa-dupla"><Visitas r={r} abrir={abrir} /><Ligacoes r={r} abrir={abrir} /></div>

          <TituloBloco titulo="Outros números" />
          <GradeMetricas rotulo="Outros números" colunas={3}>
            {fixo('nao_elegivel', 'Não elegíveis', <CartaoMetricaFixo icone="fora" titulo="Não elegíveis" valor={fmt(t.nao_elegivel)}
              detalhe={<span>{fmtPct(pct(t.nao_elegivel, t.falou))} dos atendidos</span>} rodape={<Comparacao atual={t.nao_elegivel} anterior={r.totaisAnterior.nao_elegivel} />} />)}
            {fixo('assumiu', 'Esperando, que ela assumiu', <CartaoMetricaFixo icone="relogio" titulo="Esperando, que ela assumiu" valor={fmt(t.assumiu)}
              detalhe={<span>escreveram e estavam sem resposta</span>} rodape={<Comparacao atual={t.assumiu} anterior={r.totaisAnterior.assumiu} />} />)}
            {fixo('falha', 'Repasses por falha', <CartaoMetricaFixo icone="alerta" titulo="Repasses por falha" valor={fmt(t.repasse_falha)}
              detalhe={<span>ela não conseguiu responder</span>} rodape={<Comparacao atual={t.repasse_falha} anterior={r.totaisAnterior.repasse_falha} menorMelhor />} />)}
          </GradeMetricas>

          <TituloBloco titulo="Pessoas que ela atendeu" sub={`Cada cliente do período (${rotPeriodo}): o que aconteceu, com quem está, as mensagens e o custo. Clique no cliente para ler a conversa.`} />
          <ListaPessoas ref={listaRef} q={qp} filtro={filtro} setFiltro={setFiltro} />

          <details className="pa-def">
            <summary>Como cada número é contado</summary>
            <p>Cada número conta <b>clientes</b>: o mesmo cliente aparece uma vez no período, mesmo que tenha falado em dois números.</p>
            <dl>{DEFINICOES.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          </details>
        </>
      )}
    </div>
  );
}
