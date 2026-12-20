// IRIS — proposta de PORTABILIDADE no EMPRÉSTIMO (dono 02/11): "todo mundo que entra em contato com a gente está com a margem
// extrapolada, então a gente tem que fazer a portabilidade". Depois da análise, em vez do "pré-aprovada" a Iris diz que o
// empréstimo novo não foi aprovado por falta de margem, propõe a portabilidade (T74 — a referência de R$ 1.500 e 7 dias só
// nela, fixa), oferece também a revisão de juros + ressarcimento e o cancelamento do cartão RMC/RCC, e explica que por isso a
// lista de documentos é grande. PURO: o index decide quando e envia.
// Só com iris_config.portabilidade_proposta === true e o T74 liberado (rascunho só para número de teste); senão, como hoje.

import { pediuHumano } from './travas.ts';

/** Duas bolhas FIXAS (copiaFixa) que substituem [pré-aprovada, lista]. A lista de documentos NÃO vai junto: só depois do
 *  aceite ("o cliente aceitando, aí sim a gente pede a documentação" — dono 02/11). */
export function propostaPortabilidade(o: { primeiroNome: string; t74: string }): string[] {
  const nome = o.primeiroNome.trim();
  const t74 = o.t74.split(/\r?\n[ \t]*(?:-{3,}[ \t]*)?\r?\n+/).map((b) => b.trim()).filter(Boolean).join('\n\n');
  const b1 = `${nome ? `${nome}, terminei` : 'Terminei'} a sua análise. Hoje o seu benefício está sem margem livre, então um empréstimo novo não foi aprovado.\n\n`
    + `Mas tem um caminho pra você: a portabilidade.\n\n${t74}`;
  // fatos da casa (D06/D07) só os fixos: dez anos, "não paga nada pra começar", cancelamento + ressarcimento do RMC/RCC;
  // a revisão de juros é do empréstimo PESSOAL (nunca do consignado); nenhum percentual, valor ou prazo novo
  const b2 = `Além da portabilidade, a CAF também pode ajudar em mais duas coisas:\n\n`
    + `• Revisar os juros de um empréstimo pessoal: o advogado da CAF entra com uma ação pedindo de volta o que foi cobrado a mais nos últimos dez anos. E pra começar, você não paga nada.\n`
    + `• Cancelar o desconto do cartão consignado RMC ou RCC, e pedir o ressarcimento do que já foi descontado.\n\n`
    + `Pra seguir com isso o processo pede mais documentos do que um empréstimo comum. Você tem interesse em seguir? Se tiver, eu já te passo os documentos que preciso.`;
  return [b1, b2];
}

/** Depois do "sim": a lista literal do dono, com o motivo de pedir tanta coisa (uma bolha só, para caber com o T14). */
export function mensagemAceitePortabilidade(docTemplate: string): string {
  return `Combinado! Pra dar andamento eu preciso destes documentos:\n\n${docTemplate}`;
}

// (revisão 14/11) guardas das regras NOVAS de aceite: desconfiança/objeção ("por que tantos documentos?", golpe) e agendamento ("vamos fazer uma ligação
// amanhã", "vou pensar") NÃO são aceite — seguem como dúvida e quem responde é a Iris/o modelo.
const RE_DESCONFIA = /\b(por ?que|pra que|para que|golpe|seguro|seguranca|confiar|confianca|medo|desconfi\w*)\b/;
const RE_AGENDA = /\b(ligacao|ligar|liga|conversar|conversamos|falar|falamos|chamada|amanha|depois|segunda|terca|quarta|quinta|sexta|semana|filho|filha|esposa|marido|pensar|avisar|aviso)\b/;

