// fluxo_video.ts — MOTOR dos fluxos de MÍDIA + SIM/NÃO + nome + CPF. Determinístico, SEM IA.
// Puro (sem Deno/DB) — compartilhado com os testes vitest, igual ao fluxo.ts/fluxo_botoes.ts.
// Quem envia/persiste e executa o fecho é o bot-runner.
//
// SERVE HOJE DOIS FLUXOS — mesmo trilho, copy e mídia diferentes (o nome do arquivo é
// histórico: nasceu só para o vídeo):
//   * caf_video_juros_v1 — VSL de juros abusivos (VÍDEO na abertura); copy em DEFAULT_COPY_VIDEO.
//   * caf_emprestimo_v1  — campanha de empréstimo (IMAGEM na abertura); copy em fluxo_emprestimo.ts.
// Um motor só de propósito: correção de parser/trilho vale para os dois, sem gêmeo divergindo.
//
// FORMULÁRIO DO ANÚNCIO (09/10): entrada própria (EntradaVideo.formulario) = SIM + nome — ver
// passoFormulario. Só chega aqui no fluxo cujo perfil aceita formulário (hoje só o empréstimo).
//
// TRILHO: abertura (texto + MÍDIA com legenda) → pergunta SIM/NÃO → nome → CPF (com DV) →
// ack + FECHO IMEDIATO (Lead Qualificado + etiqueta + precisa_humano + alerta) — o bot encerra
// aí e os ATENDENTES continuam a conversa (a etapa 'resultado' diferida de 8 min foi removida a
// pedido do dono 2026-08-16). NÃO → recusa educada + etiqueta remarketing-bot; um SIM depois
// reentra em pede_nome.
//
// PERGUNTA DO BENEFÍCIO (dono 20/10, os DOIS fluxos): com copy.perguntar_beneficio === true, o CPF
// válido NÃO fecha mais — o robô pergunta POR ÚLTIMO se a pessoa recebe benefício do INSS (passo
// 'aguardando_beneficio') e o fecho acontece na RESPOSTA (ou em silêncio no timeout de 10 min, que o
// runner dispara por cron). A resposta é lida por beneficio.ts ('sim'|'nao'|'incerto'; áudio = 'audio')
// e o MODO do perfil decide (OpcoesVideo.modoBeneficio):
//   * 'ia_sempre' (EMPRÉSTIMO): qualquer resposta → fecho normal; a IA abre lendo a resposta crua.
//   * 'ia_sem_beneficio' (JUROS): 'sim' → fecho normal de hoje (sem IA); 'nao'/'incerto'/'audio' →
//     passo terminal 'sem_beneficio' e a IA (etapa juros_beneficio) pergunta do parente.
// Sem a flag: comportamento de antes, 100%. O ramo 'aguardando_beneficio' existe SEMPRE (independe da
// flag): desligar pela config nunca prende quem já está esperando a resposta.
//
// SEM guardrail (saidaSuja) DE PROPÓSITO: a copy é FIXA e aprovada pelo dono — e cita "tem
// direito de receber valores" na legenda do vídeo, que o saidaSuja barraria (afirma_direito).
// O guardrail existe para SAÍDA DE IA e para o fluxo de crédito; aqui não há texto gerado.
import { validarCpfDigits, mascararCpf, primeiroNome } from './fluxo.ts';
import { decidirTexto } from '../juros-iniciar-caso/regras.ts';
import { parseBeneficio, type ClasseBeneficio } from './beneficio.ts';

/** Um balão do fluxo: texto puro ou a mídia da abertura — vídeo ou imagem (o transporte baixa
 *  a URL pública sozinho, tanto na Cloud API quanto na Evolution). */
export type TelaVideo =
  /** `apresentacaoIris`: a bolha em que a Iris SE APRESENTA (abertura B em texto, 14/11) — o runner grava metadados.iris
   *  {tipo:'abertura', apresentacao:true} nela, como no áudio T80, para o ia-sdr não se apresentar de novo no 1º turno. */
  | { tipo: 'texto'; corpo: string; apresentacaoIris?: boolean }
  | { tipo: 'video'; url: string; caption: string }
  | { tipo: 'imagem'; url: string; caption: string }
  /** ABERTURA DA IRIS (dono 13/11): nota de voz GRAVADA da Iris (iris_textos.id). Quem baixa o arquivo e envia é o
   *  runner (iris_abertura.ts); o motor só diz "aqui entra o áudio". */
  | { tipo: 'iris_audio'; textoId: string }
  /** EXPLICAÇÃO EM ÁUDIO COM O NOME (abertura B do JUROS, 14/11): nota de voz GERADA na hora (iris-voz) a partir do `modelo`
   *  ({tratamento} = dona/seu, {primeiro_nome}); o runner gera, envia e, se a voz falhar, manda o MESMO texto escrito. `id` = Tnn
   *  que o ia-sdr lê em metadados.iris.texto_id. */
  | { tipo: 'iris_voz'; modelo: string; id: string };

export interface EntradaVideo {
  texto: string;
  ehAudio: boolean;
  /** FORMULÁRIO DO ANÚNCIO (09/10, inbound_tipo 'formulario'): o lead tocou no anúncio e preencheu
   *  nome/e-mail. Vale como SIM + nome (ver passoFormulario). `nome` vem do metadados.formulario
   *  gravado pelo webhook (null = ausente/inválido). Só o runner do fluxo que aceita formulário passa. */
  formulario?: { nome: string | null } | null;
  /** ms desde o formulário que este fluxo seguiu (dados.<prefixo>_formulario_em; null = nunca). Serve
   *  para não gastar tentativa com o "Sim"/"Olá!" que o lead manda colado no formulário. */
  msDesdeFormulario?: number | null;
  /** TIMEOUT da pergunta do benefício (20/10): o cron chamou o runner porque o lead mandou o CPF e não
   *  respondeu em TIMEOUT_BENEFICIO_MS. Não é mensagem do cliente: fecha em SILÊNCIO (sem balão). */
  timeoutBeneficio?: boolean;
  /** o texto é a TRANSCRIÇÃO de um áudio do cliente (só na conversa aberta pela Iris, 13/11): o nome falado pode vir
   *  cercado de fala ("pode sim, meu nome é Ana Paula Gomes") — ver extrairNomeDeFala. */
  deAudio?: boolean;
}

/** Quanto o robô espera a resposta do benefício antes de fechar sozinho (cron bot_beneficio_timeout). */
export const TIMEOUT_BENEFICIO_MS = 10 * 60_000;

/** O que o fecho faz depois da resposta do benefício — vem do PERFIL do fluxo (bot-runner PERFIS_MIDIA). */
export type ModoBeneficio = 'ia_sempre' | 'ia_sem_beneficio';
export interface OpcoesVideo {
  /** default 'ia_sempre' (EMPRÉSTIMO). 'ia_sem_beneficio' = JUROS (ver o topo do arquivo). */
  modoBeneficio?: ModoBeneficio;
  /** "bom dia"/"boa tarde"/"boa noite" do {saudacao}; ausente = pela hora de SP agora (saudacaoSP). */
  saudacao?: string;
}

/** Classe gravada da resposta ao benefício: a do leitor + 'audio' (sem transcrição) + 'sem_resposta' (timeout). */
export type ClasseRespostaBeneficio = ClasseBeneficio | 'audio' | 'sem_resposta';

/** Ruído colado no formulário (dados de 05/10–09/10): em 11 conversas o lead ainda digitou "Sim"
 *  8–20 s depois do formulário e em 7 o "Olá! Posso ter mais informações sobre isso?" do anúncio
 *  chegou 2–22 s DEPOIS dele. Sem o filtro, isso viraria "esse CPF parece incompleto" (ou o "Olá!…"
 *  seria aceito como NOME) e gastaria a tentativa. */
export const JANELA_RUIDO_FORMULARIO_MS = 90_000;
export const JANELA_SIM_POS_FORMULARIO_MS = 10 * 60_000;

/** Copy do fluxo — vem de bot_canal_config.mensagens.caf_video_juros_v1 (jsonb), com este
 *  default como rede de segurança (mesmo papel do DEFAULT_COPY do fluxo.ts). */
