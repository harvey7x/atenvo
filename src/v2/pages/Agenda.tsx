/* ATENDIMENTO › AGENDA (26/11, "igual" ao sistema que a Reviza usava antes). Dia, semana, mês e lista; clicar abre os detalhes
   (marcar como feita, cliente faltou, cancelar, editar, abrir a conversa).
   29/11 (dono): "a agenda só vai ficar mostrando as ligações" — as que a Iris marca com o cliente (dia e horário que ele escolheu) e
   as que a equipe marca em "Nova ligação". Os presenciais saíram daqui (têm a tela Presenciais); as canceladas não aparecem.
   Endereços: ?reuniao=<id> abre uma; ?nova=1&conversa=<id>&cliente=<nome> já abre "Nova reunião" com o cliente.
   Dados: @/data/agenda (migration 109) e @/data/presenciais. Recurso 'agenda'. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useOrg } from '@/context/OrgContext';
import { useAuth } from '@/context/AuthContext';
import { useOrgUsuarios } from '@/data/atendimento';
import { isRevizaMode } from '@/lib/supabase';
import {
  DURACOES, ROTULO_STATUS, TIPOS_REUNIAO, diaSP, gradeDoMes, horaSP, instanteSP, janelaDaVisao, nomeDiaCurto, nomeTipo, posicaoNaGrade,
  rotuloPeriodo, semanaDe, somaDias, useApagarReuniao, useReunioes, useSalvarReuniao, validarReuniao,
  type NovaReuniao, type Reuniao, type StatusReuniao, type TipoReuniao,
} from '@/data/agenda';
import { useBuscaContatos } from '@/data/contatos';
import { comoReuniao, foneBR, LIGACOES_REAL, useLigacoes, useResultadoLigacao } from '@/data/ligacoes';
import { BotaoPrimario, BotaoSec, CardVidro, EstadoErro, ModalV2, Segmentado } from '../components';
import './agenda.css';

type Visao = 'dia' | 'semana' | 'mes' | 'lista';
/** o que o calendário desenha: as reuniões e os presenciais na mesma forma */
interface Item { id: string; titulo: string; tipo: TipoReuniao; inicio: string; duracaoMin: number; cliente: string | null; telefone: string | null; resp: string | null; status: StatusReuniao; r: Reuniao }
const H_INI = 7, H_FIM = 21;
const HORAS = Array.from({ length: H_FIM - H_INI }, (_, i) => `${String(H_INI + i).padStart(2, '0')}:00`);

