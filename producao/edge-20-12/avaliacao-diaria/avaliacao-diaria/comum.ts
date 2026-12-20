// avaliacao-diaria/comum.ts — tipos, regras e helpers PUROS da avaliação diária, usados pela
// mensagem (texto.ts) e pelo relatório em PDF (pdf.ts). Sem rede, sem env. Os alertas saem
// ESTRUTURADOS de listarAlertas(): cada formato (WhatsApp, PDF) escreve o seu texto a partir
// dos mesmos fatos, então a mensagem e o PDF nunca discordam sobre o que é alerta.
//
// SÓ O DIA (decisão do dono, 29/10): a mensagem e o PDF não comparam com o dia anterior. Os
// campos *_ant do JSON (D-1, truncado no mesmo corte quando há corte) continuam chegando, mas
// servem SÓ para DETECTAR alertas aqui (queda de entradas, campanha zerada); nenhum formato os
// mostra. Por isso o Alerta estruturado não carrega valor do dia anterior.
// ————— tipos (espelham o jsonb de avaliacao_diaria_dados) —————

export interface MotivoNe { motivo: string | null; rotulo: string; n: number; robo?: number }

/**
 * Robô do dia por campanha — SÓ LEAD NOVO (migration 20261029234500: contato sem oportunidade
 * e sem mensagem de entrada antes do dia; quem voltou não conta). Identidade do banco:
 * entraram − terminaram = recusaram + escalou_humano + ne_no_meio + atendente_assumiu + pararam,
 * e pararam = parou_sim_nao + parou_nome + parou_cpf + parou_beneficio + (parou na abertura, sem
 * campo próprio: ver ondePararam()).
 */
export interface RoboDia {
  entraram: number; terminaram: number; recusaram: number;
  parou_sim_nao: number; parou_nome: number; parou_cpf: number; parou_beneficio: number;
  pararam?: number; escalou_humano?: number; ne_no_meio?: number; atendente_assumiu?: number;
  /**
   * ENTREGAS (dono, 30/10; migration 20261030160000 — dash_v5_robo, a mesma régua do Dashboard):
   * entregues = o robô passou o cliente a um atendente (no fluxo de hoje, na mesma hora em que
   * conclui); entregues_elegiveis = desses, os que não viraram não elegível até o fim da janela;
   * entrega_mediana_s / entrega_p90_s = segundos da abertura do robô até a entrega. JSON antigo não tem.
   */
  entregues?: number; entregues_elegiveis?: number; entrega_mediana_s?: number | null; entrega_p90_s?: number | null;
}

/**
 * Por qual tráfego tinha entrado antes quem já estava no sistema: o rótulo da campanha (os números
 * antigos de cada campanha contam como ela) ou "Outros números".
 */
export interface OrigemRetorno { rotulo: string; n: number }

export interface CampanhaAval {
  chave: string; rotulo: string; canal_id: string;
  /**
   * Estado do número AGORA. O banco só manda quando a janela do relatório termina no presente
   * (relatório das 22h gerado na hora, dia corrente); dia passado → null nos dois campos (não se
   * sabe como o número estava naquele dia) e null nunca é "desconectado".
   */
  conectado: boolean | null; status_integracao?: string | null;
  entradas: number; entradas_ant: number; reinjetadas: number; aproveitaveis: number;
  /** Dias seguidos sem entrada até o dia (inclusive); 0 = o dia teve entrada; teto 30. JSON antigo não tem. */
  dias_sem_entrada?: number;
  /**
   * JÁ ESTAVAM NO SISTEMA (dono, 30/10; migration 20261030140000): entradas = entradas_novas +
   * retornos. retornos = quem mandou a mensagem do anúncio pro número da campanha e já tinha entrado
   * antes (o Gerenciador de Anúncios conta essas pessoas); retornos_origens = por qual tráfego
   * tinham entrado; pelo_anuncio = novos com a mensagem do anúncio + retornos (o que o Gerenciador
   * conta); diretas = novos sem a mensagem do anúncio, fora os do número fora do ar. Então
   * entradas = pelo_anuncio + diretas + (reinjetadas sem a mensagem do anúncio). JSON antigo não
   * tem nenhum deles: entradas = só os novos.
   */
  entradas_novas?: number; retornos?: number; retornos_origens?: OrigemRetorno[];
  pelo_anuncio?: number; diretas?: number;
  ne: number; ne_ant: number; ne_robo: number; ne_equipe: number;
  ne_motivos: MotivoNe[]; motivo_principal: { motivo?: string | null; rotulo: string; n: number } | null;
  robo: RoboDia; robo_ant: { entraram: number; terminaram: number };
}

