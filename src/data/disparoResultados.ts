/* ACOMPANHAMENTO DOS DISPAROS (dono 18/12: "quero acompanhar o remarketing… disparo inteligente… quantos clientes foram
   retomados por conta de um disparo, quando responderam… quantos foram fechados através de um disparo").
   Os números saem da função do banco disparo_resultados (migração 20261219000000): um disparo = as mensagens agendadas
   com o mesmo metadados.disparo. Respondeu = escreveu em até 7 dias depois de receber; avançou = o card foi para
   Documentos, Reunião, Assinar ou Fechado depois de receber; fechou = o card virou ganho depois de receber. */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { WA_REAL } from '@/data/whatsapp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cru = any;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const txt = (v: unknown) => (v == null || v === '' ? null : String(v));

export interface DiaDisparo { dia: string; receberam: number; responderam: number }
export interface NumeroDisparo { numero: string; receberam: number; responderam: number; fecharam: number }
export interface LegendaDisparo { legenda: number; texto: string | null; receberam: number; responderam: number }
export interface Disparo {
  disparo: string; nome: string; inicio: string | null; fim: string | null; noAr: boolean;
  clientes: number; receberam: number; naFila: number; naoSairam: number;
  responderam: number; avancaram: number; fecharam: number; pararam: number; medianaMin: number | null;
  porDia: DiaDisparo[]; porNumero: NumeroDisparo[]; porLegenda: LegendaDisparo[];
}
export type Situacao = 'fechou' | 'avancou' | 'respondeu' | 'parou';
export interface Respondente {
  disparo: string; conversa: string; nome: string; numero: string | null; recebeuEm: string; respondeuEm: string;
  minutos: number; etapa: string | null; responsavel: string | null; situacao: Situacao;
}
export interface Disparos { agora: string; disparos: Disparo[]; respondentes: Respondente[] }

export function normalizarDisparos(d: Cru | null | undefined): Disparos {
  const c = (d ?? {}) as Cru;
  const lista = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    agora: String(c.agora ?? new Date().toISOString()),
    disparos: lista(c.disparos).map((x: Cru) => ({
      disparo: String(x.disparo), nome: String(x.nome ?? x.disparo), inicio: txt(x.inicio), fim: txt(x.fim), noAr: x.no_ar === true,
      clientes: num(x.clientes), receberam: num(x.receberam), naFila: num(x.na_fila), naoSairam: num(x.nao_sairam),
      responderam: num(x.responderam), avancaram: num(x.avancaram), fecharam: num(x.fecharam), pararam: num(x.pararam),
      medianaMin: x.mediana_min == null ? null : num(x.mediana_min),
      porDia: lista(x.por_dia).map((p: Cru) => ({ dia: String(p.dia), receberam: num(p.receberam), responderam: num(p.responderam) })),
      porNumero: lista(x.por_numero).map((p: Cru) => ({ numero: String(p.numero ?? 'Sem número'), receberam: num(p.receberam), responderam: num(p.responderam), fecharam: num(p.fecharam) })),
      porLegenda: lista(x.por_legenda).map((p: Cru) => ({ legenda: num(p.legenda), texto: txt(p.texto), receberam: num(p.receberam), responderam: num(p.responderam) })),
    })),
    respondentes: lista(c.respondentes).map((r: Cru) => ({
      disparo: String(r.disparo), conversa: String(r.conversa_id), nome: String(r.nome ?? 'Sem nome'), numero: txt(r.numero),
      recebeuEm: String(r.recebeu_em), respondeuEm: String(r.respondeu_em), minutos: num(r.minutos),
      etapa: txt(r.etapa), responsavel: txt(r.responsavel),
      situacao: (['fechou', 'avancou', 'parou'].includes(r.situacao) ? r.situacao : 'respondeu') as Situacao,
    })),
  };
}

/** "3 min", "2 h", "1 dia" */
export function tempoAte(min: number | null): string {
  if (min == null) return '—';
  if (min < 60) return `${Math.max(1, Math.round(min))} min`;
  if (min < 60 * 24) return `${Math.round(min / 60)} h`;
  const d = Math.round(min / 1440);
  return `${d} ${d === 1 ? 'dia' : 'dias'}`;
}