/** `dentro`: o calendário dentro da tela Ligações (16/12) — sem título próprio e com as ligações que a Allana marcou */
export default function Agenda({ dentro = false }: { dentro?: boolean }) {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const { currentOrg } = useOrg();
  const hoje = diaSP(new Date());
  // celular (03/12): abre no DIA — a semana inteira não cabe em 375px (no computador segue a semana)
  const [visao, setVisao] = useState<Visao>(() => (typeof window !== 'undefined' && window.innerWidth <= 760 ? 'dia' : 'semana'));
  // 29/11 (dono: "o que o Theo agendar tem que aparecer aqui pra gente já"): no sábado e no domingo a semana já abre na próxima (a equipe liga de
  // segunda a sexta, então as ligações marcadas estão lá)
  const inicioPadrao = (() => { const w = new Date(`${hoje}T12:00:00Z`).getUTCDay(); return w === 6 ? somaDias(hoje, 2) : w === 0 ? somaDias(hoje, 1) : hoje; })();
  const [dia, setDia] = useState(inicioPadrao);
  const [soMinhas, setSoMinhas] = useState(false);
  const [editando, setEditando] = useState<NovaReuniao | null>(() => (params.get('nova') ? novaPadrao(hoje, params.get('conversa'), params.get('cliente'), params.get('titulo'), user?.id ?? null) : null));
  const aberto = params.get('reuniao');
  const janela = useMemo(() => janelaDaVisao(visao, dia), [visao, dia]);
  const q = useReunioes(janela.ini, janela.fim);
  const daAllanaQ = useLigacoes(janela.ini, janela.fim, dentro);
  const todas = useMemo<Reuniao[]>(() => [...(q.data ?? []), ...(daAllanaQ.data?.ligacoes ?? []).filter((l) => l.origem === 'allana').map(comoReuniao)], [q.data, daAllanaQ.data]);
  const usuariosQ = useOrgUsuarios();

  const itens = useMemo<Item[]>(() => {
    // só as ligações, sem as canceladas (uma remarcação da Iris cancela a anterior e marca a nova)
    const todos: Item[] = todas.filter((r) => r.tipo === 'ligacao' && r.status !== 'cancelada')
      .map((r) => ({ id: r.id, titulo: dentro && r.clienteNome ? r.clienteNome : r.titulo, tipo: r.tipo, inicio: r.inicio, duracaoMin: r.duracaoMin, cliente: dentro ? r.titulo : r.clienteNome, telefone: r.telefone, resp: r.responsavelNome, status: r.status, r }))
      .sort((a, b) => a.inicio.localeCompare(b.inicio));
    return soMinhas ? todos.filter((i) => i.r.responsavelId === user?.id || i.r.criadoPor === user?.id) : todos;
  }, [todas, soMinhas, user?.id, dentro]);
  const porDia = useMemo(() => { const m = new Map<string, Item[]>(); for (const i of itens) { const d = diaSP(i.inicio); m.set(d, [...(m.get(d) ?? []), i]); } return m; }, [itens]);
  const passo = visao === 'dia' ? 1 : visao === 'semana' ? 7 : visao === 'lista' ? 7 : 0;
  const mover = (n: number) => setDia((d) => (passo ? somaDias(d, n * passo) : somaDias(`${somaDias(`${d.slice(0, 7)}-15`, n * 30).slice(0, 7)}-01`, 0)));
  const abrir = (i: Item) => setParams((p) => { const x = new URLSearchParams(p); x.set('reuniao', i.id); return x; });
  const fecharDetalhe = () => setParams((p) => { const x = new URLSearchParams(p); x.delete('reuniao'); return x; });
  const reuniaoAberta = aberto ? todas.find((r) => r.id === aberto) ?? null : null;
  const marcarEm = (d: string, hora = '09:15') => setEditando(novaPadrao(d, null, null, null, user?.id ?? null, hora));

  return (
    <div className="agd" data-agenda>
      <div className="agd-topo">
        <div className="agd-tit">
          {!dentro && <h2>Agenda</h2>}
          <p>{rotuloPeriodo(visao, dia)}</p>
        </div>
        <div className="agd-ctrl">
          <div className="agd-nav">
            <BotaoSec mini aria-label="Anterior" onClick={() => mover(-1)}>‹</BotaoSec>
            <BotaoSec mini onClick={() => setDia(inicioPadrao)}>Hoje</BotaoSec>
            <BotaoSec mini aria-label="Próximo" onClick={() => mover(1)}>›</BotaoSec>
          </div>
          <Segmentado<Visao> rotulo="Como ver" valor={visao} aoMudar={setVisao}
            opcoes={[{ valor: 'dia', rotulo: 'Dia' }, { valor: 'semana', rotulo: 'Semana' }, { valor: 'mes', rotulo: 'Mês' }, { valor: 'lista', rotulo: 'Lista' }]} />
          <label className="agd-minhas"><input type="checkbox" checked={soMinhas} onChange={(e) => setSoMinhas(e.target.checked)} /> Só as minhas</label>
          {!dentro && <BotaoPrimario onClick={() => marcarEm(dia === hoje ? hoje : dia)}>＋ Nova ligação</BotaoPrimario>}
        </div>
      </div>

      {q.isError && !q.data ? <CardVidro className="agd-card"><EstadoErro titulo="Não foi possível carregar a agenda" descricao="Houve uma falha na consulta. Tente de novo." aoTentarDeNovo={() => void q.refetch()} /></CardVidro> : (
        <CardVidro className={'agd-card v-' + visao} aria-busy={q.isFetching || undefined}>
          {(visao === 'semana' || visao === 'dia') && (
            <GradeHoras dias={visao === 'dia' ? [dia] : semanaDe(dia)} hoje={hoje} porDia={porDia} aoAbrir={abrir} aoMarcar={marcarEm} />
          )}
          {visao === 'mes' && <Mes dia={dia} hoje={hoje} porDia={porDia} aoAbrir={abrir} aoMarcar={marcarEm} aoVerDia={(d) => { setDia(d); setVisao('dia'); }} />}
          {visao === 'lista' && <Lista itens={itens} hoje={hoje} aoAbrir={abrir} />}
        </CardVidro>
      )}
      <p className="agd-nota">{dentro ? 'Clique num horário vazio para marcar uma ligação. Os presenciais ficam na tela Presenciais.' : 'Aqui ficam as ligações: as que a Iris marca com o cliente, no dia e horário que ele escolheu, e as que a equipe marca. Os presenciais ficam na tela Presenciais.'}</p>

      {reuniaoAberta && <Detalhe r={reuniaoAberta} podeApagar={reuniaoAberta.criadoPor === user?.id || currentOrg.role === 'admin'} aoFechar={fecharDetalhe}
        aoEditar={() => { setEditando({ ...reuniaoAberta }); fecharDetalhe(); }} aoAbrirConversa={(id) => nav('/whatsapp?conversa=' + encodeURIComponent(id))} />}
      {editando && <Editor inicial={editando} usuarios={(usuariosQ.data ?? []).map((u) => ({ id: u.id, nome: u.nome }))} aoFechar={() => { setEditando(null); if (params.get('nova')) setParams((p) => { const x = new URLSearchParams(p); ['nova', 'conversa', 'cliente', 'titulo'].forEach((k) => x.delete(k)); return x; }); }} />}
    </div>
  );
}

