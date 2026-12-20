// Travas PURAS e testáveis da IA SDR (invariantes de segurança do estudo CAF: INV-01/INV-02).
// Sem Deno, sem DB, sem rede — dá pra testar isoladamente (ver tests/harness.test.ts).
// O ESTADO (docs) só é creditado por arquivo REAL (extrairLoteColeta em index.ts); estas funções
// impedem a MENSAGEM de afirmar um fato que o código não creditou, mesmo que o modelo erre.

export interface ChecklistStatus {
  identidadeOk: boolean;
  comprovanteOk: boolean;
  selfieOk: boolean;
  emailOk: boolean;
}

// verbo de recebimento no passado / concluído (NÃO pega futuro: "quando chegar", "vou receber", "vou mandar")
// (monitor 27/11 noite, Nelson/Carmen) \"já estamos com a sua documentação completa\", \"já está tudo recebido por aqui\", \"tudo certo com seus documentos\" — sem a identidade registrada
const RE_VERBO_RECIBO = /\b(receb(i|emos|ido|ida|idos|idas|imento)|cheg(ou|aram)|peguei|guardei|salv[oa]|registr(ei|ado|ada)|anot(ei|ado|ada))\b|\b(t[áa]|est[áa])\s+(aqui|comigo)\b|\b(estamos|estou|tamos|tamo|t[oô])\s+com\b|\btudo\s+(certo|ok|em\s+ordem)\s+com\b|\b(est[aá]|t[aá]|esta)\s+tudo\s+recebido\b|(?<!n[ãa]o\s)\b(tinha|tinham|havia|haviam)\s+chegado\b|\b(consegui|conseguimos)\s+(anota|registra|salva|guarda)r?\b|\b(junt(ei|amos|ou|aram)|reun(i|imos|iu))\b/;   // monitor 07/12 15:10 (Claudete): "Com isso, já juntamos toda a documentação que precisava!" sem comprovante   // monitor 06/12 18:40 (Vera Lucia): "Tinha chegado a foto com o seu e-mail sim, já consegui anota aqui" — sem e-mail nenhum registrado
const RE_COMPROVANTE = /(comprovante|resid[êe]ncia|conta\s+(de\s+|da\s+|do\s+)?(luz|[áa]gua|telefone|internet|energia|g[áa]s|claro|tim|vivo|oi|sky|net))/;
const RE_IDENTIDADE = /(identidade|documento\s+de\s+identidade|\brg\b|\bcnh\b|carteira\s+de\s+(identidade|habilita))/;
const RE_EMAIL = /\be-?mail\b/;
const RE_GENERICO = /(seu\s+documento|seus\s+documentos|o\s+arquivo|a\s+foto|o\s+documento|sua\s+documenta|toda\s+a\s+documenta|todos\s+os\s+documentos|tudo\s+recebido|documenta[çc][ãa]o\s+(est[áa]\s+|j[áa]\s+est[áa]\s+|t[áa]\s+)?completa)/;
// (monitor 28/11, caso Nelson) afirmação de COMPLETUDE ("seus documentos já estão todos completos", "já recebi tudo", "tudo recebido", "tudo certo com seus
// documentos"): é a única coisa que a trava olha quando chegou arquivo no turno — o arquivo pode NÃO ter sido registrado (carteira de trabalho lida como
// "outro") e o checklist seguir com FALTA. "está tudo certinho/bem/organizado" sozinho não conta (vago).
const RE_COMPLETO = /\b(documentos?|documenta[çc][ãa]o)\b[^.!?\n]{0,30}\b(complet[oa]s?|todos?\s+(completos?|recebidos?|certinhos?|certos?|ok))\b|\b(recebi|recebemos|estamos\s+com|temos|t[áa]|est[áa])\s+tudo\b(?!\s+(cert|bem|tranquil|organizad|anotad|salv|pronto|ok))|\btudo\s+(recebido|certo\s+com\s+(os\s+|seus\s+|a\s+sua\s+|sua\s+)?document)|\b(a\s+gente|j[áa])\s+(j[áa]\s+)?tem\s+tudo\b|\btenho\s+tudo\b(?!\s+(cert|bem|tranquil|organizad|anotad|salv|pronto|ok))|\b(junt(ei|amos|ou|aram)|reun(i|imos|iu))\s+(toda\s+a\s+documenta|todos\s+os\s+documentos|tudo)/;   // monitor 01/12 (Jaime): "a gente já tem tudo o que precisava"; monitor 04/12 18:10 (Iveni): conta de julho recusada e "com isso já tenho tudo o que preciso"
const RE_TUDO_CERTO_VAGO = /\b(t[áa]|est[áa]|ficou|deu)\s+tudo\s+(cert(o|inho)|pronto|ok)\b/;
const RE_DESPEDIDA_FECHO = /\b(boa\s+noite|bom\s+descanso|boa\s+tarde|bom\s+dia|bom\s+domingo|bom\s+fim\s+de\s+semana|at[ée]\s+(logo|mais|breve|amanh[ãa])|um\s+abra[çc]o)\b/;
// recebimento NEGADO ("ainda não chegou", "não recebi", "não apareceu") NÃO é confirmação — é
// justamente a mensagem CORRETA quando falta arquivo. Sem isso o guard bloquearia a resposta certa.
const RE_RECIBO_NEGADO = /\b(n[ãa]o|ainda\s+n[ãa]o|sem)\s+(recebi|receb\w+|chegou|chegaram|apareceu|apareceram|veio|vieram)\b/;

/**
 * INV-01/INV-02: a bolha afirma RECEBIMENTO de um documento sem NENHUM arquivo ter chegado no turno?
 * Alvo PRECISO: o caso "conta claro" (a pessoa SÓ escreveu texto e a IA disse "recebi o comprovante").
 * `algumArquivoNoTurno` = true quando QUALQUER arquivo/foto chegou neste turno — nesse caso NÃO
 * interferimos (o modelo está reagindo a um arquivo real; classificação errada é tratada no estado,
 * não aqui) — assim evitamos falso-positivo em "recebi a foto da identidade" quando só veio 1 lado.
 * Passe o texto já sem emoji (index.ts chama com removerEmoji(b)); aqui normalizamos p/ minúsculas.
 */
export function afirmaReciboIndevido(txt: string, cl: ChecklistStatus, algumArquivoNoTurno: boolean, comprovanteVistoNoTurno = true, identidadeVistaNoTurno = true): boolean {
  // chegou arquivo de verdade → não é alucinação de texto; só a afirmação de COMPLETUDE é conferida contra o checklist (monitor 28/11, caso Nelson:
  // 2 fotos da carteira de trabalho, nada registrado, e o modelo disse "seus documentos já estão todos completos / já recebi tudo")
  if (algumArquivoNoTurno) {
    if (cl.identidadeOk && cl.comprovanteOk && cl.emailOk) return false;
    const fr = (txt ?? '').toLowerCase().split(/[.!?\n]+/).map((f) => f.trim()).filter(Boolean);
    // monitor 01/12 (Jaime): chegou a CNH + uma foto que a leitura NÃO viu como comprovante (presente=false) e o modelo disse "recebi seu
    // comprovante de residência" — com arquivo no turno, o recibo do COMPROVANTE só passa se a leitura viu um comprovante neste turno
    if (!cl.comprovanteOk && !comprovanteVistoNoTurno
      && fr.some((s) => !RE_RECIBO_NEGADO.test(s) && !/\bfalta/.test(s) && RE_VERBO_RECIBO.test(s) && RE_COMPROVANTE.test(s))) return true;
    // monitor 02/12 (Janice): chegou um PDF de extrato (leitura: "outros", sem identidade) e o modelo disse "Recebi a sua identidade" — a identidade
    // registrada era de 05/11. Com arquivo no turno, o recibo da IDENTIDADE só passa se a leitura viu um RG/CNH neste turno (mesmo que o checklist
    // já a tenha de antes: "recebi" sobre o arquivo de agora é mentira, e a reescrita com os fatos diz o que já estava aqui e o que falta)
    if (!identidadeVistaNoTurno
      && fr.some((s) => !RE_RECIBO_NEGADO.test(s) && !/\bfalta/.test(s) && RE_VERBO_RECIBO.test(s) && RE_IDENTIDADE.test(s))) return true;
    // monitor 06/12 19:10 (Marcos): mandou 2 PDFs de extrato (leitura: "outros"), o comprovante seguia faltando e o modelo fechou com "Tá tudo
    // certinho por aqui. Tenha uma boa noite!" — "tudo certinho" sozinho continua vago, mas na MESMA bolha de uma despedida, sem pedir nada,
    // é afirmação de que não falta nada (a reescrita com os fatos do checklist pede o que falta)
    const bolha = (txt ?? '').toLowerCase();
    if (RE_TUDO_CERTO_VAGO.test(bolha) && RE_DESPEDIDA_FECHO.test(bolha) && !/\?|\bfalta|\bprecis|\bmand[ae]|\benvi/.test(bolha)) return true;
    return fr.some((s) => !RE_RECIBO_NEGADO.test(s) && !/\bfalta/.test(s) && RE_COMPLETO.test(s));
  }
  // 28/10 (dono): a foto do rosto saiu do fluxo — citar a selfie ("não precisa da foto do rosto") não é recibo de nada
  const todo = (txt ?? '').toLowerCase().replace(/(selfie|foto\s+do\s+rosto|autofoto)/g, ' _ ');
  // 05/11: avalia FRASE A FRASE — "o comprovante eu já recebi... agora só falta o seu e-mail" não é recibo do e-mail (o verbo e o item têm de estar na MESMA frase)
  const frases = todo.split(/[.!?\n]+/).map((f) => f.trim()).filter(Boolean);
  for (const s of (frases.length ? frases : [todo])) {
    if (RE_RECIBO_NEGADO.test(s)) continue;     // "ainda não chegou" é a mensagem certa, não um recibo
    if (!RE_VERBO_RECIBO.test(s)) continue;
    if (RE_COMPROVANTE.test(s) && !cl.comprovanteOk) return true;
    if (RE_IDENTIDADE.test(s) && !cl.identidadeOk) return true;
    if (RE_EMAIL.test(s) && !cl.emailOk) return true;
    // sem NENHUM arquivo no turno, "recebi seu documento/a foto" é sempre falso (relato virou recibo)
    if (RE_GENERICO.test(s) && !(cl.identidadeOk && cl.comprovanteOk && cl.emailOk)) return true;
  }
  return false;
}

// =====================================================================================================
// PORTA 3 — resposta à pergunta das 5 financeiras (Agibank/BMG/Facta/Mercantil/Crefisa).
// Caso real (Alvacir, 30/09): o cliente respondeu "Não" e depois "Não nenhuma delas"; o modelo se
// despediu mas NÃO preencheu emprestimo_nas_5 → o código assumia "incerto" → reperguntava e, na 2ª,
// a regra "não sei 2x → passa" APROVAVA (pré-aprovada + coleta de docs pra quem não tem empréstimo).
// Este classificador é a TRAVA DETERMINÍSTICA: negativa CLARA vira 'nao' independente do modelo.
// Calibrado com ~250 respostas REAIS (ver tests/harness.test.ts). Na dúvida ele devolve null e o
// modelo decide — preferimos NÃO descartar um lead bom por engano.
// =====================================================================================================
export type RespostaFinanceiras = 'sim' | 'nao' | 'incerto';

