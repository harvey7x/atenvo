/* ============================================================================
   PAINEL DA ALLANA — os resultados (dono 18/12: "ver a conversão dela, quantos clientes ela marcou, quantos vieram,
   quantos ela repassou, quantos ela conseguiu por follow-up… de um modo bem completo").
   Só LEITURA: a RPC allana_resultados(p_de, p_ate) (migration 20261218170000) devolve os números do período e do
   período anterior do mesmo tamanho, a série dia a dia e o funil. Só admin/supervisor.
   Unidade: CLIENTE (o mesmo cliente contado uma vez no período).
   Em modo demonstração, números de exemplo (a prévia mostra o painel "funcionando").
   ============================================================================ */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { WA_REAL } from '@/data/whatsapp';

export const CHAVES_TOTAIS = [
  'falou', 'respondeu', 'qualificados', 'repassado', 'repasse_falha', 'nao_elegivel',
  'visita_marcada', 'visita_desmarcada', 'veio', 'faltou', 'visita_sem_registro', 'lembrete_visita',
  'visita_marcada_passou', 'visita_marcada_veio',
  'ligacao_marcada', 'ligacao_feita', 'ligacao_nao_atendeu', 'ligacao_atrasada', 'fechou', 'assumiu',
  'retomada', 'retomada_respondeu', 'retomada_avancou', 'followup', 'followup_respondeu', 'followup_avancou',
  'retomada_fim24', 'retomada_fim24_resp', 'retomada_fim7', 'retomada_fim7_avan',
  'followup_fim24', 'followup_fim24_resp', 'followup_fim7', 'followup_fim7_avan',
  'chamados', 'chamados_responderam', 'chamados_avancaram',
  // das chamadas com o prazo já encerrado (24 h para responder, 7 dias para avançar): a taxa honesta
  'chamados_fim24', 'chamados_fim24_resp', 'chamados_fim7', 'chamados_fim7_avan',
] as const;
export type ChaveTotal = (typeof CHAVES_TOTAIS)[number];
export type Totais = Record<ChaveTotal, number>;

export const CHAVES_DIA = ['atendidos', 'qualificados', 'repassados', 'visitas_marcadas', 'vieram', 'faltaram', 'ligacoes_marcadas', 'fechados', 'chamados', 'recuperados'] as const;
export type ChaveDia = (typeof CHAVES_DIA)[number];
export type Dia = { dia: string } & Record<ChaveDia, number>;

export interface Funil {
  atendidos: number; responderam: number; qualificados: number; visitaMarcada: number;
  /** das visitas marcadas, as que já aconteceram (presença marcada ou passou da hora) */
  visitaPassou: number;
  vieram: number; fecharam: number;
  /** quem respondeu e não ficou qualificado: não elegíveis (a triagem), ainda conversando e os que pararam (a perda) */
  naoElegiveis: number; conversando: number; pararam: number;
}

