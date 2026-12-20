// COBRANÇA ATIVA DA IRIS (dono 28/11): "o cliente parou de responder… 30 minutos… ela tem que ficar incomodando o cliente até ele responder…
// ficou sem mandar um documento: bota pressão… 'Dona Maria, estou esperando a senhora, quanto mais rápido a senhora for, a gente consegue
// liberar'… a pessoa não respondeu a qualificação: vai, pressiona". Hoje: 233 entraram, 61 qualificados, 59 propostas, 38 aceitaram, 25 fecharam.
// Régua (proposta, com limite por causa do risco de banimento do número): 5 cobranças crescentes medidas do SILÊNCIO do cliente —
// 30 min, 2 h, 6 h, 20 h (a manhã seguinte) e 36 h — só das 8h às 20h. Depois disso o Henrique (outro número) é quem tenta.
// PURO (sem Deno/DB). As frases são RASCUNHO até o "aprovo" do dono (copy literal). Só com iris_config.cobranca === true.

export type SituacaoCobranca = 'qualificacao' | 'proposta' | 'documentos';
export type Genero = 'homem' | 'mulher' | 'ambiguo';

/** Minutos de silêncio do cliente para cada cobrança (1ª a 5ª). */
export const REGUA_COBRANCA_MIN: readonly number[] = Object.freeze([30, 120, 360, 1200, 2160]);
export const COBRANCAS_MAX = REGUA_COBRANCA_MIN.length;

/** A n-ésima cobrança (0-based) já está vencida para este silêncio? */
export function cobrancaVencida(n: number, silencioMin: number): boolean {
  return n >= 0 && n < COBRANCAS_MAX && silencioMin >= REGUA_COBRANCA_MIN[n];
}

/** 01/12 (monitor, caso Ana Camara): o cron mede o silêncio desde a última fala do CLIENTE; se a Iris acabou de falar sozinha (proposta que
 *  chegou 2 h depois), a 1ª cobrança saía 1 min depois da pergunta. Quanto falta (ms) para a última fala da Iris completar o 1º degrau (30 min);
 *  0 = pode cobrar. */
export function esperaDesdeUltimaFala(ultimaFalaIrisMs: number, agoraMs: number): number {
  if (!ultimaFalaIrisMs) return 0;
  const falta = ultimaFalaIrisMs + REGUA_COBRANCA_MIN[0] * 60_000 - agoraMs;
  return falta > 0 ? falta : 0;
}

/** Em que ponto o cliente parou: documentos (aceitou e falta algo), proposta (recebeu e não respondeu) ou qualificação (pergunta no meio). */
export function situacaoCobranca(o: { aceitou: boolean; documentosCompletos: boolean; propostaPendente: boolean; etapa?: string | null }): SituacaoCobranca | null {
  if (o.aceitou) return o.documentosCompletos ? null : 'documentos';
  if (o.propostaPendente) return 'proposta';
  // 28/11 (monitor): sem aceite e sem proposta pendente, mas a conversa JÁ saiu da qualificação (passada para a equipe, coleta, gov.br) —
  // não existe "pergunta aqui de cima" para cobrar (Vanise, Eduardo, Michele e Vanesca receberam a cobrança depois de "o pessoal cuida de tudo").
  if (o.etapa && ETAPAS_SEM_PERGUNTA.has(o.etapa)) return null;
  return 'qualificacao';
}
const ETAPAS_SEM_PERGUNTA: ReadonlySet<string> = new Set(['conclusao', 'coleta_docs', 'triagem_govbr', 'extratos']);

/** O que falta, em palavras simples ("a foto da sua identidade, frente e verso", "uma conta de luz ou água no seu nome", "o seu e-mail"). */
export function faltaTexto(o: { identidadeOk: boolean; umLadoChegou: boolean; comprovanteOk: boolean; emailOk: boolean }): string {
  const itens: string[] = [];
  if (!o.identidadeOk) itens.push(o.umLadoChegou ? 'a foto do outro lado da sua identidade' : 'a foto da sua identidade, frente e verso');
  if (!o.comprovanteOk) itens.push('uma conta de luz ou de água no seu nome');
  if (!o.emailOk) itens.push('o seu e-mail');
  // 29/11 (dono: documentos UM DE CADA VEZ): a cobrança fala só do PRÓXIMO item que falta (identidade → comprovante → e-mail), nunca da lista
  return itens[0] ?? 'os documentos';
}