/**
 * Pessoa ativa da equipe. ne_marcados = não elegíveis que ela marcou no dia em QUALQUER origem;
 * ne_campanhas = os que ela marcou nas campanhas do relatório (o mesmo n dela em
 * nao_elegiveis_quem; migration 20261029234500 — JSON antigo não tem).
 */
export interface PessoaAval {
  usuario_id: string; nome: string; distribuidos: number; fechados: number; ne_marcados: number; ne_campanhas?: number;
}

/**
 * Quem marcou os não elegíveis do dia (nao_elegiveis_quem do banco): o robô (sempre o 1º item,
 * usuario_id null, nome 'Robô', n pode ser 0) e uma linha por pessoa. Mesmas linhas e mesma
 * régua do robô dos não elegíveis por campanha: soma de n = totais.ne; n do robô = soma de ne_robo.
 */
export interface QuemMarcouNe { tipo: 'robo' | 'pessoa'; usuario_id: string | null; nome: string; n: number }

export interface TotaisAval {
  entradas: number; entradas_ant: number; ne: number; ne_ant: number; fechados: number; fechados_ant: number;
  robo_entraram: number; robo_terminaram: number; robo_entraram_ant: number; robo_terminaram_ant: number;
  aproveitaveis?: number; reinjetadas?: number;
  /** Somas das campanhas (ver CampanhaAval); JSON antigo não tem. */
  entradas_novas?: number; retornos?: number; pelo_anuncio?: number; diretas?: number;
  /** Entregas do robô (ver RoboDia): somas das campanhas; o tempo é o da janela inteira (mediana não se soma). */
  robo_entregues?: number; robo_entregues_elegiveis?: number; robo_entrega_mediana_s?: number | null; robo_entrega_p90_s?: number | null;
}

/** Intervalo sem nenhuma mensagem de cliente. ate = '24:00' quando vai até o fim do dia. */
export interface LacunaAval { de: string; ate: string; horas: number; horas_expediente?: number }

export interface AvaliacaoDados {
  /** dia_anterior: D-1, usado só na detecção de alertas (nunca aparece). */
  dia: string; dia_anterior: string;
  /** Corte do relatório do próprio dia ('22:00' = dados de 00:00 até 22:00); null/ausente = dia inteiro. */
  ate?: string | null;
  campanhas: CampanhaAval[]; equipe: PessoaAval[]; totais: TotaisAval;
  melhor_trafego: string | null;
  lacuna: LacunaAval | null;
  /** Quem marcou os não elegíveis do dia (robô + pessoas). JSON antigo não tem: ver quemMarcou(). */
  nao_elegiveis_quem?: QuemMarcouNe[];
  gerado_em?: string;
}

// ————— regras fixas —————

/** Ordem fixa das campanhas. Chave desconhecida vai pro fim, na ordem do JSON. */
export const ORDEM_CAMPANHAS = ['diego', 'antonio', 'juros'];
/** Taxa em % só aparece quando a base (o total sobre o qual se calcula) é pelo menos isto. */
export const BASE_MIN_PCT = 10;
/** Alerta de poucas entradas (detecção interna): dia ≤ 50% do dia anterior, com o dia anterior ≥ 10. */
export const QUEDA_FRACAO = 0.5;
export const QUEDA_BASE_MIN = 10;
/** Lacuna de registro vira alerta quando cobre pelo menos isto (min) do horário 08:00–20:00. */
export const LACUNA_MIN_MINUTOS = 120;
export const HORARIO_INI = 8 * 60;
export const HORARIO_FIM = 20 * 60;
export const MEIO_DIA = 12 * 60;
export const SEIS_DA_TARDE = 18 * 60;
export const FIM_DO_DIA = 24 * 60;
/** Teto de dias_sem_entrada no banco: 30 = nenhuma entrada nos últimos 30 dias (a data exata é desconhecida). */
export const DIAS_SEM_ENTRADA_TETO = 30;
/** Campanha zerada há pelo menos isto de dias vira 'atencao' (pausada não deve gritar vermelho todo dia). */
export const ZERADA_DIAS_ATENCAO = 7;
/** "Pararam na 1ª pergunta" só aparece com pelo menos isto de pessoas. */
export const ETAPA_MIN = 5;
/** Divisor entre o topo (resumo + atenção) e o detalhe: 14 × '─'. */
export const DIVISOR = '─'.repeat(14);
/** Larguras de referência (colunas visíveis no celular). */
export const LARGURA_TEXTO = 37;
export const LARGURA_MONO = 28;
/**
 * Corte padrão dos DADOS do relatório do próprio dia ({"hoje":true} sem "ate"). O cron sai às
 * 22:10 BRT (10 min de folga para a sincronização do administrativo), mas os números param às
 * 22:00. É também o ÚNICO corte com que a mensagem CURTA sai (escolherMensagem em ./texto.ts):
 * é isso que deixa o "so_pdf" deduzir o período de um aviso curto já enviado (periodoEnviado).
 * Mudar este valor muda a leitura das linhas curtas JÁ gravadas: um "so_pdf" de dia anterior à
 * mudança precisa ser conferido à mão (e sai com "forcar":true).
 */
