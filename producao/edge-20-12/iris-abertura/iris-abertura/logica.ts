// iris-abertura — lógica PURA (sem rede, sem banco): textos, gênero, saudação e horários. Testada em logica_test.ts.
import { FEMININOS_SEM_A, MASCULINOS_COM_A } from './nomesGenero.ts';

export const ESTILO_VOZ =
  "adult, courteous and professional Brazilian woman leaving a WhatsApp voice note for a client she is following up with; friendly and warm but mature and composed, steady natural pace, calm confident tone like a trusted financial consultant; no sing-song, no exaggerated enthusiasm, nothing like a children's storyteller; sounds like a real person talking, never robotic";

const FEM = new Set(FEMININOS_SEM_A.split('|'));
const MASC_A = new Set(MASCULINOS_COM_A.split('|'));

// masculinos comuns que terminam em e/i/y (a terminação sozinha seria ambígua)
const MASC_AMBIG = new Set('jose|felipe|andre|alexandre|jorge|henrique|george|josue|moises|davi|ari|ney|wesley|wellington|anderson|jefferson'.split('|'));
const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Primeiro nome limpo (sem emoji/números/símbolos), capitalizado; '' se inválido. */
export function primeiroNome(nome: string | null | undefined): string {
  const p = (nome ?? '').trim().split(/\s+/).filter(Boolean);
  if (!p.length || /\d/.test(p[0])) return '';
  let t = p[0].replace(/[^A-Za-zÀ-ÿ]/g, '');
  const m = t.match(/^([A-ZÀ-Þ][a-zà-ÿ]+)[A-ZÀ-Þ]/); // "MariaSilva" -> "Maria"
  if (m) t = m[1];
  if (t.length < 2) return '';
  return t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1).toLocaleLowerCase('pt-BR');
}

/** 'f' | 'm' | null (incerto -> o lead é PULADO, nunca chute). */
export function generoDoNome(nome: string): 'f' | 'm' | null {
  const n = semAcento(nome).toLowerCase().replace(/[^a-z]/g, '');
  if (n.length < 2) return null;
  if (FEM.has(n)) return 'f';
  if (n.endsWith('a')) return MASC_A.has(n) ? 'm' : 'f';
  if (MASC_A.has(n) || MASC_AMBIG.has(n)) return 'm';
  // terminações que quase sempre são masculinas; e/i/y/ã e demais são ambíguas -> incerto
  if (/(o|s|r|l|m|n|z|u|d|t|k|x|c|g|h|b|p|f|v|j)$/.test(n)) return 'm';
  return null;
}

export type Tratamento = { tratamento: 'dona' | 'seu'; o: 'a senhora' | 'o senhor'; O: 'A senhora' | 'O senhor'; Tratamento: 'Dona' | 'Seu' };
export function tratamentoDe(g: 'f' | 'm'): Tratamento {
  return g === 'f'
    ? { tratamento: 'dona', o: 'a senhora', O: 'A senhora', Tratamento: 'Dona' }
    : { tratamento: 'seu', o: 'o senhor', O: 'O senhor', Tratamento: 'Seu' };
}

/** Hora (0-23) em Brasília (UTC-3, sem horário de verão). */
export function horaBRT(d: Date): number { return new Date(d.getTime() - 3 * 3600_000).getUTCHours(); }
/** Data AAAA-MM-DD em Brasília. */
export function diaBRT(d: Date): string { return new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 10); }
/** Instante UTC de HH:MM de um dia (AAAA-MM-DD) em Brasília. */
export function instanteBRT(dia: string, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.parse(`${dia}T00:00:00Z`) + ((h || 0) + 3) * 3600_000 + (m || 0) * 60_000);
}
export function saudacaoPorHora(h: number): 'bom dia' | 'boa tarde' | 'boa noite' {
  return h < 12 ? 'bom dia' : h < 18 ? 'boa tarde' : 'boa noite';
}

export type Textos = { saudacao: string; audios: [string, string, string]; gancho: string };
export function textosDoLead(nome: string, g: 'f' | 'm', quando: Date): Textos {
  const t = tratamentoDe(g);
  const sau = saudacaoPorHora(horaBRT(quando));
  return {
    saudacao: `Olá, ${sau}, ${nome}! Tudo bem? Aqui é a Iris, atendente virtual da CAF.`,
    audios: [
      `Oi, ${t.tratamento} ${nome}, tudo bem? Aqui é a Iris, atendente virtual da CAF. ${t.O} entrou em contato com a gente há algum tempo, pedindo uma revisão nos seus empréstimos, e a conversa acabou ficando parada. Estou retomando o seu atendimento para dar continuidade.`,
      'A revisão que a gente faz é nos empréstimos pessoais, aqueles feitos em bancos e financeiras como o Agibank, o Bê Ême Gê, a Facta e o Mercantil, que costumam cobrar juros abusivos. A gente analisa o seu caso e pede o ressarcimento do que foi cobrado a mais. Além disso, tem os cartões érre ême cê e érre cê cê, que são descontados todo mês no seu benefício. Também dá para cancelar esses cartões, e com isso a sua margem aumenta.',
      `E se ${t.o} estiver precisando de dinheiro, eu também consigo ver a portabilidade dos seus empréstimos consignados, que são aqueles descontados direto em folha, no seu benefício. Na portabilidade, esses empréstimos passam para um banco com juros menores. O banco novo quita os antigos, ${t.o} continua pagando os consignados, só que com juros menores, e ainda libera um valor acima de mil e quinhentos reais, em até sete dias. Costuma ser bem melhor do que pegar um empréstimo novo.`,
    ],
    gancho: `${t.Tratamento} ${nome}, ${t.o} quer que eu retome o seu atendimento agora?`,
  };
}

