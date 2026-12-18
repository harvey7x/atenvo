/* ============================================================================
   SALDO E CONSUMO DA ALLANA (dono 18/12: "o saldo: preciso saber o consumo correto, o que está gastando").
   Tudo sai do EXTRATO do saldo na Allana (wallet_ledger), copiado pela ponte a cada 10 min (allana_gastos):
   saldo, gasto de hoje / 7 / 30 dias, gasto por dia (barras), por motivo (com "reativou X clientes = R$ Y"),
   recargas e acertos. A recarga (Pix) continua na tela da Allana (menu Recarregar).
   Antes, a tela da Allana somava só as últimas linhas do extrato que o navegador conseguia ler: com milhares de
   cobranças por dia, o consumo saía errado. Aqui a soma é feita no banco.
   ============================================================================ */
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { CardVidro, EstadoErro, Segmentado, Skeleton } from '../components';
import { TituloBloco } from '../components/CartaoMetrica';
import {
  atualizarCustosAgora, brl, brlFino, FILA_MOTIVO, gastoUltimos, haQuanto, useGastosAllana, type Gastos, type MotivoGasto,
} from '@/data/allanaCustos';
import { diaCurto, fmt } from '@/data/painelAllana';
import { useQueryClient } from '@tanstack/react-query';
import './painelAllana.css';
import './allanaCustos.css';

/* ---- barras verticais simples (regra do dono: gráfico sempre em barras) ---- */
export function Barras({ itens, rotulo, formatar = brl }: {
  itens: { chave: string; valor: number; rotulo: string; cls?: string; titulo?: string }[];
  rotulo: string; formatar?: (n: number) => string;
}) {
  const max = Math.max(0.0001, ...itens.map((i) => i.valor));
  const denso = itens.length > 16;
  return (
    <div className="ac-barras" role="img" aria-label={`${rotulo}: ${itens.map((i) => `${i.rotulo} ${formatar(i.valor)}`).join(', ')}`}>
      {itens.map((i, k) => (
        <div key={i.chave} className={'ac-col' + (i.cls ? ` ${i.cls}` : '')} title={i.titulo ?? `${i.rotulo}: ${formatar(i.valor)}`}>
          <span className="ac-v num">{!denso && i.valor > 0 ? formatar(i.valor).replace('R$', '').trim() : ''}</span>
          <i style={{ height: `${i.valor > 0 ? Math.max(2, (i.valor / max) * 100) : 0}%` }} />
          <span className="ac-d">{!denso || k % Math.ceil(itens.length / 10) === 0 || k === itens.length - 1 ? i.rotulo : ''}</span>
        </div>
      ))}
    </div>
  );
}

export function Numero({ rotulo, valor, sub, destaque }: { rotulo: string; valor: ReactNode; sub?: ReactNode; destaque?: boolean }) {
  return (
    <CardVidro sobe className={'ac-num' + (destaque ? ' destaque' : '')}>
      <span>{rotulo}</span><b className="num">{valor}</b>{sub && <small>{sub}</small>}
    </CardVidro>
  );
}

/** a frase do motivo que chama clientes: "reativou 117 clientes = R$ 41,80 (R$ 0,36 por cliente); 86 responderam" */
export function fraseMotivo(m: MotivoGasto): string | null {
  const ehFila = Object.values(FILA_MOTIVO).some((f) => f.motivo === m.motivo) || /assumiu|Confirmação|levar/.test(m.motivo);
  const n = m.acionados ?? m.clientesComGasto;
  if (!ehFila || !n) return null;
  const verbo = /Reativação/.test(m.motivo) ? 'reativou' : /assumiu/.test(m.motivo) ? 'assumiu' : 'chamou';
  return `${verbo} ${fmt(n)} ${n === 1 ? 'cliente' : 'clientes'} = ${brl(m.valor)} (${brlFino(m.valor / n)} por cliente)` +
    (m.responderam != null ? `; ${fmt(m.responderam)} responderam` : '');
}