export const CORTE_PADRAO = '22:00';

export const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

// ————— helpers de data —————

export const dow = (iso: string): number => new Date(`${iso}T12:00:00Z`).getUTCDay();
export const fimDeSemana = (iso: string): boolean => [0, 6].includes(dow(iso));
export const maiuscula = (s: string): string => s.charAt(0).toLocaleUpperCase('pt-BR') + s.slice(1);

/** '2026-10-27' → 'terça'. */
export function diaSemana(iso: string): string {
  return DIAS_SEMANA[dow(iso)] ?? '';
}
/** '2026-10-27' → 'Terça-feira'; sábado e domingo sem "-feira". */
export function diaSemanaTitulo(iso: string): string {
  const cap = maiuscula(diaSemana(iso));
  return fimDeSemana(iso) ? cap : `${cap}-feira`;
}
/** '2026-10-27' → '27/10'. */
export function ddmm(iso: string): string {
  const [, m, d] = String(iso ?? '').split('-');
  return `${d}/${m}`;
}
/**
 * Corte do relatório ('HH:MM') validado → { h, m }; null quando não há corte (dia inteiro) ou o
 * valor não é um horário (aí nada promete "até …").
 */
export function corte(ate: string | null | undefined): { h: number; m: number } | null {
  const r = /^(\d{1,2}):(\d{2})(?::00)?$/.exec(String(ate ?? '').trim());
  if (!r) return null;
  const h = Number(r[1]), m = Number(r[2]);
  if (h > 23 || m > 59 || (h === 0 && m === 0)) return null;
  return { h, m };
}
/** '22:00' → '22h'; '22:30' → '22h30'; '09:00' → '9h'; sem corte → null. */
export function horaCurta(ate: string | null | undefined): string | null {
  const c = corte(ate);
  return c ? `${c.h}h${c.m ? String(c.m).padStart(2, '0') : ''}` : null;
}
/** '22:00' → '22:00'; '9:05' → '09:05'; sem corte → null. */
export function horaCheia(ate: string | null | undefined): string | null {
  const c = corte(ate);
  return c ? `${String(c.h).padStart(2, '0')}:${String(c.m).padStart(2, '0')}` : null;
}
/** Um instante no fuso de Brasília: dia 'AAAA-MM-DD' e hora 'HH:MM' (00–23), do MESMO instante. */
export function dataHoraBRT(instante: Date): { dia: string; hora: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instante).map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}
/** '2026-10-26' − 3 dias → '2026-10-23'. */
export function menosDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n0(n));
  return d.toISOString().slice(0, 10);
}

// ————— helpers de número e texto —————

export const n0 = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
/** Inteiro no formato pt-BR (1.234). */
export const num = (v: number): string => n0(v).toLocaleString('pt-BR');

/**
 * Duração curta em pt-BR a partir de segundos: '45 s', '1,9 min' (até 10 min, uma casa), '25 min',
 * '1 h 05'. Sem valor (null, NaN, negativo) → null.
 */
export function duracaoCurta(seg: number | null | undefined): string | null {
  if (seg == null || !Number.isFinite(Number(seg)) || Number(seg) < 0) return null;
  const s = Math.round(Number(seg));
  if (s < 60) return `${s} s`;
  const min = s / 60;
  if (min < 10) {
    const m1 = Math.round(min * 10) / 10;
    return `${m1.toLocaleString('pt-BR', { minimumFractionDigits: Number.isInteger(m1) ? 0 : 1, maximumFractionDigits: 1 })} min`;
  }
  if (min < 59.5) return `${Math.round(min)} min`;
  const h = Math.floor(Math.round(min) / 60), mm = Math.round(min) % 60;
  return `${h} h ${String(mm).padStart(2, '0')}`;
}