export function novaPadrao(dia: string, conversaId: string | null, cliente: string | null, titulo: string | null, resp: string | null, hora = '09:15'): NovaReuniao {
  return { titulo: titulo ?? (cliente ? `Ligação com ${cliente}` : 'Ligação'), tipo: 'ligacao', inicio: instanteSP(dia, hora), duracaoMin: 15, responsavelId: resp, conversaId, clienteNome: cliente, local: null, observacao: null };
}

function Evento({ i, compacto, aoAbrir, estilo }: { i: Item; compacto?: boolean; aoAbrir: (i: Item) => void; estilo?: React.CSSProperties }) {
  return (
    <button type="button" className={`agd-ev t-${i.tipo} s-${i.status}` + (compacto ? ' compacto' : '')} style={estilo} onClick={(e) => { e.stopPropagation(); aoAbrir(i); }}
      title={`${horaSP(i.inicio)} · ${nomeTipo(i.tipo)} · ${i.titulo}${i.cliente ? ' · ' + i.cliente : ''}${i.resp ? ' · ' + i.resp : ''}`}>
      <span className="h num">{horaSP(i.inicio)}</span>
      <span className="t">{i.titulo}</span>
      {!compacto && i.cliente && <span className="c">{i.cliente}</span>}
    </button>
  );
}

/** no mesmo horário (pessoas diferentes), uma ao lado da outra em vez de uma por cima da outra */
export function ladoALado<T extends { inicio: string; duracaoMin: number }>(lista: T[]): { i: T; col: number; n: number }[] {
  const saida: { i: T; col: number; n: number }[] = [];
  let grupo: { i: T; col: number; n: number }[] = [], fins: number[] = [];
  const fecha = () => { grupo.forEach((g) => { g.n = fins.length; }); saida.push(...grupo); grupo = []; fins = []; };
  for (const i of [...lista].sort((a, b) => a.inicio.localeCompare(b.inicio))) {
    const a = Date.parse(i.inicio), b = a + Math.max(i.duracaoMin, 15) * 60_000;
    if (fins.length && fins.every((f) => f <= a)) fecha();
    let col = fins.findIndex((f) => f <= a);
    if (col < 0) { col = fins.length; fins.push(b); } else fins[col] = b;
    grupo.push({ i, col, n: 1 });
  }
  fecha();
  return saida;
}

