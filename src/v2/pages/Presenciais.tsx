import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useOrg } from '@/context/OrgContext';
import { useBuscaContatos } from '@/data/contatos';
import {
  PRES_REAL, diaSP, diaTxt, horaTxt, instanteSP, textoPresencial, usePresenciais, useMarcarPresencial,
  useRemarcarPresencial, useDesmarcarPresencial, useComparecimentoPresencial, avisoFaltou, type ResultadoComparecimento, type Comparecimento, type Presencial, type StatusAviso,
} from '@/data/presenciais';
import {
  BadgeStatus, BotaoMini, BotaoPrimario, BotaoSec, CardVidro, ConfirmDialogV2, EstadoErro, EstadoVazio,
  Input, ModalV2, Skeleton, type TomStatus,
} from '../components';
import { formatarTelefone } from '../lib/telefone';
import { Segmentado } from '../components/Segmentado';
import './presenciais.css';

/* setas de traço do mês (no lugar de ‹ › em texto) */
const IcSeta = ({ esq }: { esq?: boolean }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {esq ? <path d="m14.5 6-6 6 6 6" /> : <path d="m9.5 6 6 6-6 6" />}
  </svg>
);

/* ------------------------------------------------------------------
   Presenciais (pedido do dono 29/10): calendário dos atendimentos
   presenciais. Marcar → mensagem no grupo DOCUMENTOS CLIENTES CAF + card em
   "Reunião Marcada"; no dia, às 8h, o lembrete. Remarcar e desmarcar também
   avisam. Os textos vêm do banco; a prévia daqui usa a mesma regra.
   ------------------------------------------------------------------ */

const SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const HORAS = Array.from({ length: (20 - 7) * 4 + 1 }, (_, i) => {
  const min = 7 * 60 + i * 15;
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
});

const AVISO: Record<string, { rotulo: string; tom: TomStatus }> = {
  pendente: { rotulo: 'Avisando o grupo…', tom: 'atencao' },
  enviando: { rotulo: 'Avisando o grupo…', tom: 'atencao' },
  enviado: { rotulo: 'Grupo avisado', tom: 'ok' },
  incerto: { rotulo: 'Aviso pode não ter saído', tom: 'atencao' },
  falhou: { rotulo: 'Aviso não saiu', tom: 'erro' },
  bloqueado: { rotulo: 'Sem aviso no grupo', tom: 'neutro' },
};

const hojeSP = () => diaSP(new Date().toISOString());
const addDia = (dia: string, n: number) => {
  const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
};
/** Grade do mês: começa no domingo antes do dia 1 e vai só até a semana do último dia
    (crítica 12/11: a 6ª linha inteira com dias de dezembro saiu; os dias de fora ficam vazios, como no
    Calendário da Cobrança). */