export interface ResultadosAllana {
  geradoEm: string;
  /** o 1º dia da Allana na empresa ('' = sem dado) */
  inicio: string;
  periodo: { de: string; ate: string; dias: number };
  /** completo = o anterior inteiro já era com a Allana; corte = "HH:MM" quando o período inclui agora (o anterior vai até a mesma hora) */
  anterior: { de: string; ate: string; completo: boolean; corte?: string };
  totais: Totais;
  totaisAnterior: Totais;
  porDia: Dia[];
  funil: Funil;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
type Cru = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function totais(t: Cru | null | undefined): Totais {
  const r = (t ?? {}) as Cru;
  return Object.fromEntries(CHAVES_TOTAIS.map((k) => [k, num(r[k])])) as Totais;
}

/** a resposta crua da RPC → o formato da tela (campo ausente vira zero, nunca quebra a tela) */
export function normalizarResultados(d: Cru | null | undefined, de: string, ate: string): ResultadosAllana {
  const r = (d ?? {}) as Cru;
  const p = r.periodo ?? {};
  const a = r.anterior ?? {};
  const f = r.funil ?? {};
  return {
    geradoEm: String(r.gerado_em ?? new Date().toISOString()),
    inicio: r.inicio ? String(r.inicio).slice(0, 10) : '',
    periodo: { de: String(p.de ?? de), ate: String(p.ate ?? ate), dias: num(p.dias) || diasEntre(de, ate) },
    anterior: { de: String(a.de ?? ''), ate: String(a.ate ?? ''), completo: a.completo !== false, corte: a.corte ? String(a.corte) : undefined },
    totais: totais(r.totais),
    totaisAnterior: totais(r.totais_anterior),
    porDia: (Array.isArray(r.por_dia) ? r.por_dia : []).map((x: Cru) => ({
      dia: String(x.dia), ...Object.fromEntries(CHAVES_DIA.map((k) => [k, num(x[k])])),
    }) as Dia),
    funil: {
      atendidos: num(f.atendidos), responderam: num(f.responderam), qualificados: num(f.qualificados),
      visitaMarcada: num(f.visita_marcada), visitaPassou: f.visita_passou == null ? num(f.visita_marcada) : num(f.visita_passou),
      vieram: num(f.vieram), fecharam: num(f.fecharam),
      naoElegiveis: num(f.nao_elegiveis), conversando: num(f.conversando), pararam: num(f.pararam),
    },
  };
}

/* ---------------------------------------------------------------- período */
export type Escolha = 'hoje' | '7' | '30' | 'personalizado';

/** a data de hoje em Brasília, 'AAAA-MM-DD' */
export const hojeSP = (agora = Date.now()) => new Date(agora).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

/** soma dias a 'AAAA-MM-DD' (meio-dia UTC: sem tropeço de fuso) */
export function somaDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000) + 1;

/** o máximo que a função aceita de uma vez */
export const MAX_DIAS = 93;

