// FICHA DO CLIENTE (02/11, dono): a Iris tem de entender a conversa INTEIRA antes de falar — o que o cliente já disse (bancos,
// e-mail), o que já mandou (fotos/documentos), de onde veio (anúncio, voltou do anúncio) e há quanto tempo conversa. Puro:
// recebe as mensagens e devolve linhas para o contexto do modelo. Quem carrega as mensagens é o index.
import { FINANCEIRAS_JUROS, financeirasCitadas } from './iris_juros.ts';

export interface MsgFicha { direcao: string; tipo: string; conteudo: string | null; criado_em: string }

const OUTROS_BANCOS: Array<[string, RegExp]> = [
  ['Itaú', /\bitau\b/], ['Bradesco', /\bbradesco\b/], ['Banco do Brasil', /\b(banco do brasil|bb)\b/], ['Santander', /\bsantander\b/],
  ['Caixa', /\bcaixa\b/], ['Pan', /\bbanco pan\b|\bpan\b/], ['Safra', /\bsafra\b/], ['Daycoval', /\bdaycoval\b/], ['C6', /\bc6\b/],
  ['Inter', /\bbanco inter\b|\binter\b/], ['Digio', /\bdigio\b/], ['Olé', /\bole\b/], ['Sicredi', /\bsicredi\b/], ['Banrisul', /\bbanrisul\b/],
];
const norm = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
const RE_EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;
const RE_ANUNCIO = /vi o an[uú]ncio|simular meu empr[eé]stimo|posso ter mais informa[cç][oõ]es|quero revisar meu empr[eé]stimo/i;
// Iris (04/11): detecta se ELA MESMA já ofereceu falar com atendente há pouco — qualquer variação de palavras,
// porque o modelo troca o texto a cada turno pra fugir do "nunca repete" literal (caso Simone Rangel: 4 ofertas em 90s).
const RE_OFERTA_ATENDENTE = /atendente[\s\S]{0,70}?(pedir|avisar|chamar|solicitar)|pessoa (da (nossa )?equipe|de carne e osso)[\s\S]{0,50}?(pedir|avisar)/i;
const JANELA_OFERTA_MS = 2 * 60 * 60 * 1000;

export interface Ficha {
  bancos: string[]; bancosOutros: string[]; email: string | null; imagens: number; documentos: number; audiosCliente: number;
  anuncios: number; primeiroContato: string | null; totalMsgs: number; diasConversando: number; ultimaImagemEm: string | null;
  ofertaAtendenteRecente: boolean;
}

export function montarFicha(msgs: MsgFicha[], agora = Date.now()): Ficha {
  const entradas = msgs.filter((m) => m.direcao === 'entrada');
  const textos = entradas.filter((m) => m.tipo === 'texto' && m.conteudo).map((m) => m.conteudo as string);
  const t = norm(textos.join(' | '));
  const bancos = financeirasCitadas(textos);
  const bancosOutros = OUTROS_BANCOS.filter(([, re]) => re.test(t)).map(([n]) => n);
  const email = textos.map((x) => x.match(RE_EMAIL)?.[0]).find(Boolean) ?? null;
  const imgs = entradas.filter((m) => m.tipo === 'imagem');
  const docs = entradas.filter((m) => m.tipo === 'documento');
  const primeiro = msgs.length ? msgs.map((m) => m.criado_em).sort()[0] : null;
  const ofertaAtendenteRecente = msgs.some((m) =>
    m.direcao === 'saida' && m.tipo === 'texto' && m.conteudo && RE_OFERTA_ATENDENTE.test(m.conteudo) &&
    (agora - Date.parse(m.criado_em)) < JANELA_OFERTA_MS
  );
  return {
    bancos, bancosOutros, email, imagens: imgs.length, documentos: docs.length,
    audiosCliente: entradas.filter((m) => m.tipo === 'audio').length,
    anuncios: textos.filter((x) => RE_ANUNCIO.test(x)).length,
    primeiroContato: primeiro, totalMsgs: msgs.length,
    diasConversando: primeiro ? Math.max(0, Math.floor((agora - Date.parse(primeiro)) / 86_400_000)) : 0,
    ultimaImagemEm: [...imgs, ...docs].map((m) => m.criado_em).sort().pop() ?? null,
    ofertaAtendenteRecente,
  };
}

