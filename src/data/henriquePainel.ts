/* ============================================================================
   Remarketing do HENRIQUE — o painel (dono 28/11: "um dashboard mostrando como
   está o remarketing, se está dando certo").
   Só LEITURA: a RPC henrique_painel (migration 20261128240000) devolve o estado
   do Henrique (ligado, número, horário), a fila de quem ele pode chamar, o funil
   dos assumidos no período, a série dia a dia e os últimos assumidos.
   Em modo demo, números de exemplo (a prévia mostra o painel "funcionando").
   ============================================================================ */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { WA_REAL } from '@/data/whatsapp';

export type SituacaoRmk = 'aguardando' | 'respondeu' | 'aceitou' | 'documentos' | 'atendente' | 'fechado' | 'recusou';

export interface HenriquePainel {
  dias: number;
  geradoEm: string;
  fila: number | null;
  hoje: number;
  config: {
    ligado: boolean; canal: string | null; canalSaudavel: boolean; canalStatus: string | null;
    horaIni: number; horaFim: number; diasSemana: number[]; tetoDia: number; silencioH: number;
  };
  funil: { assumidos: number; responderam: number; aceitaram: number; documentos: number; comAtendente: number; fechados: number; recusaram: number };
  serie: { dia: string; assumidos: number; responderam: number; fechados: number }[];
  ultimos: { conversaId: string; nome: string; assumidoEm: string; respondeuEm: string | null; ultimaEm: string | null; situacao: SituacaoRmk }[];
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);

/** a resposta crua da RPC → o formato da tela (campos ausentes viram zero, nunca quebram a tela) */
export function normalizarPainel(d: Record<string, unknown> | null | undefined): HenriquePainel {
  const r = (d ?? {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const c = r.config ?? {};
  const f = r.funil ?? {};
  return {
    dias: num(r.dias) || 14,
    geradoEm: String(r.gerado_em ?? new Date().toISOString()),
    fila: r.fila == null ? null : num(r.fila),
    hoje: num(r.hoje),
    config: {
      ligado: !!c.ligado, canal: c.canal ?? null, canalSaudavel: !!c.canal_saudavel, canalStatus: c.canal_status ?? null,
      horaIni: num(c.hora_ini) || 10, horaFim: num(c.hora_fim) || 17,
      diasSemana: Array.isArray(c.dias_semana) ? c.dias_semana.map(num) : [1, 2, 3, 4, 5],
      tetoDia: num(c.teto_dia), silencioH: num(c.silencio_h),
    },
    funil: {
      assumidos: num(f.assumidos), responderam: num(f.responderam), aceitaram: num(f.aceitaram), documentos: num(f.documentos),
      comAtendente: num(f.com_atendente), fechados: num(f.fechados), recusaram: num(f.recusaram),
    },
    serie: (Array.isArray(r.serie) ? r.serie : []).map((s: any) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
      dia: String(s.dia), assumidos: num(s.assumidos), responderam: num(s.responderam), fechados: num(s.fechados),
    })),
    ultimos: (Array.isArray(r.ultimos) ? r.ultimos : []).map((u: any) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
      conversaId: String(u.conversa_id), nome: String(u.nome ?? '').trim() || 'Cliente', assumidoEm: String(u.assumido_em),
      respondeuEm: u.respondeu_em ?? null, ultimaEm: u.ultima_em ?? null, situacao: (u.situacao ?? 'aguardando') as SituacaoRmk,
    })),
  };
}

/* ---- demonstração: 14 dias de um Henrique ligado (15/dia de teto), números plausíveis ---- */
export function demoPainel(agora = Date.now()): HenriquePainel {
  const dia = (k: number) => new Date(agora - k * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const ass = [0, 0, 12, 15, 15, 14, 15, 0, 0, 15, 13, 15, 15, 9];
  const resp = [0, 0, 4, 6, 7, 5, 6, 1, 0, 7, 5, 6, 8, 4];
  const fech = [0, 0, 0, 1, 0, 1, 2, 0, 0, 1, 1, 0, 2, 1];
  const serie = ass.map((_, i) => ({ dia: dia(13 - i), assumidos: ass[i], responderam: resp[i], fechados: fech[i] }));
  const h = (min: number) => new Date(agora - min * 60_000).toISOString();
  return {
    dias: 14, geradoEm: new Date(agora).toISOString(), fila: 142, hoje: 9,
    config: { ligado: true, canal: 'MURILLO CHIP', canalSaudavel: true, canalStatus: 'conectado', horaIni: 10, horaFim: 17, diasSemana: [1, 2, 3, 4, 5], tetoDia: 15, silencioH: 36 },
    funil: { assumidos: 158, responderam: 59, aceitaram: 31, documentos: 18, comAtendente: 12, fechados: 9, recusaram: 6 },
    serie,
    ultimos: [
      { conversaId: 'wa-rmk-aparecida', nome: 'Aparecida Gomes da Silva', assumidoEm: h(20), respondeuEm: h(6), ultimaEm: h(6), situacao: 'respondeu' },
      { conversaId: 'wa-rmk-zilda', nome: 'Zilda Ramos Teixeira', assumidoEm: h(301), respondeuEm: null, ultimaEm: h(300), situacao: 'aguardando' },
      { conversaId: 'wa-rmk-benedito', nome: 'Benedito Alves Pereira', assumidoEm: h(318), respondeuEm: h(290), ultimaEm: h(208), situacao: 'atendente' },
      { conversaId: 'demo-rmk-4', nome: 'Luzia Fernandes', assumidoEm: h(1460), respondeuEm: h(1400), ultimaEm: h(900), situacao: 'documentos' },
      { conversaId: 'demo-rmk-5', nome: 'Raimundo Costa', assumidoEm: h(1500), respondeuEm: h(1480), ultimaEm: h(1300), situacao: 'fechado' },
      { conversaId: 'demo-rmk-6', nome: 'Geralda Pinto', assumidoEm: h(1530), respondeuEm: h(1510), ultimaEm: h(1505), situacao: 'recusou' },
      { conversaId: 'demo-rmk-7', nome: 'Antônia Moura', assumidoEm: h(2900), respondeuEm: h(2880), ultimaEm: h(2700), situacao: 'aceitou' },
    ],
  };
}

export function useHenriquePainel(dias = 14) {
  return useQuery({
    queryKey: ['henrique-painel', dias],
    staleTime: 60_000,
    refetchInterval: 120_000,
    queryFn: async (): Promise<HenriquePainel> => {
      if (!WA_REAL) return demoPainel();
      const { data, error } = await supabase!.rpc('henrique_painel', { p_dias: dias });
      if (error) throw new Error(error.message);
      return normalizarPainel(data as Record<string, unknown>);
    },
  });
}
