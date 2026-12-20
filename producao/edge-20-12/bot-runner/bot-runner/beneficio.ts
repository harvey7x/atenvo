// beneficio.ts — LEITOR da resposta à pergunta do benefício do INSS (robô, passo aguardando_beneficio).
// Puro (sem Deno/DB) — testado por vitest (src/data/botBeneficio.test.ts), como fluxo_video.ts.
//
// POR QUE UM LEITOR PRÓPRIO (20/10):
//  * o parseSimNao do robô não serve: "BPC", "Aposentadoria", "Pensão" não são sim/não — 43,7% das
//    respostas reais cairiam no reprompt "Responda SIM ou NÃO";
//  * as travas da IA (ia-sdr/travas.ts) dão SIM para "aposentado do estado", "pensionista militar" e
//    "auxílio bolsa família" (21 falsos SIM em 30 dias). E o bot-runner NÃO importa da ia-sdr: mexer
//    numa trava da IA não pode mudar o robô sem ninguém perceber.
// Calibrado nas respostas reais à MESMA pergunta (feita pela IA no EMPRÉSTIMO, 20/09–20/10; 1ª mensagem,
// 1.420 em texto): 'sim' 586 (99% confirmados pela IA), 'nao' 790 (98,5%), 'incerto' 44 (3,1%); Bolsa
// Família 30/30 e servidor/militar/estado 20/20 → 'nao'. As poucas "divergências" com a IA eram a
// rajada corrigindo a 1ª mensagem ("Pensão | Na vdd n recebo mais") ou a IA errando ("Sou clt" → sim).
//
// TRÊS saídas, conservador de propósito: 'sim' | 'nao' | 'incerto'. Quem DECIDE a elegibilidade é a
// IA, lendo a resposta crua; a classe só escolhe a fala do robô e, no JUROS, se a IA entra ('sim'
// segue o fecho de hoje, sem IA). Por isso: NUNCA 'sim' para o que não é INSS (Bolsa Família,
// servidor, militar, pensão alimentícia…) e, na dúvida, 'incerto' — a IA pergunta de novo.
//
// ORDEM (a primeira regra que bate decide):
//  1. NÃO-INSS (Bolsa Família, estado/prefeitura, militar/bombeiro, IPE/SIAPE/Iprev, regime próprio,
//     servidor/"público", Assembleia/Câmara, pensão alimentícia/divórcio/do ex, seguro-desemprego,
//     vale-gás) → 'nao' — antes de tudo: contém "auxílio"/"aposentada";
//  2. dúvida ("não sei", "não entendi", "talvez") → 'incerto' — antes da negação: "não sei" não é NÃO;
//  3. negação no começo ("não", "n", "ñ", "nenhum", "nem um", "nada", "ainda não", "não recebo",
//     "não sou aposentada") → 'nao'; EXCETO negação seguida de benefício PRÓPRIO noutro trecho
//     ("Não, sou pensionista", "Não sou aposentado mas recebo auxílio") → 'incerto' (a IA decide);
//  4. 'incerto' — o benefício pode ser de OUTRA pessoa ou de outro regime:
//     · parente citado ("minha mãe é aposentada", "meu filho recebe", "a pensão por morte é do meu
//       filho"). Só o parente FALECIDO não conta (21/10): "pensão por morte do meu marido", "do meu
//       falecido pai", "meu marido faleceu e recebo pensão" — aí a pensão é de quem fala;
//     · representação ("representante legal", "curadora", "tutora", "procuradora", "tenho a guarda");
//     · regime duvidoso: "federal", "governo", tribunal/TJ/TRT/Judiciário, previdência privada/
//       complementar, fundo de pensão, renda vitalícia (pode ser servidor; pode vir junto do INSS);
//  5. benefício ("aposentad*", "pensão", "pensionista", "BPC", "LOAS", "auxílio", "invalidez",
//     "encostado/afastado", "INSS"/"Benefício do INSS"/"2 benefícios" sozinhos) → 'sim';
//  6. CLT/carteira assinada/autônomo/MEI/"eu trabalho" → 'nao' ("Sim, sou CLT" → 'incerto');
//  7. afirmação simples ("sim", "recebo", "tenho") → 'sim' (com "?" → 'incerto');
//  8. o resto ("Ok", "Boa tarde", "Benefício" seco, "pecúlio do INSS") → 'incerto'.

