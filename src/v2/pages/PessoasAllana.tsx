/* ============================================================================
   PESSOAS QUE A ALLANA ATENDEU (dono 18/12: "não preciso só de números. Preciso saber as pessoas que ela atendeu,
   quais foram, se são reais… qual foi o custo para esse atendimento, como foram as conversas").
   No visual da tela Contatos da Allana: grupos no topo, busca e filtros em pílula, tabela com iniciais, situação em
   etiqueta colorida e custo; ao clicar no cliente, o painel lateral com as últimas mensagens, o custo do cliente e o
   botão que abre a conversa no Atenvo. O filtro, a busca, a ordem e o cliente aberto ficam no endereço
   (?filtro=visita&q=…&ordem=custo&cliente=…): os números da Visão geral abrem aqui e o "voltar" da conversa devolve a tela.
   Dados: allana_pessoas e allana_conversa_previa (src/data/allanaCustos.ts). Títulos de coluna centralizados.
   Revisão 18/12: "Última mensagem" de verdade, "com quem está" pelo atendente atual, painel em gaveta abaixo de 1000px,
   tabela esmaecida enquanto troca o período, linha acessível por teclado.
   ============================================================================ */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
const ehOrdem = (v: string | null): v is Ordem => v === 'recentes' || v === 'custo' || v === 'mensagens';
const comQuem = (p: Pessoa) => p.equipe ?? (p.allanaAtiva ? 'Allana' : 'Sem atendente');

/* os grupos do topo (como na tela Contatos da Allana) e os outros filtros em pílula. "Atendidos" é o mesmo número da
   Visão geral; "Todos do período" (quem só teve custo, só fechou, só veio…) virou pílula */
const GRUPOS: Filtro[] = ['atendidos', 'qualificados', 'visita', 'ligacao', 'fechou', 'nao_elegivel'];
const CHIPS: Filtro[] = ['todos', 'responderam', 'pararam', 'repassados', 'vieram', 'faltaram', 'sem_registro', 'desmarcou', 'ligacao_feita', 'nao_atendeu',
  'ligacao_atrasada', 'chamados', 'recuperados', 'avancaram', 'assumiu', 'falha', 'so_custo'];
const COLUNAS = 'minmax(190px, 1.7fr) minmax(90px, .9fr) 96px minmax(170px, 1.6fr) minmax(100px, 1fr) 118px 84px';
/** com o painel da conversa AO LADO, a tabela fica só com o essencial */
const COLUNAS_CURTAS = 'minmax(170px, 1.6fr) 92px minmax(130px, 1.3fr) 80px';
/** abaixo disso o painel não cabe ao lado: abre por cima (gaveta) */
const LARGURA_LADO = 1000;

