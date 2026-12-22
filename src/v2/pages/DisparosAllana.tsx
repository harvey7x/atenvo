/* ============================================================================
   DISPARO INTELIGENTE — ACOMPANHAMENTO (dono 18/12: "quero acompanhar o remarketing… disparo inteligente… ter métricas…
   quantos clientes foram retomados por conta de um disparo, quando responderam… quantos foram fechados através de um disparo").
   No visual do painel da Allana: números grandes em cima, o funil do disparo escolhido, respostas por dia em barras,
   por número e por legenda, e a lista de quem respondeu (abre a conversa no Atenvo). Criar um disparo novo continua sendo
   a tela da Allana (botão "Novo disparo"). Dados: disparo_resultados (src/data/disparoResultados.ts).
   ============================================================================ */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useOrg } from '@/context/OrgContext';
import { tempoAte, useDisparos, useEntregaDisparos, type Disparo, type EntregaDisparo, type Respondente, type Situacao } from '@/data/disparoResultados';
import { diaCurto, fmt, fmtPct, pct } from '@/data/painelAllana';
import { BarrasDia, Cabecalho, Cartao, Carregando, Erro, Funil, Icone, Kpi, Seg, Selo, Vazio, type TomSelo } from './allanaUi';

const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(',', ' ·') : '—');
const diaSP = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const SITUACAO: Record<Situacao, { rot: string; tom: TomSelo }> = {
  fechou: { rot: 'Fechou', tom: 'bom' }, avancou: { rot: 'Avançou', tom: 'info' }, respondeu: { rot: 'Respondeu', tom: 'neutro' }, parou: { rot: 'Pediu para parar', tom: 'ruim' },
};

function somar(ds: Disparo[]) {
  const s = (k: keyof Pick<Disparo, 'clientes' | 'receberam' | 'naFila' | 'responderam' | 'avancaram' | 'fecharam' | 'pararam'>) => ds.reduce((t, d) => t + d[k], 0);
  return { clientes: s('clientes'), receberam: s('receberam'), naFila: s('naFila'), responderam: s('responderam'), avancaram: s('avancaram'), fecharam: s('fecharam'), pararam: s('pararam') };
}

const COL_DISP = 'minmax(220px, 2fr) 110px 100px 110px 100px 90px';
function ListaDisparos({ ds, sel, aoEscolher }: { ds: Disparo[]; sel: string; aoEscolher: (d: string) => void }) {
  return (
    <Cartao semPad titulo="Disparos" dica="Clique num disparo para ver o detalhe">
      <div className="al-tab-rolar" style={{ marginTop: 8 }}>
        <div className="al-tab" role="table" aria-label="Disparos">
          <div className="al-tl al-tcab" role="row" style={{ gridTemplateColumns: COL_DISP }}>
            <span role="columnheader">Disparo</span><span role="columnheader">Receberam</span><span role="columnheader">Na fila</span>
            <span role="columnheader">Responderam</span><span role="columnheader">Avançaram</span><span role="columnheader">Fecharam</span>
          </div>
          {ds.map((d) => (
            <button key={d.disparo} type="button" className="al-tl al-clica" role="row" aria-pressed={d.disparo === sel} onClick={() => aoEscolher(d.disparo)}
              style={{ gridTemplateColumns: COL_DISP, width: '100%', textAlign: 'left', background: d.disparo === sel ? 'var(--al-sel, var(--al-fundo-2))' : undefined }}>
              <span role="cell">
                <span className="al-t-forte" style={{ fontWeight: 550, display: 'flex', gap: 8, alignItems: 'center' }}>{d.nome}{d.noAr ? <Selo tom="bom">No ar</Selo> : <Selo tom="contorno" semPonto>Terminado</Selo>}</span>
                <span className="al-t-sub">{d.inicio ? `${diaCurto(diaSP(d.inicio))} a ${diaCurto(diaSP(d.fim ?? d.inicio))}` : ''} · {fmt(d.clientes)} clientes</span>
              </span>
              <span role="cell" className="al-num">{fmt(d.receberam)}</span>
              <span role="cell" className="al-num al-t-mudo">{fmt(d.naFila)}</span>
              <span role="cell" className="al-num al-t-forte">{fmt(d.responderam)} <small className="al-t-mudo">{fmtPct(pct(d.responderam, d.receberam))}</small></span>
              <span role="cell" className="al-num">{fmt(d.avancaram)}</span>
              <span role="cell" className="al-num al-t-forte">{fmt(d.fecharam)}</span>
            </button>
          ))}
        </div>
      </div>
    </Cartao>
  );
}

