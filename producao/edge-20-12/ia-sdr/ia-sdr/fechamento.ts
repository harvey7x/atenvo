// FECHAMENTO (02/11, dono): a ÚLTIMA mensagem da conversa é sempre da Iris. Ela fecha com afirmação (nunca pergunta) e, se o cliente
// ainda responder (ok, obrigado, até), manda uma despedida curta — no máximo 1 por conversa por dia (dono 03/11: "fica mandando até logo toda hora") (sem ping-pong).
// Textos APROVADOS pelo dono em 02/11 (copy literal).
export type CategoriaCortesia = 'ok' | 'obrigado' | 'ate';
export const MAX_DESPEDIDAS_DIA = 1;

const norm = (s: string): string => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const RE_OBRIGADO = /\b(obrigad[oa]s?|obg|valeu|agrade[cç]o|grat[oa]s?|brigad[oa])\b/;
// (03/11: "bom dia/boa tarde/boa noite" NÃO é despedida — é CUMPRIMENTO: respondê-lo com "Até mais" foi o erro do Marcos, Marta, Neiva, Claudia…)
// (monitor 06/12 11:40, Nina) "Tá bom | Igualmente bom domingo" (retribuindo o voto da Iris) não era cortesia → o modelo respondeu com a 4ª despedida do dia.
const RE_ATE = /\b(ate (amanha|logo|mais|breve|la|segunda|terca|quarta|quinta|sexta)|ate|tchau|abraco|fica com deus|deus abencoe|bom fim de semana|igualmente)\b/;
const RE_CUMPRIMENTO = /\b(bom dia|boa tarde|boa noite|oi|ola|opa|e ai)\b/;
// (03/11: "sim", "isso", "pode ser", "não" são RESPOSTAS, não cortesia — "Sim revisão de juros | Sim" levou "Tudo certo, até logo" e a proposta não saiu)
const RE_OK = /^(ok+|okay|tudo bem|tudo certo|tudo tranquilo|tranquilo|ta bom|ta certo|ta|certo|certinho|beleza|blz|combinado|fechado|perfeito|entendi|entendido|show|sem duvidas?|joia|otimo|maravilha|ok obrigad[oa])( entao)?$/; // (monitor 01/12, Mathias) "Perfeito então"
// o que NÃO é cortesia: pergunta, pedido novo, número, e-mail
// (04/11: reclamação NÃO é cortesia — "até agora ninguém me chamou" levou "Tudo certo, Fabiana! Até logo.")
// (10/11: com erro de digitação também — "Até Aqora ninquem falou comigo" levou "Até mais, Rosane!")
const RE_NAO_CORTESIA = /\?|@|\d{3,}|\b(quando|como|qual|quais|onde|quanto|quanta|preciso|quero|gostaria|pode|poderia|consegue|ajuda|duvida|problema|mudei|trocar|cancel|senha|documento|foto|ningu\w*|ninqu\w*|aqora|falou|falaram|ligou|ligaram|atendeu|demora\w*|demorando|esperando|espero|aguardo|ainda|agora|nada|chamou|chamar|retorno|resposta|cade|enrol\w*|ja mandei|ja enviei)\b/;

/** Todas as mensagens do cliente neste turno são só cortesia? Devolve a categoria da despedida (ou null → atendimento normal). */
export function classificarCortesia(textos: string[]): CategoriaCortesia | null {
  // (23/11, Tiane) o "?" some na normalização: "Obg" de ontem + "?" de hoje (cobrando retorno) levou "Por nada… Até breve". Pergunta nunca é cortesia.
  if ((textos ?? []).some((s) => String(s ?? '').includes('?'))) return null;
  const ts = (textos ?? []).map(norm).filter(Boolean);
  if (!ts.length || ts.length > 4) return null;
  let cat: CategoriaCortesia = 'ok';
  for (const t of ts) {
    if (t.length > 30 || RE_NAO_CORTESIA.test(t) || RE_CUMPRIMENTO.test(t)) return null;
    if (RE_OBRIGADO.test(t)) cat = 'obrigado';
    else if (RE_ATE.test(t)) { if (cat !== 'obrigado') cat = 'ate'; }
    else if (!RE_OK.test(t)) return null;
  }
  return cat;
}

