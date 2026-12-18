/* ============================================================================
   AS PESSOAS QUE A ALLANA ATENDEU E O CUSTO (dono 18/12: "não preciso só de números. Preciso saber as pessoas que ela
   atendeu, quais foram, se são reais. Ex.: ela atendeu 593 clientes — qual foi o custo para esse atendimento, como
   foram as conversas").
   · BlocoCusto: o gasto real do período (extrato do saldo) e quanto saiu cada resultado.
   · ListaPessoas: cada cliente do período, com busca e filtros; ao clicar, as últimas mensagens dela com o cliente,
     o custo da conversa dia a dia e o botão que abre a conversa no Atenvo.
   Dados: src/data/allanaCustos.ts. Títulos centralizados; palavras simples.
   ============================================================================ */
import { forwardRef, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CardVidro, Chip, Chips, EstadoErro, Skeleton } from '../components';
import {
  brl, brlFino, contarFiltro, custoPorResultado, FILTROS, filtrarPessoas, haQuanto, marcos, rotuloFiltro, useConversaPrevia,
  type Filtro, type Ordem, type Pessoa, type PessoasAllana,
} from '@/data/allanaCustos';
import { fmt, type Totais } from '@/data/painelAllana';
import './allanaCustos.css';

const quando = (iso?: string) => (iso
  ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '')
  : '—');

/* ---------------------------------------------------------------- quanto custou */
export function BlocoCusto({ dados, totais, aoAbrir }: { dados: PessoasAllana | undefined; totais: Totais; aoAbrir: (f: Filtro) => void }) {
  if (!dados) return <div className="pa-carregando"><Skeleton altura={110} raio={14} /></div>;
  const c = dados.custo;
  const itens = custoPorResultado(c.total, totais);
  const pessoasComCusto = dados.pessoas.filter((p) => p.custo > 0).length;
  const semCliente = c.outros.reduce((s, o) => s + o.valor, 0) + c.conversaSemCliente;
  return (
    <CardVidro sobe className="pa-sec ac-custo">
      <div className="ac-custo-topo">
        <div className="ac-custo-total">
          <span>Gasto no período</span>
          <b className="num">{brl(c.total)}</b>
          <small>o que saiu do saldo da Allana</small>
        </div>
        <dl className="ac-custo-div">
          <div><dt>Conversas com clientes</dt><dd className="num">{brl(c.comCliente)}</dd><small>{fmt(pessoasComCusto)} clientes · média {brlFino(pessoasComCusto ? c.comCliente / pessoasComCusto : 0)}</small></div>
          <div><dt>Sem cliente</dt><dd className="num">{brl(semCliente)}</dd>
            <small>{c.outros.length ? c.outros.slice(0, 3).map((o) => `${o.motivo.toLowerCase()} ${brl(o.valor)}`).join(' · ') : 'nada'}</small></div>
        </dl>
      </div>
      <div className="ac-res" role="list" aria-label="Quanto custou cada resultado">
        {itens.map((x) => (
          <button key={x.chave} type="button" role="listitem" className="ac-res-i" onClick={() => aoAbrir(x.chave)}
            title={`Ver os ${x.n} clientes`} disabled={!x.n}>
            <span className="ac-res-r">{x.rotulo}</span>
            <b className="num">{x.valor == null ? '—' : brl(x.valor)}</b>
            <small>{fmt(x.n)} no período · ver lista</small>
          </button>
        ))}
      </div>
      <p className="pa-nota">
        <b>Custo por resultado</b> = o gasto do período inteiro (tudo o que saiu do saldo) dividido pelo número de clientes com aquele resultado.
        O custo de <b>cada cliente</b> está na lista abaixo. Extrato da Allana conferido {haQuanto(c.sincronizadoEm)}.
      </p>
    </CardVidro>
  );
}

