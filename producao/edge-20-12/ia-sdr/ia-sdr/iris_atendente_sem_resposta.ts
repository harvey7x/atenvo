// ATENDENTE SEM RESPOSTA (dono 28/11, via sessão principal): o atendente assumiu o cliente e ficou mais de 4 h sem responder; o cliente
// continua escrevendo. A fila de retomada (iris_sem_resposta_tick → iris_assumir_enfileirar → iris_retomada_lote) devolve a vez à Iris.
// Nesse caso ela NÃO segue o funil: se apresenta, pede desculpa porque um dos nossos atendentes não respondeu, ENTENDE o que o cliente
// quer e REPASSA no grupo da equipe (RPC equipe_aviso_enfileirar → grupo "DOCUMENTOS CLIENTES CAF" pelo MURILLO CHIP, marcando o
// atendente), dizendo ao cliente que repassou. Só com iris_config.atendente_sem_resposta === true.
// PURO (sem Deno/DB): o index decide quando e envia. As FALAS são RASCUNHO até o "aprovo" do dono (copy literal).

const norm = (s: string): string => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
  .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

// o que NÃO diz o que a pessoa quer: cumprimento, cortesia e cobrança de resposta ("alguém aí?", "ninguém responde")
const RE_VAZIO = /\b(oi+|ola|opa|e ai|bom dia|boa tarde|boa noite|tudo bem|tudo bom|ok|okay|obrigad[oa]|alguem|ninguem|ai|aqui|responde\w*|resposta|retorno|retornar|aguard\w*|esper\w*|cade|ate agora|ainda|nada|me|meu|minha|por favor|pfv|pf|favor|tem|nao|sim|voces|vcs|voce|vc|o|a|os|as|de|do|da|e|que|pra|para|com|um|uma|ja|so|mais|hoje|agora|moca|moço|moco|senhora?|amiga?|querida?)\b/g;

/** O cliente já disse O QUE quer? (sobram palavras de conteúdo depois de tirar cumprimento, cortesia e cobrança) */
export function pedidoClaro(textos: string[]): boolean {
  const resto = norm((textos ?? []).join(' ')).replace(RE_VAZIO, ' ').replace(/\s+/g, ' ').trim();
  const palavras = resto.split(' ').filter((w) => w.length >= 3);
  return palavras.length >= 2 && resto.length >= 10;
}

/** O que vai no grupo, em até 240 caracteres: as falas do cliente SEM CPF, telefone, senha ou código (nada de credencial no grupo). */
export function resumoSeguro(textos: string[], temAudio: boolean): string {
  const juntos = (textos ?? []).map((t) => String(t ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' / ');
  let r = juntos
    .replace(/\b(senha|codigo|código|token|login)\b\s*[:=]?\s*\S+/gi, '$1 [omitida]')
    .replace(/\d[\d.\-\/\s]{4,}\d/g, '•••');
  if (temAudio) r = r ? `${r} / mandou áudio (ouvir na conversa)` : 'mandou áudio (ouvir na conversa)';
  return r.length > 240 ? `${r.slice(0, 237).trimEnd()}…` : r;
}

const cap = (s: string): string => (s ?? '').trim().replace(/^./, (c) => c.toUpperCase());
/** "o Luiz" / "a Juliana" / "o nosso time" (sem nome de atendente) — pelo gênero do primeiro nome. */
export function quemAtende(nome: string, genero: 'homem' | 'mulher' | 'ambiguo'): { artigo: string; pron: string } {
  const n = cap(nome);
  if (!n) return { artigo: 'o nosso time', pron: 'ele' };
  return genero === 'mulher' ? { artigo: `a ${n}`, pron: 'ela' } : { artigo: `o ${n}`, pron: 'ele' };
}

export type PassoAtendente = 'perguntar' | 'repassou' | 'repassou_depois';
export interface FalaAtendente { audio: string; gancho: string; texto: string }
/** As falas de cada passo (RASCUNHO). `texto` = a mesma ideia escrita (sai se a voz falhar ou no passo só de texto). */
export function falasAtendenteSemResposta(o: { passo: PassoAtendente; primeiroNome: string; atendente: string; generoAtendente: 'homem' | 'mulher' | 'ambiguo' }): FalaAtendente {
  const n = cap(o.primeiroNome);
  const oi = n ? `Oi, ${n}!` : 'Oi!';
  const q = quemAtende(o.atendente, o.generoAtendente);
  if (o.passo === 'perguntar') {
    const audio = `${oi} Aqui é a Iris, atendente virtual da CAF. Peço desculpa, um dos nossos atendentes não te respondeu ainda. `
      + `Eu posso te ajudar: me conta o que você precisa, que eu já passo pra ${q.pron === 'ela' ? 'ela' : q.artigo === 'o nosso time' ? 'o nosso time' : 'ele'}.`;
    return { audio, gancho: 'O que você precisa?', texto: audio };
  }
  if (o.passo === 'repassou') {
    const audio = `${oi} Aqui é a Iris, atendente virtual da CAF. Peço desculpa, ${q.artigo} não conseguiu te responder ainda. `
      + `Eu já vi a sua mensagem e já passei o seu recado pra ${q.artigo === 'o nosso time' ? 'o nosso time' : q.pron}, que vai te responder por aqui.`;
    return { audio, gancho: '', texto: audio };
  }
  const texto = `Obrigada${n ? `, ${n}` : ''}! Já passei o seu recado para ${q.artigo}, que vai te responder por aqui.`;
  return { audio: '', gancho: '', texto };
}
