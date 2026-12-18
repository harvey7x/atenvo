/* ============================================================================
   PREVISÃO DE GASTOS DA ALLANA (dono 18/12: "a previsão: preciso de uma previsão realista").
   Nada de número inventado: a conta (prever, em src/data/allanaCustos.ts) usa o gasto REAL dos últimos dias
   (média por dia útil, sábado e domingo, sem a montagem/testes) mais a fila de clientes que ainda vão ser chamados
   (custo real por cliente e ritmo real dos últimos 7 dias). No visual da Allana: números grandes, a frase de como foi
   calculado, as barras reais e previstas (listradas) e a fila em tabela.
   Revisão 18/12: saldo ainda não conferido não vira "acaba hoje"; dias anormais fora da média (estão na frase);
   hoje = real + o que falta (listrado em cima); depois do dia em que o saldo acaba, só o contorno; quanto recarregar.
   ============================================================================ */
import { useNavigate } from 'react-router-dom';
import { brl, brlFino, diaDaSemana, prever, useGastosAllana } from '@/data/allanaCustos';
import { diaCurto, fmt } from '@/data/painelAllana';
import { BarrasDia, Cabecalho, Cartao, Carregando, Erro, Icone, Kpi, Vazio } from './allanaUi';

const COL_FILA = 'minmax(200px, 2fr) 100px 120px 90px 120px 130px';

