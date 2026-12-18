/* ============================================================================
   ALLANA: AS PESSOAS, O CUSTO REAL, O SALDO E A PREVISÃO (dono 18/12: "preciso saber as pessoas que ela atendeu,
   quais foram, se são reais… qual foi o custo para esse atendimento, como foram as conversas"; "o saldo: o consumo
   correto"; "uma previsão realista").
   Só LEITURA, admin/supervisor (migration 20261218200000_allana_custos_pessoas):
     allana_pessoas(de, ate)        cada cliente do período: o que aconteceu, quem da equipe pegou, mensagens, custo
     allana_conversa_previa(id)     as últimas mensagens da conversa e o custo dela dia a dia
     allana_gastos()                saldo, gasto por dia e por motivo, recargas e a fila de retomadas
   O custo é o do EXTRATO do saldo na Allana (o que de fato saiu), copiado para cá pela ponte a cada 10 min.
   Sem servidor (prévia/demonstração): exemplos — nunca no modo real.
   ============================================================================ */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { WA_REAL } from '@/data/whatsapp';
import { diaCurto, diasEntre, somaDias, type Totais } from '@/data/painelAllana';

type Cru = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
const txt = (v: unknown) => (v == null || v === '' ? undefined : String(v));

/* ---------------------------------------------------------------- pessoas */
export interface Pessoa {
  id: string;
  nome?: string;
  tel?: string;
  conversa?: string;
  numero?: string;
  pri?: string;
  ult?: string;
  /** a última mensagem do período (qualquer lado) e a última mensagem dela */
  ultMsg?: string;
  ultDela?: string;
  tipos: string[];
  dela: number;
  cliente: number;
  equipeMsgs: number;
  etapa?: string;
  situacao?: string;
  equipe?: string;
  /** o último repasse dela (histórico): para quem e quando */
  repassadaPara?: string;
  repassadaEm?: string;
  /** a Allana está atendendo a conversa agora */
  allanaAtiva: boolean;
  custo: number;
  cobrancas: number;
}
export interface CustoPeriodo {
  total: number;
  comCliente: number;
  conversaSemCliente: number;
  outros: { motivo: string; valor: number }[];
  sincronizadoEm?: string;
  desde?: string;
}
export interface PessoasAllana { geradoEm: string; de: string; ate: string; pessoas: Pessoa[]; custo: CustoPeriodo }

export function normalizarPessoas(d: Cru | null | undefined, de: string, ate: string): PessoasAllana {
  const r = (d ?? {}) as Cru;
  const c = (r.custo ?? {}) as Cru;
  return {
    geradoEm: String(r.gerado_em ?? new Date().toISOString()),
    de: String(r.periodo?.de ?? de), ate: String(r.periodo?.ate ?? ate),
    pessoas: (Array.isArray(r.pessoas) ? r.pessoas : []).map((p: Cru): Pessoa => ({
      id: String(p.id), nome: txt(p.nome), tel: txt(p.tel), conversa: txt(p.conversa), numero: txt(p.numero),
      pri: txt(p.pri), ult: txt(p.ult), ultMsg: txt(p.ult_msg), ultDela: txt(p.ult_dela), tipos: Array.isArray(p.tipos) ? p.tipos.map(String) : [],
      dela: num(p.dela), cliente: num(p.cliente), equipeMsgs: num(p.equipe_msgs),
      etapa: txt(p.etapa), situacao: txt(p.situacao), equipe: txt(p.equipe), repassadaPara: txt(p.repassada_para), repassadaEm: txt(p.repassada_em),
      allanaAtiva: p.allana_ativa === true, custo: num(p.custo), cobrancas: num(p.cobrancas),
    })),
    custo: {
      total: num(c.total), comCliente: num(c.com_cliente), conversaSemCliente: num(c.conversa_sem_cliente),
      outros: (Array.isArray(c.outros) ? c.outros : []).map((o: Cru) => ({ motivo: String(o.motivo), valor: num(o.valor) })),
      sincronizadoEm: txt(c.sincronizado_em), desde: txt(c.desde),
    },
  };
}

/** os filtros da lista; cada número do painel abre um deles */
export type Filtro =
  | 'todos' | 'atendidos' | 'responderam' | 'qualificados' | 'repassados' | 'visita' | 'vieram' | 'faltaram' | 'ligacao'
  | 'ligacao_feita' | 'fechou' | 'nao_elegivel' | 'chamados' | 'recuperados' | 'avancaram' | 'assumiu' | 'falha' | 'so_custo'
  | 'pararam' | 'sem_registro' | 'desmarcou' | 'nao_atendeu' | 'ligacao_atrasada';