/** O JSON traz as entregas do robô (migration 20261030160000)? JSON antigo → false (nada novo aparece). */
export const temEntregasRobo = (d: Pick<AvaliacaoDados, 'totais'>): boolean => d.totais?.robo_entregues != null;
/**
 * 100·a/b arredondado meio-para-cima no valor absoluto (12,5 → 13; −47,5 → −48), em conta
 * inteira: (229 − 200)/200·100 dá 14,4999… em ponto flutuante e viraria 14.
 */
export const pctArred = (a: number, b: number): number =>
  Math.sign(a) * Math.floor((Math.abs(a) * 200 + b) / (2 * b));
/** Percentual inteiro de parte/base (base > 0). */
export const pct = (parte: number, base: number): number => pctArred(n0(parte), n0(base));

/** Taxa com base ≥ 10: ' (57%)'; base menor → ''. */
export const taxa = (parte: number, base: number): string => (n0(base) >= BASE_MIN_PCT ? ` (${pct(parte, base)}%)` : '');

export const plural = (n: number, um: string, varios: string): string => (n0(n) === 1 ? um : varios);

/** Tira os marcadores do WhatsApp de texto que vem do banco (nome, rótulo), pra não quebrar o negrito. */
export function limpar(s: string): string {
  return String(s ?? '').normalize('NFC').replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim();
}

export const rotulo = (c: CampanhaAval): string => limpar(c.rotulo);

// ————— ordem —————

/** Campanhas na ordem fixa (Diego, Antônio, Juros). Nunca por volume; nenhuma some. */
export function ordenarCampanhas(cs: CampanhaAval[]): CampanhaAval[] {
  const pos = (c: CampanhaAval) => {
    const i = ORDEM_CAMPANHAS.indexOf(c.chave);
    return i < 0 ? ORDEM_CAMPANHAS.length : i;
  };
  return (cs ?? []).map((c, i) => ({ c, i })).sort((x, y) => pos(x.c) - pos(y.c) || x.i - y.i).map((x) => x.c);
}

/** Equipe: Fechou (desc) → Recebeu (desc) → nome. */
export function ordenarEquipe(ps: PessoaAval[]): PessoaAval[] {
  return [...(ps ?? [])].sort((a, b) =>
    n0(b.fechados) - n0(a.fechados) || n0(b.distribuidos) - n0(a.distribuidos) ||
    limpar(a.nome).localeCompare(limpar(b.nome), 'pt-BR'));
}

// ————— já estavam no sistema (o Gerenciador de Anúncios conta; o relatório também, com aviso) —————

/** Quem já estava no sistema e voltou pela mensagem do anúncio, limitado às entradas (JSON antigo → 0). */
export const retornosDe = (c: CampanhaAval): number => Math.max(0, Math.min(n0(c.retornos), n0(c.entradas)));

export const somaRetornos = (cs: CampanhaAval[]): number => (cs ?? []).reduce((s, c) => s + retornosDe(c), 0);

/** Clientes NOVOS da campanha: as entradas sem quem já estava no sistema. */
export const novasDe = (c: CampanhaAval): number => Math.max(0, n0(c.entradas) - retornosDe(c));

/** Clientes novos que escreveram sem a mensagem do anúncio (limitado aos novos; JSON antigo → 0). */
export const diretasDe = (c: CampanhaAval): number => Math.max(0, Math.min(n0(c.diretas), novasDe(c)));

/**
 * Mandaram a mensagem do anúncio — o que o Gerenciador de Anúncios conta —, limitado às entradas;
 * null quando o JSON não traz (relatório antigo: não se sabe).
 */
export const peloAnuncioDe = (c: CampanhaAval): number | null =>
  c.pelo_anuncio == null ? null : Math.max(0, Math.min(n0(c.pelo_anuncio), n0(c.entradas)));

/**
 * Por qual tráfego entrou antes quem já estava no sistema: só n > 0, por n (desc) e rótulo, com
 * "Outros números" sempre por último. A soma nunca passa de retornosDe (dado incoerente perde o
 * excesso do fim da lista).
 */
