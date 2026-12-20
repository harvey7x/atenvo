// IRIS — etapa "qualificacao_retomada" (08/11): a carteira que RESPONDE à abertura da Iris (saudação + 3 áudios + a pergunta
// "quer que eu retome o seu atendimento agora?") passa por uma qualificação, nesta ordem:
//   aceite → CPF (pula se o contato já tem um válido) → benefício do INSS → financeiras → documentos (etapa coleta_docs de hoje)
//   → docs completos: NÃO passa para um atendente nem reatribui; a sessão segue ativa, `dados.pronto_atendente = true`,
//   conversas.precisa_humano com motivo `iris_docs_completos` e um aviso no sino do Matheus e do Murilo.
// Este arquivo é PURO (sem banco, sem rede): textos, leitura das respostas e a decisão do passo; o index.ts só encaixa.
// REGRAS DE REDAÇÃO (dono): bolhas curtas, uma pergunta-gancho por vez, nada de promessa de ligação, nada de direito/valor
// não definido, sem emoji, "o senhor/a senhora" (sem gênero claro: "você", como o resto da Iris). Explicação longa seria
// nota de voz — aqui NÃO há nenhuma: tudo cabe em bolha curta, então não existe queda de áudio para texto.
import { normIris, recusaClaraIris, pediuParaNaoInsistir } from './iris.ts';
import { cpfValido, somenteDigitos } from './validacao.ts';
import { lerAceiteProposta } from './iris_portabilidade.ts';
import { financeirasCitadas, lerSimNaoJuros } from './iris_juros.ts';
import { afirmaBeneficioProprio, negaBeneficioProprio, declaraRegimeTrabalho, pediuHumano } from './travas.ts';

export const ETAPA_QUALIF_RETOMADA = 'qualificacao_retomada';
/** Os dois que recebem o aviso "lead pronto" (sino): Matheus e Murilo. */
export const AVISAR_PRONTO_USUARIOS = ['4ac197b4-9600-4756-81aa-1ac29280df09', 'f81fcc8a-07a7-436a-9224-34003b65fc67'] as const;
export const MOTIVO_DOCS_COMPLETOS = 'iris_docs_completos';
export const MOTIVO_PEDIU_HUMANO = 'iris_pediu_humano';
export const MAX_TENTATIVAS_CPF = 3;
const MAX_LIVRES = 3;   // respostas livres (dúvida do cliente) por passo antes de a Iris só aguardar

export type PassoQualif = 'aceite' | 'cpf' | 'beneficio' | 'financeiras' | 'docs';
export interface QualifRetomada {
  passo: PassoQualif;
  reperguntas: number;                 // repergunta do passo atual (benefício/financeiras/aceite)
  livres: number;                      // vezes em que o modelo respondeu uma dúvida no passo atual
  cpf_tentativas: number;              // respostas de CPF inválidas/sem número (3 → nota para a equipe, segue)
  cpf_pendente: boolean;               // 3 tentativas sem CPF válido: a equipe confere depois
  cpf_do_cadastro: boolean;            // o contato já tinha CPF válido: a Iris não pergunta
  beneficio: 'sim' | 'nao' | 'incerto' | null;
  tem_emprestimo: 'sim' | 'nao' | 'incerto' | null;
  bancos: string[];
  pediu_humano: boolean;               // o aviso de "pediu uma pessoa" já saiu (uma vez)
}
const PASSOS: PassoQualif[] = ['aceite', 'cpf', 'beneficio', 'financeiras', 'docs'];
export function qualifDe(dados: Record<string, unknown> | null | undefined): QualifRetomada {
  const q = ((dados ?? {}).qualif_retomada ?? {}) as Partial<QualifRetomada>;
  const trio = (v: unknown): 'sim' | 'nao' | 'incerto' | null => (v === 'sim' || v === 'nao' || v === 'incerto' ? v : null);
  return {
    passo: PASSOS.includes(q.passo as PassoQualif) ? (q.passo as PassoQualif) : 'aceite',
    reperguntas: Number(q.reperguntas) > 0 ? Number(q.reperguntas) : 0,
    livres: Number(q.livres) > 0 ? Number(q.livres) : 0,
    cpf_tentativas: Number(q.cpf_tentativas) > 0 ? Number(q.cpf_tentativas) : 0,
    cpf_pendente: q.cpf_pendente === true,
    cpf_do_cadastro: q.cpf_do_cadastro === true,
    beneficio: trio(q.beneficio),
    tem_emprestimo: trio(q.tem_emprestimo),
    bancos: Array.isArray(q.bancos) ? q.bancos.map(String) : [],
    pediu_humano: q.pediu_humano === true,
  };
}

