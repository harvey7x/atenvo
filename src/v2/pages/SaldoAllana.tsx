/* ============================================================================
   SALDO E CONSUMO DA ALLANA (dono 18/12: "o saldo: preciso saber o consumo correto, o que está gastando").
   No visual da tela Saldo da Allana: o cartão do saldo com o botão Recarregar ao lado do consumo por dia em barras;
   gasto de hoje / 7 / 30 dias; em quê ela gastou (por motivo, com "reativou X clientes = R$ Y"); recargas e acertos.
   Tudo sai do EXTRATO do saldo (allana_gastos, copiado pela ponte a cada 10 min); a soma é feita no banco.
   A recarga (Pix) continua na tela da Allana (menu Recarregar); o botão daqui faz o mesmo que o Recarregar do topo.
   Revisão 18/12: o saldo é o mesmo do topo (ao vivo); a média usa só dias completos; a conferência fecha a conta.
   ============================================================================ */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  atualizarCustosAgora, brl, brlFino, FILA_MOTIVO, gastoUltimos, haQuanto, prever, useGastosAllana, type Gastos, type MotivoGasto,
} from '@/data/allanaCustos';
import { diaCurto, fmt } from '@/data/painelAllana';
import { BarrasDia, Cabecalho, Cartao, Carregando, Erro, Icone, Kpi, Seg, Vazio } from './allanaUi';

/** a frase do motivo que chama clientes: "reativou 117 clientes = R$ 41,80 (R$ 0,36 por cliente); 86 responderam" */
export function fraseMotivo(m: MotivoGasto): string | null {
  const ehFila = Object.values(FILA_MOTIVO).some((f) => f.motivo === m.motivo) || /assumiu|Confirmação|levar/.test(m.motivo);
  const n = m.acionados ?? m.clientesComGasto;
  if (!ehFila || !n) return null;
  const verbo = /Reativação/.test(m.motivo) ? 'reativou' : /assumiu/.test(m.motivo) ? 'assumiu' : 'chamou';
  return `${verbo} ${fmt(n)} ${n === 1 ? 'cliente' : 'clientes'} = ${brl(m.valor)} (${brlFino(m.valor / n)} por cliente)` +
    (m.responderam != null ? `; ${fmt(m.responderam)} responderam` : '');
}

const COL_MOTIVOS = 'minmax(220px, 2.2fr) 110px minmax(80px, 1fr) 80px 96px 84px';
function Motivos({ g }: { g: Gastos }) {
  const [jan, setJan] = useState<'hoje' | '7' | '30'>('7');
  const lista = g.motivos[jan];
  const total = lista.reduce((s, m) => s + m.valor, 0);
  const max = Math.max(0.0001, ...lista.map((m) => m.valor));
  return (
    <Cartao semPad titulo="Em quê ela gastou" dica="Por motivo: atender quem chamou, assumir quem estava sem resposta, reativar clientes parados, confirmar visitas…"
      acao={<Seg pequeno rotulo="Período" valor={jan} aoMudar={setJan} opcoes={[{ valor: 'hoje', rotulo: 'Hoje' }, { valor: '7', rotulo: '7 dias' }, { valor: '30', rotulo: '30 dias' }]} />}
      rodape={<>Cada cobrança é ligada ao motivo que abriu aquele atendimento (a última ação da Allana na conversa nos 7 dias antes). <b>Clientes</b> = quantos ela chamou por esse motivo (ou que tiveram gasto). <b>Responderam</b> = escreveram em até 2 dias.</>}>
      {!lista.length ? <Vazio icone="moedas" texto="Nenhum gasto neste período." /> : (
        <div className="al-tab-rolar" style={{ marginTop: 8 }}>
          <div className="al-tab" role="table" aria-label="Gasto por motivo">
            <div className="al-tl al-tcab" role="row" style={{ gridTemplateColumns: COL_MOTIVOS }}>
              <span role="columnheader">Para quê</span><span role="columnheader">Gasto</span><span role="columnheader">Parte do gasto</span>
              <span role="columnheader">Clientes</span><span role="columnheader">Por cliente</span><span role="columnheader">Cobranças</span>
            </div>
            {lista.map((m) => {
              const fr = fraseMotivo(m);
              const n = m.acionados ?? m.clientesComGasto;
              const parte = total > 0 ? Math.round((m.valor / total) * 100) : 0;
              return (
                <div key={m.motivo} className="al-tl" role="row" style={{ gridTemplateColumns: COL_MOTIVOS, padding: '10px 16px' }}>
                  <span role="cell"><span className="al-t-forte" style={{ fontWeight: 550 }}>{m.motivo}</span>{fr && <span className="al-t-sub" style={{ whiteSpace: 'normal' }}>{fr}</span>}</span>
                  <span role="cell" className="al-num al-t-forte">{brl(m.valor)}</span>
                  <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="al-hbar" style={{ flex: 1 }}><i style={{ width: `${(m.valor / max) * 100}%` }} /></span>
                    <span className="al-num al-t-mudo" style={{ fontSize: 11.5, width: 30, textAlign: 'right' }}>{parte}%</span>
                  </span>
                  <span role="cell" className="al-num">{n ? fmt(n) : '—'}</span>
                  <span role="cell" className="al-num">{n ? brlFino(m.valor / n) : '—'}</span>
                  <span role="cell" className="al-num al-t-mudo">{fmt(m.cobrancas)}</span>
                </div>
              );
            })}
            <div className="al-tl al-tpe" role="row" style={{ gridTemplateColumns: COL_MOTIVOS }}>
              <span role="cell">Total</span><span role="cell" className="al-num">{brl(total)}</span><span role="cell" /><span role="cell" /><span role="cell" /><span role="cell" />
            </div>
          </div>
        </div>
      )}
    </Cartao>
  );
}