export function origensRetorno(c: CampanhaAval): OrigemRetorno[] {
  const outros = (r: string) => r.toLocaleLowerCase('pt-BR') === 'outros números';
  const lista = (c.retornos_origens ?? [])
    .map((o) => ({ rotulo: limpar(o?.rotulo ?? '') || 'Outros números', n: n0(o?.n) }))
    .filter((o) => o.n > 0)
    .sort((a, b) => Number(outros(a.rotulo)) - Number(outros(b.rotulo)) || b.n - a.n || a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
  let resta = retornosDe(c);
  const out: OrigemRetorno[] = [];
  for (const o of lista) {
    const n = Math.min(o.n, resta);
    if (n <= 0) break;
    out.push({ rotulo: o.rotulo, n });
    resta -= n;
  }
  return out;
}

/**
 * Entradas que eram mensagens atrasadas, LIMITADAS aos clientes novos da campanha (fonte única: o
 * banco conta por contato e pode passar das entradas; nunca se mostra "9 das 2 entradas"). Quem já
 * estava no sistema nunca é atrasada: a reinjeção só cria cliente novo.
 */
export const reinjetadasDe = (c: CampanhaAval): number => Math.max(0, Math.min(n0(c.reinjetadas), novasDe(c)));

export const somaReinjetadas = (cs: CampanhaAval[]): number => (cs ?? []).reduce((s, c) => s + reinjetadasDe(c), 0);

// ————— não elegíveis: quem marcou e por quê (mensagem e PDF usam os mesmos números) —————

export interface QuemMarcou {
  /** Marcados pelo robô (IA ou regra do RS). */
  robo: number;
  /** Pessoas com n > 0, por n (desc) e nome. */
  pessoas: { usuario_id: string | null; nome: string; n: number }[];
  /** robo + soma das pessoas (= totais.ne quando o banco manda nao_elegiveis_quem). */
  total: number;
}

/**
 * Quem marcou os não elegíveis do dia, a partir de nao_elegiveis_quem. JSON antigo (sem o campo):
 * o robô é a soma de ne_robo e a equipe vira uma linha só ("Equipe", soma de ne_equipe).
 */
export function quemMarcou(d: Pick<AvaliacaoDados, 'nao_elegiveis_quem' | 'campanhas'>): QuemMarcou {
  const lista = d.nao_elegiveis_quem;
  let robo = 0;
  let pessoas: QuemMarcou['pessoas'] = [];
  if (Array.isArray(lista)) {
    for (const q of lista) {
      if (q?.tipo === 'robo') robo += n0(q.n);
      else pessoas.push({ usuario_id: q?.usuario_id ?? null, nome: limpar(q?.nome ?? '') || 'Sem registro', n: n0(q?.n) });
    }
  } else {
    const cs = d.campanhas ?? [];
    robo = cs.reduce((s, c) => s + n0(c.ne_robo), 0);
    pessoas = [{ usuario_id: null, nome: 'Equipe', n: cs.reduce((s, c) => s + n0(c.ne_equipe), 0) }];
  }
  pessoas = pessoas.filter((p) => p.n > 0)
    .sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome, 'pt-BR'));
  return { robo, pessoas, total: robo + pessoas.reduce((s, p) => s + p.n, 0) };
}

/** Não elegíveis da pessoa nas campanhas do relatório (ne_campanhas; JSON antigo: o n dela na lista ou ne_marcados). */
export function neCampanhasDe(p: PessoaAval, d: Pick<AvaliacaoDados, 'nao_elegiveis_quem'>): number {
  if (p.ne_campanhas != null) return n0(p.ne_campanhas);
  const q = (d.nao_elegiveis_quem ?? []).find((x) => x?.tipo === 'pessoa' && x.usuario_id === p.usuario_id);
  return q ? n0(q.n) : n0(p.ne_marcados);
}

/** Ordem fixa de desempate dos motivos; depois deles, os desconhecidos (na ordem em que aparecem) e por último o sem motivo. */
export const ORDEM_MOTIVOS = ['sem_beneficio_inss', 'sem_emprestimo_banco', 'nao_mora_rs', 'sem_interesse', 'muitos_processos'];

/** Rótulo de cada motivo conhecido (mensagem e lista "Por quê" do PDF). */
export const ROTULO_MOTIVO: Record<string, string> = {
  sem_beneficio_inss: 'Sem benefício do INSS',
  sem_emprestimo_banco: 'Sem empréstimo nas 5 financeiras',
  nao_mora_rs: 'Fora do RS',
  sem_interesse: 'Sem interesse',
  muitos_processos: 'Já tem muitos processos',
};
export const SEM_MOTIVO = 'Sem motivo informado';