// ---------- tratamento ----------
export type Tratamento = 'o senhor' | 'a senhora' | 'você';
export function tratamentoDe(genero: string | null | undefined): Tratamento {
  return genero === 'mulher' ? 'a senhora' : genero === 'homem' ? 'o senhor' : 'você';
}
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- textos (todos curtos, sem emoji) ----------
export const textoPedirCpf = (): string[] => ['Perfeito, vamos lá!', 'Pra começar, pode me enviar o seu CPF, só os números?'];
export const textoCpfInvalido = (): string[] => ['Esse CPF não parece estar correto.', 'Pode conferir e me enviar de novo, só os números?'];
export const textoCpfSemNumero = (): string[] => ['Não consegui ler o número do CPF.', 'Pode digitar aqui, só os números?'];
export const textoPerguntaBeneficio = (t: Tratamento, comAgradecimento: boolean): string[] => [
  ...(comAgradecimento ? ['Obrigada!'] : ['Perfeito, vamos lá!']),
  `${cap(t)} recebe benefício do INSS, aposentadoria ou pensão?`,
];
export const textoReperguntaBeneficio = (t: Tratamento): string[] => [`Só pra eu anotar certinho: ${t} mesmo recebe aposentadoria ou pensão do INSS? Pode responder sim ou não.`];
export const textoPerguntaFinanceiras = (t: Tratamento): string[] => [
  'Anotado!',
  `Mesmo que já tenha pago, me conta: ${t} tem, ou já teve, empréstimo pessoal no Agibank, BMG, Facta, Mercantil ou Crefisa?`,
];
export const textoReperguntaFinanceiras = (t: Tratamento): string[] => [`Só pra eu anotar certinho: ${t} tem, ou já teve, empréstimo pessoal no Agibank, BMG, Facta, Mercantil ou Crefisa? Pode responder sim ou não.`];
export const textoReperguntaAceite = (): string[] => ['Posso retomar o seu atendimento agora? Pode responder com sim ou não.'];
export const TEXTO_NE_SEM_BENEFICIO = 'Entendi, obrigada por me responder! No momento o nosso atendimento é para quem recebe benefício do INSS, então não consigo seguir por aqui. Se isso mudar, é só me chamar, tá? Um abraço!';
export const TEXTO_NE_SEM_EMPRESTIMO = 'Entendi, obrigada por me contar! Por enquanto a nossa revisão é só de empréstimo pessoal nessas financeiras, então não consigo seguir agora. Se precisar, é só me chamar. Um abraço!';
export const TEXTO_PEDIU_HUMANO = 'Entendi! Vou adiantando o seu atendimento por aqui, tá bom? Assim fica tudo pronto pra você.';
/** Depois do "sim" às financeiras: a lista literal de documentos do dono (DOC_TEMPLATE, passado pelo chamador). */
export const textoPedirDocumentos = (docTemplate: string): string => `Combinado! Pra dar andamento eu preciso destes documentos:\n\n${docTemplate}`;

// ---------- leitura ----------
const RE_NEGA_ACEITE = /^(nao|n|nn|naum|nope|nao obrigad[oa]|agora nao|hoje nao|nao agora|nao quero|nao preciso|nao tenho interesse|nao me interessa|sem interesse)\b/;
/** Resposta ao "quer que eu retome o seu atendimento agora?": sim/quero/pode/ok…, não (inclui "agora não") ou dúvida. */
export function lerAceiteRetomada(textos: string[]): 'sim' | 'nao' | 'duvida' {
  const t = normIris((textos ?? []).join(' '));
  if (!t) return 'duvida';
  if (recusaClaraIris(textos) || RE_NEGA_ACEITE.test(t)) return 'nao';
  return lerAceiteProposta(textos);   // sim / não explícito / dúvida (a mesma régua da proposta de portabilidade)
}

/** CPF no texto do cliente: 11 dígitos (com ou sem pontuação). `digits` só se válido (checksum); `tentou` = mandou número
 *  que parece CPF (≥ 9 dígitos) mas não confere. */