export const FILTROS: { k: Filtro; rotulo: string; tipos: string[] | null }[] = [
  { k: 'todos', rotulo: 'Todos do período', tipos: null },
  { k: 'atendidos', rotulo: 'Atendidos', tipos: ['falou'] },
  { k: 'responderam', rotulo: 'Responderam', tipos: ['respondeu'] },
  { k: 'qualificados', rotulo: 'Qualificados', tipos: ['repassado', 'visita_marcada', 'ligacao_marcada'] },
  { k: 'repassados', rotulo: 'Repassados', tipos: ['repassado'] },
  { k: 'visita', rotulo: 'Visita marcada', tipos: ['visita_marcada'] },
  { k: 'vieram', rotulo: 'Vieram', tipos: ['veio'] },
  { k: 'faltaram', rotulo: 'Faltaram', tipos: ['faltou'] },
  { k: 'sem_registro', rotulo: 'Visita sem presença marcada', tipos: ['visita_sem_registro'] },
  { k: 'desmarcou', rotulo: 'Desmarcaram a visita', tipos: ['visita_desmarcada'] },
  { k: 'ligacao', rotulo: 'Ligação marcada', tipos: ['ligacao_marcada'] },
  { k: 'ligacao_feita', rotulo: 'Ligação feita', tipos: ['ligacao_feita'] },
  { k: 'nao_atendeu', rotulo: 'Não atenderam a ligação', tipos: ['ligacao_nao_atendeu'] },
  { k: 'ligacao_atrasada', rotulo: 'Ligação passou da hora', tipos: ['ligacao_atrasada'] },
  { k: 'fechou', rotulo: 'Fecharam', tipos: ['fechou'] },
  { k: 'nao_elegivel', rotulo: 'Não elegíveis', tipos: ['nao_elegivel'] },
  { k: 'chamados', rotulo: 'Chamados de novo', tipos: ['retomada', 'followup'] },
  { k: 'recuperados', rotulo: 'Recuperados', tipos: ['retomada_respondeu', 'followup_respondeu'] },
  { k: 'avancaram', rotulo: 'Avançaram depois de chamados', tipos: ['retomada_avancou', 'followup_avancou'] },
  { k: 'assumiu', rotulo: 'Estavam esperando', tipos: ['assumiu'] },
  { k: 'falha', rotulo: 'Repasse por falha', tipos: ['repasse_falha'] },
  { k: 'pararam', rotulo: 'Pararam de responder', tipos: ['parou'] },
  { k: 'so_custo', rotulo: 'Só custo no período', tipos: [] },
];
export const rotuloFiltro = (k: Filtro) => FILTROS.find((f) => f.k === k)?.rotulo ?? k;

export function passaFiltro(p: Pessoa, k: Filtro): boolean {
  const f = FILTROS.find((x) => x.k === k);
  if (!f || f.tipos == null) return true;
  // o mesmo critério do selo "Só custo": nenhum acontecimento conhecido no período, mas com gasto
  if (k === 'so_custo') return p.custo > 0 && !p.tipos.some((t) => TIPOS_MARCOS.has(t));
  return f.tipos.some((t) => p.tipos.includes(t));
}

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** busca por nome, final do telefone, número (chip), atendente ou etapa */
export function passaBusca(p: Pessoa, busca: string): boolean {
  const b = semAcento(busca.trim());
  if (!b) return true;
  const digitos = b.replace(/\D/g, '');
  const alvo = semAcento([p.nome, p.numero, p.equipe, p.etapa].filter(Boolean).join(' '));
  // o telefone da lista guarda só o DDD e os 4 últimos: número colado inteiro compara os 4 últimos; pedaço curto, só o final
  if (digitos.length >= 4) {
    const tel = (p.tel ?? '').replace(/\D/g, '');
    const fim = digitos.length >= 8 ? digitos.slice(-4) : digitos;
    if (tel && tel.endsWith(fim)) return true;
    if (/^[\d\s()+.-]+$/.test(b)) return false;   // só números e não bateu o final: não procura no nome
  }
  return b.split(/\s+/).every((w) => alvo.includes(w));
}

export type Ordem = 'recentes' | 'custo' | 'mensagens';
export function filtrarPessoas(ps: Pessoa[], filtro: Filtro, busca: string, ordem: Ordem): Pessoa[] {
  const r = ps.filter((p) => passaFiltro(p, filtro) && passaBusca(p, busca));
  if (ordem === 'custo') r.sort((a, b) => b.custo - a.custo);
  else if (ordem === 'mensagens') r.sort((a, b) => (b.dela + b.cliente) - (a.dela + a.cliente));
  else r.sort((a, b) => (b.ultMsg ?? b.ult ?? '').localeCompare(a.ultMsg ?? a.ult ?? ''));
  return r;
}
export const contarFiltro = (ps: Pessoa[], k: Filtro) => ps.reduce((n, p) => n + (passaFiltro(p, k) ? 1 : 0), 0);

/** o que aconteceu com o cliente, do mais importante para o menos (o 1º vira o selo principal) */
const MARCOS: [string, string, 'bom' | 'ruim' | 'neutro'][] = [
  ['fechou', 'Fechou', 'bom'], ['veio', 'Veio à visita', 'bom'], ['faltou', 'Faltou à visita', 'ruim'],
  ['visita_marcada', 'Visita marcada', 'bom'], ['ligacao_feita', 'Ligação feita', 'bom'], ['ligacao_nao_atendeu', 'Não atendeu a ligação', 'ruim'],
  ['ligacao_marcada', 'Ligação marcada', 'bom'], ['repassado', 'Repassou à equipe', 'bom'], ['repasse_falha', 'Repasse por falha', 'ruim'],
  ['visita_sem_registro', 'Visita sem presença marcada', 'ruim'], ['ligacao_atrasada', 'Ligação passou da hora', 'ruim'],
  ['nao_elegivel', 'Não elegível', 'neutro'], ['visita_desmarcada', 'Desmarcou a visita', 'ruim'], ['parou', 'Parou de responder', 'ruim'],
  ['retomada_avancou', 'Avançou depois de chamado', 'bom'], ['followup_avancou', 'Avançou depois de chamado', 'bom'],
  ['retomada_respondeu', 'Voltou a responder', 'bom'], ['followup_respondeu', 'Voltou a responder', 'bom'],
  ['retomada', 'Chamado de novo', 'neutro'], ['followup', 'Chamado de novo', 'neutro'], ['assumiu', 'Estava esperando: ela assumiu', 'neutro'],
  ['lembrete_visita', 'Lembrete de visita', 'neutro'], ['respondeu', 'Respondeu', 'neutro'], ['falou', 'Ela falou', 'neutro'],
];
const TIPOS_MARCOS = new Set(MARCOS.map(([t]) => t));
export function marcos(p: Pessoa): { rotulo: string; tom: 'bom' | 'ruim' | 'neutro' }[] {
  const vistos = new Set<string>();
  const r: { rotulo: string; tom: 'bom' | 'ruim' | 'neutro' }[] = [];
  for (const [t, rotulo, tom] of MARCOS) if (p.tipos.includes(t) && !vistos.has(rotulo)) { vistos.add(rotulo); r.push({ rotulo, tom }); }
  if (!r.length && p.custo > 0) r.push({ rotulo: 'Só custo (sem mensagem dela no período)', tom: 'neutro' });
  return r;
}

