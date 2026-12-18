/* ============================================================================
   PESSOAS QUE A ALLANA ATENDEU (dono 18/12: "não preciso só de números. Preciso saber as pessoas que ela atendeu,
   quais foram, se são reais… qual foi o custo para esse atendimento, como foram as conversas").
   No visual da tela Contatos da Allana: grupos no topo, busca e filtros em pílula, tabela com iniciais, situação em
   etiqueta colorida e custo; ao clicar no cliente, o painel lateral com as últimas mensagens, o custo da conversa e o
   botão que abre a conversa no Atenvo. O filtro vem no endereço (?filtro=visita): os números da Visão geral abrem aqui.
   Dados: allana_pessoas e allana_conversa_previa (src/data/allanaCustos.ts). Títulos de coluna centralizados.
   ============================================================================ */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  brl, brlFino, contarFiltro, FILTROS, filtrarPessoas, haQuanto, marcos, rotuloFiltro, useConversaPrevia, usePessoasAllana,
  type Filtro, type Ordem, type Pessoa,
} from '@/data/allanaCustos';
import { fmt, rotuloPeriodo } from '@/data/painelAllana';
import { OPCOES_PERIODO, usePeriodoAllana } from '../lib/periodoAllana';
import { Atualizando, Cabecalho, Cartao, Erro, Esqueleto, Icone, iniciais, Seg, Selo, Vazio, type TomSelo } from './allanaUi';

const quando = (iso?: string) => (iso
  ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '')
  : '—');
const TOM: Record<'bom' | 'ruim' | 'neutro', TomSelo> = { bom: 'bom', ruim: 'ruim', neutro: 'neutro' };
const ehFiltro = (v: string | null): v is Filtro => !!v && FILTROS.some((f) => f.k === v);

/* os grupos do topo (como na tela Contatos da Allana) e os outros filtros em pílula */
const GRUPOS: Filtro[] = ['todos', 'qualificados', 'visita', 'ligacao', 'fechou', 'nao_elegivel'];
const CHIPS: Filtro[] = ['atendidos', 'responderam', 'repassados', 'vieram', 'faltaram', 'ligacao_feita', 'chamados', 'recuperados', 'avancaram', 'assumiu', 'falha', 'so_custo'];
const COLUNAS = 'minmax(190px, 1.7fr) minmax(90px, .9fr) 96px minmax(170px, 1.6fr) minmax(100px, 1fr) 84px 84px';
/** com o painel da conversa aberto, a tabela fica só com o essencial */
const COLUNAS_CURTAS = 'minmax(170px, 1.6fr) 92px minmax(130px, 1.3fr) 80px';