function Motivos({ g }: { g: Gastos }) {
  const [jan, setJan] = useState<'hoje' | '7' | '30'>('7');
  const lista = g.motivos[jan];
  const total = lista.reduce((s, m) => s + m.valor, 0);
  const max = Math.max(0.0001, ...lista.map((m) => m.valor));
  return (
    <CardVidro sobe className="pa-sec">
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 10 }}>
        <Segmentado<'hoje' | '7' | '30'> rotulo="Período" valor={jan} aoMudar={setJan}
          opcoes={[{ valor: 'hoje', rotulo: 'Hoje' }, { valor: '7', rotulo: '7 dias' }, { valor: '30', rotulo: '30 dias' }]} />
      </div>
      {!lista.length ? <p className="pa-vazio">Nenhum gasto neste período.</p> : (
        <table className="ac-tabela">
          <thead><tr><th>Para quê</th><th>Gasto</th><th aria-label="parte do gasto" /><th>Clientes</th><th>Por cliente</th><th>Cobranças</th></tr></thead>
          <tbody>
            {lista.map((m) => {
              const fr = fraseMotivo(m);
              const n = m.acionados ?? m.clientesComGasto;
              return (
                <tr key={m.motivo}>
                  <td><span>{m.motivo}</span>{fr && <small>{fr}</small>}</td>
                  <td className="num"><b>{brl(m.valor)}</b> <small className="pa-mudo">{total > 0 ? `${Math.round((m.valor / total) * 100)}%` : ''}</small></td>
                  <td><div className="ac-barra-h"><i style={{ width: `${(m.valor / max) * 100}%` }} /></div></td>
                  <td className="num">{n ? fmt(n) : '—'}</td>
                  <td className="num">{n ? brlFino(m.valor / n) : '—'}</td>
                  <td className="num">{fmt(m.cobrancas)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr><td><b>Total</b></td><td className="num"><b>{brl(total)}</b></td><td /><td /><td /><td /></tr></tfoot>
        </table>
      )}
      <p className="pa-nota">
        Cada cobrança é ligada ao motivo que abriu aquele atendimento (a última ação da Allana na conversa nos 7 dias antes).
        <b> Clientes</b> = quantos ela chamou por esse motivo (ou que tiveram gasto). <b>Responderam</b> = escreveram em até 2 dias.
      </p>
    </CardVidro>
  );
}

export default function SaldoAllana() {
  const q = useGastosAllana();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [atualizando, setAtualizando] = useState(false);
  const [aviso, setAviso] = useState('');
  const g = q.data;
  const atualizar = async () => {
    setAtualizando(true); setAviso('');
    try { await atualizarCustosAgora(); await qc.invalidateQueries({ queryKey: ['allana-gastos'] }); await qc.invalidateQueries({ queryKey: ['allana-pessoas'] }); }
    catch (e) { setAviso(e instanceof Error ? e.message : 'Não atualizou.'); }
    finally { setAtualizando(false); }
  };

  const dias30 = g ? g.dias.slice(-30) : [];
  const recargas = g ? g.movimentos : [];
  const totalSerie = g ? g.dias.reduce((s, d) => s + d.total, 0) : 0;

  return (
    <div className="pa-pagina">
      <div className="ph sobe pa-ph">
        <div>
          <h2>Saldo e consumo</h2>
          <p className="pa-sub">Quanto a Allana gastou de verdade, em quê e quando, pelo extrato do saldo dela.</p>
        </div>
        <div className="acoes">
          <span className="ac-cab-acao">Extrato conferido {haQuanto(g?.sincronizadoEm)}</span>
          <button type="button" className="ac-btn-sec" onClick={() => void atualizar()} disabled={atualizando}>{atualizando ? 'Atualizando…' : 'Atualizar agora'}</button>
          <button type="button" className="ac-abrir" onClick={() => nav('/allana/recarga')}>Recarregar</button>
        </div>
      </div>
      {aviso && <p className="ac-aviso">{aviso}</p>}
      {g?.erro && <p className="ac-aviso">A última conferência do extrato falhou ({g.erro}). Os números abaixo são da conferência anterior.</p>}
      {q.isError && !g && <CardVidro sobe className="pa-sec"><EstadoErro descricao={q.error instanceof Error ? q.error.message : 'Não carregou o consumo.'} aoTentarDeNovo={() => void q.refetch()} /></CardVidro>}
      {!g && !q.isError && <div className="pa-carregando"><Skeleton altura={100} raio={14} /><Skeleton altura={220} raio={14} /></div>}

      {g && (
        <>
          <div className="ac-num4">
            <Numero destaque rotulo="Saldo atual" valor={g.saldo == null ? '—' : brl(g.saldo)} sub={`na conferência ${haQuanto(g.sincronizadoEm)}`} />
            <Numero rotulo="Gasto hoje" valor={brl(gastoUltimos(g, 1))} sub={`${fmt(g.dias[g.dias.length - 1]?.clientes ?? 0)} clientes com gasto`} />
            <Numero rotulo="Últimos 7 dias" valor={brl(gastoUltimos(g, 7))} sub={`média ${brl(gastoUltimos(g, 7) / Math.max(1, Math.min(7, g.dias.length)))} por dia`} />
            <Numero rotulo="Últimos 30 dias" valor={brl(gastoUltimos(g, 30))} sub={`desde ${diaCurto(g.desde)}: ${brl(totalSerie)}`} />
          </div>

          <TituloBloco titulo="Gasto por dia" sub="O que saiu do saldo em cada dia (dia de Brasília). Hoje ainda está correndo." />
          <CardVidro sobe className="pa-sec">
            <Barras rotulo="Gasto por dia" itens={dias30.map((d) => ({
              chave: d.dia, valor: d.total, rotulo: diaCurto(d.dia).replace(/\/.*/, ''), cls: d.dia === g.hoje ? 'hoje' : undefined,
              titulo: `${diaCurto(d.dia)}: ${brl(d.total)} · ${fmt(d.clientes)} clientes${d.recarga ? ` · recarga ${brl(d.recarga)}` : ''}`,
            }))} />
          </CardVidro>

          <TituloBloco titulo="Em quê ela gastou" sub="Por motivo: atender quem chamou, assumir quem estava sem resposta, reativar clientes parados, confirmar visitas…" />
          <Motivos g={g} />

          <TituloBloco titulo="Recargas e acertos" sub="Tudo o que entrou ou foi acertado no saldo." />
          <CardVidro sobe className="pa-sec">
            {!recargas.length ? <p className="pa-vazio">Nenhuma recarga registrada.</p> : (
              <table className="ac-tabela">
                <thead><tr><th>Quando</th><th>Tipo</th><th>Valor</th><th>Observação</th></tr></thead>
                <tbody>
                  {recargas.map((m, i) => (
                    <tr key={i}>
                      <td className="num">{new Date(m.em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                      <td>{m.tipo === 'recarga' ? 'Recarga' : m.tipo === 'taxa' ? 'Taxa' : 'Acerto'}</td>
                      <td className="num"><b>{brl(m.valor)}</b></td>
                      <td style={{ textAlign: 'left' }}>{m.nota ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="pa-nota">
              Conferência: desde {diaCurto(g.desde)} saíram {brl(totalSerie)} em consumo e entraram {brl(recargas.filter((m) => m.tipo === 'recarga').reduce((s, m) => s + m.valor, 0))} em recargas.
            </p>
          </CardVidro>
        </>
      )}
    </div>
  );
}
