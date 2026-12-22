import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { useOrg } from '@/context/OrgContext';
import { diaSP, horaSP, instanteSP, lerDemoAgenda, minutoSP, mudarInicioDemoAgenda, mudarStatusDemoAgenda, nomeDiaCurto, somaDias, type Reuniao } from './agenda';

/* LIGAÇÕES (dono 16/12): a lista única das ligações da equipe — as da Agenda (atd_reunioes) e as que a Allana combina
   (ligacoes_marcadas), com 15 minutos entre uma e outra do mesmo atendente. O servidor (migration 20261216220000) escolhe o
   horário da fila, filtra quem vê o quê e registra o resultado. `quando` = horário da fila; `pedido` = o que o cliente pediu. */

export const LIGACOES_REAL = isSupabaseConfigured && !!supabase;
export const INTERVALO_MIN = 15;
/** depois disso sem marcar o resultado, o aviso fica mais forte */
export const AVISO_FORTE_MIN = 10;
/** texto do dono, literal (16/12). É só um aviso na tela: o sistema não manda nada para o grupo. */
export const AVISO_GRUPO = 'Caso você não ligar para esse cliente, essa ação será reportada no grupo.';

export type ResultadoLigacao = 'realizada' | 'nao_atendeu';
export type StatusLigacao = 'marcada' | ResultadoLigacao;
export interface Ligacao {
  id: string; origem: 'agenda' | 'allana'; conversa_id: string | null; contato_id: string | null;
  cliente: string; telefone: string | null; atendente_id: string | null; atendente: string | null; meu: boolean;
  quando: string; pedido: string | null; duracao: number; forma: 'ligacao' | 'mensagem'; status: StatusLigacao;
  assunto: string | null; marcado_por: string | null; resultado_em: string | null; resultado_por: string | null;
  /** vezes que este cliente já não atendeu antes desta (30 dias) */
  sem_resposta?: number;
  /** o que a Allana escreveu ao passar o cliente (só nas listas de até 7 dias) */
  resumo?: string | null;
}
/** `janelas`: quem não liga o dia todo (id → [início, fim]); sem linha = das 9h15 às 16h45 */
export interface ListaLigacoes { eh_admin: boolean; ligacoes: Ligacao[]; janelas?: Record<string, [string, string]> }
export interface HoraAtende { hora: number; atendidas: number; total: number }

/** o controle começa aqui (dono 16/12: "vamos considerar só daqui pra frente"): as de antes não avisam nem contam; ficam só no calendário */
export const INICIO_CONTROLE = '2026-12-17';
export const aPartirDoInicio = (l: Ligacao[], inicio = INICIO_CONTROLE) => (LIGACOES_REAL ? depoisDe(l, inicio) : l);
export const depoisDe = (l: Ligacao[], inicio: string) => l.filter((x) => diaSP(x.quando) >= inicio);