export function lerCpfDoTexto(textos: string[]): { digits: string | null; tentou: boolean } {
  let tentou = false;
  for (const t of textos ?? []) {
    const s = String(t ?? '');
    const formatado = s.match(/\d{3}\D?\d{3}\D?\d{3}\D?\d{2}/g) ?? [];
    for (const f of formatado) { const d = somenteDigitos(f); if (cpfValido(d)) return { digits: d, tentou: true }; }
    const so = somenteDigitos(s);
    if (so.length === 11 && cpfValido(so)) return { digits: so, tentou: true };
    if (so.length >= 9) tentou = true;
  }
  return { digits: null, tentou };
}
const temPergunta = (textos: string[]): boolean => (textos ?? []).some((t) => String(t ?? '').includes('?'));

// ---------- a decisão do passo ----------
export interface EntradaQualif {
  textos: string[];
  audioSemTexto: boolean;
  /** o contato JÁ tem CPF válido gravado (contatos.cpf): a Iris não pergunta */
  cpfConhecido: boolean;
  tratamento: Tratamento;
}
export type AcaoQualif =
  | { tipo: 'silencio'; q: QualifRetomada }                                             // nada a dizer (sem resposta ainda)
  | { tipo: 'enviar'; q: QualifRetomada; bolhas: string[]; cpf?: string; notaInterna?: string }
  | { tipo: 'recusa'; q: QualifRetomada }                                               // não quero / sair / não insista: opt-out de sempre
  | { tipo: 'pedir_humano'; q: QualifRetomada; bolhas: string[] }                       // pediu uma pessoa: pronto_atendente + aviso
  | { tipo: 'nao_elegivel'; q: QualifRetomada; bolhas: string[]; motivo: 'sem_beneficio_inss' | 'sem_emprestimo_banco' }
  | { tipo: 'docs'; q: QualifRetomada; patch: Record<string, unknown> }                 // vai para coleta_docs (o index monta a lista)
  | { tipo: 'livre'; q: QualifRetomada };                                               // dúvida do cliente: o modelo responde (travas valem)

