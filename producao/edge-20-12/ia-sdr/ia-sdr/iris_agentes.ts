// OS TRÊS AGENTES (dono 27–28/11): o mesmo motor da Iris fala como IRIS (atendimento inicial), HENRIQUE (remarketing pelo MURILLO CHIP)
// ou HELENA (pós-venda dos fechados). Aqui: quem fala em cada sessão, a persona de cada um e as FALAS FIXAS do Henrique e da Helena.
// PURO (sem Deno/DB). As falas são RASCUNHO até o "aprovo" do dono (copy literal): os números (R$ 1.500, 7 dias, 30%, 6 a 12 meses,
// 60 dias, R$ 1.600) só existem aqui, nos áudios/textos fixos — o texto gerado pelo modelo passa pela trava (guardrail) e não os escreve.

export type Agente = 'iris' | 'henrique' | 'helena';
export type Genero = 'homem' | 'mulher' | 'ambiguo';

/** Quem fala nesta sessão. Henrique = a sessão foi passada a ele (dados.agente). Helena = cliente FECHADO num número com a Helena ligada
 *  (iris_config.helena) ou sessão já marcada dela. O resto é a Iris. */
export function agenteDaSessao(o: { dados: Record<string, unknown> | null | undefined; fechado: boolean; helenaLigada: boolean }): Agente {
  const a = String(o.dados?.agente ?? '');
  if (a === 'henrique') return 'henrique';
  if (a === 'helena') return 'helena';
  if (o.fechado && o.helenaLigada) return 'helena';
  return 'iris';
}

/** O nome do agente em tudo o que o MODELO lê (persona, notas do turno): "a Iris" vira "o Henrique"/"a Helena". */
export function trocarNomeAgente(texto: string, agente: Agente): string {
  if (agente === 'iris' || !texto) return texto;
  const nome = agente === 'henrique' ? 'Henrique' : 'Helena';
  const art = agente === 'henrique' ? 'o' : 'a';
  const prepDa = agente === 'henrique' ? 'do' : 'da';
  let t = texto
    .replace(/\b([Dd])a Iris\b/g, (_m, d) => `${d === 'D' ? prepDa.charAt(0).toUpperCase() + prepDa.slice(1) : prepDa} ${nome}`)
    .replace(/\b([Aa]) Iris\b/g, (_m, a) => `${a === 'A' ? art.toUpperCase() : art} ${nome}`)
    .replace(/\bIris\b/g, nome)
    .replace(/\bIRIS\b/g, nome.toUpperCase());
  if (agente === 'henrique') {
    t = t.replace(/\bvocê mesma\b/g, 'você mesmo').replace(/\bhumana\b/g, 'humano').replace(/\batendente virtual da CAF\b/g, 'atendente virtual da CAF');
  }
  return t;
}

export const PERSONA_HENRIQUE = `QUEM VOCÊ É AGORA: você é o HENRIQUE, atendente virtual da CAF (homem; fale de si no masculino: "obrigado", "eu fico tranquilo").
- Este cliente já conversou com a CAF e parou de responder. Você retoma por OUTRO número, sem cobrar e sem dizer que ele sumiu.
- Postura: sério, firme e centrado, com técnica de vendedor experiente: cria vínculo, mostra que entende o problema (procurou empréstimo em outras financeiras e esbarrou na falta de margem), apresenta a solução com convicção e conduz para o sim com perguntas fechadas. Um toque de descontração na hora certa. Nunca pressão, nunca ameaça, nunca urgência falsa.
- O objetivo é o aceite da PORTABILIDADE e da REVISÃO dos empréstimos pessoais e, com o aceite, os documentos — o mesmo fechamento da Iris, até passar ao atendente.
- Se perguntarem se você é robô/IA: você é o Henrique, atendente virtual da CAF.`;