export type ClasseBeneficio = 'sim' | 'nao' | 'incerto';

const semAcento = (s: string) => (s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const limpar = (s: string) => s.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

// saudação/apoio no começo da mensagem ("Oi, boa tarde. Não recebo") — repetida, some inteira
const SAUDACAO = /^(?:oi+e?|ola+|opa|bom dia|boa tarde|boa noite|ok+|okay|bah|tudo bem|td bem|blz|beleza)\b\s*/;

// 1) não é benefício do INSS (regime próprio, assistência, pensão de família)
const NAO_INSS = new RegExp([
  String.raw`\bbol[sc]a\b`, String.raw`\bbosa\b`,                     // bolsa família ("bosa"/"bolca familia")
  String.raw`\bauxilio (?:brasil|emergencial|gas)\b`,
  String.raw`\bpen[sc]+(?:ao|oes) (?:alimenticia|alimenticio|alimentacao|de alimentos)\b`, String.raw`\bdivorcio\b`,
  String.raw`\b(?:do|pelo|pela) estado\b`, String.raw`\bestadua(?:l|is)\b`,
  String.raw`\bprefeitura\b`, String.raw`\bmunicipa(?:l|is)\b`, String.raw`\b(?:do|pelo|pela) municipio\b`,
  String.raw`\bmilitar(?:es)?\b`, String.raw`\bexercito\b`, String.raw`\bmarinha\b`, String.raw`\baeronautica\b`,
  String.raw`\bbrigada\b`, String.raw`\bpolicia(?:l)?\b`,
  String.raw`\bbombeir[oa]s?\b(?! civi)`,                                  // bombeiro MILITAR (o "civil" é CLT → INSS)
  String.raw`\bsiape\b`, String.raw`\bipe\b`, String.raw`\bipergs\b`, String.raw`\bfaps\b`, String.raw`\brpps\b`,
  String.raw`\biprev\w*`, String.raw`\bipsemg\b`, String.raw`\bipasgo\b`, String.raw`\bfunpresp\b`, String.raw`\bregime proprio\b`,
  String.raw`\bservidor(?:a|as|es)?\b`, String.raw`\bpublic[oa]s?\b`,         // "funcionário público", "aposentada pública"
  String.raw`\bassembleia\b`, String.raw`\bcamara\b`,                         // Assembleia Legislativa, Câmara de Vereadores
  String.raw`\bex (?:marido|esposo|esposa|mulher|companheir[oa])\b`, String.raw`\bpen[sc]+(?:ao|oes) (?:d[oa] )?(?:meu |minha )?ex\b`,
  String.raw`\bseguro desemprego\b`, String.raw`\bvale gas\b`,
].join('|'));

// 2) dúvida / não entendeu a pergunta
const DUVIDA = /\bnao (?:sei|entendi|compreendi|lembro|tenho certeza|sabia|conheco|faco ideia)\b|\bnem sei\b|\bsei la\b|\btalvez\b|\bacho que\b|\bque beneficio\b|\bcomo assim\b/;

// 3) negação no COMEÇO (com apoio antes: "eu não", "a não", "infelizmente não", "ainda não")
const NEGACAO_INICIO = /^(?:(?:eu|a|ah|e|infelizmente|olha|ainda|por enquanto|no momento|ate agora|ate o momento)\s+)*(?:nao+|n|nn|nau|nada|nen[a-z]{0,2}um\w*|nem|nunca|negativo)\b/;
// mensagem curta que TERMINA em negação ("É óbvio que não", "Por enquanto não")
const NEGACAO_FIM = /\b(?:nao+|n)$/;

// 4) parente citado — o benefício pode ser de outra pessoa
const POSS = String.raw`(?:meu|minha|meus|minhas)`;
const PARENTE = String.raw`(?:mae|pai|pais|filh[oa]s?|marido|esposa|esposo|mulher|av[oa]s?|vo|irma[o]?s?|irmaos|tias?|tio|tios|sogr[oa]s?|net[oa]s?|genro|nora|cunhad[oa]s?|companheir[oa]|familia|parentes?|sobrinh[oa]s?|entead[oa]s?)`;
const TERCEIRO = new RegExp(String.raw`\b${POSS}\s+${PARENTE}\b|\bparentes?\b`);
// parente na posição de FALECIDO — a pensão por morte dele é de QUEM FALA ("pensão por morte do meu
// marido", "do meu falecido pai", "meu marido faleceu e recebo pensão"): esse trecho sai antes do teste
// do parente. Parente como DONO ou sujeito ("minha mãe recebe pensão por morte", "a pensão por morte é
// do meu filho", "meu filho recebe pensão por morte do pai") continua 'incerto'.
const PARENTE_FALECIDO = new RegExp([
  String.raw`\b(?:por|de) morte (?:d[oa]s?|de) ${POSS} ${PARENTE}\b`,
  String.raw`\b${POSS} (?:falecid[oa]s?|finad[oa]s?) ${PARENTE}\b`,
  String.raw`\b${POSS} ${PARENTE} (?:que )?(?:ja )?(?:faleceu|morreu|falecid[oa]s?|finad[oa]s?)\b`,
].join('|'), 'g');
// "Do meu marido eu recebo pensão por morte": parente na frente e quem recebe é quem fala — só vale
// com a pensão POR MORTE na frase ("Do meu filho eu recebo o BPC" é o BPC do filho: 'incerto')
const PARENTE_FALECIDO_FRENTE = new RegExp(String.raw`^(?:d[oa]|de) ${POSS} ${PARENTE} (?:eu )?(?:recebo|ganho|tenho)\b`);
const POR_MORTE = /\b(?:por|de) morte\b|\bpensao morte\b/;
// representação: quem fala cuida do benefício de OUTRA pessoa ("Sou representante legal do meu filho")
const REPRESENTACAO = /\brepresenta(?:nte|ntes|ndo|cao)\b|\bcurador[a]?\b|\bcuratela\b|\btutor[a]?\b|\btutela\b|\bprocurador[a]?\b|\bresponsavel legal\b|\bguarda (?:d[oa]s?|legal|judicial)\b|\btenho a guarda\b/;
// regime DUVIDOSO: pode ser servidor (federal, TJ, governo) ou vir JUNTO do INSS (previdência
// privada) — nunca 'sim' sozinho, nunca 'nao' pela palavra: a IA pergunta de novo
const REGIME_DUVIDOSO = /\bfedera(?:l|is)\b|\bgoverno\b|\btribuna(?:l|is)\b|\btj[a-z]{0,2}\b|\btrt\d*\b|\bjudiciario\b|\bprevidencia (?:privada|complementar)\b|\bfundo de pensao\b|\brenda vitalicia\b/;

// 5) benefício do INSS (próprio)
const BENEFICIO = /\bapo[sz]+ent\w*|\bpen[sc]+(?:ao|oes|i?onistas?)\b|\bbpc|\bbbc\b|\bloas?\b|\bauxilios?\b|\binvalidez\b|\bincapacidade\b|\bencostad[oa]\b|\bafastad[oa]\b|\bbeneficiari[oa]s?\b/;
// "INSS" / "Benefício do INSS" / "2 benefícios" sozinhos = sim ("Benefício" seco NÃO: pode ser eco da pergunta)
const SO_INSS = /^(?:sim |recebo |sou |tenho )?(?:(?:do |pelo |pela |no |o )?inss(?: sim)?|beneficios? (?:do |pelo |no )?inss|inss (?:\d+ |dois )?beneficios?|(?:\d+|dois|tres) beneficios?)$/;

// 6) regime de trabalho (CLT/autônomo) — não é benefício
const TRABALHO = /\bclt\b|\bcarteira\b|\bproprio negocio\b|\bnegocio proprio\b|\bpor conta propria\b|\bautonom[oa]s?\b|\bmei\b|\bassalariad[oa]\b|\bsalariad[oa]\b|\btrabalhador(?:a)?\b|\bregistrad[oa]\b|\bempregad[oa]\b|\bsalario\b|\beu trabalho\b|^trabalho\b|\btrabalho (?:de|com|registrad\w*|fichad\w*|por conta|como|numa?|na|no|em|fixo)\b/;

// 7) afirmação simples
const AFIRMA = /\bsim+\b|\brecebo\b|\b(?:tenho|ganho) (?:um |o |algum |\d+ )?beneficios?\b|^(?:s|ss|tenho|tenho sim|claro|claro que sim|isso|com certeza|positivo|afirmativo|exato|correto)$/;

/** Depois de uma negação, um trecho (separado por vírgula/ponto/"mas") que AFIRMA benefício próprio:
 *  "Não, sou pensionista" / "Não sou aposentado mas recebo auxílio" / "Não. Aposentada". Lista do que
 *  NÃO recebe ("Não recebo aposentadoria, pensão nem BPC") não conta. */
function afirmaNoTrecho(trecho: string): boolean {
  const s = trecho.replace(/^(?:(?:mas|porem|so|somente|apenas|ja|eu|e)\s+)+/, '');
  if (!s || /^(?:nao+|n|nem|nunca)\b/.test(s) || !BENEFICIO.test(s)) return false;
  if (/^(?:sou|recebo|tenho|ganho|estou|to|tou|fico|fiquei|me aposentei)\b/.test(s)) return true;
  return s.split(' ').length <= 3 && !/\b(?:nem|ou|e)\b/.test(s);
}

/** Classifica a resposta à pergunta "Você recebe algum benefício do INSS…?". Ver a ORDEM no topo. */
export function parseBeneficio(texto: string): ClasseBeneficio {
  const bruto = texto ?? '';
  // trechos: vírgula, ponto, barra, quebra de linha, " - " e "mas"/"porém" separam ideias
  const trechos = semAcento(bruto).split(/[,.;:!?|\n\/]+|\s+-\s+|\bmas\b|\bporem\b/).map(limpar);
  // tira a saudação do começo (pode ocupar trechos inteiros: "Oi, boa tarde. Não recebo")
  while (trechos.length) {
    let t0 = trechos[0];
    for (let antes = ''; antes !== t0;) { antes = t0; t0 = t0.replace(SAUDACAO, ''); }
    if (t0) { trechos[0] = t0; break; }
    trechos.shift();
  }
  const partes = trechos.filter(Boolean);
  const t = partes.join(' ');
  if (!t) return 'incerto';

  if (NAO_INSS.test(t)) return 'nao';
  if (DUVIDA.test(t)) return 'incerto';
  if (NEGACAO_INICIO.test(t)) return partes.slice(1).some(afirmaNoTrecho) ? 'incerto' : 'nao';
  if (t === 'no' || (NEGACAO_FIM.test(t) && t.split(' ').length <= 4)) return 'nao';
  if (REPRESENTACAO.test(t) || REGIME_DUVIDOSO.test(t)) return 'incerto';
  let semFalecido = t.replace(PARENTE_FALECIDO, ' ');
  if (POR_MORTE.test(t)) semFalecido = semFalecido.replace(PARENTE_FALECIDO_FRENTE, ' ');
  if (TERCEIRO.test(semFalecido)) return 'incerto';
  if (BENEFICIO.test(t) || SO_INSS.test(t)) return 'sim';
  if (TRABALHO.test(t)) return AFIRMA.test(t) ? 'incerto' : 'nao';
  if (AFIRMA.test(t)) return bruto.includes('?') ? 'incerto' : 'sim';
  return 'incerto';
}