function GradeHoras({ dias, hoje, porDia, aoAbrir, aoMarcar }: { dias: string[]; hoje: string; porDia: Map<string, Item[]>; aoAbrir: (i: Item) => void; aoMarcar: (dia: string, hora: string) => void }) {
  // abre já nas 8h (as linhas são altas para caber de 15 em 15 minutos)
  const corpo = useRef<HTMLDivElement>(null);
  useEffect(() => { const c = corpo.current; if (c) c.scrollTop = (c.scrollHeight / HORAS.length) * (8 - H_INI); }, []);
  return (
    <div className="agd-grade" style={{ ['--n' as string]: dias.length }}>
      <div className="agd-cab">
        <span />
        {dias.map((d) => <span key={d} className={d === hoje ? 'hoje' : undefined}>{nomeDiaCurto(d)}</span>)}
      </div>
      <div className="agd-corpo" ref={corpo}>
        <div className="agd-horas">{HORAS.map((h) => <span key={h} className="num">{h}</span>)}</div>
        {dias.map((d) => (
          <div key={d} className={'agd-col' + (d === hoje ? ' hoje' : '')}>
            {HORAS.map((h) => <button key={h} type="button" className="agd-slot" aria-label={`Marcar em ${nomeDiaCurto(d)} às ${h}`} onClick={() => aoMarcar(d, h)} />)}
            {ladoALado(porDia.get(d) ?? []).map(({ i, col, n }) => { const p = posicaoNaGrade(i.inicio, i.duracaoMin, H_INI, H_FIM); return <Evento key={i.id} i={i} compacto={i.duracaoMin < 60} aoAbrir={aoAbrir}
              estilo={{ top: `${p.topo}%`, height: `${p.altura}%`, ...(n > 1 ? { left: `calc(${(col / n) * 100}% + 2px)`, right: `calc(${((n - col - 1) / n) * 100}% + 2px)` } : {}) }} />; })}
          </div>
        ))}
      </div>
    </div>
  );
}

function Mes({ dia, hoje, porDia, aoAbrir, aoMarcar, aoVerDia }: { dia: string; hoje: string; porDia: Map<string, Item[]>; aoAbrir: (i: Item) => void; aoMarcar: (d: string) => void; aoVerDia: (d: string) => void }) {
  const g = gradeDoMes(dia); const mes = dia.slice(0, 7);
  return (
    <div className="agd-mes">
      <div className="agd-mes-cab">{['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'].map((s) => <span key={s}>{s}</span>)}</div>
      {g.map((sem) => (
        <div key={sem[0]} className="agd-mes-sem">
          {sem.map((d) => { const l = porDia.get(d) ?? []; return (
            <div key={d} className={'agd-mes-dia' + (d.slice(0, 7) !== mes ? ' fora' : '') + (d === hoje ? ' hoje' : '')} onDoubleClick={() => aoMarcar(d)}>
              <button type="button" className="n num" onClick={() => aoVerDia(d)} aria-label={`Ver o dia ${nomeDiaCurto(d)}`}>{Number(d.slice(8))}</button>
              {l.slice(0, 3).map((i) => <Evento key={i.id} i={i} compacto aoAbrir={aoAbrir} />)}
              {l.length > 3 && <button type="button" className="mais" onClick={() => aoVerDia(d)}>+{l.length - 3}</button>}
            </div>
          ); })}
        </div>
      ))}
    </div>
  );
}

function Lista({ itens, hoje, aoAbrir }: { itens: Item[]; hoje: string; aoAbrir: (i: Item) => void }) {
  const grupos = useMemo(() => { const m = new Map<string, Item[]>(); for (const i of itens) { const d = diaSP(i.inicio); m.set(d, [...(m.get(d) ?? []), i]); } return [...m.entries()]; }, [itens]);
  if (!grupos.length) return <p className="agd-vazio">Nenhuma ligação marcada neste período.</p>;
  return (
    <div className="agd-lista">
      {grupos.map(([d, l]) => (
        <section key={d}>
          <h4>{d === hoje ? 'Hoje · ' : ''}{nomeDiaCurto(d)}</h4>
          <ul>{l.map((i) => (
            <li key={i.id}><button type="button" className={`agd-lin t-${i.tipo} s-${i.status}`} onClick={() => aoAbrir(i)}>
              <span className="h num">{horaSP(i.inicio)}</span>
              <span className="tp">{nomeTipo(i.tipo)}</span>
              <span className="t">{i.titulo}{i.cliente ? <small> · {i.cliente}</small> : null}</span>
              <span className="r">{i.resp ?? '—'}</span>
              <span className="st">{i.status !== 'marcada' ? ROTULO_STATUS[i.status] : ''}</span>
            </button></li>
          ))}</ul>
        </section>
      ))}
    </div>
  );
}

