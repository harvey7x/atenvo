// DOCUMENTOS UM DE CADA VEZ (dono 29/11): "o que tu acha da gente não mandar mais essa lista aí pro cliente? Eu acho que essa lista assusta muito
// o cliente. Então começar a pedir um de cada vez. Um RG, identidade… depois pedir o comprovante, assim vai indo… esperando o cliente mandar."
// E: "explica o porquê que tu precisa da documentação… pra gente fazer a portabilidade mais a revisão é necessária essa documentação… explica pra
// essas pessoas antes de só pedir." Vale para a Iris e o Henrique. Ordem: identidade (frente e verso) → comprovante → e-mail. PURO.

export type Genero = 'homem' | 'mulher' | 'ambiguo';
export type ItemDoc = 'identidade' | 'outro_lado' | 'comprovante' | 'email';

const cap = (s: string): string => (s ?? '').trim().replace(/^./, (c) => c.toUpperCase());
function trat(primeiroNome: string, genero: Genero): { voc: string } {
  const n = cap(primeiroNome);
  if (!n) return { voc: '' };
  return { voc: genero === 'mulher' ? `dona ${n}` : genero === 'homem' ? `seu ${n}` : n };
}
/** "obrigada" na boca da Iris/Helena, "obrigado" na do Henrique */
const obrigad = (agente: string | null | undefined): string => (agente === 'henrique' ? 'obrigado' : 'obrigada');

/** O 1º pedido, logo depois do aceite: POR QUE precisa da documentação + a identidade (só ela). */
export function pedidoDocsInicio(o: { primeiroNome: string; genero: Genero; motivo?: 'portab' | 'geral'; proximo?: ItemDoc | null }): string {
  const t = trat(o.primeiroNome, o.genero);
  const porque = o.motivo === 'geral'
    ? 'Pra gente seguir com o seu caso, é necessária uma documentação'
    : 'Pra gente fazer a portabilidade e a revisão dos seus empréstimos, é necessária uma documentação';
  const abre = `Perfeito${t.voc ? `, ${t.voc}` : ''}! `;
  // 29/11 (caso Claudemir: RG e comprovante de 30/10 já estavam aqui e o Henrique pediu a identidade de novo): começa pelo que FALTA
  if (o.proximo === null) return `${abre}A sua documentação já está aqui com a gente, então a nossa equipe já pode seguir com o seu caso.`;
  if (o.proximo && o.proximo !== 'identidade') {
    const ja = o.proximo === 'outro_lado' ? 'Uma foto da sua identidade já está aqui com a gente.'
      : o.proximo === 'email' ? 'A sua identidade e o comprovante de residência já estão aqui com a gente.' : 'A sua identidade já está aqui com a gente.';
    return `${abre}${porque}. ${ja} ${pedidoDoItem(o.proximo, {}).replace(/^Agora /, '').replace(/^./, (c) => c.toUpperCase())}`;
  }
  return `${abre}${porque}, e eu vou te pedir um documento de cada vez, bem simples. `
    + 'Vamos começar pelo mais fácil: me manda uma foto da sua identidade (RG ou CNH), a frente e o verso. Pode ser pelo celular mesmo.';
}

/** O próximo item que falta, na ordem do dono. null = nada falta. */
export function proximoItem(ck: { identidadeOk: boolean; umLadoChegou: boolean; comprovanteOk: boolean; emailOk: boolean }): ItemDoc | null {
  if (!ck.identidadeOk) return ck.umLadoChegou ? 'outro_lado' : 'identidade';
  if (!ck.comprovanteOk) return 'comprovante';
  if (!ck.emailOk) return 'email';
  return null;
}

/** O pedido do item (o texto aprovado pelo dono em 29/11). `recebeu` = abre com "Recebi, obrigada!" (acabou de chegar um documento). */
export function pedidoDoItem(item: ItemDoc, o: { agente?: string | null; recebeu?: boolean }): string {
  const abre = o.recebeu ? `Recebi, ${obrigad(o.agente)}! ` : '';
  switch (item) {
    case 'identidade': return `${abre}Me manda uma foto da sua identidade (RG ou CNH), a frente e o verso. Pode ser pelo celular mesmo.`;
    case 'outro_lado': return `${abre}Agora só falta a foto do outro lado da sua identidade.`;
    case 'comprovante': return `${abre}Agora me manda uma conta de luz, água, internet ou TV dos últimos 2 meses, no seu nome. Se estiver no nome de outra pessoa, me avisa que a gente faz uma declaração.`;
    case 'email': return `${o.recebeu ? 'Ótimo! ' : ''}Pra fechar essa parte, qual é o seu e-mail? Se não tiver, não tem problema: a gente cria um pra você.`;
  }
}

/** A regra para o modelo na coleta (entra no prompt da etapa): um item por vez, com as frases do dono. */
export const NOTA_DOCS_UM_A_UM = `DOCUMENTOS UM DE CADA VEZ (regra do dono 29/11 — a lista inteira assustava o cliente): NUNCA mande a lista de documentos nem
peça vários itens na mesma mensagem. Peça SÓ o PRÓXIMO item que falta no CHECKLIST, nesta ordem: 1) identidade (RG ou CNH, frente e verso; se veio só
um lado, só o outro lado) → 2) comprovante de residência → 3) e-mail. Use estas frases, trocando só o tratamento conforme a conversa:
- comprovante: "Agora me manda uma conta de luz, água, internet ou TV dos últimos 2 meses, no seu nome. Se estiver no nome de outra pessoa, me avisa que a gente faz uma declaração."
- e-mail: "Pra fechar essa parte, qual é o seu e-mail? Se não tiver, não tem problema: a gente cria um pra você."
Se o cliente mandar mais de um item de uma vez, aceite tudo e peça só o que ainda faltar. Se perguntar por que precisa: é a documentação necessária
para fazer a portabilidade e a revisão dos empréstimos dele.`;