/** Decide o próximo passo. PURA: não lê banco, não envia nada. */
export function decidirQualif(qIn: QualifRetomada, e: EntradaQualif): AcaoQualif {
  const q: QualifRetomada = { ...qIn, bancos: [...qIn.bancos] };
  const respondeu = e.textos.length > 0 || e.audioSemTexto;
  if (!respondeu) return { tipo: 'silencio', q };
  const textos = e.audioSemTexto ? [] : e.textos;
  // negativa / "sair" / "não insista" para o fluxo em QUALQUER passo (a frase de recusa e a tentativa única são do index)
  if (pediuParaNaoInsistir(textos) || recusaClaraIris(textos)) return { tipo: 'recusa', q };
  // pediu uma pessoa: uma vez por sessão (pronto_atendente + aviso); depois disso o fluxo segue normal
  if (!q.pediu_humano && pediuHumano(textos)) { q.pediu_humano = true; return { tipo: 'pedir_humano', q, bolhas: [TEXTO_PEDIU_HUMANO] }; }
  const t = e.tratamento;
  const livre = (): AcaoQualif => {
    if (q.livres >= MAX_LIVRES) return { tipo: 'silencio', q };
    q.livres += 1; return { tipo: 'livre', q };
  };
  const proximo = (passo: PassoQualif): void => { q.passo = passo; q.reperguntas = 0; q.livres = 0; };
  const perguntaCpfOuBeneficio = (): AcaoQualif => {
    if (e.cpfConhecido) { q.cpf_do_cadastro = true; proximo('beneficio'); return { tipo: 'enviar', q, bolhas: textoPerguntaBeneficio(t, false) }; }
    proximo('cpf'); return { tipo: 'enviar', q, bolhas: textoPedirCpf() };
  };

  switch (q.passo) {
    case 'aceite': {
      const a = lerAceiteRetomada(textos);
      if (a === 'sim') return perguntaCpfOuBeneficio();
      if (a === 'nao') return { tipo: 'recusa', q };
      if (!e.audioSemTexto && temPergunta(textos)) return livre();   // dúvida de verdade: o modelo responde
      if (q.reperguntas < 1) { q.reperguntas += 1; return { tipo: 'enviar', q, bolhas: textoReperguntaAceite() }; }
      return livre();
    }
    case 'cpf': {
      if (e.cpfConhecido) { q.cpf_do_cadastro = true; proximo('beneficio'); return { tipo: 'enviar', q, bolhas: textoPerguntaBeneficio(t, false) }; }
      const { digits, tentou } = lerCpfDoTexto(textos);
      if (digits) { proximo('beneficio'); return { tipo: 'enviar', q, cpf: digits, bolhas: textoPerguntaBeneficio(t, true) }; }
      if (!tentou && temPergunta(textos)) return livre();   // dúvida sobre por que pede CPF: o modelo responde, sem gastar tentativa
      q.cpf_tentativas += 1;
      if (q.cpf_tentativas >= MAX_TENTATIVAS_CPF) {
        // 3 tentativas: segue sem o CPF, deixa a nota para a equipe conferir e NÃO tira a pessoa da aba da Iris
        q.cpf_pendente = true; proximo('beneficio');
        return { tipo: 'enviar', q, bolhas: ['Tudo bem, a gente confere o CPF depois.', ...textoPerguntaBeneficio(t, false).slice(1)],
          notaInterna: 'Iris — qualificação da retomada: o CPF não foi informado/validado em 3 tentativas. Conferir o CPF com o cliente. A conversa segue com a Iris.' };
      }
      return { tipo: 'enviar', q, bolhas: tentou ? textoCpfInvalido() : textoCpfSemNumero() };
    }
    case 'beneficio': {
      if (afirmaBeneficioProprio(textos, { simVale: true })) { q.beneficio = 'sim'; proximo('financeiras'); return { tipo: 'enviar', q, bolhas: textoPerguntaFinanceiras(t) }; }
      if (negaBeneficioProprio(textos) || declaraRegimeTrabalho(textos, { perguntaBeneficio: true })) {
        q.beneficio = 'nao'; return { tipo: 'nao_elegivel', q, bolhas: [TEXTO_NE_SEM_BENEFICIO], motivo: 'sem_beneficio_inss' };
      }
      if (!e.audioSemTexto && temPergunta(textos)) return livre();
      if (q.reperguntas < 1) { q.reperguntas += 1; return { tipo: 'enviar', q, bolhas: textoReperguntaBeneficio(t) }; }
      // duas respostas sem clareza (parente, áudio): não descarta por dúvida — segue e deixa a nota para a equipe
      q.beneficio = 'incerto'; proximo('financeiras');
      return { tipo: 'enviar', q, bolhas: textoPerguntaFinanceiras(t),
        notaInterna: 'Iris — qualificação da retomada: a resposta sobre o benefício do INSS não ficou clara (2 tentativas). Conferir com o cliente se ele mesmo recebe.' };
    }
    case 'financeiras': {
      const citadas = financeirasCitadas(textos);
      const sn = lerSimNaoJuros(textos, { bancoCitadoVale: true });
      if (sn === 'nao' && !citadas.length) { q.tem_emprestimo = 'nao'; return { tipo: 'nao_elegivel', q, bolhas: [TEXTO_NE_SEM_EMPRESTIMO], motivo: 'sem_emprestimo_banco' }; }
      if (sn === 'sim' || citadas.length) {
        q.tem_emprestimo = 'sim'; q.bancos = [...new Set([...q.bancos, ...citadas])];
        return irParaDocs(q);
      }
      if (!e.audioSemTexto && temPergunta(textos)) return livre();
      if (q.reperguntas < 1) { q.reperguntas += 1; return { tipo: 'enviar', q, bolhas: textoReperguntaFinanceiras(t) }; }
      q.tem_emprestimo = 'incerto';   // não descarta por dúvida: a equipe confere na documentação
      return irParaDocs(q);
    }
    default:
      return { tipo: 'silencio', q };
  }
}

function irParaDocs(q: QualifRetomada): AcaoQualif {
  q.passo = 'docs'; q.reperguntas = 0; q.livres = 0;
  return {
    tipo: 'docs', q,
    // o que a etapa coleta_docs de hoje espera de quem passou pela qualificação (financeiras_ok / pre_aprovada_enviada)
    patch: {
      financeiras_ok: true, emprestimo_nas_5: q.tem_emprestimo === 'sim' ? 'sim' : 'incerto',
      emprestimo_financeiras: q.bancos.length ? q.bancos.join(', ') : 'a confirmar', pre_aprovada_enviada: true, analise_ate: null,
      beneficiario: 'proprio', recebe_inss: q.beneficio === 'sim' ? 'sim' : q.beneficio === 'nao' ? 'nao' : 'a_confirmar',
    },
  };
}

