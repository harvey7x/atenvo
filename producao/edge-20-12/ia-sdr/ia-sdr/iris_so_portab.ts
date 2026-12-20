// SÓ PORTABILIDADE (03/11, dono): o cliente que responde que quer APENAS a portabilidade recebe, em ÁUDIO, a conversa para incluir a REVISÃO DE JUROS
// (áudio 1: compensa, valor em cerca de seis meses) e, se resistir ou tiver dúvida, o 2º gancho (áudio 2: margem + empréstimo + cancelar descontos).
// Textos APROVADOS pelo dono em 03/11 (copy literal). Puro: o index decide quando e envia.
const norm = (s: string): string => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9?\s]/g, ' ').replace(/\s+/g, ' ').trim();
const RE_SO = /\b(so|somente|apenas)\b(\s\w+){0,3}\sportabilidade\b|\bportabilidade\b(\s\w+){0,2}\s(so|somente|apenas|mesmo)\b|\bsomente a portabilidade\b/;
/** O cliente disse que quer SÓ a portabilidade? */
export function querSoPortabilidade(textos: string[]): boolean {
  const t = norm((textos ?? []).join(' '));
  return !!t && RE_SO.test(t) && !/\brevis/.test(t.replace(/\bsem revis\w*/g, ''));
}

const prim = (n: string): string => (n ?? '').trim().replace(/^./, (c) => c.toUpperCase());
export function falaSoPortabRevisao(primeiroNome: string): string {
  const n = prim(primeiroNome);
  return `Entendi${n ? `, ${n}` : ''}! A portabilidade é mesmo o caminho mais rápido. Mas queria te contar uma coisa que compensa muito: a revisão de juros abusivos. `
    + 'O valor que a gente consegue recuperar costuma sair em cerca de seis meses, e é um dinheiro bom, que pode te ajudar lá na frente, quando você precisar. '
    + 'Vale demais aproveitar. Posso incluir a revisão junto com a portabilidade?';
}
export function falaSoPortabMargem(primeiroNome: string): string {
  const n = prim(primeiroNome);
  return `E tem mais${n ? `, ${n}` : ''}! Com a revisão de juros e o cancelamento dos seus cartões, a sua margem aumenta. `
    + 'Com mais margem, você consegue fazer um empréstimo, até com a nossa financeira, em condições melhores. '
    + 'E é uma ótima oportunidade, porque a gente ainda pode tentar cancelar os descontos dos empréstimos pessoais, pra eles pararem de pesar no seu benefício. '
    + 'Quer que eu te explique como funciona?';
}