/* ---------------------------------------------------------------- custo por resultado */
export const brl = (n: number, casas = 2) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: casas, maximumFractionDigits: casas });
/** centavos quando passa de R$ 1, senão 3 casas (R$ 0,027 não vira "R$ 0,03" para quem confere) */
export const brlFino = (n: number) => brl(n, Math.abs(n) >= 1 || n === 0 ? 2 : 3);
const div = (a: number, b: number): number | null => (b > 0 ? a / b : null);

export interface CustoResultado { chave: Filtro; rotulo: string; n: number; valor: number | null }
/** o gasto TOTAL do período (tudo o que saiu do saldo) dividido por cada resultado */
export function custoPorResultado(total: number, t: Totais): CustoResultado[] {
  return [
    { chave: 'atendidos', rotulo: 'Por cliente atendido', n: t.falou, valor: div(total, t.falou) },
    { chave: 'qualificados', rotulo: 'Por qualificado', n: t.qualificados, valor: div(total, t.qualificados) },
    { chave: 'repassados', rotulo: 'Por repasse à equipe', n: t.repassado, valor: div(total, t.repassado) },
    { chave: 'visita', rotulo: 'Por visita marcada', n: t.visita_marcada, valor: div(total, t.visita_marcada) },
    { chave: 'ligacao', rotulo: 'Por ligação marcada', n: t.ligacao_marcada, valor: div(total, t.ligacao_marcada) },
    { chave: 'fechou', rotulo: 'Por fechamento', n: t.fechou, valor: div(total, t.fechou) },
  ];
}

/** "há 4 min", "há 2 h" */
export function haQuanto(iso: string | undefined, agora = Date.now()): string {
  if (!iso) return 'ainda não';
  const m = Math.max(0, Math.round((agora - Date.parse(iso)) / 60000));
  if (m < 1) return 'agora';
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `há ${h} h` : `há ${Math.round(h / 24)} dias`;
}

/* ---------------------------------------------------------------- prévia da conversa */
export interface MsgPrevia { quem: 'allana' | 'cliente' | 'equipe' | 'robo' | 'nota'; autor?: string; tipo: string; texto?: string; em: string }
export interface Previa { mensagens: MsgPrevia[]; custos: { dia: string; motivo: string; custo: number; cobrancas: number }[] }
export function normalizarPrevia(d: Cru | null | undefined): Previa {
  const r = (d ?? {}) as Cru;
  return {
    mensagens: (Array.isArray(r.mensagens) ? r.mensagens : []).map((m: Cru) => ({
      quem: (['allana', 'cliente', 'equipe', 'robo', 'nota'].includes(m.quem) ? m.quem : 'robo') as MsgPrevia['quem'],
      autor: txt(m.autor), tipo: String(m.tipo ?? 'texto'), texto: txt(m.texto), em: String(m.em),
    })),
    custos: (Array.isArray(r.custos) ? r.custos : []).map((c: Cru) => ({ dia: String(c.dia), motivo: String(c.motivo), custo: num(c.custo), cobrancas: num(c.cobrancas) })),
  };
}

