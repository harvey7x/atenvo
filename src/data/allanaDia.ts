import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { useOrg } from '@/context/OrgContext';

/* O DIA NO ÍCONE DA ALLANA (dono 16/12): os lembretes saíram da tela e ficam no ícone — ligações combinadas, presenciais
   de hoje e clientes que esperam a equipe. Só leitura do banco (RPC allana_dia): não gasta IA. O atendente recebe só os
   clientes dele; o administrador recebe todos, com `meu` para separar. A baixa usa a RPC que já existia. */

export const ALLANA_DIA_REAL = isSupabaseConfigured && !!supabase;
/** a ligação conta no número do ícone 15 min antes; o presencial, 1 hora antes (o texto que o dono aprovou) */
export const ANTES_LIGACAO_MIN = 15;
export const ANTES_PRESENCIAL_MIN = 60;

export interface LigacaoDia {
  id: string; conversa_id: string | null; cliente: string; atendente: string | null; meu: boolean;
  quando: string; hora: string | null; periodo: 'manha' | 'tarde'; forma: 'ligacao' | 'mensagem';
}
export interface PresencialDia { id: string; conversa_id: string | null; cliente: string; atendente: string | null; meu: boolean; quando: string }
export interface ClienteDia {
  conversa_id: string; cliente: string; atendente: string | null; meu: boolean; tipo: 'passado' | 'esperando'; desde: string; resumo: string | null;
}
/** passado pela Allana e já respondido pela equipe: continua na lista, com o sinal de quem falou por último */
export interface RespondidoDia {
  conversa_id: string; cliente: string; atendente: string | null; meu: boolean; desde: string; resumo: string | null;
  /** 'equipe' = o cliente respondeu e espera a equipe; 'cliente' = a equipe respondeu e espera o cliente */
  vez: 'equipe' | 'cliente';
}
export interface DiaAllana {
  eh_admin: boolean;
  /** as perguntas à Allana (parte 2) estão ligadas para esta pessoa? */
  perguntas?: boolean;
  ligacoes: LigacaoDia[];
  presenciais: PresencialDia[];
  respondidos?: RespondidoDia[];
  clientes: { passados: number; passados_meus: number; esperando: number; esperando_meus: number; lista: ClienteDia[] };
}
export type Baixa = 'ligou' | 'nao_atendeu';

const min = (iso: string, agora: number) => Math.round((Date.parse(iso) - agora) / 60_000);

/** o que pede ação AGORA, só da própria pessoa: é o número do ícone */
export function paraAgora(d: DiaAllana | undefined, agora: number): number {
  if (!d) return 0;
  return d.ligacoes.filter((l) => l.meu && min(l.quando, agora) <= ANTES_LIGACAO_MIN).length
    + d.presenciais.filter((p) => { const m = min(p.quando, agora); return p.meu && m <= ANTES_PRESENCIAL_MIN && m >= 0; }).length;
}

