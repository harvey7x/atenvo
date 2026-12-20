// IRIS (31/10) — a atendente virtual da CAF dentro da IA de vendas. Lógica PURA (sem Deno/DB): decide, o código faz.
//
// Tudo aqui só roda com o interruptor do número ligado (bot_canal_config.iris_config.ativo + iris_ativa_para) — com
// a Iris desligada o ia-sdr não chama nada deste arquivo e o atendimento é o de hoje (tests/equivalencia_test.ts).
// Modo 1 (decisão D02): o robô segue igual; a Iris entra depois dele, no lugar da IA de hoje, com o processo do dono
// (3 portas → análise → pré-aprovada → lista → coleta → gov.br) INTACTO e estas camadas por cima:
//  • persona e apresentação ("Aqui é a Iris, sou atendente virtual da CAF") — iris_textos.ts;
//  • peças FIXAS por texto_id (áudio e texto aprovados pelo dono; rascunho só para número de teste);
//  • playbook de objeções: até 2 argumentos por objeção e, na 3ª vez, a ligação (D08);
//  • fatos da casa (D06) só como resposta fixa — o texto gerado segue com a trava de sempre (D07);
//  • agenda "de manhã ou de tarde" com os períodos do DONO do cliente (D11) e a confirmação por escrito;
//  • retomada (até 2 áudios por etapa, seg–sex 9h–18h sem feriado, dentro do teto — D09) e a tentativa única de
//    recuperação na hora (D10), nunca para SAIR, "não insista", irritação, não elegível ou fechado.
import { IRIS_TEXTOS_PADRAO, IRIS_TEXTOS_MONTADOS, IRIS_GUIA_OBJECAO, IRIS_NOME_OBJECAO, type TipoTextoIris } from './iris_textos.ts';

// ======================================================================================================
// interruptor
// ======================================================================================================
export interface IrisCanal {
  ativo: boolean;
  somenteTeste: boolean;
  numerosTeste: string[];
  // tempos da retomada em minutos (o teste do dono roda com tempos curtos — 8.5 da especificação)
  retomadaMin: number;
  retomada2Min: number;
  adiouMin: number;
  /** 01/11: a Iris FALA as respostas (nota de voz gerada na hora) em vez de escrever. Só um true explícito liga. */
  vozDinamica?: boolean;
  /** 01/11 (D18): a etapa JUROS completo — a Iris volta 3 a 5 min depois do CPF e conversa. Só um true explícito liga. */
  jurosConversa?: boolean;
  /** 14/11 (dono, "para todos"): o roteiro do JUROS termina na PROPOSTA da revisão (áudio + "está de acordo?") em vez da agenda de ligação. Padrão LIGADA — só um false explícito volta ao de antes. */
  jurosProposta?: boolean;
  /** 14/11: nas perguntas do roteiro do JUROS (financeiras/cartão/banco) o áudio do cliente é TRANSCRITO e lido como texto. Padrão LIGADA — só um false explícito desliga. */
  jurosAudio?: boolean;
  /** 14/11: o que o robô JÁ falou (T87/T88 da abertura nova do JUROS) não se repete (T21 sem apresentação, sem T23, proposta sem os 30%). Padrão LIGADA — só um false explícito desliga. */
  jurosDedup?: boolean;
  /** 14/11: a resposta FALADA à proposta de portabilidade/recuperação (aceite_proposta pendente) é transcrita e lida como o texto (67 de 284 "dúvida" em 14 dias eram só áudio). Padrão LIGADA — só um false explícito desliga. */
  propostaAudio?: boolean;
  /** 18/11 (dono: "Ficou boa"): na portabilidade/revisão de juros, depois da resposta do gov.br roda o roteiro "documentação do INSS + senha" (T90–T95 fixos + lista DOCS INSS + vídeo RECUPERAR GOV). Padrão LIGADO — só um false explícito volta ao de antes. Sem as peças aprovadas o roteiro nem entra. */
  govbrRoteiro?: boolean;
  /** 18/11: a resposta FALADA à pergunta do gov.br (etapa triagem_govbr) é transcrita e lida como texto. Padrão LIGADA — só um false explícito desliga. */
  govbrAudio?: boolean;
  /** 19/11: "vou ver / já envio / ok / obrigada" no meio do roteiro da senha ESPERAM (a Iris fica calada no mesmo passo, sem chamar o time). Padrão LIGADA — só um false explícito volta a passar essas respostas ao time. */
  govbrEspera?: boolean;
  /** 02/11: depois da análise do empréstimo, a Iris propõe a PORTABILIDADE (sem margem) no lugar do "pré-aprovada". Só um true explícito liga. */
  portabilidadeProposta?: boolean;
  /** 08/11: a QUALIFICAÇÃO DA RETOMADA (etapa qualificacao_retomada) — a carteira que responde à abertura da Iris. Só um true explícito liga. */
  qualifRetomada?: boolean;
  /** 28/11 (dono): a PROPOSTA MAIS COMPLETA — portabilidade explicada com o Digio (quita os consignados, desconto em folha, mesma parcela)
   *  e a revisão (financeiras cobram 3–5 vezes mais, ressarcimento, suspensão dos descontos); o nome "Digio" deixa de ser barrado no
   *  texto da Iris. Só um true explícito liga (copy nova: liga depois do "aprovo" do dono). */
  propostaV2?: boolean;
  /** 28/11 (dono): o ATENDENTE assumiu e ficou sem responder (fila da retomada): a Iris se apresenta, pede desculpa, entende o que o
   *  cliente quer e REPASSA no grupo da equipe (equipe_aviso_enfileirar), dizendo ao cliente que repassou. Só um true explícito liga. */
  atendenteSemResposta?: boolean;
  /** 28/11 (dono): a HELENA atende os FECHADOS deste número (pós-venda: responde, nunca pausa por fala da equipe, aviso de 24 h). Só true explícito. */
  helena?: boolean;
  /** 28/11 (dono): este número é o do HENRIQUE (MURILLO CHIP): só atende sessões passadas a ele (dados.agente='henrique'). */
  agenteCanal?: 'henrique';
  /** 28/11 (dono): COBRANÇA ATIVA — 30 min de silêncio e a Iris cobra (5 vezes, até 36 h; cron iris_cobranca_tick). Substitui as retomadas antigas neste número. Só true explícito. */
  cobranca?: boolean;
  /** 29/11 (dono): cliente FECHADO não é atendido — só o recado (iris_fechado_recado.ts). Só um true explícito liga. */
  fechadoRecado?: boolean;
  /** 01/12 (dono): DDD 51 → no lugar da pergunta da ligação, a visita presencial ao escritório. Só um true explícito liga. */
  ddd51Presencial?: boolean;
  /** 12/11 (dono: "a Iris atende o cliente de todo mundo" — SÓ os NOVOS): contato criado a partir deste instante (ISO) é atendido pela Iris
   *  qualquer que seja o dono; os anteriores seguem a regra do so_dono. Ausente = regra de antes. Desligar = apagar a chave. */
  todosDesde?: string;
}
const numeroCfg = (v: unknown, padrao: number, min = 1, max = 7 * 24 * 60): number => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : padrao;
};
/** Lê bot_canal_config.iris_config (+ numeros_teste). Desligada (padrão) ou ilegível → null: o número segue como hoje. */
export function irisCanalDe(irisConfig: unknown, numerosTeste: unknown): IrisCanal | null {
  if (!irisConfig || typeof irisConfig !== 'object') return null;
  const c = irisConfig as Record<string, unknown>;
  if (c.ativo !== true) return null;
  return {
    ativo: true,
    // contrato: padrão é só número de teste — só um false EXPLÍCITO abre para todos
    somenteTeste: c.somente_teste !== false,
    numerosTeste: (Array.isArray(numerosTeste) ? numerosTeste : []).map((n) => String(n ?? '')).filter(Boolean),
    retomadaMin: numeroCfg(c.retomada_min, 180),
    retomada2Min: numeroCfg(c.retomada2_min, 24 * 60),
    adiouMin: numeroCfg(c.adiou_min, 24 * 60),
    vozDinamica: c.voz_dinamica === true,
    jurosConversa: c.juros_conversa === true,
    jurosProposta: c.juros_proposta !== false,
    jurosAudio: c.juros_audio !== false,
    jurosDedup: c.juros_dedup !== false,
    propostaAudio: c.proposta_audio !== false,
    govbrRoteiro: c.govbr_roteiro !== false,
    govbrAudio: c.govbr_audio !== false,
    govbrEspera: c.govbr_espera !== false,
    portabilidadeProposta: c.portabilidade_proposta === true,
    qualifRetomada: c.qualif_retomada === true,
    propostaV2: c.proposta_v2 === true,
    atendenteSemResposta: c.atendente_sem_resposta === true,
    helena: c.helena === true,
    agenteCanal: c.agente === 'henrique' ? 'henrique' : undefined,
    cobranca: c.cobranca === true,
    fechadoRecado: c.fechado_recado === true,
    ddd51Presencial: c.ddd51_presencial === true,
    todosDesde: typeof c.todos_desde === 'string' && Number.isFinite(Date.parse(c.todos_desde)) ? new Date(c.todos_desde).toISOString() : undefined,
  };
}

/** TRAVA DE RITMO (12/11, anti-ban): o que o banco devolve de iris_ritmo_espera_s vira segundos de ADIAMENTO (0 = responde já).
 *  NUNCA descarta a resposta: dado ruim, erro ou valor absurdo = 0 (responde normalmente); só adia, no máximo 5 min por vez. */
export function esperaRitmoSegura(valor: unknown): number {
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(300, Math.round(n));
}

/** ESCOPO da Iris (puro, testável): cliente com dono que NÃO é o Matheus = "de outro atendente" → bloqueado, A NÃO SER que seja
 *  NOVO (contato criado em/depois de todosDesde do canal). Sem dono ainda: nunca bloqueia (segue como sempre). */
export function irisBloqueadaPorEscopo(o: { temDono: boolean; donoEhMatheus: boolean; contatoCriadoEm?: string | null; todosDesde?: string | null }): boolean {
  if (!o.temDono || o.donoEhMatheus) return false;
  if (o.todosDesde) {
    const d = Date.parse(o.todosDesde);
    const c = Date.parse(o.contatoCriadoEm ?? '');
    if (Number.isFinite(d) && Number.isFinite(c) && c >= d) return false;
  }
  return true;
}

/** Chave canônica do telefone — a MESMA régua do banco (chave_canonica_telefone, que a iris_ativa_para e a
 *  iris_texto_para usam) e do robô da Iris (bot-runner/iris_robo.ts, chaveTel): DDD + 8 finais, com ou sem o 55,
 *  com ou sem o 9º dígito (que oscila), com máscara ou JID do WhatsApp. INTEGRAÇÃO 31/10: antes era só o sufixo de 8
 *  dígitos — um telefone de OUTRO DDD com os mesmos 8 finais contava como número de teste e podia receber rascunho. */
export function chaveTelefoneIris(n: string | null | undefined): string {
  const d = String(n ?? '').replace(/\D/g, '');
  if (!d) return '';
  const nucleo = d.startsWith('55') && (d.length === 12 || d.length === 13) ? d.slice(2) : d;
  return nucleo.length === 10 || nucleo.length === 11 ? nucleo.slice(0, 2) + nucleo.slice(-8) : d;
}
/** O telefone é um dos números de teste do número? (chave com menos de 10 dígitos não casa — iris_numero_teste) */
export function ehNumeroTeste(telefone: string | null | undefined, lista: string[]): boolean {
  const alvo = chaveTelefoneIris(telefone);
  return alvo.length >= 10 && (lista ?? []).some((n) => chaveTelefoneIris(n) === alvo);
}

/** Etapas em que a Iris atua no Modo 1 (EMPRÉSTIMO). JUROS (juros_beneficio) e o retorno pelo anúncio ficam como hoje
 *  até o dono abrir (D18/D20): ali o fluxo depende do robô e da trava de etapa do canal. */
export const ETAPAS_IRIS = new Set(['qualificacao_inss', 'coleta_docs', 'docs_pessoais', 'comprovante_residencia', 'declarante', 'triagem_govbr', 'conclusao', 'juros_conversa', 'qualificacao_retomada']);

// ======================================================================================================
// estado (ia_sessoes.dados.iris)
// ======================================================================================================
export type Periodo = 'manha' | 'tarde';
/** N1 (dono 01/11): como o cliente prefere o retorno de quem cuida do caso. */
export type FormaRetorno = 'ligacao' | 'mensagem';
export interface OpcaoLigacao { dia: string; periodo: Periodo; rotulo?: string }
export interface LigacaoMarcada {
  id: string | null; dia: string; periodo: Periodo; atendente: string | null; dia_falado: string; periodo_falado: string; em: string;
  // N1 (01/11): o retorno AVISADO ao dono (sino + lembrete) — ligação ou mensagem. Ausente = 'ligacao' (estado de 31/10).
  forma?: FormaRetorno;
  atendente_falado?: string | null;          // "a Juliana" (o artigo vem do banco: iris_atendente_json)
  turno?: 'manha' | 'tarde' | 'ambos' | null;
  agora_no_turno?: boolean | null;           // na hora do aviso o dono estava no horário dele? (fora → T73)
}
export interface AgendaIris {
  // 'forma' (N1): a Iris perguntou se o cliente prefere ligação ou mensagem (T70) e espera a resposta
  aguardando: 'forma' | 'periodo' | 'confirmar_dono' | 'volta' | null;
  motivo: string | null;
  opcoes: OpcaoLigacao[];
  proposta: OpcaoLigacao | null;          // T09: o período do dono oferecido no lugar do que o cliente pediu
  turnos_sem_resposta: number;
  ligacao: LigacaoMarcada | null;
  confirmada: boolean;                     // a confirmação (T07) já saiu para a ligação marcada
  prefere_mensagem: boolean;               // T10: daí em diante a Iris não oferece mais a ligação (só marca se pedirem)
  volta: { dia: string; periodo: Periodo } | null;   // O1/O19: a IRIS volta a chamar no período combinado (R5)
  conferencias: number;                    // quantas vezes a Iris acordou para ver o resultado da ligação
}
export interface EstadoIris {
  v: 1;
  apresentou: boolean;
  usados: string[];                        // texto_id fixos que já saíram nesta conversa (nenhum se repete; montados podem)
  so_texto: boolean;                       // O21: não ouve áudio / prefere escrito
  perguntou_documentos: boolean;           // T14/T15 saiu: a próxima resposta é "tem os documentos?"
  documentos_respondido: boolean;
  objecoes: Record<string, number>;
  agenda: AgendaIris;
  recuperacao: { feita: boolean; em: string | null };
  retomadas: Record<string, number>;       // por etapa (teto 2 — D09)
  // 01/11: retomada barrada pelo TETO de toques (1/dia, 3/semana) ou pelo horário fica para o dia seguinte (até 3 vezes
  // por etapa) em vez de sumir — era assim que o R1 da qualificação se perdia depois do T60 do robô no mesmo dia
  retomadas_adiadas: Record<string, number>;
  ultima_retomada_em: string | null;
  pendentes: PecaPlanejada[];              // peças que não couberam no teto de 3 mensagens (vão no turno seguinte)
}

export function agendaVazia(): AgendaIris {
  return { aguardando: null, motivo: null, opcoes: [], proposta: null, turnos_sem_resposta: 0, ligacao: null, confirmada: false, prefere_mensagem: false, volta: null, conferencias: 0 };
}
export function estadoIris(dados: Record<string, unknown> | null | undefined): EstadoIris {
  const e = ((dados ?? {}).iris ?? {}) as Partial<EstadoIris>;
  const ag = (e.agenda ?? {}) as Partial<AgendaIris>;
  return {
    v: 1,
    apresentou: e.apresentou === true,
    usados: Array.isArray(e.usados) ? e.usados.map(String) : [],
    so_texto: e.so_texto === true,
    perguntou_documentos: e.perguntou_documentos === true,
    documentos_respondido: e.documentos_respondido === true,
    objecoes: (e.objecoes && typeof e.objecoes === 'object') ? { ...e.objecoes } : {},
    agenda: { ...agendaVazia(), ...ag, opcoes: Array.isArray(ag.opcoes) ? [...ag.opcoes] : [] },
    recuperacao: { feita: e.recuperacao?.feita === true, em: e.recuperacao?.em ?? null },
    retomadas: (e.retomadas && typeof e.retomadas === 'object') ? { ...e.retomadas } : {},
    retomadas_adiadas: (e.retomadas_adiadas && typeof e.retomadas_adiadas === 'object') ? { ...e.retomadas_adiadas } : {},
    ultima_retomada_em: e.ultima_retomada_em ?? null,
    pendentes: Array.isArray(e.pendentes) ? [...e.pendentes] : [],
  };
}

