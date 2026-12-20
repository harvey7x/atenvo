// DDD 51 = ATENDIMENTO PRESENCIAL (dono 01/12): "QUANDO O DDD FOR 51, EU QUERO QUE A IRIS PERGUNTE SE O CLIENTE É DE PORTO ALEGRE E TENTE
// MARCAR UM HORÁRIO COM ELE DE FORMA PRESENCIAL, AÍ MARCA DIA E HORÁRIO E AVISA NO GRUPO."
// No lugar da pergunta da ligação, quem é do DDD 51 recebe a pergunta da VISITA (Porto Alegre ou região? dia e horário no escritório, o dia mais
// próximo). A resposta segue o fluxo da visita (iris_visita.ts → presencial na tela Presenciais + aviso no grupo). Não é da região / não pode ir →
// a pergunta da ligação de sempre. Só com iris_config.ddd51_presencial === true no número. PURO.
import { diaFalado, somaDias, vocativo, diaMaisProximo, JANELA_TXT, type Genero } from './iris_ligacao.ts';
import { ENDERECO_CAF } from './iris_visita.ts';

/** O número do cliente é do DDD 51 (com ou sem o 55 na frente). */
export function ehDDD51(telefone: string | null | undefined): boolean {
  const d = String(telefone ?? '').replace(/\D/g, '');
  const sem55 = d.length >= 12 && d.startsWith('55') ? d.slice(2) : d;
  return sem55.length >= 10 && sem55.startsWith('51');
}

const quando = (dia: string, hoje: string) => (dia === hoje || dia === somaDias(hoje, 1) ? diaFalado(dia, hoje) : diaFalado(dia, hoje, true));

/** A pergunta (no lugar da da ligação). `retomada` = a Iris volta só para isto (abre se apresentando). */
export function textoPerguntaPresencial(o: { primeiroNome: string; genero: Genero; agente?: string | null; retomada: boolean; hoje: string; agoraMin: number; feriados: Set<string> }): string {
  const v = vocativo(o.primeiroNome, o.genero);
  const quem = o.agente === 'henrique' ? 'o Henrique' : 'a Iris';
  const voce = o.genero === 'mulher' ? 'a senhora' : o.genero === 'homem' ? 'o senhor' : 'você';
  const d = diaMaisProximo(o.hoje, o.agoraMin, o.feriados);
  const pergunta = `${voce} é de Porto Alegre ou da região? Se for, a gente pode te atender pessoalmente no nosso escritório, na ${ENDERECO_CAF}. `
    + 'É um atendimento importante, porque é nele que a gente explica tudo com calma e tira todas as suas dúvidas.\n\n'
    + `Qual dia e horário ficam melhor? A gente atende de segunda a sexta, ${JANELA_TXT}. Pode ser já ${quando(d, o.hoje)}.`;
  if (o.retomada) return `Oi${v ? `, ${v}` : ''}! Aqui é ${quem}, da CAF. A sua documentação já está com a nossa equipe.\n\n${pergunta.replace(/^./, (c) => c.toUpperCase())}`;
  return `${v ? `${v.replace(/^./, (c) => c.toUpperCase())}, só` : 'Só'} mais uma coisa: ${pergunta}`;
}

/** A instrução a mais para o leitor da resposta (quem não é da região ou não pode ir = "forma":"mensagem" → vira a pergunta da ligação). */
export const NOTA_LEITURA_DDD51 = '\nATENÇÃO: a atendente perguntou se a pessoa é de PORTO ALEGRE OU DA REGIÃO e se pode vir ao escritório. "forma"="mensagem" se ela disser que NÃO é de Porto Alegre/da região, que mora longe, ou que não pode/não quer ir ao escritório.';

/** 01/12 (dono: "só para os clientes novos, tem que ser por ÁUDIO, depois que o cliente aceita a análise, antes da proposta"): a fala do áudio,
 *  logo depois do "vou fazer a sua análise". O endereço e o horário vão escritos embaixo (gancho). */
export function audioPresencialAnalise(o: { primeiroNome: string; genero: Genero; hoje: string; agoraMin: number; feriados: Set<string> }): { audio: string; texto: string } {
  const v = vocativo(o.primeiroNome, o.genero);
  const voce = o.genero === 'mulher' ? 'a senhora' : o.genero === 'homem' ? 'o senhor' : 'você';
  const pra = o.genero === 'mulher' ? 'pra senhora' : o.genero === 'homem' ? 'pro senhor' : 'pra você';
  const d = diaMaisProximo(o.hoje, o.agoraMin, o.feriados);
  const audio = `${v ? `${v.replace(/^./, (c) => c.toUpperCase())}, enquanto` : 'Enquanto'} eu faço a sua análise, me conta uma coisa: ${voce} é de Porto Alegre ou da região? `
    + 'Se for, a gente pode te atender pessoalmente no nosso escritório, no Centro Histórico, pra explicar tudo com calma e tirar todas as suas dúvidas. '
    + `Qual dia e horário ficam melhor ${pra}? Pode ser já ${diaFaladoAudio(d, o.hoje)}.`;
  const texto = `📍 ${ENDERECO_CAF}\nAtendimento de segunda a sexta, ${JANELA_TXT}.`;
  return { audio, texto };
}
/** No áudio, o dia sem a data entre parênteses (a voz leria "zero um barra doze"). */
function diaFaladoAudio(dia: string, hoje: string): string {
  if (dia === hoje) return 'hoje';
  if (dia === somaDias(hoje, 1)) return 'amanhã';
  return diaFalado(dia, hoje, true).replace(/ \(\d{2}\/\d{2}\)$/, '');
}
/** Não é da região / não quer ir — ANTES da proposta: a análise segue e a proposta sai normal. */
export function textoSegueAnalise(o: { primeiroNome: string; genero: Genero }): string {
  const v = vocativo(o.primeiroNome, o.genero);
  return `Sem problema${v ? `, ${v}` : ''}! Então eu sigo com a sua análise por aqui e já te mando o resultado.`;
}
/** A visita é para quem é NOVO: a sessão nasceu há até 3 dias. */
export const sessaoNova = (criadoEm: unknown, agoraMs: number): boolean => { const t = Date.parse(String(criadoEm ?? '')); return Number.isFinite(t) && agoraMs - t < 3 * 24 * 3_600_000; };
