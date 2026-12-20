// HELENA RACIOCINA (dono 28/11, caso Simone: "Eles INSS não bloqueia o meu benefício de estar na justiça?" → a Helena mandou o áudio
// pronto de "como está o processo" e um "Pode ficar super tranquila". Dono: "a gente respondeu um negócio bem vago… ela precisa
// raciocinar o que ela tá falando, nem que ela tem que buscar algum dado… ensinar para ficar certinho").
// Antes de qualquer fala pronta, a Helena LÊ a mensagem e decide o que a pessoa quer:
//   · uma das falas prontas (status do processo, portabilidade, 30%, prazo, valor) → a fala aprovada (com os números do dono);
//   · uma PERGUNTA ESPECÍFICA → responde ESSA pergunta, direto (sim/não e o porquê), com os FATOS abaixo, sem número;
//   · algo que os FATOS não respondem → não inventa: responde com o que os FATOS dizem (02/12, dono: "que ela tenha essa autonomia, que não
//     dependa de mim… só pode passar para humano quando a pessoa pedir um atendente").
// PURO (sem Deno/DB): o index chama o modelo com SYSTEM_HELENA_PENSA + SCHEMA_HELENA_PENSA e usa decidirHelena().

export type TipoHelena = 'status' | 'portabilidade' | 'trinta' | 'demora' | 'valor' | 'cancelar' | 'pessoa' | 'reclamacao' | 'pergunta' | 'agradecimento' | 'outro';

/** O que a Helena SABE (palavras do dono, 28/11). Fonte: ~/Atenvo/planos/tres-ias-27-11/CONHECIMENTO-PORTABILIDADE-E-HELENA.md */
export const FATOS_HELENA = [
  'O cliente JÁ FECHOU com a CAF. A Helena é do pós-venda: acompanha, explica e tranquiliza. Nunca vende, nunca pede documento.',
  'PORTABILIDADE: foi pelo banco Digio, que quitaria os consignados (compra a dívida), desconto em folha, mesma parcela, troco em até 7 dias. Para estes clientes o banco NÃO aceitou a proposta. É preciso esperar 60 dias para uma nova solicitação; a Helena não promete que a próxima será aceita.',
  'PROCESSO (revisão): é a revisão dos empréstimos PESSOAIS em financeiras (Agibank, BMG, Facta, Mercantil, Crefisa), que cobram 3, 4, até 5 vezes mais. O nosso advogado entrou com o processo na justiça para ressarcir o que foi cobrado a mais. Também pode ser pedida a suspensão desses descontos.',
  'O processo é CONTRA AS FINANCEIRAS (os bancos dos empréstimos pessoais), NÃO contra o INSS. O INSS NÃO bloqueia, NÃO corta e NÃO suspende o benefício por causa do processo: a pessoa continua recebendo o benefício normalmente, todo mês.',
  'O processo está na justiça, em andamento. Ainda não saiu nada. Leva de 6 a 12 meses. Quando sair alguma novidade, a CAF avisa por aqui. A pessoa pode mandar mensagem quando quiser para saber como está.',
  'HONORÁRIOS: a pessoa não paga nada antes. Só no final, quando receber: do valor ressarcido, o advogado fica com 30% e o resto é da pessoa.',
  'VALORES: ainda não dá para confirmar quanto a pessoa vai receber; os valores vão ser analisados no processo.',
  'CANCELAR o processo tem multa (honorários do advogado). Só falar da multa se a pessoa pedir para cancelar.',
  'A CAF NUNCA pede senha, código SMS ou token, e NUNCA pede dinheiro adiantado. Se alguém pedir isso em nome da CAF, é golpe.',
].map((f, i) => `${i + 1}. ${f}`).join('\n');

