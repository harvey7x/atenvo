/* FLUXO DO KANBAN no painel da Allana (dono 20/12: "quantas pessoas entraram no Novos, quantas foram passadas para
   documentação, para qualificação, aonde elas ficaram, quanto tempo foi para cada uma delas passar para cada etapa").
   Os números saem da função do banco kanban_fluxo (migração 20261220000000), que lê a história de cada card no audit_log. */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { WA_REAL } from '@/data/whatsapp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cru = any;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const minOuNada = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

export interface EtapaFluxo {
  id: string; nome: string; ordem: number;
  entraram: number; sairam: number; ateChegarMin: number | null; naEtapaMin: number | null; agora: number; parados: number;
}
export interface CoorteFluxo { nome: string; ordem: number | null; status: string; n: number }
export interface DiaFluxo { dia: string; coluna: string; n: number }
export interface MovFluxo { de: string; para: string; n: number }
export interface FluxoKanban { agora: string; criados: number; etapas: EtapaFluxo[]; coorte: CoorteFluxo[]; porDia: DiaFluxo[]; movimentos: MovFluxo[] }

export function normalizarFluxo(d: Cru | null | undefined): FluxoKanban {
  const c = (d ?? {}) as Cru;
  const lista = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    agora: String(c.agora ?? new Date().toISOString()),
    criados: num(c.criados),
    etapas: lista(c.etapas).map((e: Cru) => ({
      id: String(e.id), nome: String(e.nome ?? ''), ordem: num(e.ordem),
      entraram: num(e.entraram), sairam: num(e.sairam), ateChegarMin: minOuNada(e.ate_chegar_min), naEtapaMin: minOuNada(e.na_etapa_min),
      agora: num(e.agora), parados: num(e.parados),
    })),
    coorte: lista(c.coorte).map((x: Cru) => ({ nome: String(x.nome ?? 'Sem etapa'), ordem: x.ordem == null ? null : num(x.ordem), status: String(x.status ?? ''), n: num(x.n) })),
    porDia: lista(c.por_dia).map((x: Cru) => ({ dia: String(x.dia), coluna: String(x.coluna), n: num(x.n) })),
    movimentos: lista(c.movimentos).map((x: Cru) => ({ de: String(x.de), para: String(x.para), n: num(x.n) })),
  };
}

function demo(de: string, ate: string): FluxoKanban {
  const e = (id: string, nome: string, ordem: number, entraram: number, sairam: number, ate1: number | null, na: number | null, agora: number, parados: number) =>
    ({ id, nome, ordem, entraram, sairam, ate_chegar_min: ate1, na_etapa_min: na, agora, parados });
  return normalizarFluxo({
    criados: 120,
    etapas: [e('n', 'Lead Novo', 0, 124, 98, 0, 12, 40, 22), e('q', 'Lead Qualificado', 1, 84, 60, 9, 1500, 51, 30), e('d', 'Coleta de documentação', 3, 22, 4, 3600, 30, 18, 2), e('f', 'Fechado', 7, 5, 0, 2900, null, 0, 0)],
    coorte: [{ nome: 'Lead Novo', ordem: 0, status: 'em_andamento', n: 30 }, { nome: 'Lead Qualificado', ordem: 1, status: 'em_andamento', n: 40 }, { nome: 'Coleta de documentação', ordem: 3, status: 'em_andamento', n: 18 }],
    por_dia: [{ dia: de, coluna: 'n', n: 60 }, { dia: ate, coluna: 'n', n: 64 }],
    movimentos: [{ de: 'Lead Novo', para: 'Lead Qualificado', n: 70 }],
  });
}

export function useFluxoKanban(de: string, ate: string) {
  return useQuery({
    queryKey: ['kanban-fluxo', de, ate],
    staleTime: 60_000,
    refetchInterval: 180_000,
    placeholderData: (anterior) => anterior,
    enabled: !!de && !!ate,
    queryFn: async (): Promise<FluxoKanban> => {
      if (!WA_REAL) return demo(de, ate);
      const { data, error } = await supabase!.rpc('kanban_fluxo', { p_de: de, p_ate: ate });
      if (error) throw new Error(/sem_permissao|nao_autenticado/.test(error.message) ? 'Só administrador ou supervisor vê o fluxo do Kanban.' : error.message);
      return normalizarFluxo(data as Cru);
    },
  });
}
