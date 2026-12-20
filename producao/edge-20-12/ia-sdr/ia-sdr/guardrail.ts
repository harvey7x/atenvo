// Guardrail PÓS-Gemini da IA SDR — trava de CÓDIGO (não depende do modelo se comportar).
// NENHUMA mensagem gerada por IA vai ao cliente sem passar por saidaProibida().
//
// Lista do contrato (inegociável): R$, %, "taxa", "juros", "margem", "aprovado", "reprovado" e
// nome de banco. Diferente do guardrail do bot-runner (saidaSuja), aqui NÃO barramos "senha" —
// a etapa do gov.br PERGUNTA se a pessoa tem a senha (nunca pede a senha); barrar a palavra
// mataria a etapa 5. Puro (sem Deno/DB).

// Nomes com palavra comum ("caixa", "master", "pan") exigem contexto de banco para não barrar
// conversa normal ("caixa de som"). Os distintivos entram sozinhos.
// LIBERADAS (dono 17/09): Agibank, BMG, Facta, Mercantil, Crefisa — a IA agora PERGUNTA se o cliente
// tem empréstimo nessas 5 e precisa reconhecer a resposta ("tenho no BMG"), então elas NÃO são barradas.
// (valores/taxas/juros seguem bloqueados por outras regras.)
const BANCOS_DISTINTIVOS = [
  'bradesco', 'itau', 'itaú', 'santander',
  'banrisul', 'daycoval', 'inbursa', 'sicoob', 'sicredi', 'safra', 'banco do brasil', 'c6',
  'ole consignado', 'olé consignado', 'banco pan', 'banco master', 'caixa economica', 'caixa econômica',
  'nubank', 'cetelem', 'banco bv', 'digio', 'paraná banco', 'parana banco',
];

const REGRAS: Array<{ nome: string; re: RegExp }> = [
  { nome: 'valor_reais', re: /r\$/i },
  { nome: 'percentual', re: /\d+\s*(,\d+)?\s*%|\bpor\s*cento\b/i },
  { nome: 'taxa', re: /\btaxas?\b/i },
  { nome: 'juros', re: /\bjuros\b/i },
  { nome: 'margem', re: /\bmargem\b|\bmargens\b/i },
  { nome: 'aprovacao', re: /\baprovad[oa]s?\b|\breprovad[oa]s?\b/i },
  // aprovar/liberar CRÉDITO como promessa verbal (o adjetivo já é pego acima; a 'liberacao' pega o
  // tempo — aqui o VERBO aprovar + liberar valor/crédito, que escapavam ("quando aprovarem", "liberar valor")
  { nome: 'aprova_libera', re: /\baprov(?!eit)[ae]\w*\b|\blibera[rm]?\s+(um\s+)?(valor|cr[eé]dito|dinheiro|montante|empr[eé]stimo)\b/i },
  // dinheiro NUMÉRICO cru (sem R$): 187,50 · 1.500,00 · "3 mil" · "2 milhões" — promessa de valor escapava
  { nome: 'valor_numerico', re: /\b\d{1,3}(\.\d{3})*,\d{2}\b|\b\d+\s*mil\b|\bmilh(ão|ões|oes)\b/i },
  // valor por extenso ("mil reais", "quinhentos reais", "5 mil reais") — falso-positivo só custa
  // 1 reescrita, então barramos "reais" em qualquer forma (direção segura p/ compliance)
  { nome: 'valor_extenso', re: /\breais\b|\bconto[s]?\b|\bpila[s]?\b/i },
  // promessa de liberação / prazo ("cai amanhã", "libera hoje", "está garantido")
  { nome: 'liberacao', re: /\b(cai|sai|libera(d[oa]s?)?|deposita(d[oa]s?)?)\s+(em|at[ée]|hoje|amanh[ãa]|na\s+conta)\b/i },
  { nome: 'garantia', re: /\bgarantid[oa]s?\b/i },
  // promessa de resultado sem a palavra "garantido": "a liberação é certa", "crédito na certa",
  // "empréstimo certo". Alvo ESTREITO (substantivo de crédito + certeza) p/ não pegar "tá certo"/"pode ficar certo".
  { nome: 'promessa_certeza', re: /\b(libera[çc][ãa]o|cr[eé]dito|empr[eé]stimo|aprova[çc][ãa]o|dinheiro)\b[^.!?]{0,30}\b(cert[oa]|na\s+certa)\b/i },
  // eco/uso de CÓDIGO ou SENHA que o cliente mandou (2FA gov.br): a SDR nunca confirma receber nem usar.
  // "recebi o código", "já estou usando a senha", "apliquei o token". (Perguntar SE tem senha segue liberado — sem verbo de recebimento.)
  // (03/11: a SENHA do gov.br dos idosos a CAF ACEITA — só código/token/2FA, de uso único, seguem sem eco)
  { nome: 'eco_credencial', re: /\b(receb(i|emos|ido|ida)|peguei|uso|usando|utilizando|apliquei|inseri|coloquei|digitei)\b[^.!?]{0,30}\b(c[óo]digo|token|2fa|verifica[çc][ãa]o)\b/i },
];

/** Devolve o NOME da primeira violação (ou null se a saída está limpa). */
export function saidaProibida(txt: string, opts: { liberarDigio?: boolean } = {}): string | null {
  // "pré-aprovada/pré-aprovado" é LIBERADO (copy aprovada do dono no fluxo de empréstimo pós-CPF):
  // mascara ANTES de checar pra não bater em 'aprovacao'/'aprova_libera'. "aprovado" SOLTO segue barrado.
  // "revisão de juros (abusivos)" é o NOME do serviço (apresentação aprovada pelo dono em 02/11) — liberado; "juros" solto segue barrado.
  // 06/11: "100% tranquila/seguro" é só ênfase de conforto, não percentual de juros (54 bloqueios/dia gastavam reescrita à toa)
  const t = (txt ?? '').replace(/\b100\s*%\s*(tranquil[oa]s?|seguro|segura|sossegad[oa]|confiante|certo|certa)\b/gi, 'TRANQUILA').replace(/\bpr[eé]-?\s?aprovad[oa]s?\b/gi, 'PREOK').replace(/\brevis[ãa]o de juros( abusivos)?\b/gi, 'REVOK');
  for (const r of REGRAS) if (r.re.test(t)) return r.nome;
  const norm = t.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
  for (const b of BANCOS_DISTINTIVOS) {
    // 28/11 (dono): a portabilidade da CAF é pelo Digio e a Iris pode falar o nome (só com iris_config.proposta_v2)
    if (opts.liberarDigio && b === 'digio') continue;
    const bn = b.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
    if (new RegExp(`(^|[^a-z0-9])${bn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(norm)) {
      return `banco:${bn}`;
    }
  }
  return null;
}

// Fase 1.1: NÃO existe mais "resposta segura" estática — violação do guardrail pede REESCRITA ao
// modelo (1x); se persistir, a bolha é descartada. Frases fixas no caminho de conversa são
// proibidas (a única permitida é MSG_HANDOFF_FINAL, em prompts.ts).

/** O cliente está perguntando de valores/condições? (gatilho do contador de insistência) */
export function perguntaDeValores(txtCliente: string): boolean {
  const t = (txtCliente ?? '').toLowerCase();
  return /quanto\s+(eu\s+)?(consigo|recebo|sai|libera|vale)|qual\s+(o\s+)?valor|quanto\s+é|quanto\s+fica|\bjuros\b|\btaxa\b|quanto\s+tempo\s+(pra|para)\s+(sair|liberar|receber)|libera\s+quanto/i.test(t);
}