/** o período escolhido → { de, ate } (hoje incluso). Personalizado fora de ordem é desvirado; longo demais é cortado (cortado: true). */
export function intervalo(escolha: Escolha, hoje: string, pers?: { de: string; ate: string }): { de: string; ate: string; cortado?: boolean } {
  if (escolha === 'hoje') return { de: hoje, ate: hoje };
  if (escolha === '7') return { de: somaDias(hoje, -6), ate: hoje };
  if (escolha === '30') return { de: somaDias(hoje, -29), ate: hoje };
  let de = pers?.de || hoje; let ate = pers?.ate || hoje;
  if (ate > hoje) ate = hoje;
  if (de > ate) [de, ate] = [ate, de];
  if (diasEntre(de, ate) > MAX_DIAS) return { de: somaDias(ate, -(MAX_DIAS - 1)), ate, cortado: true };
  return { de, ate };
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** '2026-12-18' → '18/dez' */
export const diaCurto = (d: string) => `${Number(d.slice(8, 10))}/${MESES[Number(d.slice(5, 7)) - 1] ?? ''}`;
/** o período em palavras: "hoje", "ontem", "12/dez a 18/dez" */
export function rotuloPeriodo(de: string, ate: string, hoje: string): string {
  if (de === ate) return de === hoje ? 'hoje' : de === somaDias(hoje, -1) ? 'ontem' : diaCurto(de);
  return `${diaCurto(de)} a ${diaCurto(ate)}`;
}

/* ---------------------------------------------------------------- contas */
/** porcentagem inteira; sem base → null (a tela mostra "—") */
export const pct = (parte: number, base: number): number | null => (base > 0 ? Math.round((parte / base) * 100) : null);
export const fmt = (n: number) => n.toLocaleString('pt-BR');
export const fmtPct = (p: number | null) => (p == null ? '—' : `${p}%`);

export type Tom = 'bom' | 'ruim' | 'neutro';
export interface Variacao { chip: string | null; contexto: string; tom: Tom; seta: 'up' | 'down' | 'flat' }
/** a variação contra o período anterior, em palavras simples. `menorMelhor` para o que é ruim subir (faltaram). */
export function variacao(atual: number, anterior: number, menorMelhor = false): Variacao {
  if (atual === anterior) return { chip: null, contexto: anterior === 0 ? 'sem número no período anterior' : 'igual ao período anterior', tom: 'neutro', seta: 'flat' };
  if (anterior === 0) return { chip: null, contexto: 'no período anterior: 0', tom: 'neutro', seta: 'flat' };
  const p = Math.round(((atual - anterior) / anterior) * 100);
  const subiu = atual > anterior;
  return { chip: `${subiu ? '+' : '−'}${Math.abs(p)}%`, contexto: `antes ${fmt(anterior)}`, tom: subiu === !menorMelhor ? 'bom' : 'ruim', seta: subiu ? 'up' : 'down' };
}

/** taxa de comparecimento: vieram ÷ (vieram + faltaram); quem ainda não teve presença marcada fica fora da conta */
export const comparecimento = (t: Pick<Totais, 'veio' | 'faltou'>) => pct(t.veio, t.veio + t.faltou);

/** os passos do funil, cada um dentro do anterior; "Fecharam" é contado sobre os qualificados */
export function passosFunil(f: Funil): { chave: keyof Funil; rotulo: string; sub: string; n: number; base: number | null; doTotal: number | null; doAnterior: number | null; rotuloBase: string }[] {
  const linhas: [keyof Funil, string, string, keyof Funil | null][] = [
    ['atendidos', 'Atendidos', 'ela falou com o cliente', null],
    ['responderam', 'Responderam', 'o cliente escreveu de volta', 'atendidos'],
    ['qualificados', 'Qualificados', 'repassou, marcou visita ou ligação', 'responderam'],
    ['visitaMarcada', 'Visita marcada', 'no escritório', 'qualificados'],
    ['vieram', 'Vieram', 'das visitas que já aconteceram', 'visitaPassou'],
    ['fecharam', 'Fecharam', 'card em Fechado', 'qualificados'],
  ];
  return linhas.map(([chave, rotulo, sub, base]) => ({
    chave, rotulo, sub, n: f[chave],
    base: base ? f[base] : null,
    doTotal: pct(f[chave], f.atendidos),
    doAnterior: base ? pct(f[chave], f[base]) : null,
    rotuloBase: base === 'qualificados' && chave === 'fecharam' ? 'dos qualificados' : base === 'visitaPassou' ? 'das que já aconteceram' : 'do passo anterior',
  }));
}

/* ---------------------------------------------------------------- demonstração */
/** números de exemplo plausíveis (perto do que a Allana fez na 1ª semana), para a prévia */
export function demoResultados(de: string, ate: string): ResultadosAllana {
  const n = diasEntre(de, ate);
  // um "dia típico" com variação suave e domingo mais fraco
  const base: Record<ChaveDia, number> = { atendidos: 160, qualificados: 31, repassados: 28, visitas_marcadas: 6, vieram: 2, faltaram: 1, ligacoes_marcadas: 13, fechados: 3, chamados: 105, recuperados: 42 };
  const fator = (dia: string, i: number) => {
    const dow = new Date(`${dia}T12:00:00Z`).getUTCDay();
    return (dow === 0 ? 0.25 : dow === 6 ? 0.6 : 1) * (0.82 + ((i * 37) % 11) / 30);
  };
  const porDia: Dia[] = Array.from({ length: n }, (_, i) => {
    const dia = somaDias(de, i);
    const f = fator(dia, i);
    return { dia, ...Object.fromEntries(CHAVES_DIA.map((k) => [k, Math.round(base[k] * f)])) } as Dia;
  });
  const soma = (k: ChaveDia, mult = 1) => Math.round(porDia.reduce((s, d) => s + d[k], 0) * mult);
  // clientes se repetem de um dia para o outro: o total do período é menor que a soma dos dias
  const rep = n === 1 ? 1 : 0.62;
  const atendidos = soma('atendidos', rep);
  const t = (k: ChaveTotal, v: number) => [k, Math.max(0, Math.round(v))] as const;
  const totaisDe = (esc: number): Totais => Object.fromEntries([
    t('falou', atendidos * esc), t('respondeu', atendidos * 0.64 * esc), t('qualificados', soma('qualificados') * esc),
    t('repassado', soma('repassados') * esc), t('repasse_falha', n * 0.4 * esc), t('nao_elegivel', atendidos * 0.27 * esc),
    t('visita_marcada', soma('visitas_marcadas') * esc), t('visita_desmarcada', n * 0.3 * esc), t('veio', soma('vieram') * esc),
    t('faltou', soma('faltaram') * esc), t('visita_sem_registro', Math.min(3, n) * esc), t('lembrete_visita', soma('visitas_marcadas') * 0.7 * esc),
    t('ligacao_marcada', soma('ligacoes_marcadas') * esc), t('ligacao_feita', soma('ligacoes_marcadas') * 0.55 * esc),
    t('ligacao_nao_atendeu', soma('ligacoes_marcadas') * 0.1 * esc), t('fechou', soma('fechados') * esc), t('assumiu', atendidos * 0.7 * esc),
    t('retomada', soma('chamados') * 0.45 * rep * esc), t('retomada_respondeu', soma('chamados') * 0.45 * rep * 0.5 * esc),
    t('retomada_avancou', soma('chamados') * 0.45 * rep * 0.22 * esc),
    t('followup', soma('chamados') * 0.6 * rep * esc), t('followup_respondeu', soma('chamados') * 0.6 * rep * 0.33 * esc),
    t('followup_avancou', soma('chamados') * 0.6 * rep * 0.1 * esc),
    t('chamados', soma('chamados') * rep * esc), t('chamados_responderam', soma('recuperados') * rep * esc),
    t('chamados_avancaram', soma('chamados') * rep * 0.15 * esc),
    t('visita_marcada_passou', soma('visitas_marcadas') * 0.55 * esc), t('visita_marcada_veio', soma('vieram') * esc),
    t('ligacao_atrasada', Math.min(4, n) * esc),
    t('retomada_fim24', soma('chamados') * 0.45 * rep * 0.8 * esc), t('retomada_fim24_resp', soma('chamados') * 0.45 * rep * 0.4 * esc),
    t('followup_fim24', soma('chamados') * 0.6 * rep * 0.8 * esc), t('followup_fim24_resp', soma('chamados') * 0.6 * rep * 0.27 * esc),
    t('chamados_fim24', soma('chamados') * rep * 0.8 * esc), t('chamados_fim24_resp', soma('recuperados') * rep * 0.8 * esc),
  ]) as Totais;
  const totaisAtuais = totaisDe(1);
  const resp = Math.round(atendidos * 0.64);
  const qual = Math.min(resp, totaisAtuais.qualificados);
  const vm = Math.min(qual, totaisAtuais.visita_marcada);
  const vp = Math.min(vm, totaisAtuais.visita_marcada_passou);
  const ne = Math.round((resp - qual) * 0.55);
  const conv = Math.round((resp - qual) * 0.2);
  return {
    geradoEm: new Date().toISOString(),
    inicio: somaDias(ate, -40),
    periodo: { de, ate, dias: n },
    anterior: { de: somaDias(de, -n), ate: somaDias(de, -1), completo: true, corte: '15:00' },
    totais: totaisAtuais,
    totaisAnterior: totaisDe(0.86),
    porDia,
    funil: { atendidos, responderam: resp, qualificados: qual, visitaMarcada: vm, visitaPassou: vp, vieram: Math.min(vp, totaisAtuais.veio), fecharam: Math.min(qual, totaisAtuais.fechou),
      naoElegiveis: ne, conversando: conv, pararam: Math.max(0, resp - qual - ne - conv) },
  };
}

/* ---------------------------------------------------------------- busca */
export function useResultadosAllana(de: string, ate: string) {
  return useQuery({
    queryKey: ['allana-resultados', de, ate],
    // os números não mudam de jeito útil em poucos minutos (e a consulta é pesada): 10 min, ou ao trocar o período
    staleTime: 120_000,
    refetchInterval: 600_000,
    placeholderData: (anterior) => anterior,
    queryFn: async (): Promise<ResultadosAllana> => {
      if (!WA_REAL) return demoResultados(de, ate);
      const { data, error } = await supabase!.rpc('allana_resultados', { p_de: de, p_ate: ate });
      if (error) throw new Error(/sem_permissao/.test(error.message) ? 'Só administrador ou supervisor vê os resultados da Allana.' : error.message);
      return normalizarResultados(data as Cru, de, ate);
    },
  });
}
