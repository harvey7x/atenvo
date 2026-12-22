/* ============================================================================
   VISÃO GERAL DA ALLANA (dono 18/12: "um dashboard da Allana em que a gente consiga ver a conversão dela, quantos
   clientes ela marcou, quantos vieram, quantos repassou, quantos conseguiu por follow-up…"; e depois: "preciso de
   algo melhor, mais organizado, design bonito, funcional e inteligente… seguir o mesmo design da Allana").
   No visual do painel da Allana (allanaUi.tsx + allana-ui.css): o cartão de cima com o período, a frase do período e
   as barras por dia; seis números principais com variação; o funil em barras; o que pede atenção (frases calculadas
   dos números); visitas, ligações, follow-up e custos. Cada número abre a lista real das pessoas (tela Pessoas, mesmo período).
   Só leitura: allana_resultados, allana_custo_periodo, allana_gastos. Só admin/supervisor (a rota e as funções já barram).
   Revisão 18/12: sem comparação quando a Allana ainda não existia no período anterior; o anterior vai até a mesma hora;
   o gasto compara só dias inteiros e sem verde/vermelho; visitas e funil no mesmo grupo; ligações que passaram da hora.
   ============================================================================ */
import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  comparecimento, diaCurto, fmt, fmtPct, passosFunil, pct, rotuloPeriodo, somaDias, useResultadosAllana,
  type ChaveDia, type ResultadosAllana,
} from '@/data/painelAllana';
import { brl, brlFino, custoPorResultado, haQuanto, prever, useCustoPeriodoAllana, useGastosAllana, type Filtro, type Gastos } from '@/data/allanaCustos';
import { frasePrincipal, lerNumeros, type Leitura } from '@/data/leituraAllana';
import { guardarInicioAllana, OPCOES_PERIODO, usePeriodoAllana } from '../lib/periodoAllana';
import {
  Atualizando, BarrasDia, Cartao, Carregando, Delta, Empilhada, Erro, Funil, Icone, Kpi, Secao, Seg, Selo, Vazio,
} from './allanaUi';
import { ResumoDisparos } from './DisparosAllana';
import { FluxoKanban } from './FluxoKanbanAllana';
import { useOrg } from '@/context/OrgContext';
import { useParadosCredito, type ParadoCredito } from '@/data/allanaDia';

/* ---------------------------------------------------------------- contas da tela */
/** o gasto dos dias de `de` a `ate` pelo extrato; null quando o intervalo começa antes da série (antes da Allana ou além
 *  dos 90 dias): um "R$ 0" ali seria um número que não existe */