/* ---------------------------------------------------------------- a prévia de uma conversa */
const QUEM: Record<string, string> = { allana: 'Allana', cliente: 'Cliente', equipe: 'Equipe', robo: 'Robô', nota: 'Nota' };
function PreviaConversa({ p }: { p: Pessoa }) {
  const nav = useNavigate();
  const q = useConversaPrevia(p.conversa);
  const totalConversa = (q.data?.custos ?? []).reduce((s, c) => s + c.custo, 0);
  return (
    <div className="ac-prev">
      <div className="ac-prev-msgs" aria-live="polite">
        <h4>Últimas mensagens</h4>
        {q.isPending && <Skeleton altura={160} raio={10} />}
        {q.isError && <p className="pa-vazio">{q.error instanceof Error ? q.error.message : 'Não abriu a conversa.'}</p>}
        {q.data && !q.data.mensagens.length && <p className="pa-vazio">Sem mensagens nesta conversa.</p>}
        {q.data?.mensagens.map((m, i) => (
          <div key={i} className={`ac-msg ac-msg-${m.quem}`}>
            <span className="ac-msg-q">{m.quem === 'equipe' && m.autor ? m.autor : QUEM[m.quem]} · {quando(m.em)}</span>
            <p>{m.texto ?? `[${m.tipo}]`}</p>
          </div>
        ))}
      </div>
      <div className="ac-prev-lado">
        <h4>Custo desta conversa</h4>
        {q.data && (q.data.custos.length
          ? (
            <table className="ac-prev-custos">
              <thead><tr><th>Dia</th><th>Por quê</th><th>Custo</th></tr></thead>
              <tbody>
                {q.data.custos.slice(0, 8).map((c, i) => (
                  <tr key={i}><td className="num">{c.dia.slice(8, 10)}/{c.dia.slice(5, 7)}</td><td>{c.motivo}</td><td className="num">{brlFino(c.custo)}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={2}>Total desde o começo</td><td className="num">{brlFino(totalConversa)}</td></tr></tfoot>
            </table>
          )
          : <p className="pa-vazio">Nenhum gasto ligado a esta conversa.</p>)}
        <dl className="ac-prev-fatos">
          <div><dt>Mensagens dela no período</dt><dd className="num">{fmt(p.dela)}</dd></div>
          <div><dt>Mensagens do cliente</dt><dd className="num">{fmt(p.cliente)}</dd></div>
          <div><dt>Mensagens da equipe</dt><dd className="num">{fmt(p.equipeMsgs)}</dd></div>
        </dl>
        {p.conversa && (
          <button type="button" className="ac-abrir" onClick={() => nav(`/whatsapp?conversa=${encodeURIComponent(p.conversa!)}`)}>
            Abrir a conversa no Atenvo
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- a lista */
const PAGINA = 50;
const FILTROS_VISIVEIS: Filtro[] = ['todos', 'atendidos', 'responderam', 'qualificados', 'repassados', 'visita', 'vieram', 'faltaram', 'ligacao',
  'fechou', 'nao_elegivel', 'chamados', 'recuperados', 'assumiu', 'so_custo'];

export const ListaPessoas = forwardRef<HTMLDivElement, {
  q: { data?: PessoasAllana; isError: boolean; error: unknown; refetch: () => unknown; isFetching: boolean };
  filtro: Filtro; setFiltro: (f: Filtro) => void;
}>(function ListaPessoas({ q, filtro, setFiltro }, ref) {
  const [busca, setBusca] = useState('');
  const [ordem, setOrdem] = useState<Ordem>('recentes');
  const [ver, setVer] = useState(PAGINA);
  const [aberta, setAberta] = useState<string | null>(null);
  const todas = q.data?.pessoas ?? [];
  const lista = useMemo(() => filtrarPessoas(todas, filtro, busca, ordem), [todas, filtro, busca, ordem]);
  const contagem = useMemo(() => Object.fromEntries(FILTROS.map((f) => [f.k, contarFiltro(todas, f.k)])) as Record<Filtro, number>, [todas]);
  const custoLista = lista.reduce((s, p) => s + p.custo, 0);
  const extra = filtro !== 'todos' && !FILTROS_VISIVEIS.includes(filtro) ? [filtro] : [];

  return (
    <div ref={ref} className="ac-lista-caixa" tabIndex={-1}>
      <CardVidro sobe className="pa-sec ac-lista">
        <div className="ac-barra">
          <input className="inp ac-busca" type="search" placeholder="Buscar por nome, final do telefone, número, atendente ou etapa"
            value={busca} onChange={(e) => { setBusca(e.target.value); setVer(PAGINA); }} aria-label="Buscar cliente" />
          <label className="ac-ordem">Ordenar
            <select className="inp" value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)}>
              <option value="recentes">mais recentes</option>
              <option value="custo">maior custo</option>
              <option value="mensagens">mais mensagens</option>
            </select>
          </label>
        </div>
        <Chips>
          {[...FILTROS_VISIVEIS, ...extra].map((k) => (
            <Chip key={k} ativo={filtro === k} onClick={() => { setFiltro(k); setVer(PAGINA); }}>
              {rotuloFiltro(k)} <span className="ac-chip-n">{fmt(contagem[k] ?? 0)}</span>
            </Chip>
          ))}
        </Chips>
        <p className="ac-resumo">
          <b className="num">{fmt(lista.length)}</b> {lista.length === 1 ? 'cliente' : 'clientes'}
          {filtro !== 'todos' && <> em <b>{rotuloFiltro(filtro)}</b></>} · custo somado <b className="num">{brl(custoLista)}</b>
          {lista.length > 0 && <> · média <b className="num">{brlFino(custoLista / lista.length)}</b> por cliente</>}
          {q.isFetching && <span className="pa-atualizando"> · atualizando…</span>}
        </p>

        {q.isError && !q.data && <EstadoErro descricao={q.error instanceof Error ? q.error.message : 'Não foi possível carregar os clientes.'} aoTentarDeNovo={() => void q.refetch()} />}
        {!q.data && !q.isError && <Skeleton altura={240} raio={12} />}

        {q.data && (
          <div className="ac-tab" role="table" aria-label="Clientes que a Allana atendeu">
            <div className="ac-l ac-cab" role="row">
              <span role="columnheader">Cliente</span><span role="columnheader">Número</span><span role="columnheader">Última fala dela</span>
              <span role="columnheader">O que aconteceu</span><span role="columnheader">Com quem está</span>
              <span role="columnheader">Mensagens</span><span role="columnheader">Custo</span>
            </div>
            {!lista.length && <p className="pa-vazio">Nenhum cliente com esse filtro{busca ? ' e essa busca' : ''}.</p>}
            {lista.slice(0, ver).map((p) => {
              const ms = marcos(p);
              const abre = aberta === p.id;
              return (
                <div key={p.id} className={'ac-item' + (abre ? ' aberta' : '')} role="rowgroup">
                  <button type="button" className="ac-l" role="row" aria-expanded={abre} onClick={() => setAberta(abre ? null : p.id)}>
                    <span className="ac-cli" role="cell"><b>{p.nome ?? 'Sem nome'}</b><small className="num">{p.tel ?? '—'}</small></span>
                    <span role="cell" className="ac-c">{p.numero ?? '—'}</span>
                    <span role="cell" className="ac-c num">{quando(p.ult ?? p.pri)}</span>
                    <span role="cell" className="ac-marcos">
                      {ms.slice(0, 3).map((m) => <i key={m.rotulo} className={`ac-selo ac-${m.tom}`}>{m.rotulo}</i>)}
                      {ms.length > 3 && <i className="ac-selo ac-mais">+{ms.length - 3}</i>}
                    </span>
                    <span role="cell" className="ac-c"><span>{p.equipe ?? 'Allana'}</span>{p.etapa && <small>{p.etapa}</small>}</span>
                    <span role="cell" className="ac-c num" title="dela / do cliente">{fmt(p.dela)} / {fmt(p.cliente)}</span>
                    <span role="cell" className="ac-c num ac-custo-cel">{brlFino(p.custo)}</span>
                  </button>
                  {abre && <PreviaConversa p={p} />}
                </div>
              );
            })}
            {lista.length > ver && (
              <button type="button" className="ac-mais-btn" onClick={() => setVer((v) => v + PAGINA)}>
                Mostrar mais {fmt(Math.min(PAGINA, lista.length - ver))} de {fmt(lista.length - ver)}
              </button>
            )}
          </div>
        )}
        <p className="pa-nota">
          <b>Mensagens</b> = dela / do cliente no período. <b>Custo</b> = o que a conversa do cliente gastou do saldo nos dias do período
          (extrato da Allana). Telefone com o meio escondido; clique no cliente para ler a conversa.
        </p>
      </CardVidro>
    </div>
  );
});