/* ---------------------------------------------------------------- saldo e consumo */
export interface DiaGasto { dia: string; total: number; comCliente: number; clientes: number; motivos: Record<string, number>; recarga: number }
export interface MotivoGasto { motivo: string; valor: number; cobrancas: number; clientesComGasto: number; acionados: number | null; responderam: number | null; porCliente: number | null }
export interface FilaTipo { tipo: string; pendentes: number; enviadas7d: number; /** o 1º envio dentro dos 7 dias (AAAA-MM-DD) */ primeiroEnvio7d?: string }
export interface Movimento { em: string; tipo: string; valor: number; nota?: string }
export interface Gastos {
  geradoEm: string; hoje: string; desde: string; saldo: number | null; sincronizadoEm?: string; erro?: string;
  dias: DiaGasto[]; motivos: Record<'hoje' | '7' | '30', MotivoGasto[]>; movimentos: Movimento[]; fila: FilaTipo[]; filaDias: number[];
}
const motivosDe = (v: unknown): MotivoGasto[] => (Array.isArray(v) ? v : []).map((m: Cru) => ({
  motivo: String(m.motivo), valor: num(m.valor), cobrancas: num(m.cobrancas), clientesComGasto: num(m.clientes_com_gasto),
  acionados: m.acionados == null ? null : num(m.acionados), responderam: m.responderam == null ? null : num(m.responderam),
  porCliente: m.por_cliente == null ? null : num(m.por_cliente),
}));
export function normalizarGastos(d: Cru | null | undefined): Gastos {
  const r = (d ?? {}) as Cru;
  const m = (r.motivos ?? {}) as Cru;
  return {
    geradoEm: String(r.gerado_em ?? new Date().toISOString()), hoje: String(r.hoje ?? ''), desde: String(r.desde ?? ''),
    saldo: r.saldo == null ? null : num(r.saldo), sincronizadoEm: txt(r.sincronizado_em), erro: txt(r.erro),
    dias: (Array.isArray(r.dias) ? r.dias : []).map((x: Cru) => ({
      dia: String(x.dia), total: num(x.total), comCliente: num(x.com_cliente), clientes: num(x.clientes), recarga: num(x.recarga),
      motivos: Object.fromEntries(Object.entries((x.motivos ?? {}) as Cru).map(([k, v]) => [k, num(v)])),
    })),
    motivos: { hoje: motivosDe(m.hoje), '7': motivosDe(m['7']), '30': motivosDe(m['30']) },
    movimentos: (Array.isArray(r.movimentos) ? r.movimentos : []).map((x: Cru) => ({ em: String(x.em), tipo: String(x.tipo), valor: num(x.valor), nota: txt(x.nota) })),
    fila: (Array.isArray(r.fila) ? r.fila : []).map((x: Cru) => ({ tipo: String(x.tipo), pendentes: num(x.pendentes), enviadas7d: num(x.enviadas_7d), primeiroEnvio7d: txt(x.primeiro_envio_7d)?.slice(0, 10) })),
    filaDias: Array.isArray(r.fila_dias) ? r.fila_dias.map(num) : [1, 2, 3, 4, 5, 6],
  };
}

/** gasto somado dos últimos n dias (hoje incluso) */
export const gastoUltimos = (g: Gastos, n: number) => g.dias.filter((d) => d.dia > somaDias(g.hoje, -n)).reduce((s, d) => s + d.total, 0);

/* ---------------------------------------------------------------- PREVISÃO */
export const MOTIVO_TESTES = 'Montagem e testes do agente';
/** a fila de chamadas da Allana → o motivo com que o gasto aparece no extrato */
export const FILA_MOTIVO: Record<string, { motivo: string; rotulo: string }> = {
  retomada: { motivo: 'Reativação de clientes parados', rotulo: 'Reativar clientes parados' },
  ligar: { motivo: 'Reativação de clientes (marcar ligação)', rotulo: 'Reativar para marcar ligação' },
  faltou: { motivo: 'Remarcar quem faltou', rotulo: 'Remarcar quem faltou' },
  pos_presencial: { motivo: 'Pós-visita (perguntar como foi)', rotulo: 'Perguntar como foi a visita' },
};
const MOTIVOS_FILA = new Set(Object.values(FILA_MOTIVO).map((x) => x.motivo));
type Classe = 'util' | 'sab' | 'dom';
const dow = (dia: string) => new Date(`${dia}T12:00:00Z`).getUTCDay();
const classe = (dia: string): Classe => (dow(dia) === 0 ? 'dom' : dow(dia) === 6 ? 'sab' : 'util');
const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export const diaDaSemana = (dia: string) => SEMANA[dow(dia)];
const media = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

export interface FilaPrevista {
  tipo: string; rotulo: string; pendentes: number; custoCliente: number; porDia: number; total: number;
  /** dias do CALENDÁRIO até a fila esvaziar (null = parada ou desligada) */
  diasParaAcabar: number | null;
  /** a fila não roda em nenhum dia da semana */
  desligada: boolean;
}
export interface DiaFora { dia: string; motivo: string }
export interface Previsao {
  semBase: boolean;
  /** o saldo ainda não foi conferido: sem "dura até", sem "faltam" e sem alerta */
  saldoDesconhecido: boolean;
  base: { dias: string[]; util: number; sab: number; dom: number; semAmostra: Classe[]; testes: number; fora: DiaFora[] };
  fila: FilaPrevista[];
  gastoHoje: number;
  restanteHoje: number;
  proximos: { dia: string; previsto: number; saldoFim: number }[];
  acabaEm: { dia: string; emDias: number } | null;
  fimDoMes: { dia: string; precisa: number; falta: number | null };
  mes30: number;
  /** quanto recarregar para mais 30 dias (de 50 em 50); null sem saldo conferido */
  recarga30: number | null;
  tendencia: { pct: number; recente: number; antes: number } | null;
  frase: string;
}

/** o saldo no FIM de cada dia, de trás para frente a partir do saldo de agora (gasto e lançamentos do extrato) */
export function saldoNoFimDoDia(g: Gastos, saldoAgora: number): Map<string, number> {
  const movDia = new Map<string, number>();
  for (const m of g.movimentos) {
    if (m.tipo === 'taxa') continue;   // a taxa do Pix é paga junto com o Pix: não sai do saldo
    const d = new Date(m.em).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    movDia.set(d, (movDia.get(d) ?? 0) + m.valor);
  }
  const r = new Map<string, number>();
  let s = saldoAgora;
  for (let i = g.dias.length - 1; i >= 0; i--) {
    const d = g.dias[i];
    r.set(d.dia, s);
    s = s + d.total - (movDia.get(d.dia) ?? 0);   // o saldo no fim do dia anterior
  }
  return r;
}

const SALDO_ZERO = 1;   // R$ 1 ou menos no fim do dia = ficou sem saldo (parou de atender)