// ======================================================================================================
// textos fixos (iris_textos) e peças
// ======================================================================================================
export interface IrisTexto {
  id: string; texto: string; tipo: TipoTextoIris; selo: string; aprovado: boolean;
  audio_path: string | null; duracao_s: number | null; fonte: 'banco' | 'padrao';
}
/** Linha do banco (iris_textos) ou, sem ela, o rascunho da especificação (sempre aprovado=false). */
export function textoIris(banco: Map<string, IrisTexto>, id: string): IrisTexto | null {
  const b = banco.get(id);
  if (b && String(b.texto ?? '').trim()) return b;
  const p = IRIS_TEXTOS_PADRAO[id];
  return p ? { id, texto: p.texto, tipo: p.tipo, selo: p.selo, aprovado: false, audio_path: null, duracao_s: null, fonte: 'padrao' } : null;
}
/** Rascunho (aprovado=false) SÓ vai para número de teste (contrato). */
export function textoLiberado(t: IrisTexto | null, ehTeste: boolean): boolean {
  return !!t && (t.aprovado === true || ehTeste);
}
/** Bolhas de um texto fixo: separadas por linha em branco OU por uma linha só com "---" (o formato da iris_textos e da
 *  coluna gerada iris_textos.bolhas, na migração 20261101000000); a quebra simples fica dentro da bolha (T40).
 *  REVISÃO 31/10: sem o "---", o T15 do banco saía como UMA bolha com a linha "---" no meio, e o T50 bolha [0] mandava
 *  as três (com os 30% do processo de juros e a oferta) numa bolha só. */
export function bolhasDoTexto(texto: string): string[] {
  return String(texto ?? '').split(/\r?\n[ \t]*-{3,}[ \t]*(?:\r?\n|$)|\r?\n[ \t]*\r?\n+/).map((b) => b.trim()).filter((b) => b && !/^-{3,}$/.test(b));
}

export interface ItemSaida {
  tipo: 'texto' | 'audio';
  texto: string;                // áudio: a transcrição (vai para mensagens.metadados.transcricao)
  fixo: boolean;                // peça fixa (não passa pela trava do texto gerado — já passou pela aprovação do dono)
  textoId?: string;
  audioPath?: string;
  duracaoS?: number | null;
  manterEmoji?: boolean;        // copy literal do dono que usa emoji (pré-aprovada + lista)
  b64?: string;                 // o áudio já baixado do bucket (preenchido na hora de montar a saída)
  dinamico?: boolean;           // 01/11: nota de voz GERADA na hora (a Iris falando o que ia escrever), não uma peça fixa
}
export interface PecaPlanejada {
  id: string;                               // texto_id (ou a chave da peça montada)
  posicao: 'abre' | 'antes_da_pergunta' | 'fecha';
  itens: ItemSaida[];
  pergunta?: boolean;                       // a peça termina em pergunta (o texto gerado não pode perguntar de novo)
  substituiGeradas?: boolean;               // a peça responde o turno inteiro: o texto gerado sai de cena
  soComOutras?: boolean;                    // só sai se houver mais alguma coisa no turno (a apresentação não vai sozinha)
  alternativa?: ItemSaida[];                // se o áudio não puder sair (prefere texto / sem arquivo): esta versão escrita
  marcaUsado?: string[];                    // texto_id a registrar como usados quando a peça sai
  efeito?: string;                          // o que a peça liga no estado ao sair (perguntou_documentos, apresentou…)
  // REVISÃO 31/10: a oferta da ligação ("de manhã ou de tarde?") só arma a agenda quando a peça SAI de fato. Armada no
  // planejamento, uma oferta cortada (recusa, passagem a humano, teto) deixava agenda.aguardando='periodo' e o próximo
  // "ok"/"sim" do cliente marcava uma ligação que ninguém ofereceu.
  // forma (N1): a peça é a pergunta "ligação ou mensagem?" (T70) — a próxima resposta é lida como a forma do retorno
  oferta?: { opcoes: OpcaoLigacao[]; motivo: string; proposta?: OpcaoLigacao; forma?: boolean };   // proposta: o T09 (período do dono)
}

/** A peça que SAIU armou a oferta da ligação (T05/T06…), a proposta do período do dono (T09) ou a pergunta da forma do
 *  retorno (T70, N1): agora sim a próxima resposta é lida como a escolha. */
export function aplicarOferta(ag: AgendaIris, p: Pick<PecaPlanejada, 'oferta'>): void {
  if (!p.oferta) return;
  if (p.oferta.forma) {
    ag.aguardando = 'forma'; ag.motivo = p.oferta.motivo; ag.turnos_sem_resposta = 0; ag.proposta = null; ag.opcoes = [];
    return;
  }
  if (p.oferta.proposta) {
    ag.aguardando = 'confirmar_dono'; ag.proposta = { ...p.oferta.proposta }; ag.motivo = p.oferta.motivo; ag.turnos_sem_resposta = 0;
    return;
  }
  ag.aguardando = 'periodo'; ag.opcoes = [...p.oferta.opcoes]; ag.motivo = p.oferta.motivo; ag.turnos_sem_resposta = 0; ag.proposta = null;
}
/** Os valores do T09 com os dois nomes de marcador ({periodo} e o {turno_falado} da migração). */
export function valoresT09(periodo: Periodo): Record<string, string> {
  const p = rotuloPeriodo(periodo, false);
  return { periodo: p, turno_falado: p };
}

/** Peça a partir de um texto_id: respeita aprovação, "nunca repete" e quem não ouve áudio. */
export function pecaDeTexto(o: {
  banco: Map<string, IrisTexto>; id: string; ehTeste: boolean; estado: EstadoIris; posicao: PecaPlanejada['posicao'];
  bolhas?: number[]; alternativaId?: string; pergunta?: boolean; substituiGeradas?: boolean; soComOutras?: boolean; efeito?: string;
  /** (monitor 27/11, caso Maria Ines) sai de novo mesmo já usada na conversa — só pro T40 que acompanha o T39
   *  (o áudio PROMETE "aqui embaixo o endereço e o CNPJ"; se o T40 já tinha saído antes, a promessa ficava no ar). */
  repetir?: boolean;
}): PecaPlanejada | null {
  const t = textoIris(o.banco, o.id);
  if (!textoLiberado(t, o.ehTeste) || !t) return null;
  if (!o.repetir && o.estado.usados.includes(o.id) && !IRIS_TEXTOS_MONTADOS.has(o.id)) return null;
  const alternativa = o.alternativaId ? pecaDeTexto({ ...o, id: o.alternativaId, alternativaId: undefined }) : null;
  const base = { id: o.id, posicao: o.posicao, pergunta: o.pergunta, substituiGeradas: o.substituiGeradas, soComOutras: o.soComOutras, efeito: o.efeito };
  if (t.tipo === 'audio') {
    if (o.estado.so_texto || !t.audio_path) {
      return alternativa ? { ...alternativa, ...base, id: alternativa.id, marcaUsado: [alternativa.id] } : null;
    }
    return {
      ...base, marcaUsado: [o.id],
      itens: [{ tipo: 'audio', texto: t.texto, fixo: true, textoId: o.id, audioPath: t.audio_path, duracaoS: t.duracao_s }],
      ...(alternativa ? { alternativa: alternativa.itens } : {}),
    };
  }
  const todas = bolhasDoTexto(t.texto);
  const escolhidas = o.bolhas?.length ? o.bolhas.map((i) => todas[i]).filter(Boolean) : todas;
  if (!escolhidas.length) return null;
  return { ...base, marcaUsado: [o.id], itens: escolhidas.map((b) => ({ tipo: 'texto' as const, texto: b, fixo: true, textoId: o.id })) };
}

/** Texto MONTADO (T06/T07/T09): o do banco se tiver os marcadores; senão a montagem padrão. Sem liberação → null.
 *  REVISÃO 31/10: valem também os marcadores que a migração da Iris semeou ({dia_falado}, {periodo_falado}, {turno_falado}
 *  — quem chama passa os dois nomes). Antes o texto do banco nunca casava e o que o dono aprovasse ali era trocado pela
 *  montagem padrão. Valor no começo de frase sai com maiúscula ("Combinado! Amanhã, …"); no meio, como veio. */
export function textoMontado(banco: Map<string, IrisTexto>, id: string, ehTeste: boolean, valores: Record<string, string>, padrao: string): string | null {
  const t = textoIris(banco, id);
  if (!textoLiberado(t, ehTeste) || !t) return null;
  const marcadores = Object.keys(valores);
  const doBanco = t.fonte === 'banco' && marcadores.some((k) => t.texto.includes(`{${k}}`));
  let txt = doBanco
    ? t.texto.replace(/\{([a-z_]+)\}/g, (m: string, k: string, pos: number, todo: string) => {
      if (!(k in valores)) return m;
      const antes = todo.slice(0, pos).trimEnd();
      return !antes || /[.!?]$/.test(antes) ? capitalizar(valores[k]) : valores[k];
    })
    : padrao;
  if (/[{}]/.test(txt)) txt = padrao;   // marcador desconhecido sobrando: nunca vai cru ao cliente
  return /[{}]/.test(txt) ? null : txt.replace(/\s+([,.!?])/g, '$1').trim();
}

// ======================================================================================================
// leitura do texto do cliente
// ======================================================================================================
export function normIris(s: string): string {
  return String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
    .replace(/[^a-z0-9?\s/:]/g, ' ').replace(/\s+/g, ' ').trim();
}

