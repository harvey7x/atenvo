// LIGAÇÃO MARCADA PELA IRIS (dono 29/11): "A Iris, quando ela vai atender e fechar o cliente, ela tem que perguntar para o cliente em qual
// horário e dia que ele prefere que os nossos atendentes liguem para ele para explicar melhor como funciona a portabilidade… só pode ser de
// segunda a sexta… das 8 da manhã às 18 da tarde… pergunta se prefere que a gente ligue ou se prefere por mensagem… explica que é uma ligação
// importante… na planilha… mensagem, ligação e o horário… na agenda também… quando o cliente confirmar o horário… o Theo… no grupo."
// PURO (sem Deno/DB): o index chama o modelo com SYSTEM_LIGACAO + SCHEMA_LIGACAO e usa decidirLigacao(); o banco grava com iris_ligacao_registrar.

export type Genero = 'homem' | 'mulher' | 'ambiguo';
// 29/11 (dono): "as reuniões colocam das 9h15 até 5 horas… para ligar para a pessoa" (a Giovana só da 1 hora às 5 — o banco confere por atendente)
export const INI_MIN = 9 * 60 + 15;    // 09:15 — o primeiro horário
export const FIM_MIN = 16 * 60 + 45;   // 16:45 — o último início (a ligação ocupa 15 min e termina às 17h)
export const JANELA_TXT = 'das 9h15 às 17h';
export const INI_HORA = '09:15';
export const ULTIMA_HORA = '16:45';
/** compat: textos antigos */
export const HORA_INI = 9;
export const HORA_FIM = 17;
const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

const cap = (s: string): string => (s ?? '').trim().replace(/^./, (c) => c.toUpperCase());
export function vocativo(primeiroNome: string, genero: Genero): string {
  const n = cap(primeiroNome);
  if (!n) return '';
  return genero === 'mulher' ? `dona ${n}` : genero === 'homem' ? `seu ${n}` : n;
}

// ---------------- calendário (dias em 'YYYY-MM-DD', hora de São Paulo) ----------------
export function somaDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const diaDaSemana = (dia: string): number => new Date(`${dia}T12:00:00Z`).getUTCDay();
export const ehDiaUtil = (dia: string, feriados: Set<string>): boolean => { const w = diaDaSemana(dia); return w >= 1 && w <= 5 && !feriados.has(dia); };
/** O próximo dia útil DEPOIS de `dia` (sem contar ele). */
export function proximoDiaUtil(dia: string, feriados: Set<string>): string {
  let d = somaDias(dia, 1);
  for (let i = 0; i < 15 && !ehDiaUtil(d, feriados); i++) d = somaDias(d, 1);
  return d;
}
/** "hoje" e a hora agora em São Paulo. */
export function agoraSP(agoraMs: number): { dia: string; minutos: number } {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(agoraMs));
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? '00';
  return { dia: `${v('year')}-${v('month')}-${v('day')}`, minutos: Number(v('hour')) * 60 + Number(v('minute')) };
}
/** O instante (ISO, -03:00) do dia + hora em São Paulo (o Brasil não tem horário de verão desde 2019). */
export const instanteSP = (dia: string, hora: string): string => `${dia}T${hora}:00-03:00`;
const dm = (dia: string): string => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
/** "10h", "14h30" */
export const horaFalada = (hora: string): string => { const [h, m] = hora.split(':'); return `${Number(h)}h${m && m !== '00' ? m : ''}`; };
/** "amanhã, segunda-feira (30/11)" · "hoje (30/11)" · "na quarta-feira (02/12)" — `com` = já vem com a preposição ("na/no"). */
export function diaFalado(dia: string, hoje: string, com = false): string {
  const w = diaDaSemana(dia);
  if (dia === hoje) return `hoje (${dm(dia)})`;
  if (dia === somaDias(hoje, 1)) return `amanhã, ${DIAS[w]} (${dm(dia)})`;
  return `${com ? (w === 0 || w === 6 ? 'no ' : 'na ') : ''}${DIAS[w]} (${dm(dia)})`;
}

/** Normaliza "9", "9h", "9:30", "09h30", "14 horas" → "HH:MM" (null se não for hora). */
export function normalizarHora(h: unknown): string | null {
  const s = String(h ?? '').trim().toLowerCase();
  const m = s.match(/^(\d{1,2})(?:\s*(?:h|:|horas?)\s*(\d{2})?)?\s*(?:h|horas?)?$/);
  if (!m) return null;
  const hh = Number(m[1]), mm = Number(m[2] ?? 0);
  if (hh > 23 || mm > 59) return null;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
const minDe = (hora: string): number => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));
export const horaNoExpediente = (hora: string): boolean => minDe(hora) >= INI_MIN && minDe(hora) <= FIM_MIN;

// ---------------- o que a Iris fala (textos para o dono aprovar) ----------------
/** A pergunta. `retomada` = o cliente terminou antes e a Iris volta só para isto (abre se apresentando). */
export function textoPerguntaLigacao(o: { primeiroNome: string; genero: Genero; agente?: string | null; retomada: boolean; assunto?: 'portabilidade' | 'revisao'; hoje: string; feriados: Set<string> }): string {
  const v = vocativo(o.primeiroNome, o.genero);
  const quem = o.agente === 'henrique' ? 'o Henrique' : 'a Iris';
  const sugestao = proximoDiaUtil(o.hoje, o.feriados);
  const assunto = o.assunto === 'revisao' ? 'a revisão' : 'a portabilidade';
  const abre = o.retomada
    ? `Oi${v ? `, ${v}` : ''}! Aqui é ${quem}, da CAF. A sua documentação já está com a nossa equipe.\n\n`
    : `${v ? `${cap(v)}, só` : 'Só'} mais uma coisa: `;
  const corpo = `${o.retomada ? 'Agora, um' : 'um'} dos nossos atendentes vai te ligar para explicar com detalhes como funciona ${assunto} e te passar todas as orientações. `
    + 'É uma ligação importante, porque é nela que a gente explica tudo com calma e tira as suas dúvidas.\n\n'
    + `Qual dia e horário ficam melhor para você? A gente liga de segunda a sexta, ${JANELA_TXT}. Pode ser já ${diaFalado(sugestao, o.hoje, true)}.\n\n`
    + 'Se preferir, a gente também pode falar por mensagem aqui mesmo. É só me dizer.';
  return abre + corpo;
}
/** `ajustou` = o horário pedido batia com outra ligação do atendente e foi para o próximo livre (15 min depois — dono 29/11). */
export function textoConfirmaLigacao(o: { primeiroNome: string; genero: Genero; dia: string; hora: string; hoje: string; remarcou?: boolean; ajustou?: boolean }): string {
  const v = vocativo(o.primeiroNome, o.genero);
  const quando = o.dia === o.hoje || o.dia === somaDias(o.hoje, 1) ? diaFalado(o.dia, o.hoje) : diaFalado(o.dia, o.hoje, true);
  return `Combinado${v ? `, ${v}` : ''}! ${o.remarcou ? 'Mudei aqui: agora a' : 'Ficou marcado: a'} nossa equipe vai te ligar ${quando}, às ${horaFalada(o.hora)}. `
    + (o.ajustou ? 'Esse é o horário livre mais próximo do que você pediu. ' : '')
    + 'Se precisar mudar o horário, é só me avisar por aqui.';
}
/** O instante devolvido pelo banco (ISO) → dia e hora em São Paulo. */
export function diaHoraSP(iso: string): { dia: string; hora: string } {
  const a = agoraSP(Date.parse(iso));
  return { dia: a.dia, hora: `${String(Math.floor(a.minutos / 60)).padStart(2, '0')}:${String(a.minutos % 60).padStart(2, '0')}` };
}
export function textoConfirmaMensagem(o: { primeiroNome: string; genero: Genero; dia?: string; hora?: string; hoje?: string }): string {
  const v = vocativo(o.primeiroNome, o.genero);
  const quando = o.dia && o.hora && o.hoje
    ? `, ${o.dia === o.hoje || o.dia === somaDias(o.hoje, 1) ? diaFalado(o.dia, o.hoje) : diaFalado(o.dia, o.hoje, true)}, a partir das ${horaFalada(o.hora)}` : '';
  return `Combinado${v ? `, ${v}` : ''}! Então a nossa equipe fala com você por mensagem, aqui mesmo${quando}. Se mudar de ideia e preferir a ligação, é só me avisar.`;
}
/** Escolheu fim de semana/feriado ou fora das 8h–18h, ou um horário que já passou: a Iris propõe o mais perto e pergunta. */
export function textoAjustaLigacao(o: { motivo: 'dia' | 'hora' | 'passou'; dia: string; hora: string; hoje: string }): string {
  const quando = `${o.dia === o.hoje || o.dia === somaDias(o.hoje, 1) ? diaFalado(o.dia, o.hoje) : diaFalado(o.dia, o.hoje, true)}, às ${horaFalada(o.hora)}`;
  const regra = o.motivo === 'passou' ? 'Esse horário já passou.' : `A nossa equipe liga de segunda a sexta, ${JANELA_TXT}.`;
  return `${regra} Pode ser ${quando}?`;
}
/** A janela do atendente ("HH:MM:SS") → a faixa a oferecer: só tarde (começa 12h+) = 'tarde'; só manhã (acaba até 12h) = 'manha'; senão null (dia todo). */
export function periodoDeJanela(ini: unknown, fim: unknown): 'manha' | 'tarde' | null {
  const mm = (t: unknown) => { const x = String(t ?? ''); return /^\d{2}:\d{2}/.test(x) ? Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5)) : null; };
  const a = mm(ini), b = mm(fim);
  if (a != null && a >= 12 * 60) return 'tarde';
  if (b != null && b <= 12 * 60) return 'manha';
  return null;
}
export function textoPedeHora(o: { dia: string; hoje: string; periodo: 'manha' | 'tarde' | null }): string {
  const faixa = o.periodo === 'manha' ? 'entre 9h15 e 12h' : o.periodo === 'tarde' ? 'entre 13h e 17h' : 'entre 9h15 e 17h';
  const quando = o.dia === o.hoje || o.dia === somaDias(o.hoje, 1) ? diaFalado(o.dia, o.hoje) : diaFalado(o.dia, o.hoje, true);
  return `Combinado! E que horas fica melhor ${quando}? Pode ser ${faixa}.`;
}

