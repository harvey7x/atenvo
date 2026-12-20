// logica.ts — o FOLLOW-UP DE 7 DIAS da Iris: as regras PURAS (sem banco, sem rede). Testado em
// tests/logica_test.ts e tests/sql_espelho_test.ts (deno test). Quem usa: tick.ts (a rodada do cron) e index.ts.
//
// DONO 01/11 (literal):
//   N4 "7 dias, 3 toques (dias 1, 3 e 6 contados a partir do dia seguinte à confirmação), cada um = saudação curta em
//      texto + áudio da Iris, seg–sex 9h–18h, dentro do teto (1/dia, 3/semana)."
//   N6 "pediu para parar ou 'sim' à pergunta de encerramento → card em Perdido com motivo 'Sem interesse'. Pedido
//      expresso de parar = opt-out imediato, sem confirmação."
//   N7 "em TODO toque do follow-up: '{Senhora/Senhor}, gostaria que eu parasse de enviar mensagens e encerrasse nosso
//      atendimento por aqui?' (tratamento pelo gênero; sem gênero → pelo nome)."
//   01/11 ~9h50: a saudação em texto é curta, com emoji, variando ("Oi, Margarete! Tudo bem? 😊").
//
// O CALENDÁRIO (dias corridos, envio só em dia útil):
//   · dia 1 = o dia de inicio_em (o próximo dia útil depois da confirmação, 9h — o banco calcula ao ativar);
//   · toque 1 no dia 1, toque 2 no dia 3, toque 3 no dia 6 (dias CORRIDOS a partir do dia 1);
//   · caiu em sábado, domingo ou feriado → vai no próximo dia útil; nunca dois toques no mesmo dia (o toque seguinte
//     nunca sai no dia do anterior, mesmo que o anterior tenha atrasado);
//   · só de segunda a sexta, 9h–18h (America/Sao_Paulo) — o mesmo horário da Iris (D11);
//   · depois do 3º toque: CONCLUI sem resposta a partir do dia 8 e com pelo menos 24 h desde o 3º toque;
//   · toque que não conseguiu sair (teto, número fora do ar, Iris desligada) não fica pendurado para sempre: depois do
//     dia 14 sem completar os 3, o follow-up EXPIRA (cancelado 'prazo_expirado', o dono é avisado).
import { inferirGenero } from '../bot-runner/fluxo_botoes.ts';
import { partesSP, dentroDoHorarioIris } from '../bot-runner/iris_robo.ts';

export const TOQUES_MAX = 3;
/** dias corridos desde o dia 1 para cada toque (dias 1, 3 e 6) */
export const DESLOCAMENTO_TOQUE: readonly number[] = Object.freeze([0, 2, 5]);
/** conclui sem resposta a partir do dia 8 (dia 1 + 7) */
export const DIAS_ATE_CONCLUIR = 7;
/** e com pelo menos 24 h desde o 3º toque (o cliente teve um dia inteiro para responder ao último) */
export const ESPERA_DEPOIS_ULTIMO_MS = 24 * 60 * 60_000;
/** sem completar os 3 toques até o dia 14 (dia 1 + 13), expira */
export const DIAS_ATE_EXPIRAR = 13;

// ---------------------------------------------------------------------------------------------------------------
// datas do calendário ('AAAA-MM-DD', dia de São Paulo)

export function somarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** dia da semana ISO (1 = segunda … 7 = domingo) */
export function diaDaSemana(dia: string): number {
  const w = new Date(`${dia}T12:00:00Z`).getUTCDay();
  return w === 0 ? 7 : w;
}

export function ehDiaUtil(dia: string, feriados: ReadonlySet<string>): boolean {
  return diaDaSemana(dia) <= 5 && !feriados.has(dia);
}

/** o primeiro dia útil em `dia` ou depois */
export function diaUtilDesde(dia: string, feriados: ReadonlySet<string>): string {
  let d = dia;
  for (let i = 0; i < 30 && !ehDiaUtil(d, feriados); i++) d = somarDias(d, 1);
  return d;
}

/** O DIA do toque n (1..3): o dia corrido do calendário (1, 3 ou 6), empurrado para o próximo dia útil, e sempre
 *  DEPOIS do dia do toque anterior (nunca dois no mesmo dia). */
