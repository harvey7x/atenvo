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
export interface DiaAllana {
  eh_admin: boolean;
  /** as perguntas à Allana (parte 2) estão ligadas para esta pessoa? */
  perguntas?: boolean;
  ligacoes: LigacaoDia[];
  presenciais: PresencialDia[];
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
    clientes: {
      passados: 2, passados_meus: 1, esperando: 2, esperando_meus: 1,
      lista: [
        { conversa_id: 'c5', cliente: 'Terezinha Alves', atendente: 'Matheus', meu: true, tipo: 'passado', desde: em(-70), resumo: 'Mandou identidade, conta de luz e a senha do gov.br. Aceitou ligação em qualquer horário.' },
        { conversa_id: 'c6', cliente: 'Neusa Pacheco', atendente: 'Juliana', meu: false, tipo: 'passado', desde: em(-20), resumo: 'Recebe BPC/LOAS e tem empréstimo no BMG.' },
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

export interface RespostaAllana { texto: string; botoes: { rotulo: string; conversa: string }[]; restam?: number }

export async function perguntarAllana(org: string, mensagem: string): Promise<RespostaAllana> {
  if (!ALLANA_DIA_REAL) {
    await new Promise((r) => setTimeout(r, 700));
    return /ligar|liga/i.test(mensagem)
      ? { texto: 'Você tem **2 ligações** hoje:\n- Antônio Pereira, às 10h (já passou da hora)\n- Maria Aparecida Souza, às 12h', botoes: [{ rotulo: 'Antônio Pereira', conversa: 'c1' }, { rotulo: 'Maria Aparecida Souza', conversa: 'c2' }], restam: 29 }
      : { texto: 'Terezinha Alves está em **Documentos**. Ela já mandou a identidade, a conta de luz e a senha do gov.br.\n\nFalta combinar a ligação com o consultor.', botoes: [{ rotulo: 'Terezinha Alves', conversa: 'c5' }], restam: 28 };
  }
  const { data, error } = await supabase!.functions.invoke('allana-balao', { body: { org, mensagem, tela: window.location.pathname } });
  if (error || !data?.texto) throw new Error((data as { erro?: string } | null)?.erro ?? 'falhou');
  return { texto: data.texto, botoes: data.botoes ?? [], restam: data.restam };
}
export async function novaConversaAllana(org: string): Promise<void> {
  if (ALLANA_DIA_REAL) await supabase!.functions.invoke('allana-balao', { body: { org, acao: 'nova' } }).catch(() => null);
}

/* ---------- a Allana passou um cliente para você (dono 16/12): o aviso sai do ícone, com a voz dela ---------- */

export interface AvisoAllana { id: string; conversa_id: string; cliente: string; tipo: 'passou' | 'falha'; resumo: string | null; criado_em: string; falado: boolean;
  /** quando ela deve chamar a pessoa, se não for na hora da passagem (cobrança de clientes que ficaram esperando) */
  chamar_em?: string | null }
/** ela fala sozinha só o que acabou de acontecer; o mais antigo fica escrito, com o botão Ouvir */
export const FALA_ATE_MIN = 10;
/** a cobrança vale para quem abrir o Atenvo até 4 horas depois */
export const CHAMA_ATE_MIN = 240;

/** o próximo aviso que ela deve falar sozinha (o mais antigo entre os recentes que ninguém ouviu) */
export const proximoAFalar = (l: AvisoAllana[], agora: number, jaTentados: ReadonlySet<string>): AvisoAllana | undefined =>
  l.find((a) => !a.falado && !jaTentados.has(a.id) && -min(a.chamar_em ?? a.criado_em, agora) <= (a.chamar_em ? CHAMA_ATE_MIN : FALA_ATE_MIN));

let demoAvisos: AvisoAllana[] | null = null;
const avisosDemo = () => (demoAvisos ??= [
  { id: 'a1', conversa_id: 'c5', cliente: 'Terezinha Alves', tipo: 'passou', criado_em: new Date(Date.now() - 60_000).toISOString(), falado: false, resumo: 'Terezinha, de Canoas, recebe aposentadoria do INSS e tem empréstimo na Crefisa. Mandou identidade, conta de luz e a senha do gov.br. Pode receber a ligação a qualquer hora.' },
  { id: 'a2', conversa_id: 'c8', cliente: 'Cleusa Martins', tipo: 'falha', criado_em: new Date(Date.now() - 1_500_000).toISOString(), falado: true, resumo: 'Mandou a identidade. Falta o comprovante de residência.' },
]);

export function useAvisosAllana() {
  const { currentOrg } = useOrg();
  return useQuery({
    queryKey: ['allana-avisos', currentOrg?.id],
    enabled: !!currentOrg?.id,
    refetchInterval: ALLANA_DIA_REAL ? 20_000 : false,
    refetchIntervalInBackground: true, // com o Atenvo atrás de outra janela ela também avisa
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

/** o áudio do aviso; null = sem voz agora (já tocou em outra aba, saldo no fim, voz desligada) */
export async function vozDoAviso(org: string, id: string, auto: boolean): Promise<string | null> {
  if (!ALLANA_DIA_REAL) return null;
  const { data, error } = await supabase!.functions.invoke('allana-balao', { body: { org, acao: 'falar_aviso', id, auto } });
  return error ? null : ((data as { url?: string } | null)?.url ?? null);
}