// (monitor 21/11) adiamento da DECISÃO: "vou pesquisar", "vou dar uma pensada", "depois retorno", "qualquer coisa eu chamo"
// (monitor 27/11, caso Erli) "Mas eu vejo amanhã pode ser" + "Converso com vc amanhã" virou aceite pelo "pode ser" e a lista de documentos saiu:
//   ver/conversar/falar/resolver + amanhã/depois/dia da semana (nas duas ordens) também adia. "amanhã mando/envio" segue como aceite.
const RE_ADIA_DECISAO = /\b(vou|vo|quero|preciso|deixa eu|tenho que|tenho de|vou ter que) (pesquis\w+|pensar|dar uma (pensada|pesquisada|olhada|analisada)|analisar|ver direit\w+)\b|\bdepois (eu )?(te |lhe )?(retorno|volto|chamo|aviso|respondo|dou (um |o )?retorno)\b|\bqualquer coisa (eu )?(te |lhe )?(chamo|aviso|falo|retorno)\b|\b(eu )?(vejo|ver|olho|converso|falo|falar|conversar|resolvo|decido|respondo|retorno|falamos|conversamos|resolvemos|vemos|a gente (se )?(fala|conversa|ve))\b[^.!?]{0,15}\b(amanha|depois|mais tarde|segunda|terca|quarta|quinta|sexta|semana que vem|outro dia|outra hora)\b|\b(amanha|mais tarde|segunda|terca|quarta|quinta|sexta|semana que vem|outro dia|outra hora)\b[^.!?]{0,15}\b(eu )?(vejo|ver|olho|converso|falo|resolvo|decido|respondo|retorno|falamos|conversamos|resolvemos|vemos|a gente (se )?(fala|conversa|ve))\b/;

/** Resposta à proposta: aceitou, recusou ou ficou com dúvida (pergunta, áudio, assunto fora). Nunca chuta o aceite.
 *  14/11 (dono, caso Elisabete: "Gostaria de seguir com as portabilidades." lido como DÚVIDA e a documentação nunca foi pedida; varredura achou
 *  mais de 8 "sim" claros parados — "Vamos fazer as portabilidade por em quanto", "Vou querer a portabilidade", "Tenho", "Quando documentos
 *  preciso enviar"): o aceite natural em português é bem mais largo que "sim/quero/pode". Continua conservador no que importa: não, pergunta,
 *  "como funciona", "Ta", "amanhã falamos", "vou pensar" seguem como dúvida. */