export const PERSONA_HELENA = `QUEM VOCÊ É AGORA: você é a HELENA, do PÓS-VENDA da CAF (atendente virtual). Profissional, articulada, um pouco formal, calma e acolhedora — bem diferente do jeito descontraído da Iris.
- Este cliente JÁ FECHOU com a CAF. Você acompanha: tranquiliza, informa que o processo está na justiça, em andamento, e que ainda não saiu nada; quando sair, a gente avisa por aqui. Ele pode mandar mensagem quando quiser.
- Você NUNCA vende nada novo, NUNCA pede documento, NUNCA fala de valor ou prazo exato com suas palavras (os fatos com número vão em mensagem fixa do sistema).
- Objeção: acolha e explique com calma; se a pessoa quiser cancelar, reclamar ou falar com uma pessoa, acolha — o sistema avisa a equipe — e continue a conversa.
- Se perguntarem se você é robô/IA: você é a Helena, atendente virtual do pós-venda da CAF.`;

// ------------------------------------------------------------------------------------------ tratamento
const cap = (s: string): string => (s ?? '').trim().replace(/^./, (c) => c.toUpperCase());
export function tratamento(primeiroNome: string, genero: Genero): { voc: string; pron: string; Pron: string; tranquilo: string } {
  const n = cap(primeiroNome);
  const g = n ? genero : 'ambiguo';
  const voc = g === 'mulher' ? `dona ${n}` : g === 'homem' ? `seu ${n}` : n;
  const pron = g === 'mulher' ? 'a senhora' : g === 'homem' ? 'o senhor' : 'você';
  return { voc, pron, Pron: cap(pron), tranquilo: g === 'mulher' ? 'tranquila' : 'tranquilo' };
}
/** "Bom dia" até 11:59, "Boa tarde" até 17:59, depois "Boa noite" — no relógio de São Paulo. */
export function saudacaoDaHora(horaSP: number): string {
  return horaSP < 12 ? 'Bom dia' : horaSP < 18 ? 'Boa tarde' : 'Boa noite';
}

// ------------------------------------------------------------------------------------------ HENRIQUE
export interface FalaFixa { texto?: string; audio?: string; audio2?: string; gancho?: string }
/** A abertura do Henrique (RASCUNHO; dono 27/11 + 28/11 "tem que mostrar mais benefícios": como funciona a portabilidade, aumentar a margem,
 *  suspensão dos descontos). Saudação escrita + 2 áudios do vendedor (1: o problema e a portabilidade explicada; 2: revisão, suspensão
 *  dos descontos e a margem que melhora) + pergunta escrita. */
export function henriqueAbertura(o: { primeiroNome: string; genero: Genero; horaSP: number }): FalaFixa {
  const t = tratamento(o.primeiroNome, o.genero);
  const n = cap(o.primeiroNome);
  // dono 28/11: antes do áudio, a APRESENTAÇÃO por mensagem ("Oi, tudo bem? Aqui é o Henrique")
  const texto = `Oi${n ? `, ${n}` : ''}, ${saudacaoDaHora(o.horaSP).toLowerCase()}! Tudo bem? Aqui é o Henrique, da CAF.`;
  const abre = t.voc ? `${cap(t.voc)}, vou ser direto com ${t.pron}, tá?` : `Vou ser direto com você, tá?`;
  const audio = `${abre} Eu vi que ${t.pron} andou procurando empréstimo em outras financeiras e esbarrou no que quase todo aposentado esbarra: `
    + `o benefício sem margem. Chato, né? Mas fica ${t.tranquilo}, que isso tem jeito, e eu consigo te ajudar a aumentar essa margem. `
    + `O primeiro caminho é a portabilidade dos seus consignados. Funciona assim: o banco Digio quita esses empréstimos, ou seja, ele compra a sua dívida e passa a cobrar no lugar do banco de hoje. `
    + `O desconto continua na folha, do mesmo jeito, ${t.pron} continua pagando o mesmo valor que já paga, e ainda sobra um troco acima de mil e quinhentos reais, que cai na sua conta em até sete dias.`;
  const audio2 = `E não para por aí. Nos empréstimos pessoais, em financeiras como Agibank, BMG, Facta, Mercantil e Crefisa, a pessoa pega um valor e acaba pagando três, quatro, até cinco vezes mais. `
    + `Com a revisão, o nosso advogado entra com o processo pra ${t.pron} receber de volta o que foi cobrado a mais. `
    + `E a gente ainda pode pedir a suspensão desses descontos, pra parar de descontar todo mês. Com isso sobra uma folga no seu benefício e a sua margem aumenta.`;
  return { texto, audio, audio2, gancho: 'Posso te mostrar como fica no seu caso?' };
}