// ---------------- leitura da resposta (o modelo lê, o código decide) ----------------
export const SYSTEM_LIGACAO = `Você lê a resposta de um cliente da CAF a esta pergunta da atendente: "Qual dia e horário ficam melhor para a nossa equipe te ligar
(de segunda a sexta, das 9h15 às 17h)? Ou prefere falar por mensagem?". Extraia SÓ o que o cliente disse, sem inventar.
- "forma": "ligacao" se ele escolheu ligação ou deu um dia/horário; "mensagem" se prefere mensagem/escrever/WhatsApp ou não quer ligação; "" se não falou disso.
- "dia": a data escolhida em AAAA-MM-DD, calculada a partir de HOJE (ex.: "amanhã", "segunda", "dia 2"). "" se não disse o dia.
- "hora": a hora escolhida em HH:MM (24 h; "2 da tarde" = 14:00, "10 da manhã" = 10:00, "meio-dia" = 12:00). "" se não disse a hora.
- "periodo": "manha" ou "tarde" se disse só o período; "" se não.
- "qualquer_hora": true se disse que pode ser qualquer horário/qualquer dia ou deixou a hora com a atendente ("tanto faz", "quando quiserem", "pode ligar", "a hora que tu quiser", "vocês que sabem", "qualquer horário pra mim").
- "aceitou_sugestao": true SÓ se a atendente tinha proposto um horário (está em SUGESTÃO) e o cliente concordou ("pode", "sim", "ok", "pode ser").
- "recusou": true se o cliente disse que NÃO pode / não quer o que a atendente propôs em SUGESTÃO ("não consigo", "não posso segunda", "só quarta").
- "sobre_a_ligacao": true se a mensagem é uma resposta à pergunta (escolha, horário, período, forma, aceite, recusa); false se ele falou de OUTRA coisa.`;
export const SCHEMA_LIGACAO: Record<string, unknown> = {
  type: 'object',
  properties: {
    // 29/11: o Gemini recusa enum com valor vazio (400) — texto livre, o código confere
    forma: { type: 'string', description: 'ligacao, mensagem ou vazio' },
    dia: { type: 'string' }, hora: { type: 'string' }, periodo: { type: 'string', description: 'manha, tarde ou vazio' },
    qualquer_hora: { type: 'boolean' }, aceitou_sugestao: { type: 'boolean' }, recusou: { type: 'boolean' }, sobre_a_ligacao: { type: 'boolean' },
  },
  required: ['forma', 'dia', 'hora', 'periodo', 'qualquer_hora', 'aceitou_sugestao', 'recusou', 'sobre_a_ligacao'],
};

export interface Sugestao { dia: string; hora: string }
export type DecisaoLigacao =
  | { tipo: 'marcar'; dia: string; hora: string }
  | { tipo: 'mensagem'; dia?: string; hora?: string }
  | { tipo: 'ajustar'; motivo: 'dia' | 'hora' | 'passou'; dia: string; hora: string }
  | { tipo: 'pedir_hora'; dia: string; periodo: 'manha' | 'tarde' | null }
  | { tipo: 'nada' };

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
/** O horário padrão quando o cliente não escolheu (qualquer hora / só o período): 10h de manhã, 14h à tarde. */
const horaPadrao = (periodo: string | null | undefined): string => (periodo === 'tarde' ? '14:00' : '10:00');