export function diaDoToque(inicioDia: string, n: number, feriados: ReadonlySet<string>, diaUltimoToque: string | null): string {
  const idx = Math.min(Math.max(Math.round(n), 1), TOQUES_MAX) - 1;
  let alvo = somarDias(inicioDia, DESLOCAMENTO_TOQUE[idx]);
  if (diaUltimoToque && alvo <= diaUltimoToque) alvo = somarDias(diaUltimoToque, 1);
  return diaUtilDesde(alvo, feriados);
}

/** Os 3 dias, sem nenhum atraso (a agenda que a tela pode mostrar). */
export function agendaDosToques(inicioDia: string, feriados: ReadonlySet<string>): string[] {
  const dias: string[] = [];
  for (let n = 1; n <= TOQUES_MAX; n++) dias.push(diaDoToque(inicioDia, n, feriados, dias[n - 2] ?? null));
  return dias;
}

export interface EntradaCalendario {
  inicioEm: string;               // iris_followups.inicio_em (ISO)
  toquesEnviados: number;
  ultimoToqueEm: string | null;
  agora: Date;
  feriados: ReadonlySet<string>;
}

export type DecisaoCalendario =
  | { acao: 'tocar'; n: number; dia: string }
  | { acao: 'concluir'; motivo: 'sem_resposta' }
  | { acao: 'expirar'; motivo: 'prazo_expirado' }
  | { acao: 'esperar'; motivo: 'antes_do_inicio' | 'nao_e_dia' | 'fora_do_horario' | 'ja_tocou_hoje' | 'aguardando_resposta' | 'dados_invalidos'; proximo?: string };

/** O que o calendário manda fazer AGORA. As guardas do banco (opt-out, humano, teto…) vêm depois, em tick.ts. */
export function decidirCalendario(e: EntradaCalendario): DecisaoCalendario {
  const ini = Date.parse(e.inicioEm);
  if (!Number.isFinite(ini)) return { acao: 'esperar', motivo: 'dados_invalidos' };
  const agoraMs = e.agora.getTime();
  if (agoraMs < ini) return { acao: 'esperar', motivo: 'antes_do_inicio' };
  const inicioDia = partesSP(new Date(ini)).dia;
  const hoje = partesSP(e.agora).dia;
  const enviados = Math.max(0, Math.min(Math.round(Number(e.toquesEnviados) || 0), TOQUES_MAX));
  const ultMs = e.ultimoToqueEm ? Date.parse(e.ultimoToqueEm) : Number.NaN;
  const diaUlt = Number.isFinite(ultMs) ? partesSP(new Date(ultMs)).dia : null;

  if (enviados >= TOQUES_MAX) {
    const passouDoDia = hoje >= somarDias(inicioDia, DIAS_ATE_CONCLUIR);
    const passou24h = !Number.isFinite(ultMs) || agoraMs - ultMs >= ESPERA_DEPOIS_ULTIMO_MS;
    return passouDoDia && passou24h ? { acao: 'concluir', motivo: 'sem_resposta' } : { acao: 'esperar', motivo: 'aguardando_resposta' };
  }
  if (hoje > somarDias(inicioDia, DIAS_ATE_EXPIRAR)) return { acao: 'expirar', motivo: 'prazo_expirado' };

  const n = enviados + 1;
  const dia = diaDoToque(inicioDia, n, e.feriados, diaUlt);
  if (diaUlt && diaUlt === hoje) return { acao: 'esperar', motivo: 'ja_tocou_hoje', proximo: dia };
  if (hoje < dia) return { acao: 'esperar', motivo: 'nao_e_dia', proximo: dia };
  if (!dentroDoHorarioIris(e.agora, e.feriados)) return { acao: 'esperar', motivo: 'fora_do_horario', proximo: dia };
  return { acao: 'tocar', n, dia };
}

// ---------------------------------------------------------------------------------------------------------------
// a resposta do cliente (o banco decide no gatilho trg_iris_followup_resposta; aqui é o ESPELHO, para teste e para a
// tela de simulação). As expressões são as MESMAS da migration 20261101220000 (tests/sql_espelho_test.ts confere):
// escritas no dialeto do Postgres e traduzidas para o JS ([[:alnum:]] → \p{L}\p{N}; ~* → flag i).

