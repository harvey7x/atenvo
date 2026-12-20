// IRIS — roteiro "documentação do INSS + senha" (dono 18/11, copy aprovada: "Ficou boa"). Módulo PURO (sem Deno/DB): as leituras das respostas do cliente e os textos fixos.
// Especificação: ~/Atenvo/relatorios/roteiro-senha-docs-inss-18-11.md. Vale só para portabilidade e revisão de juros (sessão com aceite); o empréstimo comum não entra no roteiro.
//
// Fluxo (as regras são as palavras do dono):
//   A. TEM a senha do gov.br  → T90 (áudio) → lista DOCS INSS (texto) → T91 (áudio, a oferta delicada)            [passo 'oferta']
//        manda a senha            → aceite de 04/11 + nota para a equipe SEM a senha (auxilio_senha)
//        não quer passar / não sabe mexer → T92 "prefere que um atendente ligue?"                                  [passo 'ligacao'] → atendente
//   B. NÃO tem (ou não sabe)  → T93 "não tem anotada em algum papelzinho?"                                         [passo 'sem_senha']
//        achou / tem anotada      → volta ao A (T90 → lista → T91)
//        não tem anotada          → T94 "tem agência do INSS perto?"                                              [passo 'agencia']
//        qualquer resposta        → T95 + vídeo RECUPERAR GOV → atendente
// A Iris NUNCA pede a senha com texto gerado pelo modelo: o pedido sai só das peças fixas T90–T95.

/** Lista DOCS INSS: a do banco (tabela scripts, título "DOCS INSS" — o dono edita lá) vale; esta é a cópia de reserva. */
export const DOCS_INSS_PADRAO = '*DOCUMENTAÇÃO NECESSÁRIA:*\n\n*1. MEU INSS:*\n- EXTRATO CONSIGNADO\n- HISTORICO DE CREDITOS (ULTIMOS 10 ANOS)\n- CARTA DE CONCESSÃO\n\n*2. GOV BR:*\n- PORTAL MIR (ULTIMOS 10 ANOS)\n\n*3. OUTROS:*\n- SITUAÇÃO CADASTRAL';
/** O aceite da senha (dono 03–04/11): sem repetir a senha. */
export const ACEITE_SENHA = 'Recebi, obrigada pela confiança! Já deixei com o time, que vai cuidar do seu acesso com todo o cuidado, e qualquer dúvida é só me chamar.';
/** Título do script do vídeo (tabela scripts → script_etapas): "RECUPERAR GOV". */
export const SCRIPT_VIDEO_RECUPERAR_GOV = 'RECUPERAR GOV';
export const SCRIPT_LISTA_DOCS_INSS = 'DOCS INSS';

export type PassoGovbr = '' | 'oferta' | 'ligacao' | 'sem_senha' | 'agencia' | 'fim';
export const PASSOS_GOVBR: PassoGovbr[] = ['', 'oferta', 'ligacao', 'sem_senha', 'agencia', 'fim'];
export function passoGovbrDe(v: unknown): PassoGovbr {
  const s = String(v ?? '');
  return (PASSOS_GOVBR as string[]).includes(s) ? (s as PassoGovbr) : '';
}

/** A sessão é de portabilidade/revisão ACEITA? (o empréstimo comum não entra no roteiro) */
export function ehPortabilidadeOuRevisao(dados: Record<string, unknown> | null | undefined): boolean {
  const d = dados ?? {};
  return d.aceite_proposta === 'sim' || d.revisao_conv === 'aceita';   // (recup_empr='aceita' sempre vem junto com aceite_proposta='sim')
}

const norm = (s: string): string => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const palavras = (t: string): number => (t ? t.split(' ').length : 0);