const cap = (s: string): string => (s ?? '').trim().replace(/^./, (c) => c.toUpperCase());
function trat(primeiroNome: string, genero: Genero): { voc: string; pron: string } {
  const n = cap(primeiroNome);
  const g = n ? genero : 'ambiguo';
  return { voc: g === 'mulher' ? `Dona ${n}` : g === 'homem' ? `Seu ${n}` : n, pron: g === 'mulher' ? 'a senhora' : g === 'homem' ? 'o senhor' : 'você' };
}
function saud(horaSP: number): string { return horaSP < 12 ? 'Bom dia' : horaSP < 18 ? 'Boa tarde' : 'Boa noite'; }

/** A mensagem da n-ésima cobrança (0-based), em TEXTO curto. RASCUNHO para o dono aprovar. */
export function textoCobranca(o: { situacao: SituacaoCobranca; n: number; primeiroNome: string; genero: Genero; falta: string; horaSP: number }): string {
  const t = trat(o.primeiroNome, o.genero);
  const quem = t.voc || 'Oi';
  const P = cap(t.pron);
  const f = o.falta;
  const tabela: Record<SituacaoCobranca, string[]> = {
    documentos: [
      `${quem}, estou esperando ${t.pron}. Falta só ${f} pra eu seguir com o seu caso. Consegue me mandar agora?`,
      `${quem}, quanto mais rápido ${t.pron} me mandar ${f}, mais rápido a gente consegue liberar o seu caso. Pode mandar por foto mesmo.`,
      `${quem}, ainda estou aguardando ${f}. Sem isso o seu caso fica parado aqui. Me manda assim que puder, que eu já adianto tudo.`,
      `${saud(o.horaSP)}${t.voc ? `, ${t.voc}` : ''}! O seu caso continua aqui esperando só ${f}. Me manda hoje que eu já dou andamento.`,
      `${quem}, essa é a última vez que eu te chamo por aqui. Se ainda quiser seguir, me manda ${f} que eu retomo na hora.`,
    ],
    proposta: [
      `${quem}, estou esperando a sua resposta. Podemos seguir com a portabilidade e a revisão dos seus empréstimos?`,
      `${quem}, quanto mais rápido ${t.pron} me confirmar, mais rápido a gente consegue liberar. Posso seguir com o seu caso?`,
      `${quem}, ainda estou aguardando só o seu sim pra dar andamento. ${P} quer seguir?`,
      `${saud(o.horaSP)}${t.voc ? `, ${t.voc}` : ''}! A sua proposta continua aqui me esperando. Me responde que eu já sigo com tudo hoje.`,
      `${quem}, essa é a última vez que eu te chamo por aqui. Se ainda quiser seguir com a portabilidade e a revisão, é só me responder "quero".`,
    ],
    qualificacao: [
      `${quem}, estou esperando ${t.pron} pra continuar a sua análise. Me responde a pergunta aqui de cima?`,
      `${quem}, falta pouquinho pra eu terminar a sua análise. Quanto mais rápido ${t.pron} me responder, mais rápido a gente consegue liberar.`,
      `${quem}, a sua análise está parada esperando a sua resposta. Me responde aqui que eu continuo agora.`,
      `${saud(o.horaSP)}${t.voc ? `, ${t.voc}` : ''}! Ainda dá tempo de terminar a sua análise hoje. É só me responder a pergunta de cima.`,
      `${quem}, essa é a última vez que eu te chamo por aqui. Se ainda quiser fazer a sua análise, é só me responder "quero".`,
    ],
  };
  const lista = tabela[o.situacao];
  return lista[Math.max(0, Math.min(lista.length - 1, o.n))];
}

/** 29/11 (dono): "o Henrique/Iris tem que saber fazer follow-up… manda um áudio, fala: olha, seu Claudemir, eu quero dar agilidade ao seu caso.
 *  O senhor teria um tempinho agora? Consegue mandar a documentação necessária para que eu já deixe tudo alinhado já com o pessoal? Sempre tem que
 *  apressar o cliente". A 1ª cobrança vai em ÁUDIO com essa fala (o texto é o mesmo, se a voz falhar). */
export function audioCobranca(o: { situacao: SituacaoCobranca; primeiroNome: string; genero: Genero; falta: string }): string {
  const t = trat(o.primeiroNome, o.genero);
  const abre = `Olha${t.voc ? `, ${t.voc.replace(/^D/, 'd').replace(/^S/, 's')}` : ''}, eu quero dar agilidade ao seu caso. ${cap(t.pron === 'você' ? 'você teria' : `${t.pron} teria`)} um tempinho agora?`;
  const pede = o.situacao === 'documentos'
    ? ` Consegue me mandar ${o.falta}, pra eu já deixar tudo alinhado com o pessoal?`
    : o.situacao === 'proposta'
      ? ' Me confirma se a gente pode seguir, pra eu já deixar tudo alinhado com o pessoal?'
      : ' Me responde a pergunta aqui de cima, pra eu já deixar tudo alinhado com o pessoal?';
  return abre + pede;
}