/* ---------------------------------------------------------------- o painel lateral */
const QUEM: Record<string, string> = { allana: 'Allana', cliente: 'Cliente', equipe: 'Equipe', robo: 'Robô', nota: 'Nota' };
function PainelConversa({ p, aoFechar }: { p: Pessoa; aoFechar: () => void }) {
  const nav = useNavigate();
  const q = useConversaPrevia(p.conversa);
  const custos = q.data?.custos ?? [];
  const totalConversa = custos.reduce((s, c) => s + c.custo, 0);
  const ms = marcos(p);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') aoFechar(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [aoFechar]);
  return (
    <aside className="al-cartao al-lado" aria-label={`Conversa de ${p.nome ?? 'cliente sem nome'}`}>
      <div className="al-lado-cab">
        <span className="al-ini al-ini-g">{iniciais(p.nome)}</span>
        <div className="al-pessoa-tx">
          <b>{p.nome ?? 'Sem nome'}</b>
          <small>{p.tel ?? '—'}{p.numero ? ` · ${p.numero}` : ''}</small>
          <span className="al-selos">{ms.slice(0, 4).map((m) => <Selo key={m.rotulo} tom={TOM[m.tom]}>{m.rotulo}</Selo>)}</span>
        </div>
        <button type="button" className="al-fechar" onClick={aoFechar} aria-label="Fechar"><Icone nome="fechar" /></button>
      </div>
      <div className="al-lado-corpo">
        <dl className="al-fatos" style={{ margin: 0 }}>
          <div><dt>Dela</dt><dd>{fmt(p.dela)}</dd></div>
          <div><dt>Do cliente</dt><dd>{fmt(p.cliente)}</dd></div>
          <div><dt>Custo</dt><dd>{brlFino(p.custo)}</dd></div>
        </dl>
        <div>
          <h4>Com quem está</h4>
          <div className="al-caixa">
            <div className="al-linha"><span className="al-l-nome">{p.equipe ?? 'Allana'}<small>{p.etapa ?? 'sem etapa'}</small></span><em>última fala dela {quando(p.ult ?? p.pri)}</em></div>
          </div>
        </div>
        <div>
          <h4>Últimas mensagens</h4>
          {q.isPending && <Esqueleto altura={180} raio={12} />}
          {q.isError && <Vazio icone="alerta" texto={q.error instanceof Error ? q.error.message : 'Não abriu a conversa.'} />}
          {q.data && !q.data.mensagens.length && <Vazio texto="Sem mensagens nesta conversa." />}
          {q.data && q.data.mensagens.length > 0 && (
            <div className="al-msgs" aria-live="polite">
              {q.data.mensagens.map((m, i) => (
                <div key={i} className={`al-msg al-m-${m.quem}`}>
                  <span>{m.quem === 'equipe' && m.autor ? m.autor : QUEM[m.quem]} · {quando(m.em)}</span>
                  <p>{m.texto ?? `[${m.tipo}]`}</p>
                </div>
              ))}
            </div>
          )}
        </div>
        <div>
          <h4>Custo desta conversa</h4>
          {q.data && (custos.length
            ? (
              <div className="al-mini-tab al-tab" role="table" aria-label="Custo da conversa por dia">
                <div className="al-tl al-tcab" role="row"><span role="columnheader">Dia</span><span role="columnheader">Por quê</span><span role="columnheader">Custo</span></div>
                {custos.slice(0, 8).map((c, i) => (
                  <div key={i} className="al-tl" role="row"><span role="cell" className="al-num">{c.dia.slice(8, 10)}/{c.dia.slice(5, 7)}</span><span role="cell">{c.motivo}</span><span role="cell" className="al-num">{brlFino(c.custo)}</span></div>
                ))}
                <div className="al-tl al-tpe" role="row"><span role="cell" /><span role="cell">Total desde o começo</span><span role="cell" className="al-num">{brlFino(totalConversa)}</span></div>
              </div>
            )
            : <Vazio texto="Nenhum gasto ligado a esta conversa." />)}
        </div>
      </div>
      {p.conversa && (
        <div className="al-lado-pe">
          <button type="button" className="al-btn al-pri" onClick={() => nav(`/whatsapp?conversa=${encodeURIComponent(p.conversa!)}`)}><Icone nome="abrir" />Abrir a conversa no Atenvo</button>
        </div>
      )}
    </aside>
  );
}

