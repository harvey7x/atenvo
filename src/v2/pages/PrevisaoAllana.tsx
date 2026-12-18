/* ============================================================================
   PREVISÃO DE GASTOS DA ALLANA (dono 18/12: "a previsão: preciso de uma previsão realista").
   Nada de número inventado: a conta (prever, em src/data/allanaCustos.ts) usa o gasto REAL dos últimos dias
   (média por dia útil, sábado e domingo, sem a montagem/testes) mais a fila de clientes que ainda vão ser chamados
   (custo real por cliente e ritmo real dos últimos 7 dias). A frase de baixo diz como foi calculado.
   ============================================================================ */
import { CardVidro, EstadoErro, Skeleton } from '../components';
import { TituloBloco } from '../components/CartaoMetrica';
import { brl, brlFino, diaDaSemana, prever, useGastosAllana } from '@/data/allanaCustos';
import { diaCurto, fmt } from '@/data/painelAllana';
import { Barras, Numero } from './SaldoAllana';
import './painelAllana.css';
import './allanaCustos.css';

export default function PrevisaoAllana({ saldoAgora }: { saldoAgora?: number | null }) {
  const q = useGastosAllana();
  const g = q.data;
  const p = g ? prever(g, saldoAgora ?? g.saldo) : null;
  const saldo = saldoAgora ?? g?.saldo ?? null;

  return (
    <div className="pa-pagina">
      <div className="ph sobe pa-ph">
        <div>
          <h2>Previsão de gastos</h2>
          <p className="pa-sub">Até quando o saldo dura e quanto recarregar, pelo gasto real dos últimos dias.</p>
        </div>
      </div>
      {q.isError && !g && <CardVidro sobe className="pa-sec"><EstadoErro descricao={q.error instanceof Error ? q.error.message : 'Não carregou a previsão.'} aoTentarDeNovo={() => void q.refetch()} /></CardVidro>}
      {!g && !q.isError && <div className="pa-carregando"><Skeleton altura={100} raio={14} /><Skeleton altura={220} raio={14} /></div>}

      {g && p && (
        p.semBase ? <CardVidro sobe className="pa-sec"><p className="pa-vazio">{p.frase}</p></CardVidro> : (
          <>
            <div className="ac-num4">
              <Numero destaque rotulo="O saldo dura até"
                valor={p.acabaEm ? (p.acabaEm.emDias === 0 ? 'hoje' : `${diaCurto(p.acabaEm.dia)}`) : 'mais de 4 meses'}
                sub={p.acabaEm ? (p.acabaEm.emDias === 0 ? 'o saldo não cobre o resto de hoje' : `${diaDaSemana(p.acabaEm.dia)}, daqui a ${p.acabaEm.emDias} ${p.acabaEm.emDias === 1 ? 'dia' : 'dias'} · saldo ${saldo == null ? '—' : brl(saldo)}`) : undefined} />
              <Numero rotulo="Gasto num dia útil" valor={brl(p.base.util)} sub={`sábado ${brl(p.base.sab)} · domingo ${brl(p.base.dom)} (sem a fila)`} />
              <Numero rotulo={`Até ${diaCurto(p.fimDoMes.dia)}`} valor={brl(p.fimDoMes.precisa)}
                sub={p.fimDoMes.falta > 0 ? `falta recarregar ${brl(p.fimDoMes.falta)}` : 'o saldo atual cobre'} />
              <Numero rotulo="Próximos 30 dias" valor={brl(p.mes30)} sub={`média ${brl(p.mes30 / 30)} por dia`} />
            </div>

            <p className="ac-frase">{p.frase}</p>

            <TituloBloco titulo="Dia a dia" sub="Últimos 7 dias de verdade e os próximos 14 previstos (listrados). Vermelho: o dia em que o saldo acaba." />
            <CardVidro sobe className="pa-sec">
              <Barras rotulo="Gasto real e previsto por dia" itens={[
                ...g.dias.slice(-7).map((d) => ({
                  chave: d.dia, valor: d.dia === g.hoje ? d.total + p.restanteHoje : d.total, rotulo: diaCurto(d.dia).replace(/\/.*/, ''),
                  cls: d.dia === g.hoje ? 'hoje' : undefined,
                  titulo: d.dia === g.hoje ? `hoje: ${brl(d.total)} até agora + ${brl(p.restanteHoje)} previstos` : `${diaCurto(d.dia)}: ${brl(d.total)} (real)`,
                })),
                ...p.proximos.map((x) => ({
                  chave: x.dia, valor: x.previsto, rotulo: diaCurto(x.dia).replace(/\/.*/, ''),
                  cls: p.acabaEm && x.dia === p.acabaEm.dia ? 'prev zero' : 'prev',
                  titulo: `${diaDaSemana(x.dia)} ${diaCurto(x.dia)}: ${brl(x.previsto)} previstos · sobra ${brl(x.saldoFim)}`,
                })),
              ]} />
              <p className="pa-nota">Hoje: {brl(p.gastoHoje)} gastos até agora; faltam uns {brl(p.restanteHoje)} para fechar um dia típico.</p>
            </CardVidro>

            <TituloBloco titulo="Fila de clientes para chamar" sub="Quem ainda vai ser chamado de novo pela Allana: custo real por cliente e o ritmo dos últimos 7 dias." />
            <CardVidro sobe className="pa-sec">
              {!p.fila.length ? <p className="pa-vazio">Nenhum cliente esperando na fila.</p> : (
                <table className="ac-tabela">
                  <thead><tr><th>Fila</th><th>Esperando</th><th>Custo por cliente</th><th>Por dia</th><th>Custo da fila</th><th>Acaba em</th></tr></thead>
                  <tbody>
                    {p.fila.map((f) => (
                      <tr key={f.tipo}>
                        <td><span>{f.rotulo}</span></td>
                        <td className="num">{fmt(f.pendentes)}</td>
                        <td className="num">{f.custoCliente > 0 ? brlFino(f.custoCliente) : 'sem dado'}</td>
                        <td className="num">{f.porDia > 0 ? fmt(Math.round(f.porDia)) : '—'}</td>
                        <td className="num"><b>{brl(f.total)}</b></td>
                        <td className="num">{f.diasParaAcabar == null ? 'parada' : `${f.diasParaAcabar} ${f.diasParaAcabar === 1 ? 'dia' : 'dias'} de fila`}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr><td><b>Total</b></td><td className="num"><b>{fmt(p.fila.reduce((s, f) => s + f.pendentes, 0))}</b></td><td /><td /><td className="num"><b>{brl(p.fila.reduce((s, f) => s + f.total, 0))}</b></td><td /></tr></tfoot>
                </table>
              )}
              <p className="pa-nota">Clientes novos entram na fila todo dia; a previsão conta só os que já estão nela.</p>
            </CardVidro>

            {p.tendencia && (
              <p className="pa-nota">
                Tendência (só para acompanhar, não entra na conta): nos últimos 3 dias o gasto sem a fila foi {brl(p.tendencia.recente)} por dia,
                {p.tendencia.pct === 0 ? ' igual aos' : p.tendencia.pct > 0 ? ` ${p.tendencia.pct}% acima dos` : ` ${Math.abs(p.tendencia.pct)}% abaixo dos`} 3 dias antes ({brl(p.tendencia.antes)}).
                {p.base.testes > 0 && ` Ficaram de fora ${brl(p.base.testes)} de montagem e testes do agente.`}
              </p>
            )}
          </>
        )
      )}
    </div>
  );
}