/** O código pelo rótulo do banco (JSON sem o código). */
const MOTIVO_POR_ROTULO: Record<string, string> = {
  'não recebe benefício do INSS': 'sem_beneficio_inss',
  'sem empréstimo nas 5 financeiras': 'sem_emprestimo_banco',
  'fora do RS': 'nao_mora_rs',
  'sem interesse': 'sem_interesse',
  'já tem muitos processos': 'muitos_processos',
  'sem motivo informado': 'sem_categoria',
};

/**
 * Código do motivo: o do banco, ou o reconhecido pelo rótulo; 'sem_categoria' (o banco usa quando
 * o card não tem motivo) e vazio → null (sem motivo informado).
 */
export function codigoMotivo(m: { motivo?: string | null; rotulo?: string | null }): string | null {
  const cod = m.motivo ? String(m.motivo) : MOTIVO_POR_ROTULO[limpar(m.rotulo ?? '')] ?? null;
  return !cod || cod === 'sem_categoria' ? null : cod;
}

export interface MotivoDia { motivo: string | null; rotulo: string; n: number; robo: number }

/**
 * Todos os motivos de não elegível do dia, somando as campanhas (ne_motivos[].n e .robo), só os
 * com n > 0: n (desc); empate na ordem fixa ORDEM_MOTIVOS, depois os desconhecidos (na ordem em
 * que aparecem) e por último o sem motivo. Rótulo: ROTULO_MOTIVO; nulo → "Sem motivo informado";
 * desconhecido → o rótulo do banco limpo, com maiúscula.
 */
export function motivosDoDia(d: Pick<AvaliacaoDados, 'campanhas'>): MotivoDia[] {
  const acc = new Map<string, MotivoDia & { ordem: number }>();
  let vistos = 0;
  for (const c of ordenarCampanhas(d.campanhas ?? [])) {
    for (const m of c.ne_motivos ?? []) {
      const cod = codigoMotivo(m);
      const k = cod ?? '';
      const a = acc.get(k) ?? { motivo: cod, rotulo: rotuloMotivoDia(cod, m.rotulo), n: 0, robo: 0, ordem: vistos++ };
      a.n += n0(m.n);
      a.robo += Math.min(n0(m.n), n0(m.robo));
      acc.set(k, a);
    }
  }
  const rank = (x: { motivo: string | null; ordem: number }) => {
    if (x.motivo == null) return Number.MAX_SAFE_INTEGER;
    const i = ORDEM_MOTIVOS.indexOf(x.motivo);
    return i >= 0 ? i : ORDEM_MOTIVOS.length + x.ordem;
  };
  return [...acc.values()].filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || rank(a) - rank(b))
    .map(({ motivo, rotulo, n, robo }) => ({ motivo, rotulo, n, robo }));
}

/** Rótulo do motivo (conhecido, sem motivo ou desconhecido) — ver motivosDoDia(). */
export function rotuloMotivoDia(cod: string | null, rotuloBanco?: string | null): string {
  if (cod == null) return SEM_MOTIVO;
  if (ROTULO_MOTIVO[cod]) return ROTULO_MOTIVO[cod];
  const r = limpar(rotuloBanco ?? '') || limpar(cod.replace(/_/g, ' '));
  return r ? maiuscula(r) : SEM_MOTIVO;
}

// ————— alertas —————

/**
 * Número da campanha fora do ar no momento da geração. Estado desconhecido (conectado e
 * status_integracao null: relatório de dia passado) NÃO é desconectado.
 */
export function desconectado(c: CampanhaAval): boolean {
  if (c.conectado === false) return true;
  return c.status_integracao != null && c.status_integracao !== 'conectado';
}

/** O banco mandou o estado do número de TODAS as campanhas (relatório do presente)? */
export const estadoDosNumerosConhecido = (cs: CampanhaAval[]): boolean =>
  (cs ?? []).length > 0 && (cs ?? []).every((c) => c.conectado != null || c.status_integracao != null);

/** Onde o lead parou no fluxo do robô: as colunas do PDF somam começaram − terminaram. */
export interface OndePararam {
  /** 1ª pergunta (parou_sim_nao) + quem parou na abertura (pararam − parou_* nomeados). */
  primeira: number; nome: number; cpf: number; beneficio: number; recusaram: number;
  /** Equipe assumiu antes do fim: escalou_humano + atendente_assumiu + ne_no_meio. */
  atendente: number;
}