/** iris_followup_texto_parar — os pedaços, na ordem em que a migration concatena */
export const SQL_PARAR: readonly string[] = Object.freeze([
  '^[^[:alnum:]]*(sair|parar|pare|stop|remover|descadastrar?)[^[:alnum:]]*$',
  '|par(a|ar|e|em) de (me )?(mandar|enviar|chamar|encher)',
  '|n[ãa]o (me )?(mande|mandem|manda|envie|enviem|envia|chame|chamem) mais',
  '|n[ãa]o quero (mais )?(receber|mensage)',
  '|me (tira|tire|remova|remove) (da|dessa|desta|de sua|da sua) lista',
  '|sair (d[a-z]+ )?lista',
  '|descadastr|chega de (mensage|msg|propaganda)',
]);

/** iris_followup_texto_sim — o "sim" curto (até 40 letras) */
export const SQL_SIM: string =
  '^[^[:alnum:]]*(sim|isso|quero|pode)([^[:alnum:]]+(sim|pode|parar|encerrar|isso|quero|obrigad[oa]|por favor))*[^[:alnum:]]*$';
export const SIM_MAX_LETRAS = 40;

const paraJs = (sql: string) => new RegExp(sql.replaceAll('[:alnum:]', '\\p{L}\\p{N}'), 'iu');
export const RE_PARAR = paraJs(SQL_PARAR.join(''));
export const RE_SIM_ENCERRAR = paraJs(SQL_SIM);

export type ClasseResposta = 'parar' | 'encerrar' | 'sinal';

/** (a) parar · (b) encerrar ("sim" curto DEPOIS de um toque, que sempre traz a pergunta) · (c) sinal (o resto,
 *  inclusive áudio/foto e o que for ambíguo). */
export function classificarResposta(tipo: string | null | undefined, texto: string | null | undefined, perguntou: boolean): ClasseResposta {
  if ((tipo ?? 'texto') !== 'texto') return 'sinal';
  const t = texto ?? '';
  if (RE_PARAR.test(t)) return 'parar';
  const limpo = t.trim();
  if (perguntou && limpo.length >= 1 && limpo.length <= SIM_MAX_LETRAS && RE_SIM_ENCERRAR.test(limpo)) return 'encerrar';
  return 'sinal';
}

// ---------------------------------------------------------------------------------------------------------------
// os textos do toque (iris_textos F01–F10)

export type Campanha = 'emprestimo' | 'juros';
/** os áudios por campanha e toque (RASCUNHO até o dono aprovar) */
export const AUDIOS: Readonly<Record<Campanha, readonly string[]>> = Object.freeze({
  emprestimo: Object.freeze(['F01', 'F02', 'F03']),
  juros: Object.freeze(['F04', 'F05', 'F06']),
});
/** a pergunta de encerramento (N7, literal do dono) */
export const PERGUNTA_ENCERRAMENTO = 'F07';
/** as saudações: F08 é a do dono (aprovada); F09/F10 variam (rascunho: só no número de teste até aprovar) */
export const SAUDACOES: readonly string[] = Object.freeze(['F08', 'F09', 'F10']);
export const SAUDACAO_APROVADA = 'F08';

export function lerCampanha(v: unknown): Campanha {
  return v === 'juros' ? 'juros' : 'emprestimo';
}

export function audioDoToque(campanha: Campanha, n: number): string {
  const l = AUDIOS[campanha];
  return l[Math.min(Math.max(Math.round(n), 1), l.length) - 1];
}

/** A saudação do toque n: varia (F08 → F09 → F10); a variação que não está liberada para este cliente cai na F08. */
export function saudacaoDoToque(n: number, liberado: (id: string) => boolean): string {
  const id = SAUDACOES[(Math.max(Math.round(n), 1) - 1) % SAUDACOES.length];
  return liberado(id) ? id : SAUDACAO_APROVADA;
}

const LETRA = /\p{L}/u;
const TRATAMENTOS = new Set(['dona', 'seu', 'sr', 'sra', 'dr', 'dra']);

/** O primeiro nome como a Iris escreve: só palavras com letra ("~Maria 🌸" → "Maria"; "MARIA" → "Maria");
 *  "Dona Maria" → "Maria". Sem nome de verdade → null. */