/** Decide o que fazer com a leitura do modelo. Datas: hoje e a hora de agora em SP; feriados = dash_v5s_feriados. */
export function decidirLigacao(j: Record<string, unknown> | null | undefined, o: { hoje: string; agoraMin: number; feriados: Set<string>; sugestao: Sugestao | null }): DecisaoLigacao {
  if (!j || j.sobre_a_ligacao !== true) return { tipo: 'nada' };
  if (j.aceitou_sugestao === true && o.sugestao) {
    // 30/11 14:38 (monitor, casos Helaine e Claudir): a Iris tinha proposto "hoje às 10h/13h" às 14h20, o cliente disse "sim" e o banco
    // recusou ("horario invalido") — nada marcado. Sugestão de hoje que já passou = hora que passou (o fluxo propõe o primeiro horário que dá)
    if (o.sugestao.dia === o.hoje && minDe(o.sugestao.hora) <= o.agoraMin + 15) return { tipo: 'ajustar', motivo: 'passou', dia: proximoDiaUtil(o.hoje, o.feriados), hora: o.sugestao.hora };
    return { tipo: 'marcar', dia: o.sugestao.dia, hora: o.sugestao.hora };
  }
  const forma = String(j.forma ?? '');
  let dia = RE_DIA.test(String(j.dia ?? '')) ? String(j.dia) : '';
  const hora = normalizarHora(j.hora);
  const periodo = j.periodo === 'manha' || j.periodo === 'tarde' ? j.periodo as 'manha' | 'tarde' : null;
  // 29/11 (caso Rejane, "por mensagem no whatsapp a partir das 8 horas"): escolheu MENSAGEM = mensagem, mesmo dando um horário (vira o horário
  // de preferência na planilha; nada de ligação nem Agenda)
  if (forma === 'mensagem') {
    if (!hora) return { tipo: 'mensagem' };
    const dm = dia && dia >= o.hoje && dia <= somaDias(o.hoje, 30) ? dia : (ehDiaUtil(o.hoje, o.feriados) && minDe(hora) > o.agoraMin + 30 ? o.hoje : proximoDiaUtil(o.hoje, o.feriados));
    return { tipo: 'mensagem', dia: dm, hora };
  }
  if (!dia && !hora && !periodo && j.qualquer_hora !== true && forma !== 'ligacao') return { tipo: 'nada' };
  // data absurda (antes de hoje ou a mais de 30 dias) = não entendida
  if (dia && (dia < o.hoje || dia > somaDias(o.hoje, 30))) dia = '';
  const sugDia = (): string => (ehDiaUtil(o.hoje, o.feriados) && o.agoraMin < FIM_MIN - 60 && hora && minDe(hora) > o.agoraMin + 60 ? o.hoje : proximoDiaUtil(o.hoje, o.feriados));
  // sem dia: hoje (se ainda dá) ou o próximo dia útil
  const d = dia || sugDia();
  if (!ehDiaUtil(d, o.feriados)) {
    const alt = proximoDiaUtil(d, o.feriados);
    return { tipo: 'ajustar', motivo: 'dia', dia: alt, hora: hora && horaNoExpediente(hora) ? hora : horaPadrao(periodo) };
  }
  if (!hora) {
    // 30/11 13:30 (monitor, caso Margarina): "qualquer hora" HOJE à tarde virava "Pode ser hoje (30/11), às 10h?" — hora que já passou
    if (j.qualquer_hora === true) {
      const hp = horaPadrao(periodo);
      if (d === o.hoje && minDe(hp) <= o.agoraMin + 60) {
        const ph = primeiraHoraHoje(o.agoraMin);
        return ph ? { tipo: 'ajustar', motivo: 'hora', dia: d, hora: ph } : { tipo: 'ajustar', motivo: 'hora', dia: proximoDiaUtil(o.hoje, o.feriados), hora: hp };
      }
      return { tipo: 'ajustar', motivo: 'hora', dia: d, hora: hp };
    }
    // 02/12 16:37 (monitor, caso Ivana): "vocês vão entrar em contato hoje ainda?" às 16h37 → dia=hoje sem hora → "Combinado! E que horas fica
    // melhor hoje (02/12)?" (hoje já não dava mais) → "Sim" → a mesma pergunta → "Pode ser hoje, às 10h?" (hora passada) → nada marcado.
    // HOJE sem hora quando hoje não dá mais (1 h de folga) = o primeiro horário do próximo dia útil (10h/14h se disse o período), com a fala da janela
    // — a mesma saída de "agora" quando hoje não dá (caso Marilene).
    if (d === o.hoje && !primeiraHoraHoje(o.agoraMin)) return { tipo: 'ajustar', motivo: 'hora', dia: proximoDiaUtil(o.hoje, o.feriados), hora: periodo ? horaPadrao(periodo) : INI_HORA };
    return { tipo: 'pedir_hora', dia: d, periodo };
  }
  if (!horaNoExpediente(hora)) {
    const adj = minDe(hora) < INI_MIN ? INI_HORA : ULTIMA_HORA;
    // 02/12 08:00 (monitor, caso Dion): "achei que ia fazer agora" às 22h32 → hora fora do expediente HOJE → "Pode ser hoje (01/12), às 16h45?"
    // — hora que já passou. Ajuste de hoje que já passou = o primeiro horário que ainda dá hoje, ou o próximo dia útil.
    if (d === o.hoje && minDe(adj) <= o.agoraMin + 15) {
      const ph = primeiraHoraHoje(o.agoraMin);
      return { tipo: 'ajustar', motivo: 'hora', dia: ph ? d : proximoDiaUtil(o.hoje, o.feriados), hora: ph ?? adj };
    }
    return { tipo: 'ajustar', motivo: 'hora', dia: d, hora: adj };
  }
  if (d === o.hoje && minDe(hora) <= o.agoraMin + 15) return { tipo: 'ajustar', motivo: 'passou', dia: proximoDiaUtil(o.hoje, o.feriados), hora };
  return { tipo: 'marcar', dia: d, hora };
}

/** Antes de chamar o modelo depois da confirmação: a mensagem parece pedido de mudar o horário?
 *  30/11 (monitor, caso Sarita): "umas 11 horas" / "mais cedo" depois da ligação marcada também é pedido de mudar. */
/** 30/11 (monitor, casos Joanice e Jaqueline): a pergunta da ligação armada no repasse saía logo depois de o cliente RECUSAR ("não vou
 *  fazer", "agora no momento não") — recusa reconhecida (dados.recusou) ou "não" à proposta (dados.proposta_recusada). Com a recusa valendo, não pergunta. */
/** 30/11 (monitor, caso Osvaldo): "pode ser agora" / "agora mesmo" à pergunta da ligação. O modelo lia a hora de AGORA → "já passou" → amanhã →
 *  "o ideal é falar já hoje, que horas?" → "agora" de novo: a mesma pergunta 4 vezes. "Agora" = o primeiro horário que dá hoje (a regra pede
 *  1 h de folga), em quarto de hora. Recusa ("agora não") não conta. null = não pediu agora ou hoje não dá mais. */
const pediuAgora = (texto: string): boolean => {
  const t = String(texto ?? '').toLowerCase();
  // 08/12 11:08 (monitor, caso Ivone): "Já estou disponível posso falar com atendente" também é "agora" (antes: "E que horas fica melhor hoje?" de novo)
  const jaDisp = re('(^|[^\\p{L}])j[aá] (estou|to|t[oô]|posso|pode)( [^ ]+)? (dispon[ií]ve|falar|atender|ligar)').test(t) && !re('amanh|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo|\\d').test(t);
  return (re('(^|[^\\p{L}])agora' + FIM).test(t) || jaDisp) && !re('n[aã]o' + FIM).test(t) && !re('mensage|whats|escrev').test(t);
};
/** 07/12 09:40 (monitor, caso Deise): "Pode ser agora" / "Pode ligar" em DUAS mensagens seguidas — só a última era olhada, o "agora" se perdia e
 *  saía "E que horas fica melhor hoje?" de novo. A última mensagem sem dia/hora/forma e sem "não", com "agora" na anterior = vale a anterior. */
export function textoDoAgora(textos: string[], hoje: string): string {
  const ult = String(textos.slice(-1)[0] ?? ''), ant = String(textos.slice(-2, -1)[0] ?? '');
  if (!ant || pediuAgora(ult) || !pediuAgora(ant) || re('n[aã]o' + FIM).test(ult.toLowerCase())) return ult;
  const s = lerLigacaoSimples([ult], hoje);
  return s.forma || s.dia || s.hora || s.periodo ? ult : ant;
}
/** 07/12 10:40 (monitor, caso Deoclides): "entre 15 e 17" / "pode ser" em DUAS mensagens seguidas — o "pode ser" (sim sem hora) fazia a hora da
 *  mensagem anterior se perder e saía "E que horas fica melhor hoje?" pela 3ª vez. A última é só um sim e a anterior trouxe hora = vale a hora
 *  (e o dia, se disse) da anterior. null = não é o caso. PURO. */
