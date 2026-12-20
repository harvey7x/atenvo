// RESPOSTAS FIXAS A PERGUNTAS COMUNS (dono 05/11, textos aprovados): cumprimento, "você é um robô?" e "quanto demora?/já mandei".
// Prazos ditados pelo dono: portabilidade 7 dias; processo e cartões 6 a 12 meses; análise dos valores: logo mais um atendente chama a pessoa para fazer a análise.
// Só para mensagens curtas; mensagem longa/composta segue o fluxo normal. Puro: o index decide quando e envia.
const norm = (s: string): string => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ').replace(/[^a-z0-9?\s]/g, ' ').replace(/\s+/g, ' ').trim();
const RE_CUMPRIMENTO = /^(oi+|ola+|opa|bom dia|boa tarde|boa noite|bo dia|bom dia tudo bem|oi tudo bem|ola bom dia|oi bom dia|oi boa tarde|oi boa noite|tudo bem|bdia)( .{0,12})?$/;
// (monitor 04/12 12:15, caso Fátima) "Oi pode" à pergunta "Posso te mostrar como fica no seu caso?" caiu na resposta fixa de cumprimento
// ("Estou por aqui, qualquer dúvida é só me chamar") e o "pode" (= SIM) ficou sem resposta. O rabo depois do "oi" não pode ser uma RESPOSTA
// (sim/não/pode/quero/ok/já mandei…); "oi tudo bem", "oi iris", "oi boa tarde" continuam cumprimento.
const RE_RABO_RESPOSTA = /\b(sim|s|nao|n|pode|podem|pode ser|quero|queria|claro|ok|okay|isso|manda|mande|vamos|bora|aceito|consigo|tenho|sou|estou|to|quando|qual|como|onde|quanto|posso|ja|mandei|enviei|recebi|certo|beleza|combinado|ta|ta bom)\b/;
// (monitor 06/12 10:10, caso Claudia Mariza) "Bom dia.Agibank" à pergunta das financeiras caiu no cumprimento e a resposta se perdeu:
// nome de financeira ou de benefício no rabo também é RESPOSTA.
const RE_RABO_DADO = /\b(a[nq]?gi\w*|bmg|facta|mercantil|crefisa|aposent\w*|pensao|pensionista|bpc|loas|inss|nenhum\w*|nunca)\b/;
const ehCumprimento = (x: string): boolean => {
  const m = RE_CUMPRIMENTO.exec(x);
  if (!m) return false;
  const rabo = (m[2] ?? '').trim();
  return !rabo || !(RE_RABO_RESPOSTA.test(rabo) || RE_RABO_DADO.test(rabo));
};
const RE_ROBO = /\b(rob[oô]|pessoa real|pessoa de verdade|humano|maquina|e uma ia|intelig[eê]ncia artificial|atendente real|falando com (uma )?pessoa|voc[eê] [eé] (uma )?(pessoa|gente))\b/;
const RE_DEMORA = /\b(demora|demorando|demorado|quanto tempo|quando (vai|sai|vou|eu)|falta muito|prazo|quantos dias|cade|ate agora|ninguem (me )?(chamou|respondeu|atendeu))\b/;
// cliente cobrando quem ESPERA ("oi tô na espera", "ainda aguardando") não é cumprimento: vai para o modelo (Rosane 10/11)
const RE_COBRANCA_ESPERA = /\b(espera|esperando|aguardando|ningu\w*|ninqu\w*|ainda nada|nada ainda)\b/;
// (monitor 22/11, caso Inácio) "quando eu estiver em casa / quando eu chegar" é CONDIÇÃO do cliente ("mando amanhã quando eu estiver em casa"), não pergunta de prazo
const RE_QUANDO_CONDICAO = /\bquando eu (estiver|tiver|chegar|puder|for|voltar|sair|conseguir|achar|encontrar|pegar)\b/g;
// (monitor 23/11, caso William) "até agora eu não entendi pra que" é DÚVIDA sobre o que é, não cobrança de prazo
const RE_ATE_AGORA_DUVIDA = /\bate agora (eu )?(nao|n) (entendi|entendo|sei|compreendi|percebi)\b/g;
// (monitor 28/11, caso Julia) "Pago prazo de telefone" / "comprei a prazo" é AFIRMAÇÃO (conta paga), não pergunta de prazo
const RE_PAGO_PRAZO = /\b(pago|paguei|pagando|pagar|comprei|compro|parcelei) (a |o |no |em |por )?prazo\b/g;
// (monitor 02/12, caso Rodrigo) "até agora não ligar(am)" = cobra a LIGAÇÃO combinada que não aconteceu: não é prazo da análise; vai para o modelo (que sabe da ligação marcada)
const RE_COBRA_LIGACAO = /\b(lig\w*|telefon\w*)\b/;
const RE_PORTAB = /\bportabilidade\b/;
// (monitor 23/11, caso Genanci) "demora para cancelar?" = prazo do processo de cancelar os descontos, não da análise
const RE_PROCESSO = /\b(processo|ressarcimento|ressarcir|cartao|cartoes|revisao|juros|cancelar|cancelamento|cancela)\b/;
// (monitor 02/12, caso Débora) "quanto tempo demora para eles AVALIAREM meu processo" = prazo da ANÁLISE do caso dela (cliente em análise chama
//   o próprio caso de "processo"), não do processo judicial: a resposta é a da análise, não "seis a doze meses"
const RE_PROCESSO_EH_ANALISE = /\b(avali\w*|analis\w*|analise|olhar\w*|verific\w*|avaliac\w*)\b/;