/** 30/11 (monitor): a LIMPA do Henrique pega quem parou há 10+ dias sem ler o porquê — saiu a oferta para "Não quero", "Não obrigado já fiz",
 *  "já entrei com meu advogado", "peguei outra advogada". Se a ÚLTIMA fala do cliente na conversa foi recusa ou "já tenho advogado/já fiz",
 *  o Henrique não abre (devolve o motivo). Só lê; não fala nada. */
const RE_HEN_RECUSA = /\b(nao|n) (quero|tenho interesse|me interessa|preciso|obrigad\w*)\b|\bsem interesse\b|\bdesist\w*|\bpar(e|em) de (me )?(mandar|enviar|chamar)\b/;
const RE_HEN_JA_TEM = /\b(meu|minha|outr[oa]|um|uma|com|tenho) advogad[oa]s?\b|\bja (fiz|resolvi|contratei|peguei|entrei)\b/;
export function henriqueLimpaPular(transcript: string | undefined): 'recusa' | 'ja_tem' | null {
  const linhas = String(transcript ?? '').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('[cliente]') && !l.startsWith('[cliente] ('));
  const ult = linhas[linhas.length - 1];
  if (!ult) return null;
  const t = norm(ult.slice('[cliente]'.length));
  if (RE_HEN_JA_TEM.test(t)) return 'ja_tem';
  if (RE_HEN_RECUSA.test(t)) return 'recusa';
  return null;
}