function Detalhe({ r, podeApagar, aoFechar, aoEditar, aoAbrirConversa }: { r: Reuniao; podeApagar: boolean; aoFechar: () => void; aoEditar: () => void; aoAbrirConversa: (id: string) => void }) {
  // 16/12: o resultado passa pelo servidor (guarda quem marcou e quando), para as da Agenda e para as da Allana
  const st = useResultadoLigacao(); const apagar = useApagarReuniao();
  const [erro, setErro] = useState('');
  const [copiado, setCopiado] = useState(false);
  const [confirmaExcluir, setConfirmaExcluir] = useState(false);
  const daAllana = r.id.startsWith('allana:');
  const mudar = (s: StatusReuniao) => st.mutate({ origem: daAllana ? 'allana' : 'agenda', id: r.id.replace('allana:', ''), resultado: s === 'feita' ? 'realizada' : s === 'faltou' ? 'nao_atendeu' : s }, { onSuccess: aoFechar, onError: (e) => setErro((e as Error).message) });
  const fim = new Date(new Date(r.inicio).getTime() + r.duracaoMin * 60_000).toISOString();
  // a ligação que a Allana (antes, a Iris) marcou com o cliente: o horário foi ele quem escolheu
  const quemMarcou = /^Marcada pela (Iris|Allana)/.exec(r.observacao ?? '')?.[1] ?? null;
  const assunto = (r.observacao ?? '').replace(/^Marcada pela [^:]+:\s*/, '').replace(/^./, (c) => c.toUpperCase()) || null;
  const copiar = () => { if (!r.telefone) return; void navigator.clipboard?.writeText(foneBR(r.telefone)).then(() => { setCopiado(true); window.setTimeout(() => setCopiado(false), 1800); }).catch(() => {}); };
  return (
    <ModalV2 aberto aoFechar={aoFechar} titulo={r.titulo} largura={540}
      rodape={<div className="agd-dt-rodape">
        {podeApagar && !daAllana && (confirmaExcluir
          ? <span className="agd-dt-excluir">Excluir esta ligação?
              <BotaoSec mini onClick={() => apagar.mutate(r.id, { onSuccess: aoFechar, onError: (e) => setErro((e as Error).message) })} disabled={apagar.isPending}>Sim, excluir</BotaoSec>
              <BotaoSec mini onClick={() => setConfirmaExcluir(false)}>Não</BotaoSec></span>
          : <button type="button" className="agd-dt-lnk perigo" onClick={() => setConfirmaExcluir(true)}>Excluir</button>)}
        <span className="agd-dt-esp" />
        {!daAllana && <BotaoSec onClick={aoEditar}>Editar</BotaoSec>}
        <BotaoSec onClick={aoFechar}>Fechar</BotaoSec>
      </div>}>
      <div className="agd-dt">
        <div className="agd-dt-topo">
          <div className="agd-dt-quando">
            <span className="agd-dt-dia">{diaPorExtenso(r.inicio)}</span>
            <span className="agd-dt-hora num">{horaSP(r.inicio)} – {horaSP(fim)}</span>
          </div>
          <span className={'agd-sit st-' + r.status}><i aria-hidden />{ROTULO_STATUS[r.status]}</span>
        </div>
        {quemMarcou && <p className="agd-dt-origem"><IcoIris /> Agendada pela {quemMarcou === 'Iris' ? 'Iris IA' : 'Allana'} — o horário foi escolhido pelo próprio cliente.</p>}

        <dl className="agd-dt-info">
          {r.clienteNome && <div><dt>Cliente</dt><dd><span className="agd-dt-forte">{r.clienteNome}</span>
            {r.conversaId && <button type="button" className="agd-dt-lnk" onClick={() => aoAbrirConversa(r.conversaId!)}>Abrir a conversa</button>}</dd></div>}
          {r.telefone && <div><dt>Telefone</dt><dd><span className="num agd-dt-forte">{foneBR(r.telefone)}</span>
            <button type="button" className="agd-dt-lnk" onClick={copiar}>{copiado ? 'Copiado' : 'Copiar'}</button></dd></div>}
          <div><dt>Responsável</dt><dd>{r.responsavelNome ?? 'Sem responsável'}</dd></div>
          {assunto && <div><dt>Assunto</dt><dd>{assunto}</dd></div>}
          {r.local && <div><dt>Onde</dt><dd>{r.local}</dd></div>}
        </dl>

        <section className="agd-dt-res" aria-label="Resultado da ligação">
          <h4>Resultado da ligação</h4>
          {r.status === 'marcada' ? (
            <div className="agd-dt-opcoes">
              <button type="button" className="agd-op ok" onClick={() => mudar('feita')} disabled={st.isPending}><IcoOk /><span><b>Ligação realizada</b><small>Falei com o cliente</small></span></button>
              <button type="button" className="agd-op" onClick={() => mudar('faltou')} disabled={st.isPending}><IcoSemResposta /><span><b>Não atendeu</b><small>O cliente não atendeu</small></span></button>
              <button type="button" className="agd-op ruim" onClick={() => mudar('cancelada')} disabled={st.isPending}><IcoCancelar /><span><b>Cancelar ligação</b><small>Não vai acontecer</small></span></button>
            </div>
          ) : (
            <div className="agd-dt-feito">
              <span>Registrado como <b>{ROTULO_STATUS[r.status].toLowerCase()}</b>.</span>
              <button type="button" className="agd-dt-lnk" onClick={() => mudar('marcada')} disabled={st.isPending}>Voltar para agendada</button>
            </div>
          )}
        </section>
        {erro && <p className="agd-erro" role="alert">{erro}</p>}
      </div>
    </ModalV2>
  );
}