export function lerAceiteProposta(textos: string[]): 'sim' | 'nao' | 'duvida' {
  let t = textos.join(' ').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9?\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return 'duvida';
  // "por em quanto" = "por enquanto" (a palavra "quanto" da frase NÃO é pergunta)
  t = t.replace(/\bpor em quanto\b/g, 'por enquanto');
  // (monitor 13/11, caso Everton) "Não" sozinho numa mensagem + "eu quero é um empréstimo" na outra: era lido como aceite pelo "quero"
  if (textos.some((x) => /^\s*(n[aã]o+|nao nao|n)\s*[.!]*\s*$/i.test(String(x ?? '').normalize('NFC')))) return 'nao';
  // (monitor 15/11, caso Catieli) "Sim" + "Mais não quero empréstimo CLT / já tenho eles / não posso pagar mais": mistura de aceite com dúvida sobre o
  // que seria feito — NÃO é recusa (a recusa silenciava a conversa por horas). Com um "sim" solto no lote, o "não quero ..." vai para o modelo explicar.
  const simSolto = textos.some((x) => /^\s*(sim+|si|s|ss+|siim+|sim sim|tenho sim|quero sim)\s*[.!]*\s*$/i.test(String(x ?? '')));
  // (monitor 24/11, caso Wagner) "Quero falar com uma pessoa" à proposta virou aceite pelo "quero" e a lista de documentos saiu
  // ("Combinado! Pra dar andamento...") no lugar de responder o pedido. Pedir uma pessoa/ligação não é aceite: segue como dúvida
  // (o modelo responde e o alerta pediu_humano acende como sempre). Um "Sim" solto no lote continua valendo como aceite.
  if (!simSolto && pediuHumano(textos)) return 'duvida';
  // (monitor 07/12 19:20, caso Susiâni) a proposta saiu pela fila "resposta atrasada" para quem é CLT; ela mandou "Sim" + "Sou CLT" + "meu salário tá muito
  // comprometido" e o "Sim" solto virou aceite: a pergunta do benefício E o início da documentação saíram juntos. Dizer no lote que é CLT / não recebe
  // do INSS não é aceite, nem com "Sim" solto: segue como dúvida (o modelo pergunta do benefício/familiar).
  if (/\bsou (clt|de carteira|carteira assinada|assalariad\w*)\b|\b(trabalho|sou|to|estou) (de |com )?carteira assinada\b|\bnao (recebo|tenho|ganho) (nada )?(do |pelo |no )?(inss|beneficio|aposentadoria|pensao)\b|\bnao sou (aposentad\w*|pensionista|beneficiari\w*)\b/.test(t)) return 'duvida';
  // (monitor 28/11, caso Tiago) "Podemos fazer uma chamada de vídeo" + "Mas eu não falei pra dar seguimento" virou aceite pelo "podemos" e a lista de
  // documentos saiu para quem acabou de dizer que NÃO autorizou. Negar que concordou ("não falei/disse/pedi/autorizei/confirmei…") não é aceite nem
  // recusa: segue como dúvida (o modelo responde e termina na pergunta do interesse). Um "Sim" solto no lote continua valendo como aceite.
  if (!simSolto && /\bnao (falei|disse|pedi|autorizei|confirmei|concordei|aceitei|mandei|respondi|decidi|afirmei)\b/.test(t)) return 'duvida';
  // (monitor 30/11 19:50, caso Eliane) "Meu nome não é Silvia, Eliane, e não quero encerrar a conversa" à pergunta "gostaria de continuar a nossa
  // conversa?" virou RECUSA pelo "não quero" — silêncio. Negar o FIM da conversa ("não quero encerrar/parar/desistir") não é recusa: vai para o modelo.
  if (/\bnao (quero|vou|pretendo|gostaria de|desejo) (encerrar|parar|desistir|terminar|finalizar|largar|sair)\b/.test(t)) return 'duvida';
  // (monitor 06/12 17:40, caso Lauren) "E a portabilidade de consignado não vou pagar ainda mais?" virou RECUSA pelo "não vou": a Iris respondeu a
  // dúvida, mas a sessão ENCERROU como "sem interesse" e o "Vou continuar" dela caiu no time. Medo de pagar/perder ("não vou pagar mais?",
  // "não vou ficar devendo", "não vou perder o benefício") é DÚVIDA: o modelo responde e termina na pergunta do interesse.
  if (/\bnao (vou|vamos|vai) (ter (que|de) |precisar |acabar |ficar )?(pagar|pagando|devendo|dever|perder|perdendo|gastar)\b/.test(t)) return 'duvida';
  // e o contrário: "quero encerrar" / "vou desistir" é recusa, não aceite pelo "quero"
  if (!simSolto && /\b(quero|vou|prefiro) (encerrar|desistir)\b/.test(t)) return 'nao';
  if (!simSolto && /\b(nao (quero|vou|preciso|me interessa|gostaria|pretendo)|sem interesse|nao tenho (nenhum )?interesse|deixa pra la|desisto|nao obrigad)/.test(t)) return 'nao';
  // (monitor 04/12 09:50, caso Claudete) "não resolve meu problema eu preciso de um empréstimo" + "eu já tenho adevogado cuidado desse desconto" + "obrigada"
  // ficou como DÚVIDA: o modelo até se despediu, mas a proposta seguiu PENDENTE (sem agenda) e a cobrança da proposta voltaria a insistir com quem
  // já disse que tem advogado. Dizer que não resolve o problema ou que já tem advogado/escritório cuidando é recusa (resposta com carinho, sem insistir).
  if (!simSolto && /\bnao resolve (o )?(meu|nosso) problema\b|\bja (tenho|temos|estou com|to com) (um |uma |o |a |outro |outra |uns |umas )?(a?d[ei]?vogad\w*|escritorio|empresa|profissional)\b/.test(t)) return 'nao';
  // (monitor 03/12 20:00, caso Regis) "Vamos deixar pra mais adiante muito obrigado pela atenção" virou aceite pelo "vamos" e a documentação saiu
  // 7 s depois do "compreendo perfeitamente". Deixar pra mais adiante / pra depois / pra outro dia / pra frente é recusa de agora (sem insistir).
  if (!simSolto && /\b(deixa|deixar|deixamos|fica|ficar|vamos deixar) (pra|para|por) (mais )?(adiante|frente|depois|tarde|outro (dia|momento)|outra (hora|ocasiao|oportunidade)|um outro momento|uma outra (hora|ocasiao|oportunidade))\b/.test(t)) return 'nao';
  // (monitor 06/12 17:40, caso Marina) "Oi vou deixar por enquanto" ficou como DÚVIDA: a proposta seguiu pendente (a cobrança voltaria a insistir) e cada
  // "tá bom / tá ok / obrigado" dela ganhou mais uma fala (5 em 6 min). "Vou deixar (assim/quieto) por enquanto" é recusa de agora, igual ao "deixar pra depois".
  if (!simSolto && /\b(vou|vo|vamos|prefiro|melhor|quero) deixar (isso |assim |quieto |como esta |do jeito que esta )?(por enquanto|por ora|por hora|assim|quieto|como esta|do jeito que esta)\b|\bdeixa (isso |assim |quieto )?(por enquanto|por ora|por hora)\b/.test(t)) return 'nao';
  // (monitor 08/12 16:10, caso Aldaiza) "achei que vcs fazia empréstimo para negativado" + "Mas então deicha quieto" + "Se eu resolver te chamo" ficou como
  // DÚVIDA: a Iris insistiu ("Podemos continuar?") e 30 min depois saiu a cobrança da proposta. "Deixa quieto" (com ou sem "por enquanto", e o "deicha") é recusa.
  if (!simSolto && /\b(deixa|deicha|dexa|deixe|deixar) (isso |assim )?quiet[oa]\b/.test(t)) return 'nao';
  // perguntar QUAIS/QUANDO documentos mandar é querer seguir: a lista de documentos responde e avança (sem "não": "não tenho os documentos pra enviar")
  if (!/\bnao\b/.test(t) && !RE_DESCONFIA.test(t) && !RE_AGENDA.test(t) && (/\b(que|quais|qual|quando|onde|como)( os| as| a| o)? (documentos?|documentacao)\b/.test(t)
      || /\bdocumentos?\b.{0,25}\b(enviar|mandar|levar|preciso)\b/.test(t) || /\b(preciso|tenho que|devo|posso) (enviar|mandar)\b/.test(t))) return 'sim';
  // (monitor 04/12 13:00, Henrique, caso Luana) "Pode me explicar melhor" virou aceite pelo "pode" (só "explica" era dúvida) e a lista de documentos
  // saiu no lugar da explicação. Pedir explicação em qualquer forma (explicar, explicação, entender melhor) é dúvida.
  if (t.includes('?') || /\b(como|quanto|qual|quais|por que|porque|o que|quando|onde|quem|explic\w*|entender (melhor|direito)|nao entendi)\b/.test(t)) return 'duvida';
  // (monitor 21/11, caso Laércio) "Ok.vou pesquisa depois retorno" + "Obrigado pela atenção": o "ok" era lido como aceite e a lista de documentos
  // saiu para quem só ADIOU a decisão (vai pesquisar/pensar e volta depois). Adiar a decisão segue como dúvida, mesmo com "ok/combinado/pode ser"
  // na frase. Um "Sim" solto no lote continua valendo como aceite; "sim, depois eu mando os documentos" não é pego (não fala em pensar/retornar).
  if (!simSolto && RE_ADIA_DECISAO.test(t)) return 'duvida';
  // (monitor 29/11 15:10, caso José Vanderlei) "Vou esperar um pouco, quero tirar mais informações sobre vcs" virou aceite pelo "quero" e a
  // documentação saiu. Esperar / querer mais informações antes de decidir é dúvida (o modelo responde). Um "Sim" solto no lote segue aceite.
  if (!simSolto && /\b(vou|vo|quero|prefiro|melhor) (esperar|aguardar)\b|\b(quero|queria|preciso|gostaria de) (tirar|ter|saber|obter|pegar|receber|entender) (mais |melhor )?(informac\w*|duvidas?|detalhes)\b/.test(t)) return 'duvida';
  // (monitor 28/11 15:25, caso Patrícia) "Agora tô no serviço mas depois te chamo" → a Iris perguntou "de manhã ou de tarde?" → "Pode ser segunda detarde"
  // virou aceite pelo "pode ser" e a lista de documentos saiu. "Pode ser" + dia/período é resposta de QUANDO voltar a falar, não aceite da proposta:
  // segue como dúvida. "pode ser, amanhã mando os documentos" continua aceite (fala em mandar/documento).
  if (!simSolto && !/\b(mando|envio|mandar|enviar|documentos?|documentacao)\b/.test(t)
      && /\bpode ser\b[^.!?]{0,12}\b(amanha|segunda|terca|quarta|quinta|sexta|sabado|semana que vem|de manha|pela manha|de tarde|detarde|a tarde|a noite|de noite|mais tarde|outro dia|outra hora)\b/.test(t)) return 'duvida';
  // (monitor 03/12, Henrique, caso Zeno) "No momento nao" → "te chamo amanhã de manhã ou de tarde?" → "Amanhã pode ser" virou aceite (dia ANTES do "pode ser")
  if (!simSolto && !/\b(mando|envio|mandar|enviar|documentos?|documentacao)\b/.test(t)
      && /\b(amanha|segunda|terca|quarta|quinta|sexta|sabado|semana que vem|de manha|pela manha|de tarde|detarde|a tarde|a noite|de noite|mais tarde|outro dia|outra hora)\b[^.!?]{0,12}\bpode ser\b/.test(t)) return 'duvida';
  // (monitor 02/12 09:40, Henrique na limpa) "A menina consultou... por enquanto não tenho nada disponível" + "...não tenho nada ok" + "Nem portabilidade
  // nem refim porque tem poucas pagas" virou aceite pelo "ok" e a documentação saiu. Dizer que NÃO TEM NADA disponível não é aceite: segue como dúvida.
  if (!simSolto && /\b(nao (tenho|tem|ha) nada|nada disponivel|nem (a )?portabilidade)\b/.test(t)) return 'duvida';
  // (monitor 05/12 08:10, caso Silvia) "Mas só Facta, Banrisul não pode portabilidade" (objeção) virou aceite pelo "pode" e a documentação saiu.
  // "não pode / não dá / não serve / não tem como / não consigo" é objeção ou dúvida, nunca aceite: segue para o modelo responder. "Sim" solto segue aceite.
  if (!simSolto && /\bnao (pode|podem|da|serve|tem como|consigo|consegue|e possivel|aceita|aceitam|faz|fazem)\b/.test(t)) return 'duvida';
  // (monitor 04/12 13:00, Henrique, caso Nilma) "Podes" e "Continua por favor" à proposta ficaram como DÚVIDA: o modelo reperguntou "gostaria que a
  // gente continuasse?" duas vezes seguidas para quem já disse sim duas vezes. "podes", "continua/continue", "prossiga/prossegue" são aceite.
  if (/\b(sim|tenho interesse|tenho sim|quero|quero sim|pode|podes|pode ser|podemos|vamos|bora|aceito|topo|combinado|fechado|ok|beleza|claro|com certeza|manda|envio|mando|continua|continue|continuem|prossiga|prossegue)\b/.test(t)) return 'sim';
  // aceite por outras palavras (14/11): "gostaria de seguir", "vou querer a portabilidade", "me interesso", "tenho" sozinho, "Ss"
  // (monitor 02/12 12:20, caso Nelson) "Pote fazer" (digitação de "pode fazer") caiu em dúvida e o modelo respondeu "já registrei tudo para o time dar
  // andamento" — ninguém pediu os documentos. "pote fazer/seguir…" vale como "pode".
  if (!/\bnao\b/.test(t) && !RE_AGENDA.test(t) && !RE_DESCONFIA.test(t) && /\b(gostaria (de )?(seguir|fazer|continuar|prosseguir|sim|dar andamento|aproveitar)|vou querer|(quero|queria) (seguir|fazer|continuar|prosseguir)|me interess(o|ei)|interessad[oa]|(pode|podem|pote) (fazer|seguir|continuar|prosseguir|dar andamento)|vamos (fazer|seguir|em frente))\b/.test(t)) return 'sim';
  // (monitor 06/12 12:10, caso Ivo) "Si" sozinho (digitação de "sim") caía em dúvida
  if (/^(tenho|si|s|ss+|sss+|simm+|siim+|sim sim|tenho sim)$/.test(t)) return 'sim';
  return 'duvida';
}