// ---------------------------------------------------------------------------------------------------------------------
// 1) A resposta à pergunta do gov.br: "a senhora tem a senha do gov.br e usa o Meu INSS?"
//    A pergunta é de DUAS partes, mas o que decide o caminho é a SENHA: quem tem a senha (mesmo sem saber mexer no aplicativo) recebe a oferta (A);
//    quem não tem (ou esqueceu, ou nunca usou) recebe o T93 (B). Resposta que não dá para ler → 'incerto' (o chamador repergunta, no máximo 2 vezes).
//    (19/11) Lê MENSAGEM POR MENSAGEM (a resposta vem numa e a conversa na seguinte: "Sim tenho" + "e agora?" juntas não casavam) — vale a ÚLTIMA leitura decisiva.
// ---------------------------------------------------------------------------------------------------------------------
const RE_ESQUECEU = /\b(nao sei|sei nao|nao lembro|nao me lembro|nao tenho certeza|esqueci|perdi|nao recordo|acho que nao sei)\b/;
const RE_NAO = /^(nao|n|nunca|nem)( |$)|\bnao (tenho|uso|possuo|mexo|tem|sei mexer|sei usar|consigo)\b|\b(tenho|uso|tem) nao\b|\bsem senha\b|\bnunca (usei|tive|mexi)\b|\bnao (e|eh) meu\b/;
// "sim" só quando a mensagem INTEIRA é feita de palavras de afirmação + o assunto (senha/gov/app/INSS) — "Sim sem problema pode ligar", "Sim, preciso de um
// retorno" ou "Sim podemos dar andamento na portabilidade" (11/11) NÃO são resposta a esta pergunta: ficam com o modelo.
const PALAVRAS_DO_SIM = new Set(['sim', 's', 'ss', 'sss', 'tenho', 'uso', 'usa', 'tem', 'possuo', 'consigo', 'isso', 'aham', 'uhum', 'claro', 'certo', 'pode', 'ser', 'ta', 'ok',
  'e', 'o', 'a', 'os', 'as', 'eu', 'que', 'minha', 'meu', 'sempre', 'ja', 'tambem', 'mesmo', 'de', 'do', 'da', 'com', 'no', 'na', 'em',
  'app', 'aplicativo', 'inss', 'gov', 'br', 'govbr', 'senha', 'acesso', 'conta', 'login', 'entro', 'mexo', 'celular', 'obrigada', 'obrigado',
  // (monitor 06/12 14:10, Gilza) "Costumo acessar" à pergunta "tem a senha e costuma acessar o Meu INSS?" ficava 'incerto' → modelo → "via promessa" (time, sem a
  // lista nem a oferta do roteiro). "costumo/acesso/entro/mexo" + "acessar/entrar/usar/mexer" = quem usa (tem a senha). "não costumo…" segue 'nao' (começa com "não").
  'costumo', 'acessar', 'entrar', 'usar', 'mexer']);
// (monitor 06/12 10:40, Nathalia) "Não recebo nada do inss" à pergunta da senha era lido como "não tenho a senha" (começa com "não") e saía o T93
// ("a gente precisa da senha… não tem ela anotada?"). Quem diz que NÃO RECEBE benefício não está respondendo da senha: fica 'incerto' (o modelo responde).
const RE_SEM_BENEFICIO = /\bnao recebo\b|\bnao sou (aposentad[a-z]*|pensionista|beneficiari[a-z]*)\b|\bnao tenho (nenhum |nenhuma )?(beneficio|aposentadoria|pensao)\b/;
const RE_FALA_DA_SENHA = /\b(senha|gov|govbr|aplicativo|app|login|acesso)\b/;
// (monitor 06/12 13:40, Gabrieli) "N uso o app" + "Mas tenho acesso o gov" era lido como "não tenho a senha" (a 1ª começa com "n"; a 2ª ficava 'incerto'
// por causa do "mas") e saía o T93. O que decide é a SENHA: "mas tenho acesso ao gov / a senha" vale 'sim', mesmo com um "não uso o app" antes.
const RE_MAS_TENHO_SENHA = /\b(mas|porem) (eu )?(tenho|sei|lembro|uso)( (o|a|ao|de|do|da|meu|minha))? (acesso|senha|gov|govbr|login)\b/;
// (monitor 06/12 20:35, Naurea) "Tenho mas não passou pra ninguém" ficava 'incerto' → modelo → "A senhora está certíssima, não deve passar sua senha pra ninguém
// mesmo!" + "via promessa" (time, sem a lista nem a oferta). Quem diz que TEM (a senha) mas não passa responde 'sim': recebe a lista dos documentos e a oferta
// (pode pegar sozinha; se recusar a senha depois, o roteiro já tem a saída da ligação — T92).
const RE_TENHO_MAS_NAO_PASSO = /^(sim )?(eu )?(tenho|uso|sei|lembro)\b.{0,30}\b(mas|porem|so que) (eu )?nao (passo|passou|passei|passarei|dou|mando|envio|informo|compartilho|forneco|entrego|digo|falo)\b/;
function lerGovbrUma(t: string): 'sim' | 'nao' | 'nao_sabe' | 'incerto' {
  if (!t) return 'incerto';
  if (RE_SEM_BENEFICIO.test(t) && !RE_FALA_DA_SENHA.test(t)) return 'incerto';
  const n = palavras(t);
  if (RE_ESQUECEU.test(t)) return 'nao_sabe';
  if (RE_MAS_TENHO_SENHA.test(t) && n <= 14) return 'sim';
  if (RE_TENHO_MAS_NAO_PASSO.test(t) && n <= 14) return 'sim';
  if (RE_NAO.test(t) && ((/^(nao|n|nunca|nem)( |$)/.test(t) && n <= 12) || n <= 8)) return 'nao';
  // (monitor 06/12 14:40, Franciele) respondeu em ÁUDIO que tem a senha e usa o aplicativo (frase inteira, repetindo a pergunta de duas partes: "sim, eu tenho
  // a senha do gov e costumo usar o aplicativo meu inss" = 14 palavras) → passava de 10 palavras → 'incerto' → "via promessa" (time, sem a lista nem a oferta).
  // A frase só de palavras de afirmação + assunto vale até 16 palavras (a trava de verdade é TODAS as palavras serem da lista).
  if (n <= 16 && t.split(' ').every((p) => PALAVRAS_DO_SIM.has(p)) && /\b(sim|s|ss+|tenho|uso|usa|tem|possuo|consigo|isso|aham|uhum|claro|costumo|entro|mexo)\b/.test(t)) return 'sim';
  return 'incerto';
}
// (28/11 Milton) à pergunta "tem a senha do gov.br OU usa o Meu INSS?" a pessoa responde nomeando a opção: "Senha do gov.br". Não tem palavra de afirmação,
// ficava 'incerto', ia ao modelo e saía "via promessa" (time, sem o roteiro). Só a frase exata "(a/minha) senha (do) gov(.br)" e sem "?" (pergunta fica com o modelo).
const RE_NOMEIA_SENHA = /^(a |minha |a minha |so a |e a )?senha (do |da |de )?gov( br)?$/;
function lerGovbrCrua(x: string): 'sim' | 'nao' | 'nao_sabe' | 'incerto' {
  const t = norm(x);
  const l = lerGovbrUma(t);
  return l === 'incerto' && !String(x ?? '').includes('?') && RE_NOMEIA_SENHA.test(t) ? 'sim' : l;
}
export function lerGovbrResposta(textos: string[]): 'sim' | 'nao' | 'nao_sabe' | 'incerto' {
  const por = (textos ?? []).map((x) => lerGovbrCrua(x)).filter((l) => l !== 'incerto');
  if (por.length) return por[por.length - 1];
  return lerGovbrUma(norm((textos ?? []).join(' ')));
}