export const SYSTEM_HELENA_PENSA = `Você é a Helena, do pós-venda da CAF (empresa que faz revisão de empréstimos de aposentados e pensionistas do INSS).
Antes de responder, PENSE: leia a conversa e a ÚLTIMA mensagem do cliente e descubra exatamente o que ele quer saber.

FATOS (a única fonte de verdade; não invente nada fora deles):
${FATOS_HELENA}

Classifique em "tipo":
- "status": só quer saber como está / se já saiu / se tem novidade do processo, sem outra dúvida.
- "portabilidade": pergunta da portabilidade, do troco, do Digio, se foi aceita.
- "trinta": pergunta quanto o advogado fica / quanto vai pagar / porcentagem.
- "demora": pergunta quanto tempo leva / prazo / quando sai.
- "valor": pergunta quanto vai receber.
- "cancelar": quer cancelar ou desistir do processo.
- "pessoa": PEDE para falar com uma pessoa / um atendente / alguém da equipe (só quando pede isso).
- "reclamacao": está bravo, desconfiado ou reclamando, mas NÃO pediu uma pessoa (a Helena mesma acolhe e explica).
- "pergunta": tem uma DÚVIDA ESPECÍFICA que não é nenhuma das acima (ex.: "o INSS bloqueia meu benefício?", "preciso ir em audiência?", "os descontos vão parar?", "é golpe?").
- "agradecimento": só agradece, confirma ou se despede ("ok", "obrigada", "tá bom").
- "outro": nada disso.

Se "tipo" = "pergunta":
- "pergunta_do_cliente": a dúvida em poucas palavras.
- "sabe": true SÓ se a resposta está ESCRITA nos FATOS. Se for preciso deduzir ou supor algo que os FATOS não dizem (ex.: audiência, ir ao fórum,
  mandar documento novo, data exata, o que o juiz vai decidir, outro processo, outro benefício), "sabe" = false.
- "resposta": se sabe, a resposta da Helena, falada (vai em áudio), começando DIRETO pela resposta da pergunta (ex.: "Não, dona Simone, o INSS não bloqueia o seu benefício…"), depois o porquê em uma ou duas frases simples, e uma frase de tranquilidade. Até uns 350 caracteres. SEM número, valor, porcentagem, prazo em meses ou dias, sem nome de banco e SEM a palavra "juros" (diga "cobraram a mais"). Trate por "senhor"/"senhora" quando souber o gênero.
- Se não sabe: "sabe" = false e, MESMO ASSIM, "resposta" = a Helena responde SOZINHA com o que os FATOS dizem de mais próximo (o processo está na justiça, em andamento, o nosso advogado acompanha tudo, quando tiver novidade a gente avisa por aqui), SEM inventar o que não está nos FATOS e SEM dizer que vai confirmar com a equipe ou passar para alguém. Mesmas regras de tamanho e de número.
Se "tipo" = "agradecimento": "resposta" = uma bolha curta e gentil (até 160 caracteres), sem número.
Se "tipo" = "outro" (02/12, dono: "a Helena tem que ter a inteligência de responder os clientes, mesmo que fuja do roteiro"): o cliente falou de outra coisa — responda de verdade, como uma pessoa atenciosa, com os FATOS e o que é de conhecimento geral, sem inventar nada da CAF, até uns 350 caracteres, sem número.
Se "tipo" = "reclamacao": "resposta" = a Helena acolhe com calma e respeito e explica com os FATOS o que for preciso (até uns 350 caracteres), sem número, sem prometer ligação nem passar para alguém.
Nos outros tipos: "resposta" vazia.`;

export const SCHEMA_HELENA_PENSA: Record<string, unknown> = {
  type: 'object',
  properties: {
    tipo: { type: 'string', enum: ['status', 'portabilidade', 'trinta', 'demora', 'valor', 'cancelar', 'pessoa', 'reclamacao', 'pergunta', 'agradecimento', 'outro'] },
    pergunta_do_cliente: { type: 'string' },
    sabe: { type: 'boolean' },
    resposta: { type: 'string' },
  },
  required: ['tipo', 'sabe', 'resposta'],
};

export interface DecisaoHelena {
  /** a fala pronta a usar (assunto do helenaResposta), quando for o caso */
  fixa: 'processo' | 'portabilidade' | 'trinta' | 'demora' | 'valor' | 'cancelar' | 'pessoa' | null;
  /** a resposta pensada (vai em áudio quando há voz) */
  resposta: string | null;
  /** não sabe: diz que confirma com a equipe e a equipe é avisada */
  confirmarComEquipe: boolean;
  pergunta: string;
}