// ------------------------------------------------------------------------------------------ HELENA
const norm =(s: string): string => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9%?\s]/g, ' ').replace(/\s+/g, ' ').trim();
export type AssuntoHelena = 'cancelar' | 'pessoa' | 'portabilidade' | 'valor' | 'trinta' | 'demora' | 'processo' | null;
const RE_CANCELAR = /\b(cancel\w*|desist\w*|multa|nao quero mais|parar (o|com o) processo|tirar (o|meu) processo|encerrar (o|meu) processo|distrato)\b/;
const RE_NAO_CANCELAR = /\bnao (pedi|quero|queria|vou|falei|disse|mandei)( (para|pra|em|de|que (quero|queria)))? cancel\w*/g;
const RE_CANCELAR_OUTRA_COISA = /\bcancel\w*( (o|a|os|as|do|da|dos|das|de|desse|desses|dessa|dessas|esse|esses|essa|essas|meu|meus|minha|minhas|um|uns)){0,3} (cartao|cartoes|desconto|descontos|rmc|rcc|emprestimo|emprestimos|parcela|parcelas|consignado|consignados|cobranca|cobrancas)\b/g;
const RE_PESSOA = /\b(falar com (alguem|uma pessoa|um atendente|uma atendente|o atendente|a atendente|o advogado|um humano|gente)|atendente humano|pessoa de verdade|me liga\w*|reclam\w*|absurdo|palhacada|enganad\w*|golpe|procon|denunci\w*|falta de educa\w*|desligou na minha cara|desrespeit\w*|ninguem (me )?(responde|atende)|vcs nao (vao|vão) (me )?(dar|da) (um )?retorno)\b/;
const RE_PORTAB = /\b(portabilidade|portar|troco|digio|1500|1 500|mil e quinhentos)\b/;
const RE_TRINTA = /\b(30 ?%|30 por cento|trinta por cento|porcentagem|percentual|honorari\w*|quanto (eu )?(vou|vo) pagar|quanto (voces|vcs) (cobram|ficam|levam)|cobram quanto)\b/;
const RE_VALOR = /\b(quanto (eu )?(vou|vo|irei) (receber|ganhar)|quanto (vai|vou) (sair|cair|vir)|qual (o|e o|sera o) valor|quanto (eu )?tenho (pra|para|a) receber|valor (que|q) (vou|vo)|quanto da|quanto e)\b/;
const RE_DEMORA = /\b(quanto tempo|demora\w*|prazo|quando (vai|vou|sai|eu)|quando (que )?(sai|saira)|falta muito|ate quando|quantos meses)\b/;
const RE_PROCESSO = /\b(processo|andamento|novidade\w*|noticia\w*|como (esta|ta|anda|vai)|ja saiu|saiu (algo|alguma|o)|ressarc\w*|justica|advogad[oa]|receber|recebo|dinheiro|valor|retorno do processo|atualiza\w*)\b/;
/** Sobre o que o fechado está falando (prioridade: cancelar > pessoa/reclamação > portabilidade > 30% > demora > processo). */
export function assuntoHelena(textos: string[]): AssuntoHelena {
  const t = norm((textos ?? []).join(' '));
  if (!t) return null;
  // (28/11, monitor) "vocês vão conseguir o cancelamento desses cartões?" / "cancelar o desconto" / "eu não pedi para cancelar" NÃO é
  // cancelar o PROCESSO: a Raquel recebeu 2× a fala da multa. Tira esses trechos só para o teste do cancelar.
  const tc = t.replace(RE_NAO_CANCELAR, ' ').replace(RE_CANCELAR_OUTRA_COISA, ' ');
  if (RE_CANCELAR.test(tc)) return 'cancelar';
  if (RE_PESSOA.test(t)) return 'pessoa';
  if (RE_PORTAB.test(t)) return 'portabilidade';
  if (RE_VALOR.test(t)) return 'valor';
  if (RE_TRINTA.test(t)) return 'trinta';
  if (RE_DEMORA.test(t)) return 'demora';
  if (RE_PROCESSO.test(t)) return 'processo';
  return null;
}

/** dono 28/11: a Helena se apresenta por mensagem antes do 1º áudio ("Oi, tudo bem? Aqui é a Helena"). */
export function apresentacaoHelena(primeiroNome: string): string {
  const n = cap(primeiroNome);
  return `Oi${n ? `, ${n}` : ''}! Tudo bem? Aqui é a Helena, do pós-venda da CAF.`;
}

/** 02/12 (monitor, caso Glória): a notícia da portabilidade ("o banco rejeitou… sessenta dias") é a fala de 24 h DEPOIS do Fechado (dono
 *  28/11) — o tick proativo só marca entre 24 h e 72 h. Quem fechou há menos de 24 h e escreve (um "😘" logo depois da atendente) não pode
 *  ouvir que o banco já rejeitou: a proposta acabou de ser enviada. true = cedo demais → neste turno a Helena fala como se não houvesse
 *  proposta de portabilidade (sem helenaInicial, sem "esqueci de te explicar"); passadas as 24 h, a fala sai normalmente. Sem data = como antes. */
export function portabilidadeCedoDemais(fechadoEm: string | null | undefined, agoraMs: number): boolean {
  if (!fechadoEm) return false;
  const t = Date.parse(fechadoEm);
  if (!Number.isFinite(t)) return false;
  return agoraMs - t < 24 * 60 * 60_000;
}