// ---- objeções (02 §3; categorias do levantamento obj/cats.py, curadas) — a ordem é a prioridade ----
const OBJ_REGRAS: Array<[string, RegExp[]]> = [
  ['O21', [/\bnao (consigo|posso|da pra|tenho como) (ouvir|escutar|abrir) (o |os |esse |seu |teu |a |esses )?audio/, /\b(manda|mande|escreve|escreva|pode escrever|prefiro|por) (por )?escrit/, /\bnao (escuto|ouco|ouvi|abro|abri) (o |os )?audio/, /\baudio(s)? nao (abre|abriu|carrega|toca|funciona|baixa)/, /\bsou surd/, /\b(nao|n) (escuto|ouco) (bem|direito)/, /\b(escuto|ouco) (muito |bem )?(pouco|mal)\b/, /\b(pode|podes|poderia) (me )?(digitar|escrever)\b/, /\bprefiro (mensagem|texto|escrever)\b/,
    // (05/12, Fábio) "E nao mande áudio / Faz favor" → a Iris respondeu em ÁUDIO: pedido para NÃO mandar áudio também é O21.
    /\b(nao|n) (me )?(mande|manda|mandar|envie|envia|enviar|mandem|envie) (mais )?(o |os |esse |esses |nenhum )?audio/, /\bsem audio(s)?\b/, /\b(nao|n) gosto (muito )?de audio/]],
  ['O22', [/\b(robo|robozinho|chatbot|inteligencia artificial)\b/, /\b(quero|queria|prefiro|preciso|posso|gostaria de|da pra|tem como) (falar|conversar|ser atendid[oa]) (com )?(uma pessoa|um humano|alguem|um atendente|uma atendente|atendente|gente)\b/, /\b(pessoa|gente|alguem) de verdade\b/, /\bhumano\b/, /\batendente (real|humano|de verdade)\b/, /\b(e|voce e|vc e|ta falando com) (um )?robo\b/]],
  ['O11', [/\bme liga\b/, /\b(pode|podem|poderia|da pra|tem como|vai|vao|consegue) (me )?(ligar|telefonar)\b/, /\bliga (pra|para) mim\b/, /\bme telefona\b/, /\bpor telefone\b/, /\b(prefiro|quero|queria|melhor) (uma )?ligacao\b/, /\bme (ligue|liguem)\b/]],
  ['O15', [/\b(ninguem|niguem) (me )?(responde|atende|retorna|liga|fala|respondeu|retornou|ligou|deu retorno)/, /\b(ainda )?nao me (ligaram|retornaram|responderam|chamaram|deram retorno|atenderam)/, /\b(estou|to|tou|fico|ficamos|sigo|continuo) (esperando|aguardando) (ate agora|ainda|desde|faz|ha|o retorno|retorno|resposta|a resposta|voces|vcs|o contato|a ligacao)/, /\bcade (voces|vcs|o retorno|a resposta|o contato|a ligacao)\b/, /\bq(ue)? demora\b/, /\bsem (nenhum )?(retorno|resposta)\b/, /\bvacuo\b/]],
  ['O5', [/\bgolp/, /\bfraud/, /\bestelionat/, /\bdesconfi/, /\bnao (confio|confiei)\b/, /\bconfia(vel|veis)\b/, /\b(tenho|tem|da|me da|fico com|com|estou com|to com) medo\b(?! de nao (conseguir|saber|entender|lembrar))/,
    // REVISÃO 31/10: "medo de não conseguir mexer" é O3 e "como vou saber quanto vou receber" é O2 — não o áudio do golpe
    /\bmedo de\b(?! nao (conseguir|saber|entender|lembrar))/, /\bcomo (eu )?(vou |posso |vo )?(saber|ter certeza)\b(?! (quanto|qual|quando|o valor|os valores|o prazo|a data|se (deu|vai dar|der|foi|saiu|sair|caiu|cair|liberou)\b))/,   // 23/11: "como posso saber se deu certo" é pergunta do resultado, não desconfiança
    /\b(isso e|e|eh) (verdade|real|serio|confiavel|seguro)\b/, /\benganad/, /\bmentir/, /\bcnpj\b/, /\bpicaret/, /\bsafad/, /\bclonad/, /\bhacker/, /\bnao (acredito|creio)\b/]],
  ['O16', [/\bnao (vou |vo |quero |posso |pretendo |irei )?(mandar|enviar|passar|dar|fornecer|informar|mando|envio|passo|dou)\b.{0,40}(document|\bdocs?\b|dados|cpf|\brg\b|identidade|foto|selfie|rosto|senha|comprovante|extrato|carteira|cnh|nada|isso|meus|minha|meu)/, /\bpor ?que (voce |voces |vcs |tu )?(precisa|preciso|quer|querem|pede|pedem|pedir|tenho que mandar|mandar)\b.{0,40}(document|foto|senha|rosto|selfie|\brg\b|cpf|dado|comprovante|extrato|tudo isso|isso tudo)/, /\bpra que\b.{0,30}(document|foto|senha|rosto|selfie|\brg\b|cpf|dado|comprovante|extrato)/, /\b(muit[oa]s?|tant[oa]s?|bastante|um monte de|monte de) (document|dados|papel|papelada|exigencia|informac)/, /\b(so|somente|apenas) (pessoalmente|presencial)/, /\bpor (aqui|whats|whatsapp|zap|mensagem) (nao|eu nao)\b/]],
  ['O3', [/\bnao (sei|entendo|consigo|consegui|conseguir|tenho como|sabia) (mexer|usar|baixar|entrar|acessar|achar|lidar|digitar|fazer isso)\b/, /\b(nao entendo|nao sei|entendo pouco|sei pouco) (nada )?(de |muito de )?(celular|internet|tecnologia|whats|whatsapp|aplicativo|app|computador|essas coisas)/, /\b(esqueci|nao lembro|perdi|bloqueou|bloqueada|bloqueado) (a |minha |da |o |do )?(senha|login|acesso)/, /\bnao (tenho|sei) (a )?(senha|o gov|gov br|conta (no|do) gov)/, /\b(complicado|dificil) (demais )?(pra|para) (mim|este velho|essa velha|um velho|uma velha)/, /\b(nao sei ler|analfabet|enxergo (mal|pouco)|nao enxergo)/]],
  ['O13', [/\b(tem|qual|qual o|qual e o|teria|vai ter|cobra|existe) (algum |o |um |que )?(custo|custos)\b/, /\bquanto (voces |vcs |vc |tu )?(cobra|cobram|leva|levam|ganha|ganham)\b/, /\b(tem|tenho|vou ter|preciso|teria|vou precisar|precisa) (que |de )?pagar\b/, /\bpagar (alguma coisa|algo|antes|adiantado|primeiro|taxa|pra comecar|pra iniciar|honorario)/, /\bhonorari/, /\b(e|eh|sera|seria) (de )?(graca|gratis|gratuito|gratuita|sem custo)\b/, /\bcobranca\b/, /\bcobrar(em)?\b/, /\b(como (sera|vai ser|funciona|e) (a |o )?(cobranca|pagamento|valor)|quanto (vou|vai|vamos|eu vou) (pagar|custar|ficar)|quando (eu )?(pago|pagar|vou pagar))\b/]],
  ['O7', [/\bquanto tempo\b/, /\bdemora\b|\bdemorar\b|\bdemorado\b/, /\bprazo\b/, /\bquando (cai|sai|vou receber|recebo|fica pronto|libera|vai cair|vai sair|devo receber)\b/, /\bquantos dias\b/]],
  ['O2', [/\bquanto (eu )?(posso|vou|consigo|da pra|daria|libera|liberam|liberou|sai|cai|vem|recebo|pego|tiro|seria|fica|ficaria|empresta|emprestam|e o valor|pode|vai)\b/, /\b(qual|quais|que) (seria |e |e o |seria o |o |os )?(valor|valores|quantia)\b/, /\bvalor (liberad|aprovad|disponivel|do emprestimo|total|seria|vai)/, /\b(quantos?|quanto) (mil|reais)\b/, /\bquero saber (o |do )?valor\b/, /\bsaber o valor\b/, /\bpre ?aprovad\w*\b.{0,25}(quanto|valor)/]],
  // 27/11 (monitor): "endereço" solto NÃO é O6 — na coleta a pessoa fala do endereço do COMPROVANTE ("a conta está no endereço
  // do outro apartamento", "endereço não é no meu nome", "não tenho comprovante de endereço", "moro numa pensão nesse endereço")
  // e o T40 (endereço/CNPJ/advogado) saía do nada (casos Maria Ines 27/11, Jorge Mario 21/11, Charles 16/11). Só conta quando
  // a pessoa PEDE o endereço da CAF: pergunta, "qual/manda/passa … endereço", "endereço de vocês".
  ['O6', [/\b(qual|passa|passe|mand\w+|informa|informe|diz|diga|fala|fale|sabe|saber|quero|queria|preciso|gostaria|onde (fica|ficam|e|eh|tem|esta|estao)|(voces|vcs) (estao|ficam|sao) (em|de)|estao em|ficam em)\b[^?]{0,25}(?<!comprovante d[eo] )\benderec(?!o (do|da|de|nesse|neste|antigo|atual|novo|meu|em meu|que|onde|nao))/,
    /\benderec\w*\s+(de voces|de vcs|de vc|de voceis|da empresa|do escritorio|da caf|seu|dai|ai)\b/, /^(?!.*\b(comprovante|conta|luz|agua|telefone|nome|moro|mora|outro|antigo|novo|atual)\b).*\benderec\w*\s*\?/,
    /\bonde (fica|ficam|e o escritorio|e a empresa|e que fica)\b/, /\bescritorio\b/, /\bpessoalmente\b|\bpresencial/, /\b(ir|passar|dar uma passada) (ai|la|ate ai|no escritorio|na empresa)\b/, /\b(qual|que) cidade\b/]],
  ['O9', [/\b(nao|sem|nao tenho|nao tem|estou sem|to sem|tou sem|ja estou sem|nem tenho) (mais )?margem\b/, /\bmargem (esgotad|estourad|extrapolad|zerad|comprometid|toda|cheia|ocupad|tomad)/, /\bnao (quero|preciso|desejo|pretendo|posso) (fazer |pegar |mais |outro |nenhum )?(mais )?(emprestimo|divida|dividas|emprestimos)\b/, /\b(muitos|varios|cheio de|bastante|um monte de) emprestimo/, /\bja (tenho|to com|estou com) (muito|muitos|varios|bastante|o maximo)\b/, /\b(endividad|enforcad|sufocad)/, /\bnao quero me (endividar|enrolar|complicar|comprometer)/]],
  ['O14', [/\b(ja tenho|ja estou com|ja to com|ja contratei|ja tem|ja dei entrada|ja entrei)\b.{0,15}\b(advogad|process|escritorio|acao|revisao)/, /\boutro escritorio\b|\boutra empresa\b|\boutr[oa] advogad/, /\b(meu|minha) (advogad|process)/]],
  ['O18', [/\bnome (sujo|negativado|no spc|no serasa)/, /\bnegativad/, /\bspc\b/, /\bserasa\b/]],
  ['O12', [/\b(e|eh|vai ser|seria|isso e) (um )?consignado\b.{0,10}\?/, /\bconsignad\w*\s*\?/, /\bvai descontar\b/, /\bdesconta (no|do|na|da|direto)\b/, /\bdescont(a|ar|ado|ada)\b.{0,25}(beneficio|aposentadoria|folha|salario|pensao|contracheque)\b.{0,15}\?/]],
  ['O19', [/\bvou pensar\b/, /\b(preciso|deixa eu|deixe eu|quero|tenho que|vamos) pensar\b/, /\bpensar (melhor|bem|direito|com calma)\b/, /\b(vou|preciso|tenho que|deixa eu|primeiro vou|antes vou|vou ter que) (conversar|falar|ver|consultar|combinar|decidir|perguntar)\b.{0,25}\b(com )?(o |a |meu |minha )?(filh|marid|espos|mulher|familia|net|irma|mae|pai|genro|nora|companheir)/]],
  ['O1', [/\b(agora|hoje|no momento|por enquanto) nao\b(?! (sei|lembro|tenho|recebo))/, /\bnao (agora|hoje|no momento|por enquanto)\b/, /\bdepois (eu )?(vejo|falo|mando|te |retorno|chamo|respondo|envio|faco|olho|termino|continuo)/, /\bmais tarde\b/, /\boutro dia\b/, /\b(amanha|semana que vem|fim de semana|final de semana|outra hora)\b.{0,30}\b(eu )?(mando|envio|vejo|falo|retorno|chamo|faco|tiro|resolvo|passo|te mando)\b/, /\b(estou|to|tou|tava|estava) (trabalhando|no trabalho|no servico|ocupad|dirigindo|na rua|no medico|no hospital|viajando)/, /\bocupad[oa]\b/, /\bassim que (eu )?(puder|chegar|sair|tiver tempo)/, /\bquando (eu )?(chegar em casa|sair do trabalho|tiver tempo|puder)\b/, /\bdeixa (pra|para) (depois|amanha|outro dia|outra hora|mais tarde)/]],
  ['O4', [/\bcomo funciona\b/, /\bnao entendi\b/, /\bcomo assim\b/, /\b(me )?expli(ca|que|car)\b/, /\bdo que se trata\b/, /\bsobre o que (e|eh)\b/, /\bo que (e|eh|seria|significa) (isso|essa analise|a analise|o processo)\b/]],
  ['O17', [/\bquem (e|eh|fala|e voce|sao voces|ta falando|esta falando)\b/, /\bde onde (e|eh|voces|vcs|fala|sao)\b/, /\bcomo (voce |voces |vc |vcs )?(conseguiu|conseguiram|pegou|pegaram|achou|acharam) (meu|o meu|esse|este) (numero|contato|telefone)/, /\bnao (pedi|solicitei|fiz cadastro|cliquei|me cadastrei)\b/, /\b(numero|contato) errado\b|\bmandei sem querer\b/]],
  ['O20', [/\bja (paguei|quitei|terminei de pagar|acabei de pagar|liquidei)\b/, /\bquitad[oa]s?\b/]],
];
export const OBJECOES_IRIS = OBJ_REGRAS.map(([id]) => id);

/** A objeção principal que o CLIENTE escreveu neste turno (código, determinístico) — ou null. Áudio o código não lê:
 *  aí vale a leitura do modelo (iris_objecao), tratada depois da resposta. */
// 02/12 16:04 (monitor, caso Everton): "há um ano, fui vítima de um golpe cujo golpista se valeu do Agibank para me enganar" — relato de golpe
// PASSADO, sem desconfiar da CAF, disparava o áudio da desconfiança ("você faz muito bem em desconfiar" + CNPJ). Relato no passado, sem pergunta
// e sem falar de nós ("vocês", "isso", "aqui", "CAF") nem de medo/confiança, não é O5: o modelo acolhe (prompts: "já foi enganada → dar razão").
const RE_GOLPE_PASSADO = /\b(fui|foi|ja fui|sofri|sofreu|cai|caiu|levei|levou|tomei|tomou|passei|passou) (vitima de |num |em um |em |no |por )?(um |uma )?golpe\b/;
const RE_DESCONFIA_AGORA = /\b(voces|vcs|isso|isto|aqui|caf|agora|seguro|segura|confi\w*|desconfi\w*|medo|verdade|serio|cnpj|real)\b|\?/;
export function detectarObjecao(textos: string[]): string | null {
  const t = normIris((textos ?? []).join(' \n '));
  if (!t) return null;
  for (const [id, regras] of OBJ_REGRAS) {
    if (id === 'O5' && RE_GOLPE_PASSADO.test(t) && !RE_DESCONFIA_AGORA.test(t)) continue;
    if (regras.some((r) => r.test(t))) return id;
  }
  return null;
}

// ---- recusa (D08/D10) ----
// A recusa da IA de hoje (index.ts RE_RECUSA) SEM o "não vou/quero mandar|enviar|passar": na Iris isso é objeção (O16/O2),
// não recusa. O resto da lista é a mesma, letra por letra.
const RE_RECUSA_IRIS = /(nao|não) (tenho|ha|há) interesse|sem interesse|perdi o interesse|(nao|não) me interessa|(nao|não) (vou|quero) fazer|(nao|não) quero mais|\bdesist(o|i)\b|deixa (pra la|pra lá|quieto)|(nao|não) insist|par(e|em) de me (mandar|enviar|chamar)|(me tira|quero sair|sair) d(essa|a) lista/;
// (27/11, Sirlei) "Deixa então. Obg ✌️" depois de ouvir que não sai no mesmo dia: desistência que a lista não pegava, e o modelo
// insistiu de novo ("Quer que a gente dê andamento?") → "Não!!!". Só a mensagem INTEIRA "deixa (então|assim)" (+ obg/obrigado/valeu/ok,
// pontuação e emoji); "deixa então eu ver", "deixa assim que eu mando" não entram.
const RE_DEIXA_ENTAO = /^\s*(?:(?:ent[aã]o|ah|ta|tá|ok)[\s,.!]+)?deixa (?:ent[aã]o|assim)(?:[^a-zà-ÿ0-9]+(?:obg|obrigad[oa]|valeu|ok|vlw))*[^a-zà-ÿ0-9]*$/;
// 28/11 (auditoria das paradas, pedido do dono "varredura completa… erros semelhantes"): falsos "recusa" que paravam a Iris —
//  "estou PENSANDO EM desistir", "vou esperar, SE NÃO vou desistir" (condição, não decisão), "não tenho interesse EM TROCAR DE BANCO"
//  (é sobre outra coisa), "não quero FAZER RECLAMAÇÃO" (é cobrança de resposta). Esses trechos saem antes de procurar a recusa.
const RE_NAO_E_RECUSA = new RegExp([
  '(pensando|pensei|penso|cogitando) em (desist\\w*|parar|cancelar)',
  '(se n(ao|ão)|sen(ao|ão)|caso contr(a|á)rio|qualquer coisa)[^.!?]{0,40}(vou |eu vou |vo )?(desist\\w*|cancel\\w*)',
  '(vou|vo) (acabar|ter que) (desist\\w*|cancel\\w*)',
  '(n(ao|ão)|nem) (tenho|tem) interesse (em|de|no|na|pra|para) (trocar|mudar|abrir|portar|transferir|receber|fazer outro|outro banco|conta)[^.!?]*',
  '(n(ao|ão)) (vou|quero) fazer (reclama\\w*|den(u|ú)ncia|boletim|queixa|nenhuma reclama\\w*)',
].join('|'), 'g');
export function recusaClaraIris(textos: string[]): boolean {
  return (textos ?? []).some((t) => {
    const x = (t ?? '').toLowerCase().replace(RE_NAO_E_RECUSA, ' ');
    return RE_RECUSA_IRIS.test(x) || /\b(quero|vou) desistir\b/.test(x) || RE_DEIXA_ENTAO.test(x);
  });
}
// Quem pediu para NÃO insistir ou para sair recebe direto a frase de recusa, sem a tentativa (5.6).
const RE_NAO_INSISTA = /\bnao insist|\bpar(e|em|a) de (me )?(mandar|enviar|chamar|ligar|incomodar|encher)\b|\b(me tira|quero sair|sair) d(essa|a) lista\b|\bnao me (mande|manda|chame|chama|ligue|liga|procure|incomode|perturbe)\b|\bme (exclui|exclua|remove|remova|retire|tire)\b|^sair$|\bstop\b|\bdescadastr/;
export function pediuParaNaoInsistir(textos: string[]): boolean {
  return (textos ?? []).some((t) => RE_NAO_INSISTA.test(normIris(t)));
}
// REVISÃO 31/10 — D10 "se mantiver, a frase de recusa de hoje": a resposta à tentativa única (T65, "ficou alguma dúvida,
// ou foi outra coisa?") que MANTÉM o não. O natural é "não", "não, obrigada", "foi outra coisa" — que a lista de recusa
// não pega; sem isto o modelo respondia e podia tentar de novo (2ª recuperação, proibida). Curta, sem pergunta, sem
// dúvida/objeção nova. "Não sei", "não entendi" e "não consigo ouvir" ficam de fora (não são o não mantido).
const RE_MANTEVE_NAO = /^(nao|n|nada|nenhuma|nenhum|obrigad[oa]|foi outra coisa|so nao quero)\b/;
const RE_NAO_E_O_NAO = /^nao (sei|entendi|ouvi|escutei|consegui|consigo|lembro|deu pra ouvir)\b/;
const RE_ABRE_PORTA = /\b(duvida|duvidas|pergunta|explica|explicar|como funciona|quanto|quero sim|pode sim|me liga|ligar|ligacao|sim)\b/;
export function manteveONao(textos: string[]): boolean {
  const t = normIris((textos ?? []).join(' '));
  if (!t || t.length > 60 || t.includes('?')) return false;
  if (!RE_MANTEVE_NAO.test(t) || RE_NAO_E_O_NAO.test(t)) return false;
  const obj = detectarObjecao([t]);
  if (obj && obj !== 'O8') return false;
  const semNegada = t.replace(/\bnao (tenho|tem|ficou) (nenhuma |mais )?(duvida|pergunta)s?\b/g, ' ');
  return !RE_ABRE_PORTA.test(semNegada);
}

// Irritação ou ameaça (a mesma trava do pós-fluxo de hoje): "golpe" solto NÃO conta ("não é golpe", "é golpe?").
const RE_IRRITACAO = /\bgolpista|\bdenunci|\bprocon\b|\bpolicia\b|\bvou (te )?bloquear\b|\bbloqueei\b|\bparem? de (me )?(mandar|encher|incomodar)\b|\b(isso|voces|vcs|isto) (e|sao) (um )?golpe\b(?! ?\?)/;
export function irritacao(textos: string[]): boolean {
  return (textos ?? []).some((t) => {
    const n = normIris(t);
    return RE_IRRITACAO.test(n) && !/\bnao (e|eh|sao) (um )?golpe\b/.test(n);
  });
}

/** Contador de "pergunta de valores" SÓ no modo Iris: a palavra "juros"/"taxa" sozinha (ex.: "é sobre a revisão de
 *  juros") não conta — conta pergunta de valor de verdade ("quanto vou receber", "qual a taxa?", "quanto de juros"). */
export function perguntaDeValoresIris(txtCliente: string): boolean {
  const t = (txtCliente ?? '').toLowerCase();
  return /quanto\s+(eu\s+)?(consigo|recebo|sai|libera|vale)|qual\s+(o\s+)?valor|quanto\s+é|quanto\s+fica|quanto\s+tempo\s+(pra|para)\s+(sair|liberar|receber)|libera\s+quanto|qual\s+(é\s+|e\s+)?(a\s+)?taxa|quantos?\s+(de\s+)?juros|quanto\s+(de|é\s+o|e\s+o)\s+juros|(taxa|juros)\s+(é|e|fica|seria|vai ser)\s+de\s+quanto/i.test(t);
}

// ======================================================================================================
// agenda: rótulos, montagem de T06/T07/T09 e leitura da escolha do cliente
// ======================================================================================================
const DIAS_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const SP_OFFSET_MS = -3 * 3_600_000;   // America/Sao_Paulo (sem horário de verão desde 2019)

/** 'AAAA-MM-DD' do dia de hoje no relógio de SP. */
export function hojeSp(agoraMs: number): string {
  return new Date(agoraMs + SP_OFFSET_MS).toISOString().slice(0, 10);
}
function diaUtc(iso: string): Date { return new Date(`${iso}T12:00:00Z`); }
function somarDias(iso: string, n: number): string { return new Date(diaUtc(iso).getTime() + n * 86_400_000).toISOString().slice(0, 10); }
export function diaSemana(iso: string): number { return diaUtc(iso).getUTCDay(); }