const RE_NUMERO = /\d|\b(um|dois|tres|três|quatro|cinco|seis|sete|oito|nove|dez|doze|trinta|sessenta|cem|mil)\b/i;
// (monitor 07/12 15:10, caso Marli) fechado (planilha CONTROLE ADM) acordado pelo vigia com um áudio antigo depois do "Sua análise foi iniciada" do
// robô → a Helena pensou e respondeu "Certinho! Já estou finalizando a sua análise por aqui e em instantes te mando o resultado". Fechado só ouve o
// status do processo: resposta que promete análise/resultado em andamento vira a fala pronta do processo.
const RE_ANALISE_EM_CURSO = /\b(finaliz|termin|conclu|fazend|faço|fecha|confer)\w*\s+(a\s+)?((sua|tua)\s+)?an[aá]lise\b|\bte\s+(mando|passo|trago|envio|dou)\s+o\s+resultado\b|\bresultado\s+da\s+(sua\s+)?an[aá]lise\b/i;

/** O que fazer com o que o modelo pensou. `jsonModelo` null = o modelo falhou → segue a fala pronta do assunto de sempre. */
export function decidirHelena(jsonModelo: Record<string, unknown> | null): DecisaoHelena | null {
  if (!jsonModelo) return null;
  const tipo = String(jsonModelo.tipo ?? '') as TipoHelena;
  const resposta = String(jsonModelo.resposta ?? '').replace(/\s+/g, ' ').trim();
  const pergunta = String(jsonModelo.pergunta_do_cliente ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const sabe = jsonModelo.sabe === true;
  if (resposta && RE_ANALISE_EM_CURSO.test(resposta)) return { fixa: 'processo', resposta: null, confirmarComEquipe: false, pergunta };
  // (monitor 08/12 12:40, caso Laura) fechado não recebe pergunta: a cliente mandou "bpcloas" e a resposta pensada saiu "A senhora recebe o
  // benefício BPC LOAS? Como o seu processo…". Resposta com "?" → a fala pronta do processo (pergunta/reclamação/outro) ou nada (agradecimento).
  if (resposta && resposta.includes('?')) return tipo === 'agradecimento' ? null : { fixa: 'processo', resposta: null, confirmarComEquipe: false, pergunta };
  const mapa: Record<string, DecisaoHelena['fixa']> = { status: 'processo', portabilidade: 'portabilidade', trinta: 'trinta', demora: 'demora', valor: 'valor', cancelar: 'cancelar', pessoa: 'pessoa' };
  if (tipo in mapa) return { fixa: mapa[tipo], resposta: null, confirmarComEquipe: false, pergunta };
  if (tipo === 'pergunta' || tipo === 'reclamacao') {
    // 02/12 (dono): sem "vou confirmar com a equipe" — sabendo ou não, a Helena responde com os FATOS. Resposta com número / vazia / longa
    // demais → a fala pronta do processo (números só nas falas aprovadas).
    void sabe;
    if (!resposta || resposta.length > 480 || RE_NUMERO.test(resposta)) return { fixa: 'processo', resposta: null, confirmarComEquipe: false, pergunta };
    return { fixa: null, resposta, confirmarComEquipe: false, pergunta: pergunta || (tipo === 'reclamacao' ? 'reclamação' : '') };
  }
  if (tipo === 'agradecimento' || tipo === 'outro') {
    if (!resposta || resposta.length > (tipo === 'outro' ? 480 : 220) || RE_NUMERO.test(resposta)) return null;
    return { fixa: null, resposta, confirmarComEquipe: false, pergunta: '' };
  }
  return null;
}

/** A fala quando a Helena não sabe (sem inventar): ela confirma com a equipe. */
export function falaConfirmarComEquipe(primeiroNome: string): string {
  const n = (primeiroNome ?? '').trim().replace(/^./, (c) => c.toUpperCase());
  return `${n ? `${n}, essa` : 'Essa'} é uma ótima pergunta. Eu vou confirmar certinho com a nossa equipe e já te respondo por aqui, tá bom?`;
}

/** 02/12 (dono: "a Helena precisa atender todos os clientes, 24h"): o cliente mandou SÓ foto/documento/vídeo, sem dizer o que é. */
export function helenaRecebiArquivo(o: { primeiroNome: string; genero: 'mulher' | 'homem' | null | string }): string {
  const n = (o.primeiroNome ?? '').trim().replace(/^./, (c) => c.toUpperCase());
  const v = !n ? '' : o.genero === 'mulher' ? `dona ${n}` : o.genero === 'homem' ? `seu ${n}` : n;
  return `Recebi aqui${v ? `, ${v}` : ''}! Me conta, por escrito ou por áudio, o que é, que eu já te ajudo.`;
}