const COL_NUM = 'minmax(160px, 1.6fr) 100px 110px minmax(90px, 1fr) 80px';
const COL_LEG = 'minmax(260px, 3fr) 100px 110px minmax(90px, 1fr)';
const COL_RESP = 'minmax(170px, 1.6fr) minmax(120px, 1fr) 130px 120px minmax(110px, 1fr) 110px 130px';

function Detalhe({ d, respondentes }: { d: Disparo; respondentes: Respondente[] }) {
  const nav = useNavigate();
  const [filtro, setFiltro] = useState<'todos' | Situacao>('todos');
  const lista = filtro === 'todos' ? respondentes : respondentes.filter((r) => r.situacao === filtro);
  const maxLeg = Math.max(1, ...d.porLegenda.map((l) => (l.receberam ? l.responderam / l.receberam : 0)));
  const maxNum = Math.max(1, ...d.porNumero.map((n) => (n.receberam ? n.responderam / n.receberam : 0)));
  return (
    <>
      <div className="al-grade al-g-60">
        <Cartao titulo={d.nome} dica={d.noAr ? 'No ar: os números mudam a cada envio' : 'Terminado'}>
          <Funil passos={[
            { chave: 'lista', rotulo: 'Na lista', sub: 'clientes escolhidos', valor: d.clientes },
            { chave: 'rec', rotulo: 'Receberam', sub: d.naFila ? `${fmt(d.naFila)} ainda na fila` : undefined, valor: d.receberam, taxa: fmtPct(pct(d.receberam, d.clientes)) },
            { chave: 'resp', rotulo: 'Responderam', sub: 'voltaram a conversar', valor: d.responderam, taxa: fmtPct(pct(d.responderam, d.receberam)), tom: 'bom', aoClicar: () => setFiltro('todos') },
            { chave: 'av', rotulo: 'Avançaram', sub: 'documentos, reunião ou assinar', valor: d.avancaram, taxa: fmtPct(pct(d.avancaram, d.receberam)), aoClicar: () => setFiltro('avancou') },
            { chave: 'fec', rotulo: 'Fecharam', valor: d.fecharam, taxa: fmtPct(pct(d.fecharam, d.receberam)), tom: 'bom', aoClicar: () => setFiltro('fechou') },
          ]} />
        </Cartao>
        <Cartao titulo="Respostas por dia" dica="Quantos clientes responderam em cada dia (passe o mouse para ver quantos receberam)">
          {!d.porDia.length ? <Vazio icone="calendario" texto="Ainda não saiu nenhuma mensagem deste disparo." /> : (
            <BarrasDia rotulo="Responderam por dia" altura={200}
              itens={d.porDia.map((x) => ({ chave: x.dia, valor: x.responderam, rotulo: diaCurto(x.dia), dica: `${diaCurto(x.dia)}: ${fmt(x.receberam)} receberam · ${fmt(x.responderam)} responderam` }))} />
          )}
          <div className="al-dica" style={{ marginTop: 10 }}>
            Metade de quem respondeu respondeu em até <b>{tempoAte(d.medianaMin)}</b>.{d.pararam > 0 && <> <b>{fmt(d.pararam)}</b> pediram para não receber mais.</>}
          </div>
        </Cartao>
      </div>

      <div className="al-grade" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <Cartao semPad titulo="Por número" dica="Por qual número o cliente recebeu">
          {!d.porNumero.length ? <Vazio texto="Sem envios ainda." /> : (
            <div className="al-tab-rolar" style={{ marginTop: 8 }}>
              <div className="al-tab" role="table" aria-label="Por número">
                <div className="al-tl al-tcab" role="row" style={{ gridTemplateColumns: COL_NUM }}>
                  <span role="columnheader">Número</span><span role="columnheader">Receberam</span><span role="columnheader">Responderam</span><span role="columnheader">Taxa</span><span role="columnheader">Fecharam</span>
                </div>
                {d.porNumero.map((n) => {
                  const t = n.receberam ? n.responderam / n.receberam : 0;
                  return (
                    <div key={n.numero} className="al-tl" role="row" style={{ gridTemplateColumns: COL_NUM }}>
                      <span role="cell" className="al-t-forte">{n.numero}</span>
                      <span role="cell" className="al-num">{fmt(n.receberam)}</span>
                      <span role="cell" className="al-num">{fmt(n.responderam)}</span>
                      <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span className="al-hbar" style={{ flex: 1 }}><i style={{ width: `${(t / maxNum) * 100}%` }} /></span><span className="al-num al-t-mudo" style={{ fontSize: 11.5, width: 34, textAlign: 'right' }}>{fmtPct(pct(n.responderam, n.receberam))}</span></span>
                      <span role="cell" className="al-num">{fmt(n.fecharam)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Cartao>
        <Cartao semPad titulo="Por legenda" dica="Qual texto da foto trouxe mais resposta">
          {!d.porLegenda.length ? <Vazio texto="Este disparo não teve legendas diferentes." /> : (
            <div className="al-tab-rolar" style={{ marginTop: 8 }}>
              <div className="al-tab" role="table" aria-label="Por legenda">
                <div className="al-tl al-tcab" role="row" style={{ gridTemplateColumns: COL_LEG }}>
                  <span role="columnheader">Legenda</span><span role="columnheader">Receberam</span><span role="columnheader">Responderam</span><span role="columnheader">Taxa</span>
                </div>
                {d.porLegenda.map((l) => {
                  const t = l.receberam ? l.responderam / l.receberam : 0;
                  return (
                    <div key={l.legenda} className="al-tl" role="row" style={{ gridTemplateColumns: COL_LEG, padding: '9px 16px' }}>
                      <span role="cell" className="al-t-sub" style={{ whiteSpace: 'normal', color: 'var(--al-txt-1)' }}>{l.texto ?? `Legenda ${l.legenda}`}</span>
                      <span role="cell" className="al-num">{fmt(l.receberam)}</span>
                      <span role="cell" className="al-num">{fmt(l.responderam)}</span>
                      <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span className="al-hbar" style={{ flex: 1 }}><i style={{ width: `${(t / maxLeg) * 100}%` }} /></span><span className="al-num al-t-mudo" style={{ fontSize: 11.5, width: 34, textAlign: 'right' }}>{fmtPct(pct(l.responderam, l.receberam))}</span></span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Cartao>
      </div>

      <Cartao semPad titulo="Quem respondeu" dica="Do mais recente para o mais antigo · clique para abrir a conversa"
        acao={<Seg pequeno rotulo="Filtro" valor={filtro} aoMudar={setFiltro} opcoes={[
          { valor: 'todos', rotulo: `Todos (${fmt(respondentes.length)})` },
          { valor: 'avancou', rotulo: 'Avançaram' }, { valor: 'fechou', rotulo: 'Fecharam' }, { valor: 'parou', rotulo: 'Pediram para parar' },
        ]} />}
        rodape={<><b>Respondeu</b> = o cliente escreveu em até 7 dias depois de receber. <b>Avançou</b> = depois de receber, o card foi para Documentos, Reunião marcada, Assinar ou Fechado. <b>Fechou</b> = o card virou ganho depois de receber.</>}>
        {!lista.length ? <Vazio icone="conversa" texto={respondentes.length ? 'Ninguém nesse filtro ainda.' : 'Ninguém respondeu ainda.'} /> : (
          <div className="al-tab-rolar" style={{ marginTop: 8 }}>
            <div className="al-tab" role="table" aria-label="Quem respondeu">
              <div className="al-tl al-tcab" role="row" style={{ gridTemplateColumns: COL_RESP }}>
                <span role="columnheader">Cliente</span><span role="columnheader">Número</span><span role="columnheader">Respondeu</span>
                <span role="columnheader">Depois de</span><span role="columnheader">Etapa</span><span role="columnheader">Responsável</span><span role="columnheader">Situação</span>
              </div>
              {lista.slice(0, 200).map((r) => (
                <button key={r.conversa} type="button" className="al-tl al-clica" role="row" style={{ gridTemplateColumns: COL_RESP, width: '100%', textAlign: 'left' }}
                  onClick={() => nav(`/whatsapp?conversa=${encodeURIComponent(r.conversa)}`)} title="Abrir a conversa no Atenvo">
                  <span role="cell" className="al-t-forte">{r.nome}</span>
                  <span role="cell" className="al-t-mudo">{r.numero ?? '—'}</span>
                  <span role="cell" className="al-num">{quando(r.respondeuEm)}</span>
                  <span role="cell" className="al-num">{tempoAte(r.minutos)}</span>
                  <span role="cell">{r.etapa ?? '—'}</span>
                  <span role="cell" className="al-t-mudo">{r.responsavel ?? '—'}</span>
                  <span role="cell"><Selo tom={SITUACAO[r.situacao].tom}>{SITUACAO[r.situacao].rot}</Selo></span>
                </button>
              ))}
            </div>
          </div>
        )}
      </Cartao>
    </>
  );
}

const COL_ENT = 'minmax(140px, 1.3fr) minmax(130px, 1.3fr) 90px 90px 100px 90px minmax(110px, 1fr)';
/** (22/12) a mensagem chegou mesmo? Por número e disparo; "um risco" alto = número bloqueado ou cliente sem WhatsApp */
function EntregaPorNumero({ linhas, sel }: { linhas: EntregaDisparo[]; sel: string }) {
  const max = Math.max(1, ...linhas.map((l) => l.pctUmRisco ?? 0));
  return (
    <Cartao semPad titulo="Chegou no celular do cliente?" dica="Um risco = a mensagem saiu do número, mas depois de 2 horas ainda não chegou. Muito disso indica número bloqueado.">
      {!linhas.length ? <Vazio texto="Sem envios neste período." /> : (
        <div className="al-tab-rolar" style={{ marginTop: 8 }}>
          <div className="al-tab" role="table" aria-label="Entrega por número">
            <div className="al-tl al-tcab" role="row" style={{ gridTemplateColumns: COL_ENT }}>
              <span role="columnheader">Número</span><span role="columnheader">Disparo</span><span role="columnheader">Enviadas</span><span role="columnheader">Chegaram</span>
              <span role="columnheader">Um risco</span><span role="columnheader">Falharam</span><span role="columnheader">% com um risco</span>
            </div>
            {linhas.map((l) => {
              const p = l.pctUmRisco ?? 0;
              return (
                <div key={`${l.numero}|${l.disparo}`} className="al-tl" role="row" style={{ gridTemplateColumns: COL_ENT, ...(l.disparo === sel ? { background: 'var(--al-sel, transparent)' } : {}) }}>
                  <span role="cell" className="al-t-forte">{l.numero}</span>
                  <span role="cell" className="al-t-mudo">{l.disparo || '—'}</span>
                  <span role="cell" className="al-num">{fmt(l.clientes)}</span>
                  <span role="cell" className="al-num">{fmt(l.chegaram)}</span>
                  <span role="cell" className="al-num">{l.umRisco ? <Selo tom={p >= 10 ? 'ruim' : 'alerta'}>{fmt(l.umRisco)}</Selo> : '0'}</span>
                  <span role="cell" className="al-num">{fmt(l.falharam)}</span>
                  <span role="cell" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span className="al-hbar" style={{ flex: 1 }}><i style={{ width: `${(p / max) * 100}%` }} /></span><span className="al-num al-t-mudo" style={{ fontSize: 11.5, width: 40, textAlign: 'right' }}>{l.pctUmRisco == null ? '—' : `${String(p).replace('.', ',')}%`}</span></span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Cartao>
  );
}

export default function DisparosAllana() {
  const nav = useNavigate();
  const admin = useOrg().currentOrg?.role !== 'gestor';
  const [dias, setDias] = useState<'7' | '30' | '90'>('30');
  const q = useDisparos(Number(dias));
  const org = useOrg().currentOrg?.id;
  const ent = useEntregaDisparos(org, Number(dias), admin);
  const [escolhido, setEscolhido] = useState('');
  const dados = q.data;
  const ds = useMemo(() => dados?.disparos ?? [], [dados]);
  const sel = ds.find((d) => d.disparo === escolhido) ?? ds.find((d) => d.noAr) ?? ds[0];
  const t = somar(ds);
  const noAr = ds.filter((d) => d.noAr);

  const cab = (
    <Cabecalho titulo="Disparo inteligente" sub="Cada disparo com quem recebeu, quem voltou a conversar, quem avançou e quem fechou."
      acoes={<>
        <Seg pequeno rotulo="Período" valor={dias} aoMudar={setDias} opcoes={[{ valor: '7', rotulo: '7 dias' }, { valor: '30', rotulo: '30 dias' }, { valor: '90', rotulo: '90 dias' }]} />
        {admin && <button type="button" className="al-btn al-pri" onClick={() => nav('/allana/disparo/novo')}><Icone nome="balao" />Novo disparo</button>}
      </>} />
  );
  if (q.isError && !dados) return <div className="al-pagina">{cab}<Erro texto={q.error instanceof Error ? q.error.message : 'Não carregou os disparos.'} aoTentar={() => void q.refetch()} /></div>;
  if (!dados) return <div className="al-pagina">{cab}<Carregando blocos={[120, 300, 260]} /></div>;

  return (
    <div className="al-pagina">
      {cab}
      <div className="al-grade al-g4">
        <Kpi icone="balao" rotulo="Disparos no ar" valor={fmt(noAr.length)} sub={<>{fmt(t.naFila)} clientes ainda na fila</>} />
        <Kpi icone="entrada" rotulo="Receberam" valor={fmt(t.receberam)} sub={<>de {fmt(t.clientes)} clientes escolhidos</>} />
        <Kpi icone="conversa" rotulo="Responderam" valor={fmt(t.responderam)} sufixo={t.receberam ? ` ${fmtPct(pct(t.responderam, t.receberam))}` : undefined} sub="voltaram a conversar" />
        <Kpi icone="trofeu" rotulo="Fecharam" valor={fmt(t.fecharam)} sub={<>{fmt(t.avancaram)} avançaram de etapa</>} />
      </div>
      {!ds.length ? (
        <Cartao><Vazio icone="balao" titulo="Nenhum disparo neste período" texto="Quando um disparo começar, ele aparece aqui com os números." /></Cartao>
      ) : (
        <>
          <ListaDisparos ds={ds} sel={sel?.disparo ?? ''} aoEscolher={setEscolhido} />
          {sel && <Detalhe key={sel.disparo} d={sel} respondentes={dados.respondentes.filter((r) => r.disparo === sel.disparo)} />}
          {admin && ent.data && <EntregaPorNumero linhas={ent.data} sel={sel?.disparo ?? ''} />}
        </>
      )}
    </div>
  );
}

/** o bloco da Visão geral: o total dos disparos dos últimos 30 dias e cada disparo, com o botão para a tela inteira */
export function ResumoDisparos() {
  const nav = useNavigate();
  const q = useDisparos(30);
  const ds = q.data?.disparos ?? [];
  const t = somar(ds);
  return (
    <Cartao titulo="Disparo inteligente" dica="Últimos 30 dias: quem recebeu, quem voltou a conversar e quem fechou"
      acao={<button type="button" className="al-btn" onClick={() => nav('/allana/disparo')}><Icone nome="abrir" />Ver os disparos</button>}>
      {q.isError && !q.data ? <Vazio icone="alerta" texto="Não carregou os disparos." /> : !q.data ? <Carregando blocos={[90]} /> : !ds.length ? (
        <Vazio icone="balao" texto="Nenhum disparo nos últimos 30 dias." />
      ) : (
        <>
          <div className="al-trio">
            <button type="button" onClick={() => nav('/allana/disparo')}><span>Receberam</span><b>{fmt(t.receberam)}</b><small>{fmt(t.naFila)} na fila</small></button>
            <button type="button" onClick={() => nav('/allana/disparo')}><span>Responderam</span><b>{fmt(t.responderam)}</b><small>{fmtPct(pct(t.responderam, t.receberam))} de quem recebeu</small></button>
            <button type="button" onClick={() => nav('/allana/disparo')}><span>Fecharam</span><b>{fmt(t.fecharam)}</b><small>{fmt(t.avancaram)} avançaram</small></button>
          </div>
          <div className="al-caixa">
            <header><b>Cada disparo</b><span>receberam · responderam · fecharam</span></header>
            {ds.slice(0, 5).map((d) => (
              <button key={d.disparo} type="button" className="al-linha" onClick={() => nav('/allana/disparo')}>
                <span className="al-l-nome">{d.nome}<small>{d.noAr ? 'no ar' : 'terminado'}</small></span>
                <b>{fmt(d.receberam)}</b><em>·</em><b>{fmt(d.responderam)}</b><em>·</em><b>{fmt(d.fecharam)}</b>
              </button>
            ))}
          </div>
        </>
      )}
    </Cartao>
  );
}
