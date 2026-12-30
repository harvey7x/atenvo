/* LIGAÇÕES (dono 16/12: "uma tela muito boa pra gente se organizar… os números dos clientes que marcaram o horário"; depois: "mais
   profissional, mais organizada, mais inteligente"). No Atenvo, fica no endereço da Agenda. Três partes:
   · Dia: a régua com os horários, a fila em grupos (atrasadas, próximas, feitas) e a ficha do cliente escolhido. A ficha abre sozinha na
     ligação da vez e traz o resumo da Allana, o que falta de documento e os dois resultados; não atendeu, sugere quando tentar de novo.
   · Calendário: a Agenda de antes. · Controle: por atendente, quem ninguém ligou e a que horas os clientes atendem.
   15 minutos entre uma ligação e outra do mesmo atendente: quem garante é o servidor (migration 20261216220000).
   Dados e contas: @/data/ligacoes. O aviso flutuante nas outras telas
   (shell/AvisoLigacao) foi REMOVIDO em 30/12 a pedido do dono — a fila vive só nesta tela. */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useOrgUsuarios } from '@/data/atendimento';
import { lerResumo, ROTULO_ETIQUETA } from '@/data/allanaDia';
import { diaSP, horaSP, instanteSP, minutoSP, rotuloPeriodo, semanaDe, somaDias, useSalvarReuniao, type NovaReuniao } from '@/data/agenda';
import {
  agrupar, aPartirDoInicio, AVISO_FORTE_MIN, AVISO_GRUPO, contar, daVez, faixaDoDia, falaQuando, foneBR, INICIO_CONTROLE, janelaDoDia, LIGACOES_REAL, linkTel, melhorHora, minutosAte, pedidoDiferente, porAtendente, situacao, sugerir,
  useHorasAtende, useLigacoes, useRemarcarLigacao, useResultadoLigacao, vagaLivre, type Ligacao, type Numeros, type StatusLigacao,
} from '@/data/ligacoes';
import { BotaoMini, BotaoPrimario, CardVidro, EstadoErro, EstadoVazio, Segmentado, Skeleton } from '../components';
import Agenda, { Editor, novaPadrao } from './Agenda';
import './presenciais.css';
import './ligacoes.css';

type Parte = 'hoje' | 'calendario' | 'controle';
type Periodo = 'dia' | 'semana' | 'mes';
type Janelas = Record<string, [string, string]>;
const chave = (l: Ligacao) => l.origem + l.id;
const maiuscula = (t: string) => t.replace(/^./, (c) => c.toUpperCase());
const horaCurta = (h: string) => `${Number(h.slice(0, 2))}h${h.slice(3) === '00' ? '' : h.slice(3)}`;

function useAgora() {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setAgora(Date.now()), 10_000); return () => window.clearInterval(t); }, []);
  return agora;
}

export default function Ligacoes() {
  const [params] = useSearchParams();
  const { user } = useAuth();
  const agora = useAgora();
  const hoje = diaSP(new Date(agora));
  // os endereços de sempre (?reuniao=, ?nova=1) abrem no calendário, que é quem mostra o detalhe e o formulário
  const pedeCalendario = !!(params.get('reuniao') || params.get('nova'));
  const [parte, setParte] = useState<Parte>(pedeCalendario ? 'calendario' : 'hoje');
  useEffect(() => { if (pedeCalendario) setParte('calendario'); }, [pedeCalendario]);
  const [dia, setDia] = useState(LIGACOES_REAL && hoje < INICIO_CONTROLE ? INICIO_CONTROLE : hoje);
  const [editando, setEditando] = useState<NovaReuniao | null>(null);
  const usuariosQ = useOrgUsuarios();
  const doDiaQ = useLigacoes(...janelaDoDia(dia));
  /** abre o formulário já no primeiro horário livre de quem vai ligar */
  const nova = (l?: Ligacao) => {
    const d = dia < hoje ? hoje : dia;
    const quem = l?.atendente_id ?? user?.id ?? null;
    const ocupadas = (doDiaQ.data?.ligacoes ?? []).filter((x) => x.status === 'marcada' && (quem ? x.atendente_id === quem || (x.meu && quem === user?.id) : x.meu));
    const livre = vagaLivre(ocupadas, Math.max(Date.now() + 60_000, Date.parse(instanteSP(d, '00:00'))), (quem && doDiaQ.data?.janelas?.[quem]) || undefined);
    setEditando(novaPadrao(diaSP(livre), l?.conversa_id ?? null, l?.cliente ?? null, null, quem, horaSP(livre)));
  };

  return (
    <div className="lig" data-ligacoes>
      <header className="pr-cab sobe">
        <div>
          <h2>Ligações</h2>
          <p>Quem ligar, a que horas e o que aconteceu em cada ligação.</p>
        </div>
        <div className="acoes">
          <Segmentado<Parte> rotulo="Ver" valor={parte} aoMudar={setParte}
            opcoes={[{ valor: 'hoje', rotulo: 'Dia' }, { valor: 'calendario', rotulo: 'Calendário' }, { valor: 'controle', rotulo: 'Controle' }]} />
          <BotaoPrimario onClick={() => nova()}>＋ Nova ligação</BotaoPrimario>
        </div>
      </header>

      {parte === 'hoje' && <Dia dia={dia} hoje={hoje} agora={agora} aoDia={setDia} aoMarcarDeNovo={nova} aoNova={() => nova()} />}
      {parte === 'calendario' && <Agenda dentro />}
      {parte === 'controle' && <Controle hoje={hoje} agora={agora} />}

      {editando && <Editor inicial={editando} usuarios={(usuariosQ.data ?? []).map((u) => ({ id: u.id, nome: u.nome }))} aoFechar={() => setEditando(null)} />}
    </div>
  );
}