/* ---------------------------------------------------------------- a tela */
const PAGINA = 50;
export default function PessoasAllana() {
  const per = usePeriodoAllana();
  const q = usePessoasAllana(per.de, per.ate);
  const [busca_, setBuscaUrl] = useSearchParams();
  const filtro: Filtro = ehFiltro(busca_.get('filtro')) ? (busca_.get('filtro') as Filtro) : 'todos';
  const setFiltro = (f: Filtro) => { setBuscaUrl(f === 'todos' ? {} : { filtro: f }, { replace: true }); setVer(PAGINA); };
  const [busca, setBusca] = useState('');
  const [ordem, setOrdem] = useState<Ordem>('recentes');
  const [ver, setVer] = useState(PAGINA);
  const [aberta, setAberta] = useState<string | null>(null);

  const todas = q.data?.pessoas ?? [];
  const lista = useMemo(() => filtrarPessoas(todas, filtro, busca, ordem), [todas, filtro, busca, ordem]);
  const contagem = useMemo(() => Object.fromEntries(FILTROS.map((f) => [f.k, contarFiltro(todas, f.k)])) as Record<Filtro, number>, [todas]);
  const custoLista = lista.reduce((s, p) => s + p.custo, 0);
  const pessoa = aberta ? todas.find((p) => p.id === aberta) ?? null : null;
  const rotPeriodo = rotuloPeriodo(per.de, per.ate, per.hoje);
  const curta = !!pessoa;
  const cols = curta ? COLUNAS_CURTAS : COLUNAS;

  return (
    <div className="al-pagina">
      <Cabecalho titulo="Pessoas atendidas"
        sub={<>Cada cliente que a Allana atendeu {rotPeriodo === 'hoje' ? 'hoje' : `de ${rotPeriodo}`}: o que aconteceu, com quem está, as mensagens e quanto custou. Clique no cliente para ler a conversa.</>}
        acoes={<>
          {per.escolha === 'personalizado' && (
            <div className="al-datas">
              <label>De <input className="al-campo al-num" type="date" value={per.pers.de} max={per.hoje} onChange={(e) => e.target.value && per.setPers((p) => ({ ...p, de: e.target.value }))} /></label>
              <label>até <input className="al-campo al-num" type="date" value={per.pers.ate} max={per.hoje} onChange={(e) => e.target.value && per.setPers((p) => ({ ...p, ate: e.target.value }))} /></label>
            </div>
          )}
          <Seg rotulo="Período" valor={per.escolha} aoMudar={(v) => { per.setEscolha(v); setVer(PAGINA); }} opcoes={OPCOES_PERIODO} />
        </>} />

      {q.isError && !q.data && <Erro texto={q.error instanceof Error ? q.error.message : 'Não foi possível carregar os clientes.'} aoTentar={() => void q.refetch()} />}

      <div className="al-grupos" role="group" aria-label="Grupos de clientes">
        {GRUPOS.map((k) => (
          <button key={k} type="button" className="al-grupo" aria-pressed={filtro === k} onClick={() => setFiltro(k)}>
            {k === 'todos' ? 'Todos os atendidos' : rotuloFiltro(k)}<b>{q.data ? fmt(contagem[k] ?? 0) : '—'}</b>
          </button>
        ))}
      </div>

      <div className={'al-divide' + (pessoa ? ' al-com-lado' : '')}>
        <Cartao semPad aria-label="Clientes que a Allana atendeu">
          <div className="al-ferr">
            <label className="al-busca">
              <Icone nome="busca" />
              <input className="al-campo" type="search" placeholder="Buscar por nome, final do telefone, atendente ou etapa"
                value={busca} onChange={(e) => { setBusca(e.target.value); setVer(PAGINA); }} aria-label="Buscar cliente" />
            </label>
            <label className="al-ordem">Ordenar
              <select className="al-campo" value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)}>
                <option value="recentes">Mais recentes</option>
                <option value="custo">Maior custo</option>
                <option value="mensagens">Mais mensagens</option>
              </select>
            </label>
            <span className="al-grow" />
            <Atualizando ativo={q.isFetching} />
            <span className="al-ferr-n">
              <b className="al-num">{fmt(lista.length)}</b> {lista.length === 1 ? 'cliente' : 'clientes'} · custo <b className="al-num">{brl(custoLista)}</b>
              {lista.length > 0 && <> · média <b className="al-num">{brlFino(custoLista / lista.length)}</b></>}
            </span>
          </div>
          <div className="al-chips" role="group" aria-label="Mais filtros">
            {CHIPS.map((k) => (
              <button key={k} type="button" className="al-chip" aria-pressed={filtro === k} onClick={() => setFiltro(filtro === k ? 'todos' : k)} disabled={!!q.data && !contagem[k] && filtro !== k}>
                {rotuloFiltro(k)} <span>{q.data ? fmt(contagem[k] ?? 0) : ''}</span>
              </button>
            ))}
          </div>

          {!q.data && !q.isError && <div style={{ padding: '0 16px 16px' }}><Esqueleto altura={320} raio={12} /></div>}
          {q.data && (
            <div className="al-tab-rolar">
              <div className="al-tab" role="table" aria-label="Clientes que a Allana atendeu" style={curta ? { minWidth: 0 } : undefined}>
                <div className="al-tl al-tcab" role="row" style={{ gridTemplateColumns: cols }}>
                  <span role="columnheader">Cliente</span>{!curta && <span role="columnheader">Número</span>}<span role="columnheader">Última fala</span>
                  <span role="columnheader">Situação</span>{!curta && <><span role="columnheader">Com quem está</span><span role="columnheader">Mensagens</span></>}
                  <span role="columnheader">Custo</span>
                </div>
                {!lista.length && <Vazio icone="busca" titulo="Ninguém aqui" texto={`Nenhum cliente com esse filtro${busca ? ' e essa busca' : ''} no período.`} />}
                {lista.slice(0, ver).map((p) => {
                  const ms = marcos(p);
                  const abre = aberta === p.id;
                  return (
                    <button key={p.id} type="button" className="al-tl" role="row" aria-pressed={abre} style={{ gridTemplateColumns: cols }}
                      onClick={() => setAberta(abre ? null : p.id)} title="Ver a conversa e o custo">
                      <span role="cell" className="al-pessoa">
                        <span className="al-ini">{iniciais(p.nome)}</span>
                        <span className="al-pessoa-tx"><b>{p.nome ?? 'Sem nome'}</b><small>{p.tel ?? '—'}</small></span>
                      </span>
                      {!curta && <span role="cell" className="al-t-mudo">{p.numero ?? '—'}</span>}
                      <span role="cell" className="al-num">{quando(p.ult ?? p.pri)}</span>
                      <span role="cell" className="al-selos">
                        {ms[0] ? <Selo tom={TOM[ms[0].tom]}>{ms[0].rotulo}</Selo> : <span className="al-t-mudo">—</span>}
                        {ms.length > 1 && <Selo tom="contorno" semPonto title={ms.slice(1).map((m) => m.rotulo).join(' · ')}>+{ms.length - 1}</Selo>}
                      </span>
                      {!curta && <span role="cell">{p.equipe ?? 'Allana'}{p.etapa && <span className="al-t-sub">{p.etapa}</span>}</span>}
                      {!curta && <span role="cell" className="al-num" title="dela / do cliente">{fmt(p.dela)} / {fmt(p.cliente)}</span>}
                      <span role="cell" className="al-num al-t-forte">{brlFino(p.custo)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {q.data && lista.length > ver && (
            <div style={{ display: 'flex', justifyContent: 'center', padding: 14 }}>
              <button type="button" className="al-btn" onClick={() => setVer((v) => v + PAGINA)}>Mostrar mais {fmt(Math.min(PAGINA, lista.length - ver))} de {fmt(lista.length - ver)}</button>
            </div>
          )}
          <p className="al-cartao-rodape" style={{ margin: 0, padding: '12px 20px 14px' }}>
            <b>Mensagens</b> = dela / do cliente no período. <b>Custo</b> = o que a conversa do cliente gastou do saldo nos dias do período
            (extrato da Allana, conferido {haQuanto(q.data?.custo.sincronizadoEm)}). Telefone com o meio escondido.
          </p>
        </Cartao>
        {pessoa && <PainelConversa key={pessoa.id} p={pessoa} aoFechar={() => setAberta(null)} />}
      </div>
    </div>
  );
}