// ---------------------------------------------------------------------------------------------------------------------
// 2) A senha foi ENVIADA? — leitura em código; NUNCA vai ao log, à nota ou ao prompt.
//    (19/11, 1ª rodada real: 7 das 9 conversas que mandaram login/senha não foram reconhecidas.) Agora vale: "senha: X" com QUALQUER conector ("senha: é X",
//    "minha senha é X"), o valor ANTES do rótulo ("X senha"), a senha no meio de uma frase sem a palavra "senha" ("a minha é Ab@12345678"), só letras quando é o
//    último termo de uma frase curta, o rótulo numa mensagem e o valor na seguinte ("Senha:" + "Abcd1234"), e o LOGIN (CPF/e-mail) depois da oferta.
// ---------------------------------------------------------------------------------------------------------------------
/** Palavras que, depois de "senha", NÃO são o valor ("a senha é difícil", "senha é a mesma"). */
const NAO_SAO_VALOR = new Set(['a', 'o', 'os', 'as', 'que', 'do', 'da', 'de', 'dos', 'das', 'em', 'no', 'na', 'mesma', 'mesmo', 'esqueci', 'perdi', 'nao', 'tenho', 'minha', 'meu', 'sim', 'ok', 'aqui', 'assim',
  'essa', 'esse', 'esta', 'este', 'qual', 'quer', 'quero', 'posso', 'passar', 'mandar', 'enviar', 'envio', 'mando', 'passo', 'dificil', 'grande', 'pequena', 'antiga', 'nova', 'velha', 'errada', 'certa', 'bloqueada',
  'bloqueado', 'invalida', 'gov', 'govbr', 'inss', 'br', 'senha', 'login', 'usuario', 'voce', 'vcs', 'vc', 'ja', 'pronto', 'segue', 'abaixo', 'acima', 'ai', 'ali', 'la', 'pra', 'para', 'por', 'favor', 'tambem',
  'sempre', 'ela', 'ele', 'tem', 'foi', 'era', 'vai', 'ficou', 'esta', 'sera', 'seria', 'agora', 'depois', 'ainda', 'mais', 'muito', 'pouco', 'segura', 'seguro', 'correta', 'correto', 'obrigada', 'obrigado']);
