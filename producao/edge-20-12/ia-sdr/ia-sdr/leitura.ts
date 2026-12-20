// Leitura de documentos da COLETA — regras PURAS (sem rede/banco), testáveis no harness.
//
// Incidente 05/10 (canal EMPRÉSTIMO): a extracao_lote cortava em finish_max_tokens (87x em 7d, 29
// sessões, ~20% das leituras desde 15/09). O lote que falhava era PEQUENO (quase sempre 1 foto de
// ~80–250KB ou 1 PDF) e vinha logo depois de a IA pedir o COMPROVANTE DE RESIDÊNCIA — não era tamanho
// de lote: era o modelo entrando em LOOP ao ler conta (toda leitura >1000 tokens desde 15/09 tinha
// comprovante). Com temperatura 0 o caminho é guloso: o MESMO pedido repetido dá o MESMO loop
// (88c19424: 10 de 10). O turno lançava FalhaTecnica, o processarSessao reagendava 90s e refazia IGUAL,
// 5x (~10 min de silêncio), e então fazia o handoff silencioso 'falha_leitura_docs'. Mesma classe:
// PDF de conta (Claro / distribuidora) que a API recusa com 400 INVALID_ARGUMENT (3d999f53, 8ebe82c7).
//
// Regra agora: erro DETERMINÍSTICO de leitura não volta pro laço de falha técnica — o próprio turno
// troca de estratégia (1 arquivo por chamada, saída enxuta, outra amostragem) e, se UM arquivo ainda
// assim não sai, ele cai no caminho que já existe para "foto que não abriu" (pede reenviar 1x; na 2ª,
// chama um colega com mensagem ao cliente).

/** Teto de saída do LOTE. Desde 15/09 (sem thinking): leitura normal máx ~320 tokens; tudo acima de
 *  2048 é loop (sobrevivente ou não). Antes, com 8192, o loop queimava ~8k tokens (~30s, perto do
 *  timeout de 45s) antes de falhar. */
export const MAX_TOKENS_LOTE = 2048;
/** Teto por ARQUIVO no fallback. NÃO baixar para 1024: se o thinking voltar (como até 14/09 — o teto
 *  conta os tokens de pensamento), 21% das leituras de 1 foto SEM comprovante passavam de 1024 e só
 *  0,4% de 2048; com 1024 o fallback viraria uma máquina de "arquivo não abriu". */
export const MAX_TOKENS_ARQUIVO = 2048;
/** Amostragem do fallback: temperatura padrão do Gemini 3. A documentação do Google desaconselha
 *  temperatura < 1.0 nos modelos 3.x (pode causar LOOP) — e repetir com a MESMA temperatura 0 é
 *  justamente o que reproduzia o erro. */
export const TEMPERATURA_ARQUIVO = 1.0;

/** Erro de leitura que NÃO muda repetindo o MESMO pedido: corte pelo teto de saída (loop), 400 de
 *  argumento (arquivo que a API não aceita: PDF protegido por senha/corrompido), JSON inválido que
 *  sobreviveu ao retry, bloqueio / finish diferente de STOP.
 *  Classifica pelo PREFIXO (como o erroRetryavel do gemini.ts), NUNCA por substring do corpo: um 400 cujo
 *  corpo cite "timeout" continua sendo 400. Sobrecarga, timeout, rede, 429/5xx, 404 de modelo, storage
 *  e chave NÃO entram — seguem o caminho de espera do processarSessao. 400 de CHAVE/PROJETO (API key
 *  inválida, região/precondição) também não: não é o arquivo, repetir por arquivo só queima chamada. */
export function ehFalhaDeterministicaLeitura(msg: string): boolean {
  // tira o "<finalidade>: " que o geminiSessao põe na frente (extracao_lote: / extracao_arquivo:)
  const m = String(msg ?? '').toLowerCase().replace(/^extracao_[a-z_]+:\s*/, '');
  const http = /^gemini (\d{3}):/.exec(m);
  if (http) return http[1] === '400' && !/api[ _]?key|failed_precondition|location is not supported|billing/.test(m);
  return /^(finish_|block_|parse_falhou)/.test(m);
}

export interface LeituraMesclada {
  identidades: Array<Record<string, unknown>>;
  comprovante: Record<string, unknown> | null;
  selfie: boolean;
  outros: number;
  ilegiveis: number;
}

/** Mescla as leituras POR ARQUIVO no MESMO formato do lote. `null` = arquivo que não deu para ler.
 *  - identidades: concatenadas, SEM fundir — o consumidor CONTA fotos (2 = completo), então frente e
 *    verso em itens separados creditam igual ao lote (fundir por flag perderia o 2º lado quando o
 *    modelo chuta "frente" nas duas fotos).
 *  - comprovante: entre os presentes, prefere dados_completos e, empatado, o de MÊS MAIS RECENTE (no
 *    lote o modelo escolhe um só; aqui, pegar o 1º faria pedir "uma mais recente" quando a pessoa
 *    mandou a antiga e a nova juntas). Sem mês legível conta como o mais antigo.
 *  - selfie: OU; outros: soma. */
export function mesclarLeiturasPorArquivo(leituras: Array<Record<string, unknown> | null>): LeituraMesclada {
  const identidades: Array<Record<string, unknown>> = [];
  const comprovantes: Array<Record<string, unknown>> = [];
  let selfie = false;
  let outros = 0;
  let ilegiveis = 0;
  for (const j of leituras) {
    if (!j || typeof j !== 'object') { ilegiveis++; continue; }
    const ids = (j as { identidades?: unknown }).identidades;
    if (Array.isArray(ids)) for (const i of ids) if (i && typeof i === 'object') identidades.push(i as Record<string, unknown>);
    const c = (j as { comprovante?: unknown }).comprovante;
    if (c && typeof c === 'object' && (c as { presente?: unknown }).presente === true) comprovantes.push(c as Record<string, unknown>);
    if ((j as { selfie?: unknown }).selfie === true) selfie = true;
    outros += Number((j as { outros_arquivos?: unknown }).outros_arquivos ?? 0) || 0;
  }
  const idxMes = (c: Record<string, unknown>): number => {
    const mes = Number(c.mes_referencia), ano = Number(c.ano);
    return mes >= 1 && mes <= 12 && ano > 2000 ? ano * 12 + mes : -1;
  };
  const ordenados = comprovantes
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (Number(b.c.dados_completos === true) - Number(a.c.dados_completos === true))
      || (idxMes(b.c) - idxMes(a.c)) || (a.i - b.i));
  const comprovante = ordenados[0]?.c ?? null;
  return { identidades, comprovante, selfie, outros, ilegiveis };
}