export function horaDaAnterior(textos: string[], hoje: string): { hora: string; dia: string } | null {
  const ult = String(textos.slice(-1)[0] ?? ''), ant = String(textos.slice(-2, -1)[0] ?? '');
  if (!ant || !simSemHora(ult)) return null;
  const s = lerLigacaoSimples([ant], hoje);
  return s.hora && s.forma !== 'mensagem' ? { hora: String(s.hora), dia: String(s.dia ?? '') } : null;
}
/** 08/12 15:23 (monitor, caso Sérgio): "Pode ser agora 15:25" às 15h23 — a hora escrita (= agora) tirava o "agora" da conta e virava "Combinado!
 *  E que horas fica melhor hoje?" em loop (e depois "Esse horário já passou. Pode ser amanhã?"). Vale o "agora" quando pediu agora e a mensagem
 *  não traz hora, ou traz uma hora que é a de agora (até 15 min à frente). PURO. */
export function agoraVale(texto: string, hoje: string, agoraMin: number): boolean {
  if (!pediuAgora(texto)) return false;
  const h = String(lerLigacaoSimples([texto], hoje).hora ?? '');
  return !h || minDe(h) <= agoraMin + 15;
}
export function horaDoAgora(texto: string, o: { hoje: string; agoraMin: number; feriados: Set<string> }): string | null {
  if (!pediuAgora(texto) || !ehDiaUtil(o.hoje, o.feriados)) return null;
  return primeiraHoraHoje(o.agoraMin);
}
/** 02/12 16:07 (monitor, caso Marilene): "Pode ser agora" às 16h07 — hoje não dá mais (1 h de folga), horaDoAgora devolvia null e o modelo lia a
 *  hora de AGORA → "Esse horário já passou. Pode ser amanhã, quinta-feira (03/12), às 16h07?" ("já passou" para quem pediu agora, e a ligação
 *  ficou marcada às 16h07). Pediu agora e hoje não dá mais (ou não é dia útil) = o primeiro horário do próximo dia útil, com a fala da janela.
 *  null = não pediu agora, ou hoje ainda dá (aí vale horaDoAgora). */