export interface CopyVideo {
  abertura: string[];          // balões de texto ANTES da mídia
  midia_tipo: 'video' | 'imagem';  // o que sai na abertura (default 'video')
  midia_url: string;           // URL pública do Storage (bucket bot-midia). Vazia = pula a mídia.
  midia_caption: string;       // legenda da mídia
  pergunta_analise: string[];  // logo após a mídia, no MESMO burst
  recusa: string;
  reprompt_sim_nao: string;
  pede_nome: string[];
  reprompt_nome: string;
  pede_cpf: string[];
  reprompt_cpf: string;
  /** 28/11 (dono: "se a pessoa erra o CPF, ela pergunta até conseguir… não pede humano: primeiro resolve o cliente"):
   *  2ª cobrança do nome e do CPF (alternam com as de sempre) e a resposta quando a pessoa manda o NOME no passo do CPF
   *  ({primeiro_nome} = o nome que acabou de chegar). */
  reprompt_nome_2: string;
  reprompt_cpf_2: string;
  nome_no_cpf: string;
  ack_cpf: string[];           // {primeiro_nome} — última fala do bot; o atendente continua
  audio_desvio: string;
  handoff_humano: string;
  /** LIGA a pergunta do benefício depois do CPF (20/10). Ausente/false = trilho de antes, 100%. Só o
   *  boolean true liga (string "true" não). Fica FORA dos defaults de propósito: liga pelo jsonb. */
  perguntar_beneficio?: boolean;
  pede_beneficio: string[];    // {primeiro_nome} — sai no lugar do ack_cpf quando a flag está ligada
  ack_beneficio_sim: string[]; // resposta 'sim' (fecho normal)
  ack_beneficio_nao: string[]; // 'nao'/'incerto'/áudio ("vai passar para um atendente" — quem fala é a IA)
  /** ABERTURA DA IRIS (dono 13/11): id do áudio gravado (iris_textos) que ABRE a conversa no lugar da mídia + da
   *  pergunta SIM/NÃO: áudio da Iris + o gancho em texto, e o próximo passo já é o NOME. Ausente/vazio = abertura de
   *  sempre, 100%. Liga pelo jsonb do canal; o runner só deixa a chave valer quando o áudio está PRONTO (aprovado,
   *  baixado, Iris ligada para o número) — senão a abertura sai como sempre saiu (nunca silêncio). */
  iris_abertura?: string | null;
  /** o gancho em TEXTO embaixo do áudio (texto do dono). Default: a ÚLTIMA bolha de pede_nome. */
  iris_gancho?: string[];
  /** ABERTURA B EM TEXTO (teste 50/50, dono 14/11): a 1ª bolha de `abertura` é onde a Iris se apresenta. Só o boolean true liga. */
  apresenta_iris?: boolean;
  /** ABERTURA B DO JUROS (dono 14/11): o NOME vem ANTES do SIM — a abertura (texto) já pede o nome; depois do nome sai a explicação em
   *  áudio + a pergunta de interesse; o "sim" pede o CPF. Só o boolean true liga. */
  nome_antes?: boolean;
  /** aceita só o primeiro nome no passo do nome (o nome completo vem dos documentos depois). Só vale com nome_antes. */
  aceita_primeiro_nome?: boolean;
  /** o áudio da explicação em PARTES (cada uma vira uma nota de voz de até 600 caracteres, o limite do iris-voz; modelo com {tratamento} e
   *  {primeiro_nome}) e a pergunta de interesse que sai logo depois, em texto */
  explicacao_voz?: string[];
  pergunta_interesse?: string[];
}

// COPY DO DONO — LITERAL, caractere por caractere (correção 2026-08-15). REGRA DURA: é
// PROIBIDO mesclar bolhas, reordenar, reescrever, encurtar ou "melhorar" qualquer texto.
// Uma ideia por bolha. Estrutura da abertura: TEXTO de boas-vindas → VÍDEO (caption curta)
// → pergunta → "Responda SIM ou NÃO" — exatamente 4 saídas, intervalo padrão entre elas.
export const DEFAULT_COPY_VIDEO: CopyVideo = {
  abertura: ['Olá! Seja bem-vindo(a) à CAF! 👋'],
  midia_tipo: 'video',
  midia_url: '',
  midia_caption: 'Assista esse video, leva apenas 30 segundos.',
  pergunta_analise: [
    'Gostaria de fazer *análise gratuita* pra descobrir se você paga juros abusivos e recuperar valores?',
    'Responda *SIM* ou *NÃO* 😊',
  ],
  recusa: 'Sem problema! 😊 Se mudar de ideia, é só mandar um *SIM* aqui a qualquer momento. A análise é gratuita e fica à sua disposição.',
  reprompt_sim_nao: 'Pode me responder com *SIM* ou *NÃO* pra eu seguir com a sua análise? 😊',
  pede_nome: [
    'Ótima decisão! 👏',
    'Para iniciarmos sua análise, me informe seu nome completo:',
  ],
  reprompt_nome: 'Pode me enviar seu *nome completo*? (nome e sobrenome) 🙂',
  // mensagem de segurança ENCURTADA a pedido do dono (2026-08-16, "fica muito longa no celular"):
  // corte puro da frase original — caiu "com total sigilo" e "A análise é 100% gratuita."
  pede_cpf: [
    'Poderia me informar seu *CPF*?',
    '🔒 Seus dados são usados somente para a consulta. *Nunca pedimos senhas, códigos ou qualquer pagamento.*',
  ],
  reprompt_cpf: 'Ops, esse CPF parece incompleto. Me envia de novo, por favor 😊',
  // 28/11 (dono: "pergunta até conseguir"; "o nome dela é Nilceia… atualize o nome")
  reprompt_nome_2: 'Me diz só o seu *nome e sobrenome*, por favor 🙂 (exemplo: Maria da Silva)',
  reprompt_cpf_2: 'O CPF tem 11 números, assim: 000.000.000-00. Confere e me manda de novo, por favor 😊',
  nome_no_cpf: 'Obrigada, {primeiro_nome}! Agora me manda só o seu *CPF* (os 11 números), por favor 😊',
  ack_cpf: [
    '✅ Recebido, {primeiro_nome}!',
    'Sua análise foi iniciada. Em alguns minutos retorno aqui com uma atualização.',
  ],
  // (a etapa 'resultado' diferida foi REMOVIDA a pedido do dono 2026-08-16 — depois do ack,
  // quem continua a conversa são os atendentes; a qualificação acontece na hora do CPF)
  audio_desvio: 'Recebi seu áudio! Pra agilizar sua análise, me manda por escrito, por favor 😊',
  handoff_humano: 'Sem problema! Um de nossos atendentes vai te ajudar com isso pessoalmente. 🙏',
  // PERGUNTA DO BENEFÍCIO (texto APROVADO pelo dono 20/10, literal). O '✅ Recebido' é o 1º balão do
  // ack_cpf, que agora abre a pergunta; o 2º balão do ack_cpf vira o ack do 'sim'.
  pede_beneficio: [
    '✅ Recebido, {primeiro_nome}!',
    'Você recebe algum benefício do INSS, como aposentadoria, pensão ou BPC?',
  ],
  ack_beneficio_sim: ['Sua análise foi iniciada. Em alguns minutos retorno aqui com uma atualização.'],
  ack_beneficio_nao: ['Em instantes um analista vai falar com você aqui mesmo.'],
};

/** Config parcial do jsonb → copy completa (chave ausente cai no `base`; formato dos fluxos
 *  existentes: cada etapa é uma chave, balões em array, {primeiro_nome} como placeholder).
 *  `base` troca o default por fluxo (vídeo × empréstimo) — o merge é o mesmo.
 *  pede_nome/ack_cpf viraram LISTA (2 balões, 2026-08-16): string antiga ainda é aceita e vira
 *  lista de 1 — deploy e jsonb nunca precisam trocar em sincronia perfeita.
 *  COMPAT: o jsonb VIVO do fluxo de vídeo tem video_url/video_caption (nomes antigos, de quando
 *  o motor só mandava vídeo). São aceitos como apelido de midia_url/midia_caption — produção não
 *  precisa de UPDATE nenhum para continuar funcionando.
 *  As chaves do benefício (pede_beneficio, ack_beneficio_sim/_nao) seguem a mesma regra: string vira
 *  lista de 1. */
export function montarCopyVideo(cfg: unknown, base: CopyVideo = DEFAULT_COPY_VIDEO): CopyVideo {
  const c = (cfg && typeof cfg === 'object' ? cfg : {}) as Record<string, unknown>;
  const preenchidas = Object.fromEntries(Object.entries(c).filter(([, v]) => v != null));
  const m = { ...base, ...preenchidas } as CopyVideo & { video_url?: string; video_caption?: string };
  // a chave NOVA ganha quando as duas vierem no mesmo jsonb (a legada nunca sobrescreve)
  if (typeof m.video_url === 'string') { if (!('midia_url' in preenchidas)) m.midia_url = m.video_url; delete m.video_url; }
  if (typeof m.video_caption === 'string') { if (!('midia_caption' in preenchidas)) m.midia_caption = m.video_caption; delete m.video_caption; }
  for (const k of ['pede_nome', 'ack_cpf', 'pede_beneficio', 'ack_beneficio_sim', 'ack_beneficio_nao', 'iris_gancho', 'pergunta_interesse', 'explicacao_voz'] as const) {
    if (typeof (m[k] as unknown) === 'string') m[k] = [m[k] as unknown as string];
  }
  // abertura da Iris: só uma STRING não vazia liga (número, boolean ou "  " = desligada, como se a chave não existisse)
  if (typeof (m.iris_abertura as unknown) !== 'string' || !(m.iris_abertura as string).trim()) delete m.iris_abertura;
  else m.iris_abertura = (m.iris_abertura as string).trim();
  return m;
}