/* ================= o dia ================= */
function Dia({ dia, hoje, agora, aoDia, aoMarcarDeNovo, aoNova }: { dia: string; hoje: string; agora: number; aoDia: (d: string) => void; aoMarcarDeNovo: (l: Ligacao) => void; aoNova: () => void }) {
  const q = useLigacoes(...janelaDoDia(dia));
  // as dos últimos 5 dias que ninguém marcou: ficam no fim, fechadas, para não encobrir o dia
  const antesQ = useLigacoes(instanteSP(somaDias(hoje, -5), '00:00'), instanteSP(hoje, '00:00'), dia === hoje);
  const marcar = useResultadoLigacao();
  const [de, setDe] = useState<string>('eu'); // 'eu' · 'todos' · nome do atendente (só o administrador troca)
  const [sel, setSel] = useState<string | null>(null); // null = a da vez
  const [feita, setFeita] = useState<{ l: Ligacao; texto: string; desfaz: boolean } | null>(null); // o que acabou de mudar e saiu da frente
  const fichaRef = useRef<HTMLDivElement>(null);
  useEffect(() => { setSel(null); setFeita(null); }, [dia, de]);

  const admin = !!q.data?.eh_admin;
  const vale = (l: Ligacao) => (!admin || de === 'eu' ? l.meu : de === 'todos' ? true : (l.atendente ?? 'Sem atendente') === de);
  const todas = useMemo(() => aPartirDoInicio(q.data?.ligacoes ?? []), [q.data]);
  const doDia = todas.filter(vale);
  const paraTras = dia === hoje ? aPartirDoInicio(antesQ.data?.ligacoes ?? []).filter((l) => l.status === 'marcada' && vale(l)) : [];
  const nomes = useMemo(() => [...new Set(todas.map((l) => l.atendente ?? 'Sem atendente'))].sort(), [todas]);
  const g = agrupar(doDia, agora);
  const quem = admin && de === 'todos';
  const aberta = [...doDia, ...paraTras].find((l) => chave(l) === sel) ?? daVez(doDia) ?? doDia[0] ?? null;

  const escolher = (l: Ligacao) => {
    setSel(chave(l)); setFeita(null); marcar.reset();
    // no celular a ficha fica em cima da fila: leva até ela
    const f = fichaRef.current;
    if (f && f.getBoundingClientRect().top < 0) f.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  const dar = (l: Ligacao, resultado: StatusLigacao) => marcar.mutate({ origem: l.origem, id: l.id, resultado }, {
    onSuccess: () => {
      // realizada: passa sozinho para a próxima · não atendeu: fica nela, para marcar a nova tentativa
      setSel(resultado === 'realizada' ? null : chave(l));
      setFeita(resultado === 'realizada' ? { l, texto: 'ligação realizada', desfaz: true } : null);
    },
  });

  if (q.isError && !q.data) return <CardVidro><EstadoErro titulo="Não foi possível carregar as ligações" descricao="Houve uma falha na consulta. Tente de novo." aoTentarDeNovo={() => void q.refetch()} /></CardVidro>;
  const grupo = (titulo: string, l: Ligacao[], tom?: string) => l.length > 0 && (
    <section className="lig-grupo" data-tom={tom}>
      <h4>{titulo}<span className="num">{l.length}</span></h4>
      <ol>{l.map((x) => <Linha key={chave(x)} l={x} agora={agora} quem={quem} escolhida={!!aberta && chave(aberta) === chave(x)} aoEscolher={() => escolher(x)} />)}</ol>
    </section>
  );
  return (
    <div className="lig-corpo">
      <CardVidro className="lig-dia">
        <div className="lig-dia-cab">
          <div className="lig-nav">
            <BotaoMini aria-label="Dia anterior" onClick={() => aoDia(somaDias(dia, -1))}>‹</BotaoMini>
            <BotaoMini aria-label="Próximo dia" onClick={() => aoDia(somaDias(dia, 1))}>›</BotaoMini>
            <h3>{maiuscula(rotuloPeriodo('dia', dia))}</h3>
            {dia !== hoje && <button type="button" className="lig-lnk" onClick={() => aoDia(hoje)}>Voltar para hoje</button>}
          </div>
          {admin && (
            <select className="inp lig-de" aria-label="De quem são as ligações" value={de} onChange={(e) => setDe(e.target.value)}>
              <option value="eu">Minhas ligações</option><option value="todos">Toda a equipe</option>
              {nomes.map((x) => <option key={x} value={x}>{x}</option>)}
              {!['eu', 'todos', ...nomes].includes(de) && <option value={de}>{de}</option>}
            </select>
          )}
        </div>
        {!q.data ? <div className="lig-espera"><Skeleton largura="60%" /><Skeleton largura="100%" /></div> : (
          <>
            <Resumo n={contar(doDia, agora)} />
            {doDia.length > 0 && <Regua l={doDia} agora={dia === hoje ? agora : null} porPessoa={quem} janelas={q.data.janelas ?? {}} escolhida={aberta ? chave(aberta) : null} aoEscolher={escolher} />}
          </>
        )}
      </CardVidro>

      {q.data && (doDia.length + paraTras.length === 0
        ? <CardVidro><EstadoVazio titulo="Nenhuma ligação neste dia" descricao={LIGACOES_REAL && dia < INICIO_CONTROLE ? `O controle de ligações começa em ${INICIO_CONTROLE.slice(8)}/${INICIO_CONTROLE.slice(5, 7)}. As de antes ficam no Calendário.` : 'Quando um cliente combinar um horário, a ligação aparece aqui.'} acao={{ rotulo: '＋ Nova ligação', onClick: aoNova }} /></CardVidro>
        : (
          <div className="lig-grade">
            <CardVidro className="lig-fila">
              {grupo('Atrasadas', g.atrasadas, 'ruim')}
              {grupo(dia === hoje ? 'Próximas' : 'Marcadas', g.proximas)}
              {grupo('Feitas', g.feitas)}
              {doDia.length === 0 && <p className="lig-nada">Nenhuma ligação marcada para hoje.</p>}
              {paraTras.length > 0 && (
                <details className="lig-grupo lig-tras" open={paraTras.some((l) => chave(l) === sel) || undefined}>
                  <summary>Dias anteriores, sem resultado<span className="num">{paraTras.length}</span></summary>
                  <ol>{paraTras.map((x) => <Linha key={chave(x)} l={x} agora={agora} comDia quem={quem} escolhida={!!aberta && chave(aberta) === chave(x)} aoEscolher={() => escolher(x)} />)}</ol>
                </details>
              )}
            </CardVidro>
            <div className="lig-ficha-col" ref={fichaRef}>
              {feita && (
                <p className="lig-feita" role="status"><IcOk /><span><b>{feita.l.cliente}</b>: {feita.texto}.</span>
                  {feita.desfaz && <button type="button" className="lig-lnk" disabled={marcar.isPending} onClick={() => dar(feita.l, 'marcada')}>Desfazer</button>}</p>
              )}
              {marcar.isError && <p className="lig-erro" role="alert">{(marcar.error as Error).message}</p>}
              {aberta ? <Ficha key={chave(aberta)} l={aberta} agora={agora} hoje={hoje} janelas={q.data.janelas ?? {}} daVez={sel === null} indo={marcar.isPending} aoDar={(r) => dar(aberta, r)} aoOutroHorario={() => aoMarcarDeNovo(aberta)}
                aoMudou={(iso) => { setSel(null); setFeita({ l: aberta, texto: `mudou para ${falaQuando(iso, agora)}`, desfaz: false }); }}
                aoProxima={aberta.status !== 'marcada' && daVez(doDia) ? () => setSel(null) : undefined} />
                : <CardVidro><EstadoVazio titulo="Nada para ligar hoje" descricao="Escolha uma ligação dos dias anteriores para marcar o resultado." /></CardVidro>}
            </div>
          </div>
        ))}
    </div>
  );
}

/* o dia numa linha: quantas já foram e o que falta */
function Resumo({ n }: { n: Numeros }) {
  const futuras = n.faltam - n.atrasadas;
  return (
    <div className="lig-resumo">
      <p className="lig-resumo-t"><b className="num">{n.feitas}</b> de <b className="num">{n.marcadas}</b> {n.marcadas === 1 ? 'ligação feita' : 'ligações feitas'}</p>
      <ul>
        <li data-c="ok"><b className="num">{n.realizadas}</b> {n.realizadas === 1 ? 'realizada' : 'realizadas'}</li>
        <li data-c="nao"><b className="num">{n.naoAtendidas}</b> {n.naoAtendidas === 1 ? 'não atendida' : 'não atendidas'}</li>
        <li data-c="ruim" data-zero={!n.atrasadas || undefined}><b className="num">{n.atrasadas}</b> {n.atrasadas === 1 ? 'atrasada' : 'atrasadas'}</li>
        <li data-c="vem"><b className="num">{futuras}</b> por vir</li>
      </ul>
    </div>
  );
}

/* a régua: cada bloco é uma ligação no seu horário; o risco é a hora de agora; o listrado é fora do horário de quem liga */
function Regua({ l, agora, porPessoa, janelas, escolhida, aoEscolher }: { l: Ligacao[]; agora: number | null; porPessoa: boolean; janelas: Janelas; escolhida: string | null; aoEscolher: (l: Ligacao) => void }) {
  const [a, b] = faixaDoDia(l), total = b - a;
  const pos = (m: number) => `${((Math.min(Math.max(m, a), b) - a) / total) * 100}%`;
  const horas = Array.from({ length: total / 60 + 1 }, (_, i) => a + i * 60);
  const mAgora = agora === null ? null : minutoSP(new Date(agora).toISOString());
  const faixas = porPessoa ? [...new Set(l.map((x) => x.atendente ?? 'Sem atendente'))].sort().map((nome) => ({ nome, l: l.filter((x) => (x.atendente ?? 'Sem atendente') === nome) })) : [{ nome: '', l }];
  const min = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
  return (
    <div className="lig-regua" data-pessoas={porPessoa || undefined} style={{ '--horas': total / 60 } as CSSProperties}>
      <div className="lig-regua-h" aria-hidden>{horas.map((h) => <span key={h} className="num" style={{ left: pos(h) }}>{h / 60}h</span>)}</div>
      {faixas.map((f) => {
        const j = f.l.every((x) => x.atendente_id === f.l[0].atendente_id) && f.l[0].atendente_id ? janelas[f.l[0].atendente_id] : undefined;
        return (
          <div className="lig-faixa" key={f.nome}>
            {porPessoa && <span className="lig-faixa-n">{f.nome}</span>}
            <div className="lig-trilho">
              {j && min(j[0]) > a && <i className="lig-fora" style={{ left: 0, width: pos(min(j[0])) }} title={`Antes do horário de ${f.l[0].atendente}`} />}
              {j && min(j[1]) + 15 < b && <i className="lig-fora" style={{ left: pos(min(j[1]) + 15), right: 0 }} title={`Depois do horário de ${f.l[0].atendente}`} />}
              {f.l.map((x) => {
                const m = minutoSP(x.quando), st = x.status !== 'marcada' ? x.status : agora !== null && situacao(x, agora).tom === 'atrasada' ? 'atrasada' : 'vem';
                return <button key={chave(x)} type="button" className="lig-bloco num" data-st={st} aria-pressed={escolhida === chave(x)} style={{ left: pos(m), width: `${(Math.max(x.duracao, 15) / total) * 100}%` }}
                  onClick={() => aoEscolher(x)} title={`${horaSP(x.quando)} · ${x.cliente}`} aria-label={`${horaSP(x.quando)}, ${x.cliente}`}>{horaSP(x.quando)}</button>;
              })}
              {mAgora !== null && mAgora >= a && mAgora <= b && <i className="lig-agora" style={{ left: pos(mAgora) }} aria-hidden />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Linha({ l, agora, quem, comDia, escolhida, aoEscolher }: { l: Ligacao; agora: number; quem: boolean; comDia?: boolean; escolhida: boolean; aoEscolher: () => void }) {
  const s = situacao(l, agora);
  const falta = l.status === 'marcada' && lerResumo(l.resumo).etiquetas.includes('falta');
  const d = diaSP(l.quando);
  return (
    <li>
      <button type="button" className="lig-lin" aria-pressed={escolhida} data-st={l.status} data-tom={l.status === 'marcada' ? s.tom : undefined} onClick={aoEscolher}>
        <span className="lig-lin-h num">{horaSP(l.quando)}{comDia && <small>{d.slice(8)}/{d.slice(5, 7)}</small>}</span>
        <span className="lig-lin-q">
          <b>{l.cliente}</b>
          <small>{l.telefone ? <span className="num">{foneBR(l.telefone)}</span> : 'Sem número'}{quem && <span>{l.atendente ?? 'Sem atendente'}</span>}{falta && <span className="lig-falta">{ROTULO_ETIQUETA.falta}</span>}</small>
        </span>
        <span className="lig-lin-s">{l.status === 'realizada' ? <><IcOk />Realizada</> : l.status === 'nao_atendeu' ? <><IcNao />Não atendeu</> : comDia ? '' : s.texto}</span>
      </button>
    </li>
  );
}

/* ================= a ficha do cliente ================= */
function Ficha({ l, agora, hoje, janelas, daVez: vez, indo, aoDar, aoOutroHorario, aoProxima, aoMudou }: {
  aoProxima?: () => void; aoMudou: (iso: string) => void; l: Ligacao; agora: number; hoje: string; janelas: Janelas; daVez: boolean; indo: boolean; aoDar: (r: StatusLigacao) => void; aoOutroHorario: () => void;
}) {
  const nav = useNavigate();
  const [mudando, setMudando] = useState(false);
  const s = situacao(l, agora), aberta = l.status === 'marcada', mensagem = l.forma === 'mensagem';
  const pediu = pedidoDiferente(l), janela = l.atendente_id ? janelas[l.atendente_id] : undefined;
  const forte = aberta && l.meu && !mensagem && diaSP(l.quando) === hoje && minutosAte(l.quando, agora) <= -AVISO_FORTE_MIN;
  const fora = aberta && janela && (horaSP(l.quando) < janela[0] || horaSP(l.quando) > janela[1]);
  const etiquetas = lerResumo(l.resumo).etiquetas, vezes = l.sem_resposta ?? 0;
  const rotulo = l.status === 'realizada' ? 'Ligação realizada' : l.status === 'nao_atendeu' ? 'Não atendeu' : s.tom === 'calmo' ? (vez ? 'Próxima ligação' : 'Ligação marcada') : !l.meu ? (s.tom === 'atrasada' ? 'Ninguém ligou ainda' : 'É a hora desta ligação') : mensagem ? 'Chame agora' : 'Ligue agora';
  return (
    <CardVidro className="lig-ficha" data-st={l.status} data-tom={aberta ? s.tom : undefined}>
      <div className="lig-ficha-cab">
        <div className="lig-ficha-q">
          <span className="lig-ficha-rot">{rotulo}</span>
          <h3>{l.cliente}</h3>
          {l.telefone ? <p className="lig-fone"><a className="num" href={linkTel(l.telefone)}>{foneBR(l.telefone)}</a><Copiar texto={foneBR(l.telefone)} /></p>
            : <p className="lig-sem">Sem número de telefone. Peça o número na conversa.</p>}
        </div>
        <div className="lig-ficha-h">
          <b className="num">{horaSP(l.quando)}</b>
          <small>{aberta ? s.texto : l.resultado_em ? `marcado às ${horaSP(l.resultado_em)}${l.resultado_por ? ` por ${l.resultado_por}` : ''}` : maiuscula(falaQuando(l.quando, agora).split(' às ')[0])}</small>
        </div>
      </div>

      {forte && <p className="lig-ameaca" role="alert">{AVISO_GRUPO}</p>}

      {aberta && (
        <div className="lig-res-par" data-futura={diaSP(l.quando) > hoje || undefined}>
          <button type="button" className="lig-res ok" disabled={indo} onClick={() => aoDar('realizada')}><IcOk />Ligação realizada</button>
          <button type="button" className="lig-res nao" disabled={indo} onClick={() => aoDar('nao_atendeu')}><IcNao />Não atendeu</button>
        </div>
      )}
      {l.status === 'nao_atendeu' && <Horarios l={l} agora={agora} hoje={hoje} janela={janela} modo="de-novo" aoOutroHorario={aoOutroHorario} />}
      {aberta && mudando && <Horarios l={l} agora={agora} hoje={hoje} janela={janela} modo="mudar" aoFechar={() => setMudando(false)} aoMudou={aoMudou} />}

      {l.resumo && (
        <section className="lig-sobre">
          <h4>Resumo da Allana</h4>
          <p>{l.resumo}</p>
        </section>
      )}
      <dl className="lig-dados">
        {etiquetas.length > 0 && <div><dt>Situação</dt><dd>{etiquetas.map((e) => <span key={e} className="lig-etq" data-e={e}>{ROTULO_ETIQUETA[e]}</span>)}</dd></div>}
        {vezes > 0 && <div><dt>Tentativas</dt><dd>Já não atendeu {vezes === 1 ? 'uma vez' : `${vezes} vezes`} nos últimos 30 dias</dd></div>}
        {l.assunto && l.assunto !== `Ligação com ${l.cliente}` && <div><dt>Assunto</dt><dd>{maiuscula(l.assunto)}</dd></div>}
        {pediu && <div><dt>O cliente pediu</dt><dd><span className="num">{pediu}</span>. Passou para <span className="num">{horaSP(l.quando)}</span> porque já havia outra ligação.</dd></div>}
        <div><dt>Quem liga</dt><dd>{l.atendente ?? 'Sem atendente'}{fora && <span className="lig-alerta"> (fora do horário, que é das {horaCurta(janela[0])} às {horaCurta(janela[1])})</span>}</dd></div>
        {l.marcado_por && <div><dt>Marcada por</dt><dd>{l.marcado_por}</dd></div>}
      </dl>

      <div className="lig-pe">
        {l.conversa_id && <BotaoMini onClick={() => nav(`/whatsapp?conversa=${encodeURIComponent(l.conversa_id!)}`)}>Abrir a conversa</BotaoMini>}
        {aberta && !mudando && <BotaoMini onClick={() => setMudando(true)}>Mudar o horário</BotaoMini>}
        {!aberta && <BotaoMini disabled={indo} onClick={() => aoDar('marcada')}>Desfazer o resultado</BotaoMini>}
        {aoProxima && <BotaoMini className="lig-prox" onClick={aoProxima}>Ir para a próxima ligação ›</BotaoMini>}
      </div>
    </CardVidro>
  );
}

/* os horários livres num clique: marca a nova tentativa (não atendeu) ou muda a que ainda vai acontecer */
function Horarios({ l, agora, hoje, janela, modo, aoFechar, aoOutroHorario, aoMudou }: { aoMudou?: (iso: string) => void; l: Ligacao; agora: number; hoje: string; janela?: [string, string]; modo: 'de-novo' | 'mudar'; aoFechar?: () => void; aoOutroHorario?: () => void }) {
  const { user } = useAuth();
  const semanaQ = useLigacoes(instanteSP(hoje, '00:00'), instanteSP(somaDias(hoje, 7), '00:00'));
  const horasQ = useHorasAtende();
  const salvar = useSalvarReuniao(), remarcar = useRemarcarLigacao();
  const [quando, setQuando] = useState({ dia: diaSP(l.quando) < hoje ? hoje : diaSP(l.quando), hora: horaSP(l.quando) });
  const todas = semanaQ.data?.ligacoes ?? [];
  const mesmo = (x: Ligacao) => (l.conversa_id ? x.conversa_id === l.conversa_id : !!l.telefone && x.telefone === l.telefone);
  const jaTem = modo === 'de-novo' ? todas.find((x) => x.status === 'marcada' && mesmo(x) && Date.parse(x.quando) > Date.parse(l.quando)) : undefined;
  const ocupadas = todas.filter((x) => x.status === 'marcada' && chave(x) !== chave(l) && (l.atendente_id ? x.atendente_id === l.atendente_id || x.atendente === l.atendente : x.meu));
  // de minuto em minuto a sugestão anda; arredondada, não pisca
  const base = Math.floor(agora / 60_000) * 60_000;
  const sugestoes = semanaQ.data && !horasQ.isLoading ? sugerir({ agora: base, ocupadas, janela, horas: horasQ.data ?? [], original: l.quando }) : [];
  const indo = salvar.isPending || remarcar.isPending;
  const erro = (salvar.error ?? remarcar.error) as Error | null;
  const marcar = (iso: string) => {
    if (modo === 'mudar') { remarcar.mutate({ origem: l.origem, id: l.id, quando: iso }, { onSuccess: () => { aoFechar?.(); aoMudou?.(iso); } }); return; }
    const n = novaPadrao(diaSP(iso), l.conversa_id, l.cliente, null, l.atendente_id ?? user?.id ?? null, horaSP(iso));
    salvar.mutate({ ...n, contatoId: l.contato_id ?? undefined, telefone: l.telefone ?? undefined, responsavelNome: l.atendente });
  };
  if (jaTem) return <p className="lig-jatem" role="status"><IcOk /><span>Nova ligação marcada para <b>{falaQuando(jaTem.quando, agora)}</b>.</span></p>;
  return (
    <section className="lig-horarios">
      <h4>{modo === 'mudar' ? 'Mudar para' : 'Quando tentar de novo'}</h4>
      {!sugestoes.length ? <Skeleton largura="100%" /> : (
        <div className="lig-sug">{sugestoes.map((x) => (
          <button key={x.quando} type="button" disabled={indo} onClick={() => marcar(x.quando)}><b>{maiuscula(falaQuando(x.quando, agora))}</b><small>{x.motivo}</small></button>
        ))}</div>
      )}
      {modo === 'mudar' ? (
        <form className="lig-outro" onSubmit={(e) => { e.preventDefault(); if (quando.dia && quando.hora) marcar(instanteSP(quando.dia, quando.hora)); }}>
          <input className="inp" type="date" aria-label="Dia" min={hoje} required value={quando.dia} onChange={(e) => setQuando({ ...quando, dia: e.target.value })} />
          <input className="inp" type="time" aria-label="Hora" step={900} required value={quando.hora} onChange={(e) => setQuando({ ...quando, hora: e.target.value })} />
          <BotaoMini type="submit" disabled={indo}>Salvar</BotaoMini>
          <button type="button" className="lig-lnk" onClick={aoFechar}>Fechar</button>
        </form>
      ) : <button type="button" className="lig-lnk" onClick={aoOutroHorario}>Escolher outro horário</button>}
      <p className="lig-nota">O cliente não é avisado pelo sistema. Combine o horário com ele na conversa.</p>
      {erro && <p className="lig-erro" role="alert">{erro.message}</p>}
    </section>
  );
}

/* ================= o controle ================= */
function Controle({ hoje, agora }: { hoje: string; agora: number }) {
  const [per, setPer] = useState<Periodo>('dia');
  const [ini, fim] = useMemo<[string, string]>(() => {
    if (per === 'dia') return janelaDoDia(hoje);
    if (per === 'semana') { const s = semanaDe(hoje); return [instanteSP(s[0], '00:00'), instanteSP(somaDias(s[6], 1), '00:00')]; }
    const p = `${hoje.slice(0, 7)}-01`; return [instanteSP(p, '00:00'), instanteSP(`${somaDias(p, 32).slice(0, 7)}-01`, '00:00')];
  }, [per, hoje]);
  const q = useLigacoes(ini, fim);
  const l = aPartirDoInicio(q.data?.ligacoes ?? []);
  const linhas = porAtendente(l, agora);
  const semLigar = agrupar(l, agora).atrasadas.reverse();
  if (q.isError && !q.data) return <CardVidro><EstadoErro titulo="Não foi possível carregar o controle" descricao="Houve uma falha na consulta. Tente de novo." aoTentarDeNovo={() => void q.refetch()} /></CardVidro>;
  return (
    <div className="lig-corpo">
      <CardVidro className="lig-dia">
        <div className="lig-dia-cab">
          <h3>{maiuscula(rotuloPeriodo(per, hoje))}</h3>
          <Segmentado<Periodo> rotulo="Período" valor={per} aoMudar={setPer} opcoes={[{ valor: 'dia', rotulo: 'Hoje' }, { valor: 'semana', rotulo: 'Semana' }, { valor: 'mes', rotulo: 'Mês' }]} />
        </div>
        {!q.data ? <div className="lig-espera"><Skeleton largura="70%" /><Skeleton largura="50%" /></div> : <Resumo n={contar(l, agora)} />}
        {q.data && (linhas.length === 0 ? <EstadoVazio titulo="Nenhuma ligação neste período" descricao="As ligações marcadas aparecem aqui, por atendente." /> : (
          <div className="lig-tab-rola"><table className="mo-tab lig-tab">
            <thead><tr><th className="ini">Atendente</th><th>Marcadas</th><th>Realizadas</th><th>Não atendidas</th><th>Ninguém ligou</th><th>Clientes que atendem</th><th className="lig-tab-b">Andamento</th></tr></thead>
            <tbody>{linhas.map((x) => (
              <tr key={x.nome}>
                <td className="ini"><b>{x.nome}</b></td><td className="num">{x.marcadas}</td><td className="num">{x.realizadas}</td><td className="num">{x.naoAtendidas}</td>
                <td className="num" data-ruim={x.atrasadas > 0 || undefined}>{x.atrasadas}</td><td className="num">{x.feitas ? `${Math.round((x.realizadas / x.feitas) * 100)}%` : 'sem ligação'}</td>
                <td className="lig-tab-b"><span className="lig-barra" role="img" aria-label={`${x.realizadas} realizadas, ${x.naoAtendidas} não atendidas, ${x.atrasadas} sem ligar, ${x.faltam - x.atrasadas} por vir`}>
                  {x.realizadas > 0 && <i data-c="ok" style={{ flexGrow: x.realizadas }} />}{x.naoAtendidas > 0 && <i data-c="nao" style={{ flexGrow: x.naoAtendidas }} />}
                  {x.atrasadas > 0 && <i data-c="ruim" style={{ flexGrow: x.atrasadas }} />}{x.faltam - x.atrasadas > 0 && <i style={{ flexGrow: x.faltam - x.atrasadas }} />}
                </span></td>
              </tr>
            ))}</tbody>
          </table></div>
        ))}
      </CardVidro>
      <div className="lig-par">
        <SemLigar l={semLigar} carregando={!q.data} agora={agora} />
        <HorasAtende />
      </div>
    </div>
  );
}

const MOSTRA = 8;
function SemLigar({ l, carregando, agora }: { l: Ligacao[]; carregando: boolean; agora: number }) {
  const nav = useNavigate();
  const [todas, setTodas] = useState(false);
  return (
    <CardVidro className="lig-quadro">
      <div className="lig-quadro-cab"><h3>Ninguém ligou</h3><p>Passou da hora e ninguém marcou o resultado.</p></div>
      {carregando ? <div className="lig-espera"><Skeleton largura="70%" /></div> : l.length === 0 ? <p className="lig-nada">Tudo em dia neste período.</p> : (
        <ol className="lig-pend">{(todas ? l : l.slice(0, MOSTRA)).map((x) => (
          <li key={chave(x)}>
            <span><b>{x.cliente}</b><small>{x.atendente ?? 'Sem atendente'}</small></span>
            <span className="num">{maiuscula(falaQuando(x.quando, agora))}</span>
            {x.conversa_id ? <button type="button" className="lig-lnk" onClick={() => nav(`/whatsapp?conversa=${encodeURIComponent(x.conversa_id!)}`)}>Conversa</button> : <span />}
          </li>
        ))}</ol>
      )}
      {l.length > MOSTRA && <button type="button" className="lig-lnk lig-mais" onClick={() => setTodas(!todas)}>{todas ? 'Mostrar menos' : `Ver todas (${l.length})`}</button>}
    </CardVidro>
  );
}

function HorasAtende() {
  const q = useHorasAtende();
  const h = q.data ?? [], melhor = melhorHora(h, ['00:00', '23:59']), max = Math.max(1, ...h.map((x) => x.total));
  return (
    <CardVidro className="lig-quadro">
      <div className="lig-quadro-cab"><h3>A que horas os clientes atendem</h3>
        <p>{melhor ? <>O melhor horário é às <b>{melhor.hora}h</b>: {melhor.atendidas} de {melhor.total} atenderam.</> : 'Ligações da equipe nos últimos 60 dias.'}</p></div>
      {!q.data ? <div className="lig-espera"><Skeleton largura="100%" /></div> : h.length === 0 ? <p className="lig-nada">Ainda não há ligações com resultado para comparar.</p> : (
        <>
          <ol className="lig-horas">{h.map((x) => (
            <li key={x.hora} data-melhor={melhor?.hora === x.hora || undefined} title={`${x.hora}h: ${x.atendidas} de ${x.total} atenderam`}>
              <small className="num">{x.atendidas}/{x.total}</small>
              <span style={{ height: `calc((100% - 46px) * ${x.total / max})` }}><i style={{ height: `${(x.atendidas / x.total) * 100}%` }} /></span>
              <b className="num">{x.hora}h</b>
            </li>
          ))}</ol>
          <p className="lig-leg"><span data-c="ok">Atenderam</span><span>Não atenderam</span></p>
        </>
      )}
    </CardVidro>
  );
}

function Copiar({ texto }: { texto: string }) {
  const [ok, setOk] = useState(false);
  useEffect(() => { if (!ok) return; const t = window.setTimeout(() => setOk(false), 1800); return () => window.clearTimeout(t); }, [ok]);
  return <button type="button" className="lig-lnk" onClick={() => void navigator.clipboard?.writeText(texto).then(() => setOk(true)).catch(() => {})}>{ok ? 'Copiado' : 'Copiar'}</button>;
}
const IcOk = () => <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
const IcNao = () => <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg>;