function demo(): Disparos {
  const agora = new Date().toISOString();
  const dia = agora.slice(0, 10);
  return normalizarDisparos({
    agora,
    disparos: [{
      disparo: 'demo', nome: 'Margem baixa ou zerada (Natal)', inicio: agora, fim: agora, no_ar: true,
      clientes: 1536, receberam: 412, na_fila: 1124, nao_sairam: 0, responderam: 118, avancaram: 21, fecharam: 4, pararam: 3, mediana_min: 26,
      por_dia: [{ dia, receberam: 412, responderam: 118 }],
      por_numero: [{ numero: 'ANTONIO 2.0', receberam: 160, responderam: 52, fecharam: 2 }, { numero: 'EMPRESTIMO DIEGO', receberam: 150, responderam: 40, fecharam: 1 }, { numero: 'JUROS ABUSIVO (ANDRIUS)', receberam: 102, responderam: 26, fecharam: 1 }],
      por_legenda: [{ legenda: 1, texto: '🎄 Margem baixa ou zerada? A gente vê se dá pra conseguir um extra! ✨', receberam: 52, responderam: 17 }],
    }],
    respondentes: [{ disparo: 'demo', conversa_id: 'demo', nome: 'Maria da Silva', numero: 'ANTONIO 2.0', recebeu_em: agora, respondeu_em: agora, minutos: 12, etapa: 'Documentos', responsavel: 'Juliana', situacao: 'avancou' }],
  });
}

export function useDisparos(dias: number) {
  return useQuery({
    queryKey: ['disparo-resultados', dias],
    staleTime: 60_000,
    refetchInterval: 120_000,      // o disparo anda de minuto em minuto: a tela acompanha sozinha
    placeholderData: (anterior) => anterior,
    queryFn: async (): Promise<Disparos> => {
      if (!WA_REAL) return demo();
      const { data, error } = await supabase!.rpc('disparo_resultados', { p_dias: dias });
      if (error) throw new Error(/sem_permissao|nao_autenticado/.test(error.message) ? 'Só administrador ou supervisor vê os disparos.' : error.message);
      return normalizarDisparos(data as Cru);
    },
  });
}

/* ENTREGA (22/12, itens dos 52): se a mensagem do disparo chegou mesmo no celular do cliente. "Um risco" = saiu do número,
   mas passadas 2 h ainda não chegou (o WhatsApp do cliente só mostra um risquinho): número bloqueado ou cliente sem WhatsApp.
   Sai da função do banco disparo_entrega (só o administrador). */
export interface EntregaDisparo { numero: string; disparo: string; clientes: number; chegaram: number; umRisco: number; falharam: number; pctUmRisco: number | null }
export function useEntregaDisparos(org: string | undefined, dias: number, ligado: boolean) {
  return useQuery({
    queryKey: ['disparo-entrega', org, dias],
    enabled: ligado && !!org,
    staleTime: 60_000,
    refetchInterval: 300_000,
    placeholderData: (anterior) => anterior,
    retry: false,
    queryFn: async (): Promise<EntregaDisparo[]> => {
      if (!WA_REAL) return [
        { numero: 'ANTONIO 2.0', disparo: 'margem-natal', clientes: 420, chegaram: 371, umRisco: 38, falharam: 11, pctUmRisco: 9 },
        { numero: 'DIEGO', disparo: 'margem-natal', clientes: 380, chegaram: 362, umRisco: 12, falharam: 6, pctUmRisco: 3.2 },
      ];
      const { data, error } = await supabase!.rpc('disparo_entrega', { p_org: org, p_dias: dias });
      if (error) throw new Error(/sem_acesso/.test(error.message) ? 'sem_acesso' : error.message);
      return ((data ?? []) as Cru[]).map((r) => ({
        numero: String(r.numero ?? 'Sem número'), disparo: String(r.disparo ?? ''), clientes: num(r.clientes), chegaram: num(r.chegaram),
        umRisco: num(r.um_risco), falharam: num(r.falharam), pctUmRisco: r.pct_um_risco == null ? null : num(r.pct_um_risco),
      }));
    },
  });
}