export default function PrevisaoAllana({ saldoAgora }: { saldoAgora?: number | null }) {
  const q = useGastosAllana();
  const nav = useNavigate();
  const g = q.data;
  const p = g ? prever(g, saldoAgora ?? g.saldo) : null;
  const saldo = saldoAgora ?? g?.saldo ?? null;

  const cab = (
    <Cabecalho titulo="Previsão de gastos" sub="Até quando o saldo dura e quanto recarregar, pelo gasto real dos últimos dias."
      acoes={<button type="button" className="al-btn" onClick={() => nav('/allana/saldo')}><Icone nome="carteira" />Saldo e consumo</button>} />
  );
  if (q.isError && !g) return <div className="al-pagina">{cab}<Erro texto={q.error instanceof Error ? q.error.message : 'Não carregou a previsão.'} aoTentar={() => void q.refetch()} /></div>;
  if (!g || !p) return <div className="al-pagina">{cab}<Carregando blocos={[140, 300]} /></div>;
  if (p.semBase) return <div className="al-pagina">{cab}<Cartao><Vazio icone="relogio" titulo="Ainda sem base" texto={p.frase} /></Cartao></div>;

  const acaba = p.acabaEm;
  const urgente = !p.saldoDesconhecido && !!acaba && acaba.emDias <= 3;
  const semDado = (c: 'util' | 'sab' | 'dom') => p.base.semAmostra.includes(c);
  const totalFila = p.fila.reduce((s, f) => s + f.total, 0);

  return (
    <div className="al-pagina">
      {cab}
      {urgente && (
        <div className="al-aviso" data-tom="alerta"><Icone nome="alerta" />
          <span><b>{acaba!.emDias === 0 ? 'O saldo não cobre o resto de hoje.' : `O saldo acaba em ${acaba!.emDias} ${acaba!.emDias === 1 ? 'dia' : 'dias'}.`}</b> Quando o saldo zera, a Allana para de responder; quem escrever recebe um aviso de instabilidade e ela responde assim que entrar a recarga.</span>
        </div>
      )}

      <div className="al-grade al-g4">
        <Kpi icone="carteira" rotulo="O saldo dura até"
          valor={p.saldoDesconhecido ? 'conferindo' : acaba ? (acaba.emDias === 0 ? 'hoje' : diaCurto(acaba.dia)) : '+4 meses'}
          sub={p.saldoDesconhecido ? 'conferindo o saldo: a conta sai quando o extrato chegar'
            : acaba ? (acaba.emDias === 0 ? 'não cobre o resto de hoje' : <>{diaDaSemana(acaba.dia)}, daqui a <b>{acaba.emDias} {acaba.emDias === 1 ? 'dia' : 'dias'}</b></>) : 'no ritmo de agora'}
          pe={<span className="al-delta">saldo {saldo == null ? 'ainda não conferido' : brl(saldo)}</span>} />
        <Kpi icone="calendario" rotulo="Gasto num dia útil" valor={semDado('util') ? 'sem dado ainda' : brl(p.base.util)}
          sub={<>sábado {semDado('sab') ? 'sem dado ainda' : brl(p.base.sab)} · domingo {semDado('dom') ? 'sem dado ainda' : brl(p.base.dom)}</>} pe={<span className="al-delta">sem a fila de chamadas</span>} />
        <Kpi icone="moedas" rotulo={`Até ${diaCurto(p.fimDoMes.dia)}`} valor={brl(p.fimDoMes.precisa)}
          sub={p.fimDoMes.falta == null ? 'conferindo o saldo' : p.fimDoMes.falta > 0 ? <>falta recarregar <b>{brl(p.fimDoMes.falta)}</b></> : 'o saldo atual cobre'}
          pe={<span className="al-delta">{p.recarga30 != null ? (p.recarga30 > 0 ? <>para mais 30 dias: recarregar <b>{brl(p.recarga30)}</b></> : 'o saldo cobre mais 30 dias') : 'até o fim do mês'}</span>} />
        <Kpi icone="tendencia" rotulo="Próximos 30 dias" valor={brl(p.mes30)} sub={<>média <b>{brl(p.mes30 / 30)}</b> por dia</>}
          pe={p.tendencia ? <span className="al-delta">últimos 7 dias {p.tendencia.pct === 0 ? 'iguais aos 7 de antes' : `${p.tendencia.pct > 0 ? '+' : '−'}${Math.abs(p.tendencia.pct)}% contra os 7 de antes`}</span> : undefined} />
      </div>

      <div className="al-aviso"><Icone nome="info" /><span>{p.frase}</span></div>

      <Cartao titulo="Dia a dia" dica="Os últimos 7 dias de verdade e os próximos 14 previstos"
        acao={<span className="al-legenda"><span><i />real</span><span><i className="al-l-hoje" />hoje</span><span><i className="al-l-prev" />previsto</span>{acaba && acaba.emDias <= 14 && <><span><i className="al-l-zero" />o saldo acaba</span><span><i className="al-l-parada" />sem saldo</span></>}</span>}
        rodape={<>Hoje: <b>{brl(p.gastoHoje)}</b> gastos até agora (parte cheia da barra); faltam uns <b>{brl(p.restanteHoje)}</b> para fechar um dia típico (parte listrada). Passe o mouse na barra para ver o saldo que sobra em cada dia.</>}>
        <BarrasDia rotulo="Gasto real e previsto por dia" altura={210} valores="nunca" eixoFmt={(n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}
          formatar={(n) => brl(n)}
          itens={[
            ...g.dias.slice(-7).map((d) => ({
              chave: d.dia, valor: d.total, extra: d.dia === g.hoje ? p.restanteHoje : undefined, rotulo: diaCurto(d.dia).replace(/\/.*/, ''),
              cls: d.dia === g.hoje ? 'al-hoje' : undefined,
              dica: d.dia === g.hoje ? `hoje: ${brl(d.total)} até agora (cheio) + ${brl(p.restanteHoje)} previstos (listrado)` : `${diaCurto(d.dia)}: ${brl(d.total)} (real)`,
            })),
            ...p.proximos.map((x) => {
              const parada = !!acaba && x.dia > acaba.dia;
              return {
                chave: x.dia, valor: x.previsto, rotulo: diaCurto(x.dia).replace(/\/.*/, ''),
                cls: acaba && x.dia === acaba.dia ? 'al-zero' : parada ? 'al-parada' : 'al-prev',
                dica: parada ? `${diaDaSemana(x.dia)} ${diaCurto(x.dia)}: sem saldo, ela estaria parada (seriam ${brl(x.previsto)})`
                  : `${diaDaSemana(x.dia)} ${diaCurto(x.dia)}: ${brl(x.previsto)} previstos${p.saldoDesconhecido ? '' : ` · sobra ${brl(x.saldoFim)}`}`,
              };
            }),
          ]} />
      </Cartao>

      <Cartao semPad titulo="Fila de clientes para chamar" dica="Quem ainda vai ser chamado de novo pela Allana: custo real por cliente e o ritmo desde o 1º envio da semana; acaba em = dias do calendário"
        rodape={<>A fila é abastecida em lotes; quando ela esvaziar, o gasto das chamadas sai da previsão até entrar um lote novo. A previsão conta só os que já estão nela.{p.base.testes > 0 && <> Ficaram de fora <b>{brl(p.base.testes)}</b> de montagem e testes do agente.</>}</>}>
        {!p.fila.length ? <Vazio icone="pessoas" texto="Nenhum cliente esperando na fila." /> : (
          <div className="al-tab-rolar" style={{ marginTop: 8 }}>
            <div className="al-tab" role="table" aria-label="Fila de clientes para chamar">
              <div className="al-tl al-tcab" role="row" style={{ gridTemplateColumns: COL_FILA }}>
                <span role="columnheader">Fila</span><span role="columnheader">Esperando</span><span role="columnheader">Custo por cliente</span>
                <span role="columnheader">Por dia</span><span role="columnheader">Custo da fila</span><span role="columnheader">Acaba em</span>
              </div>
              {p.fila.map((f) => (
                <div key={f.tipo} className="al-tl" role="row" style={{ gridTemplateColumns: COL_FILA }}>
                  <span role="cell" style={{ fontWeight: 550 }}>{f.rotulo}</span>
                  <span role="cell" className="al-num">{fmt(f.pendentes)}</span>
                  <span role="cell" className="al-num">{f.custoCliente > 0 ? brlFino(f.custoCliente) : <span className="al-t-mudo">sem dado</span>}</span>
                  <span role="cell" className="al-num">{f.desligada ? <span className="al-t-mudo">desligada</span> : f.porDia > 0 ? fmt(Math.round(f.porDia)) : '—'}</span>
                  <span role="cell" className="al-num al-t-forte">{brl(f.total)}</span>
                  <span role="cell" className="al-num">{f.desligada ? <span className="al-t-mudo">fila desligada</span> : f.diasParaAcabar == null ? <span className="al-t-mudo">parada</span> : `${f.diasParaAcabar} ${f.diasParaAcabar === 1 ? 'dia' : 'dias'}`}</span>
                </div>
              ))}
              <div className="al-tl al-tpe" role="row" style={{ gridTemplateColumns: COL_FILA }}>
                <span role="cell">Total</span><span role="cell" className="al-num">{fmt(p.fila.reduce((s, f) => s + f.pendentes, 0))}</span><span role="cell" /><span role="cell" />
                <span role="cell" className="al-num">{brl(totalFila)}</span><span role="cell" />
              </div>
            </div>
          </div>
        )}
      </Cartao>
    </div>
  );
}
