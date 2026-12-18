/* ============================================================================
   SALDO E CONSUMO DA ALLANA (dono 18/12: "o saldo: preciso saber o consumo correto, o que está gastando").
   No visual da tela Saldo da Allana: o cartão do saldo com o botão Recarregar ao lado do consumo por dia em barras;
   gasto de hoje / 7 / 30 dias; em quê ela gastou (por motivo, com "reativou X clientes = R$ Y"); recargas e acertos.
   Tudo sai do EXTRATO do saldo (allana_gastos, copiado pela ponte a cada 10 min); a soma é feita no banco.
   A recarga (Pix) continua na tela da Allana (menu Recarregar).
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
export default function SaldoAllana() {
  const q = useGastosAllana();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [atualizando, setAtualizando] = useState(false);
  const [aviso, setAviso] = useState('');
  const g = q.data;
  const p = useMemo(() => (g ? prever(g, g.saldo) : null), [g]);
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
  const totalRecargas = recargas.filter((m) => m.tipo === 'recarga').reduce((s, m) => s + m.valor, 0);
  const media7 = gastoUltimos(g, 7) / Math.max(1, Math.min(7, g.dias.length));
  const serie7 = g.dias.slice(-7).map((d) => d.total);
  const dura = p && !p.semBase ? (p.acabaEm ? (p.acabaEm.emDias === 0 ? 'O saldo não cobre o resto de hoje.' : `No ritmo real, dura até ${diaCurto(p.acabaEm.dia)} (${p.acabaEm.emDias} ${p.acabaEm.emDias === 1 ? 'dia' : 'dias'}).`) : 'No ritmo real, dura mais de 4 meses.') : 'Ainda sem um dia completo para calcular quanto dura.';

  return (
    <div className="al-pagina">
      {cab}
      {aviso && <div className="al-aviso" data-tom="ruim"><Icone nome="alerta" />{aviso}</div>}
      {g.erro && <div className="al-aviso" data-tom="alerta"><Icone nome="alerta" /><span>A última conferência do extrato falhou ({g.erro}). Os números abaixo são da conferência anterior.</span></div>}

      <div className="al-grade al-g-40">
        <Cartao aria-label="Saldo disponível">
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 10 }}>
            <div className="al-kpi-rot"><Icone nome="carteira" /><span>Saldo disponível</span></div>
            <div className="al-num" style={{ fontSize: 34, fontWeight: 600, letterSpacing: '-.04em', lineHeight: 1.05 }}>{g.saldo == null ? '—' : brl(g.saldo)}</div>
            <div className="al-dica" style={{ fontSize: 13, color: 'var(--al-txt-2)' }}>{dura}</div>
            {p && p.fimDoMes.falta > 0 && <div className="al-aviso" data-tom="alerta"><Icone nome="alerta" /><span>Para chegar a <b>{diaCurto(p.fimDoMes.dia)}</b>, faltam <b>{brl(p.fimDoMes.falta)}</b>.</span></div>}
            <span style={{ flex: 1 }} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="al-btn al-pri al-grande" onClick={() => nav('/allana/recarga')}><Icone nome="recarga" />Recarregar</button>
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
        <Kpi icone="calendario" rotulo="Últimos 7 dias" valor={brl(gastoUltimos(g, 7))} serie={serie7} sub={<>média <b>{brl(media7)}</b> por dia</>} />
        <Kpi icone="moedas" rotulo="Últimos 30 dias" valor={brl(gastoUltimos(g, 30))} sub={<>desde {diaCurto(g.desde)}: {brl(totalSerie)}</>} />
      </div>

      <Motivos g={g} />

      <Cartao semPad titulo="Recargas e acertos" dica="Tudo o que entrou ou foi acertado no saldo"
        rodape={<>Conferência: desde {diaCurto(g.desde)} saíram <b>{brl(totalSerie)}</b> em consumo e entraram <b>{brl(totalRecargas)}</b> em recargas.</>}>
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
