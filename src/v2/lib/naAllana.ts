/* A IA PASSA PARA A ALLANA (dono 14/12: "eu só queria tirar tudo que tivesse envolvido a IA mesmo… ela vai ser
   configurada na parte da Allana, no sistema da Allana. Não no sistema deles"; as automações sem IA FICAM).
   Com o recurso 'allana' ligado (na Reviza e na prévia), estas telas SAEM do sistema: do menu, da busca ⌘K, do Início
   e das novidades; quem abrir o endereço cai na tela da Allana. Nada foi apagado: desligar o recurso traz tudo de volta.
   Ficam (não são IA): Mensagens agendadas, Sequências, Automação por palavras, Formulários, Disparos,
   Retomada automática, Lembrete de reunião, a régua de Cobranças e os avisos do sino. */
import { temRecurso } from '../data/config/recursos';

export function automacaoNaAllana(): boolean {
  return temRecurso('allana'); // Atenvo: sempre (a Iris da CAF está desligada de vez)
}

/** as telas que agora são da Allana */
const ROTAS = [
  /^\/ia(\/|$)/,                    // a tela antiga das IAs
  /^\/config\/iris(\/|$)/,          // Atendentes de IA
  /^\/config\/integracoes\/ia(\/|$)/, // a chave de IA da empresa
];

export function telaDaAllana(rota: string): boolean {
  return automacaoNaAllana() && ROTAS.some((r) => r.test(rota));
}