export function Editor({ inicial, usuarios, aoFechar }: { inicial: NovaReuniao; usuarios: { id: string; nome: string }[]; aoFechar: () => void }) {
  const salvar = useSalvarReuniao();
  const [f, setF] = useState<NovaReuniao>(inicial);
  const [diaF, setDiaF] = useState(diaSP(inicial.inicio));
  const [horaF, setHoraF] = useState(horaSP(inicial.inicio));
  const [erro, setErro] = useState('');
  // 16/12: ligação nova sem conversa aberta → escolhe o cliente pelo nome ou telefone (é dele que vem o número)
  const escolheCliente = !isRevizaMode && !inicial.id && !inicial.conversaId;
  const muda = (p: Partial<NovaReuniao>) => { setF((x) => ({ ...x, ...p })); setErro(''); };
  // 29/11 (dono: "verificar a agenda da pessoa… se já tiver uma no mesmo horário… 15 minutinhos depois… pra não colidir")
  const doDia = useReunioes(instanteSP(diaF || diaSP(new Date()), '00:00'), instanteSP(somaDias(diaF || diaSP(new Date()), 1), '00:00'));
  const daAllanaQ = useLigacoes(instanteSP(diaF || diaSP(new Date()), '00:00'), instanteSP(somaDias(diaF || diaSP(new Date()), 1), '00:00'), !isRevizaMode);
  const conflito = useMemo(() => {
    if (f.tipo !== 'ligacao' || !f.responsavelId || !diaF || !/^\d{2}:\d{2}$/.test(horaF)) return null;
    const l = [...(doDia.data ?? []).filter((r) => r.tipo === 'ligacao'), ...(daAllanaQ.data?.ligacoes ?? []).filter((x) => x.origem === 'allana' && x.forma === 'ligacao').map(comoReuniao)];
    return horarioLivre(l, f.responsavelId, instanteSP(diaF, horaF), f.duracaoMin, f.id ?? null);
  }, [doDia.data, daAllanaQ.data, f.tipo, f.responsavelId, f.duracaoMin, f.id, diaF, horaF]);
  const gravar = () => {
    const r = { ...f, inicio: instanteSP(diaF, horaF), responsavelNome: usuarios.find((u) => u.id === f.responsavelId)?.nome ?? null };
    const e = validarReuniao(r); if (e) { setErro(e); return; }
    if (!isRevizaMode && !f.responsavelId) { setErro('Escolha quem vai ligar.'); return; }
    if (conflito && !isRevizaMode) { setErro(`Deixe 15 minutos entre uma ligação e outra. O próximo horário livre é ${conflito.livre}${conflito.outroDia ? ` (${nomeDiaCurto(conflito.outroDia)})` : ''}.`); return; }
    salvar.mutate(r, { onSuccess: aoFechar, onError: (x) => setErro((x as Error).message) });
  };
  return (
    <ModalV2 aberto aoFechar={aoFechar} titulo={f.id ? 'Editar' : 'Nova ligação'} largura={520}
      rodape={<><BotaoSec onClick={aoFechar} disabled={salvar.isPending}>Cancelar</BotaoSec><BotaoPrimario onClick={gravar} disabled={salvar.isPending}>{salvar.isPending ? 'Salvando…' : 'Salvar'}</BotaoPrimario></>}>
      <div className="agd-form">
        {escolheCliente && (f.contatoId ? (
          <p className="campo larga agd-cli agd-cli-sel"><span>Cliente: <b>{f.clienteNome}</b>{f.telefone ? <> · <span className="num">{foneBR(f.telefone)}</span></> : null}</span>
            <button type="button" className="agd-dt-lnk" onClick={() => muda({ contatoId: null, clienteNome: null, telefone: null })}>Trocar</button></p>
        ) : <BuscaCliente aoEscolher={(c) => muda({ contatoId: c.id, clienteNome: c.nome, telefone: c.telefone, titulo: /^Ligação( com .*)?$/.test(f.titulo.trim()) ? `Ligação com ${c.nome}`.slice(0, 120) : f.titulo })} />)}
        <label className="campo larga"><span>Assunto</span><input className="inp" value={f.titulo} maxLength={120} autoFocus={!escolheCliente} placeholder="Ex.: ligar para ajudar a baixar o histórico" onChange={(e) => muda({ titulo: e.target.value })} /></label>
        {isRevizaMode && <label className="campo"><span>Tipo</span>
          <select className="inp" value={f.tipo} onChange={(e) => muda({ tipo: e.target.value as TipoReuniao })}>{TIPOS_REUNIAO.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}</select></label>}
        <label className="campo"><span>{isRevizaMode ? 'Quem faz' : 'Quem liga'}</span>
          <select className="inp" value={f.responsavelId ?? ''} onChange={(e) => muda({ responsavelId: e.target.value || null })}>
            <option value="">{isRevizaMode ? 'Sem responsável' : 'Escolha'}</option>{usuarios.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
          </select></label>
        <label className="campo"><span>Dia</span><input className="inp" type="date" value={diaF} onChange={(e) => setDiaF(e.target.value)} /></label>
        <label className="campo"><span>Hora</span><input className="inp" type="time" step={300} value={horaF} onChange={(e) => setHoraF(e.target.value)} /></label>
        <label className="campo"><span>Quanto dura</span>
          <select className="inp" value={f.duracaoMin} onChange={(e) => muda({ duracaoMin: Number(e.target.value) })}>{(DURACOES.includes(f.duracaoMin) ? DURACOES : [...DURACOES, f.duracaoMin].sort((a, b) => a - b)).map((d) => <option key={d} value={d}>{d < 60 ? `${d} min` : d % 60 ? `${Math.floor(d / 60)} h ${d % 60} min` : `${d / 60} h`}</option>)}</select></label>
        {isRevizaMode && <label className="campo"><span>Onde (opcional)</span><input className="inp" value={f.local ?? ''} maxLength={200} placeholder="Escritório, telefone, link da chamada…" onChange={(e) => muda({ local: e.target.value })} /></label>}
        {conflito && (
          <div className="campo larga agd-conflito" role="status">
            <span><b>{usuarios.find((u) => u.id === f.responsavelId)?.nome ?? 'Esta pessoa'}</b> já tem uma ligação às {conflito.ocupado}. O próximo horário livre é <b>{conflito.livre}</b>{conflito.outroDia ? ` (${nomeDiaCurto(conflito.outroDia)})` : ''}.</span>
            <BotaoSec mini onClick={() => { if (conflito.outroDia) setDiaF(conflito.outroDia); setHoraF(conflito.livre); }}>Usar {conflito.livre}</BotaoSec>
          </div>
        )}
        {f.clienteNome && !escolheCliente && <p className="campo larga agd-cli">Cliente: <b>{f.clienteNome}</b></p>}
        <label className="campo larga"><span>Observação (opcional)</span><textarea className="inp" rows={2} maxLength={1000} value={f.observacao ?? ''} onChange={(e) => muda({ observacao: e.target.value })} /></label>
      </div>
      {erro && <p className="agd-erro" role="alert">{erro}</p>}
    </ModalV2>
  );
}

function BuscaCliente({ aoEscolher }: { aoEscolher: (c: { id: string; nome: string; telefone: string | null }) => void }) {
  const [t, setT] = useState('');
  const q = useBuscaContatos(t);
  const demo = !LIGACOES_REAL;
  const achados = demo ? (t.trim().length > 1 ? [{ id: 'demo', nome: t.trim(), telefone: '5551990000000' }] : [])
    : (q.data ?? []).slice(0, 6).map((c) => ({ id: c.id, nome: c.nome || c.tel || 'Cliente', telefone: c.tel || null }));
  return (
    <div className="campo larga">
      <label htmlFor="agd-busca-cli">Cliente</label>
      <input id="agd-busca-cli" className="inp" value={t} autoFocus autoComplete="off" placeholder="Nome ou telefone do cliente" onChange={(e) => setT(e.target.value)} />
      {achados.length > 0 && <ul className="agd-achados">{achados.map((c) => (
        <li key={c.id}><button type="button" onClick={() => aoEscolher(c)}><b>{c.nome}</b>{c.telefone && <span className="num">{foneBR(c.telefone)}</span>}</button></li>
      ))}</ul>}
      {!demo && t.trim().length > 1 && q.isSuccess && achados.length === 0 && <small>Nenhum cliente encontrado.</small>}
    </div>
  );
}

/** "Segunda-feira, 30 de novembro" */
function diaPorExtenso(iso: string): string {
  const t = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso));
  return t.replace(/^./, (c) => c.toUpperCase());
}
const svg = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
const IcoOk = () => <svg {...svg}><path d="M20 6 9 17l-5-5" /></svg>;
const IcoSemResposta = () => <svg {...svg}><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" /><path d="m16 2 6 6M22 2l-6 6" /></svg>;
const IcoCancelar = () => <svg {...svg}><circle cx="12" cy="12" r="9" /><path d="m15 9-6 6M9 9l6 6" /></svg>;
const IcoIris = () => <svg {...svg} width={14} height={14}><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" /></svg>;