/**
 * Distribui começaram − terminaram nas colunas de "onde pararam". O banco classifica cada
 * conversa em UM desfecho: terminou, recusou, escalou_humano, ne_no_meio, atendente_assumiu ou
 * parou_<último passo>. parou_* sem campo próprio (na prática, parou na ABERTURA, antes de
 * responder a 1ª pergunta) entra na 1ª pergunta, então as colunas sempre fecham. JSON antigo sem
 * "pararam" → só os parou_* nomeados.
 */
export function ondePararam(r: Partial<RoboDia> | null | undefined): OndePararam {
  const x = r ?? {};
  const nomeados = n0(x.parou_sim_nao) + n0(x.parou_nome) + n0(x.parou_cpf) + n0(x.parou_beneficio);
  const resto = x.pararam != null ? Math.max(0, n0(x.pararam) - nomeados) : 0;
  return {
    primeira: n0(x.parou_sim_nao) + resto,
    nome: n0(x.parou_nome),
    cpf: n0(x.parou_cpf),
    beneficio: n0(x.parou_beneficio),
    recusaram: n0(x.recusaram),
    atendente: n0(x.escalou_humano) + n0(x.atendente_assumiu) + n0(x.ne_no_meio),
  };
}

/** Campanha sem nenhuma entrada no dia nem no dia anterior. */
export function zeradaDoisDias(c: CampanhaAval): boolean {
  return n0(c.entradas) === 0 && n0(c.entradas_ant) === 0;
}

/** Campanha zerada: dias seguidos sem entrada (dias_sem_entrada do banco, nunca menos que 2); JSON sem o campo → 2. */
export function diasZerada(c: CampanhaAval): number {
  const v = Number(c.dias_sem_entrada);
  return c.dias_sem_entrada != null && Number.isFinite(v) ? Math.max(2, Math.min(v, DIAS_SEM_ENTRADA_TETO)) : 2;
}

/** Dia da última entrada ('AAAA-MM-DD') quando dá pra saber: com dias_sem_entrada do banco e abaixo do teto. */
export function ultimaEntrada(c: CampanhaAval, dia: string): string | null {
  const v = Number(c.dias_sem_entrada);
  if (c.dias_sem_entrada == null || !Number.isFinite(v) || v <= 0 || v >= DIAS_SEM_ENTRADA_TETO) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dia ?? ''))) return null;
  return menosDias(dia, v);
}

/** Nível do alerta de campanha zerada: crítico até 6 dias; a partir de 7, atenção. */
export const nivelZerada = (c: CampanhaAval): NivelAlerta => (diasZerada(c) >= ZERADA_DIAS_ATENCAO ? 'atencao' : 'critico');

/**
 * Poucas entradas no dia (detecção interna: dia anterior ≥ 10 e o dia ≤ metade dele). Só a
 * DETECÇÃO usa o dia anterior; o texto do alerta fala só do dia.
 */
export function caiuForte(c: CampanhaAval): boolean {
  const hoje = n0(c.entradas), ant = n0(c.entradas_ant);
  return ant >= QUEDA_BASE_MIN && hoje <= ant * QUEDA_FRACAO;
}

export const minutos = (hhmm: string): number => {
  const [h, m] = String(hhmm ?? '').split(':').map(Number);
  return n0(h) * 60 + n0(m);
};

/** Minutos da lacuna que caem dentro do horário 08:00–20:00 (pelo de/ate em HH:MM). */
export function lacunaNoHorario(l: LacunaAval | null | undefined): number {
  if (!l?.de || !l?.ate) return 0;
  const de = Math.max(minutos(l.de), HORARIO_INI);
  const ate = Math.min(minutos(l.ate), HORARIO_FIM);
  return Math.max(0, ate - de);
}

/** Sobreposição com o expediente em minutos: a do banco (horas_expediente) quando vier. */
export function lacunaExpediente(l: LacunaAval | null | undefined): number {
  if (!l) return 0;
  if (l.horas_expediente != null && Number.isFinite(Number(l.horas_expediente))) {
    return Math.round(n0(l.horas_expediente) * 60);
  }
  return lacunaNoHorario(l);
}

/** Período da lacuna: manhã (termina até 12:00), tarde (12:00–18:00), noite (começa ≥ 18:00) ou dia. */
export function periodoLacuna(l: LacunaAval): string {
  const de = minutos(l.de), ate = minutos(l.ate);
  if (ate <= MEIO_DIA) return 'da manhã';
  if (de >= MEIO_DIA && ate <= SEIS_DA_TARDE) return 'da tarde';
  if (de >= SEIS_DA_TARDE) return 'da noite';
  return 'do dia';
}