/**
 * A previsão a partir do GASTO REAL:
 *  · base = média por dia útil, sábado e domingo dos últimos 7 dias completos com a Allana funcionando, sem a
 *    montagem/testes (gasto de uma vez só) e sem as chamadas da fila (essas entram à parte, porque a fila acaba).
 *    Ficam de fora os dias anormais: o 1º dia (começou no meio do dia), o dia em que o saldo zerou (ela ficou parada)
 *    e o dia seguinte (ela responde de uma vez quem ficou esperando);
 *  · fila = clientes que ainda vão ser chamados × custo real por cliente chamado nos últimos 7 dias, no ritmo desde o
 *    1º envio da semana, só nos dias em que a fila roda;
 *  · hoje = o que falta do dia típico (o que já gastou hoje sai da conta).
 * Saldo nulo (ainda não conferido) não vira zero: a previsão de gasto sai, o "dura até" não.
 */
export function prever(g: Gastos, saldoAgora: number | null): Previsao {
  const hoje = g.hoje;
  const saldoBase = saldoAgora ?? g.saldo;
  const saldoDesconhecido = saldoBase == null;
  const saldo = Math.max(0, saldoBase ?? 0);
  const primeiroComCliente = g.dias.find((d) => d.comCliente > 0)?.dia;
  const todos = g.dias.filter((d) => d.dia < hoje && primeiroComCliente && d.dia >= primeiroComCliente);
  // os dias anormais
  const fimDia = saldoBase != null ? saldoNoFimDoDia(g, saldoBase) : null;
  const zerou = new Set(todos.filter((d) => (fimDia?.get(d.dia) ?? Infinity) <= SALDO_ZERO).map((d) => d.dia));
  const foraDe = (d: DiaGasto): string | null => {
    if (todos.length >= 3 && d.dia === todos[0].dia) return 'o 1º dia, começou no meio do dia';
    if (zerou.has(d.dia)) return 'ficou sem saldo e parou de atender';
    if (zerou.has(somaDias(d.dia, -1))) return 'a volta depois de ficar sem saldo (respondeu quem esperava)';
    return null;
  };
  const fora: DiaFora[] = [];
  let completos = todos.filter((d) => { const m = foraDe(d); if (m) fora.push({ dia: d.dia, motivo: m }); return !m; });
  if (!completos.length) { completos = todos; fora.length = 0; }   // sobrou nenhum: usa todos (melhor que nada)
  completos = completos.slice(-7);
  const baseDia = (d: DiaGasto) => d.total - Object.entries(d.motivos).reduce((s, [m, v]) => s + (m === MOTIVO_TESTES || MOTIVOS_FILA.has(m) ? v : 0), 0);
  const porClasse: Record<Classe, number[]> = { util: [], sab: [], dom: [] };
  for (const d of completos) porClasse[classe(d.dia)].push(baseDia(d));
  const geral = media(completos.map(baseDia));
  const semAmostra = (['util', 'sab', 'dom'] as Classe[]).filter((c) => !porClasse[c].length);
  const m: Record<Classe, number> = {
    util: porClasse.util.length ? media(porClasse.util) : geral,
    sab: porClasse.sab.length ? media(porClasse.sab) : geral,
    dom: porClasse.dom.length ? media(porClasse.dom) : geral,
  };
  const testes = completos.reduce((s, d) => s + (d.motivos[MOTIVO_TESTES] ?? 0), 0);

  // a fila: custo real por cliente chamado (7 dias) e o ritmo desde o 1º envio da semana
  const rodaEm = (dia: string) => g.filaDias.includes(dow(dia));
  const m7 = new Map(g.motivos['7'].map((x) => [x.motivo, x]));
  const fila: FilaPrevista[] = g.fila.filter((f) => FILA_MOTIVO[f.tipo] && f.pendentes > 0).map((f) => {
    const mot = m7.get(FILA_MOTIVO[f.tipo].motivo);
    const clientes = mot ? (mot.acionados && mot.acionados > 0 ? mot.acionados : mot.clientesComGasto) : 0;
    const custoCliente = mot && clientes > 0 ? mot.valor / clientes : 0;
    const desligada = !g.filaDias.length;
    const janela = Array.from({ length: 7 }, (_, i) => somaDias(hoje, -i)).filter((d) => !f.primeiroEnvio7d || d >= f.primeiroEnvio7d);
    const diasFila = janela.filter(rodaEm).length;
    const porDia = desligada || !diasFila ? 0 : f.enviadas7d / diasFila;
    // dias do calendário até esvaziar, andando dia a dia (domingo e dia sem fila não andam)
    let diasParaAcabar: number | null = null;
    if (porDia > 0) {
      let resta = f.pendentes;
      for (let i = 0; i <= 366 && resta > 0; i++) {
        if (rodaEm(somaDias(hoje, i))) resta -= porDia;
        if (resta <= 0) diasParaAcabar = i + 1;
      }
    }
    return { tipo: f.tipo, rotulo: FILA_MOTIVO[f.tipo].rotulo, pendentes: f.pendentes, custoCliente, porDia, total: f.pendentes * custoCliente, diasParaAcabar, desligada };
  });

  // dia a dia, a partir de hoje
  const restaFila = new Map(fila.map((f) => [f.tipo, f.pendentes]));
  const filaNoDia = (dia: string) => {
    if (!rodaEm(dia)) return 0;
    let v = 0;
    for (const f of fila) {
      const n = Math.min(f.porDia, restaFila.get(f.tipo) ?? 0);
      restaFila.set(f.tipo, (restaFila.get(f.tipo) ?? 0) - n);
      v += n * f.custoCliente;
    }
    return v;
  };
  const gastoHoje = g.dias.find((d) => d.dia === hoje)?.total ?? 0;
  const tipicoHoje = m[classe(hoje)] + filaNoDia(hoje);
  const restanteHoje = Math.max(0, tipicoHoje - gastoHoje);
  const proximos: Previsao['proximos'] = [];
  let s = saldo - restanteHoje;
  let acabaEm: Previsao['acabaEm'] = !saldoDesconhecido && s <= 0 ? { dia: hoje, emDias: 0 } : null;
  const fimMes = (() => { const d = new Date(`${hoje}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1, 0); return d.toISOString().slice(0, 10); })();
  let precisaMes = restanteHoje;
  let mes30 = 0;
  for (let i = 1; i <= 120; i++) {
    const dia = somaDias(hoje, i);
    const v = m[classe(dia)] + filaNoDia(dia);
    if (i <= 30) mes30 += v;
    if (dia <= fimMes) precisaMes += v;
    s -= v;
    if (i <= 14) proximos.push({ dia, previsto: v, saldoFim: Math.max(0, s) });
    if (!saldoDesconhecido && !acabaEm && s <= 0) acabaEm = { dia, emDias: i };
    if (i >= 30 && (acabaEm || saldoDesconhecido) && dia >= fimMes) break;
  }

  // tendência (só para mostrar): os 7 últimos dias completos contra os 7 de antes, semana contra semana
  const b = todos.filter((d) => !zerou.has(d.dia)).map(baseDia);
  const tendencia = b.length >= 14 ? (() => {
    const recente = media(b.slice(-7)); const antes = media(b.slice(-14, -7));
    return antes > 0 ? { pct: Math.round(((recente - antes) / antes) * 100), recente, antes } : null;
  })() : null;

  const semBase = completos.length === 0;
  const partes = [`R$ ${m.util.toFixed(2).replace('.', ',')} por dia útil`];
  if (!semAmostra.includes('sab')) partes.push(`R$ ${m.sab.toFixed(2).replace('.', ',')} no sábado`);
  if (!semAmostra.includes('dom')) partes.push(`R$ ${m.dom.toFixed(2).replace('.', ',')} no domingo`);
  const filaN = fila.reduce((x, f) => x + f.pendentes, 0);
  const foraTxt = fora.length ? ` Ficaram fora da conta: ${fora.map((x) => `${diaCurto(x.dia)} (${x.motivo})`).join('; ')}.` : '';
  const frase = semBase
    ? 'Ainda não há um dia completo de gasto para calcular a previsão.'
    : `Calculado com o gasto real de ${completos.length} ${completos.length === 1 ? 'dia' : 'dias'} (${diaCurto(completos[0].dia)} a ${diaCurto(completos[completos.length - 1].dia)}): ` +
      `${partes.join(', ')}${semAmostra.length ? ` (${semAmostra.map((c) => (c === 'sab' ? 'sábado' : c === 'dom' ? 'domingo' : 'dia útil')).join(' e ')} ainda sem dado: usei a média geral)` : ''}, ` +
      `sem os gastos de montagem e testes${filaN ? `; mais a fila de ${filaN} clientes para chamar de novo, no custo real por cliente e no ritmo dos últimos dias` : ''}.${foraTxt}`;

  return {
    semBase, saldoDesconhecido, base: { dias: completos.map((d) => d.dia), util: m.util, sab: m.sab, dom: m.dom, semAmostra, testes, fora },
    fila, gastoHoje, restanteHoje, proximos, acabaEm: saldoDesconhecido ? null : acabaEm,
    fimDoMes: { dia: fimMes, precisa: precisaMes, falta: saldoDesconhecido ? null : Math.max(0, precisaMes - saldo) },
    mes30,
    recarga30: saldoDesconhecido ? null : Math.max(0, Math.ceil((restanteHoje + mes30 - saldo) / 50) * 50),
    tendencia, frase,
  };
}

/* ---------------------------------------------------------------- buscas */
function erroAmigavel(msg: string): Error {
  return new Error(/sem_permissao|nao_autenticado/.test(msg) ? 'Só administrador ou supervisor vê os custos da Allana.' : msg);
}

export function usePessoasAllana(de: string, ate: string) {
  return useQuery({
    queryKey: ['allana-pessoas', de, ate],
    // o extrato muda a cada 10 min (a ponte): sem busca à toa
    staleTime: 300_000,
    refetchInterval: 600_000,
    placeholderData: (anterior) => anterior,
    queryFn: async (): Promise<PessoasAllana> => {
      if (!WA_REAL) return demoPessoas(de, ate);
      const { data, error } = await supabase!.rpc('allana_pessoas', { p_de: de, p_ate: ate });
      if (error) throw erroAmigavel(error.message);
      return normalizarPessoas(data as Cru, de, ate);
    },
  });
}

/** o custo do período, leve (a Visão geral não precisa da lista inteira das pessoas) */
export interface CustoDoPeriodo extends CustoPeriodo { de: string; ate: string; clientesComCusto: number }
export function normalizarCustoPeriodo(d: Cru | null | undefined, de: string, ate: string): CustoDoPeriodo {
  const c = (d ?? {}) as Cru;
  return {
    de: String(c.periodo?.de ?? de), ate: String(c.periodo?.ate ?? ate), clientesComCusto: num(c.clientes_com_custo),
    total: num(c.total), comCliente: num(c.com_cliente), conversaSemCliente: num(c.conversa_sem_cliente),
    outros: (Array.isArray(c.outros) ? c.outros : []).map((o: Cru) => ({ motivo: String(o.motivo), valor: num(o.valor) })),
    sincronizadoEm: txt(c.sincronizado_em), desde: txt(c.desde),
  };
}
export function useCustoPeriodoAllana(de: string, ate: string) {
  return useQuery({
    queryKey: ['allana-custo-periodo', de, ate],
    staleTime: 300_000,
    refetchInterval: 600_000,
    placeholderData: (anterior) => anterior,
    queryFn: async (): Promise<CustoDoPeriodo> => {
      if (!WA_REAL) { const d = demoPessoas(de, ate); return { ...d.custo, de, ate, clientesComCusto: d.pessoas.filter((p) => p.custo > 0).length }; }
      const { data, error } = await supabase!.rpc('allana_custo_periodo', { p_de: de, p_ate: ate });
      if (error) throw erroAmigavel(error.message);
      return normalizarCustoPeriodo(data as Cru, de, ate);
    },
  });
}

export function useConversaPrevia(conversa: string | undefined) {
  return useQuery({
    queryKey: ['allana-previa', conversa],
    enabled: !!conversa,
    staleTime: 60_000,
    queryFn: async (): Promise<Previa> => {
      if (!WA_REAL) return demoPrevia(conversa ?? '');
      const { data, error } = await supabase!.rpc('allana_conversa_previa', { p_conversa: conversa, p_n: 16 });
      if (error) throw erroAmigavel(error.message);
      return normalizarPrevia(data as Cru);
    },
  });
}

export function useGastosAllana() {
  return useQuery({
    queryKey: ['allana-gastos'],
    staleTime: 120_000,
    refetchInterval: 600_000,
    queryFn: async (): Promise<Gastos> => {
      if (!WA_REAL) return demoGastos();
      const { data, error } = await supabase!.rpc('allana_gastos');
      if (error) throw erroAmigavel(error.message);
      return normalizarGastos(data as Cru);
    },
  });
}

/** "Atualizar agora": a ponte busca o extrato na Allana (no máximo 1 vez por minuto) */
export async function atualizarCustosAgora(): Promise<void> {
  if (!WA_REAL) return;
  const { data, error } = await supabase!.functions.invoke('allana-ponte/custos', { body: {} });
  if (error || data?.erro) throw new Error('A Allana não respondeu agora. Tente de novo em um minuto.');
}

/* ---------------------------------------------------------------- DEMONSTRAÇÃO (só na prévia, nunca no real) */
const NOMES = ['Maria Aparecida', 'José Carlos', 'Ana Paula', 'Antônio Pereira', 'Francisca Lima', 'João Batista', 'Rosa Maria', 'Luiz Fernando',
  'Terezinha Souza', 'Paulo Roberto', 'Sebastiana Alves', 'Raimundo Nonato', 'Lúcia Helena', 'Pedro Henrique', 'Marlene Costa', 'Valdir Rocha'];
const NUMEROS = ['ANTONIO 2.0', 'CAF Principal', 'CAF Anúncios'];
const EQUIPE = ['Juliana', 'Giovana', 'Isadora'];
const PERFIS: string[][] = [
  ['falou', 'respondeu', 'assumiu'], ['falou', 'respondeu', 'repassado'], ['falou'], ['falou', 'respondeu', 'nao_elegivel'],
  ['falou', 'respondeu', 'visita_marcada'], ['falou', 'respondeu', 'ligacao_marcada', 'ligacao_feita'], ['falou', 'retomada'],
  ['falou', 'retomada', 'retomada_respondeu', 'respondeu'], ['falou', 'respondeu', 'repassado', 'fechou'], ['falou', 'followup'],
  ['falou', 'respondeu', 'visita_marcada', 'veio'], ['falou', 'respondeu', 'followup', 'followup_respondeu', 'followup_avancou', 'ligacao_marcada'],
];
export function demoPessoas(de: string, ate: string): PessoasAllana {
  const n = Math.min(160, 22 * diasEntre(de, ate));
  const pessoas: Pessoa[] = Array.from({ length: n }, (_, i) => {
    const tipos = PERFIS[(i * 7) % PERFIS.length];
    const dia = somaDias(ate, -(i % diasEntre(de, ate)));
    const dela = 2 + ((i * 5) % 14);
    return {
      id: `demo-${i}`, nome: `${NOMES[i % NOMES.length]}${i >= NOMES.length ? ` ${Math.floor(i / NOMES.length) + 1}` : ''}`,
      tel: `(${51 + (i % 4)}) •••••-${String(1000 + ((i * 397) % 9000)).slice(0, 4)}`, conversa: `demo-conv-${i}`, numero: NUMEROS[i % 3],
      pri: `${dia}T1${i % 9}:0${i % 6}:00Z`, ult: `${dia}T1${(i % 9)}:4${i % 6}:00Z`, tipos, dela, cliente: Math.max(0, dela - 2 - (i % 3)),
      equipeMsgs: tipos.includes('repassado') ? 3 : 0, etapa: tipos.includes('fechou') ? 'Fechado' : tipos.includes('nao_elegivel') ? 'Não elegível' : tipos.includes('repassado') ? 'Documentos' : 'Lead Qualificado',
      situacao: tipos.includes('fechou') ? 'ganho' : tipos.includes('nao_elegivel') ? 'perdido' : 'em_andamento',
      equipe: tipos.some((t) => ['repassado', 'visita_marcada', 'ligacao_marcada'].includes(t)) ? EQUIPE[i % 3] : undefined,
      custo: Math.round((0.04 + dela * 0.021 + (i % 5) * 0.013) * 10000) / 10000, cobrancas: Math.round(dela * 0.6),
      ultMsg: `${dia}T1${(i % 9)}:5${i % 6}:00Z`, allanaAtiva: !tipos.some((t) => ['repassado', 'visita_marcada', 'ligacao_marcada'].includes(t)),
    };
  });
  const comCliente = pessoas.reduce((s, p) => s + p.custo, 0);
  return {
    geradoEm: new Date().toISOString(), de, ate, pessoas,
    custo: { total: Math.round((comCliente + 3.4) * 100) / 100, comCliente: Math.round(comCliente * 100) / 100, conversaSemCliente: 0,
      outros: [{ motivo: 'Alana respondendo a equipe', valor: 2.9 }, { motivo: 'Avisos falados para a equipe', valor: 0.5 }],
      sincronizadoEm: new Date(Date.now() - 4 * 60000).toISOString(), desde: somaDias(ate, -20) },
  };
}
export function demoPrevia(conversa: string): Previa {
  const i = Number(conversa.replace(/\D/g, '')) || 0;
  const agora = Date.now();
  const t = (min: number) => new Date(agora - min * 60000).toISOString();
  return {
    mensagens: [
      { quem: 'cliente', tipo: 'texto', texto: 'Boa tarde, vi o anúncio sobre o desconto no meu benefício', em: t(95) },
      { quem: 'allana', tipo: 'texto', texto: 'Boa tarde! Aqui é a Allana, da equipe. Vou te ajudar a ver isso agora 😊', em: t(94) },
      { quem: 'allana', tipo: 'texto', texto: 'O senhor recebe aposentadoria ou pensão do INSS?', em: t(94) },
      { quem: 'cliente', tipo: 'audio', texto: '[áudio] Sim, aposentadoria. Estão descontando um valor que eu não conheço.', em: t(80) },
      { quem: 'allana', tipo: 'audio', texto: '[áudio] Entendi. Para a gente conferir, preciso da foto da sua identidade e de um comprovante de endereço.', em: t(79) },
      { quem: 'cliente', tipo: 'imagem', texto: '[foto]', em: t(40) },
      { quem: 'nota', tipo: 'nota_interna', texto: '🤖 Allana passou este cliente para a equipe (documentação completa).', em: t(38) },
      { quem: 'equipe', autor: EQUIPE[i % 3], tipo: 'texto', texto: 'Oi! Recebi seus documentos, já vou conferir.', em: t(20) },
    ],
    custos: [
      { dia: somaDias(new Date().toISOString().slice(0, 10), 0), motivo: 'Clientes sem resposta que a IA assumiu', custo: 0.212, cobrancas: 7 },
      { dia: somaDias(new Date().toISOString().slice(0, 10), -1), motivo: 'Reativação de clientes parados', custo: 0.084, cobrancas: 2 },
    ],
  };
}
export function demoGastos(): Gastos {
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const dias: DiaGasto[] = Array.from({ length: 12 }, (_, i) => {
    const dia = somaDias(hoje, i - 11);
    const c = classe(dia);
    const base = (c === 'dom' ? 18 : c === 'sab' ? 38 : 62) * (0.85 + ((i * 7) % 5) / 15) * (i === 11 ? 0.55 : 1);
    return {
      dia, total: base, comCliente: base * 0.95, clientes: Math.round(base * 4.2), recarga: i === 3 ? 300 : i === 8 ? 200 : 0,
      motivos: { 'Clientes sem resposta que a IA assumiu': base * 0.7, 'Reativação de clientes parados': base * 0.18, 'Confirmação de visitas': base * 0.04, 'Alana respondendo a equipe': base * 0.05, 'Conferência de qualidade das conversas': base * 0.03 },
    };
  });
  const mot = (f: number): MotivoGasto[] => [
    { motivo: 'Clientes sem resposta que a IA assumiu', valor: 190 * f, cobrancas: Math.round(4800 * f), clientesComGasto: Math.round(700 * f), acionados: Math.round(700 * f), responderam: Math.round(610 * f), porCliente: 0.27 },
    { motivo: 'Reativação de clientes parados', valor: 48 * f, cobrancas: Math.round(700 * f), clientesComGasto: Math.round(130 * f), acionados: Math.round(134 * f), responderam: Math.round(92 * f), porCliente: 0.36 },
    { motivo: 'Alana respondendo a equipe', valor: 13 * f, cobrancas: Math.round(60 * f), clientesComGasto: 0, acionados: null, responderam: null, porCliente: null },
    { motivo: 'Confirmação de visitas', valor: 10 * f, cobrancas: Math.round(120 * f), clientesComGasto: Math.round(40 * f), acionados: Math.round(44 * f), responderam: Math.round(30 * f), porCliente: 0.23 },
  ];
  return {
    geradoEm: new Date().toISOString(), hoje, desde: dias[0].dia, saldo: 129.42, sincronizadoEm: new Date(Date.now() - 4 * 60000).toISOString(),
    dias, motivos: { hoje: mot(0.12), '7': mot(1), '30': mot(1.6) },
    movimentos: [{ em: `${dias[8].dia}T13:00:00Z`, tipo: 'recarga', valor: 200, nota: 'Recarga (Pix)' }, { em: `${dias[3].dia}T13:00:00Z`, tipo: 'recarga', valor: 300, nota: 'Recarga (Pix)' }],
    fila: [{ tipo: 'retomada', pendentes: 120, enviadas7d: 110 }, { tipo: 'ligar', pendentes: 90, enviadas7d: 180 }, { tipo: 'faltou', pendentes: 4, enviadas7d: 6 }],
    filaDias: [1, 2, 3, 4, 5, 6],
  };
}