const somaGasto = (g: Gastos | undefined, de: string, ate: string): number | null => {
  if (!g || !g.dias.length || !de || ate < de) return null;
  if (de < g.dias[0].dia) return null;
  const dias = g.dias.filter((d) => d.dia >= de && d.dia <= ate);
  return dias.length ? dias.reduce((s, d) => s + d.total, 0) : null;
};
const horaCurta = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
const rotuloIr = (rota: string) => (rota === '/allana/previsao' ? 'Abrir a previsão' : rota === '/presenciais' ? 'Abrir Presenciais' : rota === '/agenda' ? 'Abrir Ligações' : 'Abrir');
const quandoHoje = (hoje: string) => new Date(`${hoje}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', timeZone: 'UTC' });

type Indicador = ChaveDia | 'gasto';
const INDICADORES: { valor: Indicador; rotulo: string; titulo: string }[] = [
  { valor: 'atendidos', rotulo: 'Atendidos', titulo: 'Clientes atendidos' },
  { valor: 'qualificados', rotulo: 'Qualificados', titulo: 'Qualificados' },
  { valor: 'visitas_marcadas', rotulo: 'Visitas', titulo: 'Visitas marcadas' },
  { valor: 'fechados', rotulo: 'Fechados', titulo: 'Fechamentos' },
  { valor: 'gasto', rotulo: 'Gasto', titulo: 'Gasto do saldo' },
];
const TOTAL_DO_INDICADOR: Record<ChaveDia, keyof ResultadosAllana['totais']> = {
  atendidos: 'falou', qualificados: 'qualificados', repassados: 'repassado', visitas_marcadas: 'visita_marcada', vieram: 'veio', faltaram: 'faltou',
  ligacoes_marcadas: 'ligacao_marcada', fechados: 'fechou', chamados: 'chamados', recuperados: 'chamados_responderam',
};

/* ---------------------------------------------------------------- a leitura automática */
function LeituraLista({ itens, abrir, ir }: { itens: Leitura[]; abrir: (f: Filtro) => void; ir: (rota: string) => void }) {
  if (!itens.length) return <Vazio icone="info" titulo="Nada a apontar" texto="Quando os números do período mostrarem algo importante, aparece aqui." />;
  return (
    <div className="al-leitura">
      {itens.map((x, i) => {
        const acao = x.ir ? () => ir(x.ir!) : x.filtro ? () => abrir(x.filtro!) : undefined;
        const corpo = (
          <>
            <span className="al-lei-n">{String(i + 1).padStart(2, '0')}</span>
            <span className="al-lei-ic"><Icone nome={x.icone} /></span>
            <span className="al-lei-tx"><b>{x.titulo}</b><span>{x.texto}</span></span>
            {acao ? <span className="al-lei-ir"><Icone nome="seta" /></span> : <span />}
          </>
        );
        return acao
          ? <button key={x.chave} type="button" className="al-lei" data-tom={x.tom} onClick={acao} title={x.ir ? rotuloIr(x.ir) : 'Ver as pessoas'}>{corpo}</button>
          : <div key={x.chave} className="al-lei" data-tom={x.tom}>{corpo}</div>;
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- como cada número é contado */
const definicoes = (inicio: string): [string, string][] => [
  ['Atendidos', 'clientes com quem a Allana falou no período (pelo menos uma mensagem dela).'],
  ['Responderam', 'o cliente escreveu depois da primeira mensagem dela no período.'],
  ['Qualificados', 'ela terminou o trabalho com o cliente: repassou à equipe com o atendimento feito, marcou visita ou marcou ligação.'],
  ['Pararam de responder', 'responderam, não ficaram qualificados, não são não elegíveis e estão sem nenhuma mensagem há mais de 24 h.'],
  ['Repassados à equipe', 'ela passou o cliente para um atendente (desde 16/12, só com a documentação completa ou quando o cliente pede uma pessoa). Não entram os que a equipe pegou por conta própria nem as falhas.'],
  ['Visitas marcadas', 'visitas no escritório que ela marcou ou remarcou com o cliente, pelo dia em que marcou.'],
  ['Vieram / faltaram', 'a presença que a equipe marcou nas visitas que ela marcou, pelo dia da visita. Visita sem presença marcada só conta 2 h depois da hora.'],
  ['Vieram (no funil)', 'das visitas marcadas no período, as que já aconteceram e o cliente veio. As que ainda vão acontecer ficam fora da conta.'],
  ['Ligações marcadas', 'ligações que ela combinou com o cliente, pelo dia em que ela marcou.'],
  ['Passaram da hora', 'ligações em que a hora combinada passou há mais de 30 minutos e ninguém marcou o resultado.'],
  ['Fecharam', 'card em Fechado no período, de cliente que ela repassou, marcou visita ou ligação antes do fechamento (mesmo que tenha sido atendido por ela antes do período).'],
  ['Chamados de novo', 'clientes parados que ela chamou (retomada, recuperação por ligação, quem faltou, pós-visita) ou que pararam de responder e ela mandou outra mensagem (follow-up). Respondeu = escreveu em até 24 h; avançou = em até 7 dias foi repassado, marcou visita ou ligação. As porcentagens contam só quem já teve esse prazo inteiro.'],
  ['Gasto no período', 'tudo o que saiu do saldo da Allana nos dias do período, pelo extrato dela. O Atenvo copia o extrato a cada 10 minutos. A variação do gasto compara só dias inteiros.'],
  ['Custo por resultado', 'o gasto do período inteiro dividido pelo número de clientes com aquele resultado (ex.: custo por fechamento = gasto ÷ fechamentos).'],
  ['O que pede atenção', 'frases calculadas na hora com os números da tela: quem parou de responder, faltas, visitas sem presença, ligações que passaram da hora, o melhor dia, o custo por fechamento e o saldo.'],
  ['Período anterior', `o mesmo número de dias logo antes do período escolhido; quando o período inclui hoje, o anterior vai só até a mesma hora. Se a Allana ainda não existia nele, não há comparação.${inicio ? ` A Allana começou em ${diaCurto(inicio)}.` : ''}`],
];

const COL_PAR = 'minmax(170px, 1.6fr) minmax(110px, 1fr) 120px 130px minmax(120px, 1fr) 110px';
const quandoParou = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
/** (22/12) quem ficou esperando porque o crédito da Allana acabou: só aparece quando tem alguém */
function ParadosCredito({ lista, abrir }: { lista: ParadoCredito[]; abrir: (id: string) => void }) {
  return (
    <Cartao semPad titulo={`Parados por falta de crédito (${fmt(lista.length)})`} dica="O crédito da Allana acabou e estes clientes ficaram sem resposta. Ela volta sozinha depois da recarga; quem tem visita ou ligação hoje, vale chamar antes.">
      <div className="al-tab-rolar" style={{ marginTop: 8 }}>
        <div className="al-tab" role="table" aria-label="Parados por falta de crédito">
          <div className="al-tl al-tcab" role="row" style={{ gridTemplateColumns: COL_PAR }}>
            <span role="columnheader">Cliente</span><span role="columnheader">Atendente</span><span role="columnheader">Parado desde</span>
            <span role="columnheader">Recebeu o aviso</span><span role="columnheader">Combinado hoje</span><span role="columnheader">Conversa</span>
          </div>
          {lista.map((p) => (
            <div key={p.conversa_id} className="al-tl" role="row" style={{ gridTemplateColumns: COL_PAR }}>
              <span role="cell" className="al-t-forte">{p.cliente}</span>
              <span role="cell" className="al-t-mudo">{p.atendente ?? 'Sem atendente'}</span>
              <span role="cell" className="al-num">{quandoParou(p.parado_desde)}</span>
              <span role="cell">{p.avisado ? <Selo tom="info">Sim</Selo> : <Selo tom="alerta">Não</Selo>}</span>
              <span role="cell">{p.combinado_hoje ? <Selo tom="ruim">{p.combinado_hoje}</Selo> : <span className="al-t-mudo">—</span>}</span>
              <span role="cell"><button type="button" className="al-btn" onClick={() => abrir(p.conversa_id)}>Abrir</button></span>
            </div>
          ))}
        </div>
      </div>
    </Cartao>
  );
}

export default function PainelAllana() {
  const nav = useNavigate();
  const parados = useParadosCredito(useOrg().currentOrg?.id).data ?? [];
  const per = usePeriodoAllana();
  const q = useResultadosAllana(per.de, per.ate);
  const qc = useCustoPeriodoAllana(per.de, per.ate);
  const qg = useGastosAllana();
  const [ind, setInd] = useState<Indicador>('atendidos');
  const abrir = (f: Filtro) => nav(`/allana/pessoas?filtro=${f}`);

  const r = q.data;   // enquanto troca o período, fica o anterior na tela
  const g = qg.data;
  const trocando = q.isFetching && !!r && (r.periodo.de !== per.de || r.periodo.ate !== per.ate);
  useEffect(() => { if (r?.inicio) guardarInicioAllana(r.inicio); }, [r?.inicio]);

  const custoOk = qc.data && qc.data.de === r?.periodo.de && qc.data.ate === r?.periodo.ate ? qc.data : null;
  const custoAtual = custoOk ? custoOk.total : somaGasto(g, r?.periodo.de ?? '', r?.periodo.ate ?? '');
  const custoAnterior = r ? somaGasto(g, r.anterior.de, r.anterior.ate) : null;
  // o gasto só existe por dia: quando o período inclui hoje (que ainda corre), compara só os dias inteiros dos dois lados
  const incluiHoje = !!r && r.periodo.ate >= per.hoje;
  const gastoCmp = !r ? null
    : !incluiHoje ? { atual: custoAtual, anterior: custoAnterior }
      : r.periodo.dias > 1 ? { atual: somaGasto(g, r.periodo.de, somaDias(r.periodo.ate, -1)), anterior: somaGasto(g, r.anterior.de, somaDias(r.anterior.ate, -1)) }
        : null;
  const previsao = useMemo(() => (g ? prever(g, g.saldo) : null), [g]);
  const leitura = useMemo(() => (r ? lerNumeros({ r, custo: { atual: custoAtual, anterior: custoAnterior, comparavel: !incluiHoje }, previsao }) : []), [r, custoAtual, custoAnterior, incluiHoje, previsao]);

  if (q.isError && !r) return <div className="al-pagina"><Erro texto={q.error instanceof Error ? q.error.message : 'Não foi possível carregar os resultados da Allana.'} aoTentar={() => void q.refetch()} /></div>;
  if (!r) return <Carregando blocos={[340, 150, 300]} />;

  const t = r.totais;
  const ta = r.totaisAnterior;
  const rotPeriodo = rotuloPeriodo(r.periodo.de, r.periodo.ate, per.hoje);
  const rotAnterior = rotuloPeriodo(r.anterior.de, r.anterior.ate, per.hoje);
  // a Allana ainda não existia no período anterior: nenhuma seta, nenhuma porcentagem
  const semAnt = r.anterior.completo ? undefined : `sem comparação: a Allana começou em ${r.inicio ? diaCurto(r.inicio) : '15/dez'}`;
  const D = (p: ComponentProps<typeof Delta>) => <Delta {...p} sem={p.sem ?? semAnt} />;
  const semGasto = semAnt ?? (gastoCmp == null ? 'o gasto de hoje ainda está correndo' : gastoCmp.atual == null || gastoCmp.anterior == null ? 'sem comparação' : undefined);
  const DeltaGasto = () => <D atual={gastoCmp?.atual ?? 0} anterior={gastoCmp?.anterior ?? 0} neutro sem={semGasto} />;
  const frase = frasePrincipal(r, custoAtual);
  const serie = (k: ChaveDia) => r.porDia.map((d) => d[k]);
  const porFech = custoAtual != null && t.fechou > 0 ? custoAtual / t.fechou : null;
  const podeCompararCusto = !semAnt && !incluiHoje;
  const porFechAnt = podeCompararCusto && custoAnterior != null && custoAnterior > 0 && ta.fechou > 0 ? custoAnterior / ta.fechou : null;
  const comparado = semAnt ? 'sem comparação com antes (a Allana ainda não existia)'
    : `comparado com ${rotAnterior}${r.anterior.corte ? ` até as ${r.anterior.corte}` : ''}`;

  // o gráfico do cartão de cima
  const indAtual = INDICADORES.find((x) => x.valor === ind)!;
  const itensGrafico = r.porDia.map((d) => {
    const v = ind === 'gasto' ? (g?.dias.find((x) => x.dia === d.dia)?.total ?? 0) : d[ind];
    const fmtV = ind === 'gasto' ? brl(v) : fmt(v);
    return { chave: d.dia, valor: v, rotulo: diaCurto(d.dia), dica: `${diaCurto(d.dia)}${d.dia === per.hoje ? ' (hoje)' : ''}: ${fmtV}`, cls: d.dia === per.hoje ? 'al-hoje' : undefined };
  });
  const totalInd = ind === 'gasto' ? (custoAtual ?? 0) : t[TOTAL_DO_INDICADOR[ind]];
  const totalIndAnt = ind === 'gasto' ? 0 : ta[TOTAL_DO_INDICADOR[ind]];

  const funil = passosFunil(r.funil);
  const filtroFunil: Record<string, Filtro> = { atendidos: 'atendidos', responderam: 'responderam', qualificados: 'qualificados', visitaMarcada: 'visita', vieram: 'vieram', fecharam: 'fechou' };
  const comp = comparecimento(t);
  const visitasPassaram = t.veio + t.faltou + t.visita_sem_registro;
  const visitasAinda = Math.max(0, r.funil.visitaMarcada - r.funil.visitaPassou);
  const atendeu = pct(t.ligacao_feita, t.ligacao_feita + t.ligacao_nao_atendeu);
  const resultados = custoAtual != null ? custoPorResultado(custoAtual, t) : [];
  const pessoasComCusto = custoOk?.clientesComCusto ?? 0;
  const semCliente = custoOk ? custoOk.outros.reduce((s, o) => s + o.valor, 0) + custoOk.conversaSemCliente : null;
  const pedeAcao = leitura.filter((x) => x.tom === 'alerta' || x.tom === 'ruim').length;
  const taxaPrazo = (resp: number, base: number) => (base > 0 ? `${fmtPct(pct(resp, base))} dos chamados com prazo encerrado` : 'prazo ainda correndo');

  const campoData = (k: 'de' | 'ate', rot: string) => (
    <label>{rot} <input className="al-campo al-num" type="date" value={per.pers[k]} min={r.inicio || per.inicio} max={per.hoje}
      onChange={(e) => { const v = e.target.value; if (v) per.setPers((p) => ({ ...p, [k]: v })); }} /></label>
  );

  return (
    <div className={'al-pagina' + (trocando ? ' al-carregando-tudo' : '')} data-painel-allana>
      {/* ---- o cartão de cima: período, a frase e as barras ---- */}
      <Cartao hero aria-label="Resultados da Allana">
        <div className="al-hero-topo">
          <span className="al-sobrelinha"><i />{quandoHoje(per.hoje)} · resultados da Allana</span>
          <div className="al-cab-acoes">
            {per.escolha === 'personalizado' && (
              <div className="al-datas">
                {campoData('de', 'De')}{campoData('ate', 'até')}
                {per.cortado && <span className="al-dica">mostrando no máximo 93 dias</span>}
              </div>
            )}
            <Seg rotulo="Período" valor={per.escolha} aoMudar={per.setEscolha} opcoes={OPCOES_PERIODO} />
          </div>
        </div>
        <h1 className="al-hero-h">{frase.forte} {frase.fraca && <span>{frase.fraca}</span>}</h1>
        <div className="al-hero-acoes">
          <button type="button" className="al-btn al-pri" onClick={() => nav('/allana/pessoas')}><Icone nome="pessoas" />Ver as pessoas</button>
          <button type="button" className="al-btn" onClick={() => nav('/allana/saldo')}><Icone nome="carteira" />Saldo e consumo</button>
          <span className="al-dica">{rotPeriodo.replace(/^./, (c) => c.toUpperCase())}{r.periodo.dias > 1 ? ` (${r.periodo.dias} dias)` : ''} · {comparado}</span>
          <Atualizando ativo={q.isFetching} />
          {q.isError && (
            <span className="al-nao-atualizou" role="status"><Icone nome="alerta" tamanho={13} />não atualizou · dados de {horaCurta(r.geradoEm)} · <button type="button" onClick={() => void q.refetch()}>tentar de novo</button></span>
          )}
        </div>
        <div className="al-hero-grafico">
          <div className="al-hero-stat">
            <div className="al-hero-num al-num">{ind === 'gasto' ? brl(totalInd) : fmt(totalInd)}</div>
            <div className="al-col">
              <span className="al-dica">{indAtual.titulo} · {rotPeriodo}</span>
              {ind === 'gasto' ? <DeltaGasto /> : <D atual={totalInd} anterior={totalIndAnt} />}
            </div>
            <span className="al-grow" />
            <Seg pequeno rotulo="O que mostrar nas barras" valor={ind} aoMudar={setInd} opcoes={INDICADORES.map(({ valor, rotulo }) => ({ valor, rotulo }))} />
          </div>
          {r.periodo.dias > 1
            ? <BarrasDia rotulo={`${indAtual.titulo} por dia`} itens={itensGrafico} altura={190} formatar={ind === 'gasto' ? (n) => brl(n).replace('R$', '').trim() : fmt} />
            : <Vazio icone="calendario" texto="Escolha 7 dias, 30 dias ou outras datas para ver as barras dia a dia." />}
        </div>
      </Cartao>

      {parados.length > 0 && <ParadosCredito lista={parados} abrir={(id) => nav(`/whatsapp?conversa=${encodeURIComponent(id)}`)} />}

      {/* ---- os números principais ---- */}
      <div className="al-grade al-g3">
        <Kpi icone="conversa" rotulo="Atendidos" valor={fmt(t.falou)} serie={serie('atendidos')} aoClicar={() => abrir('atendidos')}
          sub={<><b>{fmtPct(pct(t.respondeu, t.falou))}</b> responderam</>} pe={<D atual={t.falou} anterior={ta.falou} />} />
        <Kpi icone="calendario" rotulo="Visitas marcadas" valor={fmt(t.visita_marcada)} serie={serie('visitas_marcadas')} aoClicar={() => abrir('visita')}
          sub={visitasPassaram > 0
            ? <>vieram <b>{fmt(t.veio)}</b> de {fmt(visitasPassaram)} que já aconteceram · {fmtPct(comp)} de comparecimento</>
            : 'nenhuma visita aconteceu ainda no período'}
          pe={<D atual={t.visita_marcada} anterior={ta.visita_marcada} />} />
        <Kpi icone="repassa" rotulo="Repassados à equipe" valor={fmt(t.repassado)} serie={serie('repassados')} aoClicar={() => abrir('repassados')}
          sub={<>{fmt(t.qualificados)} qualificados · {fmt(t.nao_elegivel)} não elegíveis</>} pe={<D atual={t.repassado} anterior={ta.repassado} />} />
        <Kpi icone="trofeu" rotulo="Fechados" valor={fmt(t.fechou)} serie={serie('fechados')} aoClicar={() => abrir('fechou')}
          sub={t.fechou > 0 ? <><b>{fmt(r.funil.fecharam)}</b> {r.funil.fecharam === 1 ? 'foi atendido' : 'foram atendidos'} por ela neste período</> : 'nenhum fechamento no período'}
          pe={<D atual={t.fechou} anterior={ta.fechou} />} />
        <Kpi icone="moedas" rotulo="Custo total" valor={custoAtual == null ? '—' : brl(custoAtual)} serie={g ? itensGastoSerie(g, r) : undefined} aoClicar={() => nav('/allana/saldo')}
          sub={custoAtual != null && t.falou > 0 ? <><b>{brlFino(custoAtual / t.falou)}</b> por cliente atendido</> : 'o que saiu do saldo'}
          pe={custoAtual != null ? <DeltaGasto /> : undefined} />
        <Kpi icone="alvo" rotulo="Custo por fechamento" valor={porFech == null ? '—' : brlFino(porFech)} aoClicar={() => abrir('fechou')}
          sub={porFech == null ? 'ainda sem fechamento no período' : <>{fmt(t.fechou)} {t.fechou === 1 ? 'fechamento' : 'fechamentos'} no período</>}
          pe={porFech != null && porFechAnt != null ? <Delta atual={porFech} anterior={porFechAnt} menorMelhor />
            : <span className="al-delta">{semAnt ?? (incluiHoje ? 'compara quando o dia fechar' : 'sem comparação')}</span>} />
      </div>

      {/* ---- funil + o que pede atenção ---- */}
      <div className="al-grade al-g-60">
        <Cartao titulo="Do primeiro contato ao fechamento" dica={`Clientes atendidos ${rotPeriodo === 'hoje' ? 'hoje' : `de ${rotPeriodo}`} e até onde cada um chegou`}
          rodape={<>
            De cada 100 clientes que ela atendeu, <b>{pct(r.funil.qualificados, r.funil.atendidos) ?? 0}</b> ficaram qualificados e <b>{pct(r.funil.fecharam, r.funil.atendidos) ?? 0}</b> fecharam.
            {visitasAinda > 0 && <> {fmt(visitasAinda)} {visitasAinda === 1 ? 'visita ainda vai acontecer' : 'visitas ainda vão acontecer'}.</>}
            {t.fechou !== r.funil.fecharam && <> Fechados no período: {fmt(t.fechou)} (inclui clientes que ela atendeu antes); destes, {fmt(r.funil.fecharam)} foram atendidos neste período.</>}
            {' '}Clique num passo para ver as pessoas.
          </>}>
          <Funil passos={funil.map((p, i) => ({
            chave: p.chave, rotulo: p.rotulo, sub: p.sub, valor: p.n,
            taxa: i === 0 ? null : p.chave === 'vieram'
              ? `${fmtPct(p.doAnterior)} das ${fmt(r.funil.visitaPassou)} que já aconteceram`
              : `${fmtPct(p.doAnterior)} ${p.rotuloBase === 'dos qualificados' || p.chave === 'visitaMarcada' ? 'dos qualificados' : 'da etapa anterior'}`,
            tom: p.chave === 'fecharam' ? 'bom' as const : undefined,
            aoClicar: () => abrir(filtroFunil[p.chave]),
          }))} />
        </Cartao>
        <Cartao titulo="O que os números dizem" dica="O que pede atenção no período"
          acao={pedeAcao > 0 ? <span className="al-hero-num al-num" style={{ fontSize: 24 }} title="Itens que pedem ação">{pedeAcao}</span> : undefined}>
          <LeituraLista itens={leitura} abrir={abrir} ir={(rota) => nav(rota)} />
        </Cartao>
      </div>

      {/* ---- visitas, ligações e follow-up ---- */}
      <Secao titulo="Visitas, ligações e follow-up" lado="o que ela marcou e o que aconteceu" />
      <div className="al-grade al-g3">
        <Cartao titulo="Visitas no escritório" dica="Marcadas pelo dia em que ela marcou; presença pelo dia da visita">
          <div className="al-trio">
            <button type="button" onClick={() => abrir('visita')}><span>Marcadas</span><b>{fmt(t.visita_marcada)}</b><D atual={t.visita_marcada} anterior={ta.visita_marcada} /></button>
            <button type="button" onClick={() => abrir('vieram')}><span>Vieram</span><b>{fmt(t.veio)}</b><D atual={t.veio} anterior={ta.veio} /></button>
            <div title="vieram ÷ (vieram + faltaram)"><span>Compareceram</span><b>{fmtPct(comp)}</b><small>das visitas com presença</small></div>
          </div>
          <Empilhada rotulo="Visitas do período" partes={[
            { n: t.veio, tom: 'bom', rotulo: 'Vieram' }, { n: t.faltou, tom: 'ruim', rotulo: 'Faltaram' }, { n: t.visita_sem_registro, tom: 'mudo', rotulo: 'Sem presença marcada' },
          ]} />
          <div className="al-caixa" style={{ marginTop: 14 }}>
            <button type="button" className="al-linha" onClick={() => abrir('desmarcou')} disabled={!t.visita_desmarcada}><span className="al-l-nome">Desmarcaram</span><b>{fmt(t.visita_desmarcada)}</b></button>
            <div className="al-linha"><span className="al-l-nome">Confirmações e lembretes</span><b>{fmt(t.lembrete_visita)}</b></div>
          </div>
        </Cartao>
        <Cartao titulo="Ligações" dica="Marcadas pelo dia em que ela marcou; resultado pela tela Ligações">
          <div className="al-trio">
            <button type="button" onClick={() => abrir('ligacao')}><span>Marcadas</span><b>{fmt(t.ligacao_marcada)}</b><D atual={t.ligacao_marcada} anterior={ta.ligacao_marcada} /></button>
            <button type="button" onClick={() => abrir('ligacao_feita')}><span>Feitas</span><b>{fmt(t.ligacao_feita)}</b><D atual={t.ligacao_feita} anterior={ta.ligacao_feita} /></button>
            <div title="feitas ÷ (feitas + não atendeu)"><span>Atenderam</span><b>{fmtPct(atendeu)}</b><small>das com resultado</small></div>
          </div>
          <Empilhada rotulo="Resultado das ligações" partes={[{ n: t.ligacao_feita, tom: 'bom', rotulo: 'Feitas' }, { n: t.ligacao_nao_atendeu, tom: 'ruim', rotulo: 'Não atendeu' }]} />
          <div className="al-caixa" style={{ marginTop: 14 }}>
            <button type="button" className="al-linha" onClick={() => abrir('ligacao_atrasada')} disabled={!t.ligacao_atrasada}
              title="A hora combinada passou há mais de 30 minutos e ninguém marcou o resultado">
              <span className="al-l-nome">Passaram da hora sem resultado<small>pela hora combinada</small></span><b>{fmt(t.ligacao_atrasada)}</b>
            </button>
          </div>
        </Cartao>
        <Cartao titulo="Follow-up e retomadas" dica="Quem parou de responder ou estava parado e ela chamou de novo">
          <div className="al-trio">
            <button type="button" onClick={() => abrir('chamados')}><span>Chamados</span><b>{fmt(t.chamados)}</b><D atual={t.chamados} anterior={ta.chamados} /></button>
            <button type="button" onClick={() => abrir('recuperados')}><span>Responderam</span><b>{fmt(t.chamados_responderam)}</b><small>{taxaPrazo(t.chamados_fim24_resp, t.chamados_fim24)}</small></button>
            <button type="button" onClick={() => abrir('avancaram')}><span>Avançaram</span><b>{fmt(t.chamados_avancaram)}</b><small>{taxaPrazo(t.chamados_fim7_avan, t.chamados_fim7)}</small></button>
          </div>
          <div className="al-caixa">
            <header><b>Como ela chamou</b><span>responderam · avançaram</span></header>
            {([['Retomadas', 'retomada', 'retomada_respondeu', 'retomada_avancou', 'retomada_fim24', 'retomada_fim24_resp'], ['Follow-up', 'followup', 'followup_respondeu', 'followup_avancou', 'followup_fim24', 'followup_fim24_resp']] as const).map(([rot, kc, kr, ka, kf, kfr]) => (
              <div key={rot} className="al-linha">
                <span className="al-l-nome">{rot}<small>{fmt(t[kc])} chamados</small></span>
                <em title="dos chamados há mais de 24 h">{fmtPct(pct(t[kfr], t[kf]))}</em><b>{fmt(t[kr])}</b><em>·</em><b>{fmt(t[ka])}</b>
              </div>
            ))}
          </div>
        </Cartao>
      </div>

      {/* ---- disparos (19/12: "isso precisa aparecer no dashboard… quantos foram fechados através de um disparo") ---- */}
      <Secao titulo="Disparos" lado="remarketing por disparo inteligente" />
      <ResumoDisparos />

      {/* ---- Kanban (20/12: "quantas pessoas entraram no Novos… documentação… aonde elas ficaram… quanto tempo") ---- */}
      <Secao titulo="Kanban" lado="como os clientes andaram de etapa no período" />
      <FluxoKanban de={per.de} ate={per.ate} />

      {/* ---- custos ---- */}
      <Secao titulo="Quanto custou" lado={custoOk ? `extrato conferido ${haQuanto(custoOk.sincronizadoEm)}` : undefined} />
      <Cartao rodape={<><b>Custo por resultado</b> = o gasto do período inteiro dividido pelo número de clientes com aquele resultado. O custo de cada cliente está na tela Pessoas.</>}>
        {custoAtual == null
          ? (qc.isError ? <Vazio icone="alerta" titulo="Não carregou o custo" texto={qc.error instanceof Error ? qc.error.message : ''} /> : <Vazio icone="relogio" texto="Carregando o extrato…" />)
          : (
            <div className="al-grade al-g-40">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <div className="al-kpi-rot"><Icone nome="moedas" /><span>Gasto no período · {rotPeriodo}</span></div>
                  <div className="al-hero-num al-num" style={{ margin: '10px 0 8px', fontSize: 34 }}>{brl(custoAtual)}</div>
                  <DeltaGasto />
                </div>
                <div className="al-caixa">
                  <div className="al-linha"><span className="al-l-nome">Conversas com clientes<small>{fmt(pessoasComCusto)} clientes · média {brlFino(pessoasComCusto && custoOk ? custoOk.comCliente / pessoasComCusto : 0)}</small></span><b>{custoOk ? brl(custoOk.comCliente) : '—'}</b></div>
                  <div className="al-linha"><span className="al-l-nome">Sem cliente<small>{custoOk?.outros.length ? custoOk.outros.slice(0, 2).map((o) => o.motivo.toLowerCase()).join(', ') : 'nada'}</small></span><b>{semCliente == null ? '—' : brl(semCliente)}</b></div>
                </div>
              </div>
              <div className="al-caixa">
                <header><b>Quanto saiu cada resultado</b><span>clique para ver os clientes</span></header>
                {resultados.map((x) => (
                  <button key={x.chave} type="button" className="al-linha" onClick={() => abrir(x.chave)} disabled={!x.n}>
                    <span className="al-l-nome">{x.rotulo}<small>{fmt(x.n)} no período</small></span>
                    <b>{x.valor == null ? '—' : brlFino(x.valor)}</b>
                  </button>
                ))}
              </div>
            </div>
          )}
      </Cartao>

      {/* ---- outros números ---- */}
      <div className="al-grade al-g3">
        <Kpi icone="fora" rotulo="Não elegíveis" valor={fmt(t.nao_elegivel)} aoClicar={() => abrir('nao_elegivel')}
          sub={<>{fmtPct(pct(t.nao_elegivel, t.falou))} dos atendidos</>} pe={<D atual={t.nao_elegivel} anterior={ta.nao_elegivel} />} />
        <Kpi icone="relogio" rotulo="Esperando, que ela assumiu" valor={fmt(t.assumiu)} aoClicar={() => abrir('assumiu')}
          sub="escreveram e estavam sem resposta da equipe" pe={<D atual={t.assumiu} anterior={ta.assumiu} />} />
        <Kpi icone="alerta" rotulo="Repasses por falha" valor={fmt(t.repasse_falha)} aoClicar={() => abrir('falha')}
          sub={t.repasse_falha ? <Selo tom="ruim">ela não conseguiu responder</Selo> : 'nenhuma falha no período'} pe={<D atual={t.repasse_falha} anterior={ta.repasse_falha} menorMelhor />} />
      </div>

      <details className="al-def">
        <summary><Icone nome="chevron" />Como cada número é contado</summary>
        <div className="al-def-corpo">
          <p>Cada número conta <b>clientes</b>: o mesmo cliente aparece uma vez no período, mesmo que tenha falado em dois números.</p>
          <dl>{definicoes(r.inicio).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </div>
      </details>
    </div>
  );
}

/** o gasto de cada dia do período (para as mini barras do cartão de custo) */
function itensGastoSerie(g: Gastos, r: ResultadosAllana): number[] {
  return r.porDia.map((d) => g.dias.find((x) => x.dia === d.dia)?.total ?? 0);
}