const duracao = (m: number) => (m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}` : `${Math.floor(m / 1440)} ${m < 2880 ? 'dia' : 'dias'}`);
const relogio = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });

/** "12:00 · daqui a 10 min" · "10:00 · atrasada há 2h" · "à tarde" */
export function quandoLigacao(l: LigacaoDia, agora: number): { texto: string; tom: 'calmo' | 'agora' | 'atrasada' } {
  const m = min(l.quando, agora);
  const base = l.hora ? relogio(l.quando) : l.periodo === 'manha' ? 'de manhã' : 'à tarde';
  if (m > ANTES_LIGACAO_MIN) return { texto: base, tom: 'calmo' };
  if (m > 0) return { texto: `${base} · daqui a ${duracao(m)}`, tom: 'agora' };
  if (m > -5) return { texto: `${base} · agora`, tom: 'agora' };
  return { texto: `${base} · atrasada há ${duracao(-m)}`, tom: 'atrasada' };
}
export function quandoPresencial(p: PresencialDia, agora: number): { texto: string; tom: 'calmo' | 'agora' } {
  const m = min(p.quando, agora);
  if (m > ANTES_PRESENCIAL_MIN) return { texto: relogio(p.quando), tom: 'calmo' };
  if (m > 0) return { texto: `${relogio(p.quando)} · daqui a ${duracao(m)}`, tom: 'agora' };
  return { texto: `${relogio(p.quando)} · falta marcar se veio`, tom: 'calmo' };
}
export const haQuanto = (iso: string, agora: number) => `há ${duracao(Math.max(1, -min(iso, agora)))}`;

function demo(): DiaAllana {
  const em = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
  return {
    eh_admin: true, perguntas: true,
    ligacoes: [
      { id: 'l1', conversa_id: 'c1', cliente: 'Antônio Pereira', atendente: 'Matheus', meu: true, quando: em(-95), hora: '10h', periodo: 'manha', forma: 'ligacao' },
      { id: 'l2', conversa_id: 'c2', cliente: 'Maria Aparecida Souza', atendente: 'Matheus', meu: true, quando: em(10), hora: '12h', periodo: 'tarde', forma: 'ligacao' },
      { id: 'l3', conversa_id: 'c3', cliente: 'Ivone Castro', atendente: 'Giovana', meu: false, quando: em(150), hora: '15h', periodo: 'tarde', forma: 'ligacao' },
    ],
    presenciais: [{ id: 'p1', conversa_id: 'c4', cliente: 'José Carlos Lima', atendente: 'Matheus', meu: true, quando: em(45) }],
    respondidos: [
      { conversa_id: 'c10', cliente: 'Lourdes Martins', atendente: 'Matheus', meu: true, desde: em(-12), vez: 'equipe', resumo: 'Mandou RG, conta de luz e a senha do gov.br. Aceitou ligação.' },
      { conversa_id: 'c11', cliente: 'Osvaldo Teixeira', atendente: 'Matheus', meu: true, desde: em(-95), vez: 'cliente', resumo: 'Aposentado, com empréstimo no Agibank. Mandou a CNH.' },
      { conversa_id: 'c12', cliente: 'Iara Fontoura', atendente: 'Juliana', meu: false, desde: em(-40), vez: 'cliente', resumo: 'Pensionista, com empréstimo na Facta.' },
    ],
    clientes: {
      passados: 3, passados_meus: 1, esperando: 2, esperando_meus: 1,
      lista: [
        { conversa_id: 'c5', cliente: 'Terezinha Alves', atendente: 'Matheus', meu: true, tipo: 'passado', desde: em(-70), resumo: 'Mandou identidade, conta de luz e a senha do gov.br. Aceitou ligação em qualquer horário.' },
        { conversa_id: 'c6', cliente: 'Neusa Pacheco', atendente: 'Juliana', meu: false, tipo: 'passado', desde: em(-20), resumo: 'Recebe BPC/LOAS e tem empréstimo no BMG.' },
        { conversa_id: 'c9', cliente: 'Ademir Rocha', atendente: 'Juliana', meu: false, tipo: 'passado', desde: em(-250), resumo: 'Mandou CNH, conta de água e a senha do gov.br. Falta combinar o horário da ligação.' },
        { conversa_id: 'c7', cliente: 'Walter Nunes', atendente: 'Matheus', meu: true, tipo: 'esperando', desde: em(-34), resumo: null },
        { conversa_id: 'c8', cliente: 'Cleusa Martins', atendente: 'Isadora', meu: false, tipo: 'esperando', desde: em(-220), resumo: null },
      ],
    },
  };
}

export function useAllanaDia(ativo: boolean) {
  const { currentOrg } = useOrg();
  return useQuery({
    queryKey: ['allana-dia', currentOrg?.id],
    enabled: ativo && !!currentOrg?.id,
    refetchInterval: ALLANA_DIA_REAL ? 60_000 : false,
    staleTime: 30_000,
    queryFn: async (): Promise<DiaAllana> => {
      if (!ALLANA_DIA_REAL) return demo();
      const { data, error } = await supabase!.rpc('allana_dia', { p_org: currentOrg.id });
      if (error) throw new Error(error.message);
      return data as DiaAllana;
    },
  });
}

export function useBaixaLigacao() {
  const qc = useQueryClient();
  const { currentOrg } = useOrg();
  return useMutation({
    mutationFn: async (a: { id: string; status: Baixa }) => {
      if (!ALLANA_DIA_REAL) return;
      const { data, error } = await supabase!.rpc('ligacao_marcar_status', { p_id: a.id, p_status: a.status });
      const erro = (data as { erro?: string } | null)?.erro;
      // outra pessoa já deu baixa: a lista só precisa se atualizar
      if (error || (erro && erro !== 'ja_registrada' && erro !== 'cancelada')) throw new Error(error?.message ?? erro);
    },
    onSuccess: (_r, a) => {
      qc.setQueryData<DiaAllana>(['allana-dia', currentOrg?.id], (d) => d && { ...d, ligacoes: d.ligacoes.filter((l) => l.id !== a.id) });
      if (ALLANA_DIA_REAL) void qc.invalidateQueries({ queryKey: ['allana-dia'] });
    },
  });
}

/* ---------- perguntas à Allana (parte 2): função allana-balao, cobrada do saldo da Allana ---------- */

/** confirmar (22/12): respostas que a Allana preparou para o cliente; só saem no toque em Enviar */
export interface RespostaPreparada { conversa_id: string; cliente: string; mensagem: string }
export interface RespostaAllana { texto: string; botoes: { rotulo: string; conversa: string }[]; restam?: number; confirmar?: RespostaPreparada[] }

export async function perguntarAllana(org: string, mensagem: string, voz = false): Promise<RespostaAllana> {
  if (!ALLANA_DIA_REAL) {
    await new Promise((r) => setTimeout(r, 700));
    return /ligar|liga/i.test(mensagem)
      ? { texto: 'Você tem **2 ligações** hoje:\n- Antônio Pereira, às 10h (já passou da hora)\n- Maria Aparecida Souza, às 12h', botoes: [{ rotulo: 'Antônio Pereira', conversa: 'c1' }, { rotulo: 'Maria Aparecida Souza', conversa: 'c2' }], restam: 29 }
      : { texto: 'Terezinha Alves está em **Documentos**. Ela já mandou a identidade, a conta de luz e a senha do gov.br.\n\nFalta combinar a ligação com o consultor.', botoes: [{ rotulo: 'Terezinha Alves', conversa: 'c5' }], restam: 28 };
  }
  const { data, error } = await supabase!.functions.invoke('allana-balao', { body: { org, mensagem, tela: window.location.pathname, ...(voz ? { voz: true } : {}) } });
  if (error || !data?.texto) throw new Error((data as { erro?: string } | null)?.erro ?? 'falhou');
  return { texto: data.texto, botoes: data.botoes ?? [], restam: data.restam };
}
export async function novaConversaAllana(org: string): Promise<void> {
  if (ALLANA_DIA_REAL) await supabase!.functions.invoke('allana-balao', { body: { org, acao: 'nova' } }).catch(() => null);
}

/* ---------- a Allana passou um cliente para você (dono 16/12): uma notificação pequena no ícone, sem voz ---------- */

/** 'respondeu' (22/12): o cliente que a pessoa pediu para a Allana vigiar escreveu */
export interface AvisoAllana { id: string; conversa_id: string; cliente: string; tipo: 'passou' | 'falha' | 'respondeu' | TipoAlerta; resumo: string | null; criado_em: string }
/** (22/12) alertas que a Allana manda pela ponte: pedem atenção do atendente na conversa */
export type TipoAlerta = 'urgente' | 'visita_sem_agenda' | 'robo';
export const TITULO_ALERTA: Record<TipoAlerta, string> = { urgente: 'Urgente', visita_sem_agenda: 'Visita fora da agenda', robo: 'Robô de outra empresa' };
export const ehAlerta = (t: string | undefined): t is TipoAlerta => t === 'urgente' || t === 'visita_sem_agenda' || t === 'robo';
let demoAvisos: AvisoAllana[] | null = null;
const avisosDemo = () => (demoAvisos ??= [
  { id: 'a1', conversa_id: 'c5', cliente: 'Terezinha Alves', tipo: 'passou', criado_em: new Date(Date.now() - 60_000).toISOString(), resumo: 'Terezinha, de Canoas, recebe aposentadoria do INSS e tem empréstimo na Crefisa. Mandou identidade, conta de luz e a senha do gov.br. Pode receber a ligação a qualquer hora.' },
  { id: 'a2', conversa_id: 'c8', cliente: 'Cleusa Martins', tipo: 'falha', criado_em: new Date(Date.now() - 1_500_000).toISOString(), resumo: 'Mandou a identidade. Falta o comprovante de residência.' },
]);

export function useAvisosAllana() {
  const { currentOrg } = useOrg();
  return useQuery({
    queryKey: ['allana-avisos', currentOrg?.id],
    enabled: !!currentOrg?.id,
    refetchInterval: ALLANA_DIA_REAL ? 20_000 : false,
    refetchIntervalInBackground: true, // com o Atenvo atrás de outra janela o aviso também chega
    queryFn: async (): Promise<AvisoAllana[]> => {
      if (!ALLANA_DIA_REAL) return [...avisosDemo()];
      const { data, error } = await supabase!.rpc('allana_avisos_meus', { p_org: currentOrg.id });
      if (error) throw new Error(error.message);
      return (data ?? []) as AvisoAllana[];
    },
  });
}

export function useAvisoVisto() {
  const qc = useQueryClient();
  const { currentOrg } = useOrg();
  const chave = ['allana-avisos', currentOrg?.id];
  return useMutation({
    mutationFn: async (id: string) => {
      if (!ALLANA_DIA_REAL) { demoAvisos = avisosDemo().filter((a) => a.id !== id); return; }
      const { error } = await supabase!.rpc('allana_aviso_visto', { p_id: id });
      if (error) throw new Error(error.message);
    },
    onMutate: (id) => { qc.setQueryData<AvisoAllana[]>(chave, (l) => l?.filter((a) => a.id !== id)); },
    onSettled: () => { void qc.invalidateQueries({ queryKey: chave }); },
  });
}

/* ---------- saldo da Allana acabando (dono 21/12: "no ícone e no WhatsApp"): só para administradores ---------- */

export interface AvisoSaldo { id: number; tipo: 'saldo' | 'anthropic'; nivel: 'baixo' | 'zerado'; texto: string; criado_em: string }

export function useAvisoSaldo() {
  const { currentOrg } = useOrg();
  return useQuery({
    queryKey: ['allana-saldo-aviso', currentOrg?.id],
    enabled: !!currentOrg?.id && ALLANA_DIA_REAL,
    refetchInterval: 60_000,
    refetchIntervalInBackground: true,
    queryFn: async (): Promise<AvisoSaldo[]> => {
      const { data, error } = await supabase!.rpc('allana_saldo_aviso', { p_org: currentOrg.id });
      if (error) return [];
      return (data ?? []) as AvisoSaldo[];
    },
  });
}

export function useAvisoSaldoVisto() {
  const qc = useQueryClient();
  const { currentOrg } = useOrg();
  const chave = ['allana-saldo-aviso', currentOrg?.id];
  return useMutation({
    mutationFn: async (id: number) => { await supabase!.rpc('allana_saldo_aviso_visto', { p_id: id }); },
    onMutate: (id) => { qc.setQueryData<AvisoSaldo[]>(chave, (l) => l?.filter((a) => a.id !== id)); },
    onSettled: () => { void qc.invalidateQueries({ queryKey: chave }); },
  });
}

/* ---------- quem atender primeiro (dono 16/12): a etiqueta sai do resumo que a Allana escreveu, sem IA ---------- */

export type Etiqueta = 'pronto' | 'falta' | 'mensagem';
export const ROTULO_ETIQUETA: Record<Etiqueta, string> = { pronto: 'Pronto para ligar', falta: 'Falta documento', mensagem: 'Só por mensagem' };

const DOC = '(?:documentos?|comprovante|identidade|rg|cnh|fotos?|frente|verso|conta de (?:luz|[áa]gua)|carta de concess[ãa]o|hiscon|hist[óo]rico|extrato)';
const FALTA = new RegExp(`\\b(?:falta(?:m|ndo)?|sem|n[ãa]o (?:mandou|enviou|tem))\\s+(?:s[óo]\\s+|ainda\\s+|apenas\\s+)?(?:enviar\\s+|mandar\\s+)?(?:o|a|os|as|um|uma)?\\s*${DOC}\\b|ileg[íi]ve(?:l|is)`, 'i');
const MENSAGEM = /\bpor mensagem\b|n[ãa]o pode (?:atender|receber) liga|\bsem liga[çc][ãa]o\b/i;
const MANDOU = /\b(?:mandou|enviou|mandaram|enviaram|entregou|passou)\b|documentos? (?:recebidos|resolvidos|completos)/i;
/** a parte do INSS resolvida: a senha do gov.br ou os documentos que a substituem */
const INSS = /\bsenha\b|carta de concess|hiscon|hist[óo]rico de cr[ée]dito|extrato (?:de |do )?(?:consignad|inss|empr)|todos os documentos|documentos do inss resolvidos/i;
const SEM_SENHA = /(?:sem|n[ãa]o tem|n[ãa]o sabe|n[ãa]o lembra|falta|esqueceu|pr[óo]ximo passo:?[^.]{0,40})\s*(?:a |da )?senha/i;
const SUBSTITUI = /carta de concess|hiscon|hist[óo]rico de cr[ée]dito/i;
const FORA = /n[ãa]o [ée] eleg|n[ãa]o quer seguir|j[áa] assinou contrato|visita marcada|pr[óo]ximo passo|primeira vez/i;

/** Na dúvida, nenhuma etiqueta: errada atrapalha mais do que faltar. */
export function lerResumo(resumo: string | null | undefined): { etiquetas: Etiqueta[]; completo: boolean } {
  const r = (resumo ?? '').trim();
  if (!r || FORA.test(r)) return { etiquetas: [], completo: false };
  const falta = FALTA.test(r), msg = MENSAGEM.test(r);
  const completo = !falta && MANDOU.test(r) && INSS.test(r) && (!SEM_SENHA.test(r) || SUBSTITUI.test(r));
  return { completo, etiquetas: [...(falta ? ['falta' as const] : []), ...(msg ? ['mensagem' as const] : completo ? ['pronto' as const] : [])] };
}

/** quanto tempo o cliente espera: passou de 1 h chama atenção, passou de 3 h é demais */
export const tomEspera = (iso: string, agora: number): 'calmo' | 'atencao' | 'demais' => {
  const m = -min(iso, agora);
  return m >= 180 ? 'demais' : m >= 60 ? 'atencao' : 'calmo';
};
/** quem já mandou tudo vem primeiro (por ligação ou por mensagem); dentro de cada grupo, quem passou de 3 h sobe e o mais antigo vem antes */
export const ordenarNovos = <T extends { resumo: string | null; desde: string }>(l: T[], agora: number): T[] => {
  const peso = (x: T) => (lerResumo(x.resumo).completo ? 0 : 2) + (tomEspera(x.desde, agora) === 'demais' ? 0 : 1);
  return [...l].sort((a, b) => peso(a) - peso(b) || Date.parse(a.desde) - Date.parse(b.desde));
};

export interface LinhaEquipe { nome: string; novos: number; atrasadas: number; esperando: number; maisAntigo: string | null }
export function resumoEquipe(d: DiaAllana, agora: number): LinhaEquipe[] {
  const m = new Map<string, LinhaEquipe>();
  const de = (n: string | null) => { const k = n ?? 'Sem atendente'; let x = m.get(k); if (!x) m.set(k, (x = { nome: k, novos: 0, atrasadas: 0, esperando: 0, maisAntigo: null })); return x; };
  for (const c of d.clientes.lista) {
    const x = de(c.atendente);
    if (c.tipo === 'passado') x.novos++; else x.esperando++;
    if (!x.maisAntigo || Date.parse(c.desde) < Date.parse(x.maisAntigo)) x.maisAntigo = c.desde;
  }
  for (const l of d.ligacoes) { const x = de(l.atendente); if (quandoLigacao(l, agora).tom === 'atrasada') x.atrasadas++; }
  for (const p of d.presenciais) de(p.atendente);
  for (const p of d.respondidos ?? []) de(p.atendente);
  return [...m.values()].sort((a, b) => b.novos - a.novos || b.atrasadas - a.atrasadas || b.esperando - a.esperando || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/* PARADOS POR FALTA DE CRÉDITO (22/12, itens dos 52): quando a parte da Allana na Anthropic zera, ela só manda "instabilidade" e os clientes
   ficam esperando. A função do banco allana_parados_credito lista quem está nessa situação (o administrador vê todos; o atendente, os dele),
   se o cliente já recebeu o aviso e se tem visita ou ligação combinada para hoje. */
export interface ParadoCredito { conversa_id: string; cliente: string; atendente: string | null; parado_desde: string | null; avisado: boolean; combinado_hoje: string | null }
export function useParadosCredito(org: string | undefined) {
  return useQuery({
    queryKey: ['allana-parados-credito', org],
    enabled: !!org,
    staleTime: 60_000,
    refetchInterval: 180_000,
    retry: false,
    queryFn: async (): Promise<ParadoCredito[]> => {
      if (!supabase) return [];
      const { data, error } = await supabase.rpc('allana_parados_credito', { p_org: org });
      if (error) { if (/sem_acesso/.test(error.message)) return []; throw new Error(error.message); }
      return ((data ?? []) as ParadoCredito[]).map((r) => ({ ...r, cliente: r.cliente || 'Cliente', avisado: !!r.avisado }));
    },
  });
}