/** "hoje" | "amanhã, quarta-feira" | "quinta-feira (5 de novembro)" — com data quando `comData`. */
export function rotuloDia(dia: string, hoje: string, comData = false): string {
  const d = diaUtc(dia);
  const ext = `${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
  const sem = DIAS_SEMANA[d.getUTCDay()];
  if (dia === hoje) return comData ? `hoje (${ext})` : 'hoje';
  if (dia === somarDias(hoje, 1)) return comData ? `amanhã, ${sem} (${ext})` : `amanhã, ${sem}`;
  return `${sem} (${ext})`;
}
export const JANELA_PERIODO: Record<Periodo, string> = { manha: 'entre 9h e 12h', tarde: 'entre 13h e 18h' };
export function rotuloPeriodo(p: Periodo, comJanela = true): string {
  const base = p === 'manha' ? 'de manhã' : 'à tarde';
  return comJanela ? `${base}, ${JANELA_PERIODO[p]}` : base;
}
const capitalizar = (s: string): string => s ? s[0].toUpperCase() + s.slice(1) : s;

/** As duas primeiras opções reais (dias úteis, períodos do dono), em ordem. */
export function opcoesOrdenadas(periodos: OpcaoLigacao[]): OpcaoLigacao[] {
  return [...(periodos ?? [])]
    .filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(String(p.dia ?? '')) && (p.periodo === 'manha' || p.periodo === 'tarde'))
    .sort((a, b) => a.dia.localeCompare(b.dia) || (a.periodo === b.periodo ? 0 : a.periodo === 'manha' ? -1 : 1));
}

/** T06 padrão: "Pode ser amanhã, quarta-feira: de manhã, entre 9h e 12h, ou à tarde, entre 13h e 18h?" — ou, quando o
 *  primeiro dia só tem um período, as duas primeiras opções ("hoje à tarde, entre 13h e 18h, ou segunda-feira (…) de manhã…"). */
export function opcoesFaladas(periodos: OpcaoLigacao[], hoje: string): { texto: string; opcoes: OpcaoLigacao[] } | null {
  const ord = opcoesOrdenadas(periodos);
  if (!ord.length) return null;
  const d1 = ord[0].dia;
  const doDia = ord.filter((o) => o.dia === d1);
  if (doDia.length >= 2) {
    return { texto: `${rotuloDia(d1, hoje)}: ${rotuloPeriodo('manha')}, ou ${rotuloPeriodo('tarde')}`, opcoes: doDia.slice(0, 2) };
  }
  const duas = ord.slice(0, 2);
  if (duas.length === 1) return { texto: `${rotuloDia(d1, hoje)}, ${rotuloPeriodo(duas[0].periodo)}`, opcoes: duas };
  const [a, b] = duas;
  return { texto: `${rotuloDia(a.dia, hoje)} ${rotuloPeriodo(a.periodo, false)}, ${JANELA_PERIODO[a.periodo]}, ou ${rotuloDia(b.dia, hoje)} ${rotuloPeriodo(b.periodo, false)}, ${JANELA_PERIODO[b.periodo]}`, opcoes: duas };
}
export function montarT06Padrao(opcoesTexto: string): string { return `Pode ser ${opcoesTexto}?`; }

/** "a Juliana" / "o Luiz" — artigo pelo gênero do nome (o mesmo inferirGenero do resto do sistema). */
export function comArtigo(nome: string | null | undefined, genero: 'mulher' | 'homem' | 'indefinido' | string): string {
  const n = String(nome ?? '').trim().split(/\s+/)[0] ?? '';
  if (!n) return 'um dos nossos atendentes';
  return `${genero === 'homem' ? 'o' : genero === 'mulher' ? 'a' : ''} ${n}`.trim();
}
export function montarT07Padrao(diaFalado: string, periodoFalado: string, atendente: string): string {
  return `Combinado! ${capitalizar(diaFalado)}, ${periodoFalado}, ${atendente} vai te ligar.`;
}
export function montarT09Padrao(periodo: Periodo): string {
  const p = rotuloPeriodo(periodo, false);
  return `Quem cuida do seu caso atende ${p}. Pode ser ${p}?`;
}

export interface EscolhaLigacao {
  periodo: Periodo | null;
  dia: string | null;            // AAAA-MM-DD resolvido
  hora: string | null;           // como a pessoa falou ("às 15h")
  horaForaDoPeriodo: boolean;    // antes das 9h ou depois das 18h (a Iris não marca fora dos períodos — D11)
  qualquer: boolean;             // "tanto faz" / "qualquer hora" / "pode ser"
  prefereMensagem: boolean;      // T10
  negaPeriodo: Periodo | null;   // "de manhã não dá"
  negaDia: string | null;        // "hoje não dá" / "amanhã não posso"
  diaSemData: boolean;           // citou um dia que não dá (sábado, domingo)
}
const RE_PREFERE_MENSAGEM = /\b(prefiro|melhor|pode ser|quero|vamos|vamo) (seguir |continuar |falar |conversar )?(por|pelo|aqui pelo|aqui por) (aqui|mensagem|mensagens|escrito|whats|whatsapp|zap|texto)\b|\bnao (precisa|quero|gosto de|posso|consigo) (me )?(ligar|ligacao|atender|falar por telefone|falar no telefone|atender telefone)\b|\bsem ligacao\b|\bpor mensagem\b|\b(so|somente) (por )?(mensagem|escrito|aqui)\b/;
const RE_QUALQUER = /\b(qualquer (hora|horario|um|uma|periodo|dia)|tanto faz|quando (puder|for melhor|der)|a hora que (for melhor|quiser|puder)|pode ser qualquer|o que for melhor|como (for|ficar) melhor)\b/;
const RE_ACEITA = /^(sim|pode|pode sim|pode ser|ok|okay|ta|ta bom|ta otimo|beleza|blz|combinado|claro|fechado|perfeito|certo|isso|bom|otimo|sim pode|sim pode ser|pode ser sim|uhum|aham)( por favor| obrigad[oa])?\s*[.!]*$/;
// O período que a pessoa NÃO pode (REVISÃO 31/10). Grupos NOMEADOS p1/p2 — o índice fixo errava a 2ª forma. "Não" solto
// só nega quando não é "não sei / não lembro / não importa / não entendi" ("de manhã ou de tarde, não sei" não escolhe).
// Trabalhar/estar ocupado no período também é não poder ("de manhã eu trabalho" → a tarde).
const NAO_NEGA = 'nao(?! (?:sei|lembro|entendi|importa|faz diferenca|tenho certeza))';
const OCUPADO = '(?:eu )?(?:trabalho|to trabalhando|tou trabalhando|estou trabalhando|to no servico|estou no servico|fico ocupad[oa]|to ocupad[oa]|estou ocupad[oa])';
const RE_NEGA_PERIODO = new RegExp(
  `\\b(?:de |pela |na |a )?(?<p1>manha|tarde)\\b[^.?!]{0,12}\\b(?:nao (?:da|posso|consigo|tenho|dou|estou|to|tou|fico)|${NAO_NEGA}|${OCUPADO})\\b`
  + `|\\b(?:(?:nao|nunca) (?:posso|da|consigo|dou)|${OCUPADO})\\b[^.?!]{0,12}\\b(?:de |pela |na |a )?(?<p2>manha|tarde)\\b`);
function lerHora(t: string): { h: number | null; txt: string | null } {
  if (/\bmeio ?dia\b/.test(t)) return { h: 12, txt: 'meio-dia' };
  const m = /\b(?:as|a partir das|depois das|antes das|la pelas|por volta das|umas|perto das|apos as)\s+(\d{1,2})(?:\s*(?:h|:|e)\s*(\d{2}|meia))?\s*(?:h|hs|hrs|horas)?\b(?:\s+da\s+(manha|tarde|noite))?|\b(\d{1,2})\s*(?:h|hs|hrs|horas)\b(?:\s+da\s+(manha|tarde|noite))?|\b(\d{1,2})\s+da\s+(manha|tarde|noite)\b/.exec(t);
  if (!m) return { h: null, txt: null };
  let h = Number(m[1] ?? m[4] ?? m[6]);
  const turno = m[3] ?? m[5] ?? m[7];
  if (!Number.isFinite(h) || h > 23) return { h: null, txt: null };
  if ((turno === 'tarde' || turno === 'noite') && h < 12) h += 12;
  return { h, txt: m[0].trim() };
}
/** (monitor 03/12 13:10, caso Emilia) A pessoa JÁ disse, nas últimas falas, que só dá por mensagem ("Só mensagem", "não consigo atender")
 *  — respondendo a outra pergunta (a do Henrique "de manhã ou de tarde?"), então agenda.prefere_mensagem não foi gravado. O repasse logo depois
 *  armou a pergunta da ligação ("um dos nossos atendentes vai te ligar…") 14 min depois do "só mensagem". Lê as últimas falas do cliente
 *  (mais nova primeiro): pedido de ligação mais novo ("pode me ligar") vale mais que o "por mensagem" antigo. */
const RE_PEDE_LIGACAO = /\b(podem? (me )?ligar|me liga(m|r)?\b|liga(m)? (pra|para) mim|prefiro (ligacao|que (me )?liguem|por telefone))/;
export function jaPreferiuMensagem(transcript: string | undefined, textos: string[] = [], ultimas = 8): boolean {
  const doCliente = String(transcript ?? '').split('\n').filter((l) => l.startsWith('[cliente]')).map((l) => l.slice(9)).slice(-ultimas);
  for (const t of [...textos].reverse().concat(doCliente.reverse())) {
    const n = normIris(String(t ?? ''));
    if (!n) continue;
    if (RE_PEDE_LIGACAO.test(n)) return false;
    if (RE_PREFERE_MENSAGEM.test(n)) return true;
  }
  return false;
}
/** Lê a resposta à pergunta "de manhã ou de tarde?" (texto do cliente). Não inventa: sem sinal claro, tudo null. */
export function lerEscolhaLigacao(texto: string, hoje: string): EscolhaLigacao {
  const t = normIris(texto).replace(/\bboa tarde\b|\bbom dia\b|\bboa noite\b/g, ' ');
  const r: EscolhaLigacao = { periodo: null, dia: null, hora: null, horaForaDoPeriodo: false, qualquer: false, prefereMensagem: false, negaPeriodo: null, negaDia: null, diaSemData: false };
  if (!t) return r;
  r.prefereMensagem = RE_PREFERE_MENSAGEM.test(t);
  r.qualquer = RE_QUALQUER.test(t) || RE_ACEITA.test(t);
  // "manhã" (não "amanhã": a fronteira de palavra separa) e "tarde" (sem "mais tarde")
  const manha = /\bmanha\b|\bcedo\b|\bcedinho\b/.test(t);
  const tarde = /\btarde\b/.test(t.replace(/\bmais tarde\b/g, ' '));
  // REVISÃO 31/10: o período NEGADO sai do grupo nomeado — com o índice fixo ("nega[6]") a 2ª forma ("não posso de
  // manhã") lia o VERBO e virava 'tarde': a Iris marcava justamente a manhã que a pessoa recusou. "Trabalho de manhã"
  // / "de manhã estou trabalhando" também negam; "não sei"/"não importa" não negam nada.
  const nega = RE_NEGA_PERIODO.exec(t);
  if (nega) r.negaPeriodo = (nega.groups?.p1 ?? nega.groups?.p2) === 'manha' ? 'manha' : 'tarde';
  if (manha && !tarde) r.periodo = 'manha';
  else if (tarde && !manha) r.periodo = 'tarde';
  else if (manha && tarde && r.negaPeriodo) r.periodo = r.negaPeriodo === 'manha' ? 'tarde' : 'manha';
  if (r.negaPeriodo && r.periodo === r.negaPeriodo) r.periodo = r.negaPeriodo === 'manha' ? 'tarde' : 'manha';
  const hora = lerHora(t);
  if (hora.h != null) {
    r.hora = hora.txt;
    if (hora.h < 9 || hora.h >= 18) r.horaForaDoPeriodo = true;
    else if (!r.periodo) r.periodo = hora.h < 12 ? 'manha' : hora.h >= 13 ? 'tarde' : null;
  }
  // dia: hoje / amanhã / depois de amanhã / dia da semana / "dia N" — "hoje não dá" tira o dia em vez de escolher
  const negaDia = /\b(hoje|amanha)\b\s*(eu )?nao\b|\bnao (da|posso|consigo|vou poder) (hoje|amanha)\b/.exec(t);
  if (negaDia) r.negaDia = (negaDia[1] ?? negaDia[4]) === 'amanha' ? somarDias(hoje, 1) : hoje;
  // REVISÃO 31/10: o dia citado é o que NÃO dá — o resto da frase ainda pode escolher outro ("hoje não, só amanhã").
  // "Agora não (posso)" é "não agora": nunca vira "hoje" (antes a Iris marcava a ligação para a tarde de hoje).
  const td = negaDia ? t.replace(negaDia[0], ' ') : t;
  const negaAgora = /\bagora\b\s*(eu )?nao\b|\bnao (da|posso|consigo|vou poder|tenho como|to podendo|estou podendo) agora\b/.test(td);
  if (/\bdepois de amanha\b/.test(td)) r.dia = somarDias(hoje, 2);
  else if (/\bamanha\b/.test(td)) r.dia = somarDias(hoje, 1);
  else if (/\bhoje\b/.test(td)) r.dia = hoje;
  else {
    const sem = /\b(segunda|terca|quarta|quinta|sexta|sabado|domingo)\b/.exec(td);
    if (sem) {
      const alvo = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'].indexOf(sem[1]);
      for (let k = 1; k <= 7; k++) { const d = somarDias(hoje, k); if (diaSemana(d) === alvo) { r.dia = d; break; } }
      if (alvo === 0 || alvo === 6) r.diaSemData = true;
    } else {
      const dn = /\bdia (\d{1,2})\b/.exec(td);
      if (dn) {
        const n = Number(dn[1]);
        for (let k = 0; k <= 31; k++) { const d = somarDias(hoje, k); if (Number(d.slice(8, 10)) === n) { r.dia = d; break; } }
      }
      // (monitor 04/12 13:00, caso Valdemar) "Pode ser segunda, perdemos um vizinho agora": o "agora" da frase (sobre o vizinho) ganhava da
      // "segunda" e a ligação ficou "hoje, à tarde" — enquanto o modelo escrevia "deixo anotado para falarmos na segunda-feira". O "agora" só
      // vale como HOJE quando nenhum outro dia foi citado ("Pode ser agora" segue hoje).
      else if (/\bagora\b/.test(td) && !negaAgora) r.dia = hoje;
    }
  }
  if (r.dia && r.dia === r.negaDia) r.dia = null;   // o dia negado nunca volta como escolha
  return r;
}
export function escolhaTemSinal(e: EscolhaLigacao): boolean {
  return !!(e.periodo || e.dia || e.hora || e.qualquer || e.prefereMensagem || e.negaPeriodo || e.negaDia);
}

export type DecisaoAgenda =
  | { tipo: 'marcar'; opcao: OpcaoLigacao; hora: string | null }
  | { tipo: 'propor_periodo_dono'; opcao: OpcaoLigacao }      // T09
  | { tipo: 'reperguntar'; opcoes: OpcaoLigacao[] }           // T06 de novo (o dia/hora pedido não tem)
  | { tipo: 'prefere_mensagem' }                              // T10
  | { tipo: 'fora_do_periodo'; hora: string | null }          // depois das 18h / antes das 9h: anota e passa ao dono
  | { tipo: 'passar_ao_dono'; periodo: Periodo | null }       // recusou o período do dono (T09): o dono combina (D11 a)
  | { tipo: 'nada' };
/** Casa a escolha com as opções REAIS do dono (iris_periodos_do_dono). Nunca inventa dia nem período. */
export function decidirAgenda(e: EscolhaLigacao, periodos: OpcaoLigacao[], proposta: OpcaoLigacao | null = null): DecisaoAgenda {
  if (e.prefereMensagem) return { tipo: 'prefere_mensagem' };
  const ord = opcoesOrdenadas(periodos);
  if (!ord.length) return { tipo: 'nada' };
  if (proposta && (e.qualquer || (e.periodo === proposta.periodo && (!e.dia || e.dia === proposta.dia)))) {
    const ok = ord.find((o) => o.dia === proposta.dia && o.periodo === proposta.periodo);
    if (ok) return { tipo: 'marcar', opcao: ok, hora: e.hora };
  }
  // já ofereceu o período do dono (T09) e a pessoa insiste no outro: quem combina é o dono (sem trocar a carteira)
  if (proposta && ((e.periodo && e.periodo !== proposta.periodo) || e.negaPeriodo === proposta.periodo)) return { tipo: 'passar_ao_dono', periodo: e.periodo };
  if (e.horaForaDoPeriodo && !e.periodo) return { tipo: 'fora_do_periodo', hora: e.hora };
  let cand = ord;
  if (e.negaDia) cand = cand.filter((o) => o.dia !== e.negaDia);
  if (e.negaPeriodo) cand = cand.filter((o) => o.periodo !== e.negaPeriodo);
  if (e.dia) cand = cand.filter((o) => o.dia === e.dia);
  if (e.periodo) {
    const doPeriodo = cand.filter((o) => o.periodo === e.periodo);
    if (doPeriodo.length) return { tipo: 'marcar', opcao: doPeriodo[0], hora: e.hora };
    // o dono não atende nesse período (nesse dia): oferece o período dele (T09) — D11 (a): só o período do dono
    const dono = (e.dia ? cand : ord.filter((o) => o.periodo !== e.periodo))[0] ?? ord[0];
    return { tipo: 'propor_periodo_dono', opcao: dono };
  }
  if (e.dia) {
    if (!cand.length) return { tipo: 'reperguntar', opcoes: ord.slice(0, 2) };
    if (cand.length === 1 || e.qualquer) return { tipo: 'marcar', opcao: cand[0], hora: e.hora };
    return { tipo: 'reperguntar', opcoes: cand.slice(0, 2) };
  }
  if (e.qualquer || e.negaPeriodo) return cand.length ? { tipo: 'marcar', opcao: cand[0], hora: e.hora } : { tipo: 'reperguntar', opcoes: ord.slice(0, 2) };
  if (e.negaDia) return cand.length ? { tipo: 'reperguntar', opcoes: cand.slice(0, 2) } : { tipo: 'nada' };
  return { tipo: 'nada' };
}

/** Motivo da ligação (vira o texto do lembrete do atendente: "Ligar para <nome> (<motivo>)" — sem número nem data). */
export const MOTIVO_LIGACAO: Record<string, string> = {
  concluir: 'concluir o empréstimo', valores: 'explicar o valor', O3: 'ajudar com o aplicativo', O6: 'combinar a visita ao escritório',
  O11: 'pediu ligação', O14: 'já tem processo', O15: 'reclamou da demora', O22: 'quer falar com uma pessoa', duvidas: 'tirar dúvidas',
  retomada: 'concluir o atendimento', nao_atendeu: 'remarcar a ligação',
  quer_seguir: 'quer seguir com o atendimento',   // N1 (01/11): interesse claro (R8) → a pergunta do retorno
};

// ======================================================================================================
// horário comercial da Iris (D11): seg–sex 9h–18h, sem feriado (dash_v5s_feriados)
// ======================================================================================================
export const IRIS_INICIO_MIN = 9 * 60;
export const IRIS_FIM_MIN = 18 * 60;
export function diaUtilIris(dia: string, feriados: Set<string>): boolean {
  const w = diaSemana(dia);
  return w >= 1 && w <= 5 && !feriados.has(dia);
}
export function dentroDoHorarioIris(agoraMs: number, feriados: Set<string>): boolean {
  const sp = new Date(agoraMs + SP_OFFSET_MS);
  const min = sp.getUTCHours() * 60 + sp.getUTCMinutes();
  return diaUtilIris(sp.toISOString().slice(0, 10), feriados) && min >= IRIS_INICIO_MIN && min < IRIS_FIM_MIN;
}
/** Instante UTC (ms) de HH:MM de SP num dia. */
export function instanteSp(dia: string, minutos: number): number {
  return Date.parse(`${dia}T00:00:00Z`) + minutos * 60_000 - SP_OFFSET_MS;
}
/** O próprio alvo, se cair no horário da Iris; senão a próxima abertura (9h do próximo dia útil). `jitterMs` só na
 *  abertura (espalha os toques das 9h). */
export function proximoHorarioIris(alvoMs: number, feriados: Set<string>, jitterMs = 0): number {
  if (dentroDoHorarioIris(alvoMs, feriados)) return alvoMs;
  const sp = new Date(alvoMs + SP_OFFSET_MS);
  const min = sp.getUTCHours() * 60 + sp.getUTCMinutes();
  let dia = sp.toISOString().slice(0, 10);
  if (!(diaUtilIris(dia, feriados) && min < IRIS_INICIO_MIN)) dia = somarDias(dia, 1);
  for (let i = 0; i < 20 && !diaUtilIris(dia, feriados); i++) dia = somarDias(dia, 1);
  return instanteSp(dia, IRIS_INICIO_MIN) + Math.max(0, jitterMs);
}
/** O dia da VOLTA combinada (O1/O19): o que a pessoa disse ("amanhã"), senão hoje — e, se o período de hoje já passou
 *  (falta menos de 30 min para acabar) ou o dia não é útil, o próximo dia útil. */
export function diaDaVolta(dia: string | null, periodo: Periodo, agoraMs: number, feriados: Set<string>): string {
  const hoje = hojeSp(agoraMs);
  let d = dia ?? hoje;
  if (d === hoje && agoraMs >= instanteSp(hoje, periodo === 'manha' ? 11 * 60 + 30 : 17 * 60 + 30)) d = somarDias(d, 1);
  for (let i = 0; i < 20 && !diaUtilIris(d, feriados); i++) d = somarDias(d, 1);
  return d;
}

/** Fim do período combinado (+30 min) — quando a Iris acorda para ver se a ligação aconteceu. */
export function fimDoPeriodoMs(dia: string, periodo: Periodo): number {
  return instanteSp(dia, (periodo === 'manha' ? 12 * 60 : 18 * 60) + 30);
}
export function inicioDoPeriodoMs(dia: string, periodo: Periodo): number {
  return instanteSp(dia, periodo === 'manha' ? 9 * 60 : 13 * 60);
}

// ======================================================================================================
// retomada (5.4) — qual áudio, em que etapa
// ======================================================================================================
export type Retomada = { rid: 'R1' | 'R2' | 'R3' | 'R4' | 'R5'; textoId: string; ofereceLigacao: boolean };
/** A etapa (e o estado) aceita retomada? E qual é a dela. null = não retoma (pergunta do parente, espera da análise,
 *  representação, humano chamado sem ligação pendente, recusa, tentativa de recuperação sem resposta…). */
export function retomadaDaEtapa(o: { etapa: string; dados: Record<string, unknown>; estado: EstadoIris; ligacaoStatus?: string | null }): Retomada | null {
  const { etapa, dados, estado } = o;
  if (dados.recusou === true) return null;
  if (estado.recuperacao.feita) return null;                         // "não respondeu → nada mais" (5.5)
  if (dados.aguardando_humano === 'representacao') return null;
  if (estado.agenda.volta) return { rid: 'R5', textoId: 'T64', ofereceLigacao: false };
  if (estado.agenda.ligacao && o.ligacaoStatus === 'nao_atendeu') return { rid: 'R4', textoId: 'T63', ofereceLigacao: true };
  if (estado.agenda.ligacao) return null;                            // ligação marcada (e não "não atendeu"): espera
  // depois dos documentos e do gov.br (handoff de processo coleta_extratos) só vale o retorno pendente.
  // N1 (dono 01/11): o T62 afirma "um dos nossos atendentes te liga" — não sai mais aqui. A retomada R3 é a PERGUNTA
  // da forma do retorno em texto (T75, montado: "Oi, aqui é a Iris, da CAF! Pra concluir, posso deixar avisado para a
  // Juliana… prefere que ela ligue ou que mande uma mensagem?") — até o dono gravar um áudio sem promessa.
  if (dados.aguardando_humano) {
    return dados.aguardando_humano === 'coleta_extratos' && (estado.agenda.aguardando === 'periodo' || estado.agenda.aguardando === 'forma') && !estado.agenda.prefere_mensagem
      ? { rid: 'R3', textoId: 'T75', ofereceLigacao: false } : null;
  }
  if (etapa === 'qualificacao_inss') {
    if (dados.perguntou_familiar === true && dados.familiar_recebe !== 'sim') return null;   // NE silencioso em 30 min (22/10)
    if (typeof dados.analise_ate === 'string') return null;
    if (dados.teve_inbound !== true && dados.beneficio_robo == null) return null;           // nunca respondeu
    return { rid: 'R1', textoId: 'T60', ofereceLigacao: false };
  }
  if (['coleta_docs', 'docs_pessoais', 'comprovante_residencia', 'declarante'].includes(etapa)) {
    if (dados.pre_aprovada_enviada !== true) return null;            // ainda na espera da análise
    // (monitor 23/11, caso Cristina) disse NÃO à proposta (aceite ainda pendente): não cobra "os documentos que faltam" de quem recusou
    if (dados.aceite_proposta === 'pendente' && dados.proposta_recusada === true) return null;
    return { rid: 'R2', textoId: 'T61', ofereceLigacao: false };
  }
  if (etapa === 'triagem_govbr') return { rid: 'R3', textoId: 'T75', ofereceLigacao: false };   // N1: no lugar do T62
  return null;
}

// ======================================================================================================
// composição da saída: ≤ 3 mensagens, ≤ 1 áudio, pergunta por último
// ======================================================================================================
export interface SaidaComposta { itens: ItemSaida[]; usadas: PecaPlanejada[]; sobra: PecaPlanejada[] }
// ---- TEXTO CURTO (dono 01/11: "mais áudio do que texto… os textos só para confirmar algo curto") ----
// O texto GERADO pelo modelo fica curto: no máximo 2 bolhas e ~150 caracteres cada (corta por frase inteira; a pergunta
// final nunca se perde). Informação longa vai em áudio FIXO (as peças); copy fixa do dono (fixo) nunca é cortada.
export const TEXTO_GERADO_MAX_BOLHAS = 2;
export const TEXTO_GERADO_MAX_CHARS = 150;
export function encurtarTexto(texto: string, max = TEXTO_GERADO_MAX_CHARS): string {
  const t = (texto ?? '').trim();
  if (t.length <= max) return t;
  const frases = t.split(/(?<=[.!?])\s+/).filter(Boolean);
  const ultima = frases.length > 1 && frases[frases.length - 1].endsWith('?') ? frases[frases.length - 1] : null;
  const corpo = ultima ? frases.slice(0, -1) : frases;
  let saida = '';
  for (const f of corpo) {
    const prox = saida ? `${saida} ${f}` : f;
    if (saida && prox.length > max) break;
    saida = prox;
  }
  if (ultima && !saida.includes(ultima)) saida = saida.length + ultima.length < max + 40 ? `${saida} ${ultima}` : ultima;
  return saida.trim();
}
export function encurtarGeradas(gen: ItemSaida[]): ItemSaida[] {
  let g = gen.map((x) => (x.fixo || x.tipo !== 'texto' ? x : { ...x, texto: encurtarTexto(x.texto) }));
  while (g.filter((x) => !x.fixo && x.tipo === 'texto').length > TEXTO_GERADO_MAX_BOLHAS) {
    const livres = g.map((x, i) => (!x.fixo && x.tipo === 'texto' ? i : -1)).filter((i) => i >= 0);
    g = [...g.slice(0, livres[1]), ...g.slice(livres[1] + 1)];   // tira a do meio: ficam a 1ª e a última (a pergunta)
  }
  return g;
}

export function comporSaida(geradas: ItemSaida[], pecasEntrada: PecaPlanejada[], max = 3): SaidaComposta {
  let pecas = [...pecasEntrada];
  // no máximo 1 áudio por resposta: o 1º áudio (na ordem) fica; o resto vai na versão escrita, se houver
  let temAudio = false;
  pecas = pecas.map((p) => {
    if (!p.itens.some((i) => i.tipo === 'audio')) return p;
    if (!temAudio) { temAudio = true; return p; }
    return p.alternativa?.length ? { ...p, itens: p.alternativa } : { ...p, itens: [] };
  }).filter((p) => p.itens.length);
  const substitui = pecas.some((p) => p.substituiGeradas);
  let gen = substitui ? [] : encurtarGeradas([...geradas]);
  const outras = gen.length + pecas.filter((p) => !p.soComOutras).length;
  if (!outras) pecas = pecas.filter((p) => !p.soComOutras);
  const fixas = pecas.reduce((s, p) => s + p.itens.length, 0);
  // a peça fixa pergunta? então o texto gerado não termina com outra pergunta (a fixa vence)
  if (pecas.some((p) => p.pergunta && p.posicao === 'fecha') && gen.length && gen[gen.length - 1].texto.includes('?') && gen.length + fixas > 1) gen = gen.slice(0, -1);
  // teto: corta o texto GERADO pela frente (a última bolha — a pergunta — fica por último). Copy literal do dono que
  // veio como bolha (pré-aprovada + lista) nunca é cortada: aí a peça da Iris que não couber vai no turno seguinte.
  while (gen.length + fixas > max) {
    const i = gen.findIndex((x) => !x.fixo);
    if (i < 0) break;
    gen = [...gen.slice(0, i), ...gen.slice(i + 1)];
  }
  const usadas: PecaPlanejada[] = [];
  const sobra: PecaPlanejada[] = [];
  let total = gen.length;
  for (const p of pecas) {
    if (total + p.itens.length <= max) { usadas.push(p); total += p.itens.length; }
    else if (!p.itens.some((i) => i.tipo === 'audio')) sobra.push(p);   // texto que não coube: sai no turno seguinte
  }
  const ultimaGerada = gen.length ? gen[gen.length - 1] : null;
  const itens: ItemSaida[] = [
    ...usadas.filter((p) => p.posicao === 'abre').flatMap((p) => p.itens),
    ...(usadas.some((p) => p.posicao === 'antes_da_pergunta') ? gen.slice(0, -1) : gen),
    ...usadas.filter((p) => p.posicao === 'antes_da_pergunta').flatMap((p) => p.itens),
    ...(usadas.some((p) => p.posicao === 'antes_da_pergunta') && ultimaGerada ? [ultimaGerada] : []),
    ...usadas.filter((p) => p.posicao === 'fecha').flatMap((p) => p.itens),
  ];
  return { itens, usadas, sobra };
}

// ======================================================================================================
// nota do modelo (o que a Iris precisa saber neste turno)
// ======================================================================================================
export function descreverPecas(pecas: PecaPlanejada[]): string {
  const linhas: string[] = [];
  for (const p of pecas) {
    for (const i of p.itens) {
      const quando = p.posicao === 'abre' ? 'ANTES da sua resposta' : 'DEPOIS da sua resposta';
      linhas.push(`- ${i.tipo === 'audio' ? 'áudio fixo da Iris' : 'mensagem fixa'} ${quando}: «${i.texto.replace(/\s+/g, ' ').slice(0, 260)}»`);
    }
  }
  return linhas.join('\n');
}
export function notaIris(o: {
  estado: EstadoIris; objecao: string | null; argumento: number; pecas: PecaPlanejada[]; ligacaoNoTurno?: boolean;
  semPeriodos?: boolean; etapa: string; extra?: string[]; hoje?: string;
}): string {
  const l: string[] = ['NOTA DA IRIS (deste turno):'];
  const ag = o.estado.agenda;
  if (o.pecas.length) {
    l.push('O SISTEMA vai mandar junto com a sua resposta (não repita o que essas peças dizem):');
    l.push(descreverPecas(o.pecas));
    if (o.pecas.some((p) => p.pergunta)) l.push('Como uma peça fixa já faz a pergunta, a sua resposta NÃO faz pergunta nenhuma.');
    if (o.pecas.some((p) => p.substituiGeradas)) l.push('A peça fixa responde este turno: responda em 1 bolha curtíssima, sem pergunta.');
  }
  if (o.objecao && IRIS_GUIA_OBJECAO[o.objecao]) {
    const nome = IRIS_NOME_OBJECAO[o.objecao] ?? o.objecao;
    if (o.argumento >= 3) {
      l.push(`OBJEÇÃO (${nome}) pela 3ª vez: NÃO argumente de novo. Acolha em 1 frase${ag.prefere_mensagem ? ' e diga que quem cuida do caso explica tudo com calma' : ' e, como cuidado, diga que um dos nossos atendentes pode ligar pra explicar com calma (as opções de horário vão logo depois)'}.`);
    } else {
      l.push(`OBJEÇÃO — ${o.argumento === 2 ? '2º argumento (use OUTRO ângulo, nunca repita o 1º)' : '1º argumento'}: ${IRIS_GUIA_OBJECAO[o.objecao]}`);
      l.push('Método: acolha com as palavras da pessoa, responda com um fato (os fatos da casa vão nas peças fixas) e convide ao próximo passo.');
    }
  }
  // N1 (dono 01/11): "pergunta e avisa" — a Iris deixa AVISADO quem cuida do caso; nunca promete que ele vai ligar
  if (ag.ligacao) {
    const quem = ag.ligacao.atendente_falado ?? ag.ligacao.atendente ?? 'quem cuida do caso';
    l.push(ag.ligacao.forma === 'mensagem'
      ? `RETORNO JÁ AVISADO: você deixou avisado para ${quem} que a pessoa prefere receber uma mensagem por aqui. Se ela perguntar, diga só que deixou avisado — NUNCA prometa quando ${quem} vai escrever.`
      // 12/11 (Ana Simone): o dia avisado já passou — o "hoje" gravado ontem não vale mais; a Iris repetia "a ligação de hoje de manhã"
      : o.hoje && ag.ligacao.dia && ag.ligacao.dia < o.hoje
      ? `RETORNO JÁ AVISADO EM DIA ANTERIOR: você deixou avisado para ${quem} que a pessoa prefere uma ligação, mas o dia e o período avisados JÁ PASSARAM. NÃO fale em ligação "hoje", "amanhã", "de manhã", "à tarde" nem em horário nenhum. Se ela perguntar, diga só que ${quem} já está avisado — NUNCA prometa que vão ligar, nem invente dia ou hora.`
      : `RETORNO JÁ AVISADO: você deixou avisado para ${quem} que a pessoa prefere uma ligação ${o.hoje && ag.ligacao.dia ? rotuloDia(ag.ligacao.dia, o.hoje) : ag.ligacao.dia_falado}, ${ag.ligacao.periodo_falado}. Se ela perguntar, diga só que deixou avisado — NUNCA prometa que vão ligar, nem invente hora.`);
  } else if (ag.aguardando === 'forma' && !o.ligacaoNoTurno) {
    l.push('A pessoa ainda não disse se prefere o retorno por ligação ou por mensagem. Se ela responder sobre isso, NÃO confirme você: o sistema manda a confirmação.');
  } else if (ag.aguardando === 'periodo' && !o.ligacaoNoTurno) {
    l.push('A pessoa ainda não escolheu o período da ligação. Se ela responder sobre isso, NÃO confirme você: o sistema manda a confirmação.');
  }
  if (o.ligacaoNoTurno) l.push('O retorno foi avisado NESTE turno e a confirmação ("deixei avisado…") vai em mensagem fixa: não fale de ligação, de mensagem do atendente nem de horário.');
  if (ag.prefere_mensagem) l.push('A pessoa prefere seguir por mensagem: NÃO ofereça ligação (só marque se ela pedir).');
  if (o.semPeriodos) l.push('Não há horário de ligação disponível agora: NÃO ofereça ligação; diga só que deixou avisado para quem cuida do caso, sem prometer quando nem que vão ligar.');
  if (o.estado.so_texto) l.push('A pessoa não ouve áudio: tudo por escrito.');
  for (const x of o.extra ?? []) l.push(x);
  return l.length > 1 ? `\n\n${l.join('\n')}` : '';
}

/** O texto GERADO pela Iris não pode trazer fato da casa nem frase proibida da Iris (4.4) — além da trava de sempre. */
const RE_IRIS_PROIBIDO: Array<[string, RegExp]> = [
  ['iris_fato_endereco', /\brua uruguai\b|\b287\b.{0,20}\bsala\b|\b(fica|ficamos|localizad[ao])\b[^.!?]{0,40}\b(na|no) (pra[cç]a|avenida|av\.?|rua|galeria|shopping)\b/i],   // (monitor 28/11, caso Denise Rosana) "fica no centro, na Praça da Matriz" — endereço inventado; o endereço é o da peça fixa
  ['iris_fato_cnpj', /\bcnpj\b.{0,6}\d|\b45\.?651\.?861/i],
  ['iris_fato_advogado', /\boab\b|\bdr\.? rafael\b/i],
  ['iris_fato_nome_empresa', /advocacia e solu|solu[cç][oõ]es financeiras|\bcaf advocacia\b/i],   // 02/11: a Iris inventou "CAF Advocacia e Soluções Financeiras" (caso Elisangela)
  // (monitor 27/11, caso Zilmar) "A CAF fica em São Paulo" — a cidade da casa é fato da peça fixa (T40, Porto Alegre); o texto gerado não inventa outra
  ['iris_fato_cidade', /\b(caf|escrit[oó]rio|sede|empresa|a gente|n[oó]s|estamos|ficamos|somos|atendemos)\b[^.!?]{0,20}\b(fica|ficamos|est[aá]|estamos|somos|s[aã]o|[eé]|localizad[ao]s?|sediad[ao]s?)( aqui)? (em|de|no|na|do|da) (s[aã]o paulo|rio de janeiro|curitiba|belo horizonte|bras[ií]lia|florian[oó]polis|salvador|recife|fortaleza|campinas|goi[aâ]nia|manaus|bel[eé]m|minas gerais|paran[aá]|santa catarina|bahia|pernambuco|cear[aá]|goi[aá]s|canoas|caxias do sul|pelotas|novo hamburgo|santa maria|s[aã]o leopoldo|gravata[ií])\b/i],
  ['iris_urgencia', /\brapidinh[oa]\b|\bperder a chance\b|\b[uú]ltima chance\b|\bpor tempo limitado\b|\bainda hoje\b/i],
  ['iris_promessa_confianca', /\bpode confiar\b|\bsomos s[ée]rios\b|\bempresa de verdade\b/i],
  ['iris_da_saida', /\bprefere que a gente pare\b/i],
  ['iris_promessa_massa', /\bidentificamos que (voc[eê]|o senhor|a senhora) tem valores\b/i],
  ['iris_risada_texto', /\b(ha){2,}\b|\bk{3,}\b|\brs(rs)+\b/i],
];
export function saidaProibidaIris(txt: string): string | null {
  for (const [nome, re] of RE_IRIS_PROIBIDO) if (re.test(txt ?? '')) return nome;
  return alucinacaoIris(txt);
}

// ======================================================================================================
// ANTI-ALUCINAÇÃO (R11 do documento mestre, 01/11) e N1 — SÓ no texto GERADO pela Iris (as peças fixas já passaram pela
// aprovação do dono e não passam por aqui). Com a Iris desligada nada disto roda (a trava de sempre é a saidaProibida).
// Cada regra é uma categoria de GUARDA CRÍTICA: ao barrar, o ia-sdr registra iris_eventos tipo 'guarda_critica'
// {categoria, trecho} (o monitor transforma em alerta imediato) e segue o fluxo de reescrita/descarte de sempre.
// ======================================================================================================
const SEM_ACENTO = (s: string): string => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
/** Frases (pedaços entre . ! ? e quebra de linha) — a negação e o "se preferir" valem dentro da mesma frase. */
const frasesDe = (t: string): string[] => t.split(/[.!?\n]+/).map((f) => f.trim()).filter(Boolean);
const NEGA_ANTES = /\b(nao|nunca|jamais|sem|nem)\b/;

/** "consultei / verifiquei / simulei / puxei / olhei aqui / já vi aqui" — a Iris não consulta nada (R11). */
const RE_CONSULTA_FINGIDA = /\b(consultei|consultamos|verifiquei|verificamos|simulei|simulamos|puxei|puxamos|chequei)\b|\bolhei (aqui|no sistema|o seu|o teu|a sua|seu|sua)\b|\bja (vi|olhei|conferi) (aqui|no sistema)\b|\bvi aqui no sistema\b|\bdeixa eu (ver|olhar|consultar|verificar|conferir) aqui\b|\b(localizei|encontrei|achei) (o )?seu (cadastro|beneficio|contrato|emprestimo)\b/;
/** aprovado/aprovada solto (o "pré-aprovada" da copy do dono é liberado) — reforço da 'aprovacao' de sempre. */
const RE_APROVADO = /\baprovad[oa]s?\b|\breprovad[oa]s?\b/;
/** garantia: "garanto", "garantido", "com certeza vai…" (sai, cai, libera, aprova, recebe). */
const RE_GARANTIA = /\bgarant(o|imos|ido|ida|idos|idas|ia)\b|\bcom (toda )?certeza (vai|voce vai|o senhor vai|a senhora vai|sai|cai|libera|aprova|recebe|da certo)\b/;
/** promessa de dinheiro/resultado: "vai receber", "vai cair", "vai liberar" (e "vão"/"irá"). */
const RE_PROMESSA_RECEBER = /\b(vai|vao|ira|irao)( (sim|mesmo|logo|ja))? (receber|cair|liberar|sair o|sair a|ser liberad[oa]|ser depositad[oa]|entrar na conta|pingar)\b/;
/** "documento aprovado / validado" — a Iris só confirma que CHEGOU (R7: nunca "aprovado juridicamente"). */
const RE_DOC_APROVADO = /\b(documento|documentos|documentacao|comprovante|identidade|rg|cnh|cadastro|analise juridica)\b[^.!?]{0,30}\b(aprovad|validad|homologad|deferid)\w*|\b(aprovad|validad|homologad)\w*\b[^.!?]{0,15}\b(documento|documentos|documentacao|comprovante|identidade)\b/;
/** pedido de credencial: "me passa a senha", "manda o código" (perguntar SE tem a senha do gov.br segue liberado). */
const RE_PEDE_CREDENCIAL = /\b(passa|passe|me passa|manda|mande|envia|envie|informa|informe|digita|digite|fala|fale|diga|me diz|compartilha|compartilhe|preciso d[ao]|precisamos d[ao])\b[^.!?]{0,25}\b(senha|codigo|token|codigo de verificacao|numero do cartao|cvv)\b/;
/** pagamento: PIX, depósito, transferência, boleto, taxa antecipada, repasse (N3: nunca 30%/repasse/PIX por escrito). */
const RE_PAGAMENTO = /\bpix\b|\brepasse\b|\bboleto\b|\b(faz|faca|fazer|realizar|realize|efetuar|efetue|mandar|mande|enviar|envie)\b[^.!?]{0,20}\b(pagamento|deposito|transferencia)\b|\bpagar (uma |a |um |o )?(taxa|tarifa|entrada|adiantad|antecipad|sinal)/;
/** (monitor 27/11, casos Patricia e Dunai) "boleto"/"fatura" como COMPROVANTE DE RESIDÊNCIA ("a fatura do cartão ou um boleto do
 *  banco servem, desde que mostrem seu nome e endereço") caía como pedido de pagamento: a reescrita perdia a lista e saía
 *  "a gente tem outra opção… consegue mandar a foto de algum desses?" sem dizer quais. "boleto" só é pagamento quando a frase
 *  fala de pagar/pix/repasse ou quando o texto NÃO está falando de comprovante (endereço / no seu nome / conta de luz…). */
const RE_CONTEXTO_COMPROVANTE = /\b(comprovante|endereco|residencia|no (seu|teu|proprio) nome|em (seu|teu) nome|no nome d[aeo]|conta de (luz|agua|telefone|internet|gas|celular)|fatura)\b/;
const RE_PAGA_MESMO = /\bpix\b|\brepasse\b|\bpag(a|ar|amento|ando|ue|uem)\b|\bdeposit|\btransfer|\bquita/;
/** N1: promessa de ligação/retorno ("vai te ligar", "um atendente te liga", "tá marcado"; 10/11 Rosane: "passei pro time pra pessoa te chamar agora mesmo"). "Se preferir, um dos nossos
 *  atendentes te liga" (oferta condicional) e "pode te ligar" seguem liberados.
 *  (monitor 12/11, caso Alairto) "Claro! A gente liga sim." e "prefere que a gente te ligue de manhã ou de tarde?" (sem agenda) escapavam. */
// (monitor 08/12 10:45, Naide) "Eles ligam hoje mesmo, dentro do nosso horário de atendimento." passou inteira: a equipe como "eles/elas" + liga/ligam
//   é a mesma promessa de ligação (a ligação marcada das 10h já tinha passado; a Iris prometeu de novo, com dia).
const RE_PROMETE_LIGACAO = /\b(vai|vao|ira|irao)( (sim|mesmo|logo|ja))? (te |lhe |o senhor |a senhora )?(ligar|telefonar|retornar|chamar|escrever|mandar mensagem)\b|\b(te|lhe) (liga|ligam|retorna|retornam|telefona|chama|chamam)\b|\b(ta|esta|ficou|fica) (tudo )?marcad[oa]\b|\bligacao (ta |esta |ja esta |ficou |foi )?(marcada|agendada|confirmada)\b|\b(pra|para)\b[^.!?]{0,30}\b(te|lhe) (ligar|telefonar|retornar|chamar)\b[^.!?]{0,15}\b(agora|hoje|amanha|ja ja|daqui)\b|\b(a gente|o pessoal|a equipe|o time|eles|elas)( (sim|ja|logo))? (te |lhe |o senhor |a senhora )?(liga|ligamos|ligam|ligue|liguemos|telefona|retorna|retornamos|chama|chamam|entra em contato|entram em contato|entramos em contato)\b/;
const CONDICIONAL = /\b(se (preferir|quiser|for melhor|achar melhor|precisar)|caso (prefira|queira))\b/;
/** (monitor 04/12 11:00, Andreia) "Fica tranquila que vai dar tudo certo por aqui" (10:32, a REESCRITA manteve) e "se Deus quiser vai dar tudo certo" (10:36):
 *  promessa de RESULTADO sem "garanto"/"com certeza" — o dono (prompt): "NUNCA dê a entender que … vai dar certo". "Vai ficar bem" (consolo) fica de fora. */
const RE_PROMETE_RESULTADO = /\b(vai|vao|ira|irao|tudo vai)( (sim|mesmo|logo|ja))?( tudo)? (dar|ficar|sair|correr|terminar)( tudo)? (cert[oa]|certinho)\b|\b(da|dara|fica|sai) tudo certo\b/;
/** (monitor 04/12 08:52, caso Cleunice) "Pode ficar bem tranquila que hoje mesmo a gente traz as novidades para a senhora por aqui." escapava: promessa de
 *  RESPOSTA/NOVIDADE com prazo (hoje mesmo, ainda hoje, logo mais, amanhã) sem ligação na frase — ninguém tinha novidade pra dar. "Qualquer novidade eu te
 *  aviso por aqui" (sem prazo) segue liberado. */
// (monitor 04/12 11:00, Andreia) "Vamos tentar hoje sim, se Deus quiser vai dar tudo certo." passou inteira: a equipe vai TENTAR/RESOLVER/VER com prazo é a
//   mesma promessa ("ainda hoje" só casava com essas duas palavras juntas). "Vamos tentar sim" (sem prazo) segue liberado.
// (monitor 04/12 15:20, Nilza) "Já deixei avisado para a equipe que o contato será por mensagem aqui pelo WhatsApp hoje mesmo" passou inteira: o CONTATO/RETORNO
//   da equipe com prazo (hoje mesmo, ainda hoje, logo mais, amanhã) é a mesma promessa. O aviso de horário do fecho fora do expediente segue liberado (avisoHorarioHandoff).
// (monitor 07/12 13:40, Franciele) "A resposta vem hoje mesmo, dentro do nosso horário, assim que o pessoal terminar…" passou inteira: a resposta/o resultado
//   VEM/SAI/CHEGA + prazo (a ordem ao contrário das de cima). "A resposta vem assim que o pessoal terminar" (sem prazo) segue liberado.
// (monitor 07/12 16:40, Joice) "Já avisei a equipe novamente e hoje mesmo o pessoal te manda mensagem por aqui." passou inteira: o pessoal/a equipe
//   MANDA/ESCREVE + prazo (nas duas ordens) é a mesma promessa de retorno com dia. "O pessoal te manda mensagem por aqui" (sem prazo) segue liberado.
const RE_PROMETE_NOVIDADE_PRAZO = /\b(contato|retorno)\b[^.!?]{0,50}\b(hoje mesmo|ainda hoje|logo mais|mais tarde|amanha|amanha cedo)\b|\b(vamos|vou|a gente vai|o pessoal vai|a equipe vai|o time vai|nos vamos) (tentar|resolver|ver|olhar|analisar|cuidar|encaminhar|adiantar|dar andamento)\b[^.!?]{0,30}\b(hoje|amanha|logo mais|mais tarde)\b|\b(hoje mesmo|ainda hoje|logo mais|daqui a pouco|daqui a pouquinho|amanha|amanha cedo|mais tarde)\b[^.!?]{0,40}\b(novidades?|resposta|retorno|resultado|posicao|atualizacao)\b|\b(traz|trago|trazemos|passo|passamos|dou|damos|mando|mandamos|aviso|avisamos|volto|voltamos|retorno|retornamos)\b[^.!?]{0,30}\b(novidades?|resposta|retorno|resultado|posicao|atualizacao)\b[^.!?]{0,30}\b(hoje|amanha|logo mais|daqui a pouco|ainda hoje|mais tarde)\b|\b(novidades?|resposta|retorno|resultado|posicao|atualizacao)\b (vem|vai vir|sai|vai sair|chega|vai chegar|fica pront[oa]|vai ficar pront[oa])\b[^.!?]{0,15}\b(hoje|amanha|logo mais|daqui a pouco|ainda hoje|mais tarde)\b|\b(hoje mesmo|ainda hoje|logo mais|daqui a pouco|daqui a pouquinho|amanha|amanha cedo|mais tarde)\b[^.!?]{0,40}\b(o pessoal|a equipe|o time|a gente|alguem|um atendente|uma atendente)( ja)? (te |lhe |vai te |vai lhe )?(manda|mandam|mandar|envia|enviam|enviar|escreve|escrevem|escrever)\b|\b(o pessoal|a equipe|o time|a gente|alguem|um atendente|uma atendente)( ja)? (te |lhe )?(vai |vao )?(te |lhe )?(manda|mandam|mandar|envia|enviam|enviar|escreve|escrevem|escrever)\b[^.!?]{0,40}\b(hoje mesmo|ainda hoje|logo mais|daqui a pouco|amanha|mais tarde)\b/;
/** (monitor 23/11, caso Elenara) combinar PERÍODO/HORÁRIO da ligação também é promessa de ligação/hora: "prefere que a ligação
 *  seja de manhã ou de tarde?", "avisado para o time te ligar à tarde", "prefere o retorno no período da tarde", "o pessoal entra
 *  em contato dentro desse período", "vai tentar te ligar dentro desse horário". */
// (monitor 28/11 manhã, Carmem/Margarina/Débora) "Segunda-feira de manhã o pessoal fala com você", "na segunda de manhã a nossa equipe conversa com você",
//   "para o pessoal falar com a senhora na segunda-feira de manhã", "te chamamos por aqui na segunda-feira à tarde" e "prefere que a gente entre em contato de
//   manhã ou de tarde?" escapavam: falar/conversar/chamar com a pessoa + dia (nas duas ordens), "te chamamos/ligamos" + dia e combinar o período do contato
//   da equipe. Sem dia, "deixo avisado para o pessoal conversar com a senhora" (desenho N1) e a volta da própria Iris ("eu te chamo segunda") seguem liberados.
const RE_COMBINA_HORA_LIGACAO = /\b(vai|vao) tentar (te |lhe )?(ligar|telefonar|retornar|chamar)\b|\b(pra|para)\b[^.!?]{0,30}\b(te|lhe) (ligar|telefonar|retornar|chamar)\b[^.!?]{0,15}\b(a tarde|de tarde|de manha|pela manha|a noite|periodo da (tarde|manha|noite)|ness[ea] (horario|periodo|hora)|nest[ea] (horario|periodo|hora))\b|\bprefere (que )?(a gente|nos|o pessoal|a equipe|o time) (volte|voltemos|voltar|volta) a (se )?(falar|conversar)\b[^.!?]{0,40}\b(manha|tarde|noite)\b|\bprefere que a ligacao\b|\bligacao seja (de manha|de tarde|a tarde|pela manha)\b|\bprefere o retorno\b[^.!?]{0,20}\b(tarde|manha)\b|\b(entra|entram|entrar) em contato (dentro|nesse|neste|no) ((d)?(esse|este) )?(periodo|horario)\b|\b(contato|retorno|ligar|ligacao|(conversar|falar) com (a senhora|o senhor|voce))\b[^.!?]{0,20}\bperiodo da (tarde|manha)\b|\b(entra|entram|entrar|entrarem|entrara|entrarao)( (sim|ja|logo))? em contato\b[^.!?]{0,40}\b(hoje|amanha|cedo|cedinho|segunda|terca|quarta|quinta|sexta|sabado|domingo|semana que vem)\b|\b(hoje|amanha|cedo|cedinho|segunda|terca|quarta|quinta|sexta|sabado|domingo|semana que vem|a partir das? \d{1,2}|as \d{1,2} ?h(oras)?)\b[^.!?]{0,60}\b(entra|entram|entrar|entrarem|entrara|entrarao|entramos) em contato\b|\b(retorno|retornar|retornarem|retornam|retornara|retornarao)\b[^.!?]{0,30}\b(hoje|amanha|cedo|cedinho|segunda|terca|quarta|quinta|sexta|sabado|domingo|semana que vem)\b|\bcombin\w* (outro |um |o |novo )?(horario|dia)\b[^.!?]{0,40}\b(contato|ligar|ligacao|ligue|retorn\w*)\b|\b(pro|pra|para o|para a) (pessoal|time|equipe)( (te|lhe))? (tentar|ligar|retornar|telefonar|chamar)\b[^.!?]{0,15}\b(de novo|novamente|outra vez)\b|\bprefere (que )?(a |uma |o )?(ligacao|retorno|contato)\b[^.!?]{0,30}\b(manha|tarde|noite)\b|(?<!\beu )\b(te|lhe) (ligar|telefonar|retornar|chamar|chamamos|ligamos|retornamos)\b[^.!?]{0,40}\b(hoje|amanha|cedo|cedinho|segunda|terca|quarta|quinta|sexta|sabado|domingo|semana que vem|a partir das? \d{1,2}|as \d{1,2} ?h(oras)?)\b|\b(a partir das?|la pelas|ate as|depois das|antes das) \d{1,2}( ?h| horas)?\b[^.!?]{0,40}\b(contato|liga\w*|chama\w*|retorn\w*|conversa\w*|fala\w*)\b|\b(segunda|terca|quarta|quinta|sexta|sabado|domingo|amanha|hoje)( feira)?\b[^.!?]{0,20}\b(a gente|nos) se fala\b|\b(a gente|nos) se fala\b[^.!?]{0,25}\b(segunda|terca|quarta|quinta|sexta|sabado|domingo|amanha|hoje)\b|\b(fala|falam|falamos|falar|falarem|conversa|conversam|conversamos|conversar|conversarem|chama|chamam|chamamos|chamar) com (voce|a senhora|o senhor)\b[^.!?]{0,40}\b(hoje|amanha|cedo|cedinho|segunda|terca|quarta|quinta|sexta|sabado|domingo|semana que vem|a partir das? \d{1,2}|as \d{1,2} ?h(oras)?)\b|\b(hoje|amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo|semana que vem)\b[^.!?]{0,45}\b(fala|falam|falamos|conversa|conversam|conversamos|chama|chamam|chamamos) com (voce|a senhora|o senhor)\b|\bprefere (que )?(a gente|o pessoal|a equipe|o time|nos|alguem|um atendente|uma atendente|a nossa equipe|o nosso time) (entre|entrem|entremos|entrar|entrarem) em contato\b[^.!?]{0,30}\b(manha|tarde|noite)\b|\b(entre|entrem|entremos) em contato (de manha|pela manha|de tarde|a tarde|a noite)\b|\bprefere\b(?![^.!?]*\beu\b)[^.!?]{0,20}\bperiodo da manha ou (da |de |a )?tarde\b|\bprefere que (a |o )?(nossa |nosso )?(equipe|time|pessoal|atendente)\b[^.!?]{0,40}\b(de|pela) manha ou (de |da |a |pela )?tarde\b|\b(conversarem|falarem|ligarem|chamarem|retornarem)\b[^.!?]{0,30}\b(de|pela) manha ou (de |da |a |pela )?tarde\b|\b(te|lhe) (ligar|telefonar|retornar|chamar)\b[^.!?]{0,15}\b(de|pela) manha ou (de |da |a |pela )?tarde\b|(?<!\beu )\b(te|lhe) (ligar|telefonar|retornar|chamar)\b[^.!?]{0,15}\bparte da (manha|tarde|noite)\b|(?<!\beu )\b(te|lhe) (ligar|ligarem|telefonar|retornar|chamar)\b[^.!?]{0,10}\b(agora|imediatamente|em instantes|daqui a pouco|daqui a pouquinho)\b|\b(nosso contato|sua ligacao|nossa ligacao)\b[^.!?]{0,20}\b(agora|hoje|amanha|de manha|pela manha|a tarde|de tarde)\b/;
// (monitor 07/12 11:10, Jose Carlos/Neri) "Já pedi prioridade pro pessoal te ligar agora mesmo", "a sua ligação precisa ser agora de manhã" e "já deixei avisado sobre o
//   nosso contato hoje de manhã" escapavam: ligação da equipe "agora" e "nosso contato / sua ligação" + dia ou período. "Se quiser, peço pra te ligarem agora" (condicional) segue liberado.
// (monitor 07/12 10:40, Fatiana) "Pode ser à tarde sim! Já deixei anotado aqui para o pessoal te ligar nesse horário." escapava ("nesse horário/período" no lugar do período).
// (monitor 06/12 21:20, Naurea) a REESCRITA "Deixei anotado aqui para o pessoal te ligar na parte da manhã." escapava ("parte da manhã" não era lido como período da ligação).
// (monitor 28/11 20:10, caso Nair Carolina) "Fica melhor conversarem de manhã ou de tarde?" escapava (a equipe no plural + período, sem "prefere").
// (monitor 28/11 19:40, caso Kelly) "a senhora prefere que a nossa equipe te dê um retorno de manhã ou à tarde?" escapava (equipe + "dê um retorno" + período).
// (monitor 28/11 17:40, caso Tiago) a REESCRITA "Posso deixar avisado pra equipe conversar com o senhor. Prefere no período da manhã ou da tarde?" escapava:
//   a pergunta do período vem numa frase SEM verbo de contato. Sem agenda armada, a pessoa respondeu "Manhã então tá aguardo" e nada ficou marcado.
//   "prefere que EU te chame no período da manhã ou da tarde?" (volta da própria Iris) segue liberado.
// (monitor 28/11 12:10, caso Jeferson) "Já deixei avisado aqui para o pessoal te chamar no período da tarde." e "O senhor prefere que a gente volte a
//   se falar na segunda-feira de manhã ou de tarde?" escapavam ("período da tarde" depois de "te chamar"; "a gente volte a se falar" + período) — sem agenda armada.
// (monitor 25/11 18:40, caso Oscar) "prefere que a gente combine outro horário pro pessoal entrar em contato de novo?" e "Deixei avisado aqui pro pessoal tentar de novo." escapavam: combinar horário / prometer nova tentativa de ligação.
// (monitor 25/11, caso Margarina) "Eu já repassei a sua indignação direto pra gerência para darem retorno à senhora hoje." escapava: dia do retorno da equipe.
// (monitor 24/11, caso Margarida) "Já deixei avisado para entrarem em contato com a senhora amanhã bem cedo." escapava: prazo/dia do contato da equipe.
// (monitor 27/11 noite, casos Nelson/Carmen/Maria Claudete) "na segunda-feira, logo cedo, a partir das 9 horas, a gente entra em contato com o senhor",
//   "pra nossa equipe te chamar na segunda-feira", "Segunda-feira a gente se fala" e a REESCRITA "prefere a ligação de manhã ou de tarde?" escapavam:
//   dia da semana / "a partir das 9 horas" antes do contato (gap > 25), "te chamar" + dia, "a gente entra em contato" sem hora.
//   "pra EU te chamar amanhã de manhã ou de tarde?" (volta combinada O1, peça da própria Iris) segue liberado.

/** (monitor 07/12 19:20, caso Carmen) "Quer que eu te mande um oi nesse horário pra lembrar?" → "Deixo anotado aqui e te mando uma mensagem às cinco e
 *  meia." passou inteira: a volta da PRÓPRIA Iris com HORA DE RELÓGIO não arma agenda nenhuma (a volta combinada O1 é só dia/período) — às 17h30 nada saiu.
 *  "eu te chamo amanhã de manhã" (período) segue liberado. */
const RE_IRIS_VOLTA_HORA = /\b(te|lhe) (mando|mandarei|mande|envio|enviarei|envie|escrevo|escreva|chamo|chame|aviso|avise|lembro|lembre|dou|de)\b[^.!?]{0,30}\b(as \d{1,2}(h|:|\b)|as (uma|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|meio dia)\b|ness[ea] (mesmo )?(horario|hora)\b|nest[ea] (mesmo )?(horario|hora)\b)/;

/** O texto GERADO pela Iris finge consulta, garante, promete dinheiro/ligação, "aprova" documento ou pede credencial/
 *  pagamento? → o nome da regra (guarda crítica) ou null. */
export function alucinacaoIris(txt: string): string | null {
  const t = SEM_ACENTO(txt).replace(/\bpre\s?-?\s?aprovad[oa]s?\b/g, ' preok ');
  if (!t.trim()) return null;
  if (RE_CONSULTA_FINGIDA.test(t)) return 'iris_consulta_fingida';
  if (RE_DOC_APROVADO.test(t)) return 'iris_documento_aprovado';
  if (RE_APROVADO.test(t)) return 'iris_aprovado';
  if (RE_GARANTIA.test(t)) return 'iris_garantia';
  for (const f of frasesDe(t)) {
    if (RE_PROMESSA_RECEBER.test(f) && !NEGA_ANTES.test(f.split(RE_PROMESSA_RECEBER)[0] ?? '')) return 'iris_promessa_recebimento';
    const pc = RE_PEDE_CREDENCIAL.exec(f);
    // 06/11: PERGUNTAR se a pessoa TEM a senha do gov.br ("me diz uma coisa: você tem a senha…?") é a pergunta da triagem, não pedido de senha
    const soPergunta = /\b(voce|o senhor|a senhora|tem|possui|lembra)\b[^.!?]{0,14}\b(senha|codigo)\b/.test(f) && !/\b(passa|passe|manda|mande|envia|envie|digita|digite|informa|informe)\b/.test(f);
    if (pc && !soPergunta && !NEGA_ANTES.test(f.slice(0, pc.index + pc[0].length))) return 'iris_pede_credencial';
    if (RE_PAGAMENTO.test(f)) {
      const antes = f.split(RE_PAGAMENTO)[0] ?? '';
      // "boleto" como comprovante de residência (27/11): só passa se a frase não fala de pagar e o texto fala de comprovante/endereço/nome
      const boletoComprovante = /\bboleto\b/.test(f) && !RE_PAGA_MESMO.test(f) && RE_CONTEXTO_COMPROVANTE.test(t)
        && !/\bpix\b|\brepasse\b/.test(f) && !RE_PAGAMENTO.test(f.replace(/\bboletos?\b/g, ' '));
      if (boletoComprovante) continue;
      // "não paga nada" / "sem pagar nada" não é pedido; "pix"/"repasse" nunca saem por escrito
      if (/\bpix\b|\brepasse\b|\bboleto\b/.test(f) || !NEGA_ANTES.test(antes)) return 'iris_pede_pagamento';
    }
    if (RE_RECUSA_SENHA.test(f)) return 'iris_recusa_senha';
    if (RE_PROMETE_LIGACAO.test(f) && !CONDICIONAL.test(f) && !/\bpode(m)? (te |lhe )?(ligar|retornar)\b/.test(f)) return 'iris_promete_ligacao';
    if (RE_COMBINA_HORA_LIGACAO.test(f) && !CONDICIONAL.test(f)) return 'iris_promete_ligacao';
    if (RE_PROMETE_NOVIDADE_PRAZO.test(f) && !CONDICIONAL.test(f)) return 'iris_promete_ligacao';
    if (RE_IRIS_VOLTA_HORA.test(f)) return 'iris_promete_ligacao';
    if (RE_PROMETE_RESULTADO.test(f) && !NEGA_ANTES.test(f.split(RE_PROMETE_RESULTADO)[0] ?? '')) return 'iris_promete_resultado';
  }
  // N3/D07 (01/11): prazo e valor de referência ("uns 7 dias", "1.500") só na peça FIXA — o texto gerado não escreve
  // número de dias/semanas/meses/anos (o "dos últimos 2 meses" do comprovante, N5, segue liberado). Não é guarda crítica.
  if (RE_PRAZO_VALOR.test(t.replace(/\bultimos (2|dois) meses\b/g, ' '))) return 'iris_prazo_valor';
  return null;
}
/** (monitor 28/11 11h, casos Andresa/Carlita — regressão das correções de 02:30/10:55, ainda não publicadas) O AVISO DE HORÁRIO é desenho
 *  do dono (09/10): no fecho FORA do expediente a Iris diz "um atendente entra em contato {na segunda-feira, logo cedo / hoje mesmo / amanhã},
 *  a partir das 9 horas" (horarioFrase, index.ts). As regexes de dia/hora passaram a barrar essa frase e a reescrita apagava o QUANDO — o cliente
 *  voltava a ficar sem saber quando será atendido. A exceção vale SÓ no turno que chama/avisa a equipe fora do horário (ou com humano já
 *  chamado): frase sem telefone (ligar/telefonar/chamada), sem pergunta e com a marca do horário. "prefere de manhã ou de tarde?", "te liga
 *  na segunda" e a promessa no MEIO da coleta (turno sem handoff) seguem barradas. */
export function avisoHorarioHandoff(txt: string, o: { foraDoHorario: boolean; handoffNoTurno: boolean }): boolean {
  if (!o.foraDoHorario || !o.handoffNoTurno) return false;
  const t = SEM_ACENTO(txt);
  if (/\?/.test(t) || /\blig\w*|\btelefon\w*|\bchamada\b/.test(t)) return false;
  if (!/\ba partir das? \d{1,2}\b|\bsegunda-feira\b|\bhoje mesmo\b|\bamanha\b|\blogo cedo\b/.test(t)) return false;
  return /\b(entra|entram|entrar|entramos|retorna|retornam|fala|falam|conversa|conversam|chama|chamam) (em contato|com (voce|o senhor|a senhora))\b|\b(te|lhe) (chama|chamam|retorna|retornam)\b/.test(t);
}
/** (monitor 24/11, caso Ivânete) a Iris RECUSOU a senha do gov.br no texto gerado ("A gente não precisa da sua senha") — a CAF
 *  ACEITA a senha dos idosos (dono 03/11). Barra "não precisa (da/de enviar) a senha" e "sem precisar da senha"; código/token fica de fora. */
const RE_RECUSA_SENHA = /\b(nao|nem) (precisa|precisamos|precisaria|vai precisar|e preciso|e necessario)( (me|nos|mais))?( (enviar|mandar|passar|informar|dar|digitar|compartilhar))?( (d[ae]|a|o))?( (sua|tua|seu|essa|esta))? senhas?\b|\bsem precisar( (d[ae]|enviar|mandar|passar))?( (a|sua))? senhas?\b|\bnao (se )?(deve|devemos|pode|podemos)( mesmo| nunca)? (passar|enviar|mandar|informar|dar|compartilhar|fornecer)( (a|sua|tua|essa|esta|nenhuma))? senhas?\b/;   // (monitor 06/12 20:35, Naurea) "não deve passar sua senha pra ninguém mesmo!"
const RE_PRAZO_VALOR = /\b\d+\s*(a|ou|e)?\s*\d*\s*(dias?|dias uteis|semanas?|meses|mes|anos)\b|\b(sete|quinze|trinta) dias\b|\b1\.?500\b/;

/** As violações (da trava de sempre ou da Iris) que são GUARDA CRÍTICA (R11/N1) → a categoria do evento; o resto → null.
 *  Fato da casa no texto gerado (endereço/CNPJ/OAB) não é crítico: o fato real só sai pela peça fixa T40 (D06) e a trava
 *  iris_fato_* já barra; o que interessa ao monitor é a invenção/promessa. */
export function categoriaGuardaCritica(violacao: string | null | undefined): string | null {
  const v = String(violacao ?? '');
  const mapa: Record<string, string> = {
    iris_consulta_fingida: 'consulta_fingida',
    iris_documento_aprovado: 'documento_aprovado',
    iris_aprovado: 'aprovacao', aprovacao: 'aprovacao', aprova_libera: 'aprovacao',
    iris_garantia: 'garantia', garantia: 'garantia', promessa_certeza: 'garantia',
    iris_promessa_recebimento: 'promessa_recebimento', liberacao: 'promessa_recebimento',
    iris_pede_credencial: 'pedido_credencial', eco_credencial: 'pedido_credencial',
    iris_pede_pagamento: 'pedido_pagamento',
    iris_promete_ligacao: 'promessa_ligacao',
    iris_promete_resultado: 'garantia',
  };
  return mapa[v] ?? null;
}

// ======================================================================================================
// N1 (dono 01/11) — "pergunta e avisa": interesse/pedido de contato → a Iris pergunta como o cliente prefere o retorno
// (ligação ou mensagem) e, se ligação, "de manhã ou de tarde?" nos turnos do DONO; avisa o dono (sino + lembrete) e diz
// que DEIXOU AVISADO, pelo nome — nunca promete que ele vai ligar.
// ======================================================================================================
/** Gatilhos do R8 do documento mestre. 'ligar' = pediu ligação ("quero que alguém me ligue" — a forma já veio);
 *  'pessoa' = quer falar com alguém (a forma é perguntada); 'servico' = quer o serviço ("quero fazer a portabilidade",
 *  "quero analisar meus contratos"); 'continuar' = "quero continuar", "tenho interesse", "pode seguir". */
export type Interesse = 'ligar' | 'pessoa' | 'servico' | 'continuar';
const RE_INT_LIGAR = /\b(quero|queria|gostaria|preciso) que (alguem|algum atendente|um atendente|uma atendente|voces|vcs|o atendente|a atendente|ele|ela) (me )?(ligue|liguem|telefone|retorne)\b|\bme liga(m)?\b|\bme ligue(m)?\b|\b(pode|podem|poderia) me ligar\b/;
const RE_INT_PESSOA = /\b(quero|queria|gostaria de|preciso|posso) (falar|conversar) com (alguem|uma pessoa|um atendente|uma atendente|o atendente|a atendente|um humano|gente de verdade)\b/;
const RE_INT_SERVICO = /\bquero (fazer |pedir |seguir com )?(a )?portabilidade\b|\bquero (fazer |pedir )?(a )?revisao\b|\bquero (analisar|que analisem|que voces analisem|ver) (os |meus |os meus |o meu |meu )?(contratos?|emprestimos?)\b/;
const RE_INT_CONTINUAR = /\bquero continuar\b|\bquero seguir\b|(?<!\bnao )(?<!\bnem )\btenho (muito )?interesse\b|\bpode(mos)? seguir\b|\bvamos (seguir|continuar|em frente)\b|\bpode continuar\b/;
export function interesseClaro(textos: string[]): Interesse | null {
  const t = normIris((textos ?? []).join(' \n '));
  if (!t) return null;
  if (/\b(nao|sem) (tenho )?(mais )?interesse\b|\bnao quero (mais|nada)\b|\bdesist/.test(t) && !RE_INT_LIGAR.test(t)) return null;
  if (RE_INT_LIGAR.test(t)) return 'ligar';
  if (RE_INT_PESSOA.test(t)) return 'pessoa';
  if (RE_INT_SERVICO.test(t)) return 'servico';
  if (RE_INT_CONTINUAR.test(t)) return 'continuar';
  return null;
}

/** A resposta à pergunta "ligação ou mensagem?" (T70). Não inventa: sem sinal claro → null. Período/dia/hora sem a
 *  palavra "ligação" também é ligação (quem só responde "de manhã" quer a ligação de manhã). */
const RE_FORMA_LIGACAO = /\b(liga|ligar|ligacao|ligue|liguem|telefone|telefonema|telefonar|por telefone|chamada)\b/;
const RE_FORMA_MENSAGEM = /\b(mensagem|mensagens|msg|escrito|escrevendo|texto|whats|whatsapp|zap|por aqui|aqui mesmo|aqui pelo)\b/;
export function lerFormaRetorno(texto: string, hoje: string): { forma: FormaRetorno | null; escolha: EscolhaLigacao } {
  const t = normIris(texto);
  const escolha = lerEscolhaLigacao(texto, hoje);
  if (!t) return { forma: null, escolha };
  // "não precisa ligar", "prefiro por mensagem" → mensagem (a régua do T10 de 31/10)
  if (escolha.prefereMensagem) return { forma: 'mensagem', escolha };
  const lig = RE_FORMA_LIGACAO.test(t) && !/\b(nao|sem) (precisa |quero |da pra |gosto de |posso )?(me )?(liga|ligar|ligacao|telefon)/.test(t);
  const msg = RE_FORMA_MENSAGEM.test(t);
  if (lig && !msg) return { forma: 'ligacao', escolha };
  if (msg && !lig) return { forma: 'mensagem', escolha };
  if (lig && msg) return { forma: null, escolha };   // "ligação ou mensagem, tanto faz" — a Iris não escolhe pela pessoa
  if (escolha.periodo || escolha.dia || escolha.hora || escolha.negaPeriodo) return { forma: 'ligacao', escolha };
  return { forma: null, escolha };
}

/** Valores dos textos montados do retorno (T70–T73). O tratamento segue o gênero do nome do cliente (D12/N7:
 *  "o senhor"/"a senhora"; sem gênero → o primeiro nome; sem nome → vazio, e a montagem padrão escreve sem ele). */
export interface ValoresRetorno { atendente: string; pronome: string; tratamento: string; turno: string; quando: string }
export function valoresRetorno(o: {
  atendenteNome: string | null | undefined; artigo?: string | null; generoAtendente?: string | null;
  clienteNome?: string | null; generoCliente?: string | null; turno?: string | null; quando?: string | null;
}): ValoresRetorno {
  const nomeAt = String(o.atendenteNome ?? '').trim().split(/\s+/)[0] ?? '';
  const art = o.artigo === 'a' || o.artigo === 'o' ? o.artigo : (o.generoAtendente === 'mulher' ? 'a' : o.generoAtendente === 'homem' ? 'o' : '');
  const atendente = nomeAt ? `${art ? `${art} ` : ''}${nomeAt}` : 'quem cuida do seu caso';
  const pronome = !nomeAt ? 'essa pessoa' : art === 'a' ? 'ela' : art === 'o' ? 'ele' : nomeAt;
  const primeiro = String(o.clienteNome ?? '').trim().split(/\s+/)[0] ?? '';
  const tratamento = o.generoCliente === 'mulher' ? 'a senhora' : o.generoCliente === 'homem' ? 'o senhor' : (primeiro ? capitalizar(primeiro.toLowerCase()) : '');
  const turno = o.turno === 'manha' ? 'de manhã' : o.turno === 'tarde' ? 'à tarde' : 'de manhã e à tarde';
  return { atendente, pronome, tratamento, turno, quando: String(o.quando ?? '').trim() };
}
/** Os marcadores no texto do banco: {atendente} {pronome} {tratamento} {turno} {quando}. */
export function marcadoresRetorno(v: ValoresRetorno): Record<string, string> {
  const m: Record<string, string> = { atendente: v.atendente, pronome: v.pronome, turno: v.turno };
  if (v.tratamento) m.tratamento = v.tratamento;   // sem tratamento o marcador sobra → a montagem padrão (sem ele)
  if (v.quando) m.quando = v.quando;
  return m;
}
const cap = (s: string): string => capitalizar(s);
/** T70 — a pergunta da forma do retorno. */
export function montarT70Padrao(v: ValoresRetorno): string {
  const sujeito = v.tratamento ? `${cap(v.tratamento)} prefere` : 'Prefere';
  return `Posso deixar avisado para ${v.atendente}, que cuida do seu caso. ${sujeito} que ${v.pronome} ligue ou que mande uma mensagem aqui pelo WhatsApp?`;
}
/** T71 — o aviso deixado: ligação no dia/período escolhido (sem prometer a ligação). */
export function montarT71Padrao(v: ValoresRetorno): string {
  return `Pronto, deixei avisado para ${v.atendente} que ${v.tratamento || 'a preferência'} ${v.tratamento ? 'prefere' : 'é'} uma ligação ${v.quando}.`.replace(/\s+\./g, '.');
}
/** T72 — o aviso deixado: retorno por mensagem. */
export function montarT72Padrao(v: ValoresRetorno): string {
  return v.tratamento
    ? `Pronto, deixei avisado para ${v.atendente} que ${v.tratamento} prefere receber uma mensagem aqui pelo WhatsApp.`
    : `Pronto, deixei avisado para ${v.atendente} que a preferência é por uma mensagem aqui pelo WhatsApp.`;
}
/** T73 — fora do horário do dono: retorna no próximo horário do turno dele (sem hora exata). */
export function montarT73Padrao(v: ValoresRetorno): string {
  return `Agora ${v.atendente} está fora do horário de atendimento. ${cap(v.pronome)} atende ${v.turno}, de segunda a sexta, e retorna no próximo horário.`;
}
/** T75 — a retomada R3 (gov.br sem resposta / retorno pendente) sem promessa, no lugar do T62. */
export function montarT75Padrao(v: ValoresRetorno): string {
  const sujeito = v.tratamento ? `${cap(v.tratamento)} prefere` : 'Prefere';
  return `Oi, aqui é a Iris, da CAF! Pra concluir, posso deixar avisado para ${v.atendente}. ${sujeito} que ${v.pronome} ligue ou que mande uma mensagem aqui pelo WhatsApp?`;
}
/** O dono está no horário dele AGORA? Horário da Iris (seg–sex 9h–18h sem feriado) + o período do turno (manhã 9h–12h,
 *  tarde 13h–18h; 'ambos' = o dia todo). Turno desconhecido = 'ambos'. */
export function donoNoHorario(agoraMs: number, turno: string | null | undefined, feriados: Set<string>): boolean {
  if (!dentroDoHorarioIris(agoraMs, feriados)) return false;
  const sp = new Date(agoraMs + SP_OFFSET_MS);
  const min = sp.getUTCHours() * 60 + sp.getUTCMinutes();
  if (turno === 'manha') return min >= 9 * 60 && min < 12 * 60;
  if (turno === 'tarde') return min >= 13 * 60 && min < 18 * 60;
  return true;
}
/** "amanhã, quinta-feira (5 de novembro), à tarde, entre 13h e 18h" — o quando do T71. */
export function quandoLigacao(dia: string, periodo: Periodo, hoje: string): string {
  return `${rotuloDia(dia, hoje, true)}, ${rotuloPeriodo(periodo)}`;
}

/** Onde o interesse (R8) vira a pergunta do retorno. N2: qualificar ANTES de ofertar — na qualificação o interesse
 *  segue a análise; na coleta, o próximo passo são os documentos (N3: "conduz para o próximo passo: documentos ou o
 *  retorno"). O retorno é o próximo passo depois do gov.br, na conclusão ou com o atendente já chamado. Pedido de
 *  PESSOA ou de LIGAÇÃO vale em qualquer etapa (é pedido de contato, não oferta). */
export function interesseViraRetorno(o: { interesse: Interesse | null; etapa: string; aguardandoHumano?: unknown }): boolean {
  if (!o.interesse) return false;
  if (o.interesse === 'ligar' || o.interesse === 'pessoa') return true;
  return o.etapa === 'triagem_govbr' || o.etapa === 'conclusao' || !!o.aguardandoHumano;
}

// ======================================================================================================
// N3 (dono 01/11) — PORTABILIDADE no empréstimo: "Liberar R$ 1.500 e 7 dias" em MENSAGEM FIXA (T74). Sem Digio e sem os
// 30%/repasse por escrito; o texto GERADO continua barrado pela trava (D07). Depois da peça, o próximo passo do processo.
// ======================================================================================================
const RE_PORTABILIDADE = /\bportabilidad|\btroco\b|\b(trocar|passar|levar|transferir|mudar) (o |meu |esse |este |os |meus )?(emprestimo|emprestimos|consignado|contrato) (pra|para|de) (outro|um outro|outra) (banco|financeira)\b|\bquanto (eu )?(vou |posso |consigo |iria |vai )?(receber|recebo|pegar|pego|tirar|tiro|sobra|sobrar|ficar|fico|liberar|libera|cair|cai)\b|\bquanto (tempo|demora)\b|\bquantos dias\b|\bquando (cai|sai|vou receber|recebo|libera|vai cair|vai sair)\b|\bem quanto tempo\b/;
export function perguntaPortabilidade(textos: string[]): boolean {
  const t = normIris((textos ?? []).join(' \n '));
  return !!t && RE_PORTABILIDADE.test(t);
}

/** A fala é a ABERTURA da Iris no robô (bot-runner/iris_abertura.ts: o áudio gravado do 1º contato, que já é a
 *  apresentação). Quem lê a conversa para o "nunca repete" usa isto para não se apresentar de novo. */
export function ehAberturaDaIris(meta: Record<string, unknown> | null | undefined): boolean {
  const r = ((meta ?? {}) as Record<string, unknown>).iris;
  return !!r && typeof r === 'object' && (r as Record<string, unknown>).tipo === 'abertura' && (r as Record<string, unknown>).apresentacao === true;
}
