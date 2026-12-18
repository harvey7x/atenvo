import { supabase } from '@/lib/supabase';

/* PARA LIGAR (dono 17/12, caso Eva): quem tem a ligação marcada precisa abrir a conversa, mesmo que o cliente seja de
   outra pessoa da equipe (a manhã da Giovana é dividida; só muda quem liga, o cliente continua dela). Aqui ficam as
   conversas das MINHAS ligações, dos últimos 7 dias até daqui a 4 dias (correção da Juliana, 18/12: a ligação de ontem
   ficou "não atendeu" e, no dia seguinte, ela não conseguia abrir a conversa para tentar de novo). Melhor esforço: com erro,
   vale só a carteira, como antes. */
export const DIAS_ANTES = 7;
const VALIDADE_MS = 60_000;
interface Guardado { ids: ReadonlySet<string>; em: number; buscando: Promise<ReadonlySet<string>> | null }
const POR_ORG = new Map<string, Guardado>();
const NENHUMA: ReadonlySet<string> = new Set();

export interface LigacaoMinha { conversa_id: string | null; meu: boolean }
export const conversasParaLigar = (l: LigacaoMinha[]): ReadonlySet<string> =>
  new Set(l.filter((x) => x.meu && x.conversa_id).map((x) => x.conversa_id!));

export const paraLigar = (orgId: string): ReadonlySet<string> => POR_ORG.get(orgId)?.ids ?? NENHUMA;

export function garantirParaLigar(orgId: string, agora = Date.now()): Promise<ReadonlySet<string>> {
  const g = POR_ORG.get(orgId) ?? { ids: NENHUMA, em: 0, buscando: null };
  POR_ORG.set(orgId, g);
  if (g.buscando) return g.buscando;
  if (agora - g.em < VALIDADE_MS) return Promise.resolve(g.ids);
  g.buscando = (async () => {
    try {
      const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(agora));
      const hoje = Date.parse(`${dia}T00:00:00-03:00`);
      const { data, error } = await supabase!.rpc('ligacoes_lista', { p_org: orgId, p_ini: new Date(hoje - DIAS_ANTES * 86_400_000).toISOString(), p_fim: new Date(hoje + 5 * 86_400_000).toISOString() });
      if (!error) { g.ids = conversasParaLigar(((data as { ligacoes?: LigacaoMinha[] } | null)?.ligacoes) ?? []); g.em = agora; }
    } catch { /* fica com o que já tinha */ } finally { g.buscando = null; }
    return g.ids;
  })();
  return g.buscando;
}