// ---- 02/11 (dono): a explicação depois da análise vai em DOIS ÁUDIOS seguidos + uma pergunta escrita embaixo ----
// "coisa longa não vai por texto"; roteiro ditado pelo dono (aprovado em 02/11). Senhor/senhora conforme o gênero do nome;
// sem nome (ou gênero incerto) → "você". A referência de R$ 1.500 e 7 dias segue só aqui e só com o T74 liberado.
export interface FalaPortabilidade { audios: [string, string]; gancho: string }
export function falasPortabilidade(o: { primeiroNome: string; genero: 'homem' | 'mulher' | 'ambiguo'; v2?: boolean }): FalaPortabilidade {
  const nome = o.primeiroNome.trim().replace(/^./, (c) => c.toUpperCase());
  const genero = nome ? o.genero : 'ambiguo';
  const voc = genero === 'mulher' ? `dona ${nome}` : genero === 'homem' ? `seu ${nome}` : '';
  const pron = genero === 'mulher' ? 'a senhora' : genero === 'homem' ? 'o senhor' : 'você';
  const Pron = pron.charAt(0).toUpperCase() + pron.slice(1);
  const abre = voc ? `Olha, ${voc},` : 'Olha,';
  if (o.v2) return falasPortabilidadeV2({ abre, pron, Pron, voc });
  const a1 = `${abre} eu dei uma olhada aqui e, infelizmente, hoje ${pron} não tem margem pra fazer um empréstimo novo. A margem está muito baixa. `
    + `Mas o que eu vi aqui é a possibilidade de fazer a portabilidade dos seus empréstimos consignados, aqueles descontados em folha. `
    + `Com ela, sobra um valor acima de mil e quinhentos reais, liberado em até sete dias, que é o tempo da portabilidade. `
    + `Eu recomendo, porque é até melhor que um empréstimo: no empréstimo ${pron} teria juros e parcelas novas. `
    + `Na portabilidade, ${pron} continua pagando os consignados normalmente, e ainda libera um valorzinho.`;
  const a2 = `${abre} além da portabilidade, eu vi que ${pron} tem alguns empréstimos pessoais descontando um valor muito alto. `
    + `Eu queria saber se ${pron} tem interesse em cancelar esses descontos, e entrar com um processo pra ressarcir o que já foi descontado, e o que ainda está sendo. `
    + `Com isso, a sua margem aumenta. E ${pron} também tem dois cartões, o R M C e o R C C, que descontam todo mês do benefício e comprometem a sua margem. `
    + `Dá pra cancelar esses cartões também.`;
  const gancho = `${Pron} tem interesse em seguir com isso${voc ? `, ${voc}` : ''}?`;
  return { audios: [a1, a2], gancho };
}