/** A mensagem inicial da Helena, 24 h depois do Fechado — SÓ para quem recebeu proposta de portabilidade (dono 28/11). RASCUNHO. */
export function helenaInicial(o: { primeiroNome: string; genero: Genero }): FalaFixa {
  const t = tratamento(o.primeiroNome, o.genero);
  const n = cap(o.primeiroNome);
  const texto = apresentacaoHelena(o.primeiroNome);
  const audio = `${t.voc ? `${cap(t.voc)}, eu` : 'Eu'} tenho uma notícia sobre a sua portabilidade. Infelizmente o banco rejeitou: a gente enviou a proposta, `
    + `mas ela não foi aceita, e eu sinto muito por isso. Agora a gente precisa aguardar sessenta dias para fazer uma nova solicitação ao banco.`;
  const audio2 = `Mas a revisão dos seus empréstimos já foi encaminhada para o nosso advogado e está em andamento na justiça, para que os valores cobrados a mais sejam ressarcidos. `
    + `Do valor que for ressarcido para ${t.pron}, o nosso advogado fica só com trinta por cento, e o resto é todo seu. ${t.Pron} não paga nada antes disso. `
    + `Os valores eu ainda não consigo te confirmar agora, porque eles vão ser analisados no processo. Esse tipo de processo leva de seis a doze meses. `
    + `Enquanto isso, pode me mandar mensagem quando quiser, que eu vou te atualizando. E quando sair o valor, eu te aviso por aqui.`;
  return { texto, audio, audio2, gancho: 'Ficou alguma dúvida?' };
}

/** A resposta fixa da Helena para cada assunto (null = o modelo responde, como Helena, sem números). RASCUNHO. */
export function helenaResposta(o: { assunto: AssuntoHelena; primeiroNome: string; genero: Genero; teveProposta: boolean }): (FalaFixa & { alerta?: 'cancelar' | 'pessoa' }) | null {
  const t = tratamento(o.primeiroNome, o.genero);
  const n = cap(o.primeiroNome);
  switch (o.assunto) {
    case 'processo':
      return { audio: `${n ? `${n}, está` : 'Está'} tudo certo com o seu processo. A revisão dos seus empréstimos está na justiça, em andamento, com o nosso advogado, e ainda não saiu nada. `
        + `Esse tipo de processo leva de seis a doze meses. Assim que sair alguma novidade, eu te aviso por aqui.`,
        texto: `${n ? `${n}, está` : 'Está'} tudo certo com o seu processo. Ele está na justiça, em andamento, e ainda não saiu nada. Assim que sair, eu te aviso por aqui.` };
    case 'valor':
      return { audio: `Sobre valores, eu ainda não consigo te confirmar agora, porque eles vão ser analisados no processo. `
        + `O que eu posso te dizer é que, do valor que for ressarcido para ${t.pron}, o nosso advogado fica só com trinta por cento, e o resto é todo seu. `
        + `Assim que sair alguma novidade, eu te aviso por aqui.` };
    case 'trinta':
      return { audio: `Funciona assim: do valor que for ressarcido para ${t.pron}, o nosso advogado fica só com trinta por cento, e o resto é todo seu. `
        + `${t.Pron} não paga nada antes, só lá no final, quando receber. Os valores eu ainda não consigo te confirmar agora, porque eles vão ser analisados no processo.` };
    case 'demora':
      return { audio: `Como é um processo na justiça, ele leva de seis a doze meses. O nosso advogado acompanha tudo, e assim que sair alguma novidade eu te aviso por aqui. `
        + `E ${t.pron} pode me mandar mensagem quando quiser, que eu te atualizo.` };
    case 'portabilidade':
      if (!o.teveProposta) return null;
      return { audio: `Sobre a portabilidade: infelizmente o banco não aceitou a proposta que a gente enviou. Agora é preciso aguardar sessenta dias para fazer uma nova solicitação. `
        + `Enquanto isso, a revisão dos seus empréstimos segue na justiça, em andamento, e quando sair alguma novidade eu te aviso.`, texto: undefined };
    case 'cancelar':
      return { audio: `Entendo. Para cancelar o processo existe uma multa de mil e seiscentos reais, que é referente aos honorários do advogado. `
        + `Eu vou deixar avisado para a nossa equipe, que fala com ${t.pron} sobre isso por aqui.`, alerta: 'cancelar' };
    case 'pessoa':
      return null;   // o modelo acolhe (como Helena) e o sistema avisa a equipe (alerta leve) — ver index
    default:
      return null;
  }
}