export type RespostaFixa = 'cumprimento' | 'robo' | 'demora_portabilidade' | 'demora_processo' | 'demora_analise' | null;

export function classificarPergunta(textos: string[]): RespostaFixa {
  const ts = (textos ?? []).map(norm).filter(Boolean);
  if (!ts.length || ts.length > 3) return null;
  const t = ts.join(' ');
  if (t.length > 70) return null;
  if (RE_ROBO.test(t)) return 'robo';
  if (!RE_COBRA_LIGACAO.test(t) && RE_DEMORA.test(t.replace(RE_QUANDO_CONDICAO, ' ').replace(RE_ATE_AGORA_DUVIDA, ' ').replace(RE_PAGO_PRAZO, ' '))) return RE_PORTAB.test(t) ? 'demora_portabilidade' : RE_PROCESSO.test(t) && !RE_PROCESSO_EH_ANALISE.test(t) ? 'demora_processo' : 'demora_analise';
  if (!RE_COBRANCA_ESPERA.test(t) && ts.every(ehCumprimento)) return 'cumprimento';
  return null;
}

/** (monitor 12/11, caso Claudeci) "tudo bem" SEM saudação (oi/olá/bom dia...) logo depois de uma PERGUNTA da Iris ("Tudo bem pra você
 *  se eu te atender?") é a RESPOSTA à pergunta, não cumprimento: não leva a resposta fixa, segue o fluxo normal. */
export function tudoBemEhResposta(textos: string[], blocoEmpresa: string[]): boolean {
  const ts = (textos ?? []).map(norm).filter(Boolean);
  if (!ts.length || !ts.every((x) => /^tudo bem( .{0,12})?$/.test(x) && !x.includes('?'))) return false;
  return (blocoEmpresa ?? []).some((l) => l.includes('?'));
}

/** (monitor 10/12 21:15, caso Cristiano) a apresentação da Iris terminou numa PERGUNTA ("tem alguém na sua família que recebe do INSS?") e o
 *  cliente mandou "Oi" duas vezes: as duas levaram a resposta fixa "Oi, Cristiano! Tudo bem? Estou por aqui, qualquer dúvida é só me chamar."
 *  (mesma fala repetida, e a pergunta ficou no ar). Cumprimento com PERGUNTA da Iris pendente no bloco logo antes (fora o "Tudo bem?" da
 *  própria saudação) ou logo depois da mesma resposta fixa não leva a resposta fixa: segue o fluxo normal. */
export function cumprimentoNaoLevaFixa(blocoEmpresa: string[]): boolean {
  const b = (blocoEmpresa ?? []).join(' ');
  if (/estou por aqui, qualquer d[uú]vida [eé] s[oó] me chamar/i.test(b)) return true;
  // (varredura 11/12, casos Ana a7881db0, Luiz 5de16bef, Wagner 7ceec010) a última fala nossa foi uma PROMESSA ("já vou seguir com a sua análise,
  // só um instante", "vou verificar"): o "Oi" é o cliente cobrando a vez dele — a fixa
  // ("Estou por aqui, qualquer dúvida…") não anda o atendimento. Segue o fluxo normal.
  if (PROMESSA_NOSSA.test(b)) return true;
  return b.replace(/tudo bem\?/gi, ' ').includes('?');
}
const PROMESSA_NOSSA = /\b(j[aá] vou|vou (seguir|verificar|confirmar|conferir|olhar|ver)|s[oó] um instante|um instantinho|um momentinho|j[aá] (te )?(retorno|volto)|volto j[aá])/i;

const cap = (s: string): string => s.trim().replace(/^./, (c) => c.toUpperCase());
export function textoRespostaFixa(k: Exclude<RespostaFixa, null>, primeiroNome: string): string {
  const n = cap(primeiroNome ?? '');
  const v = n ? `, ${n}` : '';
  switch (k) {
    case 'cumprimento': return `Oi${v}! Tudo bem? Estou por aqui, qualquer dúvida é só me chamar.`;
    case 'robo': return 'Sou a Iris, assistente virtual da CAF. Eu te ajudo com o seu caso e, se preferir falar com uma pessoa, é só me pedir.';
    case 'demora_portabilidade': return `A portabilidade leva cerca de sete dias${v ? `, ${n}` : ''}. Assim que sair, a gente te avisa por aqui.`;
    case 'demora_processo': return `O processo para ressarcir e os cartões levam de seis a doze meses${v ? `, ${n}` : ''}, sem uma data específica. Assim que sair novidade, a gente te avisa por aqui.`;
    case 'demora_analise': return `Já tenho o que você mandou${v}. Logo mais um atendente vai te chamar para fazer a análise dos valores e te atender.`;
  }
}