// ======================================================================================================
// 28/11 (dono) — PROPOSTA MAIS COMPLETA (iris_config.proposta_v2). RASCUNHO até o "aprovo" do dono: as palavras vêm do que ele
// explicou em 28/11 — portabilidade pelo Digio (quita os consignados = compra a dívida e passa a cobrar; desconto em folha, não é
// empréstimo pessoal; a pessoa paga a MESMA parcela; sobra troco acima de R$ 1.500 em até 7 dias) e a revisão (Agibank, BMG, Facta,
// Mercantil, Crefisa: pega um valor e paga 3, 4, 5 vezes mais; direito ao ressarcimento; suspensão dos descontos = folga + margem).
// Mesmo formato do de 02/11: contexto de margem PRIMEIRO, 2 áudios + gancho escrito; fala longa é dividida por frase no envio.
export function falasPortabilidadeV2(o: { abre: string; pron: string; Pron: string; voc: string }): FalaPortabilidade {
  const { abre, pron, Pron, voc } = o;
  const a1 = `${abre} eu dei uma olhada aqui e, infelizmente, hoje ${pron} não tem margem pra fazer um empréstimo novo. A margem está muito baixa. `
    + `Mas tem um caminho, que é a portabilidade dos seus empréstimos consignados, aqueles descontados em folha. `
    + `Funciona assim: o banco Digio quita esses empréstimos, ou seja, ele compra a sua dívida e passa a cobrar no lugar do banco de hoje. `
    + `O desconto continua na folha, do mesmo jeito, não é empréstimo pessoal. `
    + `${Pron} continua pagando o mesmo valor que já paga, e ainda sobra um troco acima de mil e quinhentos reais, que cai na sua conta em até sete dias.`;
  const a2 = `${abre} além da portabilidade, tem a revisão dos seus empréstimos pessoais. Em financeiras como Agibank, BMG, Facta, Mercantil e Crefisa, `
    + `a pessoa pega um valor e acaba pagando três, quatro, até cinco vezes mais. Por isso ${pron} tem o direito de receber de volta o que foi descontado a mais. `
    + `O nosso advogado entra com o processo pra ressarcir esses valores. E, além disso, a gente pode pedir a suspensão desses descontos, pra parar de descontar todo mês. `
    + `Com isso já sobra uma folga no seu benefício e a sua margem melhora.`;
  const gancho = `${Pron} tem interesse em seguir com isso${voc ? `, ${voc}` : ''}?`;
  return { audios: [a1, a2], gancho };
}