/** A agenda do atendente (29/11): o horário escolhido bate com outra ligação marcada dele? Devolve a que ocupa e o próximo horário livre,
 *  andando de 15 em 15 min (o mesmo jeito da Iris no banco); passou das 16h45, o próximo dia útil às 9h15 (sábado e domingo não). */
function horarioLivre(lista: Reuniao[], resp: string, inicioIso: string, durMin: number, ignorar: string | null): { ocupado: string; livre: string; outroDia: string | null } | null {
  const minhas = lista.filter((r) => r.responsavelId === resp && r.status === 'marcada' && r.id !== ignorar);
  const bate = (t: number) => minhas.find((r) => { const a = Date.parse(r.inicio); return a < t + durMin * 60_000 && a + r.duracaoMin * 60_000 > t; });
  let t = Date.parse(inicioIso);
  const primeira = bate(t);
  if (!primeira) return null;
  const dia0 = diaSP(inicioIso);
  for (let i = 0; i < 80 && bate(t); i++) {
    t += 15 * 60_000;
    const h = horaSP(new Date(t).toISOString());
    if (h > '16:45') {   // 29/11 (dono): ligações das 9h15 às 17h
      let d = somaDias(diaSP(new Date(t).toISOString()), 1);
      while ([0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay())) d = somaDias(d, 1);
      t = Date.parse(instanteSP(d, '09:15'));
    }
  }
  const iso = new Date(t).toISOString();
  return { ocupado: horaSP(primeira.inicio), livre: horaSP(iso), outroDia: diaSP(iso) !== dia0 ? diaSP(iso) : null };
}