const SIMBOLO_SENHA = '#$%&*@_+=';
/** O token PARECE uma senha (letras + número ou símbolo no meio; 8–32 caracteres; não é e-mail, site, CPF/telefone nem data). */
function tokenPareceSenha(cru: string): boolean {
  const v = cru.replace(/^[("'“‘]+|[)"'”’.,;:!?]+$/g, '');
  if (v.length < 8 || v.length > 32 || !/^[A-Za-z0-9@#$%&*!._+=-]+$/.test(v)) return false;
  if (/@[^@.]+\.[a-z]{2,}/i.test(v) || /\.(com|br|gov|org|net)\b/i.test(v)) return false;   // e-mail / site
  if (/^\d+$/.test(v) || /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(v)) return false;           // CPF, telefone, data
  if (!/[A-Za-z]/.test(v)) return false;
  return /[0-9]/.test(v) || new RegExp(`[A-Za-z0-9][${SIMBOLO_SENHA.replace(/[\]\\-]/g, '\\$&')}!][A-Za-z0-9]`).test(v);   // número, ou símbolo NO MEIO ("Obrigada!!!" não é senha)
}
const CONECTOR = String.raw`(?:\s*(?:[:=\-–]|(?<![A-Za-zÀ-ú])(?:e|é|eh|seria|foi|era|esta|está|vai)(?![A-Za-zÀ-ú])))*\s*`;   // (\b não vê o "é": é letra acentuada)
const RE_ROTULO_VALOR = new RegExp(String.raw`\b(?:senha|password|login|usuario|usuário|acesso)s?\b(?:\s+d[oa]s?\s+(?:gov(?:\.?\s?br)?|inss|meu\s+inss))?${CONECTOR}(\S{4,40})`, 'i');
const RE_ROTULO_SEM_VALOR = /^\W*(?:(?:a|minha|meu|o|segue|segue a|vou mandar a|vou passar a)\s+)*(?:senha|password|login|usuario|usuário)s?(?:\s+d[oa]s?\s+(?:gov(?:\.?\s?br)?|inss|meu\s+inss))?[\s:=\-–é]*$/i;
const RE_CPF = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/;
const RE_EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const palavraLetras = (x: string): string => norm(x).replace(/[^a-z]/g, '');

/** A mensagem é SÓ o rótulo ("Senha:", "Minha senha é", "Login") — o valor vem na próxima. */
export function ehRotuloSemValor(texto: string): boolean { return RE_ROTULO_SEM_VALOR.test(String(texto ?? '').trim()); }

/** Mensagem que PARECE conter a senha/login. `oferta`: a conversa já passou pelo T91 (a oferta da senha) — aí o CPF ou o e-mail mandado sozinho (ou com "login") é o LOGIN;
 *  `rotuloPendente`: a mensagem anterior era só o rótulo — um termo curto agora é o valor. */
export function ehEnvioDeSenha(textos: string[], o: { oferta?: boolean; rotuloPendente?: boolean; cpfDeTerceiro?: boolean } = {}): boolean {
  const msgs = (textos ?? []).map((x) => String(x ?? '').trim()).filter(Boolean);
  // (monitor 02/12 21:30, Camila) depois do T91 ela mandou só o CPF e, em seguida, "Estou com pouco de medo": o CPF sozinho virou "senha enviada"
  // (ACEITE_SENHA + nota "a senha está na conversa" sem senha nenhuma) e o medo ficou sem resposta. Com medo/recusa na mesma leva, o LOGIN
  // sozinho (regra 5) não vale: a leitura segue para 'recusa' (T92 "prefere que um atendente ligue?"). Senha de verdade (regras 1–4) continua valendo.
  const hesita = msgs.some((m) => RE_RECUSA_OFERTA.test(norm(m)));
  for (let i = 0; i < msgs.length; i++) {
    const x = msgs[i];
    const toks = x.split(/\s+/);
    const tn = norm(x);
    const negou = /\bnao\b/.test(tn);
    // 1) rotulada: "senha: X", "minha senha é X", "login: X"
    const rot = RE_ROTULO_VALOR.exec(x);
    if (rot) {
      const cand = rot[1].replace(/[.,;!?]+$/, '');
      const letras = palavraLetras(cand);
      if (cand.length >= 4 && !NAO_SAO_VALOR.has(letras)) {
        if (/[0-9#$%&*@_+=]/.test(cand)) return true;                                                  // número/símbolo: senha (ou login com CPF/e-mail)
        if (/^[A-Za-zÀ-ú]{4,}$/.test(cand) && toks.length <= 4 && !negou && toks[toks.length - 1].replace(/[.,;!?]+$/, '') === cand) return true;   // só letras, último termo de uma frase curta
      }
    }
    // 2) o valor ANTES do rótulo ("Abc@12345678 senha") e a senha solta no meio da frase
    if (toks.some((t) => tokenPareceSenha(t))) return true;
    // 3) o rótulo numa mensagem e o valor na seguinte
    if (ehRotuloSemValor(x)) {
      const prox = msgs[i + 1];
      if (prox && prox.split(/\s+/).length <= 2 && !ehEspera([prox]) && !NAO_SAO_VALOR.has(palavraLetras(prox)) && prox.length >= 4) return true;
    }
    // 4) o rótulo ficou na mensagem de ANTES (turno anterior): um termo curto que não é "ok/obrigada…" é o valor
    if (o.rotuloPendente && i === 0 && toks.length <= 2 && x.length >= 4 && !ehEspera([x]) && !NAO_SAO_VALOR.has(palavraLetras(x)) && !negou) return true;
    // 5) o LOGIN depois da oferta: CPF/e-mail sozinho, ou com "login/usuário/cpf/e-mail"
    // (monitor 05/12 12:08, Maristela) "consegue ver um CPF pra mim se tem margem?" → a Iris pediu "o CPF e o nome completo dessa pessoa" → o CPF
    // (de OUTRA pessoa) virou "senha/login enviado" (ACEITE_SENHA "vai cuidar do seu acesso" + nota ao analista). A Iris acabou de pedir o CPF
    // de outra pessoa (cpfDeTerceiro): o CPF sozinho é a resposta a isso, não o login. Senha de verdade (regras 1–4) continua valendo.
    if (o.oferta && !hesita && !o.cpfDeTerceiro && (RE_CPF.test(x) || RE_EMAIL.test(x)) && (toks.length <= 3 || /\b(login|usuario|usuário|acesso)\b/i.test(x) || (/\b(cpf|e-?mail)\b/i.test(x) && toks.length <= 6))) return true;
  }
  return false;
}

/** (monitor 05/12, Maristela) A última fala da Iris pediu o CPF de OUTRA pessoa ("o CPF e o nome completo dessa pessoa", "o CPF dele/da sua mãe").
 *  `bloco` = as falas da empresa logo antes das do cliente. PURO. */
export function pediuCpfDeTerceiro(bloco: string[]): boolean {
  const t = norm((bloco ?? []).join(' / '));
  return /\bcpf\b/.test(t) && /\b(dess[ae]|dest[ae]|daquel[ae]) pessoa\b|\bda pessoa\b|\bcpf dele\b|\bcpf dela\b|\b(do|da) (seu|sua) (pai|mae|marido|esposa|esposo|filh[oa]|irma[o]?|parente|familiar|vizinh[oa]|amig[oa])\b|\bdo parente\b|\bdo familiar\b/.test(t);
}

// ---------------------------------------------------------------------------------------------------------------------
// ESPERA: o cliente disse que vai fazer ("vou ver", "já envio", "vou mandar a senha") ou só agradeceu/confirmou ("ok", "tá bom", "obrigada"): a Iris NÃO chama
// o time nem inventa fala (não há texto aprovado) — fica no mesmo passo, calada, esperando a próxima mensagem.
// ---------------------------------------------------------------------------------------------------------------------
const RE_ESPERA = /\b(vou (te |lhe |logo |ja )?(ver|procurar|conferir|buscar|olhar|tentar|pegar|mandar|enviar|passar|achar|verificar|separar|anotar|falar|pedir|entrar|ja)|ja (envio|mando|passo|te passo|te mando|te envio|vou|volto)|(estou|to|tou) (mandando|enviando|passando)|mais tarde|depois (eu )?(mando|envio|vejo|passo|te)|so um (minuto|momento|instante|segundo|segundinho)|um (minuto|momento|instante|segundinho)|espera|espere|aguarde|aguarda|(estou|to|tou) (vendo|procurando|buscando|olhando|tentando|aguardando|esperando|no aguardo)|no aguardo|daqui (a )?pouco|ja volto|ja ja)\b/;
const RE_ESPERA_A_GENTE = /\b(esperando|aguardando|no aguardo d[aeo]s?)( ate agora| ainda)? (uma?|o|a|os|as|sua|seu|resposta|retorno|explica\w*|contato|ligacao|voces|vcs|alguem|noticias?|posicao|informac\w*)\b/;
const PALAVRAS_DE_ACK = new Set(['ok', 'okay', 'oks', 'ta', 'tabom', 'certo', 'tudo', 'bem', 'certinho', 'obrigado', 'obrigada', 'obg', 'valeu', 'blz', 'beleza', 'combinado', 'perfeito', 'entendi', 'entendido',
  'bom', 'dia', 'boa', 'tarde', 'noite', 'sim', 'pode', 'posso', 'claro', 'aguardo', 'aguardando', 'estou', 'no', 'to', 'mesmo', 'otimo', 'show', 'joia', 'pronto', 'tranquilo', 'ne', 'ai', 'por', 'nada', 'de', 'mandei', 'enviei', 'passei', 'feito', 'mandado', 'enviado', 'ja',
  'tambem', 'que', 'e', 'a', 'o', 'esta', 'bemmm', 'sera', 'ficou', 'agora', 'deus', 'abencoe', 'amem', 'graças']);
/** `soIntencao`: só as frases de "vou fazer" (sem "ok/obrigada/sim"): depois do T92, "ok/sim/pode ser" é a RESPOSTA (quer a ligação), não uma espera. */
export function ehEspera(textos: string[], soIntencao = false): boolean {
  const msgs = (textos ?? []).map((x) => String(x ?? '').trim()).filter(Boolean);
  if (!msgs.length) return false;
  return msgs.every((m) => {
    if (m.includes('?')) return false;
    const t = norm(m);
    if (!t || /\bnao\b/.test(t) || palavras(t) > 12) return false;
    // (monitor 30/11, Maria) "Estou esperando uma explicação" = a cliente espera a GENTE (cobrança), não vai ver/mandar nada: o time vê
    if (RE_ESPERA_A_GENTE.test(t) && !/\b(minha|meu|filh\w*|net[oa]s?|marido|esposa|genro|nora|irma\w*|chegar)\b/.test(t)) return false;
    return RE_ESPERA.test(t) || (!soIntencao && palavras(t) <= 6 && t.split(' ').every((p) => PALAVRAS_DE_ACK.has(p)));
  });
}

/** Resposta à oferta T91: mandou a senha / pediu a ligação ou uma pessoa por conta própria (passa ao atendente) / não quer passar ou não sabe mexer (→ T92) /
 *  não TEM a senha (→ T93) / vai fazer ou só confirmou (espera) / outra coisa (→ o time vê a conversa). */
const RE_QUER_LIGACAO = /\b(pode ligar|podem ligar|me liga|me ligue|liga pra mim|ligue pra mim|liga para mim|ligue para mim|por ligacao|uma ligacao|(prefiro|quero|gostaria|preciso|queria)( \w+){0,3} (que )?(um |uma |o |a )?(voces )?(pessoa|atendente|alguem|humano|ligue|ligar|liga|ligacao|conversar|falar)|falar com (uma |um |a |o )?(pessoa|atendente|alguem|humano)|alguem me (chama|liga|ajuda|atende)|me chama|uma pessoa|um atendente|uma atendente)\b/;
const RE_RECUSA_OFERTA = /\b(nao (quero|vou|posso|gosto|confio|passo|mando|dou|envio|consigo|sei mexer|sei usar|sei baixar|sei como|entendo|costumo|informo|compartilho|tenho como|vou conseguir)|prefiro (nao|que)|tenho medo|desconfio|nao e seguro|infelizmente nao|os outros nao sei|(estou|to|tou|fico|fiquei|ando|sinto|ta|tava|estava) (um pouco |pouco |meio |muito |bem |certo )?(de |d )?(com )?(um pouco |pouco |meio |muito |bem |certo )?(de |d )?(medo|receio)|(com|de|tenho) receio|insegur[oa]|desconfiad[oa])\b/;
// (monitor 27/11, Guilherme; William 23/11) "Não quero fazer a revisão", "Nao quero mais obrigado" DEPOIS da oferta da senha (T91) é desistência do
// SERVIÇO (ou de parte dele: só a portabilidade), não recusa de passar a senha — virava T92 "prefere que um atendente ligue pra te ajudar a pegar essa
// documentação?" e a sessão dormia até o dia seguinte. Recusa que cita o serviço (revisão/portabilidade/processo/empréstimo/proposta), "não quero mais"
// ou "desisto", SEM citar senha/acesso/aplicativo/mexer/passar → o time vê a conversa (incerto), com a nota certa.
const RE_SERVICO = /\b(revisao|revisar|portabilidade|processo|emprestimos?|proposta|contratos?|contratar|cancelar|desist\w*)\b|\bnao quero mais\b|\bdeixa (entao|pra la|quieto|assim)\b/;
const RE_DESISTE = /\b(desist\w*|nao quero mais)\b|\bdeixa (entao|pra la|quieto|assim)\b/;
const RE_SENHA_ACESSO = /\b(senha|login|acesso|gov|inss|aplicativo|app|documenta\w*|celular|mexer|passar|mandar|enviar|informar|compartilhar|baixar|usar)\b/;
export function desisteDoServico(textos: string[]): boolean {
  const t = norm((textos ?? []).join(' '));
  return !!t && (RE_RECUSA_OFERTA.test(t) || RE_DESISTE.test(t)) && RE_SERVICO.test(t) && !RE_SENHA_ACESSO.test(t);
}
function semSenha(t: string): boolean {
  return /\b(nao tenho (a |essa |mais |ela |nao|senha)|nao tenho$|nao (lembro|me lembro|recordo|anotei|tem)|esqueci|perdi|nunca (tive|usei|criei)|nao sei (a |qual )?(senha|qual)|pior que nao tenho)\b/.test(t) || /^(nao sei|nao sei nao)$/.test(t);
}
export function lerOfertaSenha(textos: string[], o: { oferta?: boolean; rotuloPendente?: boolean } = {}): 'enviou_senha' | 'quer_ligacao' | 'recusa' | 'sem_senha' | 'espera' | 'incerto' {
  if (ehEnvioDeSenha(textos, { oferta: true, ...o })) return 'enviou_senha';
  const t = norm((textos ?? []).join(' '));
  if (!t) return 'incerto';
  if (RE_QUER_LIGACAO.test(t) && !/\bnao (quero|precisa|me ligue|ligue|liga|preciso)\b/.test(t)) return 'quer_ligacao';
  if (desisteDoServico(textos)) return 'incerto';   // desistência do serviço, não da senha
  if (RE_RECUSA_OFERTA.test(t) || /^(nao|n|nao obrigado|nao obrigada)$/.test(t)) return 'recusa';
  if (semSenha(t)) return 'sem_senha';
  if (ehEspera(textos)) return 'espera';
  return 'incerto';
}

// ---------------------------------------------------------------------------------------------------------------------
// 3) T93 "a senhora não tem ela anotada em algum papelzinho?" → achou (volta ao A) / não tem anotada (→ T94) / vai procurar (espera) / pessoa (passa ao atendente)
//    / não quer ou não consegue (T92) / não deu para ler. (A pergunta é negativa: "sim" costuma ser "sim, tenho" — vale como achou.)
// ---------------------------------------------------------------------------------------------------------------------
const RE_NAO_ANOTADA = /^(nao|n|nunca|nem)( |$)|\bnao (tenho|achei|lembro|sei|tem|anotei|consigo|encontro|encontrei|vou conseguir (achar|encontrar)|posso (achar|encontrar))\b|\b(perdi|esqueci)\b|\bsem (anotacao|papel)\b|\bnao tenho nao\b|\bpior que nao tenho\b/;
const RE_ACHOU = /\b(achei|encontrei|tenho|tem|esta aqui|ta aqui|aqui|anotada|anotei|lembrei|peguei|sim|aham|uhum|claro|consegui)\b/;
export function lerAnotada(textos: string[]): 'achou' | 'nao_achou' | 'espera' | 'incerto' {
  const t = norm((textos ?? []).join(' '));
  if (!t) return 'incerto';
  const comecaComSim = /^(sim|s|ss+|achei|encontrei|tenho|aham|uhum|claro)\b/.test(t);
  if (RE_NAO_ANOTADA.test(t) && !comecaComSim) return 'nao_achou';
  if (ehEspera(textos) && !/\b(achei|encontrei|peguei|anotada|lembrei|consegui)\b/.test(t) && !/^sim\b/.test(t)) return 'espera';
  // pergunta/dúvida ("aonde tem isso no meu inss?", "como faço?") NÃO é "achei": a palavra "tem" dentro de uma pergunta enganava — o time responde
  if ((textos ?? []).some((x) => String(x ?? '').includes('?')) || /\b(aonde|onde|como|qual|quais|quando|quanto|quantos|cade|por que|porque|o que)\b/.test(t)) return 'incerto';
  if (palavras(t) <= 12 && RE_ACHOU.test(t)) return 'achou';
  return 'incerto';
}

/** O que o roteiro entende da resposta do cliente em CADA passo (depois de T91, T93, T94, T92). A ordem importa: senha > pessoa/ligação > recusa > resto. */
export type RespostaRoteiro = 'senha' | 'ligacao' | 'recusa' | 'sem_senha' | 'achou' | 'nao_achou' | 'agencia' | 'espera' | 'incerto';
export function lerRespostaRoteiro(passo: PassoGovbr, textos: string[], o: { rotuloPendente?: boolean; cpfDeTerceiro?: boolean } = {}): RespostaRoteiro {
  if (ehEnvioDeSenha(textos, { oferta: true, ...o })) return 'senha';
  const t = norm((textos ?? []).join(' '));
  if (!t) return 'incerto';
  const quer = RE_QUER_LIGACAO.test(t) && !/\bnao (quero|precisa|me ligue|ligue|liga|preciso)\b/.test(t);
  switch (passo) {
    case 'oferta': {
      const l = lerOfertaSenha(textos, o);
      return l === 'quer_ligacao' ? 'ligacao' : l === 'enviou_senha' ? 'senha' : l;
    }
    case 'sem_senha': {
      if (quer) return 'ligacao';
      if (RE_RECUSA_OFERTA.test(t) && !/\bnao (vou conseguir|consigo) (achar|encontrar)\b/.test(t)) return 'recusa';
      const l = lerAnotada(textos);
      return l === 'nao_achou' ? 'nao_achou' : l === 'achou' ? 'achou' : l === 'espera' ? 'espera' : 'incerto';
    }
    case 'agencia': return quer ? 'ligacao' : 'agencia';           // qualquer resposta vale: T95 + vídeo
    case 'ligacao': return quer || lerPrefereLigacao(textos) !== 'incerto' ? 'ligacao' : (ehEspera(textos, true) ? 'espera' : 'incerto');   // a resposta ao T92 ("sim/não/ok") passa ao atendente; "vou ver" espera
    default: return 'incerto';
  }
}

/** T94 "tem alguma agência do INSS perto da sua casa, que a senhora consiga ir?" → o caminho é o MESMO (T95 + vídeo); só a nota da equipe muda
 *  (sem agência perto: o atendente oferece ligar para ajudar a recuperar a senha). */
export function lerAgencia(textos: string[]): 'tem' | 'nao_tem' | 'incerto' {
  const t = norm((textos ?? []).join(' '));
  if (!t) return 'incerto';
  const comecaComSim = /^(sim|s|ss+|tem|tenho|aham|uhum|claro|consigo|posso)\b/.test(t);
  if (!comecaComSim && (/^(nao|n|nem|nenhuma)( |$)|\bnao (tem|tenho|consigo|posso|da|dá|fica|ha|há)\b|\b(longe|muito longe|distante|so na cidade|so em)\b|\bnao (e|eh) perto\b/.test(t))) return 'nao_tem';
  if (palavras(t) <= 14 && /\b(sim|tem|tenho|perto|consigo|posso|aham|uhum|claro|aqui|na cidade|no centro)\b/.test(t)) return 'tem';
  return 'incerto';
}

/** T92 "prefere que um atendente ligue pra te ajudar?" → a nota do time diz o que a pessoa escolheu. */
const RE_PREFERE_LIGACAO = /\b(sim|prefiro|pode|podem|quero|por favor|com certeza|claro|ligue|liga|ligar|ok|aham|uhum|tudo bem|pode ser)\b/;
export function lerPrefereLigacao(textos: string[]): 'sim' | 'nao' | 'incerto' {
  const t = norm((textos ?? []).join(' '));
  if (!t) return 'incerto';
  if (/^(nao|n|nem)( |$)|\bnao (quero|precisa|obrigad[oa]|prefiro)\b/.test(t)) return 'nao';
  if (palavras(t) <= 10 && RE_PREFERE_LIGACAO.test(t)) return 'sim';
  return 'incerto';
}

// 28/11 (auditoria do dia, dono "o restante pode corrigir"): as falas GRAVADAS do roteiro da senha (T90–T95) estão no FEMININO e na voz da Iris —
// homem ouvia "pode ficar tranquila… a senhora" e cliente do Henrique ouvia a voz da Iris. Para homem (ou quando o Henrique atende) a MESMA fala sai
// gerada na hora, só com o gênero trocado; mulher com a Iris segue com o áudio aprovado. PURO.
export function precisaFalaAdaptada(genero: 'homem' | 'mulher' | 'ambiguo', agente: string | null | undefined): boolean {
  return genero === 'homem' || (agente != null && agente !== 'iris');
}
export function adaptarGeneroRoteiro(texto: string, genero: 'homem' | 'mulher' | 'ambiguo'): string {
  if (genero !== 'homem') return texto;
  return texto
    .replace(/\bA senhora\b/g, 'O senhor').replace(/\ba senhora\b/g, 'o senhor')
    .replace(/\bda senhora\b/g, 'do senhor').replace(/\bpra senhora\b/g, 'pro senhor').replace(/\bà senhora\b/g, 'ao senhor')
    .replace(/\btranquila\b/g, 'tranquilo');
}
/** T95 para quem NÃO tem agência do INSS perto: sem o "Que bom! … dar uma passadinha lá?" (cliente que mora longe ouvia "Que bom!"). */
export function t95SemAgencia(textoT95: string): string {
  const corte = textoT95.replace(/^\s*Que bom!\s*A senhora poderia dar uma passadinha lá\?\s*E olha,\s*vou/i, 'Sem problema! Vou')
    .replace(/nele a senhora também consegue/i, 'nele a senhora consegue');
  return corte === textoT95 ? textoT95 : corte;
}