const COL_MOV = '40px 130px minmax(90px, 1fr) 120px minmax(140px, 2fr)';
const diaSP = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

/** a conferência do extrato: recargas + acertos − consumo desde o começo da série, contra o saldo do extrato */
export function conferencia(g: Gastos) {
  const movs = g.movimentos.filter((m) => !g.desde || diaSP(m.em) >= g.desde);
  const soma = (tipo: string) => movs.filter((m) => m.tipo === tipo).reduce((s, m) => s + m.valor, 0);
  const recargas = soma('recarga');
  const acertos = soma('ajuste');
  const taxas = Math.abs(soma('taxa'));
  const consumo = g.dias.reduce((s, d) => s + d.total, 0);
  const calculado = recargas + acertos - consumo;
  return { recargas, acertos, taxas, consumo, calculado, diferenca: g.saldo == null ? null : g.saldo - calculado };
}

export default function SaldoAllana({ saldoAgora, aoRecarregar }: { saldoAgora?: number | null; aoRecarregar?: () => void } = {}) {
  const q = useGastosAllana();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [atualizando, setAtualizando] = useState(false);
  const [aviso, setAviso] = useState('');
  const g = q.data;
  const saldo = saldoAgora ?? g?.saldo ?? null;
  const p = useMemo(() => (g ? prever(g, saldoAgora ?? g.saldo) : null), [g, saldoAgora]);
  const atualizar = async () => {
    setAtualizando(true); setAviso('');
    try { await atualizarCustosAgora(); await qc.invalidateQueries({ queryKey: ['allana-gastos'] }); await qc.invalidateQueries({ queryKey: ['allana-pessoas'] }); }
    catch (e) { setAviso(e instanceof Error ? e.message : 'Não atualizou.'); }
    finally { setAtualizando(false); }
  };

  const cab = (
    <Cabecalho titulo="Saldo e consumo" sub="Quanto a Allana gastou de verdade, em quê e quando, pelo extrato do saldo dela."
      acoes={<>
        <span className="al-dica">Extrato conferido {haQuanto(g?.sincronizadoEm)}</span>
        <button type="button" className="al-btn" onClick={() => void atualizar()} disabled={atualizando}><Icone nome="atualizar" />{atualizando ? 'Atualizando…' : 'Atualizar agora'}</button>
      </>} />
  );
  if (q.isError && !g) return <div className="al-pagina">{cab}<Erro texto={q.error instanceof Error ? q.error.message : 'Não carregou o consumo.'} aoTentar={() => void q.refetch()} /></div>;
  if (!g) return <div className="al-pagina">{cab}<Carregando blocos={[260, 140, 300]} /></div>;

  const dias30 = g.dias.slice(-30);
  const totalSerie = g.dias.reduce((s, d) => s + d.total, 0);
  const recargas = g.movimentos;
  const conf = conferencia(g);
  // a média e as mini barras só com dias COMPLETOS (hoje ainda está correndo e puxaria a média para baixo de manhã)
  const completos7 = g.dias.filter((d) => d.dia < g.hoje).slice(-7);
  const media7 = completos7.length ? completos7.reduce((s, d) => s + d.total, 0) / completos7.length : 0;
  const serie7 = completos7.map((d) => d.total);
  const dura = !p || p.semBase ? 'Ainda sem um dia completo para calcular quanto dura.'
    : p.saldoDesconhecido ? 'Saldo ainda não conferido: a previsão aparece quando o extrato chegar.'
      : p.acabaEm ? (p.acabaEm.emDias === 0 ? 'O saldo não cobre o resto de hoje.' : `No ritmo real, dura até ${diaCurto(p.acabaEm.dia)} (${p.acabaEm.emDias} ${p.acabaEm.emDias === 1 ? 'dia' : 'dias'}).`) : 'No ritmo real, dura mais de 4 meses.';
  const difSaldo = saldoAgora != null && g.saldo != null && Math.abs(saldoAgora - g.saldo) >= 0.01;

  return (
    <div className="al-pagina">
      {cab}
      {aviso && <div className="al-aviso" data-tom="ruim"><Icone nome="alerta" />{aviso}</div>}
      {g.erro && <div className="al-aviso" data-tom="alerta"><Icone nome="alerta" /><span>A última conferência do extrato falhou ({g.erro}). Os números abaixo são da conferência anterior.</span></div>}

      <div className="al-grade al-g-40">
        <Cartao aria-label="Saldo disponível">
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 10 }}>
            <div className="al-kpi-rot"><Icone nome="carteira" /><span>Saldo disponível</span></div>
            <div className="al-num" style={{ fontSize: 34, fontWeight: 600, letterSpacing: '-.04em', lineHeight: 1.05 }}>{saldo == null ? 'conferindo…' : brl(saldo)}</div>
            {difSaldo && <div className="al-dica">saldo de agora; no extrato (conferido {haQuanto(g.sincronizadoEm)}) estava {brl(g.saldo!)}</div>}
            <div className="al-dica" style={{ fontSize: 13, color: 'var(--al-txt-2)' }}>{dura}</div>
            {p && p.fimDoMes.falta != null && p.fimDoMes.falta > 0 && <div className="al-aviso" data-tom="alerta"><Icone nome="alerta" /><span>Para chegar a <b>{diaCurto(p.fimDoMes.dia)}</b>, faltam <b>{brl(p.fimDoMes.falta)}</b>.</span></div>}
            {p && !p.semBase && p.recarga30 != null && <div className="al-dica" style={{ fontSize: 13 }}>Para mais 30 dias: recarregar <b>{brl(p.recarga30)}</b>{p.recarga30 === 0 ? ' (o saldo já cobre)' : ''}.</div>}
            <span style={{ flex: 1 }} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {aoRecarregar && <button type="button" className="al-btn al-pri al-grande" onClick={aoRecarregar}><Icone nome="recarga" />Recarregar</button>}
              <button type="button" className="al-btn al-grande" onClick={() => nav('/allana/previsao')}><Icone nome="tendencia" />Ver a previsão</button>
            </div>
          </div>
        </Cartao>
        <Cartao titulo="Consumo por dia" dica={`Últimos ${dias30.length} dias, em reais (dia de Brasília). Hoje ainda está correndo.`}>
          <BarrasDia rotulo="Gasto por dia" altura={200} formatar={(n) => brl(n).replace('R$', '').trim()} eixoFmt={(n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}
            itens={dias30.map((d) => ({
              chave: d.dia, valor: d.total, rotulo: diaCurto(d.dia).replace(/\/.*/, ''), cls: d.dia === g.hoje ? 'al-hoje' : undefined,
              dica: `${diaCurto(d.dia)}: ${brl(d.total)} · ${fmt(d.clientes)} clientes${d.recarga ? ` · recarga ${brl(d.recarga)}` : ''}`,
            }))} />
        </Cartao>
      </div>

      <div className="al-grade al-g3">
        <Kpi icone="relogio" rotulo="Gasto hoje" valor={brl(gastoUltimos(g, 1))} sub={<>{fmt(g.dias[g.dias.length - 1]?.clientes ?? 0)} clientes com gasto</>} />
        <Kpi icone="calendario" rotulo="Últimos 7 dias" valor={brl(gastoUltimos(g, 7))} serie={serie7} sub={<>média <b>{brl(media7)}</b> por dia ({completos7.length} {completos7.length === 1 ? 'dia completo' : 'dias completos'})</>} />
        <Kpi icone="moedas" rotulo="Últimos 30 dias" valor={brl(gastoUltimos(g, 30))} sub={<>desde {diaCurto(g.desde)}: {brl(totalSerie)}</>} />
      </div>

      <Motivos g={g} />

      <Cartao semPad titulo="Recargas e acertos" dica="Tudo o que entrou ou foi acertado no saldo"
        rodape={<span style={conf.diferenca != null && Math.abs(conf.diferenca) > 0.05 ? { color: 'var(--al-warn)' } : undefined}>
          <b>Conferência</b> desde {diaCurto(g.desde)}: recargas <b>{brl(conf.recargas)}</b> {conf.acertos < 0 ? '−' : '+'} acertos <b>{brl(Math.abs(conf.acertos))}</b> − consumo <b>{brl(conf.consumo)}</b> = <b>{brl(conf.calculado)}</b>.
          {conf.diferenca != null && <> Saldo no extrato: <b>{brl(g.saldo!)}</b> · {Math.abs(conf.diferenca) <= 0.05 ? 'a conta fecha.' : <>diferença de <b>{brl(conf.diferenca)}</b> (saldo de antes de {diaCurto(g.desde)} ou lançamento fora do extrato).</>}</>}
          {conf.taxas > 0 && <> As taxas do Pix ({brl(conf.taxas)}) são pagas junto com o Pix e não saem do saldo.</>}
        </span>}>
        {!recargas.length ? <Vazio icone="carteira" texto="Nenhuma recarga registrada." /> : (
          <div className="al-tab-rolar" style={{ marginTop: 8 }}>
            <div className="al-tab" role="table" aria-label="Recargas e acertos">
              <div className="al-tl al-tcab" role="row" style={{ gridTemplateColumns: COL_MOV }}>
                <span role="columnheader" aria-label="tipo" /><span role="columnheader">Quando</span><span role="columnheader">Tipo</span><span role="columnheader">Valor</span><span role="columnheader">Observação</span>
              </div>
              {recargas.map((m, i) => (
                <div key={i} className="al-tl" role="row" style={{ gridTemplateColumns: COL_MOV }}>
                  <span role="cell" style={{ color: m.tipo === 'recarga' ? 'var(--al-ok)' : 'var(--al-txt-3)', display: 'flex' }}><Icone nome={m.tipo === 'recarga' ? 'entrada' : 'saida'} tamanho={15} /></span>
                  <span role="cell" className="al-num">{new Date(m.em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(',', ' ·')}</span>
                  <span role="cell">{m.tipo === 'recarga' ? 'Recarga' : m.tipo === 'taxa' ? 'Taxa' : 'Acerto'}</span>
                  <span role="cell" className="al-num al-t-forte" style={{ color: m.tipo === 'recarga' ? 'var(--al-ok)' : undefined }}>{m.tipo === 'recarga' ? '+ ' : ''}{brl(m.valor)}</span>
                  <span role="cell" className="al-t-mudo">{m.nota ?? ''}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Cartao>
    </div>
  );
}