export function primeiroNome(nome: string | null | undefined): string | null {
  const palavras = (nome ?? '').normalize('NFC').split(/[^\p{L}'’-]+/u).filter((p) => LETRA.test(p));
  let p = palavras[0];
  if (p && TRATAMENTOS.has(p.toLocaleLowerCase('pt-BR')) && palavras[1]) p = palavras[1];
  if (!p || p.replace(/[^\p{L}]/gu, '').length < 2) return null;
  if (p === p.toLocaleUpperCase('pt-BR') || p === p.toLocaleLowerCase('pt-BR')) {
    p = p.charAt(0).toLocaleUpperCase('pt-BR') + p.slice(1).toLocaleLowerCase('pt-BR');
  }
  return p.slice(0, 30);
}

/** N7: "Senhora" / "Senhor" pelo gênero do nome; sem gênero, o primeiro nome; sem nome, null (a pergunta sai sem o
 *  vocativo). */
export function tratamento(nome: string | null | undefined): string | null {
  const g = inferirGenero(nome ?? '');
  if (g === 'mulher') return 'Senhora';
  if (g === 'homem') return 'Senhor';
  return primeiroNome(nome);
}

const maiuscula = (s: string) => (s ? s.charAt(0).toLocaleUpperCase('pt-BR') + s.slice(1) : s);

/** Preenche {primeiro_nome} e {tratamento}. Sem o valor, o marcador sai junto com a vírgula/espaço que o liga à
 *  frase ("Oi, {primeiro_nome}! Tudo bem?" → "Oi! Tudo bem?"; "{tratamento}, gostaria…" → "Gostaria…"). */
export function montarTexto(modelo: string, valores: { primeiro_nome?: string | null; tratamento?: string | null }): string {
  let t = modelo;
  for (const chave of ['primeiro_nome', 'tratamento'] as const) {
    const v = valores[chave];
    const marca = `{${chave}}`;
    t = v ? t.replaceAll(marca, v) : t.replace(new RegExp(`,?\\s*\\{${chave}\\}\\s*,?\\s*`, 'g'), ' ');
  }
  t = t.replace(/\s+([!?.,])/g, '$1').replace(/\s{2,}/g, ' ').trim();
  return maiuscula(t);
}

/** O texto do áudio que não pôde sair, para o NÚMERO DE TESTE ver o que seria falado (nunca para cliente real). */
export function textoRascunhoDoAudio(texto: string): string {
  return `[rascunho] ${texto.trim()}`;
}

// ---------------------------------------------------------------------------------------------------------------
// o que o banco responde

export interface ItemFollowUp {
  id: string;
  organizacao_id: string;
  contato_id: string;
  conversa_id: string;
  status: string;
  campanha: Campanha;
  inicio_em: string;
  toques_enviados: number;
  ultimo_toque_em: string | null;
  canal_id: string | null;
  transporte: string | null;
  instancia_externa: string | null;
  cloud_phone_number_id: string | null;
  destino: string | null;
  contato_nome: string | null;
  iris_config: unknown;
  numeros_teste: unknown;
}

const txt = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/** A lista de iris_followup_reivindicar → itens válidos (o que vier torto fica de fora). */
export function lerItens(data: unknown): ItemFollowUp[] {
  const o = (data && typeof data === 'object' && !Array.isArray(data)) ? data as Record<string, unknown> : {};
  const lista = Array.isArray(o.itens) ? o.itens : [];
  const out: ItemFollowUp[] = [];
  for (const r of lista) {
    if (!r || typeof r !== 'object') continue;
    const x = r as Record<string, unknown>;
    const id = txt(x.id), conversa = txt(x.conversa_id), contato = txt(x.contato_id), inicio = txt(x.inicio_em);
    if (!id || !conversa || !contato || !inicio) continue;
    out.push({
      id, organizacao_id: String(x.organizacao_id ?? ''), contato_id: contato, conversa_id: conversa,
      status: String(x.status ?? ''), campanha: lerCampanha(x.campanha), inicio_em: inicio,
      toques_enviados: Number(x.toques_enviados) || 0, ultimo_toque_em: txt(x.ultimo_toque_em),
      canal_id: txt(x.canal_id), transporte: txt(x.transporte), instancia_externa: txt(x.instancia_externa),
      cloud_phone_number_id: txt(x.cloud_phone_number_id), destino: txt(x.destino), contato_nome: txt(x.contato_nome),
      iris_config: x.iris_config, numeros_teste: x.numeros_teste,
    });
  }
  return out;
}

/** O corpo do pedido à edge: dry_run só é falso com o booleano false (sem o campo, ou com a string "false", é
 *  simulação — como o bot-runner). */
export function lerCorpo(v: unknown): { dryRun: boolean; limite: unknown } {
  const o = (v && typeof v === 'object' && !Array.isArray(v)) ? v as Record<string, unknown> : {};
  return { dryRun: o.dry_run !== false, limite: o.limite };
}