// (12/11, Izoldi) o nome do contato às vezes vem com a frase de quem respondeu o robô ("É minha mãe Izoldi …") e a Iris
// chamava a cliente de "É" ("Por nada, É!"). Pula as palavras de ligação/parentesco do começo e fica com o 1º nome de verdade.
const PULA_NOME = new Set(['e', 'eu', 'sou', 'me', 'chamo', 'meu', 'minha', 'nome', 'mae', 'pai', 'filho', 'filha', 'esposa', 'esposo',
  'marido', 'mulher', 'avo', 'vo', 'tia', 'tio', 'irma', 'irmao', 'sogra', 'sogro', 'o', 'a', 'da', 'do', 'de', 'aqui', 'oi', 'ola', 'sr', 'sra', 'dona', 'senhor', 'senhora',
  // (monitor 08/12 11:36, "Na facta") no funil, à pergunta do nome, respondeu onde tem o empréstimo → apresentação fixa em áudio "Oi, Na! Aqui é a Iris…".
  // Preposição no começo não é nome: pula (a palavra seguinte, a financeira, já cai no NAO_NOME).
  'na', 'no', 'nas', 'nos', 'em']);
const NAO_NOME = new Set(['vcs', 'vc', 'voces', 'voce', 'ja', 'sim', 'nao', 'quero', 'queria', 'gostaria', 'preciso', 'bom', 'boa', 'dia', 'tarde', 'noite',
  'ok', 'obrigado', 'obrigada', 'tudo', 'bem', 'tenho', 'posso', 'como', 'quanto', 'qual', 'onde', 'quando', 'trabalham', 'fazem', 'fasem', 'cliente', 'contato',
  // (monitor 04/12 16:15, Miriam) no funil do JUROS, à pergunta do CPF, ela escreveu "Pego auxílio" e o robô guardou isso como nome → "Pego"
  'pego', 'recebo', 'ganho', 'auxilio', 'bolsa', 'bpc', 'loas',
  // (monitor 04/12 15:20, "Bmg") o perfil do WhatsApp (e o nome que o robô guardou) era o nome de uma FINANCEIRA/banco → "Bmg, recebi o seu documento…"
  'bmg', 'facta', 'agibank', 'mercantil', 'crefisa', 'banrisul', 'inss', 'caixa', 'bradesco', 'itau', 'santander', 'digio', 'nubank', 'daycoval', 'safra',
  // (monitor 07/12 15:40, "loja magia da limpeza") perfil do WhatsApp de um COMÉRCIO (telefone da loja da filha) → "Olha, dona Loja, eu dei uma olhada aqui…"
  'loja', 'lojas', 'mercado', 'mercadinho', 'comercio', 'comercial', 'distribuidora', 'oficina']);