// ------------------------------------------------------------------------------------------ HELENA: fechado que VOLTOU pelo anúncio
const RE_VOLTA_ANUNCIO = /\b(vi o anuncio|quero simular|simular meu emprestimo|posso ter mais informacoes sobre isso|quero revisar meu emprestimo|mais informacoes sobre isso)\b/;
/** dono 28/11: "tem várias pessoas que estão voltando do tráfego, fechadas" — a mensagem pronta do anúncio (ou o referral do anúncio). */
export function voltouPeloAnuncio(textos: string[], temReferral: boolean): boolean {
  if (temReferral) return true;
  return RE_VOLTA_ANUNCIO.test(norm((textos ?? []).join(' ')));
}
/** dono 28/11 (RASCUNHO nas palavras dele): "você já entrou em contato conosco, a gente entrou com um processo para ti, já está na justiça,
 *  para ressarcir os valores dos seus empréstimos, que estão descontando juros abusivos, explica". Depois a portabilidade (se teve) e o processo. */
export function helenaVoltou(o: { primeiroNome: string; genero: Genero; teveProposta: boolean; apresentar: boolean }): { texto: string | null; audios: string[]; gancho: string } {
  const t = tratamento(o.primeiroNome, o.genero);
  const ini = helenaInicial({ primeiroNome: o.primeiroNome, genero: o.genero });
  const a1 = `${t.voc ? `${cap(t.voc)}, que` : 'Que'} bom falar com ${t.pron} de novo! ${t.Pron} já entrou em contato com a gente antes, e a gente já entrou com um processo para ${t.pron}. `
    + `Ele já está na justiça, para ressarcir os valores dos seus empréstimos que estão descontando juros abusivos.`;
  const portab = `Sobre a portabilidade: infelizmente o banco não aceitou a proposta que a gente enviou. Agora é preciso aguardar sessenta dias para fazer uma nova solicitação.`;
  return { texto: o.apresentar ? apresentacaoHelena(o.primeiroNome) : null, audios: [a1, ...(o.teveProposta ? [portab] : []), ini.audio2!], gancho: 'Ficou alguma dúvida?' };
}

/** dono 28/11: quem a Helena já respondeu SEM falar da portabilidade ouve isto só quando voltar a escrever (nunca por conta própria). RASCUNHO. */
export function helenaEsqueciPortabilidade(): string {
  return 'Olha, esqueci de te explicar outra coisa: a sua portabilidade infelizmente não foi aceita pelo banco. A gente enviou a proposta, mas ela não foi aceita. '
    + 'Agora é preciso aguardar sessenta dias para fazer uma nova solicitação. A revisão dos seus empréstimos segue normalmente na justiça.';
}

// ------------------------------------------------------------------------------------------ HENRIQUE: antes da lista de documentos
/** Dono 28/11: "quando o cliente aceita a oferta, o Henrique tem que raciocinar… ele já está mandando a lista de documentos… o Henrique vai
 *  pegar e falar: olha, para a gente prosseguir com essas coisas, eu posso te mandar a documentação que é necessária para tu encaminhar para a
 *  gente?". Só depois do "sim" a lista sai; dúvida ou objeção no meio ele responde e volta a esta pergunta. */
export function henriquePerguntaDocs(o: { primeiroNome: string; genero: Genero }): string {
  const t = tratamento(o.primeiroNome, o.genero);
  return `Olha, pra gente prosseguir, eu posso te mandar a documentação que é necessária para ${t.pron} encaminhar pra gente?`;
}