// ---------- horários ----------
export type Rng = () => number;
const entre = (r: Rng, a: number, b: number) => a + r() * (b - a);
/** Duração máxima de uma sequência (s): 130 + 3*240 + folga de áudio longo. Usada só para reservar fim de janela. */
export const SEQ_MAX_S = 15 * 60;

export type OpSlots = {
  agora: Date; ini: Date; fim: Date; intervaloMin: number; quantos: number; ocupados?: Date[]; rng?: Rng;
};
/** Horários de início dos leads: espalhados na janela, >= intervalo entre si e dos ocupados, nunca no passado. */
export function gerarInicios(o: OpSlots): Date[] {
  const rng = o.rng ?? Math.random;
  const gap = o.intervaloMin * 60_000;
  const lo = Math.max(o.agora.getTime() + 3 * 60_000, o.ini.getTime());
  const hi = o.fim.getTime() - SEQ_MAX_S * 1000;
  if (hi < lo || o.quantos <= 0) return [];
  const ocup = (o.ocupados ?? []).map((d) => d.getTime()).sort((a, b) => a - b);
  const n = Math.min(o.quantos, Math.floor((hi - lo) / gap) + 1);
  const larg = (hi - lo) / n;
  const out: number[] = [];
  let ult = -Infinity;
  for (let i = 0; i < n; i++) {
    let s = lo + i * larg + rng() * Math.max(0, larg - 1);
    s = Math.max(s, ult + gap);
    // empurra para fora da zona proibida dos ocupados
    for (let k = 0; k < ocup.length + 1; k++) {
      const b = ocup.find((x) => Math.abs(s - x) < gap);
      if (b === undefined) break;
      s = b + gap;
    }
    if (s > hi) break;
    out.push(s); ult = s;
  }
  return out.map((t) => new Date(t));
}

/** 5 horários das bolhas de um lead: saudação, áudios 1-3, gancho. Primeiro gap 70-130 s; os demais 160-240 s (e >= duração do áudio anterior + 25 s). */
export function horariosBolhas(inicio: Date, durs: [number, number, number], rng: Rng = Math.random): Date[] {
  const t = [inicio.getTime()];
  t.push(t[0] + Math.round(entre(rng, 70, 130)) * 1000);
  for (let i = 0; i < 3; i++) {
    const gapS = Math.max(Math.round(entre(rng, 160, 240)), Math.ceil(durs[i]) + 25);
    t.push(t[t.length - 1] + gapS * 1000);
  }
  return t.map((x) => new Date(x));
}

/** Estimativa de duração (s) de um áudio pelo tamanho do texto (modo dry_run). */
export const estimarDuracao = (texto: string) => Math.round(texto.length / 14);

// ---------- sessão da IA (ia_sessoes) da conversa da carteira ----------
/** Etapa de origem aceita por ia-sdr (ETAPAS_ORIGEM_QUALIF) para levar a resposta à `qualificacao_retomada`. */
export const ETAPA_SESSAO_ABERTURA = 'conclusao';
/** Linha de ia_sessoes que a abertura arma: ATIVA mas ADORMECIDA (processar_apos nulo = o ia-sdr não pega sozinho; só o gatilho de
 *  mensagem do cliente a acorda). `abertura_enviada:true` impede que o ia-sdr abra a conversa por conta própria (quem abre é o agendador). */
export function linhaSessaoAbertura(o: { organizacaoId: string; canalId: string; conversaId: string; contatoId: string; lote: string }) {
  return {
    organizacao_id: o.organizacaoId, canal_id: o.canalId, conversa_id: o.conversaId, contato_id: o.contatoId || null,
    etapa: ETAPA_SESSAO_ABERTURA, status: 'ativa', processar_apos: null,
    dados: { iris_abertura: true, abertura_enviada: true, lote: o.lote },
  };
}
/** O que fazer com a sessão que já existe para a conversa (UNIQUE conversa_id): 'encerrada', 'pausada' e 'concluida' são rearmadas (a lead é da Iris); ativa/handoff ficam como estão. */
export function acaoSessaoExistente(status: string | null | undefined): 'criar' | 'rearmar' | 'manter' {
  if (!status) return 'criar';
  return ['encerrada', 'pausada', 'concluida'].includes(status) ? 'rearmar' : 'manter';
}