export function primeiroNome(nome: string | null | undefined): string {
  const ws = String(nome ?? '').trim().split(/\s+/).filter(Boolean);
  // (monitor 05/12 19:49) perfil do WhatsApp "." / emoji → a insistência saiu "., passando de novo…". Palavra sem nenhuma letra não é nome.
  const w0 = ws.find((x) => !PULA_NOME.has(norm(x)) && /\p{L}/u.test(x));
  // (monitor 07/12 09:40, "Janice.Teresinha.lima.da.") perfil do WhatsApp com PONTO no lugar do espaço → "Janice.Teresinha.lima.da., enquanto eu
  // faço a sua análise…" e "Sem problema, Janice.Teresinha.lima.da.!". Ponto entre letras separa nomes: vale o que vem antes do 1º ponto.
  let w = w0 && /\p{L}{2}\.\p{L}/u.test(w0) ? w0.split('.')[0] : w0;
  // (monitor 01/12, "marlimendes230715") apelido do WhatsApp sem nome informado no funil → a Helena escreveu "Oi, Marlimendes230715!".
  // Palavra com número/@/_ não é nome: sem nome ("Oi! Tudo bem?…").
  if (!w || /[0-9@_]/.test(w)) return '';
  // (monitor 07/12 14:07, "MARI🔥🔮") emoji grudado no nome → "MARI🔥🔮, só mais uma coisa: um dos nossos atendentes vai te ligar…". Fica só a parte de letras.
  w = w.replace(/[^\p{L}\p{M}'’.-]+/gu, '');
  if (!w) return '';
  // (monitor 04/12 16:15, "taliadutrasantos") apelido do WhatsApp SEM número: uma palavra só, tudo minúsculo e comprida (nome+sobrenomes colados)
  // → a Helena abriu com "Oi, Taliadutrasantos!" e "Taliadutrasantos, eu tenho uma notícia…". Palavra única minúscula com 12+ letras = apelido, sem nome.
  if (ws.length === 1 && w.length >= 12 && w === w.toLowerCase()) return '';
  // (monitor 04/12 12:15, "Vcs dao da onde" / "Vcs são de onde qual cidade.?" / "Vcs fasem empréstimo…") o perfil do WhatsApp é uma FRASE
  // (a pergunta que a pessoa ia fazer) → o Henrique abriu com "Oi, Vcs, boa tarde!". Palavra de frase no lugar do 1º nome = sem nome.
  if (NAO_NOME.has(norm(w))) return '';
  return w;
}

// (22/11, Manoela) o número já tinha passado pelo robô em setembro com OUTRO nome ("Daniel …", nome_fonte='bot'); agora quem fala é a
// Manoela, que informou o nome dela no funil e ainda avisou "não sou Daniel" — e a Iris seguiu com "seu Daniel / o senhor" na proposta.
// O robô (bot_coletar_nome) só troca o nome do cadastro quando ele é genérico/whatsapp; nos demais guarda o informado em
// dados_qualificacao.nome_completo e marca nome_divergente. Regra: nome de cadastro que veio de um funil ANTIGO do robô perde para
// o nome que a pessoa informou AGORA (1º nome diferente). Nome posto à mão pelo atendente (fonte 'manual') continua mandando.
// (monitor 04/12 11:50, Vitor Hugo) no funil, em vez do nome, a pessoa escreveu uma FRASE ("O beneficio nao e meu e do meu filho sou
// reprezentante legal dele") → nome_divergente=true e o Henrique abriu com "Oi, Beneficio!". Nome informado é nome só se parecer nome:
// tem letra, não tem número/@/_, até 5 palavras e nenhuma palavra de frase ("nao", "sou", "meu"…). Senão vale o cadastro. PURO.
const PALAVRA_DE_FRASE = new Set(['nao', 'sou', 'meu', 'minha', 'dele', 'dela', 'quero', 'tenho', 'recebo', 'beneficio', 'aposentad', 'pensao', 'emprestimo',
  'vcs', 'vc', 'voces', 'voce', 'trabalham', 'fazem', 'fasem', 'onde',   // 04/12 12:15: "Vcs dao da onde" também não é nome informado
  'pego', 'ganho', 'auxilio', 'bolsa', 'bpc', 'loas']);   // 04/12 16:15 (Miriam): "Pego auxílio" no lugar do nome → a Iris chamou de "Pego" e tratou por "o senhor"
export function pareceNome(informado: string | null | undefined): boolean {
  const s = String(informado ?? '').trim();
  if (!/[A-Za-zÀ-ÿ]/.test(s) || /[0-9@_]/.test(s)) return false;
  const ws = norm(s).split(' ').filter(Boolean);
  if (!ws.length || ws.length > 5) return false;
  return !ws.some((w) => PALAVRA_DE_FRASE.has(w) || w.startsWith('aposentad'));
}

export function nomeDoAtendimento(cadastro: string | null | undefined, fonte: string | null | undefined, dadosQualif: unknown): string {
  const atual = String(cadastro ?? '');
  if (fonte !== 'bot') return atual;
  const dq = (dadosQualif ?? {}) as Record<string, unknown>;
  const informado = typeof dq.nome_completo === 'string' ? dq.nome_completo.trim() : '';
  if (dq.nome_divergente !== true || !pareceNome(informado)) return atual;
  const pi = primeiroNome(informado);
  if (!pi || norm(pi) === norm(primeiroNome(atual))) return atual;
  return informado;
}

// (monitor 28/11, "Iba") cadastro com nome posto à mão ("Sueli …", fonte 'manual'); quem fala informou outro nome no funil ("Iba …") e
// ainda escreveu 2× "Meu nome é Iba …" — a Iris respondeu "já anotei o seu nome certinho" e seguiu com "Sueli". O nome manual continua
// mandando, MENOS quando a própria pessoa DECLARA o nome nesta conversa ("meu nome é X" / "me chamo X") e ele bate com o informado no funil.
export function nomeDeclarado(cadastro: string | null | undefined, dadosQualif: unknown, falasCliente: string[]): string {
  const atual = String(cadastro ?? '');
  const dq = (dadosQualif ?? {}) as Record<string, unknown>;
  const informado = typeof dq.nome_completo === 'string' ? dq.nome_completo.trim() : '';
  if (dq.nome_divergente !== true || !pareceNome(informado)) return atual;
  const pi = norm(primeiroNome(informado));
  if (!pi || pi === norm(primeiroNome(atual))) return atual;
  const re = new RegExp(`\\b(?:meu nome (?:e|eh)|me chamo)\\s+${pi}\\b`);
  return (falasCliente ?? []).some((f) => re.test(norm(f))) ? informado : atual;
}

// (monitor 29/11 18h30, "mariapasa62") cadastro com o APELIDO do WhatsApp (tem número/@/_ ou nenhuma letra) e a pessoa informou o nome no funil
// ("Maria de Lourdes Pasa") → a Iris escreveu "Perfeito, Mariapasa62!". Apelido não é nome: vale o informado no funil.
export function nomeSemApelido(cadastro: string | null | undefined, dadosQualif: unknown): string {
  const atual = String(cadastro ?? '');
  // (monitor 05/12 08:35, "louizesgrissman") apelido SEM número (palavra única minúscula comprida, frase, financeira — primeiroNome vazio) e ele
  // informou "Luis carlos…" no funil → a fala fixa da visita saiu "Louizesgrissman, enquanto eu faço a sua análise…". Sem nome usável = apelido.
  if (/[A-Za-zÀ-ÿ]/.test(atual) && !/[0-9@_]/.test(atual) && primeiroNome(atual)) return atual;
  const dq = (dadosQualif ?? {}) as Record<string, unknown>;
  const informado = typeof dq.nome_completo === 'string' ? dq.nome_completo.trim() : '';
  return pareceNome(informado) && primeiroNome(informado) ? informado : atual;
}

// (monitor 04/12 15:20, "Bmg") cadastro e funil com o nome de uma financeira ("Bmg"); a identidade lida trazia "MIGUEL SERGIO …" e o modelo já
// dizia "seu Miguel", mas as falas FIXAS saíram "Bmg, recebi o seu documento…". Cadastro SEM nome usável (frase, apelido, financeira) + o nome
// legível no documento de identidade do PRÓPRIO beneficiário = o nome do documento (em maiúsculas/minúsculas normais). Cadastro com nome fica
// como está (apelido de uso vale); nome posto à mão pelo atendente ('manual') e beneficiário FAMILIAR (o documento pode ser do titular) não entram. PURO.
export function nomePeloDocumento(cadastro: string | null | undefined, docs: unknown, beneficiario: unknown, fonte?: string | null): string {
  const atual = String(cadastro ?? '');
  if (fonte === 'manual' || beneficiario === 'familiar') return atual;
  if (primeiroNome(atual)) return atual;
  const dp = ((docs ?? {}) as { doc_pessoal?: { nome?: unknown } }).doc_pessoal;
  const nomeDoc = typeof dp?.nome === 'string' ? dp.nome.trim() : '';
  if (!pareceNome(nomeDoc) || !primeiroNome(nomeDoc)) return atual;
  const MINUSCULA = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
  return nomeDoc.toLowerCase().split(/\s+/).filter(Boolean)
    .map((w, i) => (i > 0 && MINUSCULA.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
}

// (23/11, Zilmar) contato salvo pelo funil como "Já dei" → o gênero pelo nome dava MULHER; o cliente escreveu "É senhor" 4 vezes e a Iris
// seguiu com "a senhora / dona". Regra: o que a PESSOA declara sobre si ("é senhor", "sou homem", "não sou senhora") manda sobre o
// palpite pelo nome. Só mensagem curta que COMEÇA pela declaração (ou a negação explícita); a última declaração vale.
// (monitor 27/11, Dunai) nome sem gênero pelo IBGE + "Minha esposa tá recebendo…" → o modelo alternou "o senhor"/"a senhora" 5 vezes.
// Quem fala de "minha esposa/minha mulher" é homem; de "meu marido/meu esposo" é mulher. Vale SÓ quando não há declaração direta.
export function generoDeclarado(falasCliente: string[]): 'homem' | 'mulher' | null {
  let g: 'homem' | 'mulher' | null = null;
  let conjuge: 'homem' | 'mulher' | null = null;
  for (const f of falasCliente ?? []) {
    const t = norm(f);
    if (!t) continue;
    if (t.length <= 200) {
      if (/\bminha (?:esposa|mulher)\b/.test(t)) conjuge = 'homem';
      else if (/\bmeu (?:marido|esposo)\b/.test(t)) conjuge = 'mulher';
    }
    if (t.length > 40) continue;
    if (/\bnao (?:e|eh|sou) (?:uma |a )?(?:senhora|mulher|dona)\b/.test(t)) g = 'homem';
    else if (/\bnao (?:e|eh|sou) (?:um |o )?(?:senhor|homem)\b/.test(t)) g = 'mulher';
    // (monitor 02/12 09:40) "Eu sou uma senhora não senhor" não casava (começa por "eu") e o tratamento voltou a "o senhor"
    else if (/^(?:eu )?(?:e|eh|sou) (?:um |o )?(?:senhor|homem)\b/.test(t)) g = 'homem';
    else if (/^(?:eu )?(?:e|eh|sou) (?:uma |a )?(?:senhora|mulher)\b/.test(t)) g = 'mulher';
  }
  return g ?? conjuge;
}

// (monitor 30/11 11:10, Wagner) nome fora da régua do IBGE ("Wagner" termina em -r) = 'ambiguo' → o áudio GRAVADO do roteiro da senha (T90–T92,
// no feminino) saiu para um homem que a Iris já vinha chamando de "seu Wagner / o senhor", e o modelo seguiu com "a senhora" no T92.
// Gênero incerto pelo nome → vale o tratamento que a PRÓPRIA Iris já usou na conversa (só falas dela, não os áudios fixos), se for de um lado só. PURO.
export function generoPeloTratamento(transcript: string | null | undefined): 'homem' | 'mulher' | null {
  let h = 0, m = 0;
  for (const l of String(transcript ?? '').split('\n')) {
    if (!l.startsWith('[você] ') || l.startsWith('[você] (')) continue;
    const t = l.slice('[você] '.length);
    h += (t.match(/\bo senhor\b|\bseu [A-ZÁ-Ú][a-zá-ú]/gi) ?? []).filter((x) => /senhor/i.test(x) || /^seu [A-ZÁ-Ú]/.test(x)).length;
    m += (t.match(/\ba senhora\b|\bdona [A-ZÁ-Ú][a-zá-ú]/gi) ?? []).filter((x) => /senhora/i.test(x) || /^dona [A-ZÁ-Ú]/.test(x)).length;
  }
  if (h > 0 && m === 0) return 'homem';
  if (m > 0 && h === 0) return 'mulher';
  return null;
}

const cap = (s: string): string => s.trim().replace(/^./, (c) => c.toUpperCase());
export function textoDespedida(cat: CategoriaCortesia, primeiroNome: string): string {
  const n = cap(primeiroNome ?? '');
  const v = n ? `, ${n}` : '';
  if (cat === 'obrigado') return `Por nada${v}! Qualquer coisa, é só chamar. Até breve.`;
  if (cat === 'ate') return `Até mais${v}! Tenha um ótimo dia.`;
  return `Tudo certo${v}! Até logo.`;
}

export interface Despedidas { dia: string; n: number }
export function despedidasHoje(d: unknown, hoje: string): number {
  const x = d as Despedidas | undefined;
  return x && x.dia === hoje ? Number(x.n) || 0 : 0;
}

// (monitor 27/11, Patricia) a despedida GERADA pelo modelo ("Tenha uma ótima tarde, dona Patricia!" 16:57 e "Tenha uma boa noite, Patricia!" 18:29,
// as duas em resposta a um "Ok") não entrava no limite de 1 por dia — só a fixa (textoDespedida) contava. Nos 7 dias: 7 conversas com 2 despedidas
// no mesmo dia; em 4 delas a fixa saiu DEPOIS da do modelo (Fátima, Miriam, Nilton, Sandra). A saída que SE DESPEDE conta no mesmo contador.
// Decide pela ÚLTIMA bolha (a que fecha); pergunta nunca é despedida; "boa noite" só vale no fim da fala (no começo é cumprimento).
// (monitor 01/12, Aline/Mathias) sem o "tenha": "Um ótimo dia pra você!", "Um bom dia pra senhora por aí!", "…, um ótimo dia para o senhor!".
const RE_DESPEDIDA_SAIDA = /\b(tenha (um|uma) (\w+ ){0,3}(dia|tarde|noite|semana|descanso|sabado|domingo|segunda)|(um|uma) (otim[oa]|excelente|bom|boa|lind[oa]|abencoad[oa]|maravilhos[oa]) (\w+ )?(dia|tarde|noite|semana|descanso|fim de semana|sabado|domingo)|ate (logo|mais|breve|amanha|segunda|terca|quarta|quinta|sexta|a proxima|la)|bom descanso|bom (domingo|sabado|fim de semana|feriado)|fique (bem|com deus)|tchau|um (grande |forte )?abraco|fico a disposicao|se (a senhora |o senhor |voces |vc |voce )?precisar(em)? de (mais )?(qualquer coisa|alguma coisa|algo)( mais)?( no futuro)?( e so| pode| me| a gente| estou| to| fico| estamos)|tudo de bom( (pra|para) (voce|vc|a senhora|o senhor|voces))?( hoje)?$|boa noite( \w+){0,2}$|(bom dia|boa tarde) (pra|para) (a |o )?(senhora|senhor|voce|vc|voces|todos)( \w+){0,2}$)\b/;
// (monitor 04/12 11:00, Andreia) 3 fechos em 16 min: "Tudo de bom para a senhora hoje!" (modelo, turno só de áudio) + "Se a senhora precisar de mais alguma coisa,
// pode mandar por aqui." (aviso do handoff ao "Ta") + "Tudo certo, Andreia! Até logo." (fixa ao "Ok") — nenhuma das duas primeiras contava. "Tudo de bom" e
// "se precisar de (mais) alguma coisa, pode/é só…" são fecho (como "fico à disposição").
// (monitor 02/12 14:50, Ioni) "Ok obrigado" → "Imagina, dona Ioni! A gente que agradece…" + "Um grande abraço e fico à disposição se precisar de algo no
// futuro!" não contava como despedida ("um abraco" só casava sem o "grande"; "fico à disposição" não casava) — o próximo "ok" teria outra.
// (monitor 02/12 14:50, Selma) "Ok" à cobrança da identidade ("me manda uma foto da sua identidade") virou "Tudo certo, Selma! Até logo." — a foto
// chegou 1 s depois. Na COLETA DE DOCUMENTOS com item faltando, a Iris ainda cuidando (sem humano, não fechado), "ok/tá bom/obrigada" é
// "vou mandar", não despedida: o turno consome em silêncio (a cobrança ativa chama se nada chegar). PURO.
export function cortesiaDuranteDocs(o: { etapa: string | null | undefined; aguardandoHumano: unknown; fechado: boolean | undefined; checklistCompleto: boolean }): boolean {
  return o.etapa === 'coleta_docs' && !o.aguardandoHumano && !o.fechado && !o.checklistCompleto;
}
// (monitor 05/12 10:15, Juliana) "Deixei tudo avisado por aqui. Bom dia pra senhora!" (3ª despedida do dia) não contava: "bom dia/boa tarde PRA a
// senhora/você" no FIM da última bolha é fecho (no começo, sem o "pra…", continua sendo cumprimento).
export function ehDespedida(saida: string[] | string): boolean {
  const bolhas = (Array.isArray(saida) ? saida : [saida]).map((x) => String(x ?? '').trim()).filter(Boolean);
  if (!bolhas.length) return false;
  const ultima = bolhas[bolhas.length - 1];
  if (ultima.includes('?')) return false;
  return RE_DESPEDIDA_SAIDA.test(norm(ultima));
}

// (monitor 02/12 15:10, Altaxerces) "Tá bom mãe falou que não" (recusa) → "Sem problemas… Se vocês precisarem de alguma coisa no futuro, é só me
// chamar por aqui. Um abraço!" (15:02) NÃO contou — o contador só via despedida em resposta a CORTESIA — e o "Tá um abraço" seguinte ganhou a 2ª do
// dia ("Um abraço pra vocês… tô por aqui", 15:09). A saída que ENCERRA (curta, sem pergunta em nenhuma bolha, fecha com despedida) conta no mesmo
// contador seja qual for a fala do cliente; o turno em si sai normal (está respondendo à recusa). PURO.
export function saidaEncerraDespede(saida: string[]): boolean {
  const bolhas = (saida ?? []).map((x) => String(x ?? '').trim()).filter(Boolean);
  if (!bolhas.length || bolhas.length > 3 || bolhas.join(' ').length > 300 || bolhas.some((b) => b.includes('?'))) return false;
  return ehDespedida(bolhas);
}

// (monitor 02/12 21:30, Luciana) já com a despedida do dia ("Tenha uma boa noite e até amanhã!" 19:31, resposta a "Está bem aguardo"), 3 min depois
// "Eles vão falar agora" → "Fica tranquila que deixei avisado pra equipe…" + "Tenha um bom descanso e até logo!": a 2ª despedida saiu porque o ramo
// da RESPOSTA só conta, não corta (a resposta ao assunto precisa sair). Bolha que é SÓ despedida (nada além das fórmulas, vocativo/nome no fim) pode
// cair sozinha; bolha com conteúdo + despedida fica inteira (não reescrevemos copy). PURO.
const PEDACO_DESPEDIDA = String.raw`(?:tenha (?:um|uma) (?:\w+ ){0,3}(?:dia|tarde|noite|semana|descanso|sabado|domingo|segunda)|(?:um|uma) (?:otim[oa]|excelente|bom|boa|lind[oa]|abencoad[oa]|maravilhos[oa]) (?:\w+ )?(?:dia|tarde|noite|semana|descanso|fim de semana|sabado|domingo)|ate (?:logo|mais|breve|amanha|segunda|terca|quarta|quinta|sexta|a proxima|la)|bom descanso|bom (?:domingo|sabado|fim de semana|feriado)|(?:um )?bom trabalho|boa noite|bom dia|boa tarde|fique (?:bem|com deus)|tchau|um (?:grande |forte )?abraco|(?:um )?beijos?|(?:um )?abraco|tudo de bom(?: (?:pra|para) (?:voce|vc|a senhora|o senhor|voces))?(?: hoje)?)`;
// (monitor 07/12 20:40, Atauana) 3ª despedida em 4 min: "Tenha uma excelente noite e um bom trabalho amanhã!" não era lida como só-despedida
// ("bom trabalho" não era fórmula) e não caía. "(um) bom trabalho" entrou no pedaço.
// (monitor 06/12 11:40, Nina) domingo: "Desejo um ótimo domingo pra senhora!" e "Bom domingo para a senhora!" (2ª e 3ª despedidas do dia, em bolha própria)
// não eram lidas como só-despedida ("desejo" na frente; "bom domingo" sem "um") e não caíam.
const RE_SO_DESPEDIDA = new RegExp(String.raw`^(?:desejo )?(?:${PEDACO_DESPEDIDA})(?:(?: e|,)? (?:${PEDACO_DESPEDIDA}))*(?: (?:pra|para) (?:voce|vc|o senhor|a senhora|voces|todos))?(?: (?:dona|seu|senhor|senhora))?(?: [a-z]+){0,2}$`);
export function ehSoDespedida(bolha: string): boolean {
  const cru = String(bolha ?? '').trim();
  if (!cru || cru.includes('?')) return false;
  const t = norm(cru);
  return !!t && t.length <= 70 && RE_SO_DESPEDIDA.test(t);
}

// (monitor 29/11, José Carlos) cliente que responde em ÁUDIO de agradecimento ("um beijo", "obrigado pelo carinho") ficava fora do limite de
// 1 despedida por dia (a trava só lia texto): 5 despedidas em 40 min ("Imagina, José, eu que agradeço! … ótimo descanso neste domingo." +
// "Tenha um excelente domingo, seu José!"). Sem a fala do áudio, decide pela SAÍDA: curta, sem pergunta, só agradecimento + despedida.
const RE_AGRADECE_SAIDA = /^(imagina|por nada|de nada|eu que agradeco|obrigad|que bom|fico feliz|disponha|magina)\b/;
export function saidaSoAgradeceDespede(saida: string[]): boolean {
  const bolhas = (saida ?? []).map((x) => String(x ?? '').trim()).filter(Boolean);
  if (!bolhas.length || bolhas.length > 3 || bolhas.join(' ').length > 240 || bolhas.some((b) => b.includes('?'))) return false;
  if (!ehDespedida(bolhas)) return false;
  return bolhas.every((b) => RE_AGRADECE_SAIDA.test(norm(b)) || ehDespedida([b]));
}

// (monitor 01/12, Aline e Mathias) depois da despedida do dia, "🙏", "👍🏻💪🏻" ou só "Bom dia" iam para o modelo, que se despedia de novo
// ("Um ótimo dia pra você!", "Tenha um ótimo dia por aí!") — 3 a 4 despedidas em 15 min. Emoji e cumprimento puro não são cortesia
// (classificarCortesia), mas a SAÍDA que só se despede (curta, sem pergunta) entra no mesmo contador de 1 por dia.
export function soCumprimento(textos: string[]): boolean {
  if ((textos ?? []).some((s) => String(s ?? '').includes('?'))) return false;
  const ts = (textos ?? []).map(norm).filter(Boolean);
  return ts.length > 0 && ts.length <= 3 && ts.every((t) => t.length <= 30 && /^(bom dia|boa tarde|boa noite|oi|ola|opa|e ai)( [a-z]+){0,2}$/.test(t) && !RE_NAO_CORTESIA.test(t));
}
// (monitor 06/12 21:20, Jorge) 3 despedidas em 5 min: "Obrigado pra vcs também" → "Imagina, seu Jorge! Bom descanso pro senhor também." + "Deixei tudo
// avisado para o time retomar com o senhor por aqui." — a despedida estava na 1ª bolha e a leitura só olhava a ÚLTIMA, então a cortesia não entrava
// no limite de 1 por dia. Saída curta, sem pergunta, em resposta a cortesia: despedida em QUALQUER bolha conta. PURO.
export function saidaCurtaDespedeAlgumaBolha(saida: string[]): boolean {
  const bolhas = (saida ?? []).map((x) => String(x ?? '').trim()).filter(Boolean);
  if (!bolhas.length || bolhas.length > 3 || bolhas.join(' ').length > 240 || bolhas.some((b) => b.includes('?'))) return false;
  return bolhas.some((b) => ehDespedida([b]));
}
export function saidaCurtaDespede(saida: string[]): boolean {
  const bolhas = (saida ?? []).map((x) => String(x ?? '').trim()).filter(Boolean);
  if (!bolhas.length || bolhas.length > 3 || bolhas.join(' ').length > 240 || bolhas.some((b) => b.includes('?'))) return false;
  return ehDespedida(bolhas);
}