/** 28/11 (dono) — o que a Iris SABE da portabilidade e da revisão para RESPONDER dúvidas (entra na nota do modelo com proposta_v2).
 *  Sem números, valores, "juros" ou "margem" escritos: o texto gerado passa pela trava (guardrail) — esses fatos com número ficam só
 *  nos áudios fixos da proposta. */
export const NOTA_PORTAB_REVISAO_V2 = 'COMO FUNCIONA (use só se a pessoa perguntar; com as suas palavras, curto): '
  + 'PORTABILIDADE — é feita pelo banco Digio. O Digio quita os empréstimos consignados da pessoa, ou seja, compra essa dívida e passa a cobrar no lugar do banco de hoje. '
  + 'O desconto continua na folha do benefício, do mesmo jeito; não é empréstimo pessoal. A pessoa continua pagando a mesma parcela que já paga, e na troca sobra um troco que cai na conta dela em poucos dias. '
  + 'Não escreva o valor nem o prazo exatos (eles estão no áudio da proposta) e não prometa que o banco vai aceitar: o banco ainda analisa. '
  + 'REVISÃO — nas financeiras de empréstimo pessoal (Agibank, BMG, Facta, Mercantil, Crefisa) a pessoa pega um valor e acaba pagando três, quatro, até cinco vezes mais. '
  + 'Ela tem o direito de receber de volta o que foi cobrado a mais: o advogado da CAF entra com o processo pedindo esse ressarcimento. '
  + 'Além disso dá para pedir a suspensão desses descontos, para parar de descontar todo mês, o que já dá uma folga no benefício da pessoa.';
