// VISITA AO ESCRITÓRIO (dono 29/11, caso Ritinha "Oi vc tem loja física onde"): "Sempre que a pessoa perguntar de loja física, já passa o endereço
// que tu tem. Pergunta se a pessoa gostaria de marcar um horário para essa semana. Sempre tentando marcar o dia mais próximo possível." O dia e a hora
// são lidos com o mesmo leitor da ligação (iris_ligacao.ts); marcar = presencial na tela Presenciais (iris_visita_marcar). PURO.
import { diaFalado, horaFalada, somaDias, vocativo, diaMaisProximo, JANELA_TXT, type Genero } from './iris_ligacao.ts';

export const ENDERECO_CAF = 'Rua Uruguai, 287, sala 32 – Centro Histórico, Porto Alegre/RS';

/** O cliente perguntou da loja física / escritório / endereço / atendimento presencial. */
export function perguntaEndereco(textos: string[]): boolean {
  const t = (textos ?? []).join(' ').toLowerCase();
  return /loja\s*f[ií]sica|escrit[oó]rio\s*(f[ií]sico|de voc|a[ií]|onde)|onde\s*(fica|ficam|é|e)\s*(o\s*)?(escrit[oó]rio|a\s*loja|voc[eê]s|a\s*empresa|a\s*caf)|qual\s*(o|é o|e o)?\s*endere[cç]o|endere[cç]o\s*(de voc|da caf|do escrit)|atendimento\s*(presencial|pessoal)|presencialmente|atend\w*\s*pessoalmente|(conversar|falar|resolver|fazer|tratar)\s*(isso\s*)?pessoalmente|ir\s*(a[ií]|at[eé]\s*a[ií]|at[eé]\s*voc|pessoalmente|no escrit|na loja)|posso\s*ir\b|tem\s*(um\s*)?(escrit[oó]rio|loja|sede|ag[eê]ncia)/.test(t);
}

const quando = (dia: string, hoje: string) => (dia === hoje || dia === somaDias(hoje, 1) ? diaFalado(dia, hoje) : diaFalado(dia, hoje, true));

export function textoVisitaEndereco(o: { primeiroNome: string; genero: Genero; hoje: string; agoraMin: number; feriados: Set<string> }): string {
  const v = vocativo(o.primeiroNome, o.genero);
  const d = diaMaisProximo(o.hoje, o.agoraMin, o.feriados);
  return `Temos sim${v ? `, ${v}` : ''}! O nosso escritório fica na ${ENDERECO_CAF}. O atendimento lá é com horário marcado, pra equipe te receber com toda a atenção.\n\n`
    + `Gostaria de marcar um horário pra vir essa semana? Pode ser já ${quando(d, o.hoje)}. É só me dizer o horário que fica melhor.`;
}
export function textoVisitaConfirmada(o: { primeiroNome: string; genero: Genero; dia: string; hora: string; hoje: string }): string {
  const v = vocativo(o.primeiroNome, o.genero);
  return `Combinado${v ? `, ${v}` : ''}! Ficou marcado o seu atendimento no escritório ${quando(o.dia, o.hoje)}, às ${horaFalada(o.hora)}. `
    + `O endereço é ${ENDERECO_CAF}.\n\nNo dia, traga a sua identidade e um comprovante de residência atualizado. Se precisar mudar, é só me avisar por aqui.`;   // 02/12 (dono): o que trazer
}
export function textoVisitaAntecipar(o: { dia: string; hora: string | null; hoje: string }): string {
  return `Pra agilizar o seu caso, o ideal é já ${quando(o.dia, o.hoje)}. ` + (o.hora ? `Pode ser às ${horaFalada(o.hora)}?` : 'Que horas fica melhor pra você?');
}
export function textoVisitaPedeHora(o: { dia: string; hoje: string }): string {
  return `Combinado! E que horas fica melhor ${quando(o.dia, o.hoje)}?`;
}
export function textoVisitaNao(o: { primeiroNome: string; genero: Genero }): string {
  const v = vocativo(o.primeiroNome, o.genero);
  return `Sem problema${v ? `, ${v}` : ''}! A gente faz tudo por aqui mesmo, pelo WhatsApp, sem precisar sair de casa.`;
}
export function textoVisitaAjusta(o: { dia: string; hora: string; hoje: string }): string {
  return `O escritório atende de segunda a sexta, ${JANELA_TXT}. Pode ser ${quando(o.dia, o.hoje)}, às ${horaFalada(o.hora)}?`;
}
/** 03/12 14:00 (monitor, caso Daiane, DDD 51): "Não consigo ir" / "Da pra ser por telefone?" / "Pode ser agora?" à pergunta da VISITA →
 *  o leitor (o mesmo da ligação) lia "telefone" como forma=ligação e "agora" como hora → "que horas fica melhor amanhã?", "hoje às 10h?",
 *  "amanhã às 13h58?" — visita marcada para quem disse que não vai. Na visita, não poder ir / pedir por telefone, WhatsApp ou mensagem =
 *  não vem (forma=mensagem). Não conta quando ele dá outro dia ("hoje não consigo ir, amanhã sim"). PURO. */