function normFin(s: string): string {
  return (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

// nomes das 5 (+ fonéticos "a ji banqui"/"ajibank"/"agebank"/"b m g"/"fakta"; SEM "agiliza/agir/agiota/agito")
// (monitor 06/12 22:00, caso Janete Cristina) "Aijbnk" (Agibank digitado errado) não era lido → incerto → sem repergunta → handoff nao_entendeu em silêncio: a+[igjy]+b…nk
const FIN = '(ag(?!il|ir\\b|iu\\b|ind|iot|it)e?[ibk][a-z]*|agirbank|a ?j[iy] ?ban[a-z]*|a[igjy]{1,3}b[a-z]{0,2}nk[a-z]*|bmg|bng|b m g|fa[ck]t[ao]?|m[e]+r?c[a-z]{0,4}t[ie]l[a-z]*|mercan[a-z]*|crefi[a-z]*)';
const RE_FIN = new RegExp(`\\b${FIN}\\b`);
// financeira NEGADA: + "nem X", "X tambem nao", "nao tenho emprestimo/nada com o X", "nunca fiz/peguei/tive no X"
const RE_FIN_NEGADA = new RegExp(`\\b(nao (tenho |tem |fiz |peguei )?((emprestimo|nada|mais nada) )?((n[oa]|com( [oa])?|pel[oa]) )?|nem (n[oa] |com( [oa])? )?|nunca (fiz|peguei|tive) ((emprestimo|nada) )?((n[oa]|com( [oa])?) )?|menos (n[oa] )?)${FIN}\\b|\\b${FIN}( que| tambem| tb)? nao\\b(?! (sei|lembro|recordo|tenho certeza|sabe))`, 'g');
const RE_RECEBO_PELO = /\breceb[a-z]*( [a-z]+){0,3}? (pel[oa]|n[oa]) [a-z]+/g;
const RE_RECEBO_ANTES = new RegExp(`\\b${FIN}( e| onde| que)?( eu)? receb[a-z]*`, 'g');   // "Agi eu recebo"
// conta/depósito do benefício em outro banco ≠ empréstimo ("cai na caixa", "minha conta é do banrisul", "depositado no bradesco")
const RE_CONTA_BANCO = /\b(cai|caem|deposit[a-z]*|minha conta|meu banco|sai)( [a-z]+){0,2}? (pel[oa]|n[oa]|d[oa]) [a-z]+/g;
// EMPRÉSTIMO QUITADO (dono 29/10: "Se a pessoa tem empréstimo quitado, a gente ainda consegue trabalhar… É muito importante.")
// teve empréstimo e já pagou = TEM para a porta 3 (a revisão vale para o quitado). Só em OUTRO banco (e nenhuma das 5) = não.
const RE_PASSADO = new RegExp(String.raw`\b(ja tive|eu tive(?= *$)|tive (um |uma )?(emprestimo|consignado)|tive (sim|mas|no|na)|eu tinha(?= *$)|tinha (um |uma )?(emprestimo|consignado)|tinha (sim|mas|no|na)|quitei|quitado|quitada|acabei de quitar|ja paguei|paguei tudo|terminei (de pagar|paguei)|acabei de pagar|ja (terminei|terminou|acabou)(?= *$| de pagar| (o|a) (emprestimo|divida|parcela)| tudo)|paguei (a|o) ultim[ao]|nao (devo|tenho|tem|possuo) mais(?= *$| (nenhum|nenhuma|nada|emprestimo)| (n[oa] |com (o |a )?)?${FIN})|nao devo nada|ja fiz (um |uma )?(emprestimo|consignado)|ja fiz (mas|faz|ha)|fiz (um|uma) (faz|ha) (tempo|anos))\b`);
// banco de nome INEQUÍVOCO em qualquer lugar; nome que também é palavra comum (caixa/pan/bb/...) só com preposição
// (monitor 03/12, caso Terezinha) "Tenho um empréstimo consignado no banco isocred": banco FORA da lista e sem nenhuma das 5 caía no "tenho"
// (RE_AFIRMA_INICIO) = SIM → passou e saiu a proposta. "banco <nome>" genérico também conta como outro banco (as 5 são checadas antes: "banco BMG" = sim).
const RE_OUTRO_BANCO = /\b(panamericano|banco do brasil|itau|bradesco|santander|sicredi|sicoob|banrisul|c6|nubank|picpay|mercado pago|daycoval|pagbank|votorantim|cetelem|isocred)\b|\b(n[oa]|d[oa]|pel[oa]|banco|com [oa]) (caixa|pan|bb|ole|safra|neon|bv)\b|\bbanco (?!(que|onde|do|da|de|dos|das|dele|dela|mesmo|nenhum|nenhuma|algum|alguma|nao|sim|tambem|ai|la|ou|e|pra|para|meu|minha|seu|sua)\b)[a-z]{3,}\b/;
const RE_DUVIDA = /\b(nao sei|n sei|num sei|sei nao|nem sei|nao (me )?lembr[a-z]*|n lembro|nem lembro|nao (me )?recor[a-z]*|nao (to |tou |estou )?sab[a-z]*|nao soube[a-z]*|nao to lembrad[oa]|sei la|nao (tenho|tem) certeza|talvez|acho|acredito|que eu saiba|que (eu |me )?lembr[a-z]*|nenhum que (eu )?(lembr[a-z]*|saiba)|nao sei dizer|nao faco (a minima )?ideia|nao tenho ideia|nenhuma ideia|vou ver|preciso (ver|olhar|conferir)|(tenho|tem) (que|q|de) (ver|olhar|conferir|perguntar|consultar|confirmar)|deixa eu ver|vou conferir|vou olhar|so vendo|nao consigo ver)\b/;
// interjeição/saudação/sujeito no começo ("bah", "oi", "graças a deus", "eu", "ela", "minha mãe"): tira antes de olhar o início
const RE_PREFIXO = /^((oi|ola|opa|bom dia|boa tarde|boa noite|bah|tche|olha|infelizmente|gracas a deus|capaz|senhora?) )+/;
// sujeito + negação CURTA e fechada ("ela não tem", "minha mãe não tem nenhum") — ancorada no fim pra não pegar "ele não tem uma perna"
const RE_NEG_SUJEITO = /^(eu|ela|ele|minha mae|meu pai|minha esposa|meu marido) (tambem )?nao( (tem|tenho|possui|fez|fiz)( nenhum[a-z]*| nada| emprestimo[a-z]*)?)?$/;
// negação DEPOIS do verbo ("tenho não", "tenho nada", "claro que não") — antes caía em RE_AFIRMA_INICIO = 'sim'
const RE_NEG_POS = /^(eu )?(tenho|tem|possuo|claro que|com certeza|isso)( nao| nada| nenhum[a-z]*| em nenhum[a-z]*)\b/;
const RE_AFIRMA_INICIO = /^(sim|simm+|si+m+|sin|isso|claro|com certeza|tenho(?! (que|q|de) )|tem sim|tenho sim|sim tenho|possuo|consignado sim|um desses sim|e sim|eu tenho|tenho emprestimo)\b/;
const RE_AFIRMA_MEIO = /\b(tenho|tem|possuo) sim\b/;
// (monitor 04/12 11:50, Paulo Renato) "Si" seco (sim com o m perdido) não era lido → incerto → o modelo não formulou a repergunta → handoff
// nao_entendeu em SILÊNCIO (6 min até a garantia religar). "si" é sim.
const RE_AFIRMA_SOLO = /^(s|ss|si|sim|sin)$/;
const RE_TODOS = /\b(todos|todas)\b/;
// "não" que NÃO responde a pergunta ("não entendi", "não posso falar", "não tô com o extrato") → o modelo decide
// (monitor 06/12 22:00, caso Janete Cristina) "Não tem emprego então" não responde a pergunta das 5 (era lido como "não tenho" → não elegível): emprego/desempregado → o modelo decide
const RE_NAO_RESPOSTA = /\b(emprego[a-z]*|empregad[a-z]*|desempregad[a-z]*|entend[a-z]*|compreend[a-z]*|lenbr[a-z]*|seo|extrato|aplicativo|app|olh[a-z]*|ver|vi|pergunt[a-z]*|cuida|posso|consigo|enxerg[a-z]*|ler|audio|aparece|entra|sim)\b/;
// tem cartão/desconto/consignado AFIRMADO sem dizer o banco ("só o RMC", "mas tem desconto") → não é negativa limpa
const RE_CARTAO_AFIRMADO = /\b(so|mas)( tenho| tem)?( o| a| um| uma)? (cartao|desconto|consignado|rmc|rcc)\b|(?<!\bnao )\b(tenho|tem)( o| a| um| uma| so)? (cartao|desconto|consignado|rmc|rcc)\b|\b(rmc|rcc)\b/;
const RE_NEG_INICIO = /^(nao|naoo+|nop|nenhum|nenhuma|nem um|nem uma|nunca|jamais|negativo|tem nao|tenho nao|nessas nao|nesses nao|mao|que nada|de jeito nenhum|num tenho)\b/;
const RE_NEG_SOLO = /^(n|nn|nem|nada|naum|nops?)$/;
const RE_NEG_EXPLICITA = /\b(nenhuma delas|nenhum deles|nenhuma dessas|nenhum desses|nem um deles|nem uma delas|nunca fiz emprestimo|nao (tem|tenho|possuo|fiz) (nenhum |nenhuma )?(emprestimo|consignado|desconto))\b/;

const RE_NUNCA_TEVE = /\b(nunca|nao|n|jamais|nem)( (eu|ela|ele))? (tive|tinha|fiz|peguei)\b/;
// "Não" SECO a uma pergunta de MEMÓRIA ("a senhora sabe se…?", "lembra se…?") = "não sei", não "não tenho" (auditoria 28/10)
const RE_NEG_SECA = /^(n|nn|nao+|nao nao|pior que nao|infelizmente nao|nao senhora?|nao moc[ao]|nop)$/;

function classificarUma(msg: string, memoria = false): RespostaFinanceiras | null {
  // "Não, tenho no BMG": a vírgula muda o sentido e o normFin apaga ela → deixa o modelo (que vê a pontuação) decidir
  if (/^\s*n[ãa]o\s*[,.!;]\s*(eu\s+)?(tenho|tem)\s+(n[oa]|com)\s/i.test(msg ?? '')) return null;
  const t0 = normFin(msg);
  if (!t0 || !/[a-z]/.test(t0)) return null;
  const t = t0.replace(RE_PREFIXO, '').trim() || t0;
  if (memoria && RE_NEG_SECA.test(t)) return 'incerto';
  // 06/11 (caso Miriam, EMPRESTIMO): "Tive sim" / "já tive" respondendo à pergunta "tem ou já teve empréstimo…?" é um SIM seco — o RE_PASSADO
  // (teve-e-quitou) o lia como "incerto" e a conversa ficava parada sem resposta. Só as formas curtas, sem banco e sem negação.
  if (/^(sim\s+)?(eu\s+)?(ja\s+)?(tive|tenho|fiz)(\s+sim)?$/.test(t)) return 'sim';
  // (monitor 23/11, caso Vanildo) "ja" seco respondendo a "tem ou já teve empréstimo…?" = "já tive": ficava sem leitura (incerto), a repergunta
  // não saiu (o modelo pediu a conta de luz) e o "nao temos" dele — sobre a conta — virou "não tem empréstimo" → não elegível.
  if (/^(sim\s+)?ja(\s+sim)?$/.test(t)) return 'sim';
  // negação EXPLÍCITA que abrange a LISTA inteira ("não tenho nenhum empréstimo no Agibank, BMG, Facta...") e SEM
  // ressalva (mas/só/sim/exceto) → NÃO antes de olhar os nomes (senão o 2º nome da lista vira "sim").
  // Só vale se NENHUMA financeira foi citada ANTES da negação ("Agibank, facta e Crefisa, não dá pra ser por
  // nenhuma dessas" = TEM nas 3) e se não há cartão/desconto afirmado ("não tenho empréstimo, tenho o cartão consignado").
  const mNeg = RE_NEG_EXPLICITA.exec(t);
  if (mNeg && !RE_FIN.test(t.slice(0, mNeg.index)) && !RE_CARTAO_AFIRMADO.test(t)
      && !/\b(mas|porem|so|somente|apenas|exceto|menos|tirando|sim)\b/.test(t)) return 'nao';
  const semRecebo = t.replace(RE_RECEBO_PELO, ' ').replace(RE_RECEBO_ANTES, ' ').replace(RE_CONTA_BANCO, ' ');
  // "nunca tive / não tive / nem fiz" NÃO é quitado (é negativa) — só conta como teve-e-pagou sem negação antes do verbo
  // quitado NUMA DAS 5 = sim; só em outro banco = não; sem dizer o banco (ou com dúvida) = incerto → repergunta 1x
  if (RE_PASSADO.test(t) && !RE_NUNCA_TEVE.test(t)) {
    if (RE_FIN.test(semRecebo.replace(RE_FIN_NEGADA, ' '))) return 'sim';
    if (RE_DUVIDA.test(t)) return 'incerto';
    // 28/11 (dono, caso Valdir "Não tenho mais" à pergunta "tem ou JÁ TEVE… no Agibank, BMG…?"): quitado sem dizer o banco, respondendo
    // a pergunta das 5, É "já teve" = SIM ("a revisão vale mesmo se a pessoa não tem mais ou já pagou"). Antes: incerto → repergunta.
    return RE_OUTRO_BANCO.test(semRecebo) ? 'nao' : 'sim';
  }
  const semNegadas = semRecebo.replace(RE_FIN_NEGADA, ' ');
  if (RE_FIN.test(semNegadas)) return 'sim';
  if (RE_OUTRO_BANCO.test(semRecebo) && !RE_FIN.test(semRecebo)) return RE_DUVIDA.test(t) ? 'incerto' : 'nao';
  if (RE_NEG_POS.test(t)) return 'nao';
  if (RE_AFIRMA_SOLO.test(t) || RE_AFIRMA_INICIO.test(t) || RE_AFIRMA_MEIO.test(t)) return 'sim';
  if (RE_TODOS.test(t) && !/\b(nenhum|nao)/.test(t)) return 'sim';
  if (RE_DUVIDA.test(t)) return 'incerto';
  if (RE_NAO_RESPOSTA.test(t) || RE_CARTAO_AFIRMADO.test(t) || /\bnao quero\b/.test(t)) return null;   // recusa: o modelo/recusaClara decide
  if (RE_NEG_SOLO.test(t) || RE_NEG_INICIO.test(t) || RE_NEG_EXPLICITA.test(t) || RE_NEG_SUJEITO.test(t)) return 'nao';
  return null;
}

/**
 * Classifica as mensagens de TEXTO que o cliente mandou neste turno como resposta à pergunta das
 * 5 financeiras. Várias mensagens: 'sim' > 'incerto' > 'nao' (se ele citou uma financeira em
 * qualquer uma, tem; se demonstrou dúvida, respeita a repergunta; só descarta com negativa limpa).
 * null = não deu pra dizer → quem decide é o modelo (com a rede de segurança do index.ts).
 */
/** 28/11 (dono): a resposta diz que JÁ PAGOU / NÃO TEM MAIS (teve e quitou)? A Iris quebra a objeção ("mesmo já tendo pago, quitado…"). */
export function respostaQuitado(textos: string[]): boolean {
  return (textos ?? []).some((m) => {
    const t0 = normFin(m);
    const t = t0.replace(RE_PREFIXO, '').trim() || t0;
    return RE_PASSADO.test(t) && !RE_NUNCA_TEVE.test(t);
  });
}

export function classificarRespostaFinanceiras(textos: string[], memoria = false): RespostaFinanceiras | null {
  const rs = (textos ?? []).map((t) => classificarUma(t, memoria)).filter((x): x is RespostaFinanceiras => x !== null);
  // (monitor 22/11, caso Alexsandro) "Sim" seco e, DEPOIS, "Não" seco no mesmo lote (ele se corrigiu): o "sim" ganhava, a porta
  // passava e a proposta saiu para quem disse "não" duas vezes. Sim e não secos, sem financeira citada, com o "não" por último = incerto (repergunta).
  const secos = (textos ?? []).map((t) => normFin(t)).map((t) => (/^(sim+|s|ss+|si)$/.test(t) ? 'sim' : /^(nao+|n|nn)$/.test(t) ? 'nao' : null));
  if (secos.includes('sim') && secos.lastIndexOf('nao') > secos.lastIndexOf('sim')
      && (textos ?? []).every((t, i) => secos[i] !== null || classificarUma(t, memoria) !== 'sim')) return 'incerto';
  if (rs.includes('sim')) return 'sim';
  if (rs.includes('incerto')) return 'incerto';
  if (rs.includes('nao')) return 'nao';
  return null;
}

/**
 * DECISÃO da PORTA 3 (pura/testável). Junta o classificador de código, o campo do modelo e a ação do modelo.
 *  - negativa clara do cliente + modelo NÃO dizendo "sim" → NÃO (encerra: não elegível)
 *  - código × modelo discordando (sim×não, em qualquer ordem) → INCERTO (repergunta; nenhum dos dois ganha sozinho)
 *  - dúvida explícita → INCERTO
 *  - modelo se despediu (acao=encerrar) sem sinal do código → NÃO — EXCETO despedida SEM LEITURA (abaixo)
 *  - nada claro → INCERTO. Regra do dono: incerto 1ª vez = repergunta; incerto já reperguntado = PASSA.
 *  - DESPEDIDA SEM LEITURA (05/10, caso Marcos af317a13): a resposta veio só em ÁUDIO (sem transcrição: o código
 *    não tem o que ler) e o modelo se despediu SEM cravar emprestimo_nas_5 "sim"/"nao" → NÃO vira "não" (encerrava
 *    como não elegível sem NENHUMA resposta registrada). Vira INCERTO: 1ª vez repergunta; já reperguntada NÃO passa
 *    sozinha (despedida do modelo + pré-aprovada = o erro do Alvacir) — o index.ts chama o humano.
 *    Modelo que CRAVOU "nao"/"sim" (ou não se despediu) segue a regra de sempre — processo oficial intacto.
 */
export function decidirPorta3(
  codigo: RespostaFinanceiras | null, modelo: string | null, modeloEncerrou: boolean, jaReperguntada: boolean,
  semLeitura = false,
): { nas5: RespostaFinanceiras; passa: boolean; encerra: boolean } {
  const cega = despedidaSemLeitura(codigo, modelo, modeloEncerrou, semLeitura);
  let nas5: RespostaFinanceiras;
  if (codigo === 'nao' && modelo !== 'sim') nas5 = 'nao';
  else if (codigo === 'nao') nas5 = 'incerto';
  else if (codigo === 'sim' && (modelo === 'nao' || modeloEncerrou)) nas5 = 'incerto';
  else if (codigo === 'sim' || modelo === 'sim') nas5 = 'sim';
  else if (codigo === 'incerto') nas5 = 'incerto';
  else if (modelo === 'nao' || (modeloEncerrou && !cega)) nas5 = 'nao';
  else nas5 = 'incerto';
  return { nas5, passa: nas5 === 'sim' || (nas5 === 'incerto' && jaReperguntada && !cega), encerra: nas5 === 'nao' };
}

/**
 * O turno tem mensagem que o CÓDIGO não consegue ler? (áudio/vídeo — não há transcrição — ou texto vazio).
 * Na qualificação, imagem/documento com anexo nem chega aqui (vai pra etapaColetaDocs), então na prática é ÁUDIO.
 */
export function respostaSemLeitura(novas: Array<{ tipo: string; conteudo?: string | null }>): boolean {
  return (novas ?? []).some((m) => !(m.tipo === 'texto' && String(m.conteudo ?? '').trim()));
}

/**
 * PORTA 3: ninguém LEU a resposta (veio em áudio, o classificador de texto não achou sinal) e o modelo se despediu
 * SEM cravar sim/não no campo. É a assinatura do caso Marcos: {codigo:null, modelo:null, modelo_encerrou:true, resposta:""}.
 */
export function despedidaSemLeitura(
  codigo: RespostaFinanceiras | null, modelo: string | null, modeloEncerrou: boolean, semLeitura: boolean,
): boolean {
  return semLeitura && codigo === null && modeloEncerrou && modelo !== 'sim' && modelo !== 'nao';
}

/**
 * PORTA 3: as bolhas do modelo PROMETEM a análise ("vou fazer a análise do seu caso")? Só pode sair quando o código
 * decidiu PASSAR (22/10, caso Sônia faba45ea: resposta em ÁUDIO, o modelo escreveu "anotei que tem no Agibank / vou
 * fazer a análise" mas deixou emprestimo_nas_5 vazio → decisão "incerto/repergunta", nada agendado, promessa no ar).
 */
export function prometeAnalise(bolhas: string[]): boolean {
  const t = (bolhas ?? []).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // (monitor 28/11, caso Nair) "a gente consegue fazer a sua análise sim" + "vou já analisar aqui pra senhora, um momentinho" passaram pela lista
  // (o "sua" e o "já" no meio): decisão "incerto", promessa no ar e a sessão dormiu 3 h 25 até a cobrança pedir "a pergunta aqui de cima".
  // (monitor 04/12 13:15, caso Cleonice) PASSOU e o modelo disse "a gente consegue fazer essa análise detalhada do seu caso" + "Tudo certo por aqui?":
  // "essa/esta análise" e "análise detalhada/completa do seu caso" não casavam → lido como "passou perguntando sem prometer" (regeração à toa).
  return /\banalise( detalhada| completa)? do (seu|teu) caso\b|\bfazer (a|essa|esta) (sua |tua )?analise\b|\bvou (ja |logo |agora )?analisar\b|\banalisar (o )?(seu|teu) caso\b|\bja (te )?retorno com a analise\b/.test(t)
    || RE_PROMETE_ESPERA.test(t);
}

/**
 * (monitor 04/12 13:15, caso Ingrid) PORTA 3 ainda aberta (etapa retida pelas portas) e a Iris, ao receber as fotos, disse "falta só o comprovante
 * e o seu e-mail"; a cliente mandou SÓ o e-mail ("Email: fulana@gmail.com") e ele virou a "resposta das financeiras" → incerto → nenhuma bolha →
 * handoff nao_entendeu (31 min no silêncio); na volta, o e-mail não foi guardado e foi pedido de novo no fim. A mensagem que é SÓ um e-mail (com
 * no máximo "email:", "meu e-mail é", "segue", "aqui") é dado da ficha, não resposta das financeiras. Devolve o e-mail (minúsculo) ou null.
 */
export function respostaSoEmail(textos: string[]): string | null {
  const t = (textos ?? []).map((x) => String(x ?? '')).join(' ').trim().toLowerCase();
  if (!t) return null;
  const m = /[a-z0-9][a-z0-9._%+-]*@[a-z0-9][a-z0-9.-]*\.[a-z]{2,24}/i.exec(t);
  if (!m) return null;
  const email = m[0];
  if (!/^[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9][a-z0-9.-]{0,253}\.[a-z]{2,24}$/.test(email)) return null;
  const resto = t.replace(email, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\be-?mails?\b|\bendereco\b/g, ' ')   // antes das palavras soltas ("e-mail" começa com o "e" da lista)
    .replace(/\b(o|a|e|eh|meu|minha|segue|aqui|esse|este|ta|pronto|ok|oi|ola|bom dia|boa tarde|boa noite|por favor|obrigad[oa]|mandei|enviei|anota|anote|ai|esta|ne)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
  return resto === '' ? email : null;
}
/**
 * 02/12 16:05 (monitor, caso Everton): a PORTA 3 decidiu PASSAR (consignado no Agibank), mas as bolhas do modelo fizeram OUTRA pergunta
 * ("Além desse consignado, o senhor já teve empréstimo pessoal…?") sem prometer a análise — e 30 s depois saiu o áudio da visita ("enquanto eu
 * faço a sua análise…"): duas perguntas abertas e uma análise que ninguém anunciou. Passou e as bolhas PERGUNTAM sem prometer a análise =
 * o index regera com a decisão tomada (a mesma instrução do PASSA).
 */
export function perguntaSemPromessaAnalise(bolhas: string[]): boolean {
  const bs = bolhas ?? [];
  return bs.some((b) => String(b ?? '').includes('?')) && !prometeAnalise(bs);
}
/**
 * (15/11, caso Rosemari 8b9ffc78, ANTONIO 2.0) A decisão da PORTA 3 era "incerto" e a Iris soltou "eu já vou colocar o seu caso em análise agora mesmo" + "Só um
 * instante enquanto eu organizo tudo por aqui, tá bem?": a promessa não casava com a lista de cima, a sessão dormiu sem agenda até segunda 9h e a cliente ficou ~20 h
 * esperando um "só um instante". Mesmas promessas ditas de outro jeito: "colocar/passar … em análise", "o caso está em análise", "só um instante/momento",
 * "organizo tudo", "já volto/retorno/te aviso", "em breve te retorno". Texto normalizado (sem acento, minúsculo). Só serve para a PORTA 3 não-passa: quem casa é regerado
 * com a repergunta (e, se nem isso sair, chama um humano — o caminho que já existe).
 */
const RE_PROMETE_ESPERA = new RegExp([
  String.raw`\b(colocar|coloquei|colocando|botar|passar|passei|encaminhar|encaminhei|mandar|mandei|enviar|enviei|levar)\b.{0,40}\b(em|pra|para|na) analise\b`,
  String.raw`\b(caso|pedido)\b.{0,20}\b(esta|ficou|fica|vai ficar|ja esta) em analise\b`,
  String.raw`\bso um (instante|instantinho|momento|momentinho|minuto|minutinho|segundo|segundinho)\b`,
  String.raw`\borganizo (tudo|as coisas|os dados|o seu caso)\b|\bvou organizar (tudo|as coisas|os dados|o seu caso|as informacoes|a sua analise|a analise|essa analise)\b`,   // NÃO "só pra eu organizar o seu caso: você tem…?" (repergunta legítima)
  // (monitor 04/12 13:00, caso Fabiana) decisão "incerto" ("tem um mas não lembro em qual banco") e o modelo soltou "Vou passar o caso do seu filho pro
  // nosso time dar uma olhada agora" + "Vou organizar a análise por aqui agora, tudo bem?" — nenhuma repergunta, promessa no ar, sessão parada.
  String.raw`\b(passar|passo|passei|encaminhar|encaminho|encaminhei|levar|levo|repassar|repasso|repassei) (o |esse |este |a |essa )?(seu |sua |teu |tua )?(caso|pedido|situacao|analise)( d[oa] (seu |sua |teu |tua )?\w+)? (pro|para o|pra o|ao|para|pra|para a|pra a) (nosso |o nosso |a nossa |nossa )?(time|equipe|pessoal|analistas?|setor)\b`,
  String.raw`\bja (te |lhe )?(volto|retorno|trago|aviso)\b`,
  String.raw`\bem (breve|instantes|alguns minutos|poucos minutos) (te |lhe )?(volto|retorno|aviso|trago)\b`,
].join('|'));


// =====================================================================================================
// PROMESSA DE COLEGA (dono 09/10): quando a IA diz que um colega / a equipe / o pessoal vai FALAR com o
// cliente, isso TEM que virar alerta real pra EQUIPE (precisa_humano + nota interna; v3: alerta LEVE — a IA segue o
// processo, ver MOTIVOS_ALERTA_LEVE; representação continua handoff com aguardando_humano). Antes, a promessa saía em
// turno comum (nota de horário injetada em todo turno, menor/representação sem handoff no código) e o
// cliente ficava esperando alguém que nunca foi chamado. Esta é a rede de segurança: lê a bolha que VAI
// sair e diz se ela promete contato humano. CONSERVADORA de propósito — calibrada com as ~20 mil saídas
// reais da IA de 09/09 a 09/10 (ver tests/harness.test.ts, bloco PROM-*):
//  • SÓ afirmação: pergunta/oferta ("quer que um colega te ligue?", "posso pedir pra alguém da equipe te
//    ligar", "se preferir, um colega pode...") NÃO é promessa — a decisão é do cliente. A oferta só conta se
//    vier ANTES do verbo da promessa, na MESMA oração: "já chamei o pessoal do time pra falar com a senhora,
//    e sigo por perto se precisar" PROMETE (o "se precisar" é de outra oração).
//  • SÓ terceiros: "já te chamo", "já te trago o retorno", "eu assumo o atendimento" é a própria IA; e
//    auto-apresentação ("sou da equipe da CAF", "faço parte do time", "sou eu quem vai te acompanhar") também.
//  • "a gente" só promete com o que a IA NÃO faz: LIGAR, ou falar/chamar com HORA marcada ("amanhã a partir
//    das 9h a gente entra em contato"). "Em breve a gente te chama por aqui" pode ser a própria IA.
//  • "dar retorno" só com sujeito FORTE (colega/atendente…) ou pedido explícito ("avisei a equipe pra te darem
//    um retorno") — "o pessoal já te dá o retorno da análise" é a IA na espera da pré-aprovada. (v3: a trava vale só
//    pro SUBSTANTIVO "retorno"; o verbo — "o pessoal retorna pra senhora", "te retornam" — é contato.)
//  • v3 (09/10): MENSAGEM também é contato ("o pessoal te manda mensagem por aqui", "já te mandam mensagem") e
//    "ligar/retornar pra senhora / pro senhor" sem artigo. "É só me mandar mensagem" (o CLIENTE manda) não é.
//  • Negação/modal/passado ("o pessoal não consegue te ligar agora", "um colega pode te ligar", "a equipe
//    demorou a te chamar", "o pessoal tentou te ligar") não é promessa.
//  • Deflexão de valores do processo ("quem cuida do seu caso te explica depois", "quem olha é a pessoa que vai
//    atender a senhora") não é promessa de contato.
// Devolve a FRASE que promete (para o evento/nota interna) ou null.
// =====================================================================================================
function normProm(s: string): string {
  return (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
    // "não deve demorar pra te chamar" é promessa, não negação
    .replace(/\bnao (?:deve|devem|vai|vao) demorar(?: muito)?\b/g, 'logo');
}
// fronteira de ORAÇÃO (", e …", ", mas …", ", enquanto …", ";") marcada ANTES de normalizar (a pontuação some)
const SEP = 'qsepq';
const RE_SEP_ORACAO = /\s*;\s*|\s*,\s*(?=(?:e|mas|por[eé]m|enquanto|ent[aã]o)\s)/gi;
// quem é da CAF e não é a IA (sujeito da promessa)
const P_FORTE = String.raw`(?:colegas?|atendentes?|especialistas?|analistas?|consultor(?:a|es|as)?|uma pessoa|alguem d[ao] (?:nossa |nosso |meu )?(?:equipe|time|caf|escritorio)|(?:(?:a|essa) )?pessoa (?:que|da|do|de)|(?:a|essa) pessoa)`;
const P_EQUIPE = String.raw`(?:(?:a |nossa |da |na |pra |para a |com a )?equipe|(?:o|nosso|do|pro|ao|no|meu) time|(?:o|nosso|do|pro|ao|pelo|esse|no) pessoal|quem (?:cuida|analisa|estuda))`;
const P_FRACO = String.raw`(?:${P_EQUIPE}|quem vai|a gente|alguem)`;
// pronome (ele/ela/eles/elas) só vale com ANTECEDENTE da equipe no texto ANTES dele — "assim que ele te responder"
// (o PAI do cliente, conversa real de 01/10) não é colega
const RE_ANTECEDENTE = new RegExp(String.raw`\b(?:${P_FORTE}|${P_EQUIPE})\b`);
// palavras que, ENTRE o sujeito e o verbo, desfazem a promessa: 1ª pessoa (é a IA), negação, modal/possibilidade,
// PASSADO/tentativa ("a equipe demorou a te chamar", "o pessoal tentou te ligar ontem", "acabou demorando pra…")
const P_BLOQ = String.raw`(?:eu|vou|sigo|continuo|estou|to|fico|nao|nunca|ninguem|nem|pode|podem|poderia|poderiam|consegue|conseguem|conseguiria|conseguiriam|conseguir|conseguiu|conseguiram|precisaria|tiver|tiverem|terminar|demorou|demoraram|demorando|demorado|tentou|tentaram|tentando|tentei|acabou|acabaram|esqueceu|esqueceram|deveria|deveriam|devia|deviam|tinha|tinham)`;
const P_ENTRE = String.raw`(?:\s+(?!${P_BLOQ}\b)[a-z0-9]+){0,14}?`;
const P_OBJ = String.raw`(?:o senhor|a senhora|voce|vc|voces|vcs|o sr|a sra|seu [a-z]+|dona [a-z]+|com voce)`;
// "pra senhora" / "pro senhor" / "para a senhora" / "pra você" (v3, 09/10: "ligar pra senhora" sem o artigo escapava)
const P_PRA_OBJ = String.raw`(?:pra|pro|para|pros|pras)(?: o| a)? (?:senhor|senhora|sr|sra|voce|vc|voces|vcs|seu [a-z]+|dona [a-z]+)`;
// MENSAGEM como contato ("o pessoal te manda mensagem por aqui" — 9139048d, ef027b68, a9ed1c23, ba93f1aa, e4e6d902)
const P_MSG = String.raw`(?:uma |um |umas |a |as )?(?:mensage[mn]s?|mensagenzinha|msg|recado|audio|audiozinho)\b`;
const P_VERBO_MSG = String.raw`(?:mand|envi|escrev)(?:a|am|ar|ara|arao|ando|arem|e|em|er|era|erao|endo|erem)`;
// verbos de CONTATO (ação de terceiro em direção ao cliente)
const P_CONTATO = String.raw`(?:entr[a-z]* em contato|contat[a-z]+ (?:o senhor|a senhora|voce|vc)|(?:te|lhe) (?:cham|lig|procur|atend|retorn|respond)(?:a|am|ar|ara|arao|ando|arem|e|em|er|era|erao|endo|erem|ue|uem)\b|cham(?:a|am|ar|ara|arao|ando|arem) (?:${P_OBJ}|por aqui|aqui|no whats[a-z]*|pelo whats[a-z]*)|lig(?:a|am|ar|ara|arao|ando|arem|ue|uem) (?:${P_PRA_OBJ}|(?:pra|para) ${P_OBJ})|fal(?:a|am|ar|ara|arao|ando|arem) (?:direto |diretamente |melhor )?com ${P_OBJ}|convers(?:a|am|ar|ara|arao|ando|arem) (?:melhor |direto |diretamente |direitinho )?com ${P_OBJ}|acompanh(?:a|am|ar|ara|arao|ando|arem) (?:tudo com )?(?:o senhor|a senhora|voce|vc)\b|atend(?:e|em|er|era|erao|endo|erem) ${P_OBJ}|assum(?:e|em|ir|ira|irao|indo)\b|continu(?:a|am|ar|ara|arao|ando) (?:com ${P_OBJ}|o (?:seu )?atendimento|a conversa|o (?:seu )?caso)|segu(?:e|em|ir|ira|irao|indo) com ${P_OBJ}|(?:vem|vai vir|vira|vao vir) (?:aqui )?(?:continuar|falar|conversar|atender|ajudar|assumir|te|lhe)|(?:te |lhe )?d(?:a|ao|ar|ara|arao|arem|ando) (?:um |o )?retorno|retorn(?:a|am|ar|ara|arao|e|em|ando|arem) (?:${P_PRA_OBJ}|(?:pra|para|com|a) ${P_OBJ})|(?:te|lhe) ${P_VERBO_MSG} ${P_MSG}|${P_VERBO_MSG} ${P_MSG}(?: [a-z]+){0,2}? ${P_PRA_OBJ}|escrev(?:e|em|er|era|erao|endo|erem) ${P_PRA_OBJ}|(?:te |lhe )d(?:a|ar|ara|arao|ando) (?:uma )?ligad(?:a|inha)\b|d(?:a|ar|ara|arao|ando) (?:uma )?ligad(?:a|inha) ${P_PRA_OBJ})`;
// só com sujeito FORTE (colega/atendente…): ajudar/orientar/auxiliar/"dar uma força" também é contato humano
const P_CONTATO_FORTE = String.raw`(?:${P_CONTATO}|(?:te |lhe )?(?:ajud|auxili|orient)(?:a|am|ar|ara|arao|ando)\b|abr(?:e|em|ir|ira|indo) (?:a |sua |a sua )?conversa|(?:te|lhe) d(?:a|ar|ara|ando) (?:toda (?:a )?)?atencao|(?:te |lhe )?d(?:a|ar|ara|ando) (?:uma |um )?(?:forca|maozinha|mao|apoio|suporte)\b)`;
const RE_PROM_SUJEITO_FORTE = new RegExp(String.raw`\b(?<suj>${P_FORTE})\b(?<entre>${P_ENTRE})\s+(?<verbo>${P_CONTATO_FORTE})`, 'g');
const RE_PROM_SUJEITO_FRACO = new RegExp(String.raw`\b(?<suj>${P_FRACO})\b(?<entre>${P_ENTRE})\s+(?<verbo>${P_CONTATO})`, 'g');
// sujeito fraco + ajudar/orientar/atender… SÓ quando a IA acabou de ACIONAR a equipe ("vou chamar o pessoal da equipe pra
// orientar a senhora", "já avisei o pessoal que vai te ajudar") — sem o acionamento é a deflexão "o pessoal te ajuda depois"
const RE_PROM_FRACO_ACIONADO = new RegExp(String.raw`\b(?:cham|acion|avis|ped|pec|cobr|refor|cutuc|solicit|repass|encaminh)[a-z]*\b(?:\s+[a-z0-9]+){0,3}?\s+(?<suj>${P_EQUIPE})\b(?<entre>${P_ENTRE})\s+(?<verbo>${P_CONTATO_FORTE})`, 'g');
// "amanhã a partir das 9h a gente volta a se falar por aqui" — conversa marcada pro EXPEDIENTE (a IA não espera horário)
const RE_PROM_A_GENTE_SE_FALA = /\ba gente (?:[a-z0-9]+ ){0,3}?(?:(?:volt(?:a|amos|ar)|vai) a )?se fal(?:a|ar|amos)\b/g;
const RE_HORA_MARCADA = /\b(?:a partir d[ao]s?|as \d{1,2}|\d{1,2} ?h(?:s|rs)?|\d{1,2}h\d{2}|\d{1,2} horas)\b/;
const RE_PROM_PRONOME = new RegExp(String.raw`\b(?<suj>ele|ela|eles|elas)\b(?<entre>${P_ENTRE})\s+(?<verbo>${P_CONTATO})`, 'g');
// "a pessoa que vai te atender" é NOME (oração relativa), não promessa — só promete se vier um verbo de contato
// DEPOIS dela ("a pessoa que vai te atender te chama por aqui")
const RE_CONTATO_APOS = new RegExp(String.raw`^(?:\s+[a-z0-9]+){0,6}?\s+(?:${P_CONTATO_FORTE})`);
// sem sujeito, 3ª pessoa do PLURAL ("em breve entram em contato", "logo te chamam") — a IA fala em 1ª pessoa
const RE_PROM_PLURAL = /(?<!\b(?:nao|nunca|nem) (?:te |lhe |vao )?)\b(?:entram em contato|vao entrar em contato|(?:te |lhe )?(?:chamam|ligam|procuram|retornam)\b|te (?:chamarem|ligarem)\b|vao (?:te |lhe )?(?:chamar|ligar|procurar|atender|retornar)\b|falam com (?:o senhor|a senhora|voce|vc)|vao falar com (?:o senhor|a senhora|voce|vc)|(?:te|lhe) (?:mandam|enviam|escrevem) (?:uma |um )?(?:mensage[mn]s?|msg|recado)\b|vao (?:te|lhe) (?:mandar|enviar|escrever)\b)/g;
// HANDOVER explícito para uma PESSOA ("vou passar o seu atendimento para um colega", "chamei um colega",
// "pedi pro meu colega assumir"). Com equipe/time/pessoal NÃO basta ("passei tudo pro time" é ambíguo).
const P_ART = String.raw`(?:(?:o|a|os|as|um|uma|meu|minha|meus|minhas|nosso|nossa|um dos|uma das|dos|das|aqui|ja|agora)\s+){0,3}`;
const RE_PROM_HANDOVER = new RegExp(String.raw`\b(?:(?:passa|passo|passei|passar|passando|repass[a-z]*|encaminh[a-z]*|transfer[a-z]*)\b(?:\s+[a-z0-9]+){0,5}?\s+(?:pra|para|pro|pros|ao|aos|a)\s+${P_ART}${P_FORTE}|(?:cham(?:ei|o|ar|ando|amos)|acion(?:ei|o|ar|ando|amos)|avis(?:ei|o|ar|ando|amos)|ped(?:i|ir|indo|imos)|peco|solicit(?:ei|o|ar|ando|amos))\s+(?:(?:pra|para|pro|ao|a)\s+)?${P_ART}(?:${P_FORTE}|quem (?:cuida|analisa|estuda)))\b`, 'g');
// OFERTA/condição (o cliente decide) → não é promessa. Testada só no trecho da ORAÇÃO até o fim do verbo.
const RE_PROM_OFERTA = /^(?:(?:e|mas|entao|ai|ou)\s+)?(?:se|caso)\b|\b(?:se (?:o senhor|a senhora|voce|vc|preferir|quiser|precisar|for o caso|tiver)|caso (?:queira|prefira|o senhor|a senhora|voce)|posso (?:pedir|chamar|passar|acionar|solicitar|encaminhar)|quer que|prefere que|gostaria que|se achar melhor)\b/;
// auto-apresentação logo ANTES do sujeito: "sou da equipe", "faço parte do time", "aqui é da equipe" = a própria IA.
// "aqui e" sem acento também é conjunção ("deixei tudo por aqui e quem cuida do seu caso te chama") → só com "da/do".
const RE_AUTO_REF = /\b(?:sou|somos|faco parte|fazemos parte|meu nome e|trabalho)(?:\s+(?:d[aeo]s?|n[ao]s?|com))?$/;
const autoRef = (prefixo: string, suj: string): boolean =>
  RE_AUTO_REF.test(prefixo) || /\baqui e d[ao]s?$/.test(prefixo) || (/\baqui e$/.test(prefixo) && /^d[ao]s? /.test(suj));
// "quem vai …" com 1ª pessoa na oração = a IA ("sou eu quem vai te acompanhar", "quem vai seguir com o senhor sou eu")
const RE_PRIMEIRA_PESSOA = /\b(?:sou|eu|comigo|mim)\b/;
// "a gente" só promete com HORA marcada (a IA não espera o expediente) — ou ligando (a IA não liga)
const RE_TEMPO = /\b(?:amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo|a partir d[ao]s?|as \d{1,2}|\d{1,2} ?h(?:s|rs)?|\d{1,2}h\d{2}|\d{1,2} horas|logo cedo|cedinho|semana que vem|proxima semana)\b/;
// "dar retorno" com sujeito fraco só vale com PEDIDO explícito à equipe antes ("avisei a equipe pra te darem retorno",
// "repassei pro pessoal pra te darem o retorno") ou com HORA marcada ("segunda a partir das 9h a gente te dá um retorno")
const RE_PEDIDO_EQUIPE = /\b(?:avis|ped|pec|cobr|refor|acion|lembr|cutuc|pression|solicit|repass|passei|encaminh)[a-z]*\b/;

/** Casamentos de `re` (global) em `s`, inclusive sobrepostos (retoma 1 posição depois do início do anterior). */
function* casamentos(re: RegExp, s: string): Generator<RegExpExecArray> {
  let de = 0;
  for (let n = 0; n < 60 && de <= s.length; n++) {
    re.lastIndex = de;
    const m = re.exec(s);
    if (!m) return;
    yield m;
    de = m.index + 1;
  }
}

/**
 * A bolha PROMETE que alguém da equipe (não a IA) vai falar/chamar/ligar/assumir com o cliente?
 * Frase a frase: pergunta (termina em "?") e oferta/condição não contam. Devolve a frase ou null.
 * Passe o texto já sem emoji; para um TURNO, passe as bolhas juntas ("\n") — o antecedente de "ele/eles" pode estar
 * na bolha anterior ("Chamei um colega do time." + "Ele já fala com a senhora.").
 */
export function prometeContatoEquipe(txt: string): string | null {
  const frases = String(txt ?? '').split(/(?<=[.!?…])\s+|\n+/).map((f) => f.trim()).filter(Boolean);
  let anterior = '';   // texto normalizado das frases anteriores (antecedente de pronome)
  for (const f of frases) {
    // "…, tá bom?" / "…, viu?" / "…, tudo bem?" / "…, pode ser?" / "…, fechado?" no fim é muleta de fala, não
    // pergunta: "a equipe te chama amanhã, tá bem?" PROMETE (o que é OFERTA continua pego pela RE_PROM_OFERTA)
    const fs = f.replace(/,?\s*(?:t[áa] (?:bom|bem|certo|joia|ok|combinado)|tudo (?:bem|bom|certo|joia|ok|tranquilo)|pode ser|fechado|combinado|beleza|certinho|viu|n[ée]|t[áa]|ok|certo|pode ficar tranquil[oa])\s*\?+\s*$/i, '.');
    if (/\?\s*$/.test(fs)) continue;                // pergunta / oferta ("quer que um colega te ligue?")
    const s = normProm(fs.replace(RE_SEP_ORACAO, ` ${SEP} `));
    const antes = anterior;
    anterior = `${anterior} ${s}`;
    if (!s) continue;
    const inicioOracao = (i: number) => { const k = s.lastIndexOf(SEP, i); return k >= 0 ? k + SEP.length : 0; };
    const fimOracao = (i: number) => { const k = s.indexOf(SEP, i); return k >= 0 ? k : s.length; };
    // trecho da oração ATÉ o fim do casamento: é aí que mora a oferta/condição que desfaz a promessa
    const ofertaAntes = (m: RegExpExecArray) => RE_PROM_OFERTA.test(s.slice(inicioOracao(m.index), m.index + m[0].length).trim());
    const prefixo = (m: RegExpExecArray) => s.slice(inicioOracao(m.index), m.index).trim();

    for (const m of casamentos(RE_PROM_HANDOVER, s)) if (!ofertaAntes(m)) return f;
    for (const m of casamentos(RE_PROM_PLURAL, s)) if (!ofertaAntes(m)) return f;
    for (const m of casamentos(RE_PROM_SUJEITO_FORTE, s)) {
      const g = m.groups ?? {};
      if (ofertaAntes(m) || autoRef(prefixo(m), g.suj ?? '')) continue;
      if (/\bpessoa que(?: (?:vai|ira|vao))?$/.test(`${g.suj ?? ''}${g.entre ?? ''}`.trim())
          && !RE_CONTATO_APOS.test(s.slice(m.index + m[0].length, fimOracao(m.index)))) continue;
      // "quem cuida do seu caso te ajuda a ajustar isso DEPOIS" = deflexão do processo (o analista resolve no fim)
      if (/^(?:(?:te|lhe) )?(?:ajud|auxili|orient)/.test(g.verbo ?? '') && /\bdepois\b/.test(s.slice(inicioOracao(m.index), fimOracao(m.index)))
          && !RE_TEMPO.test(s)) continue;
      return f;
    }
    for (const m of casamentos(RE_PROM_SUJEITO_FRACO, s)) {
      const g = m.groups ?? {};
      const suj = g.suj ?? '', verbo = g.verbo ?? '';
      if (ofertaAntes(m) || autoRef(prefixo(m), suj)) continue;
      if (suj === 'quem vai' && RE_PRIMEIRA_PESSOA.test(s.slice(inicioOracao(m.index), fimOracao(m.index)))) continue;
      if (suj === 'a gente' && !/^(?:(?:te|lhe) )?lig/.test(verbo) && !RE_TEMPO.test(s)) continue;
      if (/\bretorno\b/.test(verbo) && !RE_PEDIDO_EQUIPE.test(prefixo(m)) && !RE_TEMPO.test(s)) continue;
      return f;
    }
    for (const m of casamentos(RE_PROM_FRACO_ACIONADO, s)) {
      if (ofertaAntes(m) || autoRef(prefixo(m), m.groups?.suj ?? '')) continue;
      return f;
    }
    if (RE_HORA_MARCADA.test(s)) for (const m of casamentos(RE_PROM_A_GENTE_SE_FALA, s)) if (!ofertaAntes(m)) return f;
    for (const m of casamentos(RE_PROM_PRONOME, s)) {
      if (ofertaAntes(m)) continue;
      const ctxAntes = `${antes} ${s.slice(0, m.index)}`;
      if (!RE_ANTECEDENTE.test(ctxAntes)) continue;
      if (/\bretorno\b/.test(m.groups?.verbo ?? '') && !RE_PEDIDO_EQUIPE.test(ctxAntes) && !RE_TEMPO.test(s)) continue;
      return f;
    }
  }
  return null;
}

/**
 * Nota de HORÁRIO ("fora do horário — um atendente entra em contato a partir das 9h") é o que fazia a IA
 * prometer colega em turno comum. Só entra quando o turno de fato chama humano (o chamador sabe: retorno,
 * triagem, conclusão, despedida de handoff) ou quando a sessão JÁ está aguardando humano. Turno de
 * cutucão (nudge) não leva a nota — salvo quando o CÓDIGO já decidiu chamar o humano neste turno
 * (handoffDecidido): aí o cliente precisa ouvir QUANDO vai ser atendido.
 * v3 (dono 09/10): também com ALERTA LEVE no caminho (alertaEquipe = a equipe já foi avisada nesta sessão, ou o cliente
 * pediu uma pessoa neste turno) — a IA segue o processo, mas se a pessoa cobrar "quando vão me chamar?" ela sabe o
 * horário. A própria nota manda falar disso só no fecho ou se a pessoa cobrar, nunca no meio da coleta.
 */
export function incluirNotaHorario(o: { ehNudge?: boolean; vaiChamarHumano?: boolean; aguardandoHumano?: boolean; handoffDecidido?: boolean; alertaEquipe?: boolean }): boolean {
  if (o.handoffDecidido) return true;
  if (o.ehNudge) return false;
  if (o.vaiChamarHumano === false) return false;
  return o.vaiChamarHumano === true || o.aguardandoHumano === true || o.alertaEquipe === true;
}

// =====================================================================================================
// ALERTA LEVE (decisão do dono 09/10): quando a IA promete colega ('prometeu_colega') ou o cliente pede uma pessoa
// ('pediu_humano'), a EQUIPE recebe o alerta (conversas.precisa_humano + nota interna), mas a IA SEGUE O PROCESSO
// NORMAL: continua respondendo, perguntando, recebendo documentos e mandando a pré-aprovada. NÃO entra em
// acompanhamento (dados.aguardando_humano), NÃO cai no silêncio anti-placebo, nada fica travado esperando humano.
// O marcador é dados.alerta_equipe (informativo; não liga acompanhamento/placebo). Exceção: 'representacao'
// (menor/tutela/curatela/procuração) continua handoff de verdade (aguardando_humano — a IA só acompanha).
// Humano escreveu na conversa → o trigger pausa a sessão, como sempre.
// =====================================================================================================
export const MOTIVOS_ALERTA_LEVE = ['prometeu_colega', 'pediu_humano'] as const;
export type MotivoAlertaLeve = typeof MOTIVOS_ALERTA_LEVE[number];
export function ehAlertaLeve(motivo: unknown): motivo is MotivoAlertaLeve {
  return motivo === 'prometeu_colega' || motivo === 'pediu_humano';
}

/**
 * Início do turno: conversas.precisa_humano ligado PAUSA a IA? Só quando é um alerta EXTERNO (outro mecanismo do
 * sistema). Não pausa: handoff suave da própria IA (dados.aguardando_humano — modo acompanhamento) nem ALERTA LEVE
 * (motivo prometeu_colega/pediu_humano — só a IA SDR grava esses motivos; não depende do dados, que pode não ter sido
 * gravado se o patch do turno falhou depois de acender o alerta).
 */
export function pausaPorPrecisaHumano(o: { precisaHumano?: unknown; motivo?: unknown; aguardandoHumano?: unknown }): boolean {
  return o.precisaHumano === true && !o.aguardandoHumano && !ehAlertaLeve(o.motivo);
}

/**
 * Persistência do alerta leve: acende (nota interna + precisa_humano + dados.alerta_equipe) só quando NENHUM alerta está
 * aceso na conversa agora — no máximo 1 alerta leve por sessão enquanto precisa_humano já estiver ligado (o cliente
 * pedindo de novo / a IA prometendo de novo não gera outra nota). Humano já chamado (aguardando_humano) → nada.
 */
export function acenderAlertaLeve(o: { motivo?: unknown; aguardandoHumano?: unknown; precisaHumanoAgora?: unknown }): boolean {
  return ehAlertaLeve(o.motivo) && !o.aguardandoHumano && o.precisaHumanoAgora !== true;
}

/**
 * Sessão marcada ANTES da v3 com aguardando_humano='prometeu_colega'/'pediu_humano' (ex.: alerta aceso à mão em 09/10)
 * vira alerta leve: sai do acompanhamento e a IA volta ao processo normal. O alerta da equipe (precisa_humano) fica.
 * Devolve o patch de dados, ou null quando não há nada a converter.
 */
export function normalizarAlertaLegado(dados: Record<string, unknown> | null | undefined): { aguardando_humano: null; alerta_equipe: MotivoAlertaLeve; acomp_replies: 0 } | null {
  const ag = dados?.aguardando_humano;
  return ehAlertaLeve(ag) ? { aguardando_humano: null, alerta_equipe: ag, acomp_replies: 0 } : null;
}

/**
 * Flags de "pergunta do PROCESSO já feita". Quando o turno é REGERADO com a nota de horário (o texto novo não faz
 * pergunta), elas não podem ficar marcadas: a PORTA seguinte leria a próxima fala do cliente como resposta a uma
 * pergunta que nunca saiu ("Sim" virando "tem nas 5" → pré-aprovada; "não" virando "ninguém na família" → NE).
 */
export const FLAGS_PERGUNTA_PROCESSO = ['perguntou_familiar', 'financeiras_perguntada', 'financeiras_reperguntada'] as const;
export function semPerguntasDoProcesso(dadosPatch: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!dadosPatch) return dadosPatch;
  const dp = { ...dadosPatch };
  for (const k of FLAGS_PERGUNTA_PROCESSO) delete dp[k];
  return dp;
}

/**
 * Turno que CHAMA humano fora do expediente precisa sair com a nota de horário (o cliente ouve QUANDO será
 * atendido). Regera as bolhas (gerarDespedida, que leva a nota) quando:
 *  • o handler decidiu o handoff DEPOIS de gerar o texto sem a nota (handoff do modelo na qualificação, extratos); ou
 *  • a rede de segurança achou promessa de colega num turno que não chamava ninguém.
 * Nunca com copy fixa, em turno que encerra a sessão, ou com humano JÁ chamado (o aviso já saiu). Promessa (rede) em
 * turno que MUDA de etapa também não regera: o texto da transição (ex.: a pergunta do gov.br) não pode sumir — o
 * alerta sai do mesmo jeito.
 * v3 (dono 09/10): ALERTA LEVE (prometeu_colega/pediu_humano) NUNCA regera — a IA segue o processo e o texto do turno
 * (a pergunta da PORTA, o pedido do documento, o "vou fazer a análise") tem que sair. O chamador também tira as flags
 * de pergunta do processo do dadosPatch quando regera (semPerguntasDoProcesso): o texto regerado não pergunta nada.
 * notaHorario = texto da nota ('' dentro do expediente ou agente 24h).
 */
export function regerarComNotaHorario(o: {
  notaHorario: string; handoffNoTurno: boolean; bolhasSemNota?: boolean; promessa?: boolean; alertaLeve?: boolean;
  copiaFixa?: boolean; statusNovo?: string; aguardandoHumano?: unknown; etapaNova?: string;
}): boolean {
  if (!o.notaHorario || o.copiaFixa || o.statusNovo || o.aguardandoHumano) return false;
  if (o.handoffNoTurno) return o.bolhasSemNota === true;
  return o.promessa === true && !o.alertaLeve && !o.etapaNova;
}

/**
 * A rede "prometeu colega" roda neste turno? Só quando ninguém foi chamado ainda (nem neste turno, nem antes) e o
 * turno NÃO encerra a sessão — despedida de não elegível ("se precisar, a equipe fica à disposição") não é handoff.
 * (20/10) 'concluida' também fecha a sessão: é o JUROS que confirmou o benefício e mandou a copy fixa do dono.
 */
export function redePromessaAtiva(o: { chamarHumano?: string; aguardandoHumano?: unknown; statusNovo?: string }): boolean {
  return !o.chamarHumano && !o.aguardandoHumano && o.statusNovo !== 'encerrada' && o.statusNovo !== 'concluida';
}

// ---- QUALIFICAÇÃO: handoff pedido pelo modelo (acao="handoff") ----
// representação legal: titular MENOR, tutela/curatela/procuração, "sou responsável legal / por ele". "Não sou o
// responsável pela casa" (comprovante) NÃO é; "menor valor/parcela" NÃO é.
const RE_REPRESENTACAO = /\b(?:menor(?! (?:valor|parcela|taxa|preco|prestacao|juros|desconto|prazo))|d[ei] ?menor|crianca|adolescente|represent[a-z]*|responsavel (?:legal|por (?:ele|ela|eles|elas)|dele|dela)|responsabilidade legal|sob (?:a )?(?:minha |sua )?responsabilidade|tutel[a-z]*|tutor[a-z]*|curatel[a-z]*|curador[a-z]*|interdi[a-z]*|procuracao|procurador[a-z]*|guarda (?:judicial|definitiva|provisoria|dele|dela|do|da))\b/;
// o CLIENTE pediu pessoa/ligação ("pode me ligar", "quero falar com uma pessoa", "tem alguém pra me atender")
// revisão 09/10: "lig-" só com "me" antes ("me liga", "pode me ligar"); "falar/conversar" só com quem
// ("com alguém/pessoa/atendente…", "por telefone") — "posso falar uma coisa?" e "não liga não" não são pedido.
const RE_PEDIU_HUMANO = /^(?:sim |quero |prefiro |pode ser )?(?:com )?(?:uma|um) (?:pessoa|atendente|humano)(?: (?:por favor|de verdade))?$|\b(?:(?:me|mi) lig(?:a|ar|ue|uem|am)\b|(?:quero|queria|gostaria de|posso|preciso|prefiro|tem como|da pra|pode) (?:falar|conversar) (?:com (?:alguem|uma pessoa|um atendente|uma atendente|voces|vcs|o pessoal|a equipe|o escritorio|o consultor|a consultora|o gerente|o responsavel)|por telefone|pelo telefone)\b|falar com (?:uma |um |a |o )?(?:pessoa|atendente|humano|alguem|gente|equipe|escritorio|consultor[a-z]*|gerente|responsavel)|pessoa de verdade|(?:um|uma|atendente|atendimento) humano|ser atendid[oa] por|alguem (?:pra|para|que|pode|me) (?:me )?(?:atend|ajud|lig|respond|fal)[a-z]*|por telefone|ligacao|telefonar|chamada de video|video ?chamada)/;

export function sinalRepresentacao(txt: string): boolean { return RE_REPRESENTACAO.test(normProm(txt)); }
const RE_QUER_VISITA = /\b(ir (ai|ate ai|ate o escritorio|no escritorio|na empresa|pessoalmente)|passar ai|dar uma passada|visit[a-z]*|pessoalmente|presencial[a-z]*|marcar (um )?horario|agendar|onde (voces )?ficam|endereco)\b/;
// (monitor 03/12, caso Elmo) "Sim uma.pessoa" — resposta curta a "se preferir falar com uma pessoa, é só me pedir" — não era pego e virou aceite da proposta.
export function pediuHumano(textos: string[]): boolean { return (textos ?? []).some((t) => RE_PEDIU_HUMANO.test(normProm(t))); }

/**
 * (11/11 Clóvis) triagem do gov.br: o modelo quase sempre deixa dados_extraidos.tem_govbr VAZIO num "Sim"/"Tenho" seco, e o
 * vazio virava 'incerto' → a etapa não entregava ('coleta_extratos') e o "Ok" seguinte caía em handoff 'nao_entendeu'
 * (2ª fala de "chamei um colega", motivo errado pra equipe). Leitura do código para a resposta DIRETA e curta; qualquer
 * outra coisa segue com o modelo (null).
 */
const RE_GOVBR_NAO_SABE = /^(?:nao sei|sei nao|nao lembro|nao tenho certeza|acho que nao sei)\b/;
const RE_GOVBR_NAO = /^(?:nao|n|nunca usei|nao tenho|nao uso|tenho nao|uso nao)(?: (?:tenho|uso|nao|senhora|senhor|moca|obrigad[oa]))*$/;
const RE_GOVBR_SIM = /^(?:sim|s|ss|tenho|uso|tenho sim|sim tenho|sim uso|uso sim|tenho e uso|sim senhora|sim senhor|tenho a senha|sim tenho a senha)(?: (?:sim|tenho|uso|senhora|senhor|moca))*$/;
export function respostaGovbrDireta(textos: string[]): 'sim' | 'nao' | 'nao_sabe' | null {
  const ts = (textos ?? []).map((t) => normProm(t).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (ts.length !== 1) return null;
  const t = ts[0];
  if (RE_GOVBR_NAO_SABE.test(t)) return 'nao_sabe';
  if (RE_GOVBR_NAO.test(t)) return 'nao';
  if (RE_GOVBR_SIM.test(t)) return 'sim';
  return null;
}

/** monitor 06/12 17:40 (caso José Fernando): ligação já marcada, ele mandou "👍🏻" e depois "Bom Domingo." — o MODELO registrou tem_govbr="sim" no
 *  voto de bom domingo e o roteiro da documentação do INSS (T90 + lista + T91, oferta da senha) saiu para quem só se despediu. Emoji puro ou só um
 *  voto/cumprimento ("bom domingo", "boa noite pra você também", "igualmente") NÃO responde a pergunta do gov.br: a leitura do modelo volta a 'incerto'. */
const RE_VOTO_PURO = /^(?:(?:muito )?obrigad[oa] )?(?:(?:um |uma )?(?:bom|boa|otimo|otima|feliz|excelente) (?:dia|tarde|noite|domingo|sabado|feriado|descanso|semana|fim de semana|final de semana)|igualmente|amem|fica com deus|fique com deus|deus (?:te |lhe |a |o )?abencoe)(?: (?:pra|para|a) (?:voce|vc|voces|ti|tu|senhora|a senhora|senhor|o senhor|todos|nos))?(?: tambem)?(?: igualmente)?$/;
export function soVotoOuEmoji(textos: string[]): boolean {
  const brutos = (textos ?? []).map((t) => String(t ?? '')).filter((t) => t.trim());
  if (!brutos.length || brutos.length > 3) return false;
  return brutos.every((b) => { const t = normProm(b).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); return t === '' ? !/[0-9?]/.test(b) : RE_VOTO_PURO.test(t); });
}

/**
 * Qualificação: o modelo pediu handoff (acao="handoff"). Só vira alerta com CONFIRMAÇÃO — o modelo às vezes marca
 * "handoff" no "vou encaminhar seu caso para o time analisar" da PORTA 3, e obedecer roubava o PASSA (a pré-aprovada
 * não saía). Confirma (e dá o motivo do alerta) quando:
 *  • há sinal de REPRESENTAÇÃO (menor/tutela/curatela/procuração/responsável legal) no que o CLIENTE escreveu (turno ou
 *    histórico) ou no motivo dado pelo modelo → 'representacao';
 *  • o cliente PEDIU uma pessoa/ligação neste turno → 'pediu_humano';
 *  • as bolhas PROMETEM contato de colega (prometeContatoEquipe) → 'representacao' se elas falam de representação,
 *    senão 'prometeu_colega' ('pediu_humano' quando o modelo disse que foi pedido de pessoa).
 * v3: motivo_handoff do modelo é enum (representacao | pediu_humano | outro). 'pediu_humano' do modelo vale sozinho só
 * quando o turno NÃO tem texto pra conferir (áudio/arquivo: o código não lê) — com texto, o pedido tem que estar no texto.
 * Sem nada disso → null (o handoff do modelo é ignorado e as PORTAS seguem).
 */
export function confirmarHandoffQualificacao(o: {
  motivoModelo?: string | null; textosTurno: string[]; historicoCliente?: string[]; bolhas: string[];
}): 'representacao' | 'pediu_humano' | 'prometeu_colega' | null {
  // 02/12 (dono: "a Iris tem que responder a todos os clientes sem passar para um humano"): representação (filho menor, tutela,
  // curatela) NÃO passa mais para o colega — a Iris segue com os dados do titular do benefício, como no caminho do familiar.
  const turno = (o.textosTurno ?? []).filter((t) => String(t ?? '').trim());
  const modeloPediu = String(o.motivoModelo ?? '').trim() === 'pediu_humano';
  if (pediuHumano(turno) || (modeloPediu && !turno.length)) return 'pediu_humano';
  // VISITA (dono 29/10): quer vir ao escritório e o modelo passou pro colega marcar o horário → avisa a equipe
  if (String(o.motivoModelo ?? '').trim() === 'outro' && turno.some((t) => RE_QUER_VISITA.test(normProm(t)))) return 'prometeu_colega';
  if (prometeContatoEquipe((o.bolhas ?? []).join('\n'))) {
    return modeloPediu ? 'pediu_humano' : 'prometeu_colega';
  }
  return null;
}

/**
 * Motivo do alerta quando a REDE (promessa sem handoff) dispara: na qualificação, promessa num caso de
 * representação vira 'representacao' (congela a qualificação — ver qualificacaoEmAcompanhamento). Fora isso é alerta
 * LEVE: 'pediu_humano' quando o cliente pediu uma pessoa NESTE turno (textosTurno), senão 'prometeu_colega'.
 * (20/10) A etapa juros_beneficio (JUROS: confirmar o benefício) é qualificação também — mesmo congelamento.
 */
export function motivoRede(o: { etapa: string; textosCliente: string[]; bolhas: string[]; textosTurno?: string[] }): 'representacao' | 'pediu_humano' | 'prometeu_colega' {
  // 02/12 (dono): representação não vira mais handoff (a Iris segue)
  return pediuHumano(o.textosTurno ?? []) ? 'pediu_humano' : 'prometeu_colega';
}

/**
 * Qualificação: o que fazer com o handoff CONFIRMADO do modelo (acao="handoff")?
 *  • null      → ignora: não é handoff, não foi confirmado (o PASSA não é roubado), humano JÁ chamado (sem alerta
 *                duplicado), ou uma regra DETERMINÍSTICA do processo oficial (v63) já decidiu — PORTA 3 "não tem nas 5" e
 *                PORTA 2 "ninguém na família recebe" seguem não elegível; o "áudio sem leitura" da PORTA 3 já chama humano
 *                pelo próprio caminho (nao_entendeu).
 *  • 'handoff' → REPRESENTAÇÃO (menor/tutela/curatela): chama o humano e a qualificação NÃO avança (sem análise, sem
 *                pré-aprovada pedindo documentos do menor); os turnos seguintes congelam (qualificacaoEmAcompanhamento).
 *  • 'alerta'  → pediu pessoa / prometeu colega: ALERTA LEVE (v3, dono 09/10) — a equipe é avisada (precisa_humano +
 *                nota) mas o processo oficial segue igual — as PORTAS e o PASSA andam, a pré-aprovada sai, e a sessão NÃO
 *                entra em acompanhamento (sem aguardando_humano).
 */
export function decidirHandoffQualificacao(o: {
  acao: string; motivo: 'representacao' | 'pediu_humano' | 'prometeu_colega' | null; porta3: boolean;
  encerraPorta3?: boolean; humanoSemLeitura?: boolean;
  recebe?: string; familiar?: string; perguntouFamiliar?: boolean; aguardandoHumano?: boolean;
}): 'handoff' | 'alerta' | null {
  if (o.acao !== 'handoff' || !o.motivo || o.aguardandoHumano) return null;
  if (o.porta3) { if (o.encerraPorta3 || o.humanoSemLeitura) return null; }
  else if ((o.recebe === 'nao' || o.perguntouFamiliar === true) && o.familiar === 'nao') return null;
  return o.motivo === 'representacao' ? 'handoff' : 'alerta';
}

/**
 * Depois do handoff de REPRESENTAÇÃO (menor/tutela/curatela) a qualificação CONGELA: a IA só acompanha (acolhe e
 * responde) — não pergunta financeiras, não marca financeiras_*, não diz "vou fazer a análise", não agenda a
 * pré-aprovada (que pediria documentos de um MENOR). Quem decide o caso é o humano.
 */
export function qualificacaoEmAcompanhamento(aguardandoHumano: unknown): boolean {
  return aguardandoHumano === 'representacao';
}

/**
 * Roteamento do turno na QUALIFICAÇÃO: arquivo mandado já na qualificação vai pra coleta (credita o documento). Com a
 * qualificação CONGELADA por representação, o turno de arquivo também é de acompanhamento (v3): credita, confirma o que
 * chegou e NÃO pede o próximo item / não pergunta o gov.br / não muda etapa.
 */
export function rotaTurnoQualificacao(o: { arquivos: number; aguardandoHumano?: unknown }): 'qualificacao' | 'coleta' | 'coleta_acompanhamento' {
  if (!(o.arquivos > 0)) return 'qualificacao';
  return qualificacaoEmAcompanhamento(o.aguardandoHumano) ? 'coleta_acompanhamento' : 'coleta';
}

/**
 * Insistência em VALORES (2ª vez) troca o turno por "chamei o especialista" (chamarHumano 'quer_falar_valores'). v3: NÃO
 * sobrescreve um handoff de REPRESENTAÇÃO do mesmo turno — trocar o motivo soltava o congelamento da qualificação.
 */
export function escalarPorValores(o: { perguntasValores: number; aguardandoHumano?: unknown; chamarHumano?: string }): boolean {
  // 02/12 (dono: "responder a todos os clientes sem passar para um humano"): perguntar de valores não passa mais o cliente para a equipe —
  // a Iris segue respondendo (o valor sai da análise). Fica a assinatura para os testes antigos.
  void o; return false;
}

// =====================================================================================================
// REGRA DO DONO (14/10): cliente que diz que é CLT (carteira assinada) ou AUTÔNOMO (inclui MEI) e NÃO
// recebe benefício do INSS → NÃO ELEGÍVEL direto, SEM a pergunta do familiar (escolha explícita do dono,
// mesmo quando há pai/mãe/avó que recebe). Varredura de 14/10: 22 CLT confirmados ficaram parados na
// pergunta da família sem resposta. Revisão adversarial 14/10: "Trabalho de carteira assinada" SOZINHO não
// encerra (aposentado/auxílio-doença que também trabalha — casos reais 82612f1f, 451d41e7): o index.ts
// repergunta UMA vez o benefício próprio; só encerra com negativa do benefício (negaBeneficioProprio).
// NOVA DECISÃO DO DONO (20/10): CLT/autônomo que negou o benefício NÃO encerra mais — vai pra PORTA 2 (a pergunta
// do PARENTE, como qualquer "não recebo"); quem decide é decidirRegime (fim do arquivo). As regex abaixo NÃO mudaram
// (o espelho SQL ne_sinal_texto replica as três: mudar uma, mudar a outra).
// Na dúvida as funções devolvem null/false (o processo das PORTAS segue normal).
// =====================================================================================================
export type RegimeTrabalho = 'clt' | 'autonomo';
/** simVale: "Sim"/"Recebo" solto conta como benefício próprio (false quando a pergunta pendente é a da FAMÍLIA).
 *  perguntaBeneficio: a última pergunta da empresa foi "recebe benefício do INSS?" → "Não sou CLT" = "Não. Sou CLT". */
export interface OpcoesRegime { simVale?: boolean; perguntaBeneficio?: boolean }

function normRegime(s: string): string {
  return (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s?]/g, ' ').replace(/\s+/g, ' ').trim();
}
/** Falas do turno quebradas em ORAÇÕES ("Não, sou CLT" → "nao" | "sou clt"); ponto/vírgula entre dígitos não quebra. */
function oracoes(textos: string[]): string[] {
  return (textos ?? []).flatMap((t) => String(t ?? '').split(/(?<!\d)[.,](?!\d)|[;!\n]+|\s+-\s+/)).map(normRegime).filter(Boolean);
}
const P_PARENTE = String.raw`(?:filh[oa]s?|marido|esposa?|mae|pai|irma[o]?s?|genro|nora|net[oa]s?|sobrinh[oa]s?|companheir[oa]|sogr[oa]|ti[oa]|avo|avos|vo|vovo|cunhad[oa]|padrasto|madrasta|entead[oa]|namorad[oa])`;
const RE_PARENTE = new RegExp(String.raw`\b${P_PARENTE}\b`);
// regime em si. MEI só com marca ("sou MEI", "tenho MEI", fala = "mei") — "mei" solto é erro de "meu"/"meio".
// "registrado/fichado" só em 1ª pessoa ("sou/trabalho registrada") — "já está registrado" é outra coisa.
const RE_REG_CLT = /\b(clt|celetista|carteira assinada|de carteira|assalariad[oa])\b|\b(sou|trabalho|estou|to|tou|eu sou)\s+(registrad[oa]|fichad[oa])\b/;
const RE_REG_AUTO = /\b(autonom[oa]s?|microempreendedor[a]?|(trabalho|trabalha|trabalhando) por conta( propria)?|por conta propria)\b|^(eu )?(sou |tenho )?(um |uma )?mei$|\b(sou|tenho|eu sou|abri|tenho um|sou um|sou uma)\s+(um\s+|uma\s+)?mei\b/;
const P_REG_RAIZ = String.raw`(?:clt|celetista|carteira|registrad|fichad|assalariad|autonom|mei\b|microempreendedor|por conta|conta propria)`;
// "não sou CLT", "não trabalho de carteira", "não sou mais autônomo", "nem autônomo" — tira SÓ o regime negado
const RE_REG_NEGADO = new RegExp(String.raw`\b(?:nao|nunca|nem|n|naum|num)\s+(?:sou|trabalho|tenho|estou|to|tou|fui|era)(?:\s+mais)?(?:\s+(?:de|com|como|um|uma))?\s+${P_REG_RAIZ}[a-z]*(?:\s+assinada)?|\bnem\s+(?:de\s+|um\s+|uma\s+)?${P_REG_RAIZ}[a-z]*(?:\s+assinada)?`, 'g');
// "Não sou CLT" SOZINHO respondendo à pergunta do benefício = "Não. Sou CLT" (forma mais comum nas conversas reais)
const RE_NAO_SOU_REGIME = /^(?:nao|n|nn|naum|num)\s+(?:sou|trabalho(?:\s+(?:de|com))?)\s+(?:clt|celetista|carteira assinada|de carteira|autonom[oa]|mei)$/;
// o regime é de OUTRA pessoa ("minha filha é CLT", "ele trabalhava de carteira")
const RE_REG_TERCEIRO = new RegExp(String.raw`\b(?:(?:meu|minha|meus|minhas|o|a)\s+${P_PARENTE}(?:\s+[a-z]+){0,2}|ele|ela|eles|elas)\s+(?:e|eh|sao|trabalha|trabalham|trabalhou|trabalhava|era|eram|foi|tambem e)\s+(?:de\s+|um\s+|uma\s+)?${P_REG_RAIZ}`);
// verbo de 3ª pessoa/passado SEM 1ª pessoa ("E trabalhou de carteira assinada") não é o regime de quem escreve
const RE_REG_3A = /\b(trabalhou|trabalhava|trabalha|trabalham|era|foi)\b/;
const RE_REG_1A_VERBO = /\b(sou|eu|trabalho|estou|to|tou|tenho)\b/;
// produto, não a pessoa ("consignado CLT", "crédito do trabalhador")
const RE_REG_PRODUTO = /\b(consignado|emprestimo|credito|antecipacao)\s+(do\s+|de\s+|pelo\s+|pra\s+)?(clt|trabalhador|carteira)\b/;
// pergunta sobre o critério ("precisa ser CLT?", "aceita autônomo?", "achei que era pra MEI")
const RE_REG_PERGUNTA = new RegExp(String.raw`\b(?:precisa|aceita|aceitam|serve|servem|pode|podem|da pra|faz|fazem|atende|atendem|vale|tem pra|e so pra|e so para|so pra|so para|achei que era pra|achei que era para|achei que fosse pra|achei que fosse para|era pra|era para)\b(?:\s+[a-z]+){0,3}\s+${P_REG_RAIZ}`);
// benefício NEGADO sai antes de procurar o próprio ("não sou aposentada", "não recebo nada do INSS"); para no próximo verbo
const RE_BENEF_NEGADO = /\b(?:nao|nunca|nem|n)\s+(?:sou|recebo|tenho|ganho|estou|to|tou|fui|e)(?:\s+(?!mas\b|porem\b|so\b|recebo\b|ganho\b|sou\b|eu\b|tenho\b|estou\b|to\b|tou\b)[a-z]+){0,3}\s+(?:aposentad[oa]|aposentadoria|pensionista|pensao|bpc|loas|auxilio|beneficio[a-z]*|inss|encostad[oa]|afastad[oa])\b|\bsem\s+(?:beneficio|aposentadoria|pensao)\b/g;
// benefício PRÓPRIO: 1ª pessoa ("sou aposentada", "recebo pensão", "me aposentei", "tô afastado", "resebo do INSS"),
// posse ("minha aposentadoria", "meu benefício", "tô de atestado") — sempre valem;
// oração que COMEÇA pelo benefício ("Aposentada", "Aposentadoria mais…") e "sim/recebo" soltos — só sem parente no turno
const RE_BENEF_1A = /\b(?:sou|eu sou|to|tou|estou|fui|ja sou)\s+(?:aposentad[oa]|pensionista|afastad[oa]|encostad[oa]|beneficiari[oa])\b|\bme aposentei\b|\b(?:recebo|resebo|ganho|eu recebo|tenho)\s+(?:[a-z0-9]+\s+){0,4}(?:pensao|aposentadoria|bpc|loas|auxilio|beneficio[a-z]*|inss)\b|\b(?:recebo|resebo)\s+(?:do|pelo|no)\s+inss\b/;
const RE_BENEF_POSSE = /\b(?:minha)\s+(?:aposentadoria|pensao)\b|\bmeu\s+(?:beneficio|auxilio|bpc|loas)\b|\b(?:estou|to|tou)\s+(?:no\s+|pelo\s+)?inss\b|\b(?:estou|to|tou)\s+de\s+(?:atestado|pericia|licenca|auxilio)\b/;
const RE_BENEF_SO = /^(?:sim\s+)?(?:eu\s+)?(?:aposentad[oa]|aposentadoria|pensionista|bpc|loas|auxilio|afastad[oa]|encostad[oa]|pensao)\b/;
const RE_AFIRMA_RECEBE = /^(?:sim|s|ss|si|simm+|recebo|recebo sim|sim recebo|tenho sim|sim tenho|sim senhora|sim senhor|isso|claro)$/;
// 1ª pessoa explícita (oração longa só conta com ela)
const RE_REG_1A_PESSOA = /\b(sou|eu sou|eu e|trabalho|to trabalhando|estou trabalhando|tou trabalhando|tenho carteira|minha carteira|so trabalho|trabalho de|trabalho como|e clt|eu clt|estou de|to de|tou de)\b/;

/** O cliente afirma (neste turno) que ELE MESMO recebe benefício do INSS. */
export function afirmaBeneficioProprio(textos: string[], op: OpcoesRegime = {}): boolean {
  const brutas = oracoes(textos);
  const citaParente = brutas.some((o) => RE_PARENTE.test(o));
  const ors = brutas.map((o) => o.replace(RE_BENEF_NEGADO, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
  return ors.some((o) => RE_BENEF_1A.test(o) || RE_BENEF_POSSE.test(o)
    || (!citaParente && RE_BENEF_SO.test(o))
    || (!citaParente && op.simVale !== false && RE_AFIRMA_RECEBE.test(o)));
}

/** O cliente nega (neste turno) receber benefício: "Não", "Não recebo", "não sou aposentada", "nada", "sem benefício". */
export function negaBeneficioProprio(textos: string[]): boolean {
  if (afirmaBeneficioProprio(textos)) return false;
  return oracoes(textos).some((o) => /^(?:nao|naoo+|n|nn|naum|num|nop|nada|nenhum|negativo|nao senhora|nao senhor|infelizmente nao)$/.test(o)
    || /\b(?:nao|nunca|n)\s+(?:recebo|ganho)\b|\bnao\s+(?:sou|e)\s+(?:aposentad|pensionista)|\bnao\s+tenho\s+(?:nenhum\s+)?(?:beneficio|aposentadoria|pensao)|\bsem\s+beneficio\b|\bnao recebo nada\b/.test(o));
}

function regimeDaOracao(o0: string, op: OpcoesRegime): RegimeTrabalho | null {
  if (/\?\s*$/.test(o0) || RE_REG_PERGUNTA.test(o0)) return null;
  if (RE_REG_TERCEIRO.test(o0) || RE_REG_PRODUTO.test(o0)) return null;
  if (RE_REG_3A.test(o0) && !RE_REG_1A_VERBO.test(o0)) return null;
  const o = (op.perguntaBeneficio && RE_NAO_SOU_REGIME.test(o0))
    ? o0.replace(/^(?:nao|n|nn|naum|num)\s+/, '')
    : o0.replace(RE_REG_NEGADO, ' ').replace(/\s+/g, ' ').trim();
  if (!o) return null;
  const clt = RE_REG_CLT.test(o), auto = RE_REG_AUTO.test(o);
  if (!clt && !auto) return null;
  if (o.length > 40 && !RE_REG_1A_PESSOA.test(o)) return null;
  return clt ? 'clt' : 'autonomo';
}

/**
 * O CLIENTE declara (neste turno) que é CLT/carteira assinada ou autônomo/MEI? Devolve o regime ou null.
 * Não dispara com: negação daquele regime ("não sou CLT" — salvo SOZINHO respondendo à pergunta do benefício, e
 * "Não, sou CLT" é declaração), pergunta sobre o critério, regime de terceiro ("minha filha é CLT", "e trabalhou de
 * carteira"), produto ("consignado CLT"), benefício PRÓPRIO no turno ("sou aposentada e trabalho de carteira", "tô
 * afastado", "Sim" + "sou autônoma" quando a pergunta era do benefício dele). Oração longa (> 40) só com 1ª pessoa.
 * Escrita picada ("Trabalho de. Carteira. Asimada"): sem regime nas orações, testa a fala inteira.
 */
export function declaraRegimeTrabalho(textos: string[], op: OpcoesRegime = {}): RegimeTrabalho | null {
  const ors = oracoes(textos);
  if (!ors.length) return null;
  if (afirmaBeneficioProprio(textos, op)) return null;
  let achou: RegimeTrabalho | null = null;
  for (const o0 of ors) achou = achou ?? regimeDaOracao(o0, op);
  if (!achou) {
    for (const t of textos ?? []) {
      const inteiro = normRegime(t);
      if (inteiro && inteiro.length <= 80) achou = achou ?? regimeDaOracao(inteiro, op);
    }
  }
  return achou;
}

// =====================================================================================================
// PERGUNTA DAS 5 "NO AR" (furo achado na varredura de 14/10 — Sandra 03/10, Ângela 11/10, Daiane 12/10):
// no caminho do FAMILIAR a IA perguntou "A sua mãe tem empréstimo no Agibank, BMG, Facta, Mercantil ou
// Crefisa?" mas a flag financeiras_perguntada NÃO foi gravada (o modelo emendou a pergunta num turno que o
// código leu como "família incerta"). O "Não" seguinte caiu na PORTA 2, o modelo se despediu e a despedida
// derrubou a flag (N3) → tchau pro cliente, sessão viva e card aberto pra sempre. A fonte da verdade passa a
// ser também o TRANSCRIPT: se o último bloco da empresa antes das falas novas do cliente perguntou as 5, a
// resposta é lida pela PORTA 3.
// =====================================================================================================
const RE_NOMES_5 = /agi\s?bank|gbank|\bbmg\b|facta|mercantil|crefisa/g;

/** A fala cita pelo menos 2 das 5 financeiras E é pergunta (tem "?"). */
export function perguntaAsFinanceiras(fala: string): boolean {
  const s = (fala ?? '').toLowerCase();
  if (!s.includes('?')) return false;
  const nomes = new Set((s.match(RE_NOMES_5) ?? []).map((n) => n.replace(/\s/g, '').replace('gbank', 'agibank')));
  return nomes.size >= 2;
}

/**
 * Último bloco de falas da EMPRESA (linhas "[você]" / "[atendente humano]") antes das falas finais do cliente
 * no transcript. Vazio se o transcript não termina com fala do cliente.
 */
export function blocoEmpresaAntesDoCliente(transcript: string): string[] {
  const linhas = (transcript ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  let i = linhas.length - 1;
  if (i < 0 || !linhas[i].startsWith('[cliente]')) return [];
  while (i >= 0 && linhas[i].startsWith('[cliente]')) i--;
  const bloco: string[] = [];
  while (i >= 0 && !linhas[i].startsWith('[cliente]')) { bloco.unshift(linhas[i]); i--; }
  return bloco;
}

/** A pergunta DAS 5 foi feita em forma de MEMÓRIA ("sabe se…", "lembra se…", "sabe dizer…", "recorda…"): um "não" seco
 *  é "não sei". Olha só a oração que cita as financeiras (outra pergunta de memória na mesma bolha não conta). */
export function perguntaDeMemoria(transcript: string): boolean {
  const RE_ALVO = /financeira|empr[eé]stimo|agi ?bank|bmg|facta|mercantil|crefisa/;
  const linha = [...blocoEmpresaAntesDoCliente(transcript)].reverse().find((l) => l.includes('?') && RE_ALVO.test(l.toLowerCase())) ?? '';
  const s = linha.toLowerCase();
  const m = s.search(RE_ALVO);
  if (m < 0) return false;
  const ini = Math.max(s.lastIndexOf('?', m), s.lastIndexOf('.', m), s.lastIndexOf('!', m)) + 1;
  const fim = s.indexOf('?', m);
  const seg = s.slice(ini, fim < 0 ? undefined : fim + 1);
  return /\b(sab(e|eria)|lembr(a|aria)|record(a|aria))\b[^?]*\bse\b|\bsab(e|eria) (me )?dizer\b/i.test(seg);
}

/** A pergunta das 5 está "no ar": o último bloco da empresa antes das falas novas do cliente perguntou as financeiras. */
export function perguntaFinanceirasNoAr(transcript: string): boolean {
  return blocoEmpresaAntesDoCliente(transcript).some((l) => perguntaAsFinanceiras(l));
}

/** (monitor 04/12 14:15, caso Nilza) resposta SECA de afirmação ("sim", "Sim!", "quero", "pode", "ok", "sim eu quero") — até 4 palavras, só afirmação,
 *  sem financeira citada e sem "não". É o "sim" que responde à ÚLTIMA pergunta da Iris, seja ela qual for. */
const AFIRMACAO_SECA_PALAVRAS = new Set(['sim', 's', 'si', 'isso', 'quero', 'pode', 'ser', 'ok', 'okay', 'ta', 'bom', 'tabom', 'claro', 'aham', 'uhum', 'beleza', 'certo', 'vamos', 'bora',
  'eu', 'seguir', 'prosseguir', 'proceguir', 'continuar', 'com', 'a', 'analise', 'blz', 'perfeito', 'otimo', 'show', 'joia', 'tudo', 'bem']);
const AFIRMACAO_SECA_NUCLEO = /^(sim+|s|si|isso|quero|pode|ok|okay|claro|aham|uhum|beleza|certo|vamos|bora|blz|perfeito|otimo|show|joia|ta)$/;
export function afirmacaoSeca(textos: string[]): boolean {
  const msgs = (textos ?? []).map((t) => normFin(String(t ?? ''))).filter(Boolean);
  if (!msgs.length) return false;
  return msgs.every((t) => {
    const ps = t.split(' ');
    return ps.length <= 4 && ps.every((p) => AFIRMACAO_SECA_PALAVRAS.has(p)) && ps.some((p) => AFIRMACAO_SECA_NUCLEO.test(p));
  });
}

/** (monitor 04/12 14:15, caso Michele) a última fala da Iris PERGUNTOU se a pessoa consegue mandar/enviar/avisar ("Consegue me enviar assim que achar?",
 *  "A senhora acha que consegue me mandar hoje?", "Consegue me avisar quando enviar?"): o "Sim" a isso é promessa de mandar, não pede OUTRA pergunta —
 *  senão vira o ping-pong "fico aguardando + pergunta" → "Sim" → … (4 voltas em 20 min). */
const RE_PERGUNTA_ENVIO = /\b(consegue|consegues|conseguiria|conseguem|pode|poderia|podes|da pra|vai conseguir|acha que consegue|tem como)\b[^?]{0,60}\b(me |nos )?(mandar|enviar|avisar|passar|encaminhar)\b[^?]{0,60}\?/;
export function perguntaDeEnvioNoAr(transcript: string): boolean {
  return blocoEmpresaAntesDoCliente(transcript).some((l) => RE_PERGUNTA_ENVIO.test(l.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')));
}

// =====================================================================================================
// BENEFÍCIO PERGUNTADO PELO ROBÔ (dono 20/10): no fluxo inicial (EMPRÉSTIMO caf_emprestimo e JUROS caf_video_juros) o
// robô pergunta POR ÚLTIMO, depois do nome e do CPF, se a pessoa recebe benefício do INSS. A sessão da IA nasce DEPOIS
// da resposta, com a semente dados.beneficio_robo = { perguntou: true, classe, resposta, msg_id, em } (classe do parser
// do robô — sim | nao | incerto | audio; resposta = texto cru ≤300 ou null; em = criado_em da resposta). Sem a semente
// (timeout de 10 min sem resposta, sessão antiga, retomada) tudo segue exatamente como antes.
// =====================================================================================================
export interface BeneficioRobo { classe: string | null; resposta: string | null; msgId: string | null; em: string | null }

/** Semente do robô normalizada (null = sessão sem a chave → comportamento de antes). */
export function beneficioRoboDe(dados: Record<string, unknown> | null | undefined): BeneficioRobo | null {
  const b = dados?.beneficio_robo;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const o = b as Record<string, unknown>;
  if (o.perguntou === false) return null;
  const txt = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return { classe: txt(o.classe), resposta: txt(o.resposta), msgId: txt(o.msg_id), em: txt(o.em) };
}

/**
 * Watermark do 1º TURNO pós-robô: sem processado_ate, abertura ainda não enviada e com beneficio_robo.em válido →
 * devolve o marco (a resposta ao robô). Nos demais turnos (ou sem a semente) → null: o corte de sempre.
 */
export function marcoBeneficioRobo(dados: Record<string, unknown> | null | undefined): { em: string; msgId: string | null } | null {
  if (!dados || dados.processado_ate || dados.abertura_enviada === true) return null;
  const br = beneficioRoboDe(dados);
  if (!br?.em || !Number.isFinite(Date.parse(br.em))) return null;
  return { em: br.em, msgId: br.msgId };
}

/**
 * Mensagens NOVAS do turno: as buscadas menos as já vistas. Com o marco do 1º turno pós-robô, só as que chegaram A
 * PARTIR da resposta ao robô (criado_em >= em, comparado por Date.parse — o banco grava microssegundos) ou a própria
 * resposta (msg_id). O CPF, que caía na janela de 5s de sobreposição em ~46% das sessões ("CPF anotado com sucesso"),
 * nunca entra; a resposta — texto OU áudio — sempre entra, mesmo com a sessão nascendo mais de 5s depois dela.
 */
export function novasDoTurno<T extends { id: string; criado_em: string }>(
  fetched: T[], vistas: Set<string>, marco: { em: string; msgId: string | null } | null,
): T[] {
  const base = (fetched ?? []).filter((m) => !vistas.has(m.id));
  if (!marco) return base;
  const corte = Date.parse(marco.em);
  return base.filter((m) => (!!marco.msgId && m.id === marco.msgId) || Date.parse(m.criado_em) >= corte);
}

/** 1º turno pós-robô COM a resposta na mão (texto ou áudio): a IA lê a resposta em vez de abrir perguntando o benefício. */
export function posRoboBeneficio(dados: Record<string, unknown> | null | undefined, nTextos: number, nAudios: number): boolean {
  return !!beneficioRoboDe(dados) && dados?.abertura_enviada !== true && (nTextos > 0 || nAudios > 0);
}

// PORTA 2 decidida pelo CÓDIGO (CLT/autônomo que negou o benefício; JUROS): as bolhas que vão sair perguntam da
// FAMÍLIA? Alguma pergunta ("?") + família/parente/alguém da casa ou um parente (mãe, pai, avó, filho…). Sem isso o
// chamador regera com a decisão tomada — e só grava perguntou_familiar quando a pergunta saiu de fato.
const RE_FALA_FAMILIA = new RegExp(String.raw`\b(?:familia|familiar(?:es)?|parentes?|alguem (?:da|na|de) (?:sua |tua )?casa|${P_PARENTE})\b`);
export function perguntaDaFamilia(bolhas: string[]): boolean {
  const bs = (bolhas ?? []).map((b) => String(b ?? ''));
  // "Bolsa Família"/"salário-família" são benefício, não parente (revisão 21/10, como no citaFamiliaCliente): "O Bolsa Família
  // não é do INSS. A senhora recebe mais algum benefício?" NÃO é a pergunta do parente
  return bs.some((b) => b.includes('?')) && RE_FALA_FAMILIA.test(normRegime(bs.join(' ')).replace(/\b(?:bolsa|bosa|salario) familia\b/g, ' '));
}

// Benefício que NÃO é do INSS (30 dias até 20/10: ~3,5% das respostas — Bolsa Família, pensão alimentícia,
// aposentadoria/pensão do estado, da prefeitura, militar, IPE/SIAPE, servidor público). O afirmaBeneficioProprio lê
// "sou aposentada pela prefeitura" / "pensionista militar" como benefício próprio; no JUROS isto impede concluir
// "recebe" com um desses (código × modelo discordando → repergunta; nunca "sim" pra Bolsa Família/servidor/militar).
const RE_NAO_INSS = /\b(?:bolsa(?: familia)?|bosa familia|pensao aliment[a-z]*|alimenticia|estad(?:o|ual)|prefeitura|municip(?:io|al)|militar(?:es)?|exercito|marinha|aeronautica|siape|ipe|ipergs|faps|servidor(?:a)?(?: public[oa])?|funcionari[oa] public[oa])\b/;
export function citaBeneficioNaoInss(textos: string[]): boolean {
  return (textos ?? []).some((t) => RE_NAO_INSS.test(normRegime(t)));
}

/**
 * REGRA CLT/AUTÔNOMO — decisão PURA do bloco de regime (EMPRÉSTIMO e JUROS):
 *  • 'familia'    → regime + negou o benefício próprio (no turno, já registrado, ou na resposta à repergunta): PORTA 2,
 *                   a pergunta do PARENTE (dono 20/10 — até então era NÃO ELEGÍVEL direto, sem a pergunta da família);
 *  • 'repergunta' → SÓ o regime ("Trabalho de carteira assinada", "Não sou CLT" à pergunta do benefício), 1ª vez:
 *                   pergunta UMA vez se ELE MESMO recebe benefício (aposentado/afastado que também trabalha);
 *  • null         → não se aplica: as PORTAS decidem. Inclui o veto (benefício próprio, representação…), a pergunta da
 *                   FAMÍLIA já feita (aí o "Não, sou CLT" responde à família: PORTA 2 decide — ninguém recebe → NE) e o
 *                   parente que recebe já citado no turno (não repergunta o benefício próprio).
 */
export function decidirRegime(o: {
  regime: RegimeTrabalho | null; regimeAnterior: RegimeTrabalho | null; veto: boolean; negou: boolean;
  familiaNoAr: boolean; familiar?: string;
}): 'familia' | 'repergunta' | null {
  if (!(o.regime || o.regimeAnterior) || o.veto || o.familiaNoAr) return null;
  if (o.negou) return 'familia';
  if (o.regime && !o.regimeAnterior && o.familiar !== 'sim') return 'repergunta';
  return null;
}

// =====================================================================================================
// JUROS ABUSIVO — etapa juros_beneficio (dono 20/10). No canal JUROS a IA entra SÓ pra quem respondeu ao robô que NÃO
// recebe benefício (ou resposta incerta/áudio) e SÓ confirma o benefício: PORTA 1 (quando a resposta ao robô não ficou
// clara) e PORTA 2 (parente). Nada de empréstimo, pré-aprovada, documentos, gov.br nem as 5 financeiras. "Sim" (próprio
// ou parente) → o robô fecha como o juros de hoje (index.ts chama juros_beneficio_concluir); parente "não" → NE.
// =====================================================================================================
export type DecisaoJurosBeneficio =
  | 'handoff' | 'concluir_proprio' | 'concluir_familiar' | 'nao_elegivel'
  | 'perguntar_familia' | 'reperguntar_familia' | 'reperguntar_beneficio' | 'reperguntar_regime'
  | 'confirmar_familiar_inss';

/**
 * Decisão PURA de um turno da etapa juros_beneficio:
 *  • 'handoff' (representação confirmada) antes de tudo — quem decide o caso é o humano;
 *  • turno SEM resposta pra ler (abertura sem a resposta à vista, só foto/arquivo): nunca conclui nem descarta — só
 *    pergunta (a da família quando o robô já leu "não");
 *  • família já perguntada: parente "sim" → concluir_familiar; benefício próprio afirmado pelo modelo E pelo código
 *    (e não é benefício de fora do INSS) → concluir_proprio; parente "não" (ou o modelo se despediu) → nao_elegivel;
 *    resto → reperguntar_familia;
 *  • regra CLT (decidirRegime): regime + negou → família (parente já citado → concluir_familiar); só o regime → 1x;
 *  • parente que recebe citado por conta própria ("meu filho recebe") → concluir_familiar;
 *  • PARENTE "sim" com benefício de fora do INSS no texto ("minha mãe recebe Bolsa Família", "meu pai é aposentado do
 *    estado") → confirmar_familiar_inss em TODOS os ramos acima (revisão 20/10): concluir aqui leva a opp pra Lead
 *    Qualificado e o juros-iniciar-caso abre o caso — a mesma trava do benefício próprio, nunca "sim" de fora do INSS;
 *  • benefício próprio "sim" do modelo: benefício de fora do INSS no texto (Bolsa Família, prefeitura, militar…) ou o
 *    robô leu "não" e o código não confirma → reperguntar_beneficio (código × modelo discordando: ninguém ganha
 *    sozinho); senão → concluir_proprio;
 *  • "não" (do modelo, do código ou do robô no 1º turno) ou benefício de fora do INSS → perguntar_familia;
 *  • resto (incerto, áudio sem leitura clara) → reperguntar_beneficio.
 */
export function decidirJurosBeneficio(o: {
  recebe: string; familiar: string; acao: string; handoff?: 'handoff' | 'alerta' | null;
  familiaNoAr: boolean; classeRobo?: string | null;
  regime?: RegimeTrabalho | null; regimeAnterior?: RegimeTrabalho | null; vetoRegime?: boolean;
  negaCodigo?: boolean; afirmaCodigo?: boolean; naoInss?: boolean; semResposta?: boolean;
}): DecisaoJurosBeneficio {
  if (o.handoff === 'handoff') return 'handoff';
  if (o.semResposta) return o.familiaNoAr ? 'reperguntar_familia' : (o.classeRobo === 'nao' ? 'perguntar_familia' : 'reperguntar_beneficio');
  const afirma = !!o.afirmaCodigo && !o.naoInss;
  // parente "sim" do modelo só conclui sem benefício de fora do INSS no texto do turno
  const familiarSim = (): DecisaoJurosBeneficio => (o.naoInss ? 'confirmar_familiar_inss' : 'concluir_familiar');
  if (o.familiaNoAr) {
    if (o.familiar === 'sim') return familiarSim();
    if (o.recebe === 'sim' && afirma) return 'concluir_proprio';
    if (o.familiar === 'nao' || o.acao === 'encerrar') return 'nao_elegivel';
    return 'reperguntar_familia';
  }
  const reg = decidirRegime({
    regime: o.regime ?? null, regimeAnterior: o.regimeAnterior ?? null,
    veto: !!o.vetoRegime || o.recebe === 'sim' || afirma,
    negou: !!o.negaCodigo || (!!o.regimeAnterior && o.recebe === 'nao'),
    familiaNoAr: false, familiar: o.familiar,
  });
  if (reg === 'familia') return o.familiar === 'sim' ? familiarSim() : 'perguntar_familia';
  if (reg === 'repergunta') return 'reperguntar_regime';
  if (o.familiar === 'sim' && o.recebe !== 'sim') return familiarSim();
  if (o.recebe === 'sim') return (o.naoInss || (o.classeRobo === 'nao' && !afirma)) ? 'reperguntar_beneficio' : 'concluir_proprio';
  if (o.recebe === 'nao' || o.negaCodigo || o.naoInss || o.classeRobo === 'nao') return 'perguntar_familia';
  return 'reperguntar_beneficio';
}

// =====================================================================================================
// REVISÃO 20/10 do fluxo "o robô pergunta o benefício" — travas puras que o index.ts usa (testadas no harness, BEN-009+).
// =====================================================================================================

// A própria pessoa falou da FAMÍLIA no texto do turno ("Não, e ninguém da minha família recebe", "minha mãe também não").
// "Bolsa Família"/"salário-família" são benefício, não parente — saem antes do teste.
function citaFamiliaCliente(textos: string[]): boolean {
  const t = normRegime((textos ?? []).join(' ')).replace(/\b(?:bolsa|bosa|salario) familia\b/g, ' ');
  return RE_FALA_FAMILIA.test(t) || /\bninguem (?:la )?(?:em|de|da|na) casa\b|\b(?:meus|os|seus|teus) pais\b/.test(t);
}

/**
 * EMPRÉSTIMO, PORTA 2: o familiar_recebe="nao" do MODELO vale como "ninguém na família recebe" (→ NÃO ELEGÍVEL)? Fora do
 * 1º turno pós-robô, sim — como sempre foi. No 1º turno pós-robô a pergunta da família ainda NÃO saiu e o modelo pode
 * preencher os dois campos lendo um "Não" dado ao robô (a resposta mais comum): só vale com a família já perguntada
 * (flag ou no ar) ou quando a própria pessoa falou dela. Senão é a pergunta do parente que sai (a mesma proteção do
 * JUROS, que só lê o parente "não" com a família no ar).
 */
export function familiarNaoValeNe(o: { familiar: string; posRobo: boolean; familiaPerguntada: boolean; textos: string[] }): boolean {
  if (o.familiar !== 'nao') return false;
  if (!o.posRobo || o.familiaPerguntada) return true;
  return citaFamiliaCliente(o.textos);
}

/** Nenhuma bolha pergunta nada: sem nudge (JUROS: 0; EMPRÉSTIMO: desligado no canal), a pessoa fica sem o que responder. */
export function semPergunta(bolhas: string[]): boolean {
  return !(bolhas ?? []).some((b) => String(b ?? '').includes('?'));
}

/** Bolha gerada que PERGUNTA de documento/foto/conta (identidade, RG, CNH, comprovante, conta de luz/água/telefone/internet).
 *  Documento só é pedido pela lista, depois do aceite: antes disso (financeiras — monitor 23/11, Vanildo — e a pergunta da
 *  FAMÍLIA — monitor 27/11, Andrieli: o gancho da nota de voz copiou o exemplo do prompt "tem a conta de luz aí?" embaixo do
 *  áudio que perguntava do parente) a bolha não sai. */
const RE_PEDE_DOCUMENTO = /\b(identidade|documentos?|rg|cnh|comprovante|fotos?|conta de (luz|agua|telefone|internet))\b/;
function bolhaPedeDocumento(b: string): boolean {
  const s = String(b ?? '');
  return s.includes('?') && RE_PEDE_DOCUMENTO.test(s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
}
export function pedeDocumento(bolhas: string[]): boolean {
  return (bolhas ?? []).some(bolhaPedeDocumento);
}
/** Tira só as bolhas que pedem documento; as outras seguem na ordem. */
export function semPedidoDocumento(bolhas: string[]): string[] {
  return (bolhas ?? []).filter((b) => !bolhaPedeDocumento(b));
}

/**
 * Linha da resposta ao robô no contexto do modelo (montarContexto):
 *  • 'coletado'  → classe do robô sim/nao: entra em DADOS JÁ COLETADOS (a IA não pergunta de novo);
 *  • 'confirmar' → incerto/áudio e a IA ainda não registrou recebe_inss: NÃO é dado coletado — fica FORA daquela seção,
 *                  como pendência a confirmar (revisão 20/10: debaixo de "NUNCA peça de novo" contradizia o "não deu pra
 *                  saber → refaça" e o modelo podia responder sem pergunta nenhuma);
 *  • null        → sem a semente, timeout, ou o benefício já resolvido pela própria IA (o transcript conta o resto).
 */
export function beneficioRoboNoContexto(dados: Record<string, unknown> | null | undefined): 'coletado' | 'confirmar' | null {
  const br = beneficioRoboDe(dados);
  if (!br || br.classe === 'sem_resposta') return null;
  if (br.classe === 'sim' || br.classe === 'nao') return 'coletado';
  return (dados?.recebe_inss === 'sim' || dados?.recebe_inss === 'nao') ? null : 'confirmar';
}

/**
 * TIMEOUT do robô (EMPRÉSTIMO): a pessoa mandou o CPF e não respondeu a pergunta do benefício em 10 min; o robô fecha em
 * silêncio e a sessão nasce SEM a semente. O transcript termina com a pergunta do robô ("[você] … benefício do INSS …?")
 * sem fala do cliente depois: a abertura da IA retoma a pergunta com outras palavras (não é a "mesma pergunta repetida"
 * que a etapa proíbe — ela não foi respondida).
 */
export function perguntaBeneficioSemResposta(transcript: string): boolean {
  const linhas = (transcript ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  for (let i = linhas.length - 1; i >= 0 && !linhas[i].startsWith('[cliente]'); i--) {
    const l = normRegime(linhas[i]);
    if (linhas[i].startsWith('[você]') && l.includes('?') && /\bbeneficio/.test(l) && /\binss\b/.test(l)) return true;
  }
  return false;
}

/**
 * TRAVA DE ETAPA POR CANAL (revisão 20/10). Ligar ia_enabled no JUROS faz o worker rodar QUALQUER sessão 'ativa' do
 * canal — e só a juros_beneficio tem persona e objetivo do juros; as demais etapas são do EMPRÉSTIMO (financeiras,
 * pré-aprovada, documentos, gov.br). Caminhos reais até lá: o botão "Ativar a IA nesta conversa" (ia_conversa_toggle
 * religa sessões antigas pausadas/handoff — mais de 50 em conversas do JUROS em 21/10, quase todas de triagem_govbr/
 * extratos/coleta_docs, que o ia_sessoes_canal_reparar traz pro canal quando a IA liga — e, sem sessão, cria
 * qualificacao_inss), o "Recomeçar" (qualificacao_inss) e o RETORNO pelo anúncio (fn_ia_sessao_mensagem cria 'retorno').
 * Devolve as etapas permitidas no canal, ou null = todas (o de sempre):
 *  • ia_config.etapas_permitidas (lista não vazia) manda, se existir;
 *  • senão, canal cujo fluxo de PRODUÇÃO (bot_canal_config.fluxo_slug) é o do juros (caf_video_juros*) → só
 *    juros_beneficio. O fluxo_slug_teste NÃO entra de propósito: um teste de slug do juros no canal do empréstimo
 *    pausaria a IA de produção inteira.
 */
export function etapasPermitidasCanal(iaConfig: Record<string, unknown> | null | undefined, fluxoSlug: string | null | undefined, irisJurosConversa = false): string[] | null {
  const cfg = iaConfig?.etapas_permitidas;
  if (Array.isArray(cfg)) {
    const l = cfg.map((e) => String(e ?? '').trim()).filter(Boolean);
    if (l.length) return l;
  }
  // 01/11 (D18): com a Iris ligada para o JUROS completo (iris_config.juros_conversa), a etapa dela entra junto
  // 02/11 (dono): a Iris continua o atendimento do JUROS até a documentação (explica o processo, pede o que falta) — então, com a
  // Iris ligada no canal, as etapas de coleta dela também valem; sem isso a sessão era pausada com "etapa_fora_do_canal" e ninguém respondia.
  const ETAPAS_COLETA_IRIS = ['qualificacao_inss', 'coleta_docs', 'docs_pessoais', 'comprovante_residencia', 'declarante', 'triagem_govbr', 'extratos', 'conclusao'];
  return /^caf_video_juros/.test(String(fluxoSlug ?? '')) ? (irisJurosConversa ? ['juros_beneficio', 'juros_conversa', ...ETAPAS_COLETA_IRIS] : ['juros_beneficio']) : null;
}
export function etapaForaDoCanal(etapa: string, permitidas: string[] | null | undefined): boolean {
  return Array.isArray(permitidas) && permitidas.length > 0 && !permitidas.includes(etapa);
}

// =====================================================================================================
// JANELA DA IRIS POR ETAPA (08/11): a janela global (iris.ts, seg–sex 9h–18h sem feriado) NÃO muda. Uma etapa pode ter a
// sua própria: a `qualificacao_retomada` (carteira que respondeu à abertura) atende das 6h às 22h (Brasília), TODOS os
// dias, fim de semana e feriado inclusos. Etapa sem override → null (vale a janela global, como hoje).
// =====================================================================================================
export interface JanelaIrisEtapa { iniMin: number; fimMin: number; todosOsDias: boolean }
export const JANELA_IRIS_POR_ETAPA: Record<string, JanelaIrisEtapa> = {
  qualificacao_retomada: { iniMin: 6 * 60, fimMin: 22 * 60, todosOsDias: true },
};
const SP_MS = -3 * 3_600_000;   // America/Sao_Paulo (sem horário de verão desde 2019)
/** null = a etapa não tem override (vale a janela global). true/false = dentro/fora da janela própria. */
export function dentroDaJanelaIrisEtapa(etapa: string, agoraMs: number): boolean | null {
  const j = JANELA_IRIS_POR_ETAPA[etapa];
  if (!j) return null;
  const sp = new Date(agoraMs + SP_MS);
  const min = sp.getUTCHours() * 60 + sp.getUTCMinutes();
  return min >= j.iniMin && min < j.fimMin;
}
/** Próxima abertura da janela própria da etapa (o próprio instante se já está dentro). `jitterMs` só na abertura. */
export function proximaAberturaJanelaEtapa(etapa: string, agoraMs: number, jitterMs = 0): number {
  const j = JANELA_IRIS_POR_ETAPA[etapa];
  if (!j || dentroDaJanelaIrisEtapa(etapa, agoraMs)) return agoraMs;
  const sp = new Date(agoraMs + SP_MS);
  const min = sp.getUTCHours() * 60 + sp.getUTCMinutes();
  const dia0 = Date.UTC(sp.getUTCFullYear(), sp.getUTCMonth(), sp.getUTCDate());
  const dia = min < j.iniMin ? dia0 : dia0 + 24 * 3_600_000;   // antes das 6h: hoje; depois das 22h: amanhã
  return dia + j.iniMin * 60_000 - SP_MS + Math.max(0, jitterMs);
}

// =====================================================================================================
// 12/11 — A IRIS CONTINUA ATENDENDO (dono, caso Eliane: "AQUI A IRIS PODE CONTINUAR ATENDENDO")
//  1) Aviso automático NÃO para a Iris (rede de segurança do pós-fluxo, robô, campanha do Antônio, os pedidos da própria
//     IA): o aviso fica registrado para a equipe. Só a REPRESENTAÇÃO (menor/tutela/curatela/procuração) para. Quem para a
//     Iris é alguém da equipe escrevendo na conversa (gatilho fn_ia_sessao_mensagem + a guarda "humano assumiu").
//  2) "30 minutos" (dono): a Iris chamou um colega e ninguém da equipe escreveu em 30 min → ela retoma sozinha; o pedido
//     fica registrado (precisa_humano + nota interna). Representação nunca retoma sozinha. Teto: 3 retomadas por dia.
//  3) "1 a cada 5 min" (dono): quem ficou sem resposta ANTES disto volta pela fila do banco (iris_retomada_fila): no
//     máximo 1 cliente a cada 5 min por número; a Iris responde a última mensagem e segue de onde parou.
// =====================================================================================================
export const RETOMA_HANDOFF_MIN = 30;
export const RETOMA_HANDOFF_MAX_DIA = 3;
/** Espera (min) a partir da qual a resposta abre com um pedido de desculpas pela demora. */
export const RETOMA_DESCULPA_MIN = 20;

/** O precisa_humano deixa a IRIS seguir? Sim para qualquer motivo, menos a representação. (A IA de sempre segue pausando.) */
export function avisoNaoPausaIris(motivo: unknown): boolean {
  return motivo !== 'representacao';
}

/** Dia (SP) das retomadas — o mesmo corte do contador do acompanhamento. */
export function diaRetomada(agoraMs: number): string {
  return new Date(agoraMs - 3 * 3_600_000).toISOString().slice(0, 10);
}

/** Quantas vezes o pedido de colega já venceu HOJE nesta sessão (dados.handoff_expirado = { dia, n, ... }). */
export function retomadasHoje(dados: Record<string, unknown> | null | undefined, agoraMs: number): number {
  const he = dados?.handoff_expirado as Record<string, unknown> | null | undefined;
  return he && typeof he === 'object' && he.dia === diaRetomada(agoraMs) ? (Number(he.n) || 0) : 0;
}

/**
 * O pedido de colega da Iris venceu? 30 min desde dados.aguardando_humano_em sem ninguém da equipe escrever (quem escreve
 * PAUSA a sessão pelo gatilho; a guarda "humano assumiu" confere de novo antes de qualquer resposta). Representação nunca
 * vence. Sem carimbo = pedido feito antes de 12/11 (já passou dos 30 min). No máximo RETOMA_HANDOFF_MAX_DIA por dia.
 */
export function handoffVenceu(dados: Record<string, unknown> | null | undefined, agoraMs: number): boolean {
  const ag = dados?.aguardando_humano;
  if (typeof ag !== 'string' || !ag || ag === 'representacao') return false;
  if (retomadasHoje(dados, agoraMs) >= RETOMA_HANDOFF_MAX_DIA) return false;
  // 24/11 (Margarina): no fim de processo o pedido segue (aguardando_humano_em não renova) e venceu 3x em 7 min, cada vez
  // zerando o teto de 5 respostas. Depois de um vencimento, o próximo só vem 30 min depois dele.
  const he = dados?.handoff_expirado as Record<string, unknown> | null | undefined;
  const ultimo = he && typeof he === 'object' ? Date.parse(String(he.em ?? '')) : NaN;
  if (Number.isFinite(ultimo) && agoraMs - ultimo < RETOMA_HANDOFF_MIN * 60_000) return false;
  const em = Date.parse(String(dados?.aguardando_humano_em ?? ''));
  if (!Number.isFinite(em)) return true;
  return agoraMs - em >= RETOMA_HANDOFF_MIN * 60_000;
}

/**
 * Quando acordar a sessão no fim do pedido de colega (30 min + 20 s) — só para responder o que o acompanhamento calou.
 * null = sem pedido em curso, representação, sem carimbo, teto do dia, ou o fim DESTE pedido já foi conferido
 * (dados.fim_pedido_checado = o carimbo: a conferência é uma vez só por pedido).
 */
export function acordarFimHandoff(dados: Record<string, unknown> | null | undefined, agoraMs: number): string | null {
  const ag = dados?.aguardando_humano;
  if (typeof ag !== 'string' || !ag || ag === 'representacao') return null;
  if (retomadasHoje(dados, agoraMs) >= RETOMA_HANDOFF_MAX_DIA) return null;
  const emTxt = String(dados?.aguardando_humano_em ?? '');
  const em = Date.parse(emTxt);
  if (!Number.isFinite(em)) return null;
  if (dados?.fim_pedido_checado === emTxt) return null;
  return new Date(Math.max(em + RETOMA_HANDOFF_MIN * 60_000 + 20_000, agoraMs + 15_000)).toISOString();
}

/**
 * O próximo acordar de uma sessão da Iris: o da etapa (`base`: ligação, volta combinada, retomada) ou o fim do pedido de
 * colega, o que vier primeiro. Quando é o fim do pedido, devolve também `fimPedido` (gravado em dados.fim_pedido) com o
 * acordar da etapa que ficou para DEPOIS — a conferência dos 30 min sem nada para responder volta para ele.
 */
export function escolherAcordar(base: string | null, fim: string | null): { quando: string | null; fimPedido: { agendado: string; depois: string | null } | null } {
  if (!fim) return { quando: base, fimPedido: null };
  if (base && Date.parse(base) <= Date.parse(fim)) return { quando: base, fimPedido: null };
  return { quando: fim, fimPedido: { agendado: fim, depois: base } };
}

/** Carimbo do pedido de colega: vale o 1º pedido (um pedido repetido não empurra os 30 min para frente). */
export function carimboHandoff(dados: Record<string, unknown> | null | undefined, agoraIso: string): string {
  const em = String(dados?.aguardando_humano_em ?? '');
  return dados?.aguardando_humano && Number.isFinite(Date.parse(em)) ? em : agoraIso;
}

export interface MsgConversa {
  id: string; direcao: string; tipo: string; criado_em: string; conteudo?: string | null;
  autor_id?: string | null; origem?: string | null; metadados?: Record<string, unknown> | null;
}

/** Saída de uma PESSOA da equipe (autor_id / telefone) — fora as mensagens da própria Iris enviadas pela tela
 *  (metadados.autor = 'iris', a abertura da carteira: o gatilho também não pausa por elas). */
export function saidaDeHumano(m: MsgConversa): boolean {
  if (m.direcao !== 'saida') return false;
  if ((m.metadados as Record<string, unknown> | null | undefined)?.autor === 'iris') return false;
  return m.autor_id != null || m.origem === 'telefone';
}

/**
 * O que ficou sem resposta: as ENTRADAS depois da última SAÍDA da conversa (nota interna e sistema não contam).
 * `msgsDesc` vem da mais NOVA para a mais antiga. humano = a última saída é de uma pessoa da equipe → a conversa é da equipe.
 */
export function pendentesSemResposta(msgsDesc: MsgConversa[]): { humano: boolean; pendentes: MsgConversa[]; ultimaSaidaEm: string | null } {
  const pend: MsgConversa[] = [];
  for (const m of msgsDesc ?? []) {
    if (m.tipo === 'nota_interna' || m.tipo === 'sistema') continue;
    if (m.direcao === 'entrada') { pend.push(m); continue; }
    if (m.direcao === 'saida') return { humano: saidaDeHumano(m), pendentes: pend.reverse(), ultimaSaidaEm: m.criado_em };
  }
  return { humano: false, pendentes: pend.reverse(), ultimaSaidaEm: null };
}

/**
 * Rebobina a marca d'água do turno para as mensagens sem resposta — SÓ PARA TRÁS: TEXTO e ÁUDIO que a marca atual já
 * tinha engolido (o silêncio anti-placebo / o turno antigo marcou como vistos) voltam a ser novas. O que a marca atual
 * ainda não cobria (ex.: foto mandada com a sessão pausada) já é novo e continua novo — arquivo nunca processado é lido.
 * Entradas que a marca atual JÁ cobria e não são texto/áudio pendente (arquivo já lido) ficam como vistas.
 * null = nada para responder.
 */
export function rebobinarMarca(
  pendentes: MsgConversa[], msgsDesc: MsgConversa[] = [], atual: { processado_ate?: unknown; msgs_vistas?: unknown } = {},
): { processado_ate: string; msgs_vistas: string[]; desde: string; n: number } | null {
  const alvo = (pendentes ?? []).filter((m) => m.tipo === 'texto' || m.tipo === 'audio');
  if (!alvo.length) return null;
  const t0 = Date.parse(alvo[0].criado_em);
  if (!Number.isFinite(t0)) return null;
  const marcaAtual = Date.parse(String(atual.processado_ate ?? ''));
  const vistasAtuais = new Set<string>(Array.isArray(atual.msgs_vistas) ? (atual.msgs_vistas as string[]) : []);
  // a marca só anda para TRÁS (nunca pula o que ainda não foi processado)
  const novaMarca = Number.isFinite(marcaAtual) ? Math.min(marcaAtual, t0 - 1) : t0 - 1;
  const ids = new Set(alvo.map((m) => m.id));
  const vistas = new Set<string>();
  for (const id of vistasAtuais) if (!ids.has(id)) vistas.add(id);
  for (const m of [...(msgsDesc ?? []), ...pendentes]) {
    if (m.direcao !== 'entrada' || ids.has(m.id)) continue;
    const t = Date.parse(m.criado_em);
    // só o que a marca ATUAL já cobria (processado) e cai na janela que a nova marca reabre (com os 5 s de sobreposição)
    if (Number.isFinite(t) && t >= novaMarca - 6_000 && Number.isFinite(marcaAtual) && t <= marcaAtual) vistas.add(m.id);
  }
  return { processado_ate: new Date(novaMarca).toISOString(), msgs_vistas: [...vistas].slice(-40), desde: alvo[0].criado_em, n: alvo.length };
}

function rotuloEspera(min: number): string {
  if (min < 90) return `${Math.max(1, Math.round(min))} MINUTOS`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? '1 HORA' : `${h} HORAS`;
  const d = Math.round(h / 24);
  return d === 1 ? '1 DIA' : `${d} DIAS`;
}

/**
 * Nota do turno para o MODELO quando a Iris retoma (contexto, não é texto para o cliente): o colega foi chamado e ninguém
 * da equipe escreveu; e, se a mensagem esperou, abre com um pedido de desculpas curto pela demora.
 */
export function notaRetomadaIris(o: { motivo?: string | null; esperouMin: number }): string {
  const partes: string[] = [];
  if (o.motivo) {
    partes.push(`SITUAÇÃO: você tinha chamado um colega da equipe nesta conversa (motivo: ${o.motivo}), mas NINGUÉM da equipe escreveu até agora. Siga o atendimento normalmente, exatamente como sempre, de onde parou. Não repita que um colega vai falar; se a pessoa perguntar ou cobrar, diga só que a equipe já está avisada e que você segue ajudando por aqui. NUNCA prometa dia, hora ou prazo do contato nem ligação.`);
  }
  if (o.esperouMin >= RETOMA_DESCULPA_MIN) {
    partes.push(`A PESSOA ESTÁ ESPERANDO RESPOSTA HÁ ${rotuloEspera(o.esperouMin)} (desde a primeira mensagem dela que ficou sem resposta): abra com UM pedido de desculpas curto pela demora (uma frase, sem dar desculpa nem justificar), responda exatamente o que ela disse e siga de onde parou. Não use o bom dia/boa tarde/boa noite da hora em que ela escreveu. Não prometa prazo.`);
  }
  return partes.join('\n\n');
}

/** Só emoji (👍, 🙏🙏): tem pelo menos um emoji e, tirando os emojis, não sobra nada. Pontuação NÃO é emoji — um "?"
 *  sozinho é uma pergunta e é respondido. (Sem \p{Emoji_Component}: ele inclui 0-9, # e * — um número não é cortesia.) */
export function soEmoji(textos: string[]): boolean {
  const ts = (textos ?? []).map((t) => String(t ?? ''));
  return ts.length > 0 && ts.every((t) => /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}]/u.test(t)
    && !t.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{1F1E6}-\u{1F1FF}‍️\s]/gu, ''));
}

/** Tira emojis, modificadores e seletores (o texto que sobra é o que conta). */
export function semEmoji(texto: string): string {
  return String(texto ?? '').replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{1F1E6}-\u{1F1FF}‍️]/gu, ' ').replace(/\s+/g, ' ').trim();
}

/** "Amém", "kkk", "rsrs", "haha", "Deus te abençoe" sozinhos (com ou sem emoji): cortesia que o classificarCortesia
 *  (fechamento.ts) não conhece. Pergunta nunca é cortesia. */
export function cortesiaSolta(texto: string): boolean {
  if (/\?/.test(String(texto ?? ''))) return false;
  const t = semEmoji(texto).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[!.,;:…\s]+/g, ' ').trim();
  return /^(amem( amem)*( amem)?|k{2,}|(rs)+|ha(ha)+|he(he)+|hum+|uhum|ah+|(deus|que deus) (te |lhe |vos )?abencoe( (voce|voces|a todos))?|gloria a deus|gracas a deus|amem gloria a deus)$/.test(t);
}

/** Cortesia COMPOSTA: só tokens de cortesia, agradecimento, bênção ou risada, quantos forem ("Amém, Deus te abençoe", "Ok amém",
 *  "kkkk kkkk", "Obrigada, amém", "vlw"). Pergunta ("?") nunca; qualquer palavra fora da lista (ex.: "beleza", "quero") não é cortesia
 *  — "beleza"/"certo"/"tudo bem" podem ser a resposta a uma pergunta da Iris e ficam de fora de propósito. */
export function cortesiaComposta(texto: string): boolean {
  if (/\?/.test(String(texto ?? ''))) return false;
  let t = semEmoji(texto).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  const TOKENS = [
    /\b(oks?|okay|ok)\b/g, /\bamem\b/g, /\bobrigad[oa]s?\b/g, /\b(obg|obgd|obgda|obgdo|vlw|valeu|brigad[oa])\b/g,
    /\b(que )?deus (te |lhe |vos |nos )?(abencoe|proteja|ilumine)( (voce|voces|a todos|sempre))?\b/g,
    /\b(gloria|gracas) a deus\b/g, /\bk{2,}\b/g, /\b(rs)+\b/g, /\b(ha){2,}h?\b/g, /\b(he){2,}h?\b/g, /\bhum+\b/g, /\buhum\b/g, /\bah+\b/g,
    /\b(muito|mto)\b/g,
  ];
  for (let i = 0; i < 4; i++) for (const re of TOKENS) t = t.replace(re, ' ');
  return !t.replace(/\s+/g, '').length;
}

/**
 * CORTESIA QUE CHEGOU ANTES DA RESPOSTA SAIR (27/11 — Emerson; Adriana 23/11, Larissa 22/11, Clarice 21/11): o cliente mandou
 * "ok"/"tá bom"/👍 para o "já vou seguir com a sua análise" ENQUANTO a Iris gerava a pergunta. A marca (processado_ate) só olha a
 * hora da última mensagem lida, então o turno seguinte lia esse "ok" como a resposta à pergunta que saiu DEPOIS dele: financeiras →
 * "incerto" → a mesma pergunta de novo ("só pra eu entender direitinho…"); na proposta, o 👍 virou "sim" antes de a pessoa ouvir.
 * Vale quando TODAS as novas são texto só de cortesia (ehCortesia) e a última delas é anterior à última fala da Iris, que por sua vez
 * é posterior à marca anterior (a Iris respondeu depois do último processado). 1º turno (abertura não enviada / sem marca) nunca:
 * a resposta do benefício é lida sempre. Pergunta, áudio, arquivo ou mídia pendente nunca são cortesia.
 */
export function cortesiaAntesDaResposta<T extends { tipo: string; conteudo: string | null; criado_em: string; metadados?: Record<string, unknown> | null }>(
  novas: T[], hist: Array<{ direcao: string; origem: string | null; criado_em?: string }>, dados: Record<string, unknown> | null | undefined,
  ehCortesia: (texto: string) => boolean,
): boolean {
  if (!novas?.length || dados?.abertura_enviada !== true || typeof dados?.processado_ate !== 'string') return false;
  const marcaMs = Date.parse(dados.processado_ate);
  if (!Number.isFinite(marcaMs)) return false;
  if (!novas.every((m) => m.tipo === 'texto' && !!m.conteudo && !m.metadados?.midia_pendente && ehCortesia(m.conteudo))) return false;
  const saidas = (hist ?? []).filter((m) => m.direcao === 'saida' && m.origem === 'bot' && m.criado_em)
    .map((m) => Date.parse(m.criado_em as string)).filter((ms) => Number.isFinite(ms));
  if (!saidas.length) return false;
  const ultimaSaida = Math.max(...saidas);
  if (!(ultimaSaida > marcaMs)) return false;
  return novas.every((m) => Date.parse(m.criado_em) < ultimaSaida);
}

/**
 * Pedido de colega de FIM DE PROCESSO: a Iris já fez a parte dela e o próximo passo é da equipe (pegar os extratos,
 * fechar com a documentação completa). Vencidos os 30 min, ela responde o que ficou calado, mas SEGUE no
 * acompanhamento — sair dele reabriria a etapa e levaria a um pedido novo, trocando o motivo que a equipe vê.
 */
export const MOTIVOS_FIM_DE_PROCESSO = new Set(['coleta_extratos', 'docs_completos_fechar']);

/**
 * (monitor 21/11, casos Daniel 13:55, Rosana 14:12 e Laércio 15:34) O modelo às vezes devolve o turno INTEIRO sem acento
 * ("Que boa noticia... emprestimo... analise do seu beneficio", "Voce ja fez emprestimo...") e isso ia ao cliente em texto
 * e em áudio. Aqui: só quando a resposta inteira veio praticamente sem acento (≤ 1 letra acentuada) E traz 2+ palavras que
 * SEMPRE levam acento, repõe o acento dessas palavras. Não muda palavra nenhuma, só a grafia. Texto normal não é tocado.
 */
const ACENTOS_REPOR: Record<string, string> = {
  voce: 'você', voces: 'vocês', nao: 'não', ja: 'já', so: 'só', ate: 'até', tambem: 'também', entao: 'então', sao: 'são',
  estao: 'estão', vao: 'vão', ola: 'olá', alem: 'além', apos: 'após', mes: 'mês', tres: 'três', sera: 'será',
  emprestimo: 'empréstimo', emprestimos: 'empréstimos', beneficio: 'benefício', beneficios: 'benefícios',
  noticia: 'notícia', noticias: 'notícias', analise: 'análise', analises: 'análises', familia: 'família',
  alguem: 'alguém', ninguem: 'ninguém', cartao: 'cartão', cartoes: 'cartões', pensao: 'pensão', credito: 'crédito',
  endereco: 'endereço', residencia: 'residência', numero: 'número', codigo: 'código', duvida: 'dúvida', duvidas: 'dúvidas',
  documentacao: 'documentação', informacao: 'informação', informacoes: 'informações', atencao: 'atenção',
  declaracao: 'declaração', situacao: 'situação', revisao: 'revisão', otimo: 'ótimo', otima: 'ótima',
  possivel: 'possível', proximo: 'próximo', proxima: 'próxima', rapido: 'rápido', ultimo: 'último', ultimos: 'últimos',
  responsavel: 'responsável', disponivel: 'disponível', facil: 'fácil', parabens: 'parabéns', seguranca: 'segurança',
  // (monitor 28/11, caso Eliezer 18:21) turno sem acento falando do familiar: "A sua mae tem ou já teve empréstimo…"
  mae: 'mãe', maes: 'mães', irma: 'irmã', irmao: 'irmão',
};
const RE_ACENTOS_REPOR = new RegExp(`\\b(${Object.keys(ACENTOS_REPOR).join('|')})\\b`, 'gi');
export function reporAcentos(bolhas: string[]): { bolhas: string[]; corrigiu: boolean } {
  const lista = bolhas ?? [];
  const tudo = lista.join(' ');
  const acentuadas = (tudo.match(/[À-ÖØ-öø-ÿ]/g) ?? []).length;
  const faltando = (tudo.match(RE_ACENTOS_REPOR) ?? []).length;
  if (acentuadas > 1 || faltando < 2) return { bolhas: lista, corrigiu: false };
  const novas = lista.map((b) => b.replace(RE_ACENTOS_REPOR, (p) => {
    const certo = ACENTOS_REPOR[p.toLowerCase()];
    if (p === p.toUpperCase() && p.length > 1) return certo.toUpperCase();
    return p[0] === p[0].toUpperCase() ? certo[0].toUpperCase() + certo.slice(1) : certo;
  }));
  return { bolhas: novas, corrigiu: true };
}

// =====================================================================================================
// DESPEDIDA DO "NÃO ELEGÍVEL" INCOMPLETA (monitor 24/11). O modelo às vezes devolve SÓ "Compreendo perfeitamente,
// Alan." e a sessão encerra: o cliente fica sem saber por que parou (Alan, Alexandre, Lucas, Carmela em 22–24/11).
// Completa = alguma bolha explica (INSS/benefício/aposentadoria) OU se despede (agradece/deseja/fica à disposição).
// Incompleta (ou vazia) → o chamador troca pela fala fixa já existente TEXTO_NE_SEM_BENEFICIO.
// =====================================================================================================
export function despedidaNeIncompleta(bolhas: string[]): boolean {
  const t = (bolhas ?? []).join(' ').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (!t.trim()) return true;
  const explica = /\binss\b|beneficio|aposentad|pension|pensao/.test(t);
  const despede = /agrade[cç]|obrigad|abra[cç]o|disposi[cç]ao|no futuro|tenha (um|uma)|desejo|otim[oa] (dia|tarde|noite|semana|final)|excelente (dia|tarde|noite|semana|final)|e so (me )?chamar/.test(t);
  return !(explica || despede);
}

/** 02/12 (dono): o não elegível que escreveu de novo falou de OUTRA pessoa que recebe benefício (ou que ela mesma recebe) → retoma a qualificação. */
const RE_NE_PARENTE = /\b(m[aã]e|pai|v[oó]|vov[oó]|av[oó]|marido|esposa|esposo|sogr[oa]|filh[oa]|irm[aã]o?|tia|tio|cunhad[oa]|genro|nora|sobrinh[oa])\b/i;
const RE_NE_BENEF = /\b(aposentad[oa]s?|aposentadoria|pens[aã]o|pensionista|benef[ií]cio|recebe|inss|bpc|loas|auxilio|aux[ií]lio)\b/i;
export function neOutraChance(txt: string): boolean {
  const t = String(txt ?? '');
  if (/\b(posso ver|ver|consultar|fazer|olhar|e)\b.{0,12}\b(o|a)?\s*d[oa]s?\s+(minha|meu)\s+(m[aã]e|pai|v[oó]|av[oó]|marido|esposa|esposo|sogr[oa]|filh[oa])\b/i.test(t)) return true;
  if (RE_NE_PARENTE.test(t) && RE_NE_BENEF.test(t)) return true;
  if (/\bn[aã]o\s+(recebo|sou|tenho)\b/i.test(t)) return false;
  return /\b(eu\s+)?(recebo|sou aposentad[oa]|sou pensionista)\b/i.test(t);
}

/** 04/12 16:40 (monitor, caso Hosana): NE de OUTUBRO que voltou PELO ANÚNCIO → "do zero". O patch zerava recebe_inss/familiar/nas_5 mas deixava
 *  financeiras_perguntada/reperguntada (e financeiras_ok, beneficiario) de outubro: a 1ª fala dela virou "resposta das financeiras" (incerto →
 *  repergunta), o "Sim" seguinte PASSOU direto pra coleta e a proposta de portabilidade foi armada — sem a PORTA 1 (INSS); ela disse "Nao tenho INSS".
 *  Do zero = também as marcas das PORTAS. */
export function patchRetomadaNeDoZero(agoraIso: string): Record<string, unknown> {
  return {
    ne_voltou_em: null, ne_retomou_em: agoraIso, recebe_inss: null, familiar_recebe: null, motivo_nao_elegivel: null, emprestimo_nas_5: null,
    financeiras_perguntada: null, financeiras_reperguntada: null, financeiras_repergunta_fraca: null, financeiras_ok: null,
    perguntou_familiar: null, beneficiario: null, regime_reperguntado: null, analise_ate: null,
  };
}

/** 02/12 22h (monitor, caso Maryane): não elegível por "sem empréstimo nas 5" que, ao voltar, CITA uma das financeiras ("fiz uma vez no Agibank",
 *  "tenho na Crefisa") → a PORTA 3 reabre (retoma a qualificação). Negação perto do nome ("não tenho na crefisa") não conta. */
const RE_NE_5 = /\b(agi\s?bank|agibank|agi|bmg|facta|mercantil|crefisa)\b/;
const RE_NE_5_NEG = /\b(nao|nunca|nem|jamais)\b[^.!?\n]{0,30}\b(agi\s?bank|agibank|agi|bmg|facta|mercantil|crefisa)\b/;
export function neCitouFinanceira(txt: string): boolean {
  const t = String(txt ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return RE_NE_5.test(t) && !RE_NE_5_NEG.test(t);
}

// ---- 03/12 20:45 (monitor da noite) ----
/**
 * (caso Beatriz) NÃO ELEGÍVEL "sem empréstimo nas 5" que voltou 8× no dia ("vai dar algum valor pra hoje?", "Nada", "mas demora tanto"): a instrução
 * do turnoNeVoltou já proibia, mas o modelo fingiu processo em andamento ("tô por aqui sim, só ajustando os últimos detalhes", "te dar essa posição")
 * e PROMETEU gente e hora ("meu colega te liga de manhã ou de tarde?", "já deixei anotado pra te ligarem amanhã bem de manhãzinha", "até amanhã de
 * manhã") — ninguém ia ligar e não há análise. A trava geral (prometeContatoEquipe) pegou só 1 das 4 bolhas: pergunta/oferta não conta lá, e "amanhã"
 * sozinho não é promessa de colega. Para quem JÁ ouviu que a CAF não segue, QUALQUER menção a equipe, ligação, dia/hora ou processo andando é indevida.
 * Dizer a verdade do NE ("não consigo seguir com a sua análise", "não vai sair valor por aqui") pode citar análise/valor. Devolve a frase ou null.
 */
const RE_NE_GENTE = /\b(colega|atendente|equipe|time|pessoal|analista|advogad[oa]|supervisor[a]?|especialista|gerente)\b/;
const RE_NE_LIGA = /\blig(a|ar|am|arem|ue|uem|aremos|acao|acoes|ando)\b|\bchamad[ao]\b|\bentra(r|m|rem)? em contato\b|\bretorn(o|a|ar|am|arem|ando)\b|\b(te|lhe) (chama|chamar|aviso|avisa|avisar)\b/;
const RE_NE_TEMPO = /\bamanha\b|\bmais tarde\b|\blogo mais\b|\bem breve\b|\bdaqui a pouco\b|\bainda hoje\b|\b(de|pela) manha(zinha)?\b|\b(de|a|pela) tarde\b|\bsegunda(-feira)?\b|\bproxim[oa] (dia|semana|segunda)\b/;
const RE_NE_PROCESSO = /\bem analise\b|\bem andamento\b|\banalisando\b|\bajustando\b|\bverificando\b|\bconferindo\b|\borganizando\b|\bultimos detalhes\b|\b(essa|uma|a) posicao\b|\bresposta certinha\b|\bdeixei anotado\b|\b(ja )?anotei\b|\bregistrei\b|\bexaminando\b|\bvai sair\b|\bvalor(es)?\b|\bliberad[oa]\b|\baprovad[oa]\b|\bso um (instante|momento|momentinho)\b|\bum momentinho\b|\baguard(e|a|ar|ando)\b|\bfic[ao] na espera\b/;
const RE_NE_VERDADE = /\bnao (consigo|consegue|conseguimos|conseguiu|temos como|tem como|podemos|posso|vamos conseguir|da pra|deu pra) (seguir|continuar|dar andamento|fazer|atender|avancar|prosseguir)\b|\bnao (vai|ha|tem|existe|sai|saiu) (sair|nenhum|nenhuma|valor|analise|processo|caso)\b/;
export function neFalaIndevida(bolhas: string[]): string | null {
  for (const b of bolhas ?? []) {
    const frases = String(b ?? '').split(/(?<=[.!?…])\s+|\n+/).map((f) => f.trim()).filter(Boolean);
    for (const f of frases) {
      const s = f.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      if (RE_NE_VERDADE.test(s)) continue;
      if (RE_NE_GENTE.test(s) || RE_NE_LIGA.test(s) || RE_NE_TEMPO.test(s) || RE_NE_PROCESSO.test(s)) return f;
    }
  }
  return null;
}

/**
 * (caso Donizey, JUROS) A garantia vácuo zero (vacuo_zero_tick, acao 'refez') devolveu a sessão a 'juros_beneficio' com os dados ZERADOS — mas a volta do
 * roteiro já estava agendada para a próxima janela (reativada_de = {etapa:'juros_conversa', status:'ativa', motivo:'vacuo_zero'}). O benefício já tinha sido
 * concluído (RPC juros_beneficio_concluir): refazer a etapa reperguntava o benefício ("essa sua aposentadoria é paga direto pelo INSS?") ou repetia
 * "Sua análise foi iniciada" — 4× no dia, a cada ~30 min, e seguiria a noite inteira. Verdadeiro = devolver a sessão ao roteiro (passo 'inicio'), calada.
 */
export function vacuoZeroRefezRoteiroJuros(etapa: string, dados: Record<string, unknown> | null | undefined): boolean {
  const r = (dados?.reativada_de ?? null) as { etapa?: unknown; status?: unknown; motivo?: unknown } | null;
  return etapa === 'juros_beneficio' && !!r && typeof r === 'object' && r.motivo === 'vacuo_zero' && r.etapa === 'juros_conversa' && r.status === 'ativa';
}

/** (caso Donizey) A copy fixa "Sua análise foi iniciada…" JÁ saiu nesta conversa (o robô mandou ao ler o benefício; a sessão da Iris nasceu depois, pela
 *  garantia vácuo zero, com beneficio_robo semeado) → a conclusão do juros_beneficio não repete a frase. Olha só as falas da empresa ([você]). */
export function analiseIniciadaJaDita(transcript: string): boolean {
  return String(transcript ?? '').split('\n').some((l) => l.startsWith('[você]')
    && /\bsua analise foi iniciada\b/.test(l.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()));
}

/**
 * (monitor 03/12 21:40, caso Eliane) Na DÚVIDA à proposta ("podemos continuar amanhã? não estou em casa") o modelo fechou com "A senhora prefere que a
 * gente se fale de manhã ou de tarde?"; ela disse "Tarde" e a Iris "deixou anotado pra amanhã à tarde" — nada foi marcado: a retomada da proposta é do
 * sistema (próxima janela, 9h). Mesma regra do "passa" das financeiras (gancho_ligacao_removido): a bolha que PERGUNTA de ligação ou de período não sai.
 * Devolve as bolhas sem ela; se não sobrar nada, devolve as originais (a resposta ao assunto precisa sair).
 */
export function semPerguntaLigacaoOuPeriodo(bolhas: string[]): string[] {
  const norm = (b: string) => b.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const sem = (bolhas ?? []).filter((b) => !(b.includes('?') && /\blig[au]\w*\b|de manha ou (?:de |a )?tarde|(?:amanha|hoje) ou (?:outro dia|depois)/.test(norm(b))));
  return sem.length ? sem : (bolhas ?? []);
}

/** 04/12 09:12 (monitor, caso Jackson): "Alguém da sua família recebe benefício do INSS, como pai, mãe ou esposa?" → "Sim, meu pai" — o modelo NÃO
 *  marcou familiar_recebe="sim" (ficou "incerto"), o turno contou erro e, com 3 erros velhos de OUTUBRO no contador, a rede "não entendeu" trocou a
 *  resposta por "vou pedir pra um colega continuar" + "Com certeza ele vai conseguir te orientar direitinho sobre o caso dele" e passou pro humano.
 *  O CÓDIGO lê a afirmação do parente: a fala cita um parente (mãe, pai, marido, avó…), sem negação/falecimento e sem regime de trabalho
 *  ("minha mãe é CLT"), e afirma ("sim", "recebe", "aposentada", "pensão", "INSS"…) — ou é SÓ o parente ("Meu pai") com a pergunta da família no ar.
 *  "Bolsa Família"/"salário-família" são benefício, não parente. PURO. */
const RE_SO_PARENTE = new RegExp(String.raw`^(?:(?:e|a|o|sim|isso|tem|tenho|so|apenas|minha|meu|minhas|meus|da|do|dos|das)\s+){0,4}(?:minha|meu|minhas|meus|a|o|as|os)?\s*${P_PARENTE}(?:\s+(?:sim|recebe|tem|e|do inss|aposentad[oa]|pensionista|dele|dela))*$`);
export function afirmaFamiliarRecebe(textos: string[], o: { familiaNoAr: boolean }): boolean {
  const t = normRegime((textos ?? []).join(' ')).replace(/\b(?:bolsa|bosa|salario) familia\b/g, ' ');
  if (!t || !RE_PARENTE.test(t)) return false;
  if (/\b(nao|nem|ninguem|nenhum|nenhuma|faleceu|falecid[oa]|morreu|ja morreu)\b/.test(t)) return false;
  if (/\b(clt|carteira|trabalha|trabalham|autonom\w*|mei|servidor\w*|prefeitura|estado|militar|bolsa|alimenticia|exercito|policia)\b/.test(t)) return false;
  if (/\b(sim|recebe|recebem|aposentad[oa]s?|pensionista|pensao|bpc|loas|inss|beneficio)\b/.test(t)) return true;
  // só o parente ("Meu pai", "A minha mãe") respondendo à pergunta da família
  return o.familiaNoAr && RE_SO_PARENTE.test(t);
}

/** 04/12 10:40 (monitor, caso Andreia): a retomada do vacilo (recomeço) zerou as financeiras; o modelo, vendo "Facta" no histórico, NÃO reperguntou
 *  (pediu a identidade) e a flag caiu depois do envio (flag_financeiras_descartada) — a sessão ficou na qualificação sem nunca passar nas portas.
 *  A bolha PERGUNTA das 5 financeiras (ou de empréstimo)? Usada pela PORTA 1 (próprio) e pela PORTA 2 (familiar). PURO. */
export function perguntaDasFinanceiras(bolhas: string[]): boolean {
  return (bolhas ?? []).some((b) => String(b ?? '').includes('?') && /agibank|bmg|facta|mercantil|crefisa|financeiras?|emprestimo/i.test(String(b ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')));
}

/** Desde quando uma mensagem do anúncio conta como "voltou pelo anúncio": a mais recente entre a última retomada e a última saída
 *  (processado_ate, gravado pelo vigia ao acordar). Sem nenhuma das duas: 72 h atrás. (monitor 08/12, Thiago) */
export function desdeVoltaPeloAnuncio(dados: Record<string, unknown>, agoraMs = Date.now()): string {
  const ms = [dados.ne_retomou_em, dados.processado_ate].map((v) => Date.parse(String(v ?? ''))).filter((v) => !isNaN(v));
  return new Date(ms.length ? Math.max(...ms) : agoraMs - 72 * 3_600_000).toISOString();
}

/** A proposta (pré-aprovada ou portabilidade) já saiu nesta conversa? Pelos dados da sessão OU pelo histórico (fala T74 gravada) — os dados
 *  podem chegar atrasados quando um turno grava em cima de outro. (monitor 08/12 09:38, caso Gilmar: o áudio da visita DDD 51 "enquanto eu faço
 *  a sua análise…" saiu 45 s DEPOIS da proposta de portabilidade — duas perguntas abertas.) */
export function propostaJaSaiu(dados: Record<string, unknown>, usados: readonly string[] = []): boolean {
  return dados.pre_aprovada_enviada === true || dados.portabilidade_proposta === true || dados.aceite_proposta != null
    || usados.some((id) => /^T74/.test(id));
}

/** (monitor 08/12 14:10, caso Luciane dos Santos) o modelo mandou, no MESMO turno, duas bolhas que dizem a mesma coisa com outras palavras
 *  ("Compreendi perfeitamente, dona Luciane. A gente trabalha apenas com…" + "Compreendo perfeitamente, dona Luciane. A gente trabalha
 *  exclusivamente com…") — viraram um áudio só, repetido. O dedup duro só pega cópia EXATA. Aqui: mesmo começo (5 palavras, pela raiz)
 *  e ≥60% das palavras da menor contidas na outra → a 2ª é repetição. Só CORTA; nenhum texto novo. */
function raizes(s: string): string[] {
  return (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map((w) => w.slice(0, 5));
}
export function bolhaQuaseRepetida(a: string, b: string): boolean {
  const ta = raizes(a), tb = raizes(b);
  if (ta.length < 6 || tb.length < 6) return false;
  for (let i = 0; i < 5; i++) if (ta[i] !== tb[i]) return false;
  const sa = new Set(ta), sb = new Set(tb);
  let comum = 0;
  for (const w of sa) if (sb.has(w)) comum++;
  return comum / Math.min(sa.size, sb.size) >= 0.6;
}