/** Linhas para o contexto do modelo. Vazio quando não há nada útil. */
export function linhasFicha(f: Ficha, o: { fechado?: boolean } = {}): string[] {
  const L: string[] = [];
  L.push('FICHA DO CLIENTE (leia ANTES de responder; é a conversa INTEIRA, não só as últimas mensagens):');
  L.push(`- Conversa desde há ${f.diasConversando} dia(s), ${f.totalMsgs} mensagens no total.`);
  if (o.fechado) {
    L.push('- CLIENTE JÁ FECHADO (já contratou). A IDEIA É RESOLVER VOCÊ MESMA: o cliente tem de ENTENDER a situação e ficar tranquilo, SEM acionar a equipe (a equipe não pode perder tempo). Use SÓ o que o dono definiu (não invente prazo, valor nem etapa):');
    L.push('  • Dúvida sobre o PROCESSO ("como está", "vou receber agora", "falta muito", "tem novidade"): o processo está em andamento e segue dentro do prazo de seis a doze meses; assim que sair novidade a gente avisa.');
    L.push('  • Dúvida sobre a PORTABILIDADE: infelizmente não foi aceita pelo banco Digio, mas a gente entrou com o processo de ressarcimento de juros abusivos, aumento de margem e cancelamento dos cartões RMC e RCC; assim que a margem aumentar a gente pode analisar um empréstimo; o ressarcimento leva de seis a doze meses; para cancelar o processo há multa de mil e seiscentos reais (honorários do advogado).');
    L.push('  • Só cumprimentou, agradeceu ou mandou "ok": responda curto e caloroso com o status (processo na justiça, em andamento, a gente avisa).');
    L.push('  • Só se o cliente PEDIR para falar com uma atendente/pessoa: diga que passou o recado e que a atendente chama por aqui (sem dia nem hora). Se for um assunto realmente importante, que a Iris não resolve, ofereça a opção: se quiser falar com uma atendente, é só pedir. Isso é SEMPRE afirmação: NUNCA "posso pedir para uma atendente te chamar, tá bom?" (é pergunta) e NUNCA diga que a equipe vai chamar "depois da uma", "à tarde", "amanhã" nem qualquer dia/hora, mesmo que o cliente diga que vai sair ou estar ocupado: só acolha com carinho e diga que é só chamar quando quiser.');
    L.push('  • PROIBIDO com cliente fechado: pedir ou citar documentação (recebi, organizei, enviou), dizer que a equipe/colega vai chamar ou está analisando, prometer retorno, oferecer portabilidade ou revisão, e fazer pergunta (nem "tudo certo por aí?").');
    if (f.ofertaAtendenteRecente) L.push('  • Você JÁ ofereceu (com outras palavras) falar com uma atendente nesta conversa há pouco tempo: NÃO repita essa oferta de novo, nem reformulada. Se o cliente ainda não pediu, só acolha e siga sem mencionar a atendente; se ele pedir agora, confirme que já está anotado.');
    L.push('  • Responda com calma e carinho, em poucas frases, e termine com uma afirmação.');
  }
  if (f.anuncios >= 2) L.push(`- Voltou do anúncio ${f.anuncios} vezes (já conversou antes): NÃO trate como cliente novo; retome do ponto em que parou.`);
  else if (f.anuncios === 1) L.push('- Chegou pelo anúncio (1 contato).');
  if (o.fechado) return L;
  if (f.bancos.length || f.bancosOutros.length) {
    L.push(`- BANCOS que o cliente JÁ CITOU: ${[...f.bancos, ...f.bancosOutros].join(', ')}. NUNCA pergunte "em qual banco" de novo; use isso e siga para o próximo passo.`);
  } else L.push(`- Bancos: o cliente ainda não citou (a pergunta é sobre ${FINANCEIRAS_JUROS.join(', ')}).`);
  if (f.email) L.push(`- E-mail já informado: ${f.email} (NÃO peça de novo).`);
  if (f.imagens + f.documentos > 0) {
    L.push(`- Já ENVIOU ${f.imagens} foto(s) e ${f.documentos} documento(s) (última em ${f.ultimaImagemEm?.slice(0, 10)}). NÃO peça tudo de novo: confirme o que recebeu e peça só o que realmente falta.`);
  } else L.push('- Ainda não enviou nenhuma foto ou documento.');
  if (f.audiosCliente > 0) L.push(`- Mandou ${f.audiosCliente} áudio(s) ao longo da conversa; só os áudios NOVOS chegam anexados, os antigos aparecem como "(audio)" no histórico.`);
  return L;
}
