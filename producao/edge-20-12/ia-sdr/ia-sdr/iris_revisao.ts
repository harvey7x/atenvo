// REVISÃO DE JUROS (02/11, dono): quem demonstra interesse na revisão recebe a EXPLICAÇÃO de como funciona (em ÁUDIO), é perguntado se
// está de acordo e, aceitando, recebe a documentação básica que o juiz solicita (identidade, comprovante de residência, e-mail — quem
// não tem e-mail, a CAF cria). Puro: o index decide quando e envia.
const norm = (s: string): string => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
const RE_REVISAO = /\b(revis(ao|ar|ado|oes)( de)?( dos)? juros|quero (a )?revis\w*|revisar (o |meu |os |minha )?(emprestimo|juros|contrato)|juros abusivos?)\b/;
/** O cliente falou de REVISÃO DE JUROS (interesse), neste turno? */
export function interesseRevisao(textos: string[]): boolean {
  // (monitor 13/11, caso Everton) "Não revisão de juros" / "não quero revisão" é recusa, não interesse
  return (textos ?? []).some((t) => RE_REVISAO.test(norm(t)) && !/\bnao (quero |e |eh )?(a |de |nenhuma )?revis/.test(norm(t)));
}

export interface FalaRevisao { audio: string; gancho: string }
/** `curta` (14/11): quem já ouviu os 30% (T88 do robô) não os ouve de novo — a fala só perde as 2 últimas frases ("não paga nada" e os 30%). */
export function falaRevisao(o: { primeiroNome: string; genero: 'homem' | 'mulher' | 'ambiguo'; curta?: boolean }): FalaRevisao {
  const nome = o.primeiroNome.trim().replace(/^./, (c) => c.toUpperCase());
  const genero = nome ? o.genero : 'ambiguo';
  const voc = genero === 'mulher' ? `dona ${nome}` : genero === 'homem' ? `seu ${nome}` : '';
  const pron = genero === 'mulher' ? 'a senhora' : genero === 'homem' ? 'o senhor' : 'você';
  const Pron = pron.charAt(0).toUpperCase() + pron.slice(1);
  const audioCompleto = `Olha${voc ? `, ${voc}` : ''}, a revisão de juros funciona assim: o advogado da CAF entra com uma ação pedindo de volta o que foi cobrado a mais nos seus empréstimos pessoais, nos últimos dez anos. `
    + `E, com isso, a sua margem também aumenta. Pra começar, ${pron} não paga nada. Os honorários do advogado são trinta por cento do que for ressarcido, só no final, e saem do próprio valor.`;
  const audio = o.curta ? audioCompleto.replace(/ Pra começar,[\s\S]*$/, '') : audioCompleto;
  return { audio, gancho: `${Pron} está de acordo em seguir com a revisão${voc ? `, ${voc}` : ''}?` };
}

/** 14/11 (dono, bug do T14 no JUROS): quem ACEITOU a revisão ouve, em ÁUDIO, que a Iris vai mandar a listinha da documentação — e que é essa
 *  documentação que o juiz solicita para a CAF conseguir entrar com o processo. Substitui o T14 do empréstimo ("Que notícia boa… o valor… a
 *  contratação"), que não cabe na revisão. As palavras são as do dono ("listinha", "o juiz solicita", "entrar com o processo"). */
export function falaAceiteRevisao(o: { primeiroNome: string; genero: 'homem' | 'mulher' | 'ambiguo' }): string {
  const nome = o.primeiroNome.trim().replace(/^./, (c) => c.toUpperCase());
  const genero = nome ? o.genero : 'ambiguo';
  const voc = genero === 'mulher' ? `dona ${nome}` : genero === 'homem' ? `seu ${nome}` : '';
  return `Perfeito${voc ? `, ${voc}` : ''}! Agora eu vou te mandar aqui uma listinha com a documentação que é preciso. `
    + 'É essa documentação que o juiz solicita pra gente conseguir entrar com o processo. Pode mandar por aqui mesmo, tá?';
}

/** Depois do "sim": a lista da documentação básica (copy do dono) + o aviso do e-mail. */
export const AVISO_EMAIL_REVISAO = 'Se não tiver e-mail, não tem problema: a gente cria um pra você aqui.';

/** Apresentação da Iris (texto aprovado pelo dono em 02/11), em áudio: a abertura de quem responde à recuperação, ANTES da proposta. */
export function falaApresentacaoIris(primeiroNome: string): string {
  const n = (primeiroNome ?? '').trim().replace(/^./, (c) => c.toUpperCase());
  return `Oi${n ? `, ${n}` : ''}! Aqui é a Iris, atendente virtual da CAF. Fui criada pela CAF para ajudar os clientes e agilizar algumas coisas por aqui. `
    + 'Eu consigo ver a questão de empréstimo, portabilidade e revisão de juros abusivos, e agilizar o seu caso pra o seu dinheiro sair mais rápido ainda.';
}