function grade(mes: string): string[] {
  const um = `${mes}-01`;
  const ini = addDia(um, -new Date(`${um}T12:00:00Z`).getUTCDay());
  const [ano, m] = mes.split('-').map(Number);
  const ultimo = new Date(Date.UTC(ano, m, 0)).toISOString().slice(0, 10);
  const fim = addDia(ultimo, 6 - new Date(`${ultimo}T12:00:00Z`).getUTCDay());
  const n = Math.round((new Date(`${fim}T12:00:00Z`).getTime() - new Date(`${ini}T12:00:00Z`).getTime()) / 86_400_000) + 1;
  return Array.from({ length: n }, (_, i) => addDia(ini, i));
}
const tituloDia = (dia: string) => {
  const t = diaTxt(`${dia}T15:00:00Z`);
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/* ---------- modo demonstração ---------- */
const CLIENTES_DEMO = [
  { id: 'demo-c1', nome: 'Hernani da Silva', telefone: '5551999990001' },
  { id: 'demo-c2', nome: 'Maria Souza', telefone: '5551999990002' },
  { id: 'demo-c3', nome: 'Dorvalino Severo', telefone: '5551999990003' },
  { id: 'demo-c4', nome: 'Rosangela Pereira', telefone: '5551999990004' },
  { id: 'demo-c5', nome: 'Ivone Cardoso', telefone: '5551999990005' },
  { id: 'demo-c6', nome: 'Sebastião Nunes', telefone: '5551999990006' },
  { id: 'demo-c7', nome: 'Terezinha Alves', telefone: '5551999990007' },
  { id: 'demo-c8', nome: 'José Carlos Ferreira', telefone: '5551999990008' },
  { id: 'demo-c9', nome: 'Neusa Martins', telefone: '5551999990009' },
  { id: 'demo-c10', nome: 'Antônio Pereira Lima', telefone: '5551999990010' },
  { id: 'demo-c11', nome: 'Aparecida Rocha', telefone: '5551999990011' },
  { id: 'demo-c12', nome: 'Lourdes Bittencourt', telefone: '5551999990012' },
];
function seedDemo(): Presencial[] {
  const hoje = hojeSP();
  const mk = (i: number, dia: string, hora: string, por: string, aviso: StatusAviso, status: Presencial['status'] = 'marcado', comparecimento: Comparecimento = null): Presencial => ({
    id: `demo-p${i}`, contatoId: CLIENTES_DEMO[i % CLIENTES_DEMO.length].id, clienteNome: CLIENTES_DEMO[i % CLIENTES_DEMO.length].nome, telefone: CLIENTES_DEMO[i % CLIENTES_DEMO.length].telefone,
    quando: instanteSP(dia, hora), observacao: i === 0 ? 'Traz os extratos do banco' : i === 5 ? 'Vem com a filha' : null, status, marcadoPor: por, conversaId: null, aviso,
    comparecimento, comparecimentoPor: comparecimento ? por : null,
  });
  return [
    mk(6, addDia(hoje, -6), '10:00', 'Juliana', 'enviado', 'marcado', 'veio'),
    mk(7, addDia(hoje, -5), '15:00', 'Isadora', 'enviado', 'marcado', 'faltou'),
    mk(8, addDia(hoje, -3), '09:30', 'Giovana', 'enviado', 'marcado', 'veio'),
    mk(9, addDia(hoje, -2), '14:00', 'Juliana', 'enviado', 'marcado', 'faltou'),
    mk(10, addDia(hoje, -1), '11:00', 'Isadora', 'enviado', 'marcado', 'veio'),
    mk(11, addDia(hoje, -1), '16:00', 'Giovana', 'enviado', 'marcado', null),
    mk(5, hoje, '09:00', 'Giovana', 'enviado'),
    mk(0, hoje, '14:00', 'Isadora', 'enviado'),
    mk(1, hoje, '16:30', 'Juliana', 'enviado'),
    mk(2, addDia(hoje, 2), '10:00', 'Matheus', 'enviado'),
    mk(4, addDia(hoje, 3), '15:30', 'Juliana', 'enviado'),
    mk(3, addDia(hoje, 5), '09:30', 'Isadora', 'enviado', 'desmarcado'),
  ];
}

const iniciais = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join('');
/** "daqui a 2 h", "há 40 min", "agora" */
function relativo(iso: string): string {
  const min = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  const abs = Math.abs(min);
  const t = abs < 60 ? `${abs} min` : abs < 60 * 24 ? `${Math.round(abs / 60)} h` : `${Math.round(abs / 1440)} dia${Math.round(abs / 1440) > 1 ? 's' : ''}`;
  if (abs < 5) return 'agora';
  return min > 0 ? `daqui a ${t}` : `há ${t}`;
}
/** já dá para marcar se veio: passou da hora (ou está a menos de 2 h dela) */
const daParaMarcar = (p: Presencial) => p.status === 'marcado' && new Date(p.quando).getTime() <= Date.now() + 2 * 3600_000;
function baixarCsv(nome: string, linhas: string[][]) {
  const csv = '\ufeff' + linhas.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = nome; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

type Aviso = { tom: 'ok' | 'erro'; texto: string } | null;

export default function Presenciais() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { currentOrg } = useOrg();
  const demo = !PRES_REAL;
  /* dono 21/12: atendente vê só os presenciais dos clientes dela (o banco já filtra);
     admin/supervisor veem todos e podem escolher "Meus". */
  const veTodos = currentOrg.role !== 'atendente';
  const [quem, setQuem] = useState<'todos' | 'meus'>('todos');
  const eu = user?.name?.trim() || 'Você';
  const hoje = hojeSP();

  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [diaSel, setDiaSel] = useState(hoje);
  const dias = useMemo(() => grade(mes), [mes]);
  const iniISO = instanteSP(dias[0], '00:00');
  const fimISO = instanteSP(addDia(dias[dias.length - 1], 1), '00:00');

  const q = usePresenciais(iniISO, fimISO);
  const [seed, setSeed] = useState<Presencial[]>(seedDemo);
  const todos = demo ? seed : (q.data ?? []);
  const temDono = todos.some((p) => p.meu !== undefined); // banco sem "dono" (Reviza antiga): sem seletor
  const lista = useMemo(() => (veTodos && temDono && quem === 'meus' ? todos.filter((p) => p.meu === true) : todos), [todos, veTodos, temDono, quem]);
  const porDia = useMemo(() => {
    const m = new Map<string, Presencial[]>();
    for (const p of lista) { const d = diaSP(p.quando); m.set(d, [...(m.get(d) ?? []), p]); }
    for (const v of m.values()) v.sort((a, b) => a.quando.localeCompare(b.quando));
    return m;
  }, [lista]);
  const doDia = porDia.get(diaSel) ?? [];

  const marcar = useMarcarPresencial();
  const remarcar = useRemarcarPresencial();
  const desmarcar = useDesmarcarPresencial();
  const [aviso, setAviso] = useState<Aviso>(null);

  /* ---- marcar ---- */
  const [novo, setNovo] = useState(false);
  const [busca, setBusca] = useState('');
  const [cliente, setCliente] = useState<{ id: string; nome: string; telefone: string | null } | null>(null);
  const [dia, setDia] = useState(hoje);
  const [hora, setHora] = useState('14:00');
  const [obs, setObs] = useState('');
  const [erroModal, setErroModal] = useState<string | null>(null);
  const buscaQ = useBuscaContatos(busca);
  const achados = demo
    ? (busca.trim().length >= 2 ? CLIENTES_DEMO.filter((c) => c.nome.toLowerCase().includes(busca.trim().toLowerCase())) : [])
    : (buscaQ.data ?? []).map((c) => ({ id: c.id, nome: c.nome || c.tel || 'Cliente', telefone: c.tel || null }));

  function abrirNovo(diaInicial = diaSel) {
    setNovo(true); setBusca(''); setCliente(null); setDia(diaInicial < hoje ? hoje : diaInicial); setHora('14:00'); setObs(''); setErroModal(null);
  }
  async function confirmarNovo() {
    if (!cliente) { setErroModal('Escolha o cliente.'); return; }
    const quando = instanteSP(dia, hora);
    if (new Date(quando).getTime() < Date.now()) { setErroModal('Escolha um dia e horário que ainda não passaram.'); return; }
    try {
      if (demo) {
        if (seed.some((p) => p.contatoId === cliente.id && p.status === 'marcado' && p.quando >= new Date().toISOString())) {
          throw new Error('Este cliente já tem um presencial marcado. Use "Remarcar" nele.');
        }
        setSeed((s) => [...s, { id: `demo-${Date.now()}`, contatoId: cliente.id, clienteNome: cliente.nome, telefone: cliente.telefone, quando, observacao: obs || null, status: 'marcado', marcadoPor: eu, conversaId: null, aviso: 'enviado', comparecimento: null }]);
      } else {
        await marcar.mutateAsync({ contatoId: cliente.id, quando, observacao: obs });
      }
      setNovo(false); setDiaSel(dia); setMes(dia.slice(0, 7));
      setAviso({ tom: 'ok', texto: `Presencial de ${cliente.nome} marcado. O grupo recebe o aviso em instantes.` });
    } catch (e) {
      setErroModal((e as Error).message);
    }
  }

  /* ---- remarcar / desmarcar ---- */
  const [remarcando, setRemarcando] = useState<Presencial | null>(null);
  const [rDia, setRDia] = useState(hoje);
  const [rHora, setRHora] = useState('14:00');
  const [erroR, setErroR] = useState<string | null>(null);
  const [desmarcando, setDesmarcando] = useState<Presencial | null>(null);

  function abrirRemarcar(p: Presencial) {
    setRemarcando(p); setRDia(diaSP(p.quando)); setRHora(horaTxt(p.quando).replace(/h$/, ':00').replace('h', ':').padStart(5, '0')); setErroR(null);
  }
  async function confirmarRemarcar() {
    if (!remarcando) return;
    const quando = instanteSP(rDia, rHora);
    if (new Date(quando).getTime() < Date.now()) { setErroR('Escolha um dia e horário que ainda não passaram.'); return; }
    try {
      if (demo) setSeed((s) => s.map((p) => p.id === remarcando.id ? { ...p, quando } : p));
      else await remarcar.mutateAsync({ id: remarcando.id, quando });
      setAviso({ tom: 'ok', texto: `Presencial de ${remarcando.clienteNome} remarcado. O grupo recebe o aviso em instantes.` });
      setRemarcando(null); setDiaSel(rDia); setMes(rDia.slice(0, 7));
    } catch (e) {
      setErroR((e as Error).message);
    }
  }
  async function confirmarDesmarcar() {
    if (!desmarcando) return;
    try {
      if (demo) setSeed((s) => s.map((p) => p.id === desmarcando.id ? { ...p, status: 'desmarcado' } : p));
      else await desmarcar.mutateAsync(desmarcando.id);
      setAviso({ tom: 'ok', texto: `Presencial de ${desmarcando.clienteNome} desmarcado.` });
    } catch (e) {
      setAviso({ tom: 'erro', texto: (e as Error).message });
    }
    setDesmarcando(null);
  }

  /* ---- compareceu / não compareceu ---- */
  const comparecer = useComparecimentoPresencial();
  async function marcarComparecimento(p: Presencial, valor: Comparecimento) {
    const novo: Comparecimento = p.comparecimento === valor ? null : valor; // clicar de novo desfaz
    try {
      let r: ResultadoComparecimento | null = demo && novo === 'faltou' ? { lana: 'vai_chamar', motivo: null } : null;
      if (demo) setSeed((s) => s.map((x) => x.id === p.id ? { ...x, comparecimento: novo, comparecimentoPor: novo ? eu : null } : x));
      else r = await comparecer.mutateAsync({ id: p.id, valor: novo });
      if (novo) setAviso({ tom: 'ok', texto: novo === 'veio' ? `${p.clienteNome} compareceu.` : avisoFaltou(p.clienteNome, r) });
    } catch (e) { setAviso({ tom: 'erro', texto: (e as Error).message }); }
  }

  const [aba, setAba] = useState<'dia' | 'faltaram'>('dia');
  const doMes = useMemo(() => lista.filter((p) => p.status === 'marcado' && diaSP(p.quando).slice(0, 7) === mes), [lista, mes]);
  const nums = useMemo(() => {
    const agora = Date.now(); const em7 = agora + 7 * 86400_000;
    const veio = doMes.filter((p) => p.comparecimento === 'veio').length;
    const faltou = doMes.filter((p) => p.comparecimento === 'faltou').length;
    return {
      hoje: lista.filter((p) => p.status === 'marcado' && diaSP(p.quando) === hoje).length,
      proximos: lista.filter((p) => p.status === 'marcado' && new Date(p.quando).getTime() > agora && new Date(p.quando).getTime() <= em7).length,
      veio, faltou,
      taxa: veio + faltou ? Math.round((veio / (veio + faltou)) * 100) : null,
      pendentes: doMes.filter((p) => p.comparecimento == null && new Date(p.quando).getTime() < agora).length,
    };
  }, [lista, doMes, hoje]);
  const faltosos = useMemo(() => doMes.filter((p) => p.comparecimento === 'faltou').sort((x, y) => y.quando.localeCompare(x.quando)), [doMes]);
  function exportarFaltosos() {
    baixarCsv(`presenciais-nao-compareceram-${mes}.csv`, [
      ['Cliente', 'Telefone', 'Dia', 'Horário', 'Marcado por', 'Observação'],
      ...faltosos.map((p) => [p.clienteNome, p.telefone ? formatarTelefone(p.telefone) : '', diaTxt(p.quando), horaTxt(p.quando), p.marcadoPor ?? '', p.observacao ?? '']),
    ]);
  }

  const [a, m] = mes.split('-').map(Number);
  const mudarMes = (n: number) => { const d = new Date(Date.UTC(a, m - 1 + n, 1)); setMes(d.toISOString().slice(0, 7)); };
  const futuro = (p: Presencial) => p.status === 'marcado' && new Date(p.quando).getTime() > Date.now();

  return (
    <>
      <header className="pr-cab sobe">
        <div>
          <span className="pr-olho"><i aria-hidden />Presenciais · {MESES[m - 1]} de {a}</span>
          <h2 title="Ao marcar, o grupo DOCUMENTOS é avisado; no dia, às 8h, sai o lembrete.">Presenciais</h2>
          <p>Quem vem ao escritório, a hora certinha e quem realmente compareceu.</p>
        </div>
        <div className="acoes">
          {veTodos && temDono && (
            <Segmentado<'todos' | 'meus'> rotulo="De quem" valor={quem} aoMudar={setQuem}
              opcoes={[{ valor: 'todos', rotulo: 'Todos' }, { valor: 'meus', rotulo: 'Meus' }]} />
          )}
          <Segmentado<'dia' | 'faltaram'> rotulo="Ver" valor={aba} aoMudar={setAba}
            opcoes={[{ valor: 'dia', rotulo: 'Agenda' }, { valor: 'faltaram', rotulo: `Não compareceram${nums.faltou ? ` · ${nums.faltou}` : ''}` }]} />
          <BotaoPrimario onClick={() => abrirNovo()}>＋ Marcar presencial</BotaoPrimario>
        </div>
      </header>

      {aviso && (
        <div className={aviso.tom === 'erro' ? 'aviso-inline erro' : 'aviso-inline'} role="status">
          {aviso.texto}
          <button type="button" onClick={() => setAviso(null)} aria-label="Fechar aviso">×</button>
        </div>
      )}

      <div className="pr-kpis sobe" style={{ animationDelay: '.04s' }}>
        <button type="button" className="pr-kpi" onClick={() => { setAba('dia'); setDiaSel(hoje); setMes(hoje.slice(0, 7)); }}>
          <span>Hoje</span><b className="num">{nums.hoje}</b><small>{nums.hoje === 1 ? 'presencial' : 'presenciais'}</small>
        </button>
        <div className="pr-kpi"><span>Próximos 7 dias</span><b className="num">{nums.proximos}</b><small>marcados</small></div>
        <div className="pr-kpi ok"><span>Compareceram</span><b className="num">{nums.veio}</b><small>neste mês</small></div>
        <button type="button" className="pr-kpi erro" onClick={() => setAba('faltaram')}>
          <span>Não compareceram</span><b className="num">{nums.faltou}</b><small>ver a lista →</small>
        </button>
        <div className="pr-kpi"><span>Comparecimento</span><b className="num">{nums.taxa == null ? '—' : `${nums.taxa}%`}</b>
          <small>{nums.pendentes ? `${nums.pendentes} sem marcar` : 'tudo marcado'}</small>
          {nums.taxa != null && <i className="pr-barra" aria-hidden><i style={{ width: `${nums.taxa}%` }} /></i>}
        </div>
      </div>

      {!demo && q.isError ? (
        <CardVidro sobe><EstadoErro descricao="Houve uma falha ao buscar os presenciais." aoTentarDeNovo={() => q.refetch()} /></CardVidro>
      ) : aba === 'faltaram' ? (
        <CardVidro className="pr-faltas sobe" style={{ animationDelay: '.08s' }}>
          <div className="pr-faltas-cab">
            <div>
              <h3>Não compareceram em {MESES[m - 1]}</h3>
              <p>A lista para o remarketing: chame de novo, remarque ou baixe a planilha.</p>
            </div>
            <div className="pr-faltas-ac">
              <BotaoMini className="pr-seta" onClick={() => mudarMes(-1)} aria-label="Mês anterior"><IcSeta esq /></BotaoMini>
              <BotaoMini className="pr-seta" onClick={() => mudarMes(1)} aria-label="Próximo mês"><IcSeta /></BotaoMini>
              <BotaoSec onClick={exportarFaltosos} disabled={!faltosos.length}>Baixar planilha (CSV)</BotaoSec>
            </div>
          </div>
          {faltosos.length === 0 ? (
            <EstadoVazio titulo="Ninguém faltou neste mês" descricao="Quando um cliente não comparecer, marque “Não compareceu” na agenda e ele aparece aqui." />
          ) : (
            <table className="mo-tab pr-tab">
              <thead><tr><th className="ini">Cliente</th><th>Telefone</th><th>Era para vir</th><th>Marcado por</th><th className="d">Ações</th></tr></thead>
              <tbody>
                {faltosos.map((p) => (
                  <tr key={p.id}>
                    <td className="ini"><span className="pr-av" aria-hidden>{iniciais(p.clienteNome)}</span><b>{p.clienteNome}</b>{p.observacao && <small>{p.observacao}</small>}</td>
                    <td className="num">{p.telefone ? formatarTelefone(p.telefone) : '—'}</td>
                    <td>{tituloDia(diaSP(p.quando))}, <b className="num">{horaTxt(p.quando)}</b> <small>· {relativo(p.quando)}</small></td>
                    <td>{p.marcadoPor ?? 'equipe'}</td>
                    <td className="d"><div className="pr-acoes">
                      {p.conversaId && <BotaoMini onClick={() => navigate(`/whatsapp?conversa=${p.conversaId}`)}>Chamar no WhatsApp</BotaoMini>}
                      <BotaoMini onClick={() => abrirNovo(hoje)}>Marcar de novo</BotaoMini>
                      <BotaoMini onClick={() => marcarComparecimento(p, 'veio')}>Na verdade veio</BotaoMini>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardVidro>
      ) : (
        <div className="pr-grade sobe" style={{ animationDelay: '.08s' }}>
          <CardVidro className="pr-agenda">
            <div className="pr-agenda-cab">
              <div>
                <h3>{diaSel === hoje ? 'Hoje' : tituloDia(diaSel).split(',')[0]}<span>{diaSel === hoje ? ` · ${tituloDia(diaSel)}` : tituloDia(diaSel).includes(',') ? ` · ${tituloDia(diaSel).split(',').slice(1).join(',').trim()}` : ''}</span></h3>
                <p>{doDia.filter((p) => p.status === 'marcado').length || 'Nenhum'} {doDia.filter((p) => p.status === 'marcado').length === 1 ? 'presencial marcado' : 'presenciais marcados'}</p>
              </div>
              <div className="pr-agenda-nav">
                <BotaoMini className="pr-seta" onClick={() => { const d = addDia(diaSel, -1); setDiaSel(d); setMes(d.slice(0, 7)); }} aria-label="Dia anterior"><IcSeta esq /></BotaoMini>
                <BotaoMini onClick={() => { setDiaSel(hoje); setMes(hoje.slice(0, 7)); }}>Hoje</BotaoMini>
                <BotaoMini className="pr-seta" onClick={() => { const d = addDia(diaSel, 1); setDiaSel(d); setMes(d.slice(0, 7)); }} aria-label="Próximo dia"><IcSeta /></BotaoMini>
              </div>
            </div>
            {!demo && q.isLoading ? (
              <div style={{ padding: '18px' }}><Skeleton largura="70%" /><Skeleton largura="50%" /></div>
            ) : doDia.length === 0 ? (
              <EstadoVazio titulo="Nenhum presencial neste dia"
                descricao="Marque um atendimento presencial e o grupo é avisado na hora."
                acao={diaSel >= hoje ? { rotulo: '＋ Marcar neste dia', onClick: () => abrirNovo(diaSel) } : undefined} />
            ) : (
              <ol className="pr-linha-tempo">
                {doDia.map((p, k) => {
                  const av = p.aviso ? AVISO[p.aviso] : null;
                  const est = p.status === 'desmarcado' ? 'desmarcado' : p.comparecimento ?? (daParaMarcar(p) ? 'marcar' : 'espera');
                  return (
                    <li key={p.id} className={`pr-cartao est-${est}`} style={{ animationDelay: `${0.1 + k * 0.05}s` }}>
                      <div className="pr-quando">
                        <b className="num">{horaTxt(p.quando)}</b>
                        <small>{p.status === 'desmarcado' ? 'desmarcado' : relativo(p.quando)}</small>
                      </div>
                      <div className="pr-corpo">
                        <div className="pr-quem">
                          <span className="pr-av" aria-hidden>{iniciais(p.clienteNome)}</span>
                          <div>
                            <div className="nm">{p.clienteNome}</div>
                            <div className="sub">{p.telefone ? <span className="num">{formatarTelefone(p.telefone)}</span> : null}{p.telefone ? ' · ' : ''}marcado por {p.marcadoPor ?? 'equipe'}{veTodos && quem === 'todos' && p.dono ? ` · cliente de ${p.dono}` : ''}</div>
                          </div>
                        </div>
                        {p.observacao && <div className="obs">{p.observacao}</div>}
                        <div className="pr-selos">
                          {p.status === 'desmarcado' && <BadgeStatus tom="neutro">Desmarcado</BadgeStatus>}
                          {p.comparecimento === 'veio' && <BadgeStatus tom="ok">Compareceu{p.comparecimentoPor ? ` · marcado por ${p.comparecimentoPor}` : ''}</BadgeStatus>}
                          {p.comparecimento === 'faltou' && <BadgeStatus tom="erro">Não compareceu{p.comparecimentoPor ? ` · marcado por ${p.comparecimentoPor}` : ''}</BadgeStatus>}
                          {est === 'marcar' && <BadgeStatus tom="atencao">Marque se o cliente veio</BadgeStatus>}
                          {av && p.status === 'marcado' && !p.comparecimento && <BadgeStatus tom={av.tom}>{av.rotulo}</BadgeStatus>}
                        </div>
                      </div>
                      <div className="pr-lado">
                        {p.status === 'marcado' && daParaMarcar(p) && (
                          <div className="pr-veio" role="group" aria-label={`${p.clienteNome} compareceu?`}>
                            <button type="button" className={p.comparecimento === 'veio' ? 'on ok' : 'ok'} aria-pressed={p.comparecimento === 'veio'}
                              onClick={() => marcarComparecimento(p, 'veio')} disabled={comparecer.isPending}>
                              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                              Compareceu
                            </button>
                            <button type="button" className={p.comparecimento === 'faltou' ? 'on erro' : 'erro'} aria-pressed={p.comparecimento === 'faltou'}
                              title="A Lana chama o cliente no WhatsApp para saber o motivo e remarcar"
                              onClick={() => marcarComparecimento(p, 'faltou')} disabled={comparecer.isPending}>
                              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg>
                              Não compareceu
                            </button>
                          </div>
                        )}
                        {/* (21/12, correção da Giovana: "não aparece compareceu / não compareceu") os botões só abrem 2 h antes da visita: avisa quando */}
                        {p.status === 'marcado' && !daParaMarcar(p) && <span className="pr-veio-dica">“Compareceu” aparece 2 h antes da visita</span>}
                        <div className="pr-acoes">
                          {p.conversaId && <BotaoMini onClick={() => navigate(`/whatsapp?conversa=${p.conversaId}`)}>Conversa</BotaoMini>}
                          {futuro(p) && <BotaoMini onClick={() => abrirRemarcar(p)}>Remarcar</BotaoMini>}
                          {futuro(p) && <BotaoMini onClick={() => setDesmarcando(p)}>Desmarcar</BotaoMini>}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </CardVidro>

          <CardVidro className="pr-cal">
            <div className="pr-cal-cab">
              <BotaoMini className="pr-seta" onClick={() => mudarMes(-1)} aria-label="Mês anterior" title="Mês anterior"><IcSeta esq /></BotaoMini>
              <h3>{MESES[m - 1].charAt(0).toUpperCase() + MESES[m - 1].slice(1)} <span className="pr-ano num">{a}</span></h3>
              <BotaoMini className="pr-seta" onClick={() => mudarMes(1)} aria-label="Próximo mês" title="Próximo mês"><IcSeta /></BotaoMini>
            </div>
            <div className="pr-semana">{SEMANA.map((x) => <span key={x}>{x.slice(0, 1)}</span>)}</div>
            <div className="pr-dias" role="grid" aria-label="Calendário">
              {dias.map((d) => {
                if (d.slice(0, 7) !== mes) return <span key={d} className="pr-dia fora" aria-hidden />;
                const doDiaCal = (porDia.get(d) ?? []).filter((p) => p.status === 'marcado');
                const cls = ['pr-dia', d === hoje ? 'hoje' : '', d === diaSel ? 'sel' : '', doDiaCal.length ? 'tem' : ''].filter(Boolean).join(' ');
                return (
                  <button key={d} type="button" className={cls} onClick={() => setDiaSel(d)} onDoubleClick={() => abrirNovo(d)}
                    aria-label={`${tituloDia(d)}${doDiaCal.length ? `, ${doDiaCal.length} presencial${doDiaCal.length > 1 ? 'is' : ''}` : ''}`} aria-pressed={d === diaSel}>
                    <span className="pr-dia-n num">{Number(d.slice(8))}</span>
                    {doDiaCal.length > 0 && (
                      <span className="pr-pontos" aria-hidden>
                        {doDiaCal.slice(0, 4).map((p) => <i key={p.id} className={p.comparecimento ?? ''} />)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="pr-legenda" aria-hidden>
              <span><i /> marcado</span><span><i className="veio" /> compareceu</span><span><i className="faltou" /> não compareceu</span>
            </div>
          </CardVidro>
        </div>
      )}

      <ModalV2 aberto={novo} aoFechar={() => setNovo(false)} titulo="Marcar presencial" largura={480}
        rodape={<>
          <BotaoSec onClick={() => setNovo(false)}>Cancelar</BotaoSec>
          <BotaoPrimario onClick={confirmarNovo} disabled={marcar.isPending || !cliente}>{marcar.isPending ? 'Marcando…' : 'Marcar e avisar o grupo'}</BotaoPrimario>
        </>}>
        <div className="pr-form">
          <label className="pr-rot">Cliente</label>
          {cliente ? (
            <div className="pr-cliente">
              <span className="nm">{cliente.nome}</span>{cliente.telefone && <span className="tel num">{formatarTelefone(cliente.telefone)}</span>}
              <BotaoMini onClick={() => { setCliente(null); setBusca(''); }}>Trocar</BotaoMini>
            </div>
          ) : (
            <>
              <Input autoFocus placeholder="Buscar por nome ou telefone…" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar cliente" />
              {busca.trim().length >= 2 && (
                <ul className="pr-achados">
                  {achados.length === 0
                    ? <li className="vazio">{!demo && buscaQ.isFetching ? 'Buscando…' : 'Nenhum cliente encontrado.'}</li>
                    : achados.map((c) => (
                      <li key={c.id}><button type="button" onClick={() => setCliente(c)}>
                        <span className="nm">{c.nome}</span>{c.telefone && <span className="tel num">{formatarTelefone(c.telefone)}</span>}
                      </button></li>
                    ))}
                </ul>
              )}
            </>
          )}
          <div className="pr-linha">
            <div><label className="pr-rot" htmlFor="pr-dia">Dia</label><Input id="pr-dia" type="date" min={hoje} value={dia} onChange={(e) => setDia(e.target.value)} /></div>
            <div><label className="pr-rot" htmlFor="pr-hora">Horário</label>
              <select id="pr-hora" className="inp" value={hora} onChange={(e) => setHora(e.target.value)}>
                {HORAS.map((h) => <option key={h} value={h}>{h}</option>)}
              </select>
            </div>
          </div>
          <label className="pr-rot" htmlFor="pr-obs">Observação (visível só no sistema)</label>
          <textarea id="pr-obs" className="inp" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: trazer os extratos do banco" />
          {cliente && (
            <>
              <label className="pr-rot">Mensagem que vai para o grupo</label>
              <pre className="pr-previa">{textoPresencial('marcado', cliente.nome, instanteSP(dia, hora), eu)}</pre>
            </>
          )}
          {erroModal && <div className="aviso-inline erro" role="alert">{erroModal}</div>}
        </div>
      </ModalV2>

      <ModalV2 aberto={!!remarcando} aoFechar={() => setRemarcando(null)} titulo="Remarcar presencial" largura={440}
        rodape={<>
          <BotaoSec onClick={() => setRemarcando(null)}>Cancelar</BotaoSec>
          <BotaoPrimario onClick={confirmarRemarcar} disabled={remarcar.isPending}>{remarcar.isPending ? 'Remarcando…' : 'Remarcar e avisar o grupo'}</BotaoPrimario>
        </>}>
        {remarcando && (
          <div className="pr-form">
            <div className="pr-cliente"><span className="nm">{remarcando.clienteNome}</span><span className="tel">hoje marcado para {diaTxt(remarcando.quando)}, às {horaTxt(remarcando.quando)}</span></div>
            <div className="pr-linha">
              <div><label className="pr-rot" htmlFor="pr-rdia">Novo dia</label><Input id="pr-rdia" type="date" min={hoje} value={rDia} onChange={(e) => setRDia(e.target.value)} /></div>
              <div><label className="pr-rot" htmlFor="pr-rhora">Novo horário</label>
                <select id="pr-rhora" className="inp" value={rHora} onChange={(e) => setRHora(e.target.value)}>
                  {HORAS.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </div>
            </div>
            <label className="pr-rot">Mensagem que vai para o grupo</label>
            <pre className="pr-previa">{textoPresencial('remarcado', remarcando.clienteNome, instanteSP(rDia, rHora), eu)}</pre>
            {erroR && <div className="aviso-inline erro" role="alert">{erroR}</div>}
          </div>
        )}
      </ModalV2>

      <ConfirmDialogV2
        aberto={!!desmarcando}
        titulo="Desmarcar presencial?"
        mensagem={desmarcando ? `O grupo recebe: "${textoPresencial('desmarcado', desmarcando.clienteNome, desmarcando.quando, eu).replace(/\n/g, ' ')}"` : ''}
        rotuloConfirmar="Desmarcar e avisar o grupo"
        destrutivo
        carregando={desmarcar.isPending}
        aoConfirmar={confirmarDesmarcar}
        aoCancelar={() => setDesmarcando(null)}
      />
    </>
  );
}