export function agoraSemHoje(texto: string, o: { hoje: string; agoraMin: number; feriados: Set<string> }): { dia: string; hora: string } | null {
  if (!pediuAgora(texto)) return null;
  if (ehDiaUtil(o.hoje, o.feriados) && primeiraHoraHoje(o.agoraMin)) return null;
  return { dia: proximoDiaUtil(o.hoje, o.feriados), hora: INI_HORA };
}
/** O primeiro horário que ainda dá HOJE (1 h de folga, em quarto de hora, dentro da janela). null = hoje não dá mais. */
export function primeiraHoraHoje(agoraMin: number): string | null {
  const m = Math.max(INI_MIN, Math.ceil((agoraMin + 61) / 15) * 15);
  if (m > FIM_MIN) return null;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
/** 02/12 14:15 (monitor, caso Geni): "Pode ser hj" → a produção propôs "hoje às 10h15" (já passado) → "Pode" → o banco recusou ("horario invalido")
 *  e a pergunta fechava; o atendimento normal dizia "deixei avisado para o time" sem nada marcado e sem aviso. Horário de hoje (ou passado)
 *  recusado pelo banco = propõe UMA vez o primeiro horário que ainda dá hoje, ou o próximo dia útil na mesma hora. Dia futuro recusado = null
 *  (fica o caminho antigo: fecha a pergunta). */
export function reproporAposRecusa(dec: { dia: string; hora: string }, o: { hoje: string; agoraMin: number; feriados: Set<string> }): { dia: string; hora: string } | null {
  if (dec.dia > o.hoje) return null;
  const ph = ehDiaUtil(o.hoje, o.feriados) ? primeiraHoraHoje(o.agoraMin) : null;
  if (ph) return { dia: o.hoje, hora: ph };
  return { dia: proximoDiaUtil(o.hoje, o.feriados), hora: horaNoExpediente(dec.hora) ? dec.hora : INI_HORA };
}
/** 04/12 12:15 (monitor, caso Fladimir): "Que horas fica melhor hoje?" → "A hora que tu quiser" → o leitor não viu hora nem "qualquer hora"
 *  (decisão 'nada'), o modelo respondeu "já deixei avisado para o time" e NADA ficou marcado. Deixar a hora com a CAF ("a hora que tu/vocês
 *  quiser(em)", "vocês que sabem", "fica a critério de vocês", "qualquer horário pra mim", "quando puderem") = qualquer hora. PURO. */
export const RE_HORA_A_CRITERIO = /(?:(?:a|na|o|no)\s+)?(?:hora|hor[aá]rio)\s+que\s+(?:(?:tu|voc[eê]s?|vcs?|a senhora|o senhor|a moca|voces)\s+)?(?:quiser(?:em)?|puder(?:em)?|preferir(?:em)?|achar(?:em)? melhor|for melhor|der|escolher(?:em)?)|voc[eê]s?\s+(?:que\s+(?:sabem?|escolhem?|decidem?)|escolhem?|decidem?)|(?:fica\s+)?a\s+(?:seu|teu|vosso)\s+crit[eé]rio|a\s+crit[eé]rio\s+de\s+voc[eê]s|qualquer\s+(?:hora|hor[aá]rio)(?:\s+(?:pra|para)\s+mim)?|a\s+qualquer\s+hora|quando\s+(?:puder(?:em)?|der|for melhor|voc[eê]s?\s+(?:puderem|quiserem))|no\s+hor[aá]rio\s+de\s+voc[eê]s|o\s+que\s+for\s+melhor\s+(?:pra|para)\s+(?:voc[eê]s?|vcs?|ti)/iu;
export const horaACriterio = (texto: string): boolean => RE_HORA_A_CRITERIO.test(String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
/** 01/12 (monitor, caso João Pedro): a mensagem é só um "sim" / "pode ser" / "tanto faz", sem hora nem recusa. */
export const simSemHora = (texto: string): boolean =>
  /^\s*(sim|s|pode|pode sim|pode ser|sim,? pode( ser| sim)?|sim,? claro|ok|okay|t[aá] bom|t[aá]|claro|beleza|combinado|tanto faz|qualquer hora|qualquer hor[aá]rio|quando quiser(em)?|(?:sim,? )?pode (?:me )?ligar(?: se (?:voc[eê]s? )?quiser(?:em)?)?)\s*[!.,👍🙏😊]*\s*$/iu
    .test(String(texto ?? ''))
  // 04/12 12:15 (caso Fladimir): "A hora que tu quiser" / "vocês que sabem" — curto, sem hora, sem recusa e sem outro dia
  || (String(texto ?? '').length <= 60 && horaACriterio(texto) && !/\d/.test(String(texto ?? ''))
    && !/\b(nao|amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo)\b/i.test(String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')));
/** 01/12 14:07 (monitor, caso Cátia): "Eu vou deixar tá não vou querer mais" à pergunta da ligação foi lido como forma=mensagem →
 *  "Combinado! Então a nossa equipe fala com você por mensagem". Desistência do ATENDIMENTO (sem falar de ligação/mensagem) não é escolha
 *  de forma: a pergunta da ligação fecha e o atendimento normal responde. */
export const desisteNaLigacao = (texto: string): boolean => {
  const t = String(texto ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (/\blig|telefon|mensage|whats|escrit|conversa por aqui/.test(t)) return false;
  // 02/12 12:10 (monitor, caso Antônio Carlos): "Não obrigado vamos deixar pra lá esquece muita coisa pra uma simulação" não casava
  // ("vamos deixar", "deixar pra la", "esquece") → o repasse armou a pergunta da ligação para quem acabou de desistir
  return /\b(nao (vou )?quer(o|er) mais|desist\w*|nao (tenho|tenho mais) interesse|sem interesse|perdi o interesse|(vou|vamos) deixar( pra la| quieto| assim| de lado)?\b|deixar? (pra la|quieto|assim|de lado)|esquece( isso| tudo)?\b|nao vou (mais )?(fazer|seguir|continuar)|nao quero (fazer|seguir|continuar))/.test(t);
};
export const ligacaoPuladaPorRecusa =(d: Record<string, unknown>): boolean => d.recusou === true || d.proposta_recusada === true;

// (monitor 01/12, Lisete) tinha combinado "por mensagem" e escreveu "Pode me ligar 9h30": não casava ("9h30" sem \b depois do h e
// "pode me ligar" fora da lista) → a Iris disse "Combinado, já deixei avisado" e a ligação não foi marcada.
// 02/12 13:10 (monitor, caso Eronita): ligação marcada 14h; "Vai ter que ser a 16 horas surgiu um imprevisto" não casava ("ter que ser",
// "a 16 horas" com "a" no singular, "imprevisto") → o modelo disse "já avisei a equipe sobre o novo horário" e a agenda ficou 14h.
// 07/12 09:40 (monitor, caso Cleomar): tinha combinado "por mensagem" e escreveu "Pode ser terça feira de manhã? As,9h15!!" — a vírgula entre
// "as" e a hora não casava → "Deixei tudo registrado com o time pra entrarem em contato por mensagem" e a ligação não foi marcada.
export const pedeMudarHorario = (textos: string[]): boolean => /\b(mudar|trocar|remarcar|desmarcar|adiar|imprevisto|outro (hor[aá]rio|dia)|n[aã]o vou (poder|conseguir)|n[aã]o (posso|consigo) (nesse|neste|nesse dia|amanh|segunda|ter[cç]a|quarta|quinta|sexta|[aà]s?)|mais (cedo|tarde)|(pode|podem) (me )?ligar|(te[mr] que ser|s[oó] (posso|consigo|d[aá]|vai dar|pode ser)|umas|por volta d[ae]s?|l[aá] pelas|[aà]s?|pode ser|prefiro|melhor)[ ,]{0,2}([aà]s )?\d{1,2} ?(h(\d\d)?\b|hs\b|horas?\b|:\d\d))/i
  .test((textos ?? []).join(' '));

/** Linha da Iris "terminou" para a pergunta: qual assunto (portabilidade × revisão de juros). */
export const assuntoDaLigacao = (dados: Record<string, unknown>): 'portabilidade' | 'revisao' =>
  dados.revisao_conv === 'aceita' && dados.aceite_proposta !== 'sim' ? 'revisao' : 'portabilidade';

const FIM = '(?![\\p{L}\\d])';
const re = (x: string) => new RegExp(x, 'u');
const DIAS_NOME: Array<[RegExp, number]> = [[re('segunda' + FIM), 1], [re('ter[cç]a' + FIM), 2], [re('quarta' + FIM), 3], [re('quinta' + FIM), 4], [re('sexta' + FIM), 5], [re('s[aá]bado' + FIM), 6], [re('domingo' + FIM), 0]];
function diaDe(t: string, hoje: string): string {
  if (re('amanh[aã]' + FIM).test(t)) return somaDias(hoje, 1);
  // 04/12 15:20 (monitor, caso Vera Lucia): "Hj não posso..." — a abreviação não era lida como "hoje"
  if (re('(^|\\s)(hoje|hj)' + FIM).test(t)) return hoje;
  for (const [r, w] of DIAS_NOME) if (r.test(t)) { let d = somaDias(hoje, 1); for (let i = 0; i < 7 && diaDaSemana(d) !== w; i++) d = somaDias(d, 1); return d; }
  const mDia = t.match(/(?:^|\s)dia (\d{1,2})(?!\d)/);
  if (mDia) { const n = Number(mDia[1]); let d = hoje; for (let i = 0; i < 40 && Number(d.slice(8, 10)) !== n; i++) d = somaDias(d, 1); if (Number(d.slice(8, 10)) === n) return d; }
  return '';
}
/** 01/12 16:09 (monitor, caso Valquíria): "Sou de alvorada, amanhã não posso, vou ver direitinho e te aviso pra marcar" → o modelo leu
 *  dia=amanhã → "Combinado! E que horas fica melhor amanhã?". O dia NEGADO ("amanhã não posso", "não consigo hoje") não é o dia escolhido. */
export function diaNegado(textos: string[], hoje: string): string {
  // 04/12 09:48 (monitor, caso Doralina): "Hoje não conseguimos" não casava (só "consigo") → o modelo leu o próximo dia e o fluxo ANTECIPOU pra hoje
  // ("o ideal é já hoje. Que horas?") logo depois de ela dizer que hoje não dá. Plural e outras conjugações da negativa.
  const NEG = 'n[aã]o (posso|podemos|poderei|poderemos|consigo|conseguimos|conseguirei|conseguiremos|d[aá]|vai dar|vou poder|vamos poder|vou conseguir|vamos conseguir|tenho como|temos como|tem como)';
  const DIA = '(amanh[aã]|hoje|hj|segunda|ter[cç]a|quarta|quinta|sexta)';   // 04/12 15:20 (Vera Lucia): "Hj não posso"
  for (const x of [...(textos ?? [])].reverse()) {
    // 06/12 11:40 (monitor, caso Gessi): "Amanhã  não  da" (dois espaços) não casava → "o ideal é já amanhã. Pode ser às 16h?" logo depois de ela negar amanhã.
    const t = String(x ?? '').toLowerCase().replace(/\s+/g, ' ');
    const m = t.match(re(`${DIA}(-feira)?,?\\s*(eu\\s*)?${NEG}`)) ?? t.match(re(`${NEG}\\s*(ir\\s*)?((pra|para|na|no)\\s*)?${DIA}`));
    if (m) return diaDe(m[0], hoje);
  }
  return '';
}
/** 04/12 10:57 (monitor, caso Ana da Silva, visita): "Posso ir no escritório / Só na quinta / Depois das 16" → o fluxo ANTECIPOU pra hoje ("o ideal é já
 *  hoje. Pode ser às 16h?"). "Só/somente/apenas <dia>" (ou "<dia> só") é RESTRIÇÃO: a pessoa não consegue outro dia — vale o dia dela (regra do dono),
 *  sem a antecipação pro dia mais próximo. Devolve o dia restringido ('' se não houve). PURO. */
export function diaRestringido(textos: string[], hoje: string): string {
  const SO = '(s[oó]|somente|apenas|unicamente)';
  const DIA = '(amanh[aã]|hoje|hj|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|dia \\d{1,2})';
  for (const x of [...(textos ?? [])].reverse()) {
    const t = String(x ?? '').toLowerCase();
    const m = t.match(re(`(^|\\s)${SO}\\s+((consigo|posso|d[aá]|pode ser|pode|vou poder|tenho|tem|seria|ser)\\s+)?((ir|vir)\\s+)?((na|no|de|em|a|pra|para)\\s+)?${DIA}${FIM}`))
      ?? t.match(re(`(^|\\s)${DIA}(-feira)?\\s+${SO}${FIM}`));
    if (m) return diaDe(m[0], hoje);
  }
  return '';
}
/** A leitura cujo dia é o que o cliente disse que NÃO pode (na pergunta aberta ou na da hora) não escolheu nada: o atendimento normal responde. */
export function semDiaNegado(j: Record<string, unknown> | null, textos: string[], hoje: string, estado: string): Record<string, unknown> | null {
  if (!j || (estado !== 'perguntou' && estado !== 'pedir_hora')) return j;
  const neg = diaNegado(textos, hoje);
  return neg && String(j.dia ?? '') === neg ? { ...j, dia: '', hora: '', sobre_a_ligacao: false } : j;
}
function horaDe(t: string): string {
  const tarde = re('(da|de) tarde' + FIM).test(t) || re('(da|de) noite' + FIM).test(t);
  // 05/12 11:10 (monitor, caso Lucia Beatriz): "Pode ser antes da 10hs" não era hora → "que horas fica melhor na segunda?" 3 vezes.
  // "antes da(s) N" = uma hora antes (N-1h; abaixo do expediente o fluxo ajusta para o primeiro horário, 9h15)
  const antes = t.match(/(?:^|\s)antes\s+d[aoe]s?\s*(\d{1,2})(?:\s*(?:h|hs|horas?))?(?![\p{L}\d])/u);
  if (antes) {
    let h = Number(antes[1]) - 1;
    if (tarde && h >= 0 && h <= 6) h += 12;
    return h >= 0 && h <= 23 ? `${String(h).padStart(2, '0')}:00` : '';
  }
  // 07/12 10:40 (monitor, caso Deoclides): "entre 15 e 17" à pergunta da hora não era lido (faixa sem "h"/"às") → a mesma pergunta de novo.
  // Faixa "entre N e M" = o começo da faixa.
  const m = t.match(/(?:^|\s)entre\s+(?:[àa]s?\s*)?(\d{1,2})(?:\s*(?:h|:)\s*(\d{2}))?(?:\s*(?:hs|h|horas?))?\s+e\s+(?:[àa]s?\s*)?\d{1,2}(?!\d)/u)
    ?? t.match(/(\d{1,2})\s*(?:h|:|\s)\s*(\d{2})(?!\d)/)                                   // 17 30 · 17:30 · 17h30
    ?? t.match(/(?:^|\s)(?:[àa]s?|pelas?)\s*(\d{1,2})(?!\d)/u)                                   // às 13 · as 9
    ?? t.match(/(\d{1,2})\s*(?:hs|h|horas?)(?![\p{L}])/u)                                          // 13h · 13 horas
    ?? t.match(/(\d{1,2})\s*(?:da|de)\s*(?:tarde|manh[aã]|noite)/u);                            // 2 da tarde
  if (!m) return '';
  let h = Number(m[1]); const mm = Number(m[2] ?? 0);
  if (tarde && h >= 1 && h <= 7) h += 12;
  // 08/12 13:06 (monitor, caso Ivonir): "2 horas pode ser" virava 02:00 → "Que horas fica melhor hoje?" de novo. Na hora da ligação (9h15–17h),
  // 1 a 5 sem "da manhã" (e sem "daqui/em N horas") = da tarde.
  else if (h >= 1 && h <= 5 && !re('manh[aã]|madrugada').test(t) && !re('(daqui|dentro de|em|mais)( a| uns?| umas?)? ' + m[1]).test(t)) h += 12;
  return h <= 23 && mm <= 59 ? `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}` : '';
}
/** 29/11: a leitura SEM o modelo (o modelo falhou): "terça às 17 30", "amanhã 10h", "segunda de tarde", "por mensagem". Várias mensagens:
 *  vale a ÚLTIMA que trouxe dia/hora (o cliente corrigiu). Mesmo formato do SCHEMA_LIGACAO; sem sinal claro, sobre_a_ligacao=false. */
export function lerLigacaoSimples(textos: string[], hoje: string): Record<string, unknown> {
  const lista = (textos ?? []).map((x) => String(x ?? '').toLowerCase());
  let dia = '', hora = '';
  for (let i = lista.length - 1; i >= 0 && !hora; i--) { const h = horaDe(lista[i]); if (h) { hora = h; dia = diaDe(lista[i], hoje); } }
  for (let i = lista.length - 1; i >= 0 && !dia; i--) dia = diaDe(lista[i], hoje);
  const t = lista.join(' ');
  const periodo = hora ? '' : re('(de|pela|na|da) manh[aã]' + FIM).test(t) ? 'manha' : re('(de|pela|na|da) tarde' + FIM).test(t) ? 'tarde' : '';
  const mensagem = re('mensage(m|ns)' + FIM).test(t) || re('(^|\\s)whats' ).test(t) || re('n[aã]o (quero|precisa) (de )?liga').test(t);
  const forma = mensagem ? 'mensagem' : (dia || hora || periodo) ? 'ligacao' : '';
  const qualquer = re('qualquer hor[aá]rio|qualquer hora|tanto faz|quando quiserem').test(t) || horaACriterio(t);   // 04/12 12:15 (Fladimir): "a hora que tu quiser"
  return { forma: forma || (qualquer ? 'ligacao' : ''), dia, hora, periodo, qualquer_hora: qualquer, aceitou_sugestao: false,
    sobre_a_ligacao: !!(forma || dia || hora || periodo || qualquer) };
}

// ---------------- O DIA MAIS PRÓXIMO (dono 29/11: "tenta marcar sempre pro dia mais próximo… tudo pra segunda-feira, pra agilizar… se a pessoa
// não consegue… pergunta: então podemos fazer por mensagem? Aí eu mando o atendente explicar") ----------------
/** O dia mais próximo para a ligação: hoje (dia útil, antes das 16h) ou o próximo dia útil. */
export function diaMaisProximo(hoje: string, agoraMin: number, feriados: Set<string>): string {
  return ehDiaUtil(hoje, feriados) && agoraMin < FIM_MIN - 75 ? hoje : proximoDiaUtil(hoje, feriados);
}
export interface Pedido { dia: string; hora: string | null }
export type DecisaoFluxo = DecisaoLigacao
  | { tipo: 'antecipar'; dia: string; hora: string | null; pedido: Pedido }
  | { tipo: 'oferecer_msg'; pedido: Pedido | null };

/** A decisão com a regra do dia mais próximo. `estado` = ligacao.estado; `sugestao` = o que a Iris propôs; `pedido` = o que o cliente pediu antes;
 *  `insistiu` = ele já recusou a mensagem e quer a ligação no dia dele (então vale o dia dele). */
export interface OpcoesFluxo { estado: string; hoje: string; agoraMin: number; feriados: Set<string>;
  sugestao: Sugestao | { dia: string; hora: string | null } | null; pedido: Pedido | null; insistiu: boolean; simSemHora?: boolean; diaEscolhido?: string | null;
  /** o período que o cliente já tinha dito ("de tarde eu vou") quando a hora foi pedida — vale se ele não disser outro */
  periodoEscolhido?: string | null }
/** 04/12 15:20 (monitor, caso Vera Lucia, visita): "Combinado! E que horas fica melhor na segunda-feira (07/12)?" → "Não consigo te dizer certinho /
 *  Tenho outros compromissos" → a MESMA pergunta de novo (o modelo marcou recusou=true e a regra do Maicon só valia sem a recusa). A hora JÁ foi
 *  perguntada desse dia: pedir a hora do MESMO dia outra vez nunca sai — propõe um horário concreto (10h/14h do período que ele disse, ou o
 *  primeiro que ainda dá hoje), como no caso Maicon. Outro dia sem hora segue pedindo a hora (uma vez) desse dia. */
export function decidirFluxo(j: Record<string, unknown> | null | undefined, o: OpcoesFluxo): DecisaoFluxo {
  const dec = decidirFluxoBase(j, o);
  if (o.estado === 'pedir_hora' && dec.tipo === 'pedir_hora' && o.diaEscolhido && dec.dia === o.diaEscolhido) {
    const per = j?.periodo === 'manha' || j?.periodo === 'tarde' ? j.periodo as string : (dec.periodo ?? o.periodoEscolhido ?? null);
    const hp = horaPadrao(per);
    if (dec.dia !== o.hoje || minDe(hp) > o.agoraMin + 60) return { tipo: 'ajustar', motivo: 'hora', dia: dec.dia, hora: hp };
    const ph = primeiraHoraHoje(o.agoraMin);
    return ph ? { tipo: 'ajustar', motivo: 'hora', dia: dec.dia, hora: ph } : { tipo: 'ajustar', motivo: 'hora', dia: proximoDiaUtil(o.hoje, o.feriados), hora: hp };
  }
  return dec;
}
function decidirFluxoBase(j: Record<string, unknown> | null | undefined, o: OpcoesFluxo): DecisaoFluxo {
  const perto = diaMaisProximo(o.hoje, o.agoraMin, o.feriados);
  const horaOk = (dia: string, h: string | null) => !!h && horaNoExpediente(h) && !(dia === o.hoje && minDe(h) <= o.agoraMin + 60);
  // 01/12 13:22–13:37 (monitor, caso João Pedro): "Que horas fica melhor hoje? Pode ser entre 9h15 e 17h." → "Sim" / "Sim pode ser" →
  // a MESMA pergunta 5 vezes (sem hora, o fluxo só sabia pedir a hora de novo). Sim sem hora a essa pergunta = qualquer hora: propõe o
  // primeiro horário que dá (a mesma fala de "qualquer hora", caso Margarina 30/11).
  if (o.simSemHora && j && !normalizarHora(j.hora) && (o.estado === 'pedir_hora' || (o.estado === 'antecipar' && o.sugestao && !o.sugestao.hora))) {
    const dj = o.estado === 'antecipar' && o.sugestao ? o.sugestao.dia : RE_DIA.test(String(j.dia ?? '')) ? String(j.dia) : '';
    const dia = dj && dj >= o.hoje && ehDiaUtil(dj, o.feriados) ? dj : perto;
    if (dia !== o.hoje) return { tipo: 'ajustar', motivo: 'hora', dia, hora: horaPadrao(j.periodo as string) };
    const ph = primeiraHoraHoje(o.agoraMin);
    return ph ? { tipo: 'ajustar', motivo: 'hora', dia, hora: ph } : { tipo: 'ajustar', motivo: 'hora', dia: proximoDiaUtil(o.hoje, o.feriados), hora: horaPadrao(j.periodo as string) };
  }
  if (!j || j.sobre_a_ligacao !== true) return { tipo: 'nada' };
  if (String(j.forma ?? '') === 'mensagem' && o.estado !== 'oferecer_msg') return decidirLigacao(j, { ...o, sugestao: null });
  if (o.estado === 'oferecer_msg') {
    if (j.aceitou_sugestao === true || String(j.forma ?? '') === 'mensagem') return { tipo: 'mensagem' };
    if (j.recusou === true || String(j.forma ?? '') === 'ligacao' || j.dia || j.hora) {
      const p = o.pedido;
      const dia = RE_DIA.test(String(j.dia ?? '')) ? String(j.dia) : p?.dia ?? '';
      const hora = normalizarHora(j.hora) ?? p?.hora ?? null;
      if (dia && hora) return decidirLigacao({ ...j, forma: 'ligacao', dia, hora, sobre_a_ligacao: true, aceitou_sugestao: false }, { ...o, sugestao: null });
      if (dia) return { tipo: 'pedir_hora', dia, periodo: null };
    }
    return { tipo: 'nada' };
  }
  // 02/12 12:38 (monitor, caso Maicon, visita ao escritório): "Combinado! E que horas fica melhor amanhã, quinta-feira (03/12)?" → "De manhã" /
  // "Pela manhã" / "Não sei" → a MESMA pergunta 4 vezes (sem hora, o fluxo só sabia pedir a hora de novo). A hora JÁ foi perguntada: resposta
  // sem hora (e sem outro dia) = propõe um horário concreto — 10h de manhã, 14h à tarde (o período que ele disse) ou o primeiro que ainda dá
  // hoje (a mesma fala de "qualquer hora", caso Margarina 30/11). Outro dia sem hora segue pedindo a hora (uma vez) desse dia.
  if (o.estado === 'pedir_hora' && j.recusou !== true && !normalizarHora(j.hora)) {
    const dj = RE_DIA.test(String(j.dia ?? '')) ? String(j.dia) : '';
    const de = o.diaEscolhido && RE_DIA.test(o.diaEscolhido) ? o.diaEscolhido : '';
    if (!dj || !de || dj === de) {
      const util = (d: string) => !!d && d >= o.hoje && ehDiaUtil(d, o.feriados);
      const dia = util(dj) ? dj : util(de) ? de : perto;
      const hp = horaPadrao(j.periodo as string);
      if (dia !== o.hoje || minDe(hp) > o.agoraMin + 60) return { tipo: 'ajustar', motivo: 'hora', dia, hora: hp };
      const ph = primeiraHoraHoje(o.agoraMin);
      return ph ? { tipo: 'ajustar', motivo: 'hora', dia, hora: ph } : { tipo: 'ajustar', motivo: 'hora', dia: proximoDiaUtil(o.hoje, o.feriados), hora: hp };
    }
  }
  // 01/12 (monitor, caso Milton): sugestão de um dia que já passou não vale ("o dia todo" de hoje virava "outro dia" → oferecer mensagem)
  if (o.estado === 'antecipar' && o.sugestao && o.sugestao.dia >= o.hoje) {
    const sd = o.sugestao.dia;
    if (j.recusou === true) return { tipo: 'oferecer_msg', pedido: o.pedido };
    const h = normalizarHora(j.hora);
    const dj = RE_DIA.test(String(j.dia ?? '')) ? String(j.dia) : '';
    if (dj && dj !== sd) return { tipo: 'oferecer_msg', pedido: { dia: dj, hora: h ?? o.pedido?.hora ?? null } };
    const hora = h ?? (j.aceitou_sugestao === true ? o.sugestao.hora : null);
    // 02/12 14:15 (monitor, simulação do caso Geni): a Iris propôs "hoje às 14h45" (1 h de folga) e o "Pode" chegou 2 min depois — a hora já
    // não passava na folga de 1 h → "o ideal é falar já hoje. Pode ser às 15h?" de novo. Aceitou a hora que a Iris propôs = marca; vale só a
    // folga do banco (15 min), como no estado 'ajustar'.
    if (!h && j.aceitou_sugestao === true && hora && horaNoExpediente(hora) && !(sd === o.hoje && minDe(hora) <= o.agoraMin + 15)) return { tipo: 'marcar', dia: sd, hora };
    // 02/12 (monitor, caso Maicon): "o ideal é já hoje. Que horas fica melhor?" → "de manhã" / "de tarde" sem hora → propõe 10h/14h, ou o primeiro
    // horário que ainda dá hoje, em vez de ficar sem resposta pronta
    if (!hora && (j.periodo === 'manha' || j.periodo === 'tarde')) {
      const hp = horaPadrao(j.periodo);
      if (horaOk(sd, hp)) return { tipo: 'ajustar', motivo: 'hora', dia: sd, hora: hp };
      const ph = sd === o.hoje ? primeiraHoraHoje(o.agoraMin) : null;
      if (ph) return { tipo: 'ajustar', motivo: 'hora', dia: sd, hora: ph };
    }
    if (hora && horaOk(sd, hora)) return { tipo: 'marcar', dia: sd, hora };
    if (hora && !horaNoExpediente(hora)) {
      const adj = minDe(hora) < INI_MIN ? INI_HORA : ULTIMA_HORA;
      // 02/12 (monitor, caso Dion): ajuste de HOJE que já passou → o primeiro horário que ainda dá hoje, ou o próximo dia útil
      if (sd === o.hoje && minDe(adj) <= o.agoraMin + 15) {
        const ph = primeiraHoraHoje(o.agoraMin);
        return { tipo: 'ajustar', motivo: 'hora', dia: ph ? sd : proximoDiaUtil(o.hoje, o.feriados), hora: ph ?? adj };
      }
      return { tipo: 'ajustar', motivo: 'hora', dia: sd, hora: adj };
    }
    // 30/11 (monitor, caso Nair): pediu uma hora de HOJE que já passou → propõe o primeiro horário que ainda dá (antes caía no atendimento normal)
    if (hora && sd === o.hoje) { const ph = primeiraHoraHoje(o.agoraMin); if (ph) return { tipo: 'antecipar', dia: sd, hora: ph, pedido: o.pedido ?? { dia: sd, hora } }; }
    if (j.aceitou_sugestao === true) return { tipo: 'pedir_hora', dia: sd, periodo: null };
    return { tipo: 'nada' };
  }
  const dec = decidirLigacao(j, { hoje: o.hoje, agoraMin: o.agoraMin, feriados: o.feriados, sugestao: (o.sugestao && o.sugestao.hora ? o.sugestao as Sugestao : null) });
  if (o.insistiu) return dec;
  if ((dec.tipo === 'marcar' || dec.tipo === 'ajustar' || dec.tipo === 'pedir_hora') && dec.dia > perto) {
    const hora = dec.tipo === 'pedir_hora' ? null : dec.hora;
    // 30/11 13:17 (monitor, caso Nair: "hoje as 13 horas" às 13:16 → "o ideal é falar já hoje. Que horas?" → "vc só repete o que eu falo"):
    // a hora de HOJE que já passou vira o primeiro horário que ainda dá hoje, em vez de perguntar a hora de novo
    const horaAnt = hora && horaOk(perto, hora) ? hora
      : hora && perto === o.hoje && horaNoExpediente(hora) ? primeiraHoraHoje(o.agoraMin)
      // 30/11 14:01 (monitor, caso Milton: "daria pra ser amanhã" → "o ideal é falar já hoje. Pode ser entre 9h15 e 17h." às 14h):
      // sem hora e o dia já andou → propõe o primeiro horário que ainda dá hoje, em vez da faixa do dia inteiro
      : !hora && perto === o.hoje && o.agoraMin + 61 > INI_MIN ? primeiraHoraHoje(o.agoraMin) : null;
    return { tipo: 'antecipar', dia: perto, hora: horaAnt, pedido: { dia: dec.dia, hora } };
  }
  return dec;
}
/** 07/12 09h (monitor, caso Dilceu): a atendente dele só liga à tarde e a antecipação SEM hora oferecia "entre 9h15 e 17h" — pediu 9h30 e ficou 14h15.
 *  A faixa segue a janela do atendente (as mesmas faixas já aprovadas do textoPedeHora). */
export function textoAntecipar(o: { dia: string; hora: string | null; hoje: string; periodo?: 'manha' | 'tarde' | null }): string {
  const quando = o.dia === o.hoje || o.dia === somaDias(o.hoje, 1) ? `já ${diaFalado(o.dia, o.hoje)}` : `já ${diaFalado(o.dia, o.hoje, true)}`;
  const faixa = o.periodo === 'manha' ? 'entre 9h15 e 12h' : o.periodo === 'tarde' ? 'entre 13h e 17h' : 'entre 9h15 e 17h';
  return `Pra agilizar o seu caso, o ideal é a gente falar ${quando}. `
    + (o.hora ? `Pode ser às ${horaFalada(o.hora)}?` : `Que horas fica melhor? Pode ser ${faixa}.`);
}
export function textoOferecerMensagem(o: { primeiroNome: string; genero: Genero }): string {
  const v = vocativo(o.primeiroNome, o.genero);
  return `Sem problema${v ? `, ${v}` : ''}! Então podemos fazer por mensagem? Aí um dos nossos atendentes te explica tudo por aqui, com calma.`;
}

/** 29/11 (monitor, casos Raquel/Paulo/Maríli: a Iris propôs "às 10h?", o cliente aceitou e o banco marcou 10h45 "horário livre mais próximo"):
 *  a hora que a Iris PROPÕE já sai livre na agenda do atendente — o mesmo passo do banco (15 min para frente, dentro da janela dele).
 *  `ocupadas` = [início, fim) em minutos do dia; sem horário livre no dia → null (fica a hora original; o banco resolve na hora de marcar). */
export function proximaHoraLivre(hora: string, ocupadas: Array<[number, number]>, jIni = INI_MIN, jFim = FIM_MIN): string | null {
  let m = Math.max(minDe(hora), jIni);
  for (let i = 0; i < 80 && m <= jFim; i++, m += 15) {
    if (!ocupadas.some(([a, b]) => a < m + 15 && b > m)) return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }
  return null;
}

/** 29/11 18h30 (monitor, caso Maria Hilária): a ligação ficou marcada para segunda 14h15 e, no turno seguinte (handoff fora do
 *  expediente), a nota de horário fez a Iris dizer "na segunda-feira, a partir das 9 horas, o nosso time entra em contato".
 *  Com ligação CONFIRMADA e ainda por vir, o "quando" do contato é o horário marcado — esta nota substitui a de horário. */
export function notaLigacaoMarcada(ligacao: unknown, agoraMs: number): string {
  const l = (ligacao ?? null) as { estado?: string; forma?: string; inicio?: string | null } | null;
  const sit = ligacaoRepasseSituacao(l, agoraMs);
  if (!sit) return '';
  const m = diaHoraSP(String(l!.inicio));
  const quando = `${diaFalado(m.dia, agoraSP(agoraMs).dia)}, às ${horaFalada(m.hora)}`;
  // 04/12 13:40 (monitor, caso Maríli): a ligação ficou marcada para hoje 13h, ninguém ligou e ela cobrou 13:10 e 13:16 — sem esta nota o modelo
  // dizia "já estou analisando o seu caso e sigo com o seu atendimento agora mesmo" (falso: quem atende é a equipe) e "vão te ligar agora mesmo".
  if (sit === 'passou') {
    return `\n\nLIGAÇÃO MARCADA NÃO ACONTECEU: a equipe ia ligar para a pessoa ${quando} e o horário já passou — ela está escrevendo porque ninguém ligou. Peça desculpa pela falha e diga só que já avisou a equipe para ligar. NÃO diga que VOCÊ está analisando, cuidando ou seguindo com o caso (quem atende é a equipe), NÃO marque nem prometa outro dia ou hora, NÃO diga "agora mesmo" nem "em instantes".`;
  }
  return `\n\nLIGAÇÃO JÁ MARCADA: a equipe vai ligar para a pessoa ${quando}. Se falar de quando a equipe entra em contato, diga ESSE dia e horário — NUNCA outro horário (nada de "a partir das 9h").`;
}

/** 04/12 13:40 (monitor, caso Maríli): a ligação marcada pelo REPASSE (dados.ligacao confirmada, forma 'ligacao') — 'futura' enquanto o horário não
 *  chegou; 'passou' nos 3 dias depois dele (a cobrança do cliente vem aí); fora disso (mensagem, outro estado, muito velha) null. PURO. */
export function ligacaoRepasseSituacao(ligacao: unknown, agoraMs: number): 'futura' | 'passou' | null {
  const l = (ligacao ?? null) as { estado?: string; forma?: string; inicio?: string | null } | null;
  if (l?.estado !== 'confirmado' || l.forma !== 'ligacao' || !l.inicio) return null;
  const ms = Date.parse(l.inicio);
  if (!Number.isFinite(ms)) return null;
  if (ms > agoraMs) return 'futura';
  return agoraMs - ms <= 3 * 24 * 3_600_000 ? 'passou' : null;
}