/* ---------------- contas (puras, testadas) ---------------- */
export const minutosAte = (iso: string, agora: number) => Math.floor((Date.parse(iso) - agora) / 60_000);
const duracao = (m: number) => (m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}` : `${Math.floor(m / 1440)} ${m < 2880 ? 'dia' : 'dias'}`);

export type Tom = 'calmo' | 'agora' | 'atrasada';
/** "daqui a 8 min" · "é agora" · "atrasada há 12 min" */
export function situacao(l: Pick<Ligacao, 'quando'>, agora: number): { texto: string; tom: Tom } {
  const atraso = Math.floor((agora - Date.parse(l.quando)) / 60_000);
  if (atraso < 0) { const m = Math.ceil((Date.parse(l.quando) - agora) / 60_000); return { texto: `daqui a ${duracao(m)}`, tom: m <= 5 ? 'agora' : 'calmo' }; }
  if (atraso < 2) return { texto: 'é agora', tom: 'agora' };
  return { texto: `atrasada há ${duracao(atraso)}`, tom: 'atrasada' };
}
/** a da vez: a mais antiga sem resultado (atrasada primeiro, depois a próxima) */
export const daVez = (l: Ligacao[]) => l.filter((x) => x.status === 'marcada').sort((a, b) => a.quando.localeCompare(b.quando))[0] ?? null;

/** as que pedem o aviso na tela: só as minhas, de hoje, que já passaram da hora e ninguém marcou */
export function paraAvisar(l: Ligacao[], agora: number, adiadas: Record<string, number> = {}): Ligacao[] {
  const hoje = diaSP(new Date(agora));
  return l.filter((x) => x.meu && x.forma === 'ligacao' && x.status === 'marcada' && diaSP(x.quando) === hoje
    && Date.parse(x.quando) <= agora && (adiadas[x.id] ?? 0) <= agora).sort((a, b) => a.quando.localeCompare(b.quando));
}
/** o aviso só aparece no expediente: das 8h às 19h de São Paulo */
export const noExpediente = (agora: number) => { const h = horaSP(new Date(agora).toISOString()); return h >= '08:00' && h < '19:00'; };

export interface Numeros { marcadas: number; feitas: number; realizadas: number; naoAtendidas: number; faltam: number; atrasadas: number }
export function contar(l: Ligacao[], agora: number): Numeros {
  const realizadas = l.filter((x) => x.status === 'realizada').length, naoAtendidas = l.filter((x) => x.status === 'nao_atendeu').length;
  const abertas = l.filter((x) => x.status === 'marcada');
  return { marcadas: l.length, feitas: realizadas + naoAtendidas, realizadas, naoAtendidas, faltam: abertas.length, atrasadas: abertas.filter((x) => Date.parse(x.quando) <= agora).length };
}
export function porAtendente(l: Ligacao[], agora: number): ({ nome: string } & Numeros)[] {
  const m = new Map<string, Ligacao[]>();
  for (const x of l) { const n = x.atendente ?? 'Sem atendente'; m.set(n, [...(m.get(n) ?? []), x]); }
  return [...m].map(([nome, x]) => ({ nome, ...contar(x, agora) })).sort((a, b) => b.marcadas - a.marcadas || a.nome.localeCompare(b.nome));
}
/** "10:00" quando a fila mudou o horário que o cliente pediu */
export const pedidoDiferente = (l: Ligacao) => (l.pedido && Date.parse(l.pedido) !== Date.parse(l.quando) ? horaSP(l.pedido) : null);

/* ---------------- a fila em grupos ---------------- */
export interface Grupos { atrasadas: Ligacao[]; proximas: Ligacao[]; feitas: Ligacao[] }
export function agrupar(l: Ligacao[], agora: number): Grupos {
  const o = [...l].sort((a, b) => a.quando.localeCompare(b.quando));
  const passou = (x: Ligacao) => Date.parse(x.quando) + 2 * 60_000 <= agora;
  return { atrasadas: o.filter((x) => x.status === 'marcada' && passou(x)), proximas: o.filter((x) => x.status === 'marcada' && !passou(x)), feitas: o.filter((x) => x.status !== 'marcada') };
}

/* ---------------- quando tentar de novo ---------------- */
export const JANELA_PADRAO: [string, string] = ['09:15', '16:45'];
const QUARTO = INTERVALO_MIN * 60_000;
const diaUtil = (dia: string) => ![0, 6].includes(new Date(`${dia}T12:00:00Z`).getUTCDay());
function proximoDiaUtil(dia: string): string { let d = somaDias(dia, 1); while (!diaUtil(d)) d = somaDias(d, 1); return d; }

/** o primeiro horário livre a partir de `de`, em quartos de hora, dentro do horário de quem liga, só em dia útil */
export function vagaLivre(ocupadas: Pick<Ligacao, 'quando' | 'duracao'>[], de: number, janela: [string, string] = JANELA_PADRAO): string {
  let t = Math.ceil(de / QUARTO) * QUARTO;
  const bate = (x: number) => ocupadas.some((o) => { const a = Date.parse(o.quando); return a < x + QUARTO && a + Math.max(o.duracao, INTERVALO_MIN) * 60_000 > x; });
  for (let i = 0; i < 400; i++) {
    const iso = new Date(t).toISOString(), dia = diaSP(iso), hora = horaSP(iso);
    if (!diaUtil(dia) || hora > janela[1]) { t = Date.parse(instanteSP(proximoDiaUtil(dia), janela[0])); continue; }
    if (hora < janela[0]) { t = Date.parse(instanteSP(dia, janela[0])); continue; }
    if (!bate(t)) return iso;
    t += QUARTO;
  }
  return new Date(t).toISOString();
}
/** a hora do dia em que mais clientes atendem, dentro da janela; só com pelo menos 5 ligações naquela hora e mais da metade atendida */
export function melhorHora(h: HoraAtende[], janela: [string, string] = JANELA_PADRAO): HoraAtende | null {
  const ini = Number(janela[0].slice(0, 2)), fim = Number(janela[1].slice(0, 2));
  return h.filter((x) => x.total >= 5 && x.atendidas / x.total > 0.5 && x.hora >= ini && x.hora <= fim)
    .sort((a, b) => b.atendidas / b.total - a.atendidas / a.total || b.total - a.total)[0] ?? null;
}
export interface Sugestao { quando: string; motivo: string }
/** até três horários para tentar de novo: logo mais, na hora em que mais atendem e no próximo dia útil */
export function sugerir(a: { agora: number; ocupadas: Pick<Ligacao, 'quando' | 'duracao'>[]; janela?: [string, string]; horas: HoraAtende[]; original: string }): Sugestao[] {
  const janela = a.janela ?? JANELA_PADRAO, hoje = diaSP(new Date(a.agora)), saida: Sugestao[] = [];
  const por = (de: number, motivo: string) => { const q = vagaLivre(a.ocupadas, de, janela); if (!saida.some((s) => s.quando === q)) saida.push({ quando: q, motivo }); };
  const logo = vagaLivre(a.ocupadas, a.agora + 30 * 60_000, janela);
  if (diaSP(logo) === hoje) saida.push({ quando: logo, motivo: 'Ainda hoje' });
  const m = melhorHora(a.horas, janela);
  if (m) {
    const hh = `${String(m.hora).padStart(2, '0')}:00`;
    let t = Date.parse(instanteSP(hoje, hh));
    if (t < a.agora + 60 * 60_000) t = Date.parse(instanteSP(proximoDiaUtil(hoje), hh));
    por(t, `${m.atendidas} de ${m.total} atendem às ${m.hora}h`);
  }
  const igual = vagaLivre(a.ocupadas, Date.parse(instanteSP(proximoDiaUtil(hoje), horaSP(a.original))), janela);
  por(Date.parse(igual), horaSP(igual) === horaSP(a.original) ? 'No mesmo horário' : 'Primeiro horário livre');
  return saida.sort((x, y) => x.quando.localeCompare(y.quando)).slice(0, 3);
}
/** "hoje às 15:30" · "amanhã às 13:00" · "seg 21/12 às 13:00" */
export function falaQuando(iso: string, agora: number): string {
  const d = diaSP(iso), hoje = diaSP(new Date(agora));
  return `${d === hoje ? 'hoje' : d === somaDias(hoje, 1) ? 'amanhã' : nomeDiaCurto(d)} às ${horaSP(iso)}`;
}

/* ---------------- a régua do dia ---------------- */
/** das 9h às 17h; abre mais se houver ligação fora disso */
export function faixaDoDia(l: Pick<Ligacao, 'quando' | 'duracao'>[]): [number, number] {
  let a = 9 * 60, b = 17 * 60;
  for (const x of l) { const m = minutoSP(x.quando); a = Math.min(a, Math.floor(m / 60) * 60); b = Math.max(b, Math.ceil((m + x.duracao) / 60) * 60); }
  return [a, Math.min(b, 24 * 60)];
}

/** DDD + número para discar. O WhatsApp guarda muito celular sem o 9 da frente (só 8 dígitos); sem ele a ligação não completa. */
export function numeroBR(t: string): string | null {
  const d = t.replace(/\D/g, ''), n = d.length >= 12 && d.startsWith('55') ? d.slice(2) : d;
  if (n.length === 10 && /[6-9]/.test(n[2])) return `${n.slice(0, 2)}9${n.slice(2)}`;
  return n.length === 10 || n.length === 11 ? n : null;
}
/** "(51) 99999-9999" a partir do número com 55 */
export function foneBR(t: string): string {
  const n = numeroBR(t);
  return n ? `(${n.slice(0, 2)}) ${n.slice(2, -4)}-${n.slice(-4)}` : t;
}
export const linkTel = (t: string) => { const n = numeroBR(t); return n ? `tel:+55${n}` : `tel:+${t.replace(/\D/g, '')}`; };

/** as da Allana na mesma forma das reuniões, para o calendário e para a conta do horário livre */
export const comoReuniao = (l: Ligacao): Reuniao => ({
  id: 'allana:' + l.id, titulo: `Ligação com ${l.cliente}`, tipo: 'ligacao', inicio: l.quando, duracaoMin: l.duracao, responsavelId: l.atendente_id, responsavelNome: l.atendente,
  contatoId: l.contato_id, clienteNome: l.cliente, telefone: l.telefone, conversaId: l.conversa_id, local: null,
  observacao: `Marcada pela ${l.marcado_por ?? 'Allana'}: ${l.assunto ?? 'ligação combinada com o cliente'}`,
  status: l.status === 'realizada' ? 'feita' : l.status === 'nao_atendeu' ? 'faltou' : 'marcada', criadoPor: null,
});

/* ---------------- demonstração ---------------- */
let demoAllana: Ligacao[] | null = null;
function listaDemo(): Ligacao[] {
  demoAllana ??= (() => {
    const q = Math.floor(Date.now() / 900_000) * 900_000; // o quarto de hora de agora
    const l = (n: number, min: number, cliente: string, telefone: string, atendente: string, x: Partial<Ligacao> = {}): Ligacao => ({
      id: `d${n}`, origem: 'allana', conversa_id: `c${n}`, contato_id: null, cliente, telefone, atendente_id: 'u-' + atendente.toLowerCase(), atendente, meu: atendente === 'Matheus',
      quando: new Date(q + min * 60_000).toISOString(), pedido: new Date(q + min * 60_000).toISOString(), duracao: 15, forma: 'ligacao', status: 'marcada',
      assunto: 'Explicar a portabilidade', marcado_por: 'Allana', resultado_em: null, resultado_por: null, ...x });
    const feito = (min: number, status: ResultadoLigacao, por: string): Partial<Ligacao> => ({ status, resultado_em: new Date(q + min * 60_000).toISOString(), resultado_por: por });
    return [
      l(1, -90, 'Terezinha Alves', '5551998871234', 'Matheus', feito(-88, 'realizada', 'Matheus')),
      l(2, -75, 'Walter Nunes', '5551997762210', 'Matheus', feito(-74, 'nao_atendeu', 'Matheus')),
      l(3, -60, 'Cleusa Martins', '5551996541187', 'Isadora', feito(-55, 'realizada', 'Isadora')),
      l(4, -15, 'Antônio Pereira', '5551985439021', 'Matheus', { sem_resposta: 1, resumo: 'Antônio, aposentado, de Canoas, tem empréstimo no Agibank. Mandou RG e conta de luz e passou a senha do gov.br. Pode receber a ligação a qualquer hora da tarde.' }),
      l(5, 15, 'Maria Aparecida Souza', '5551999017745', 'Matheus', { resumo: 'Maria é pensionista e tem empréstimo na Crefisa. Mandou a identidade. Falta o comprovante de residência, que ela ficou de enviar hoje.' }),
      l(6, 30, 'José Carlos Lima', '5551984320096', 'Matheus', { resumo: 'José Carlos recebe aposentadoria e tem empréstimo no BMG. Mandou identidade, conta de água e os três documentos do INSS.', pedido: new Date(q + 15 * 60_000).toISOString() }),
      l(7, 45, 'Neusa Pacheco', '5551993456610', 'Matheus', { pedido: new Date(q + 15 * 60_000).toISOString() }),
      l(8, -30, 'Ivone Castro', '5551992210934', 'Giovana'),
      l(9, 15, 'Ademir Rocha', '5551981147720', 'Juliana'),
      l(10, 30, 'Lourdes Machado', '5551997003318', 'Giovana'),
      l(11, -1440, 'Osvaldo Teixeira', '5551986674402', 'Matheus'),
    ];
  })();
  const daAgenda = lerDemoAgenda().filter((r) => r.tipo === 'ligacao' && r.status !== 'cancelada').map((r): Ligacao => ({
    id: r.id, origem: 'agenda', conversa_id: r.conversaId, contato_id: null, cliente: r.clienteNome ?? 'Cliente', telefone: r.telefone, atendente_id: r.responsavelId, atendente: r.responsavelNome,
    meu: r.responsavelNome === 'Matheus', quando: r.inicio, pedido: null, duracao: r.duracaoMin, forma: 'ligacao', status: r.status === 'feita' ? 'realizada' : r.status === 'faltou' ? 'nao_atendeu' : 'marcada',
    assunto: r.titulo, marcado_por: null, resultado_em: null, resultado_por: null }));
  return [...demoAllana, ...daAgenda];
}

/* ---------------- servidor ---------------- */
const CHAVE = 'ligacoes';
export function useLigacoes(ini: string, fim: string, ativo = true) {
  const { currentOrg } = useOrg();
  return useQuery({
    queryKey: [CHAVE, currentOrg?.id, ini, fim],
    enabled: ativo && !!currentOrg?.id,
    refetchInterval: 60_000,
    staleTime: 20_000,
    queryFn: async (): Promise<ListaLigacoes> => {
      if (!LIGACOES_REAL) return { eh_admin: true, janelas: { 'u-giovana': ['13:00', '16:45'] }, ligacoes: listaDemo().filter((l) => l.quando >= ini && l.quando < fim).sort((a, b) => a.quando.localeCompare(b.quando)) };
      const { data, error } = await supabase!.rpc('ligacoes_lista', { p_org: currentOrg.id, p_ini: ini, p_fim: fim });
      if (error) throw new Error(error.message);
      return data as ListaLigacoes;
    },
  });
}
export const janelaDoDia = (dia: string): [string, string] => [instanteSP(dia, '00:00'), instanteSP(somaDias(dia, 1), '00:00')];

/** a que horas os clientes atendem (60 dias, a equipe toda) */
export function useHorasAtende(ativo = true) {
  const { currentOrg } = useOrg();
  return useQuery({
    queryKey: [CHAVE, 'horas', currentOrg?.id], enabled: ativo && !!currentOrg?.id, staleTime: 30 * 60_000,
    queryFn: async (): Promise<HoraAtende[]> => {
      if (!LIGACOES_REAL) return [[9, 5, 11], [10, 8, 13], [11, 1, 2], [12, 0, 1], [13, 14, 18], [14, 7, 8], [15, 1, 1], [16, 1, 1]].map(([hora, atendidas, total]) => ({ hora, atendidas, total }));
      const { data, error } = await supabase!.rpc('ligacoes_horas', { p_org: currentOrg.id });
      if (error) throw new Error(error.message);
      return (data ?? []) as HoraAtende[];
    },
  });
}

const ERRO: Record<string, string> = {
  passado: 'Esse horário já passou. Escolha outro.',
  sem_permissao: 'Só quem ficou com esta ligação (ou o administrador) pode marcar o resultado.',
  ja_registrada: 'Outra pessoa já marcou o resultado desta ligação.', cancelada: 'Esta ligação foi cancelada.',
  ja_tem_outra: 'Este cliente já tem outra ligação marcada.',
  dia_fechado: 'Nesse dia não tem atendimento. Escolha outro dia.', fora_do_horario: 'As ligações são das 9h às 17h. Escolha outro horário.',
};
export function useResultadoLigacao() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { origem: Ligacao['origem']; id: string; resultado: StatusLigacao | 'cancelada' }) => {
      if (!LIGACOES_REAL) {
        if (a.origem === 'agenda') { mudarStatusDemoAgenda(a.id, a.resultado === 'realizada' ? 'feita' : a.resultado === 'nao_atendeu' ? 'faltou' : a.resultado); return; }
        listaDemo();
        demoAllana = a.resultado === 'cancelada' ? demoAllana!.filter((l) => l.id !== a.id)
          : demoAllana!.map((l) => (l.id === a.id ? { ...l, status: a.resultado as StatusLigacao, resultado_em: a.resultado === 'marcada' ? null : new Date().toISOString(), resultado_por: a.resultado === 'marcada' ? null : 'Matheus' } : l));
        return;
      }
      const { data, error } = await supabase!.rpc('ligacao_resultado', { p_origem: a.origem, p_id: a.id, p_resultado: a.resultado });
      const erro = (data as { erro?: string } | null)?.erro;
      if (error || erro) throw new Error((erro && ERRO[erro]) || 'Não deu para marcar agora. Tente de novo.');
    },
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: [CHAVE] }), qc.invalidateQueries({ queryKey: ['agenda'] }), qc.invalidateQueries({ queryKey: ['allana-dia'] })]),
  });
}

/** muda o dia ou a hora de uma ligação que ainda não aconteceu */
export function useRemarcarLigacao() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { origem: Ligacao['origem']; id: string; quando: string }) => {
      if (!LIGACOES_REAL) {
        if (a.origem === 'agenda') mudarInicioDemoAgenda(a.id, a.quando);
        else { listaDemo(); demoAllana = demoAllana!.map((l) => (l.id === a.id ? { ...l, quando: a.quando, pedido: a.quando } : l)); }
        return;
      }
      const { data, error } = await supabase!.rpc('ligacao_remarcar', { p_origem: a.origem, p_id: a.id, p_quando: a.quando });
      const r = data as { erro?: string; livre?: string } | null;
      if (r?.erro === 'horario_ocupado') throw new Error(`Já tem uma ligação a menos de 15 minutos desse horário. O próximo livre é ${r.livre}.`);
      if (error || r?.erro) throw new Error((r?.erro && ERRO[r.erro]) || 'Não deu para remarcar agora. Tente de novo.');
    },
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: [CHAVE] }), qc.invalidateQueries({ queryKey: ['agenda'] }), qc.invalidateQueries({ queryKey: ['allana-dia'] })]),
  });
}