/* ---------------------------------------------------------------- o painel lateral */
const QUEM: Record<string, string> = { allana: 'Allana', cliente: 'Cliente', equipe: 'Equipe', robo: 'Robô', nota: 'Nota' };
function PainelConversa({ p, aoFechar }: { p: Pessoa; aoFechar: () => void }) {
  const nav = useNavigate();
  const q = useConversaPrevia(p.conversa);
  const custos = q.data?.custos ?? [];
  const totalCliente = custos.reduce((s, c) => s + c.custo, 0);
  const visiveis = custos.slice(0, 8);
  const resto = custos.slice(8);
  const ms = marcos(p);
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titulo.current?.focus(); }, []);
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
          <b ref={titulo} tabIndex={-1} role="heading" aria-level={2}>{p.nome ?? 'Sem nome'}</b>
          <small>{p.tel ?? '—'}{p.numero ? ` · ${p.numero}` : ''}</small>
          <span className="al-selos">{ms.slice(0, 4).map((m) => <Selo key={m.rotulo} tom={TOM[m.tom]}>{m.rotulo}</Selo>)}</span>
        </div>
        <button type="button" className="al-fechar" onClick={aoFechar} aria-label="Fechar"><Icone nome="fechar" /></button>
      </div>
      <div className="al-lado-corpo">
        <dl className="al-fatos" style={{ margin: 0 }}>
          <div><dt>Mensagens da Allana</dt><dd>{fmt(p.dela)}</dd></div>
          <div><dt>Mensagens do cliente</dt><dd>{fmt(p.cliente)}</dd></div>
          <div><dt>Mensagens da equipe</dt><dd>{fmt(p.equipeMsgs)}</dd></div>
        </dl>
        <div>
          <h4>Com quem está</h4>
          <div className="al-caixa">
            <div className="al-linha">
              <span className="al-l-nome">{comQuem(p)}<small>{p.etapa ?? 'sem etapa'}{p.repassadaPara && p.repassadaEm ? ` · ela repassou para ${p.repassadaPara} em ${quando(p.repassadaEm)}` : ''}</small></span>
              <em>última mensagem da Allana: {quando(p.ultDela)}</em>
            </div>
          </div>
        </div>
        <div>
          <h4>Últimas mensagens</h4>
          {!p.conversa && <Vazio texto="Este cliente não tem conversa no Atenvo." />}
          {p.conversa && q.isLoading && <Esqueleto altura={180} raio={12} />}
          {q.isError && <Vazio icone="alerta" texto={q.error instanceof Error ? q.error.message : 'Não abriu a conversa.'} />}
          {q.data && !q.data.mensagens.length && <Vazio texto="Sem mensagens nesta conversa." />}
          {q.data && q.data.mensagens.length > 0 && (
            <div className="al-msgs">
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
          <h4>Custo deste cliente</h4>
          <div className="al-caixa" style={{ marginBottom: 8 }}>
            <div className="al-linha"><span className="al-l-nome">Custo no período</span><b>{brlFino(p.custo)}</b></div>
            {q.data && <div className="al-linha"><span className="al-l-nome">Desde o começo<small>todas as conversas do cliente</small></span><b>{brlFino(totalCliente)}</b></div>}
          </div>
          {q.data && (custos.length
            ? (
              <div className="al-mini-tab al-tab" role="table" aria-label="Custo do cliente por dia">
                <div className="al-tl al-tcab" role="row"><span role="columnheader">Dia</span><span role="columnheader">Por quê</span><span role="columnheader">Custo</span></div>
                {visiveis.map((c, i) => (
                  <div key={i} className="al-tl" role="row"><span role="cell" className="al-num">{c.dia.slice(8, 10)}/{c.dia.slice(5, 7)}</span><span role="cell">{c.motivo}</span><span role="cell" className="al-num">{brlFino(c.custo)}</span></div>
                ))}
                {resto.length > 0 && (
                  <div className="al-tl" role="row"><span role="cell" /><span role="cell" className="al-t-mudo">+ {fmt(resto.length)} {resto.length === 1 ? 'lançamento anterior' : 'lançamentos anteriores'}</span><span role="cell" className="al-num">{brlFino(resto.reduce((s, c) => s + c.custo, 0))}</span></div>
                )}
                <div className="al-tl al-tpe" role="row"><span role="cell" /><span role="cell">Total desde o começo</span><span role="cell" className="al-num">{brlFino(totalCliente)}</span></div>
              </div>
            )
            : <Vazio texto="Nenhum gasto ligado a este cliente." />)}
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

/** a largura da tela Pessoas (o painel só fica AO LADO quando cabe) */
function useLargura() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(() => (typeof window === 'undefined' ? 1440 : window.innerWidth - 120));
  useEffect(() => {
    const el = ref.current; if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/* ---------------------------------------------------------------- a tela */
const PAGINA = 50;
export default function PessoasAllana() {
  const per = usePeriodoAllana();
  const q = usePessoasAllana(per.de, per.ate);
  const [url, setUrl] = useSearchParams();
  const filtro: Filtro = ehFiltro(url.get('filtro')) ? (url.get('filtro') as Filtro) : 'todos';
  const busca = url.get('q') ?? '';
  const ordem: Ordem = ehOrdem(url.get('ordem')) ? (url.get('ordem') as Ordem) : 'recentes';
  const aberta = url.get('cliente');
  const mudar = useCallback((m: Partial<Record<'filtro' | 'q' | 'ordem' | 'cliente', string | null>>) => {
    setUrl((atual) => {
      const n = new URLSearchParams(atual);
      for (const [k, v] of Object.entries(m)) { if (v == null || v === '' || (k === 'filtro' && v === 'todos') || (k === 'ordem' && v === 'recentes')) n.delete(k); else n.set(k, v); }
      return n;
    }, { replace: true });
  }, [setUrl]);
  const [ver, setVer] = useState(PAGINA);
  const setFiltro = (f: Filtro) => { mudar({ filtro: f }); setVer(PAGINA); };
  const [caixa, largura] = useLargura();
  const linhaAberta = useRef<string | null>(null);

  const velho = !!q.data && (q.data.de !== per.de || q.data.ate !== per.ate);   // trocou o período e ainda não chegou
  const todas = q.data?.pessoas ?? [];
  const lista = useMemo(() => filtrarPessoas(todas, filtro, busca, ordem), [todas, filtro, busca, ordem]);
  const contagem = useMemo(() => Object.fromEntries(FILTROS.map((f) => [f.k, contarFiltro(todas, f.k)])) as Record<Filtro, number>, [todas]);
  const custoLista = lista.reduce((s, p) => s + p.custo, 0);
  const pessoa = aberta ? todas.find((p) => p.id === aberta) ?? null : null;
  const rotPeriodo = rotuloPeriodo(per.de, per.ate, per.hoje);
  const aoLado = largura >= LARGURA_LADO;
  const curta = !!pessoa && aoLado;
  const cols = curta ? COLUNAS_CURTAS : COLUNAS;
  const n = (k: Filtro) => (q.data && !velho ? fmt(contagem[k] ?? 0) : '—');
  const custo = q.data?.custo;
  const fechar = useCallback(() => {
    const id = linhaAberta.current;
    mudar({ cliente: null });
    // o foco volta para a linha do cliente
    if (id) window.setTimeout(() => document.querySelector<HTMLElement>(`[data-pessoa="${CSS.escape(id)}"]`)?.focus(), 0);
  }, [mudar]);
  const abrirLinha = (p: Pessoa) => { if (aberta === p.id) fechar(); else { linhaAberta.current = p.id; mudar({ cliente: p.id }); } };

  const campoData = (k: 'de' | 'ate', rot: string) => (
    <label>{rot} <input className="al-campo al-num" type="date" value={per.pers[k]} min={per.inicio} max={per.hoje}
      onChange={(e) => { const v = e.target.value; if (v) per.setPers((p) => ({ ...p, [k]: v })); }} /></label>
  );
  const painel = pessoa && <PainelConversa key={pessoa.id} p={pessoa} aoFechar={fechar} />;

  return (
    <div className="al-pagina" ref={caixa}>
      <Cabecalho titulo="Pessoas atendidas"
        sub={<>Cada cliente que a Allana atendeu {rotPeriodo === 'hoje' ? 'hoje' : `de ${rotPeriodo}`}: o que aconteceu, com quem está, as mensagens e quanto custou. Clique no cliente para ler a conversa.</>}
        acoes={<>
          {per.escolha === 'personalizado' && (
            <div className="al-datas">
              {campoData('de', 'De')}{campoData('ate', 'até')}
              {per.cortado && <span className="al-dica">mostrando no máximo 93 dias</span>}
            </div>
          )}
          <Seg rotulo="Período" valor={per.escolha} aoMudar={(v) => { per.setEscolha(v); setVer(PAGINA); }} opcoes={OPCOES_PERIODO} />
        </>} />

      {q.isError && !q.data && <Erro texto={q.error instanceof Error ? q.error.message : 'Não foi possível carregar os clientes.'} aoTentar={() => void q.refetch()} />}

      <div className={'al-grupos' + (velho ? ' al-velho' : '')} role="group" aria-label="Grupos de clientes" aria-busy={velho || undefined}>
        {GRUPOS.map((k) => (
          <button key={k} type="button" className="al-grupo" aria-pressed={filtro === k} onClick={() => setFiltro(filtro === k ? 'todos' : k)}>
            {rotuloFiltro(k)}<b>{n(k)}</b>
          </button>
        ))}
      </div>

      <div className={'al-divide' + (pessoa && aoLado ? ' al-com-lado' : '')}>
        <Cartao semPad aria-label="Clientes que a Allana atendeu">
          <div className="al-ferr">
            <label className="al-busca">
              <Icone nome="busca" />
              <input className="al-campo" type="search" placeholder="Buscar por nome, final do telefone, atendente ou etapa"
                value={busca} onChange={(e) => { mudar({ q: e.target.value }); setVer(PAGINA); }} aria-label="Buscar cliente" />
            </label>
            <label className="al-ordem">Ordenar
              <select className="al-campo" value={ordem} onChange={(e) => mudar({ ordem: e.target.value })}>
                <option value="recentes">Mais recentes</option>
                <option value="custo">Maior custo</option>
                <option value="mensagens">Mais mensagens</option>
              </select>
            </label>
            <span className="al-grow" />
            <Atualizando ativo={q.isFetching} />
            <span className="al-ferr-n">
              {velho ? <>trocando o período…</> : <>
                <b className="al-num">{fmt(lista.length)}</b> {lista.length === 1 ? 'cliente' : 'clientes'} · custo <b className="al-num">{brl(custoLista)}</b>
                {lista.length > 0 && <> · média <b className="al-num">{brlFino(custoLista / lista.length)}</b></>}
              </>}
            </span>
          </div>
          <div className="al-chips" role="group" aria-label="Mais filtros">
            {CHIPS.map((k) => (
              <button key={k} type="button" className="al-chip" aria-pressed={filtro === k} onClick={() => setFiltro(filtro === k ? 'todos' : k)}
                disabled={velho || (!!q.data && !contagem[k] && filtro !== k)}>
                {rotuloFiltro(k)} <span>{q.data && !velho ? fmt(contagem[k] ?? 0) : ''}</span>
              </button>
            ))}
          </div>

          {!q.data && !q.isError && <div style={{ padding: '0 16px 16px' }}><Esqueleto altura={320} raio={12} /></div>}
          {q.data && (
            <div className="al-tab-rolar">
              <div className={'al-tab' + (velho ? ' al-velho' : '')} role="table" aria-label="Clientes que a Allana atendeu" aria-busy={velho || undefined} style={curta ? { minWidth: 0 } : undefined}>
                <div className="al-tl al-tcab" role="row" style={{ gridTemplateColumns: cols }}>
                  <span role="columnheader">Cliente</span>{!curta && <span role="columnheader">Número</span>}<span role="columnheader">Última mensagem</span>
                  <span role="columnheader">Situação</span>{!curta && <><span role="columnheader">Com quem está</span><span role="columnheader">Mensagens</span></>}
                  <span role="columnheader">Custo</span>
                </div>
                {!lista.length && <Vazio icone="busca" titulo="Ninguém aqui" texto={`Nenhum cliente com esse filtro${busca ? ' e essa busca' : ''} no período.`} />}
                {lista.slice(0, ver).map((p) => {
                  const ms = marcos(p);
                  const abre = aberta === p.id;
                  return (
                    <div key={p.id} className="al-tl" role="row" tabIndex={0} aria-selected={abre} data-pessoa={p.id} style={{ gridTemplateColumns: cols }}
                      onClick={() => abrirLinha(p)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirLinha(p); } }}
                      title="Ver a conversa e o custo">
                      <span role="cell" className="al-pessoa">
                        <span className="al-ini">{iniciais(p.nome)}</span>
                        <span className="al-pessoa-tx"><b>{p.nome ?? 'Sem nome'}</b><small>{p.tel ?? '—'}</small></span>
                      </span>
                      {!curta && <span role="cell" className="al-t-mudo">{p.numero ?? '—'}</span>}
                      <span role="cell" className="al-num">{quando(p.ultMsg ?? p.ult ?? p.pri)}</span>
                      <span role="cell" className="al-selos">
                        {ms[0] ? <Selo tom={TOM[ms[0].tom]}>{ms[0].rotulo}</Selo> : <span className="al-t-mudo">—</span>}
                        {ms[1] && <Selo tom={TOM[ms[1].tom]}>{ms[1].rotulo}</Selo>}
                        {ms.length > 2 && <Selo tom="contorno" semPonto title={ms.slice(2).map((m) => m.rotulo).join(' · ')}>+{ms.length - 2}</Selo>}
                      </span>
                      {!curta && <span role="cell">{comQuem(p)}{p.etapa && <span className="al-t-sub">{p.etapa}</span>}</span>}
                      {!curta && <span role="cell" className="al-num">{fmt(p.dela)} Allana<span className="al-t-sub">{fmt(p.cliente)} cliente{p.equipeMsgs ? ` · ${fmt(p.equipeMsgs)} equipe` : ''}</span></span>}
                      <span role="cell" className="al-num al-t-forte">{brlFino(p.custo)}</span>
                    </div>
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
            {custo && !velho && <><b>Gasto total do período {brl(custo.total)}</b> = clientes {brl(custo.comCliente)} + fora de clientes {brl(custo.total - custo.comCliente)} (a Allana respondendo a equipe, avisos, montagem e testes). </>}
            <b>Mensagens</b> = da Allana, do cliente e da equipe no período. <b>Custo</b> = o que as conversas do cliente gastaram do saldo nos dias do período
            (extrato da Allana, conferido {haQuanto(custo?.sincronizadoEm)}). Telefone com o meio escondido.
          </p>
        </Cartao>
        {pessoa && aoLado && painel}
      </div>
      {pessoa && !aoLado && createPortal(<div className="v2"><div className="aal al-gaveta" onClick={(e) => { if (e.target === e.currentTarget) fechar(); }}>{painel}</div></div>, document.body)}
    </div>
  );
}