/** Balões da ABERTURA DA IRIS: o áudio gravado + o gancho em texto. null = não configurada (abertura de sempre). */
export function telasAberturaIris(copy: CopyVideo): TelaVideo[] | null {
  const id = typeof copy.iris_abertura === 'string' ? copy.iris_abertura.trim() : '';
  if (!id) return null;
  const g = (Array.isArray(copy.iris_gancho) ? copy.iris_gancho : []).filter((s) => typeof s === 'string' && s.trim() !== '');
  const gancho = g.length ? g : (Array.isArray(copy.pede_nome) ? copy.pede_nome.slice(-1) : []);
  if (!gancho.length) return null;
  return [{ tipo: 'iris_audio', textoId: id }, ...gancho.map((corpo): TelaVideo => ({ tipo: 'texto', corpo }))];
}

// ---- SIM/NÃO (case/acento-insensitive) ----
// NÃO é checado ANTES do SIM ("não quero" contém "quero"). Fora das listas → null (reprompt);
// conservador de propósito: "não sei" não é recusa, é dúvida — re-pergunta em vez de descartar.
const norm = (s: string) => (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const SIM_TOKENS = new Set(['sim', 's', 'ss', 'si', 'quero', 'claro', 'pode', 'ok']);
const NAO_EXATAS = new Set(['nao', 'n', 'nao quero', 'agora nao']);

export function parseSimNao(texto: string): 'sim' | 'nao' | null {
  const bruto = texto ?? '';
  const t = norm(bruto).replace(/[!.?,;:()"'*]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t && !bruto.includes('👍')) return null;
  if (NAO_EXATAS.has(t)) return 'nao';
  // combinações só de palavras afirmativas ("sim quero", "pode sim", "ok claro") também valem
  const palavras = t ? t.split(' ') : [];
  if (palavras.length > 0 && palavras.every((p) => SIM_TOKENS.has(p))) return 'sim';
  if (bruto.includes('👍')) return 'sim';   // 👍 (com ou sem tom de pele — o emoji base sobrevive)
  // 07/10: metade das passagens pra humano no SIM/NÃO era um "sim" escrito de outro jeito ("Eu quero sim",
  // "Simm quero sim", "Sim...agibak", "Tenho interesse sim"). Fallback no leitor testado em 304 respostas
  // reais do JUROS (juros-iniciar-caso/regras.ts — 0 falso "sim" em "sim, mas não agora"/"ok obrigado").
  // SÓ promove a SIM; o NÃO continua só nas exatas (recusa encerra o fluxo — conservador).
  if (decidirTexto(bruto) === 'confirmou') return 'sim';
  return null;
}

/** SIM/NÃO do braço B (abertura em texto): o que o cliente diz depois de "Posso ver quanto você consegue? Responde SIM". Só roda quando o
 *  parseSimNao de sempre devolveu null. Conservador: frase de afirmação inteira (nada de "não tenho margem" → vai para o reprompt). */
const SIM_B = /^(pode ver|pode sim|pode ir|pode seguir|pode continuar|pode mandar|pode falar|quero ver|quero sim|quero saber|quero continuar|vamos|vamo|bora|bora ver|manda|mande|manda ver|tenho interesse|tenho sim|tenho|com certeza|aham|uhum|uhu|isso|isso sim|positivo|responde sim|sim responde|ver quanto|quero)$/;
const NAO_B = /^(nao obrigado|nao obrigada|obrigado nao|obrigada nao|nao tenho interesse|sem interesse|nao quero nao|nao quero obrigado|nao quero obrigada|nao precisa|nao preciso|nao me interessa|ja resolvi|ja resolvi isso|desisti|deixa pra la|nao quero mais|nao vou querer)$/;
const SIM_B_AFIRM = /^(sim|claro|com certeza|aham|uhum|bora|vamos|vamo|pode|quero)( [a-z]+){0,3}$/;
const SIM_B_INTERESSE = /^((sim|claro|quero) )?(tenho|tem) (muito )?(sim|interesse)( sim)?$/;
const SIM_B_BARRA = /\b(nao|mas|porem|quanto|como|porque|quando|onde|quem|custa|cobra|valor|duvida|pergunta|escrev\w*|escrito|texto|digit\w*|repet\w*|explic\w*|ouv\w*|escut\w*|audio|atendente|pessoa|humano|lig\w*|cancel\w*|parar|sair|golpe|robo|falar)\b/;
export function parseSimNaoB(texto: string): 'sim' | 'nao' | null {
  const t = norm(texto ?? '').replace(/[!.?,;:()"'*]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (NAO_B.test(t)) return 'nao';
  if (SIM_B.test(t)) return 'sim';
  // "sim tenho interesse", "tenho sim", "tem interesse": afirmação curta, sem "não/mas/pergunta"
  if ((SIM_B_AFIRM.test(t) || SIM_B_INTERESSE.test(t)) && !SIM_B_BARRA.test(t)) return 'sim';
  return null;
}

// ---- NOME: ≥2 palavras (com ≥2 letras cada), sem dígitos ----
// remove introduções comuns ("meu nome é", "me chamo", "aqui é") pra sobrar só o nome
export function limparNomeVideo(txt: string): string {
  return (txt ?? '').trim()
    .replace(/^\s*(meu\s+nome\s+(completo\s+)?(é|e|:)?|me\s+chamo|eu\s+me\s+chamo|eu\s+sou|aqui\s+(é|e)|nome\s*:?)\s+/i, '')
    .trim();
}
export function validarNomeVideo(txt: string): boolean {
  const t = limparNomeVideo(txt);
  if (!t || /\d/.test(t)) return false;
  const palavras = t.split(/\s+/).filter((p) => /\p{L}{2,}/u.test(p));
  if (palavras.length < 2) return false;
  // (auditoria 18/09) rejeita quando a 1ª palavra claramente NÃO é nome (a pessoa respondeu outra coisa:
  // "Sou aposentado", "Não recebo", "Nome ...") — antes virava primeiro-nome "Sou"/"Não".
  const STOP = new Set(['sou','nao','não','sim','nome','aposentado','aposentada','pensionista','recebo','tenho','quero','ok','oi','ola','olá','bom','boa','isso','claro']);
  if (STOP.has(palavras[0].toLowerCase())) return false;
  return true;
}

/** 28/11 (dono, caso "EU PRECISO DE INFORMAÇÕES"): além do validarNomeVideo, NENHUMA palavra pode ser fala corrente, verbo ou
 *  assunto — "Eu preciso de informações", "Preciso revisar meus empréstimos", "Queria ver se tenho algum", "Ja mandei toda
 *  documentação" e "Sandra fazem pra representante" viravam nome no cadastro. Partículas (de, da, dos…) passam; "?", "!" ou
 *  número nunca é nome. É o que decide o passo do NOME e o reconhecimento do nome mandado no passo do CPF. */
const NAO_NOME_EM_QUALQUER_POSICAO = new Set([
  'preciso', 'precisa', 'precisamos', 'quero', 'queria', 'queremos', 'gostaria', 'fiz', 'faz', 'fazem', 'fazer', 'fazendo', 'tem', 'tenho', 'temos',
  'sou', 'somos', 'recebo', 'recebe', 'recebi', 'mandei', 'mando', 'mandar', 'ver', 'vejo', 'ir', 'vou', 'pagar', 'pago', 'posso', 'pode', 'podem',
  'ter', 'revisar', 'revisao', 'emprestimo', 'emprestimos', 'imprestimo', 'imprestimos', 'informacao', 'informacoes', 'documentacao', 'documento',
  'documentos', 'representante', 'presencial', 'exames', 'exame', 'pensao', 'processo', 'endereco', 'aposentadoria', 'aposentado', 'aposentada',
  'beneficio', 'inss', 'bpc', 'loas', 'cpf', 'senha', 'analise', 'valor', 'valores', 'dinheiro', 'divida', 'dividas', 'juros', 'portabilidade',
  'consignado', 'banco', 'bancos', 'cartao', 'como', 'qual', 'quais', 'quanto', 'quando', 'onde', 'porque', 'que', 'meu', 'minha', 'meus', 'minhas',
  'seu', 'sua', 'seus', 'suas', 'voces', 'vcs', 'vc', 'voce', 'eu', 'nos', 'ele', 'ela', 'eles', 'elas', 'aqui', 'ali', 'oi', 'ola', 'bom', 'boa',
  'dia', 'tarde', 'noite', 'obrigado', 'obrigada', 'obg', 'ok', 'sim', 'nao', 'ja', 'ainda', 'so', 'tambem', 'mas', 'porem', 'com', 'sem', 'para',
  'pra', 'pelo', 'pela', 'no', 'na', 'nas', 'um', 'uma', 'uns', 'umas', 'os', 'as', 'esse', 'essa', 'isso', 'este', 'esta', 'isto', 'aquele',
  'aquela', 'aquilo', 'tudo', 'nada', 'algum', 'alguma', 'alguns', 'algumas', 'toda', 'todo', 'todas', 'todos', 'outro', 'outra', 'mais', 'menos',
  'muito', 'pouco', 'hoje', 'amanha', 'ontem', 'agora', 'depois', 'antes', 'sempre', 'nunca', 'desculpa', 'desculpe', 'favor', 'informar', 'saber',
  'falar', 'conversar', 'ligar', 'atendimento', 'atendente', 'cliente', 'contrato', 'contratos', 'empresa', 'trabalho', 'trabalha', 'trabalham',
  'clt', 'autonoma', 'autonomo', 'servidor', 'publico', 'bloqueada', 'bloqueado', 'golpe', 'extrato', 'extratos', 'margem', 'simular', 'simulacao',
  'anuncio', 'interesse', 'interessado', 'interessada', 'bem', 'tudo', 'certo', 'entendi', 'entao',
]);
const PARTICULAS_DE_NOME = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'del', 'della', 'von', 'van', 'y', 'la', 'le', 'san', 'santa']);
export function pareceNomeDeVerdade(txt: string): boolean {
  if (!validarNomeVideo(txt)) return false;
  const t = limparNomeVideo(txt);
  if (/[?!@/:0-9]/.test(t)) return false;
  const palavras = t.split(/\s+/).filter(Boolean);
  if (palavras.length > 7) return false;
  const nucleo = palavras.map((w) => norm1(w)).filter((w) => w && !PARTICULAS_DE_NOME.has(w));
  if (nucleo.length < 2) return false;
  return !nucleo.some((w) => NAO_NOME_EM_QUALQUER_POSICAO.has(w) || NAO_NOMES.has(w));
}

/** Só o PRIMEIRO nome ("Maria", "João", "Ana"): uma palavra de letras (2–20), que não seja saudação/pergunta/sim/não. Usado só quando a copy
 *  liga aceita_primeiro_nome (abertura B do JUROS). Número, "?" e fala longa continuam inválidos. */
export function validarPrimeiroNomeVideo(txt: string): boolean {
  const t = (txt ?? '').trim();
  if (!t || /[\d?@/]/.test(t) || t.split(/\s+/).length !== 1) return false;
  const w = t.replace(/[^\p{L}'-]/gu, '');
  if (w.length < 2 || w.length > 20 || w.length < t.length - 1) return false;
  return !NAO_NOMES.has(norm1(w));
}

/** Nome DITO em áudio. Com "meu nome é / me chamo / eu sou / aqui é" vale o que vem depois do ÚLTIMO desses, em
 *  trechos separados por vírgula/ponto: o 1º trecho, a não ser que o seguinte REPITA o 1º nome e seja mais completo
 *  ("o meu nome é José, José da Silva Santos" → José da Silva Santos; "…Maria Aparecida, Maria Aparecida dos Santos" →
 *  o completo; "José da Silva Santos, aposentado" → José da Silva Santos). Sem marcador, a fala inteira (o cliente só
 *  disse o nome). Sempre sem a pontuação do fim. Quem decide se PARECE nome é falaPareceNome. */
export function extrairNomeDeFala(txt: string): string {
  const t = (txt ?? '').trim().replace(/\s+/g, ' ');
  const marcador = /(?:meu\s+nome\s+(?:completo\s+)?(?:é|e)|me\s+chamo|eu\s+me\s+chamo|(?:eu\s+)?sou(?:\s+(?:a|o))?|aqui\s+(?:é|e)(?:\s+(?:a|o))?)\s*[:,]?\s+/giu;
  let fim = -1;
  for (const m of t.matchAll(marcador)) fim = (m.index ?? 0) + m[0].length;
  const limpa = (x: string) => x.replace(/[\s.,;:!?"'*]+$/u, '').replace(/^[\s.,;:!?"'*]+/u, '').trim();
  if (fim < 0) return limpa(t);
  const trechos = t.slice(fim).split(/[,;!?.]\s*/u).map(limpa).filter(Boolean);
  if (!trechos.length) return '';
  let nome = trechos[0];
  const primeira = norm(nome.split(' ')[0]);
  for (const outro of trechos.slice(1)) {
    if (norm(outro.split(' ')[0]) === primeira && outro.length > nome.length) nome = outro;
  }
  return nome;
}

/** Fala corrente que NÃO é nome (o cliente respondeu ao áudio com outra coisa). Só vale para a fala transcrita:
 *  o texto escrito segue a régua de sempre (validarNomeVideo). */
const FALA_CORRENTE = new Set([
  'e', 'ah', 'eh', 'ne', 'ai', 'oi', 'ola', 'bom', 'boa', 'dia', 'tarde', 'noite', 'pode', 'falar', 'fala', 'tudo', 'bem', 'quem', 'pois',
  'nao', 'sim', 'quero', 'claro', 'certo', 'isso', 'aqui', 'como', 'vai', 'vou', 'tenho', 'tem', 'senhora', 'senhor', 'filha', 'filho',
  'moca', 'moco', 'mesmo', 'eu', 'sou', 'aposentado', 'aposentada', 'pensionista', 'obrigado', 'obrigada', 'por', 'favor', 'voce', 'vc',
  'que', 'qual', 'quanto', 'onde', 'porque', 'entao', 'ta', 'ok', 'minha', 'meu', 'preciso', 'queria', 'gostaria', 'dinheiro', 'emprestimo',
]);
/** Palavras que NUNCA são o primeiro nome de alguém (respostas comuns a "poderia me informar o seu nome?"): a fala corrente + o resto. */
const NAO_NOMES = new Set([
  ...FALA_CORRENTE,
  'posso', 'estou', 'prefiro', 'com', 'depois', 'mais', 'ja', 'ele', 'ela', 'mae', 'pai', 'entendi', 'show', 'perfeito', 'otimo', 'legal',
  'beleza', 'blz', 'ocupada', 'ocupado', 'valeu', 'obg', 'vlw', 'robo', 'golpe', 'atendente', 'humano', 'pessoa', 'cliente', 'amigo', 'amiga',
  'okay', 'pensar', 'agora', 'hoje', 'amanha', 'la', 'de', 'da', 'do', 'para', 'pra', 'nada', 'algo', 'favor', 'nome', 'completo', 'primeiro',
  'sobrenome', 'esse', 'essa', 'este', 'esta', 'sim', 'nao', 'talvez', 'uai', 'hum', 'hm', 'kkk', 'kk', 'rs', 'bora', 'vamos', 'blza', 'tmj',
  'positivo', 'negativo', 'prazer', 'disponivel', 'ligar', 'ligue', 'chama', 'escreve', 'manda', 'fala', 'diz', 'vem', 'vai', 'foi', 'era',
]);
const norm1 = (w: string) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
/** O NOME que a pessoa DIGITOU em resposta ao pedido do nome (abertura B do JUROS): tira emoji, saudação no começo ("Bom dia, Maria"),
 *  "tudo bem?" no fim ("Maria, tudo bem?") e entende "meu nome é Maria", "me chamo Maria", "eu sou a Maria". */
export function extrairNomeDigitadoB(txt: string): string {
  let t = (txt ?? '').normalize('NFC').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^((oi+|ola|olá|opa|e ai|eai|bom dia|boa tarde|boa noite)[\s,.!;:-]*)+/iu, '');
  t = t.replace(/[\s,;.!-]*(tudo bem|td bem|tudo bom|obrigad[oa]|por favor|pf|pfv)[\s?!.]*$/iu, '');
  return extrairNomeDeFala(t);
}

export function falaPareceNome(nome: string): boolean {
  const palavras = (nome ?? '').trim().split(/\s+/).filter(Boolean);
  if (palavras.length < 2 || palavras.length > 7) return false;
  return !palavras.some((p) => FALA_CORRENTE.has(norm(p).replace(/[^a-z]/g, '')));
}

/** RECUSA CLARA na conversa aberta pela Iris (sem a pergunta SIM/NÃO não há onde dizer "não"): "não", "não quero",
 *  "não quero, obrigado", "não tenho interesse", "já resolvi", "desisti". Só a frase CURTA e fechada: "não quero digitar",
 *  "não quero atrapalhar, meu nome é…" e "já quero saber" NÃO são recusa. Sem dígito; nome nunca começa assim. */
export function ehRecusaClara(texto: string): boolean {
  if (parseSimNao(texto) === 'nao') return true;
  const t = norm(texto).replace(/[!.?,;:()"'*]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || /\d/.test(t) || t.length > 40) return false;
  const AGR = '( obrigad[oa])?( mais| agora)?';
  return new RegExp(`^nao (quero|preciso|tenho interesse|me interessa|vou querer)${AGR}$`).test(t)
    || new RegExp(`^ja resolvi${AGR}$`).test(t)
    || /^(nao obrigad[oa]|nao precisa|deixa pra la|desisti|sem interesse)( obrigad[oa])?$/.test(t);
}

// ---- CPF: extrai a PRIMEIRA sequência de 11 dígitos da mensagem (aceita pontuação, espaços e
//      texto em volta) e valida o dígito verificador (validarCpfDigits, o mesmo do fluxo.ts). ----
export function extrairCpfDeTexto(texto: string): { valido: boolean; digits: string; mascarado: string } {
  const t = texto ?? '';
  // 1) mensagem cujos dígitos TOTAIS já são 11 (cobre separador incomum, ex.: "529,982,247-25")
  const todos = t.replace(/\D/g, '');
  if (todos.length === 11) {
    const valido = validarCpfDigits(todos);
    return { valido, digits: todos, mascarado: valido ? mascararCpf(todos) : '—' };
  }
  // 2) primeira RUN de dígitos (tolerando ./espaço/-) que normalize para exatamente 11
  for (const run of t.match(/\d[\d .\/-]*\d|\d/g) ?? []) {
    const digits = run.replace(/\D/g, '');
    if (digits.length === 11) {
      const valido = validarCpfDigits(digits);
      return { valido, digits, mascarado: valido ? mascararCpf(digits) : '—' };
    }
  }
  return { valido: false, digits: '', mascarado: '—' };
}

/** Ações de efeito colateral que o bot-runner executa (o motor só decide). */
export interface AcoesVideo {
  /** JUROS B: a explicação em áudio sai neste passo (o runner grava dados.iris_explicacao_* e metadados.iris.explicou nas notas) */
  explicouEmAudio?: boolean;
  salvarNome?: string;                                     // bot_coletar_nome (respeita nome_fonte)
  salvarCpf?: { digits: string; mascarado: string };       // bot_registrar_cpf
  /** NÃO na pergunta: etiqueta remarketing-bot (contato+conversa) + estado concluído motivo recusou. */
  registrarRecusa?: boolean;
  /** SIM depois da recusa: limpa a conclusão anterior (reentrou no funil). */
  limparRecusa?: boolean;
  /** CPF válido: fecho imediato — opp → Lead Qualificado + etiqueta + precisa_humano + alerta.
   *  O bot encerra no ack; o atendente continua a conversa (sem etapa diferida). */
  concluirAnalise?: boolean;
  /** pausa o bot + conversas.precisa_humano com este motivo. 28/11: só o 4º áudio/mídia fora do trilho chega aqui — nome, CPF e
   *  SIM/NÃO nunca mais entregam ao humano (o robô resolve primeiro); 'cpf_invalido' fica no tipo por compatibilidade. */
  escalarHumano?: 'bot_nao_entendeu' | 'cpf_invalido';
  /** o passo andou pelo FORMULÁRIO do anúncio: o runner grava <prefixo>_formulario_em. */
  viaFormulario?: boolean;
  /** CPF válido com a pergunta do benefício ligada: o runner grava beneficio_perguntado_em (o relógio
   *  do timeout). Vem junto do salvarCpf e SEM concluirAnalise — o fecho espera a resposta. */
  perguntouBeneficio?: boolean;
  /** resposta (ou timeout) da pergunta do benefício: o runner grava beneficio_inss/beneficio_resposta
   *  e, no fecho, semeia a sessão da IA com ela. `resposta` = texto cru (≤300) ou null (áudio/timeout). */
  salvarBeneficio?: { classe: ClasseRespostaBeneficio; resposta: string | null };
  /** JUROS, não recebe/incerto/áudio: etiqueta + distribuição + IA na etapa juros_beneficio (pergunta do
   *  parente) — SEM Lead Qualificado, SEM concluido_em, SEM etapa 'concluido'. */
  encaminharIaBeneficio?: boolean;
}

export type ResultadoVideo =
  | { acao: 'enviar'; telas: TelaVideo[]; passoNovo: string; tentativas: number; desvios: number; acoes?: AcoesVideo }
  | { acao: 'nada'; motivo: string };

const T = (corpo: string): TelaVideo => ({ tipo: 'texto', corpo });

/** Balões da abertura: texto(s) opcionais + a MÍDIA (vídeo ou imagem, com a legenda) + pergunta
 *  SIM/NÃO no MESMO burst. Sem midia_url, a legenda sai como TEXTO na mesma posição — a saudação
 *  nunca some do funil por causa de um arquivo que não subiu. */
function telasAbertura(copy: CopyVideo): TelaVideo[] {
  const telas = [...telasBoasVindas(copy), ...copy.pergunta_analise.map(T)];
  // abertura B em texto: a 1ª bolha de `abertura` é a apresentação da Iris (marca para o runner gravar nos metadados)
  if (copy.apresenta_iris === true && copy.abertura.length > 0 && telas[0]?.tipo === 'texto') {
    telas[0] = { ...(telas[0] as { tipo: 'texto'; corpo: string }), apresentacaoIris: true };
  }
  return telas;
}

/** O braço do teste A/B da abertura para esta conversa: os 6 últimos dígitos hex do id (aleatórios no uuid v4) mod 100 < pct_b → 'B'.
 *  Estável por conversa (duas execuções ou um reinício escolhem o mesmo braço); pct 0 = tudo A, 100 = tudo B; inválido = 50. */
export function bracoDoTeste(conversaId: string, pctB: unknown): 'A' | 'B' {
  const pct = typeof pctB === 'number' && Number.isFinite(pctB) ? Math.max(0, Math.min(100, pctB)) : 50;
  const sorteio = (Number.parseInt(String(conversaId).replace(/-/g, '').slice(-6), 16) || 0) % 100;
  return sorteio < pct ? 'B' : 'A';
}

/** Saudação pela hora de São Paulo: bom dia (5h–11h59), boa tarde (12h–17h59), boa noite (resto). */
export function saudacaoSP(d: Date = new Date()): string {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'America/Sao_Paulo' }).format(d)) % 24;
  return h >= 5 && h < 12 ? 'bom dia' : h >= 12 && h < 18 ? 'boa tarde' : 'boa noite';
}
const comSaudacao = (s: string, saud: string) => s.replace(/\{saudacao\}/g, saud);
/** {primeiro_nome} no pedido do CPF: o nome acabou de ser dado (ainda não está em `dados`) */
const HONORIFICOS = new Set(['dona', 'seu', 'sr', 'sra', 'senhor', 'senhora', 'dr', 'dra', 'doutor', 'doutora', 'd', 'sr.', 'sra.', 'dr.', 'dra.']);
const PALAVRAS_DE_PERGUNTA = { has: (w: string) => NAO_NOMES.has(w) || ['quantos', 'a', 'o'].includes(w) };
/** O primeiro nome para "Muito prazer, {primeiro_nome}!": pula "Dona/Seu/Sr.", capitaliza ("JOSE DA SILVA" → "Jose") e devolve '' quando
 *  o texto parece pergunta/saudação (o pedido sai sem o nome em vez de "Muito prazer, Qual!"). */
export function primeiroNomeSeguro(nomeLimpo: string): string {
  const bruto = (nomeLimpo ?? '').trim();
  if (!bruto || bruto.includes('?') || /\d/.test(bruto)) return '';
  const palavras = bruto.split(/\s+/).filter(Boolean);
  const norm = (w: string) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z.]/g, '');
  if (PALAVRAS_DE_PERGUNTA.has(norm(palavras[0]))) return '';
  let i = 0;
  while (i < palavras.length - 1 && HONORIFICOS.has(norm(palavras[i]))) i++;
  const w = palavras[i].replace(/[^\p{L}'-]/gu, '');
  if (w.length < 2) return '';
  return w.charAt(0).toLocaleUpperCase('pt-BR') + w.slice(1).toLocaleLowerCase('pt-BR');
}
const interpNomeCpf = (copy: CopyVideo, nomeLimpo: string): TelaVideo[] => {
  const pn = primeiroNomeSeguro(nomeLimpo);
  // função no replace: um "$" no nome nunca vira padrão especial
  return copy.pede_cpf.map((s) => T(pn ? s.replace(/\{primeiro_nome\}/g, () => pn) : s.replace(/,?\s*\{primeiro_nome\}/g, '')));
};

/** A abertura SEM a pergunta SIM/NÃO: texto(s) de boas-vindas + a MÍDIA (no empréstimo = só a
 *  imagem com a legenda 'Olá! Seja bem-vindo(a) à CAF!'). Usada quando o FORMULÁRIO chega antes da
 *  abertura: a pergunta já foi respondida por ele. */
function telasBoasVindas(copy: CopyVideo): TelaVideo[] {
  const tipoMidia = copy.midia_tipo === 'imagem' ? 'imagem' : 'video';
  return [
    ...copy.abertura.map(T),
    ...(copy.midia_url
      ? [{ tipo: tipoMidia, url: copy.midia_url, caption: copy.midia_caption } as TelaVideo]
      : (copy.midia_caption ? [T(copy.midia_caption)] : [])),
  ];
}

/** FORMULÁRIO DO ANÚNCIO = SIM + nome (09/10, dono: "atenda essas pessoas normalmente").
 *  O formulário só existe porque o lead tocou no anúncio e QUIS participar — é a resposta à pergunta
 *  "Gostaria de fazer uma análise…", com o nome junto. Por isso ele faz exatamente o que o SIM faz e
 *  pula o pedido do nome quando o nome do formulário passa na MESMA régua do passo do nome
 *  (validarNomeVideo/limparNomeVideo). Copy: só balões que já existem, sem mesclar nem reescrever.
 *   - antes da abertura (sem passo): boas-vindas (a mídia com a legenda) + pede_cpf. A pergunta
 *     SIM/NÃO NÃO sai: perguntar "Responda SIM ou NÃO" e na sequência pedir o CPF seria contraditório.
 *   - aguardando_sim_nao: pede_cpf (nome válido) ou pede_nome (nome ausente/inválido = o SIM normal).
 *   - recusado: nada (o formulário pode ter chegado ATRASADO, antes do "não" — não reabre).
 *   - aguardando_nome: nome válido → pede_cpf; inválido → nada (não gasta tentativa).
 *   - aguardando_cpf / aguardando_beneficio / sem_beneficio / fim / aguardando_resultado / desconhecido:
 *     nada — o formulário não muda o que já andou, NUNCA conta como tentativa de CPF nem como resposta
 *     do benefício. */
function passoFormulario(
  passoAtual: string | null, form: { nome: string | null }, desvios: number, copy: CopyVideo,
): ResultadoVideo {
  const nomeBruto = (form.nome ?? '').trim();
  const nomeOk = validarNomeVideo(nomeBruto);
  const seguir = (antes: TelaVideo[], extra: AcoesVideo = {}): ResultadoVideo => nomeOk
    ? { acao: 'enviar', telas: [...antes, ...interpNomeCpf(copy, limparNomeVideo(nomeBruto))], passoNovo: 'aguardando_cpf', tentativas: 0, desvios,
        acoes: { ...extra, salvarNome: limparNomeVideo(nomeBruto), viaFormulario: true } }
    : { acao: 'enviar', telas: [...antes, ...copy.pede_nome.map(T)], passoNovo: 'aguardando_nome', tentativas: 0, desvios,
        acoes: { ...extra, viaFormulario: true } };

  if (!passoAtual || passoAtual === 'inicio') return seguir(telasBoasVindas(copy));
  if (passoAtual === 'aguardando_sim_nao') return seguir([]);
  // revisão 09/10: depois de um "não" o formulário NÃO reabre (pode ter chegado atrasado, antes do "não")
  if (passoAtual === 'recusado') return { acao: 'nada', motivo: 'formulario_apos_recusa' };
  if (passoAtual === 'aguardando_nome') {
    if (!nomeOk) return { acao: 'nada', motivo: 'formulario_sem_nome_valido' };
    return {
      acao: 'enviar', telas: interpNomeCpf(copy, limparNomeVideo(nomeBruto)), passoNovo: 'aguardando_cpf', tentativas: 0, desvios,
      acoes: { salvarNome: limparNomeVideo(nomeBruto), viaFormulario: true },
    };
  }
  return { acao: 'nada', motivo: `formulario_ignorado:${passoAtual}` };
}

/** Saudação curta ou o texto pronto do anúncio ("Olá! Posso ter mais informações sobre isso?"). */
function ehSaudacaoOuAnuncio(texto: string): boolean {
  const t = texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z? ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || /^\?+$/.test(t)) return true;
  if (/^(oi+|ola+|opa|bom dia|boa tarde|boa noite|oi bom dia|oi boa tarde|oi boa noite|ola bom dia|ola boa tarde|ola boa noite)\s*\??$/.test(t)) return true;
  return /^ola\s*posso (ter|saber) mais informac/.test(t) || /^ola\s*vi o anuncio/.test(t);
}

/** Texto que chegou colado no formulário e NÃO é resposta do passo (ver JANELA_RUIDO_FORMULARIO_MS).
 *  Dígito na mensagem = tentativa de CPF: nunca é ruído, o motor julga normalmente. */
function ruidoPosFormulario(passo: string, e: EntradaVideo): boolean {
  const ms = e.msDesdeFormulario;
  if (ms == null || !Number.isFinite(ms) || ms < 0 || e.ehAudio) return false;
  const t = e.texto ?? '';
  if (/\d/.test(t)) return false;
  const sim = parseSimNao(t) === 'sim' && ms <= JANELA_SIM_POS_FORMULARIO_MS;
  // CPF: só o "Sim" atrasado, saudação curta ou o texto pronto do anúncio logo depois do formulário.
  // Qualquer outra coisa (pergunta, "não tenho o CPF aqui"…) segue o caminho normal do passo.
  if (passo === 'aguardando_cpf') return sim || (ms <= JANELA_RUIDO_FORMULARIO_MS && ehSaudacaoOuAnuncio(t));
  // NOME: aqui o lead pode estar mandando o nome — só o "Sim" e a pergunta pronta do anúncio (nome
  // nunca tem '?'; o validarNomeVideo aceitaria "Olá! Posso ter mais informações sobre isso?")
  if (passo === 'aguardando_nome') return sim || (ms <= JANELA_RUIDO_FORMULARIO_MS && t.includes('?'));
  return false;
}

/** Resposta à pergunta do benefício (passo 'aguardando_beneficio'). Áudio NÃO é desvio aqui: vira
 *  classe 'audio' e quem escuta é a IA (no JUROS, 'audio' segue pra IA como o 'incerto'). Timeout =
 *  silêncio + fecho normal nos DOIS modos (sem semente: a IA do EMPRÉSTIMO abre como sempre abriu). */
function passoBeneficio(
  entrada: EntradaVideo, desvios: number, copy: CopyVideo, modo: ModoBeneficio, interp: (s: string) => string,
): ResultadoVideo {
  if (entrada.timeoutBeneficio) {
    return {
      acao: 'enviar', telas: [], passoNovo: 'fim', tentativas: 0, desvios,
      acoes: { concluirAnalise: true, salvarBeneficio: { classe: 'sem_resposta', resposta: null } },
    };
  }
  const classe: ClasseRespostaBeneficio = entrada.ehAudio ? 'audio' : parseBeneficio(entrada.texto);
  const resposta = entrada.ehAudio ? null : ((entrada.texto ?? '').trim().slice(0, 300) || null);
  const salvarBeneficio = { classe, resposta };
  // JUROS: só o 'sim' fecha como hoje; o resto vai pra IA perguntar do parente (passo terminal próprio,
  // NÃO 'fim': 'fim' + concluido_em mandaria o "Podemos iniciar seu caso?" do juros_iniciar_caso)
  if (modo === 'ia_sem_beneficio' && classe !== 'sim') {
    return {
      acao: 'enviar', telas: copy.ack_beneficio_nao.map((s) => T(interp(s))), passoNovo: 'sem_beneficio', tentativas: 0, desvios,
      acoes: { encaminharIaBeneficio: true, salvarBeneficio },
    };
  }
  const ack = classe === 'sim' ? copy.ack_beneficio_sim : copy.ack_beneficio_nao;
  return {
    acao: 'enviar', telas: ack.map((s) => T(interp(s))), passoNovo: 'fim', tentativas: 0, desvios,
    acoes: { concluirAnalise: true, salvarBeneficio },
  };
}

/** Motor puro. `tentativas` = contador do passo atual (zera ao trocar de passo); `desvios` =
 *  contador GLOBAL de áudio/mídia fora do trilho (2 → humano, em qualquer etapa ativa).
 *  `opcoes.modoBeneficio` = o que a resposta do benefício faz (perfil do fluxo; default 'ia_sempre'). */
export function proximoPassoVideo(
  passoAtual: string | null,
  entrada: EntradaVideo,
  tentativas: number,
  desvios: number,
  dados: Record<string, unknown> = {},
  copy: CopyVideo = DEFAULT_COPY_VIDEO,
  opcoes: OpcoesVideo = {},
): ResultadoVideo {
  const r = proximoPassoVideoBase(passoAtual, entrada, tentativas, desvios, dados, copy, opcoes);
  if (r.acao !== 'enviar') return r;
  // {saudacao} (bom dia/boa tarde/boa noite pela hora de SP) nas bolhas de texto — só mexe em quem tem o placeholder
  const textoDe = (t: TelaVideo) => t.tipo === 'texto' ? t.corpo : (t.tipo === 'iris_audio' || t.tipo === 'iris_voz') ? '' : t.caption;
  if (!r.telas.some((t) => textoDe(t).includes('{saudacao}'))) return r;
  const saud = opcoes.saudacao ?? saudacaoSP();
  return { ...r, telas: r.telas.map((t) => t.tipo === 'texto' ? { ...t, corpo: comSaudacao(t.corpo, saud) }
    : (t.tipo === 'iris_audio' || t.tipo === 'iris_voz') ? t : { ...t, caption: comSaudacao(t.caption, saud) }) };
}

function proximoPassoVideoBase(
  passoAtual: string | null,
  entrada: EntradaVideo,
  tentativas: number,
  desvios: number,
  dados: Record<string, unknown> = {},
  copy: CopyVideo = DEFAULT_COPY_VIDEO,
  opcoes: OpcoesVideo = {},
): ResultadoVideo {
  const primeiro = primeiroNome(String(dados.nome_completo ?? '')) || 'tudo bem';
  // replace com /g (não replaceAll): o tsc do repo mira ES2020 e este arquivo entra no escopo dele via os testes
  const interp = (s: string) => s.replace(/\{primeiro_nome\}/g, primeiro);
  // CPF válido (no passo do CPF — ou mandado no lugar do nome, 28/11): salva e segue (pergunta do benefício ou fecho)
  const cpfValidoSegue = (cpf: { digits: string; mascarado: string }): ResultadoVideo => {
    if (copy.perguntar_beneficio === true && copy.pede_beneficio.length > 0) {
      return {
        acao: 'enviar', telas: copy.pede_beneficio.map((s) => T(interp(s))), passoNovo: 'aguardando_beneficio', tentativas: 0, desvios,
        acoes: { salvarCpf: { digits: cpf.digits, mascarado: cpf.mascarado }, perguntouBeneficio: true },
      };
    }
    return {
      acao: 'enviar', telas: copy.ack_cpf.map((s) => T(interp(s))), passoNovo: 'fim', tentativas: 0, desvios,
      acoes: { salvarCpf: { digits: cpf.digits, mascarado: cpf.mascarado }, concluirAnalise: true },
    };
  };

  // FORMULÁRIO DO ANÚNCIO: trilho próprio (SIM + nome) — nunca passa pelos parsers de texto abaixo.
  if (entrada.formulario) return passoFormulario(passoAtual, entrada.formulario, desvios, copy);

  // TIMEOUT do benefício só vale no passo que espera a resposta (o lead pode ter andado nesse meio-tempo):
  // fora dele não é mensagem de ninguém — nunca abre, reprompta ou conta desvio.
  if (entrada.timeoutBeneficio && passoAtual !== 'aguardando_beneficio') return { acao: 'nada', motivo: 'timeout_beneficio_fora_do_passo' };

  // início: abertura completa (texto + vídeo + pergunta), qualquer que seja a 1ª mensagem.
  if (!passoAtual || passoAtual === 'inicio') {
    // ABERTURA DA IRIS (13/11): áudio da Iris + o gancho do nome, SEM imagem/vídeo e SEM a pergunta SIM/NÃO — o
    // cliente que chegou pelo anúncio já quer a análise; o passo seguinte é o NOME. Sem a chave: abertura de sempre.
    // ABERTURA B DO JUROS (nome antes do SIM): a abertura em texto JÁ pede o nome; o passo seguinte é o NOME
    if (copy.nome_antes === true && copy.abertura.length > 0) {
      const telas = copy.abertura.map((corpo, i): TelaVideo => i === 0 && copy.apresenta_iris === true ? { tipo: 'texto', corpo, apresentacaoIris: true } : T(corpo));
      return { acao: 'enviar', telas, passoNovo: 'aguardando_nome', tentativas: 0, desvios };
    }
    const iris = telasAberturaIris(copy);
    if (iris) return { acao: 'enviar', telas: iris, passoNovo: 'aguardando_nome', tentativas: 0, desvios };
    return { acao: 'enviar', telas: telasAbertura(copy), passoNovo: 'aguardando_sim_nao', tentativas: 0, desvios };
  }

  // fluxo já encerrado pelo worker; nada a fazer.
  if (passoAtual === 'fim') return { acao: 'nada', motivo: 'fluxo_encerrado' };

  // JUROS sem benefício: quem conversa agora é a IA (etapa juros_beneficio) ou o atendente — o robô
  // fica quieto até a RPC juros_beneficio_concluir levar o passo pra 'fim'.
  if (passoAtual === 'sem_beneficio') return { acao: 'nada', motivo: 'sem_beneficio' };

  // RESPOSTA DO BENEFÍCIO: antes do bloco de áudio (aqui áudio é resposta, não desvio) e SEM depender
  // da flag perguntar_beneficio — desligar pela config nunca prende quem já recebeu a pergunta.
  if (passoAtual === 'aguardando_beneficio') {
    return passoBeneficio(entrada, desvios, copy, opcoes.modoBeneficio ?? 'ia_sempre', interp);
  }

  // passo LEGADO (existia quando o 'resultado' diferido estava no ar): conversa antiga parada
  // aqui fica em silêncio — o atendente é quem continua.
  if (passoAtual === 'aguardando_resultado') return { acao: 'nada', motivo: 'aguardando_resultado' };

  // recusou antes: SÓ um SIM reengata (reentra em pede_nome); o resto fica em silêncio
  // (a recusa já foi respondida com "se mudar de ideia, mande um SIM").
  if (passoAtual === 'recusado') {
    if (!entrada.ehAudio && (parseSimNao(entrada.texto) === 'sim' || (copy.apresenta_iris === true && parseSimNaoB(entrada.texto) === 'sim'))) {
      // nome antes do SIM (JUROS B) e o nome já foi dado: o "sim" depois da recusa pede o CPF (não pergunta o nome de novo)
      if (copy.nome_antes === true) {
        return {
          acao: 'enviar', telas: interpNomeCpf(copy, String(dados.nome_completo ?? '')), passoNovo: 'aguardando_cpf', tentativas: 0, desvios,
          acoes: { limparRecusa: true },
        };
      }
      return {
        acao: 'enviar', telas: copy.pede_nome.map(T), passoNovo: 'aguardando_nome', tentativas: 0, desvios,
        acoes: { limparRecusa: true },
      };
    }
    return { acao: 'nada', motivo: 'recusado_aguardando_sim' };
  }

  // ÁUDIO/MÍDIA em qualquer etapa ativa: pede texto e conta o desvio; só do 4º em diante escala pra humano
  // (28/11, dono: "primeiro resolve o cliente, depois entrega para o humano" — antes era no 2º).
  if (entrada.ehAudio) {
    const n = desvios + 1;
    if (n >= 4) {
      return {
        acao: 'enviar', telas: [T(copy.handoff_humano)], passoNovo: passoAtual, tentativas, desvios: n,
        acoes: { escalarHumano: 'bot_nao_entendeu' },
      };
    }
    return { acao: 'enviar', telas: [T(copy.audio_desvio)], passoNovo: passoAtual, tentativas, desvios: n };
  }

  if (passoAtual === 'aguardando_sim_nao') {
    // abertura B em texto (copy.apresenta_iris): quem responde "Pode ver", "Responde sim" ou "Tenho interesse" é SIM; "Bom dia"/"Tudo bem?"
    // não é recusa nem erro — recebe a pergunta de novo e só o 3º engano vai para o atendente (a de sempre dá 2).
    const bracoB = copy.apresenta_iris === true;
    const r = parseSimNao(entrada.texto) ?? (bracoB ? (parseSimNaoB(entrada.texto) ?? (ehRecusaClara(entrada.texto) ? 'nao' : null)) : null);
    if (r === 'sim' && copy.nome_antes === true) {
      // JUROS B: o nome já foi dado e a explicação ouvida — o "sim" (interesse) pede o CPF. Mesmo que o nome não tenha sido gravado
      // (RPC falhou), vai ao CPF sem nome: pedir o nome de novo repetiria a explicação inteira.
      return { acao: 'enviar', telas: interpNomeCpf(copy, String(dados.nome_completo ?? '')), passoNovo: 'aguardando_cpf', tentativas: 0, desvios };
    }
    if (r === 'sim') return { acao: 'enviar', telas: copy.pede_nome.map(T), passoNovo: 'aguardando_nome', tentativas: 0, desvios };
    if (r === 'nao') {
      return {
        acao: 'enviar', telas: [T(copy.recusa)], passoNovo: 'recusado', tentativas: 0, desvios,
        acoes: { registrarRecusa: true },
      };
    }
    const n = tentativas + 1;
    if (n < 3) return { acao: 'enviar', telas: [T(copy.reprompt_sim_nao)], passoNovo: 'aguardando_sim_nao', tentativas: n, desvios };
    // 28/11 (dono: "primeiro resolve o cliente"): três respostas sem SIM/NÃO claro — quem veio pelo anúncio e segue escrevendo
    // tem interesse; o robô segue para o nome (ou para o CPF, no JUROS B) em vez de entregar ao humano
    if (copy.nome_antes === true) return { acao: 'enviar', telas: interpNomeCpf(copy, String(dados.nome_completo ?? '')), passoNovo: 'aguardando_cpf', tentativas: 0, desvios };
    return { acao: 'enviar', telas: copy.pede_nome.map(T), passoNovo: 'aguardando_nome', tentativas: 0, desvios };
  }

  if (passoAtual === 'aguardando_nome') {
    if (ruidoPosFormulario(passoAtual, entrada)) return { acao: 'nada', motivo: 'ruido_pos_formulario' };
    // ABERTURA DA IRIS (13/11): quem abriu pela Iris não passou pelo SIM/NÃO — o "não" dele chega aqui. Recusa com a
    // MESMA fala e a MESMA etiqueta do "NÃO" de sempre (e um "sim" depois reentra no pedido do nome), em vez de
    // gastar duas tentativas de nome e cair no atendente.
    if ((dados.iris_abertura_ok === true || copy.apresenta_iris === true) && ehRecusaClara(entrada.texto)) {
      return { acao: 'enviar', telas: [T(copy.recusa)], passoNovo: 'recusado', tentativas: 0, desvios, acoes: { registrarRecusa: true } };
    }
    const nome = entrada.deAudio ? extrairNomeDeFala(entrada.texto) : copy.nome_antes === true ? extrairNomeDigitadoB(entrada.texto) : entrada.texto.trim();
    // JUROS B (nome antes do SIM): aceita o primeiro nome sozinho ("Maria"); o nome completo vem dos documentos depois
    // 28/11: o nome tem que PARECER nome — frase, pergunta, assunto ou saudação não vira cadastro ("Eu preciso de informações" virou nome)
    let nomeOk = pareceNomeDeVerdade(nome) || (copy.nome_antes === true && copy.aceita_primeiro_nome === true && validarPrimeiroNomeVideo(nome));
    // abertura B do JUROS: "Qual o valor?", "Bom dia", "Oi tudo bem" não são nome (primeiroNomeSeguro devolve '' para pergunta/saudação)
    if (nomeOk && copy.nome_antes === true && !primeiroNomeSeguro(limparNomeVideo(nome))) nomeOk = false;
    if (nomeOk && (!entrada.deAudio || falaPareceNome(nome) || (copy.aceita_primeiro_nome === true && validarPrimeiroNomeVideo(nome)))) {
      const partesVoz = (Array.isArray(copy.explicacao_voz) ? copy.explicacao_voz : []).filter((x) => typeof x === 'string' && x.trim() !== '');
      if (copy.nome_antes === true && partesVoz.length > 0) {
        // explicação em ÁUDIO (1 ou 2 notas de voz) com o nome da pessoa + a pergunta de interesse em texto; o próximo passo é o interesse (SIM/NÃO)
        return {
          acao: 'enviar', passoNovo: 'aguardando_sim_nao', tentativas: 0, desvios, acoes: { salvarNome: limparNomeVideo(nome), explicouEmAudio: true },
          telas: [...partesVoz.map((modelo, i): TelaVideo => ({ tipo: 'iris_voz', modelo, id: i === 0 ? 'T87' : 'T88' })), ...(copy.pergunta_interesse ?? []).map(T)],
        };
      }
      return {
        acao: 'enviar', telas: interpNomeCpf(copy, limparNomeVideo(nome)), passoNovo: 'aguardando_cpf', tentativas: 0, desvios,
        acoes: { salvarNome: limparNomeVideo(nome) },
      };
    }
    // 28/11 (dono: "primeiro resolve o cliente, depois entrega para o humano"): quem mandou o CPF no lugar do nome já respondeu
    // o que importa — segue sem nome (os documentos trazem o nome depois)
    const cpfNoNome = entrada.ehAudio ? null : extrairCpfDeTexto(entrada.texto);
    if (cpfNoNome?.valido) return cpfValidoSegue(cpfNoNome);
    const n = tentativas + 1;
    // 1ª e 2ª falhas: pede de novo (duas formas, alternadas); da 3ª em diante segue para o CPF sem nome — NUNCA chama humano por isso
    // (no JUROS B, que aceita só o primeiro nome, a 2ª cobrança repete a de sempre — "nome e sobrenome" seria pedir mais do que o passo pede)
    const soPrimeiro = copy.nome_antes === true && copy.aceita_primeiro_nome === true;
    if (n < 3) return { acao: 'enviar', telas: [T(n === 1 || soPrimeiro ? copy.reprompt_nome : copy.reprompt_nome_2)], passoNovo: 'aguardando_nome', tentativas: n, desvios };
    return { acao: 'enviar', telas: copy.pede_cpf.map(T), passoNovo: 'aguardando_cpf', tentativas: 0, desvios };
  }

  if (passoAtual === 'aguardando_cpf') {
    const cpf = extrairCpfDeTexto(entrada.texto);
    // pergunta do benefício LIGADA (e com texto): o CPF é salvo, mas o FECHO espera a resposta (ver cpfValidoSegue)
    if (cpf.valido) return cpfValidoSegue(cpf);
    if (ruidoPosFormulario(passoAtual, entrada)) return { acao: 'nada', motivo: 'ruido_pos_formulario' };
    // 28/11 (dono, caso da Nilceia): a pessoa mandou o NOME no lugar do CPF → o nome vai para o cadastro e o CPF é pedido de novo,
    // já com o nome dela (a tentativa não conta: ela respondeu, só trocou o passo)
    if (pareceNomeDeVerdade(entrada.texto)) {
      const nomeLimpo = limparNomeVideo(entrada.texto);
      const pn = primeiroNomeSeguro(nomeLimpo) || 'tudo bem';
      return {
        acao: 'enviar', telas: [T(copy.nome_no_cpf.replace(/\{primeiro_nome\}/g, () => pn))], passoNovo: 'aguardando_cpf', tentativas, desvios,
        acoes: { salvarNome: nomeLimpo },
      };
    }
    // "não quero" no meio do passo é recusa (a mesma do SIM/NÃO), não CPF errado
    if (ehRecusaClara(entrada.texto)) {
      return { acao: 'enviar', telas: [T(copy.recusa)], passoNovo: 'recusado', tentativas: 0, desvios, acoes: { registrarRecusa: true } };
    }
    // o texto pronto do anúncio ou uma saudação no meio do passo (a pessoa tocou no anúncio de novo): não é tentativa de CPF e
    // não cala o robô — pede o CPF de novo, sem contar como erro
    if (!/\d/.test(entrada.texto ?? '') && ehSaudacaoOuAnuncio(entrada.texto)) {
      return { acao: 'enviar', telas: [T(copy.reprompt_cpf_2)], passoNovo: 'aguardando_cpf', tentativas, desvios };
    }
    // CPF errado: pergunta ATÉ CONSEGUIR (dono 28/11) — as duas cobranças se alternam; nunca chama humano por isso
    const n = tentativas + 1;
    return { acao: 'enviar', telas: [T(n % 2 === 1 ? copy.reprompt_cpf : copy.reprompt_cpf_2)], passoNovo: 'aguardando_cpf', tentativas: n, desvios };
  }

  return { acao: 'nada', motivo: `passo_desconhecido:${passoAtual}` };
}