export function naoVemAoEscritorio(textos: string[]): boolean {
  const t = (textos ?? []).map((x) => String(x ?? '').toLowerCase()).join(' / ');
  const naoVai = /n[aã]o\s+(consigo|posso|tenho\s+como|vou\s+(conseguir|poder)|d[aá]\s+(pra|para)(\s+eu)?|vai\s+dar\s+(pra|para)(\s+eu)?)\s+(ir|vir|sair|me\s+deslocar|ir\s+a[ií]|ir\s+at[eé])(?![\p{L}])/u.test(t)
    && !/(?<![\p{L}])(amanh[aã]|segunda|ter[cç]a|quarta|quinta|sexta)(?![\p{L}])[^/]*(sim|pode|consigo|posso|d[aá])(?![\p{L}])/u.test(t);
  const outroMeio = /(por|pelo|no|via)\s+(telefone|celular|liga[cç][aã]o|whats\w*|zap|mensage(m|ns)|aqui)(?![\p{L}])|(fazer|ser|resolver)\s+(tudo\s+)?por\s+aqui/u.test(t);
  return naoVai || outroMeio;
}
/** 04/12 12:15 (monitor, caso Elton): "Gostaria de marcar um horário pra vir? Pode ser já hoje" → "Pode atender minha ligação" (ele está LIGANDO
 *  pra CAF) → o leitor viu "pode" como aceite e o fluxo perguntou "que horas fica melhor hoje?". Quem fala da PRÓPRIA ligação (minha ligação,
 *  atender a ligação, liguei, estou ligando) não está respondendo à visita: a leitura da visita não entra e o atendimento normal responde. PURO. */
export function falaDaPropriaLigacao(textos: string[]): boolean {
  const t = (textos ?? []).map((x) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')).join(' / ');
  return /\b(?:minha|a minha) ligacao\b|\batend(?:e|er|am|a|em|eu|eram)\s+(?:a |minha |o |meu )?(?:ligacao|chamada|telefone|celular)\b|\b(?:liguei|te liguei|tentei ligar|to ligando|estou ligando|tou ligando|ligando (?:pra|para) (?:voces|vcs|ai|vc))\b/.test(t);
}
/** A conversa espera a resposta do dia/hora da visita. */
/** 07/12 14:35 (monitor, caso Ingrid): visita confirmada para HOJE 9h30; ela voltou pelo anúncio às 14:35 e o modelo disse "o seu atendimento
 *  presencial já tá combinado pra segunda-feira, às 9h30" — hora que já tinha passado (lia a confirmação antiga no histórico). Visita confirmada
 *  com o horário vencido → nota para o modelo não falar dela como marcada. PURO. */
export function notaVisitaPassou(dados: Record<string, unknown>, agora: number): string | null {
  const v = (dados.visita ?? null) as { estado?: string; quando?: string } | null;
  if (v?.estado !== 'confirmado' || !v.quando) return null;
  const t = Date.parse(v.quando);
  if (!t || t > agora) return null;
  return 'VISITA AO ESCRITÓRIO JÁ PASSOU: a visita que aparece combinada no histórico era para um dia e hora que JÁ PASSARAM (não sabemos se a pessoa foi). '
    + 'NÃO diga que a visita "está marcada" ou "está combinada" e NÃO repita o dia nem a hora dela. Siga o atendimento normal pelo que a pessoa disse agora, sem inventar dia ou hora.';
}

export function visitaEsperando(dados: Record<string, unknown>): boolean {
  const v = (dados.visita ?? null) as { estado?: string; em?: string } | null;
  if (!v?.estado || !['perguntou', 'antecipar', 'pedir_hora', 'ajustar'].includes(v.estado)) return false;
  return Date.now() - (Date.parse(String(v.em ?? '')) || 0) < 7 * 24 * 3_600_000;
}

/** 08/12 13:45 (monitor, caso Ana Paula): "Amanhã eu consigo após as 11 da manhã" → o modelo leu o dia (amanhã) SEM a hora → "o ideal é já hoje.
 *  Que horas?" → "Hj não consigo" → "E que horas fica melhor amanhã?" (a hora que ela já tinha dado). Modelo sem hora: vale a hora da leitura simples
 *  de UMA mensagem recente que traga o MESMO dia e a hora juntos ("médica às 15 horas", sem dia, não entra). null = não completa. PURO. */
export function horaDoDiaPedido(j: Record<string, unknown> | null | undefined, textos: string[], hoje: string, ler: (t: string[], h: string) => Record<string, unknown>): string | null {
  const dj = String(j?.dia ?? '');
  if (!j || String(j.hora ?? '').trim() || !/^\d{4}-\d{2}-\d{2}$/.test(dj)) return null;
  for (const t of [...(textos ?? [])].reverse()) {
    const s = ler([t], hoje);
    if (s.hora && s.dia === dj && s.forma !== 'mensagem') return String(s.hora);
  }
  return null;
}
/** 04/12 10:08 (monitor, caso Helena Rosa): pediu "segunda às 10h" → "o ideal é já hoje. Que horas?" → pediu "segunda às 10h" DE NOVO → o fluxo
 *  antecipou pra hoje outra vez (3 perguntas de "hoje"). O cliente repetir o MESMO dia que já tinha pedido = ele não consegue no dia mais
 *  próximo (regra do dono: aí vale o dia dele). `pedido` = o que ele pediu antes; `perto` = o dia mais próximo. PURO. */
export function repetiuPedido(j: Record<string, unknown> | null | undefined, pedido: { dia?: string | null; hora?: string | null } | null | undefined, perto: string): boolean {
  const dj = String(j?.dia ?? '');
  return /^\d{4}-\d{2}-\d{2}$/.test(dj) && !!pedido?.dia && dj === pedido.dia && dj !== perto;
}