// ---------- o "pronto para o atendente" ----------
export interface MarcaPronto { motivo: typeof MOTIVO_DOCS_COMPLETOS | typeof MOTIVO_PEDIU_HUMANO; dadosPatch: Record<string, unknown>; nota: string; titulo: string; corpo: string }
/** Marca (docs completos ou pediu uma pessoa): a sessão segue ativa; o atendente NÃO é escolhido nem a conversa reatribuída. */
export function marcaPronto(motivo: MarcaPronto['motivo'], nome: string, agoraIso: string): MarcaPronto {
  const docs = motivo === MOTIVO_DOCS_COMPLETOS;
  return {
    motivo,
    dadosPatch: { pronto_atendente: true, pronto_atendente_em: agoraIso, pronto_atendente_motivo: motivo },
    nota: docs
      ? 'Iris — documentação completa e analisada. Cliente pronto para o atendente (sem atendente definido pela Iris; a conversa não foi reatribuída). A Iris segue na conversa até alguém assumir.'
      : 'Iris — o cliente pediu para falar com uma pessoa durante a qualificação da retomada. Marcado como pronto para o atendente (sem atendente definido pela Iris; a conversa não foi reatribuída). A Iris segue na conversa até alguém assumir.',
    titulo: docs ? 'Lead pronto para atendimento' : 'Cliente pediu atendimento',
    corpo: `${nome || 'Cliente'} · ${docs ? 'enviou os documentos e está pronto para o atendente' : 'pediu para falar com uma pessoa na qualificação'}`,
  };
}

/** Linhas do sino (notificacoes) para os avisados — mesmo formato do follow-up da Iris (migração 20261101220000). */
export function linhasNotificacao(o: { organizacaoId: string; conversaId: string; titulo: string; corpo: string }): Array<Record<string, unknown>> {
  return AVISAR_PRONTO_USUARIOS.map((usuario_id) => ({
    organizacao_id: o.organizacaoId, usuario_id, tipo: 'iris_pronto_atendente', titulo: o.titulo, corpo: o.corpo,
    rota: `/whatsapp?conversa=${o.conversaId}`, ref_id: o.conversaId,
  }));
}

// deno-lint-ignore no-explicit-any
type AdminLike = any;
/** IO: grava o aviso no sino (um por conversa: o anterior não lido sai das não lidas). Nunca lança: o aviso é melhor esforço. */
export async function avisarProntoNoSino(admin: AdminLike, o: { organizacaoId: string; conversaId: string; titulo: string; corpo: string }): Promise<{ ok: boolean; erro?: string }> {
  try {
    await admin.from('notificacoes').update({ lida_em: new Date().toISOString() }).is('lida_em', null).eq('ref_id', o.conversaId).eq('tipo', 'iris_pronto_atendente');
    const { error } = await admin.from('notificacoes').insert(linhasNotificacao(o));
    return error ? { ok: false, erro: String(error.message ?? 'erro').slice(0, 160) } : { ok: true };
  } catch (e) { return { ok: false, erro: String((e as Error)?.message ?? 'erro').slice(0, 160) }; }
}

// ---------- entrada: a resposta à abertura vira a qualificação ----------
/** Etapas de onde a sessão de quem respondeu à abertura pode ser levada à qualificação (antes dos documentos). */
export const ETAPAS_ORIGEM_QUALIF = ['qualificacao_inss', 'juros_beneficio', 'retorno', 'conclusao'];
/** A linha de iris_carteira (migration 20261108120000: coluna `estado`) conta como "abertura enviada, aguardando resposta"?
 *  Só nos estados em que a abertura já foi agendada/enviada e o lead ainda não chegou aos documentos. (`status` legado ainda é lido por compatibilidade.) */
export const ESTADOS_CARTEIRA_AGUARDANDO = ['abertura_agendada', 'em_contato', 'qualificando'];
export function carteiraAguardandoResposta(linha: Record<string, unknown> | null | undefined): boolean {
  if (!linha || typeof linha !== 'object') return false;
  const st = String(linha.estado ?? linha.status ?? '').toLowerCase();
  return ESTADOS_CARTEIRA_AGUARDANDO.includes(st);
}
/** Alguma mensagem NOSSA no histórico é a abertura da Iris? (metadados.iris.tipo/abertura — contrato da frente iris-abertura) */
export function aberturaNoHistorico(saidas: Array<{ metadados?: Record<string, unknown> | null }>): boolean {
  return saidas.some((m) => {
    const md = (m.metadados ?? {}) as Record<string, unknown>;
    const ir = (md.iris && typeof md.iris === 'object' ? md.iris : {}) as Record<string, unknown>;
    return ir.tipo === 'abertura' || md.abertura === true || md.fluxo === 'iris_abertura' || md.iris_tipo === 'abertura'
      || (typeof md.lote === 'string' && md.lote.startsWith('iris_abertura'));   // contrato real da iris-abertura: metadados.lote = 'iris_abertura_AAAA-MM-DD'
  });
}