/** "das 00:00" / "da 01:30" (uma hora é singular). */
export const desde = (hhmm: string): string => `${hhmm.startsWith('01:') ? 'da' : 'das'} ${hhmm}`;

// ————— alertas estruturados —————

export type NivelAlerta = 'critico' | 'atencao';
export type TipoAlerta = 'desconectado' | 'zerada' | 'queda' | 'atrasadas' | 'lacuna';

export interface Alerta {
  tipo: TipoAlerta;
  /** critico = algo parado agora (número, anúncio); atencao = número do dia pode estar distorcido. */
  nivel: NivelAlerta;
  /** Campanha (chave e rótulo limpo); ausente no alerta de lacuna, que é do sistema todo. */
  chave?: string; campanha?: string;
  /** Entradas DO DIA (nenhum valor do dia anterior vai no alerta: os formatos não comparam). */
  entradas?: number;
  /** atrasadas: mensagens reinjetadas desta campanha (≤ entradas) e o total do dia sem TODAS as reinjetadas. */
  reinjetadas?: number; total_sem_atrasadas?: number;
  /** zerada: dias seguidos sem entrada (≥ 2) e o dia da última entrada, quando dá pra saber. */
  dias_sem_entrada?: number; ultima_entrada?: string | null;
  /** lacuna: HH:MM; ate = '24:00' quando vai até a meia-noite; periodo = 'da manhã' etc. */
  de?: string; ate?: string; periodo?: string;
}

/**
 * Alertas automáticos, nesta prioridade: (1) número desconectado agora (só no relatório do
 * presente: dia passado vem sem estado do número, null, e não alerta), (2) campanha zerada
 * 2 dias seguidos ou mais (com o número conectado), (3) poucas entradas no dia (detectado contra
 * o dia anterior, que não aparece em lugar nenhum), (4) entradas
 * que eram mensagens atrasadas, (5) sistema sem mensagem de cliente por 2 h ou mais no horário
 * 08:00–20:00. 1–3 são 'critico' (a zerada vira 'atencao' a partir de 7 dias: campanha pausada
 * não grita vermelho todo dia); 4–5 são 'atencao'. Sai com os críticos primeiro (estável).
 */
export function listarAlertas(d: AvaliacaoDados): Alerta[] {
  const cs = ordenarCampanhas(d.campanhas);
  const base = (c: CampanhaAval) => ({ chave: c.chave, campanha: rotulo(c), entradas: n0(c.entradas) });
  const out: Alerta[] = [];
  for (const c of cs) if (desconectado(c)) out.push({ tipo: 'desconectado', nivel: 'critico', ...base(c) });
  for (const c of cs) {
    if (desconectado(c) || !zeradaDoisDias(c)) continue;
    out.push({
      tipo: 'zerada', nivel: nivelZerada(c), ...base(c),
      // a data só sai quando o banco confirma os 2 dias (dado incoerente não inventa data)
      dias_sem_entrada: diasZerada(c), ultima_entrada: n0(c.dias_sem_entrada) >= 2 ? ultimaEntrada(c, d.dia) : null,
    });
  }
  for (const c of cs) if (!desconectado(c) && caiuForte(c)) out.push({ tipo: 'queda', nivel: 'critico', ...base(c) });
  const rTotal = somaReinjetadas(cs);
  for (const c of cs) {
    const r = reinjetadasDe(c);
    if (r <= 0) continue;
    out.push({
      tipo: 'atrasadas', nivel: 'atencao', ...base(c), reinjetadas: r,
      total_sem_atrasadas: n0(d.totais?.entradas) - rTotal,
    });
  }
  const l = d.lacuna;
  if (l?.de && l?.ate && lacunaExpediente(l) >= LACUNA_MIN_MINUTOS) {
    out.push({ tipo: 'lacuna', nivel: 'atencao', de: l.de, ate: l.ate, periodo: periodoLacuna(l) });
  }
  // críticos primeiro; dentro do nível, a prioridade acima (sort estável)
  return out.map((a, i) => ({ a, i }))
    .sort((x, y) => (x.a.nivel === y.a.nivel ? x.i - y.i : x.a.nivel === 'critico' ? -1 : 1))
    .map((x) => x.a);
}
