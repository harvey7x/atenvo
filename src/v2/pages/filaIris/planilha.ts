/* ============================================================================
   Fila da Iris — PLANILHA DE CLIENTES (dono 28/11): a equipe trabalha numa planilha simples no lugar da fila.
   Cada atendente vê, na planilha do dia útil, todo cliente que a Iris passou para ele (uma linha por cliente) e
   preenche: o horário agendado para falar com ele, se é mensagem ou ligação, a situação (em cores) e as observações.
   - Situação: amarelo = Pendente · laranja = Só falta assinar · verde = Fechado · vermelho = Não deu para fechar
     (o vermelho pede a explicação nas observações). "É muito importante que todo cliente tenha observações."
   - O dia (a regra é do servidor): a planilha do dia útil D tem quem a Iris passou das 18h do dia útil anterior às
     18h de D (sexta 18h → segunda 18h é a de segunda; feriado conta como fim de semana).
   - Quem não foi resolvido nos dias anteriores volta na parte "Para resolver" e fica lá até ser marcado Fechado ou Não
     deu para fechar, ou até o card ser fechado no Kanban (28/11: sem prazo de dias, a mesma regra para quem a Iris
     passou e para quem veio da Fila).
   Duas fontes com a MESMA cara: a local (aqui — demonstração; tudo na memória da página) e a real (planilhaReal.ts —
   o banco: planilha_dia_info / planilha_dia_listar / planilha_dia_salvar). Este arquivo não fala com o banco.
   ============================================================================ */
import { useMemo } from 'react';
import { ehDiaUtil } from '../../lib/bomDia';
import { CLIENTES, EQUIPE, telefone as telefoneFicticio, type Categoria } from './dados';
import { nomeBonito } from './lead';

export type Situacao = 'pendente' | 'falta_assinar' | 'fechado' | 'nao_deu';
export type ContatoTipo = 'mensagem' | 'ligacao';
export type CampoPlanilha = 'ligar_em' | 'contato_tipo' | 'situacao' | 'observacao';
export type SecaoPlanilha = 'dia' | 'resolver' | 'remarketing';
/** a categoria da fila em que a Iris passou o cliente */
export type CategoriaPassagem = 'quente' | 'documentacao' | 'sem_resposta';
/** de onde veio a linha da planilha */
export type OrigemLinha = 'iris' | 'fila';
/** a última passagem que conta (dono 28/11): a Iris terminou (documentação completa) ou a equipe assumiu (desligou a Iris) */
export type FontePassagem = 'terminou' | 'assumiu';
/** a fase em que o cliente está agora (planilha_fases; dono 09/12: "tira o senha do inss e coloca a fase que ele está") */
export type FaseCliente = 'qualificando' | 'proposta' | 'documentos' | 'govbr' | 'finalizando' | 'esperando' | 'atendente' | 'nao_elegivel';
export const ROTULO_FASE: Record<FaseCliente, string> = {
  qualificando: 'Iris qualificando', proposta: 'Iris na proposta', documentos: 'Iris nos documentos', govbr: 'Iris no gov.br',
  finalizando: 'Iris finalizando', esperando: 'Esperando atendente', atendente: 'Com atendente', nao_elegivel: 'Não elegível',
};
export const faseDaRpc = (v: unknown): FaseCliente | null =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(ROTULO_FASE, v) ? (v as FaseCliente) : null;

/** as cores da situação, na ordem do dono (amarelo · laranja · verde · vermelho) */
export const SITUACOES: ReadonlyArray<{ slug: Situacao; rotulo: string }> = [
  { slug: 'pendente', rotulo: 'Pendente' },
  { slug: 'falta_assinar', rotulo: 'Só falta assinar' },
  { slug: 'fechado', rotulo: 'Fechado' },
  { slug: 'nao_deu', rotulo: 'Não deu para fechar' },
];
export const CONTATOS: ReadonlyArray<{ slug: ContatoTipo; rotulo: string }> = [
  { slug: 'mensagem', rotulo: 'Mensagem' },
  { slug: 'ligacao', rotulo: 'Ligação' },
];
/** o teto do banco para a observação */
export const MAX_OBSERVACAO = 2000;
/** a categoria em que a Iris passou (os nomes das seções da fila, curtos para caber na coluna) */
export const ROTULO_CATEGORIA: Record<CategoriaPassagem, string> = {
  quente: 'Prioridade', documentacao: 'Documentação', sem_resposta: 'Sem resposta',
};
/** o nome inteiro (a dica da coluna) */
export const ROTULO_CATEGORIA_LONGO: Record<CategoriaPassagem, string> = {
  quente: 'Prioridade', documentacao: 'Documentação faltando', sem_resposta: 'Cliente sem resposta',
};

/** o dia da planilha (planilha_dia_info) */
export interface InfoDia {
  /** a planilha pedida ('AAAA-MM-DD') */
  dia: string;
  /** a planilha aberta agora */
  hoje: string;
  /** o dia útil antes e o depois de `dia` */
  anterior: string;
  seguinte: string;
  /** a janela de `dia` (ISO): das 18h do dia útil anterior às 18h de `dia` */
  ini: string;
  fim: string;
}

/** uma linha da planilha (planilha_dia_listar, em camelCase) */
export interface LinhaPlanilha {
  id: string;
  /** 'dia' = a Iris passou neste dia; 'resolver' = de um dia anterior, ainda sem solução e com o card aberto no Kanban
      (sem prazo de dias), ou resolvida desde o começo da janela deste dia; 'remarketing' (dono 30/11) = o Henrique
      recuperou o cliente (ou a equipe assumiu do Henrique): sem prazo de dia, enquanto estiver aberto com o card aberto.
      A tela mostra as três numa lista só, com a marca da parte em cada linha (dono 02/12) */
  secao: SecaoPlanilha;
  /** o usuário (usuarios.id) e o nome; '' = o cliente não tem dono nenhum (só o administrador recebe: "Sem atendente") */
  atendenteId: string;
  atendente: string;
  contatoId: string;
  conversaId: string | null;
  cliente: string;
  /** os dígitos como estão no cadastro (555199998888) — a tela formata. Sem CPF (dono 28/11: "pode remover o CPF") */
  telefone: string | null;
  dia: string;
  primeiroDia: string;
  /** dias úteis desde o primeiro dia (0 no primeiro dia) */
  diasUteis: number;
  /** a categoria quando a Iris passou; e a de agora na fila (null = saiu da fila) */
  categoria: CategoriaPassagem | null;
  categoriaAgora: CategoriaPassagem | null;
  /** de onde veio a linha: 'iris' = a Iris passou; 'fila' = trazido da Fila antiga, ainda sem passagem da Iris (dono 28/11:
      "coloca todos os clientes como, tipo, para resolver") */
  origem: OrigemLinha;
  /** o cliente tem a senha do INSS no sistema — SÓ a presença, nunca o valor (a marca "Senha do INSS", dono 19/11) */
  senha: boolean;
  /** a fase em que o cliente está agora (vem à parte, de planilha_fases; sem ela: null) */
  fase?: FaseCliente | null;
  /** a ligação que o cliente marcou e ainda não foi feita (vem à parte, de planilha_ligacoes; dono 17/12): a hora (ISO),
      quem vai ligar e se é a pessoa que está olhando */
  ligacaoEm?: string | null;
  ligacaoQuem?: string | null;
  ligacaoMinha?: boolean;
  /** (dono 21/12) o que está marcado: 'ligacao' (telefone) ou 'presencial' (visita no escritório, marca "Presencial") */
  ligacaoTipo?: 'ligacao' | 'presencial' | null;
  /** a hora da entrada: a da passagem da Iris; quem veio da Fila sem passagem, a última mensagem do cliente na
      importação (ISO) */
  ordemEm: string | null;
  /** a última mensagem que o cliente mandou (ISO): a mais nova das conversas dele (conversas.ultima_entrada_em). A
      planilha fica na ordem da hora mais recente (dono 02/12: "que as pessoas mais recentes fiquem em primeiro lugar");
      o banco de antes não manda: null */
  ultimaMsgEm: string | null;
  /** o cliente mandou a última mensagem: a mais nova dele é mais nova que a mais nova que mandamos (a equipe, a Iris ou o
      robô; nota interna e aviso do sistema não contam). A marca "Cliente esperando" ao lado da hora (dono 04/12: "algum
      indicador quando a pessoa mandou mensagem… pra gente não acabar deixando o cliente no vácuo"); o banco de antes não
      manda: false */
  clienteEsperando: boolean;
  /** como o cliente entrou: a Iris terminou ou a equipe assumiu (o banco de antes não manda: null) */
  fonte: FontePassagem | null;
  /** ISO */
  passouEm: string | null;
  /** quantas vezes a Iris passou este cliente */
  passagens: number;
  /** os campos da equipe */
  ligarEm: string | null;
  contatoTipo: ContatoTipo | null;
  situacao: Situacao | null;
  observacao: string | null;
  /** o motivo do card perdido no Kanban, quando a planilha pintou a linha de vermelho sozinha (dono 08/12: "Ficou não
      elegível, fica vermelho e o motivo"): "Não elegível — Cliente sem interesse". Sai quando a equipe muda a Situação;
      o banco de antes não manda: null */
  motivo: string | null;
  resolvidoEm: string | null;
  atualizadoEm: string;
  atualizadoPor: string | null;
}

/** de onde vêm as linhas (demonstração na página; real no banco). Falha = Error com a frase para a tela. */
export interface FontePlanilha {
  modo: 'demo' | 'real';
  info(dia?: string): Promise<InfoDia>;
  listar(dia: string, atendenteId: string | null): Promise<LinhaPlanilha[]>;
  salvar(id: string, campo: CampoPlanilha, valor: string | null): Promise<{ atualizadoEm: string; resolvidoEm: string | null }>;
}

/* ---------------------------------------------------------------- do banco para a tela */

/** a linha que planilha_dia_listar devolve */
export interface LinhaPlanilhaRpc {
  /** atendente_id e atendente = null: o cliente não tem dono nenhum (só o administrador recebe essas linhas) */
  id: string; secao: string | null; atendente_id: string | null; atendente: string | null; contato_id: string; conversa_id: string | null;
  cliente: string | null; telefone: string | null; dia: string; primeiro_dia: string | null;
  dias_uteis: number | string | null; categoria: string | null; categoria_agora: string | null; passou_em: string | null;
  passagens: number | string | null; ligar_em: string | null; contato_tipo: string | null; situacao: string | null;
  observacao: string | null; resolvido_em: string | null; atualizado_em: string | null; atualizado_por: string | null;
  /** 'iris' | 'fila' (o banco de antes não manda: 'iris') */
  origem?: string | null;
  /** a presença da senha do INSS (nunca o valor) e a hora para ordenar (o banco de antes não manda: sem senha; a passagem) */
  senha?: boolean | null;
  ordem_em?: string | null;
  /** a última mensagem do cliente (o banco de antes não manda) */
  ultima_msg_em?: string | null;
  /** o cliente mandou a última mensagem (o banco de antes não manda) */
  cliente_esperando?: boolean | null;
  /** 'terminou' | 'assumiu' (o banco de antes não manda) */
  fonte?: string | null;
  /** o motivo do card perdido no Kanban na linha que a planilha pintou de vermelho sozinha (o banco de antes não manda) */
  motivo?: string | null;
}

const ehSituacao = (v: unknown): v is Situacao => SITUACOES.some((s) => s.slug === v);
const ehContato = (v: unknown): v is ContatoTipo => CONTATOS.some((c) => c.slug === v);
const ehCategoria = (v: unknown): v is CategoriaPassagem => v === 'quente' || v === 'documentacao' || v === 'sem_resposta';
const inteiro = (v: unknown, padrao: number) => {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) ? Math.trunc(n) : padrao;
};
const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
/** a data 'AAAA-MM-DD' do banco (um timestamp vira a data dele) */
const data = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

export function linhaDaRpc(r: LinhaPlanilhaRpc): LinhaPlanilha {
  const dia = data(r.dia) ?? '';
  /* sem nome no cadastro (o banco manda "Sem nome"): o telefone, como a coluna Telefone mostra */
  const nome = (r.cliente ?? '').trim();
  const comNome = nome && nome.toLowerCase() !== 'sem nome' ? nomeBonito(nome, null) : '';
  return {
    id: r.id,
    secao: r.secao === 'resolver' || r.secao === 'remarketing' ? r.secao : 'dia',
    /* sem dono nenhum (null): '' — essas linhas ficam juntas em "Sem atendente" (nunca uma opção null na escolha) */
    atendenteId: r.atendente_id ?? '',
    atendente: (r.atendente ?? '').trim() || 'Sem atendente',
    contatoId: r.contato_id,
    conversaId: texto(r.conversa_id),
    cliente: comNome || foneDaPlanilha(r.telefone) || 'Sem nome',
    telefone: texto(r.telefone),
    dia,
    primeiroDia: data(r.primeiro_dia) ?? dia,
    diasUteis: Math.max(0, inteiro(r.dias_uteis, 0)),
    categoria: ehCategoria(r.categoria) ? r.categoria : null,
    categoriaAgora: ehCategoria(r.categoria_agora) ? r.categoria_agora : null,
    origem: r.origem === 'fila' ? 'fila' : 'iris',
    senha: r.senha === true,
    ordemEm: texto(r.ordem_em),
    ultimaMsgEm: texto(r.ultima_msg_em),
    clienteEsperando: r.cliente_esperando === true,
    fonte: r.fonte === 'assumiu' ? 'assumiu' : r.fonte === 'terminou' ? 'terminou' : null,
    passouEm: texto(r.passou_em),
    passagens: Math.max(1, inteiro(r.passagens, 1)),
    ligarEm: texto(r.ligar_em),
    contatoTipo: ehContato(r.contato_tipo) ? r.contato_tipo : null,
    situacao: ehSituacao(r.situacao) ? r.situacao : null,
    observacao: r.observacao ?? null,
    /* só no vermelho (o banco tira o motivo quando a equipe muda a Situação) */
    motivo: r.situacao === 'nao_deu' ? texto(r.motivo) : null,
    resolvidoEm: texto(r.resolvido_em),
    atualizadoEm: texto(r.atualizado_em) ?? new Date(0).toISOString(),
    atualizadoPor: texto(r.atualizado_por),
  };
}

/** a linha de planilha_dia_info; sem os campos = null */
export function infoDaRpc(r: unknown): InfoDia | null {
  const o = (r ?? {}) as Record<string, unknown>;
  const dia = data(o.dia);
  const hoje = data(o.hoje);
  const anterior = data(o.anterior);
  const seguinte = data(o.seguinte);
  const ini = texto(o.ini);
  const fim = texto(o.fim);
  if (!dia || !hoje || !anterior || !seguinte || !ini || !fim) return null;
  return { dia, hoje, anterior, seguinte, ini, fim };
}

/* ---------------------------------------------------------------- o que a tela mostra */

const p2 = (n: number) => String(n).padStart(2, '0');

/** "(51) 99999-8888" a partir dos dígitos do cadastro (com ou sem 55). Celular gravado sem o nono dígito ganha o 9 na
    exibição, como o resto do sistema (dashboardV5.formato.ts fmtTelefone); fixo fica com 8. Fora do padrão, como veio. */
export function foneDaPlanilha(t: string | null | undefined): string {
  if (!t) return '';
  const d = t.replace(/\D/g, '');
  const loc = d.length >= 12 && d.startsWith('55') ? d.slice(2) : d;
  if (loc.length === 11) return `(${loc.slice(0, 2)}) ${loc.slice(2, 7)}-${loc.slice(7)}`;
  if (loc.length === 10) {
    const ddd = loc.slice(0, 2);
    const num = loc.slice(2);
    return /[6-9]/.test(num[0]) ? `(${ddd}) 9${num.slice(0, 4)}-${num.slice(4)}` : `(${ddd}) ${num.slice(0, 4)}-${num.slice(4)}`;
  }
  return t;
}

/* o relógio de São Paulo: a regra do dia é do servidor, no horário de Brasília — e as horas da planilha também (o
   computador de quem olha pode estar noutro fuso; a equipe e o banco falam em Brasília) */
const FMT_SP = (() => {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
  } catch { return null; }
})();
/** a data ('AAAA-MM-DD') e os minutos desde a meia-noite de um instante, em São Paulo */
function emSaoPaulo(t: Date | number | string): { dia: string; min: number } {
  const d = new Date(t);
  if (FMT_SP) {
    const p: Record<string, string> = {};
    for (const x of FMT_SP.formatToParts(d)) p[x.type] = x.value;
    if (p.year && p.month && p.day && p.hour && p.minute) {
      return { dia: `${p.year}-${p.month}-${p.day}`, min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
    }
  }
  /* São Paulo = UTC−3 (sem horário de verão desde 2019) */
  const s = new Date(d.getTime() - 3 * 3_600_000).toISOString();
  return { dia: s.slice(0, 10), min: Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16)) };
}
const horaMin = (min: number) => `${p2(Math.floor(min / 60))}:${p2(min % 60)}`;

/** "28/11 14:20" no horário de Brasília; sem data = "—" */
export function diaHora(iso: string | null | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '—';
  const { dia, min } = emSaoPaulo(t);
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)} ${horaMin(min)}`;
}

/** (dono 21/12) o dia e a hora da visita marcada: "Hoje 14:00", "Amanhã 09:30", "23/12 15:00" (passou da hora: o mesmo texto, sem "Atrasada") */
export function textoVisita(iso: string | null | undefined, agora: number = Date.now()): string | null {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return null;
  const { dia, min } = emSaoPaulo(t);
  const quando = dia === emSaoPaulo(agora).dia ? 'Hoje' : dia === emSaoPaulo(agora + 86_400_000).dia ? 'Amanhã' : `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
  return `${quando} ${horaMin(min)}`;
}

/** a ligação marcada na linha: "Hoje 14:00" · "Amanhã 09:20" · "21/12 11:00"; 10 minutos depois da hora sem ninguém marcar o
    resultado, "Atrasada 09:20" (de outro dia, "Atrasada 17/12"). Sem ligação: null */
export function textoLigacao(iso: string | null | undefined, agora: number = Date.now()): { texto: string; atrasada: boolean } | null {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return null;
  const { dia, min } = emSaoPaulo(t), hoje = emSaoPaulo(agora).dia, data = `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
  if (t + 10 * 60_000 <= agora) return { texto: `Atrasada ${dia === hoje ? horaMin(min) : data}`, atrasada: true };
  const quando = dia === hoje ? 'Hoje' : dia === emSaoPaulo(agora + 86_400_000).dia ? 'Amanhã' : data;
  return { texto: `${quando} ${horaMin(min)}`, atrasada: false };
}

/** o valor do <input type="datetime-local"> ('AAAA-MM-DDTHH:MM', no horário de Brasília); sem data = '' */
export function valorDatetimeLocal(iso: string | null | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '';
  const { dia, min } = emSaoPaulo(t);
  return `${dia}T${horaMin(min)}`;
}

/** os anos que o horário aceita (28/11): do ano passado ao próximo, no horário de Brasília. O ano digitado pela metade
    (26 vira 0026) ou trocado (2614) não vai para o banco: a célula pede para conferir o ano */
function anosDoHorario(agora: Date | number): { de: number; ate: number } {
  const a = Number(emSaoPaulo(agora).dia.slice(0, 4));
  return { de: a - 1, ate: a + 1 };
}
/** o min e o max do <input type="datetime-local">: 1º de janeiro do ano passado, 00:00, a 31 de dezembro do próximo, 23:59 */
export function limitesDoHorario(agora: Date | number = Date.now()): { min: string; max: string } {
  const { de, ate } = anosDoHorario(agora);
  return { min: `${de}-01-01T00:00`, max: `${ate}-12-31T23:59` };
}
/** o valor do datetime-local tem um ano fora do que o horário aceita */
export function anoForaDoHorario(v: string, agora: Date | number = Date.now()): boolean {
  const m = /^(\d+)-/.exec(v.trim());
  if (!m) return false;
  const a = Number(m[1]);
  const { de, ate } = anosDoHorario(agora);
  return a < de || a > ate;
}

/** o que o banco recebe do datetime-local: ISO 8601 no horário de Brasília ('2026-11-30T14:00:00-03:00' — sem horário de
    verão desde 2019, o fuso é fixo); vazio, incompleto, data que não existe ou ano fora do que o horário aceita = null */
export function isoDoDatetimeLocal(v: string, agora: Date | number = Date.now()): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v.trim());
  if (!m) return null;
  const [a, mes, d, h, min] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
  const u = new Date(Date.UTC(a, mes - 1, d, h, min));
  if (h > 23 || min > 59 || u.getUTCFullYear() !== a || u.getUTCMonth() !== mes - 1 || u.getUTCDate() !== d) return null;
  if (anoForaDoHorario(v, agora)) return null;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00-03:00`;
}

/** a observação que não salvou (erro): o valor de fora mudou desde o erro (`externoNoErro` = o valor de fora quando o
    salvar deu erro)? Então outra pessoa escreveu depois, e o texto que não salvou não vai mais por cima do dela */
export const mudouDesdeOErro = (externo: string, externoNoErro: string | null | undefined) =>
  externoNoErro != null && externo !== externoNoErro;

/** sair de um campo de texto: salva só o que a pessoa mudou desde que ENTROU nele; sem mudança, fica o valor de agora —
    que pode ter chegado na releitura de outra pessoa (nunca por cima dele). O que ficou com erro tenta de novo só
    enquanto o valor de fora for o mesmo de quando deu o erro; mudou, fica o de fora (28/11) */
export function decidirTexto(o: { texto: string; base: string; externo: string; comErro?: boolean; externoNoErro?: string | null }): 'salvar' | 'adotar' {
  const t = o.texto.trim();
  /* com erro: tenta de novo só se o de fora não mudou desde o erro E o texto é outro (igual ao de fora não há o que mandar) */
  if (o.comErro) return !mudouDesdeOErro(o.externo, o.externoNoErro) && t !== o.externo.trim() ? 'salvar' : 'adotar';
  return t !== o.base.trim() && t !== o.externo.trim() ? 'salvar' : 'adotar';
}

/** a célula da observação saiu da tela (mudou de parte, de dia, a busca filtrou, saiu da página):
    - sem erro: salva o que a pessoa mudou desde que entrou no campo (comparando com a última leitura, `agora`);
    - com erro: NUNCA tenta de novo sozinha — o aviso do erro já apareceu e o valor de agora pode ser de outra pessoa que
      esta tela ainda não leu; só diz ('mudou') quando outra pessoa mudou o texto depois do erro e ele é outro (28/11) */
export function decidirAoSair(o: {
  texto: string; base: string; externo: string; comErro: boolean; externoNoErro: string | null;
  /** a observação na última leitura (undefined = a linha saiu da lista) */
  agora: string | undefined;
}): 'salvar' | 'descartar' | 'mudou' {
  if (o.comErro) {
    return o.agora !== undefined && mudouDesdeOErro(o.agora, o.externoNoErro) && o.agora.trim() !== o.texto.trim() ? 'mudou' : 'descartar';
  }
  return decidirTexto({ texto: o.texto, base: o.base, externo: o.agora ?? o.externo }) === 'salvar' ? 'salvar' : 'descartar';
}

/** lê em páginas pela ordem do id, cada página depois do último id da anterior, até uma página curta (o PostgREST corta em
    1000 sem avisar); uma linha que entra ou sai no meio da leitura não empurra outra para fora. Repetidas saem pelo id */
export async function lerEmPaginas<T extends { id: string }>(
  buscar: (depoisDe: string | null) => Promise<T[]>, tamanho = 1000, maxPaginas = 20,
): Promise<T[]> {
  const todas = new Map<string, T>();
  let ultimo: string | null = null;
  for (let p = 0; p < maxPaginas; p++) {
    const lote = await buscar(ultimo);
    for (const r of lote) todas.set(r.id, r);
    if (lote.length < tamanho) break;
    ultimo = lote[lote.length - 1].id;
  }
  return [...todas.values()];
}

type ErroRpc = { message?: string; code?: string } | null | undefined;
const REDE = /failed to fetch|networkerror|load failed|network request failed|fetch failed/i;
export const SEM_CONEXAO = 'Sem conexão com o servidor agora. Tente de novo em instantes.';
/** as nossas mensagens do banco (sem acesso, de outro atendente, valor inválido, linha não encontrada) */
const DO_BANCO = new Set(['42501', '22023', 'P0002', 'P0001']);
/** "valor inválido" → "Valor inválido." */
const frase = (t: string) => {
  const s = t.trim();
  const c = s.charAt(0).toUpperCase() + s.slice(1);
  return /[.!?]$/.test(c) ? c : `${c}.`;
};
/** o erro do banco em português de gente: as nossas mensagens passam; o resto vira uma frase */
export function erroDaPlanilha(e: ErroRpc, acao: 'ler' | 'salvar'): string {
  const msg = e?.message ?? '';
  if (REDE.test(msg)) return SEM_CONEXAO;
  if (e?.code === 'PGRST202') return 'A planilha ainda não está pronta no sistema. Recarregue a página.';
  if (DO_BANCO.has(e?.code ?? '') && msg.trim()) {
    /* o banco ainda diz "sem acesso à fila" (o acesso é o mesmo da Fila); a tela agora é a planilha (28/11) */
    if (e?.code === '42501' && /^sem acesso à fila\.?$/i.test(msg.trim())) return 'Sem acesso à planilha.';
    return frase(msg);
  }
  return acao === 'salvar' ? 'Não deu para salvar agora. Tente de novo.' : 'Não deu para carregar a planilha agora.';
}

/** o que falta para o horário salvar: a hora (o dia sem a hora) ou conferir o ano (fora do que o horário aceita) */
export type FaltaHorario = 'hora' | 'ano';
/** o aviso embaixo do editor do horário */
export const AVISO_HORARIO: Record<FaltaHorario, string> = { hora: 'Escolha a hora também', ano: 'Confira o ano.' };

/** o horário: `incompleto` = o navegador tem a data pela metade (o dia sem a hora: o valor vem vazio e validity.badInput);
    `saindo` = o campo perdeu o foco (senão é a espera depois de escolher). Pela metade: ao sair, pede a hora (o editor
    fica aberto); com o ano fora do que o horário aceita, pede para conferir o ano; escolhendo, espera. Sem mudança desde
    que abriu: ao sair, fica o valor de agora. Escolhendo, só a data completa vai (o vazio só tira o horário ao sair) */
export type DecisaoHorario = { acao: 'salvar'; iso: string | null } | { acao: 'adotar' | 'esperar' } | { acao: 'completar'; falta: FaltaHorario };
export function decidirHorario(o: {
  rascunho: string; base: string; externo: string; incompleto: boolean; saindo: boolean; agora?: Date | number;
}): DecisaoHorario {
  const agora = o.agora ?? Date.now();
  if (o.incompleto) return o.saindo ? { acao: 'completar', falta: 'hora' } : { acao: 'esperar' };
  /* sem mudança: fica o de agora — também o horário guardado num ano que o editor já não aceita ("Para resolver" não tem
     prazo de dias: a linha pode ser de um ano antes) */
  if (o.rascunho === o.base || o.rascunho === o.externo) return { acao: o.saindo ? 'adotar' : 'esperar' };
  const iso = o.rascunho ? isoDoDatetimeLocal(o.rascunho, agora) : null;
  if (o.rascunho && !iso) return o.saindo ? { acao: 'completar', falta: anoForaDoHorario(o.rascunho, agora) ? 'ano' : 'hora' } : { acao: 'esperar' };
  if (!o.saindo && !iso) return { acao: 'esperar' };
  return { acao: 'salvar', iso };
}

/** nome curto: primeiro + último ("Maria do Carmo Ribeiro" → "Maria Ribeiro"), o mesmo da Fila (FilaIrisTela, IrisAgora) */
export const doisNomes = (n: string) => {
  const p = n.split(/\s+/).filter(Boolean);
  return p.length > 1 ? `${p[0]} ${p[p.length - 1]}` : n;
};

/** o nome no aviso ("Não salvou a situação de Maria Silva: …"): o primeiro e o último nome; sem nome (o telefone, ou
    "Sem nome"), o texto inteiro */
export const nomeParaAviso = (n: string) => {
  const t = n.trim();
  return !/\p{L}/u.test(t) || t.toLowerCase() === 'sem nome' ? t : doisNomes(t);
};

const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
/** 0 = domingo … 6 = sábado, da data do calendário (sem fuso: a data já é a de São Paulo) */
const semanaDe = (dia: string) => {
  const [a, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(a, (m || 1) - 1, d || 1)).getUTCDay();
};
/** "30/11" */
export const diaCurto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
/** "segunda, 30/11" (no meio da frase) */
export const diaPorExtenso = (dia: string) => `${SEMANA[semanaDe(dia)] ?? ''}, ${diaCurto(dia)}`;
/** "Segunda, 30/11" (o dia da planilha no topo) */
export function rotuloDia(dia: string): string {
  const t = diaPorExtenso(dia);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const horas = (min: number) => `${Math.floor(min / 60)}h${min % 60 ? p2(min % 60) : ''}`;
/** "Da sexta, 27/11 às 18h até segunda, 30/11 às 18h" (a janela da planilha, no horário de Brasília) */
export function textoJanela(ini: string, fim: string): string {
  if (!Number.isFinite(Date.parse(ini)) || !Number.isFinite(Date.parse(fim))) return '';
  const a = emSaoPaulo(ini);
  const b = emSaoPaulo(fim);
  const da = /^(sábado|domingo)/.test(diaPorExtenso(a.dia)) ? 'Do' : 'Da';
  return `${da} ${diaPorExtenso(a.dia)} às ${horas(a.min)} até ${diaPorExtenso(b.dia)} às ${horas(b.min)}`;
}

/** "Desde 26/11 · 2 dias úteis" (embaixo do nome, em "Para resolver") */
export function textoDesde(primeiroDia: string, diasUteis: number): string {
  const n = Math.max(0, diasUteis);
  return `Desde ${diaCurto(primeiroDia)}${n ? ` · ${n} ${n === 1 ? 'dia útil' : 'dias úteis'}` : ''}`;
}

/** a categoria que vale para a linha: a de agora na fila; saiu da fila, a de quando a Iris passou */
export const categoriaDaLinha = (l: Pick<LinhaPlanilha, 'categoria' | 'categoriaAgora'>) => l.categoriaAgora ?? l.categoria;

/** a linha pequena embaixo do nome em "Para resolver": quem veio da Fila antiga e a Iris ainda não passou, "Veio da Fila
    · Prioridade"; quem a Iris passou, "Desde 26/11 · 2 dias úteis" (o banco troca a origem quando a Iris passa; aqui
    também se confere a passagem) */
export function textoParaResolver(
  l: Pick<LinhaPlanilha, 'origem' | 'passouEm' | 'categoria' | 'categoriaAgora' | 'primeiroDia' | 'diasUteis'>,
): string {
  if (l.origem === 'fila' && !l.passouEm) {
    const c = categoriaDaLinha(l);
    return c ? `Veio da Fila · ${ROTULO_CATEGORIA[c]}` : 'Veio da Fila';
  }
  return textoDesde(l.primeiroDia, l.diasUteis);
}

/** a dica da linha pequena: só quando a Iris passou de fato ("A Iris passou 28/11 14:20 · Prioridade"); quem veio da
    Fila sem passagem não tem */
export function dicaDaIris(
  l: Pick<LinhaPlanilha, 'passouEm' | 'categoria' | 'passagens'> & { fonte?: FontePassagem | null; secao?: SecaoPlanilha },
): string | undefined {
  if (!l.passouEm) return undefined;
  const cat = l.categoria ? ` · ${ROTULO_CATEGORIA_LONGO[l.categoria]}` : '';
  /* dono 28/11: quem a equipe assumiu (desligou a Iris) também entra */
  if (l.fonte === 'assumiu') return `A equipe assumiu ${diaHora(l.passouEm)}${cat}`;
  /* dono 30/11: o Remarketing é quem o Henrique recuperou */
  if (l.secao === 'remarketing') return `O Henrique recuperou ${diaHora(l.passouEm)}${cat}`;
  return `A Iris passou ${diaHora(l.passouEm)}${cat}${l.passagens > 1 ? ` · passou ${l.passagens} vezes` : ''}`;
}
/** o começo da linha pequena em "Do dia" e no Remarketing: "Passou" (a Iris terminou), "Recuperado" (o Henrique recuperou
    — dono 30/11) ou "Assumido" (a equipe assumiu) */
export const rotuloDaPassagem = (fonte: FontePassagem | null | undefined, secao?: SecaoPlanilha) =>
  (fonte === 'assumiu' ? 'Assumido' : secao === 'remarketing' ? 'Recuperado' : 'Passou');

/* a busca: sem acento e sem maiúscula; o índice de cada linha é feito uma vez (a linha que não muda é o mesmo objeto) */
const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const INDICE_BUSCA = new WeakMap<LinhaPlanilha, { nome: string; digitos: string }>();
function indiceDaBusca(l: LinhaPlanilha): { nome: string; digitos: string } {
  let i = INDICE_BUSCA.get(l);
  if (!i) {
    /* os dígitos como estão no cadastro e como a tela mostra (com o nono dígito posto) */
    i = { nome: semAcento(l.cliente), digitos: `${(l.telefone ?? '').replace(/\D/g, '')} ${foneDaPlanilha(l.telefone).replace(/\D/g, '')}` };
    INDICE_BUSCA.set(l, i);
  }
  return i;
}
/** "Buscar cliente": pelo nome (sem acento e sem maiúscula) ou por um pedaço do telefone (3 dígitos ou mais) */
export function passaBusca(l: LinhaPlanilha, termo: string): boolean {
  const t = termo.trim();
  if (!t) return true;
  const i = indiceDaBusca(l);
  const dig = t.replace(/\D/g, '');
  if (dig.length >= 3 && i.digitos.includes(dig)) return true;
  return i.nome.includes(semAcento(t));
}

/** o nome de cada parte, como a marca da linha e a contagem do topo mostram (dono 02/12: uma lista só — "quando for o
    cliente do remarket, deixa marcado ali remarket; quando for o cliente do dia, deixa marcado do dia") */
export const ROTULO_SECAO: Record<SecaoPlanilha, string> = { dia: 'Do dia', resolver: 'Para resolver', remarketing: 'Remarketing' };
/** as partes, na ordem da contagem do topo */
export const SECOES: ReadonlyArray<SecaoPlanilha> = ['dia', 'resolver', 'remarketing'];
/** quantos clientes de cada parte (a contagem do topo) */
export function contarPartes(linhas: ReadonlyArray<Pick<LinhaPlanilha, 'secao'>>): Record<SecaoPlanilha, number> {
  const conta: Record<SecaoPlanilha, number> = { dia: 0, resolver: 0, remarketing: 0 };
  for (const l of linhas) conta[l.secao] += 1;
  return conta;
}

/** uma contagem na tela: acima de 999, com o ponto do milhar ("2.700") */
export const contagem = (n: number) => n.toLocaleString('pt-BR');

/** o aviso de erro da leitura: a frase que já começa com "Não deu para carregar a planilha" vai sozinha (sem repetir) */
export const avisoDeLeitura = (erro: string) =>
  (erro.startsWith('Não deu para carregar a planilha') ? erro : `Não deu para carregar a planilha: ${erro}`);

/** a planilha vazia, sem busca: na planilha aberta agora, "ainda" e a frase da Iris (`paraVoce` = a atendente, ou o
    administrador olhando as próprias; olhando todas ou outra atendente, sem o "para você"); num dia que passou, só o
    título */
export function vazioDaPlanilha(o: { abertaAgora: boolean; paraVoce: boolean }): { titulo: string; texto?: string } {
  if (!o.abertaAgora) return { titulo: 'Nenhum cliente nesta planilha.' };
  return {
    titulo: 'Nenhum cliente nesta planilha ainda.',
    texto: o.paraVoce ? 'Quando a Iris passar um cliente para você, ele aparece aqui sozinho.' : 'Quando a Iris passar um cliente, ele aparece aqui sozinho.',
  };
}

/** a escolha da atendente do administrador: uma opção por atendente (pelo id — nunca repete), em ordem alfabética. Quem
    não tem dono nenhum (atendenteId '') fica junto, em "Sem atendente"; a escolhida continua na lista num dia em que não
    tem ninguém, no fim (com o nome visto antes) */
export function opcoesDeAtendente(
  linhas: ReadonlyArray<Pick<LinhaPlanilha, 'atendenteId' | 'atendente'>>, escolhida: string | null,
  nomeVisto: (id: string) => string | undefined = () => undefined,
): { id: string; nome: string }[] {
  const m = new Map<string, string>();
  for (const l of linhas) if (!m.has(l.atendenteId)) m.set(l.atendenteId, l.atendente);
  const lista = [...m.entries()].map(([id, nome]) => ({ id, nome })).sort((a, b) => compararTexto(a.nome, b.nome));
  return escolhida != null && !m.has(escolhida) ? [...lista, { id: escolhida, nome: nomeVisto(escolhida) ?? 'Atendente' }] : lista;
}

/** o "Ver na planilha" dos avisos: a linha do cliente (a do dia antes da de resolver) e a busca que a mostra — os
    dígitos do telefone (como a tela mostra) ou, sem telefone, o nome. A tabela não desenha centenas de linhas até chegar
    nela: a busca deixa só ela (e quem tiver o mesmo telefone ou nome) */
export function buscaDoPedido(linhas: ReadonlyArray<LinhaPlanilha>, contatoId: string): { linha: LinhaPlanilha; busca: string } | null {
  const linha = linhas.find((l) => l.contatoId === contatoId && l.secao === 'dia') ?? linhas.find((l) => l.contatoId === contatoId);
  if (!linha) return null;
  const digitos = foneDaPlanilha(linha.telefone).replace(/\D/g, '');
  return { linha, busca: digitos.length >= 3 ? digitos : linha.cliente };
}

/** a observação que falta: tem situação e não tem observação (o vermelho pede a explicação; o motivo do Kanban já
    explica) */
export const faltaObservacao = (l: Pick<LinhaPlanilha, 'situacao' | 'observacao'> & Partial<Pick<LinhaPlanilha, 'motivo'>>) =>
  !!l.situacao && !(l.observacao ?? '').trim() && !l.motivo;

export type ResumoPlanilha = Record<Situacao, number> & { semCor: number; semObservacao: number; esperando: number; total: number };
/** os números do topo: quantos de cada situação, sem cor, sem observação (o motivo do Kanban conta como explicação) e com
    o cliente esperando (dono 04/12) */
export function resumoPlanilha(
  linhas: ReadonlyArray<Pick<LinhaPlanilha, 'situacao' | 'observacao'> & Partial<Pick<LinhaPlanilha, 'clienteEsperando' | 'motivo'>>>,
): ResumoPlanilha {
  const r: ResumoPlanilha = {
    pendente: 0, falta_assinar: 0, fechado: 0, nao_deu: 0, semCor: 0, semObservacao: 0, esperando: 0, total: linhas.length,
  };
  for (const l of linhas) {
    if (l.situacao) r[l.situacao] += 1;
    else r.semCor += 1;
    if (!(l.observacao ?? '').trim() && !l.motivo) r.semObservacao += 1;
    if (l.clienteEsperando) r.esperando += 1;
  }
  return r;
}

/** o campo mudado numa linha (a tela muda na hora; o banco confirma depois) */
export function comCampo(l: LinhaPlanilha, campo: CampoPlanilha, valor: string | null): LinhaPlanilha {
  if (campo === 'ligar_em') return { ...l, ligarEm: valor };
  if (campo === 'contato_tipo') return { ...l, contatoTipo: ehContato(valor) ? valor : null };
  if (campo === 'situacao') {
    const situacao = ehSituacao(valor) ? valor : null;
    /* a equipe mudou a Situação: o motivo do Kanban sai (o banco faz o mesmo) */
    return { ...l, situacao, motivo: situacao === l.situacao ? l.motivo : null };
  }
  return { ...l, observacao: valor };
}

/** as duas linhas dizem o mesmo (a releitura sem novidade devolve o mesmo objeto: a linha da tabela não redesenha) */
function mesmaLinha(a: LinhaPlanilha, b: LinhaPlanilha): boolean {
  for (const k of Object.keys(b) as (keyof LinhaPlanilha)[]) if (a[k] !== b[k]) return false;
  return Object.keys(a).length === Object.keys(b).length;
}

/** a leitura nova sem apagar o que acabou de ser salvo: se a linha que a tela tem foi gravada DEPOIS do que a leitura
    trouxe (um salvar confirmado no meio da leitura), ficam os campos da tela. A linha que não mudou continua o mesmo objeto.
    O dono (atendenteId) pode mudar de uma leitura para outra: a linha segue o cliente quando o administrador repassa */
export function mesclarLinhas(antes: ReadonlyArray<LinhaPlanilha> | null | undefined, novas: LinhaPlanilha[]): LinhaPlanilha[] {
  if (!antes?.length) return novas;
  const velhas = new Map(antes.map((l) => [l.id, l]));
  return novas.map((n) => {
    const v = velhas.get(n.id);
    if (!v) return n;
    const m = Date.parse(v.atualizadoEm) > Date.parse(n.atualizadoEm)
      ? {
        ...n, ligarEm: v.ligarEm, contatoTipo: v.contatoTipo, situacao: v.situacao, observacao: v.observacao, motivo: v.motivo,
        resolvidoEm: v.resolvidoEm, atualizadoEm: v.atualizadoEm, atualizadoPor: v.atualizadoPor,
      }
      : n;
    return mesmaLinha(v, m) ? v : m;
  });
}

/** a ordem alfabética do português (um comparador só para a planilha toda: com ~300 linhas, criar um por comparação pesa) */
const COLADOR = new Intl.Collator('pt-BR', { sensitivity: 'base' });
export const compararTexto = (a: string, b: string) => COLADOR.compare(a, b);
const porTexto = compararTexto;
const instante = (iso: string | null) => (iso ? Date.parse(iso) || 0 : 0);
/** a hora mais recente do cliente: a última mensagem dele, a entrada na planilha (a passagem da Iris, do Henrique ou da
    equipe) ou, para quem veio da Fila, a última mensagem na importação — a que for mais nova (sem hora nenhuma: 0) */
export const horaMaisRecente = (l: Pick<LinhaPlanilha, 'ultimaMsgEm' | 'ordemEm' | 'passouEm'>) =>
  Math.max(instante(l.ultimaMsgEm), instante(l.ordemEm), instante(l.passouEm));
/** a ordem da planilha (dono 02/12: "não seja mais dividido em tópicos… o cliente que mandou mensagem recente no para
    resolver tá lá e fica lá esquecido… que as pessoas mais recentes fiquem em primeiro lugar"): UMA lista — Do dia, Para
    resolver e Remarketing juntos —, a hora mais recente primeiro (sem hora, no fim) e o nome. A senha do INSS e a
    categoria não puxam mais para cima (a marca continua na linha) e, com todas as atendentes, a lista não separa por
    atendente. A hora de cada linha é lida uma vez (com milhares de linhas, ler a data a cada comparação pesa) */
export function ordenarLinhas(linhas: ReadonlyArray<LinhaPlanilha>): LinhaPlanilha[] {
  return linhas.map((l) => ({ l, t: horaMaisRecente(l) }))
    .sort((a, b) => b.t - a.t || porTexto(a.l.cliente, b.l.cliente))
    .map((x) => x.l);
}

/** a ordem que não pula enquanto alguém edita: as linhas que já estavam na tela ficam no mesmo lugar — mesmo se a
    releitura as mudou de parte (a Iris passou de novo: de "Para resolver" para "Do dia") ou de atendente —, e as novas
    entram no fim. `doDia` = todas as linhas lidas do dia; `antes` = os ids na ordem em que estavam na tela */
export function ordemEstavel(ideal: ReadonlyArray<LinhaPlanilha>, doDia: ReadonlyArray<LinhaPlanilha>, antes: ReadonlyArray<string>): LinhaPlanilha[] {
  if (!antes.length) return [...ideal];
  const porId = new Map(doDia.map((l) => [l.id, l]));
  const ja = new Set<string>();
  const ficam: LinhaPlanilha[] = [];
  for (const id of antes) {
    const l = porId.get(id);
    if (l && !ja.has(id)) { ficam.push(l); ja.add(id); }
  }
  return [...ficam, ...ideal.filter((l) => !ja.has(l.id))];
}

/** o mesmo que o banco confere (planilha_dia_salvar); inválido = Error('Valor inválido.') */
export function validarValor(campo: CampoPlanilha, valor: string | null): string | null {
  if (valor == null || valor === '') return null;
  const ok = campo === 'situacao' ? ehSituacao(valor)
    : campo === 'contato_tipo' ? ehContato(valor)
      : campo === 'ligar_em' ? Number.isFinite(Date.parse(valor))
        : valor.length <= MAX_OBSERVACAO;
  if (!ok) throw new Error('Valor inválido.');
  return campo === 'observacao' ? valor.trim() || null : valor;
}

/* ---------------------------------------------------------------- o calendário (o mesmo do servidor) */

const somarDias = (dia: string, n: number) => {
  const [a, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
};
/** n dias úteis para a frente (n > 0) ou para trás (n < 0); feriado conta como fim de semana (bomDia.ts) */
export function passoDiaUtil(dia: string, n: number): string {
  let d = dia;
  let falta = Math.abs(Math.trunc(n));
  const passo = n < 0 ? -1 : 1;
  while (falta > 0) {
    d = somarDias(d, passo);
    if (ehDiaUtil(d)) falta -= 1;
  }
  return d;
}
/** quantos dias úteis de `de` até `ate` (0 no mesmo dia) */
export function diasUteisEntre(de: string, ate: string): number {
  let n = 0;
  for (let d = de; d < ate && n < 400; n++) d = passoDiaUtil(d, 1);
  return n;
}
/** a planilha aberta num instante: num dia útil antes das 18h, a do próprio dia; às 18h, à noite, no fim de semana e
    no feriado, a do próximo dia útil (sexta 18h → segunda; segunda feriado → terça) */
export function diaDaPlanilha(agora: Date | number = new Date()): string {
  const { dia, min } = emSaoPaulo(agora);
  return ehDiaUtil(dia) && min < 18 * 60 ? dia : passoDiaUtil(dia, 1);
}
const as18 = (dia: string) => Date.parse(`${dia}T18:00:00-03:00`);
/** a janela da planilha de `dia` (epoch ms): das 18h do dia útil anterior às 18h de `dia` */
export function janela(dia: string): { ini: number; fim: number } {
  return { ini: as18(passoDiaUtil(dia, -1)), fim: as18(dia) };
}
/** o planilha_dia_info da demonstração */
export function infoLocal(pedido?: string | null, agora: Date | number = new Date()): InfoDia {
  const hoje = diaDaPlanilha(agora);
  let dia = pedido && /^\d{4}-\d{2}-\d{2}$/.test(pedido) ? pedido : hoje;
  if (!ehDiaUtil(dia)) dia = passoDiaUtil(dia, 1);
  const j = janela(dia);
  return {
    dia, hoje, anterior: passoDiaUtil(dia, -1), seguinte: passoDiaUtil(dia, 1),
    ini: new Date(j.ini).toISOString(), fim: new Date(j.fim).toISOString(),
  };
}

/* ---------------------------------------------------------------- local (demonstração) */

/* os clientes fictícios da fila (dados.ts) e mais seis para o Matheus ter a planilha cheia (~14 linhas) */
const EXTRAS: { id: string; nome: string; atendente: string; cat: Categoria }[] = [
  { id: 'x01', nome: 'Marlene Duarte Vieira', atendente: 'matheus', cat: 'quente' },
  { id: 'x02', nome: 'Sebastiana Rodrigues', atendente: 'matheus', cat: 'documentacao' },
  { id: 'x03', nome: 'Ana Lúcia Ferreira', atendente: 'matheus', cat: 'quente' },
  { id: 'x04', nome: 'Pedro Henrique Barros', atendente: 'matheus', cat: 'sem_resposta' },
  { id: 'x05', nome: 'Rosângela Martins', atendente: 'matheus', cat: 'documentacao' },
  { id: 'x06', nome: 'Carmem Lúcia Prates', atendente: 'matheus', cat: 'quente' },
];
/** a linha guardada da demonstração: a da tela e o card do cliente no Kanban (o banco confere o card; a tela não recebe) */
export type LinhaDemo = LinhaPlanilha & { cardAberto: boolean; remarketing?: boolean };
/** [cliente, dias úteis para trás (0 = a planilha de hoje), situação, contato, ligar ('HH:MM' de hoje), observação, e o
    card no Kanban (false = fechado; sem nada = aberto)] */
type Exemplo = [string, number, Situacao | null, ContatoTipo | null, string | null, string | null, false?];
/** na demonstração, a equipe assumiu estes (o resto a Iris terminou) */
const ASSUMIDOS_DEMO = new Set(['c06', 'c12']);
/** na demonstração, quem mandou mensagem há pouco (minutos atrás) — o c09, o x04 e o f10 estão em "Para resolver" do
    Matheus e sobem para o alto da lista (dono 02/12: "o cliente que mandou mensagem recente no para resolver tá lá e fica
    lá esquecido"); o resto mandou a última mensagem um pouco antes de entrar na planilha */
const MENSAGEM_RECENTE_DEMO: Record<string, number> = { c09: 9, x04: 47, f10: 125, c05: 26, c13: 14, c25: 33, c20: 52 };
const mensagemDemo = (id: string, agora: number) => (id in MENSAGEM_RECENTE_DEMO ? agora - MENSAGEM_RECENTE_DEMO[id] * 60_000 : null);
/** na demonstração, quem mandou a última mensagem e espera a resposta (dono 04/12): do Matheus, o c09 e o x04 (no alto
    de "Para resolver") e o c05 (do dia); da Juliana, o c13. O f10 e o resto já tiveram resposta */
const ESPERANDO_DEMO = new Set(['c09', 'x04', 'c05', 'c13']);
/** na demonstração, o que o Kanban decidiu hoje e a planilha pintou sozinha (dono 08/12: "Ficou não elegível, fica vermelho
    e o motivo. Fechou, fica verde"): [situação, motivo, minutos atrás]. Do Matheus: o x05 (de dois dias atrás) foi marcado
    Não elegível e fica em "Para resolver", vermelho, só com o motivo; o c03 (do dia) também, com a observação da equipe
    embaixo; o x03 (Só falta assinar, de dois dias atrás) fechou e fica verde */
const DO_KANBAN_DEMO: Record<string, [Situacao, string | null, number]> = {
  x05: ['nao_deu', 'Não elegível — Cliente sem interesse', 38],
  c03: ['nao_deu', 'Não elegível — Já tem muitos processos', 12],
  x03: ['fechado', null, 24],
};
const EXEMPLOS: Exemplo[] = [
  /* Matheus: 10 na planilha de hoje + 4 para resolver (e uma fechada antes, que só aparece no dia dela) */
  ['c01', 0, 'falta_assinar', 'ligacao', '14:00', 'Mandou tudo. Ligo às 14h para ela assinar com a filha.'],
  ['c02', 0, 'fechado', 'mensagem', null, 'Assinou pelo link. Kit enviado ao administrativo.'],
  ['c03', 0, 'pendente', 'ligacao', '10:30', 'Pediu para ligar de manhã.'],
  ['c04', 0, 'pendente', 'mensagem', null, 'Falta o extrato do Meu INSS. O neto vai tirar.'],
  ['c05', 0, 'pendente', null, null, null],
  ['c06', 0, null, 'mensagem', null, null],
  ['c07', 0, 'nao_deu', 'ligacao', null, 'A filha disse que ela desistiu. Não quer seguir agora.'],
  ['c08', 0, null, null, null, null],
  ['x01', 0, null, 'ligacao', '16:00', null],
  ['x02', 0, 'falta_assinar', 'mensagem', null, 'Procuração enviada. Falta assinar.'],
  ['c09', 1, 'pendente', 'mensagem', null, 'Ficou de mandar o resto dos documentos.'],
  ['x03', 2, 'falta_assinar', 'ligacao', '11:00', 'Kit enviado. Falta assinar a procuração.'],
  ['x05', 2, 'pendente', 'ligacao', null, null],
  ['x04', 3, null, null, null, null],
  ['x06', 1, 'fechado', 'mensagem', null, 'Assinou. Contrato com o administrativo.'],
  /* Juliana */
  ['c10', 0, 'fechado', 'ligacao', null, 'Assinou por telefone com a ajuda da neta.'],
  ['c11', 0, 'pendente', 'ligacao', '15:00', 'Ligar depois do almoço.'],
  ['c12', 0, null, 'mensagem', null, null],
  ['c14', 0, 'nao_deu', 'ligacao', null, 'Achou que ia pagar alguma coisa e não quis seguir.'],
  ['c15', 0, null, null, null, null],
  ['c13', 1, 'falta_assinar', 'mensagem', null, 'Falta o histórico e assinar.'],
  ['c16', 2, 'pendente', null, null, null],
  /* Giovana */
  ['c17', 0, 'falta_assinar', 'ligacao', '17:00', 'A filha vai ajudar a assinar.'],
  ['c18', 0, 'pendente', 'mensagem', null, 'Mandou a carteira de motorista no lugar do RG.'],
  ['c19', 0, null, null, null, null],
  ['c21', 0, 'pendente', null, null, null],
  ['c20', 1, null, 'ligacao', null, null],
  /* Isadora */
  ['c22', 0, 'fechado', 'ligacao', null, 'Assinou de manhã.'],
  ['c23', 0, 'pendente', 'mensagem', null, 'Prefere mensagem. Conferir os documentos.'],
  ['c24', 0, null, null, null, null],
  ['c26', 0, null, null, null, null],
  ['c25', 1, 'pendente', 'ligacao', '09:30', 'Vai procurar os papéis.'],
  /* Luiz */
  ['c27', 0, 'fechado', 'ligacao', null, 'Assinou na ligação.'],
  ['c28', 0, null, 'mensagem', null, null],
  ['c29', 0, 'pendente', null, null, null],
  ['c31', 0, 'nao_deu', 'ligacao', null, 'Não tem benefício do INSS. Não dá para seguir.'],
  ['c32', 0, null, null, null, null],
  /* o card dele foi fechado no Kanban: fica no dia dele e não volta em "Para resolver" (a regra do banco, 28/11) */
  ['c30', 2, null, null, null, null, false],
];

/* dono 28/11: "coloca todos os clientes como, tipo, para resolver" — os que vieram da Fila antiga (sem passagem da Iris):
   seis por atendente na demonstração, em "Para resolver" (nomes fictícios) */
const NOMES_DA_FILA = [
  'Maria Aparecida Souza', 'Francisco das Chagas Lima', 'Raimunda Nonata Alves', 'Sebastião Ferreira Gomes', 'Antônia Pereira Dias',
  'José Carlos Barbosa', 'Terezinha Rocha Santos', 'Luiz Fernando Moura', 'Josefa Cavalcante', 'Benedito Araújo', 'Rita de Cássia Prado',
  'Joaquim Mendes', 'Helena Batista Cruz', 'Manoel Messias Costa', 'Lúcia Helena Ribeiro', 'Paulo Roberto Nunes', 'Vera Lúcia Teixeira',
  'Geraldo Magela Pinto', 'Cleusa Martins', 'Severino Ramos', 'Neide Fernandes', 'Valdir Pacheco', 'Irene Campos', 'Expedito Silveira',
  'Dalva Monteiro', 'Osmar Lopes', 'Zuleide Freitas', 'Arlindo Vasconcelos', 'Marlene Siqueira', 'Edson Carvalho',
];
/* e mais uma da Fila com o card fechado no Kanban depois da importação: nunca aparece em "Para resolver" (a regra do
   banco, 28/11) */
const DA_FILA_CARD_FECHADO = 'Nair Bittencourt';
/* a ligação marcada na demonstração (horas a partir da hora cheia de agora; quem liga, quando não é o atendente da linha) */
const LIGACAO_DEMO: Record<string, [number, string?]> = { c09: [1], x04: [-1], c05: [24, 'Isadora'], c13: [72] };
function ligacaoDemo(l: LinhaPlanilha): Pick<LinhaPlanilha, 'ligacaoEm' | 'ligacaoQuem' | 'ligacaoMinha'> {
  const x = LIGACAO_DEMO[l.contatoId];
  if (!x) return { ligacaoEm: null, ligacaoQuem: null, ligacaoMinha: false };
  return { ligacaoEm: new Date((Math.floor(Date.now() / 3_600_000) + x[0]) * 3_600_000).toISOString(), ligacaoQuem: x[1] ?? l.atendente, ligacaoMinha: !x[1] };
}
const CATEGORIAS_DA_FILA: CategoriaPassagem[] = ['quente', 'documentacao', 'sem_resposta'];

/** as linhas da demonstração, a partir de agora: a planilha de hoje, as dos 3 dias úteis antes e as que vieram da Fila */
export function linhasDeExemplo(agora = Date.now()): LinhaDemo[] {
  const hoje = diaDaPlanilha(agora);
  const iso = (t: number) => new Date(t).toISOString();
  const pessoas = [
    /* a senha do INSS da demonstração da fila (dados.ts: c05, c18, c23 — só a presença) */
    ...CLIENTES.map((c) => ({ id: c.id, nome: c.nome, atendente: c.atendente, cat: c.cat, fone: telefoneFicticio(c), senha: c.senha != null })),
    ...EXTRAS.map((x) => ({ ...x, fone: telefoneFicticio({ ...CLIENTES[0], id: x.id, nome: x.nome }), senha: false })),
  ];
  return [...linhasDaIris(hoje, agora, pessoas, iso), ...linhasDaFila(hoje, agora, iso), ...linhasDoRemarketing(hoje, agora, iso)];
}

/* dono 30/11: o REMARKETING — quem o Henrique recuperou (nomes fictícios): [cliente, atendente, dias úteis para trás,
   como entrou, situação, observação] */
const DO_REMARKETING: [string, string, number, FontePassagem, Situacao | null, string | null][] = [
  ['Arnaldo Peixoto', 'matheus', 0, 'terminou', null, null],
  ['Ivone Carvalho Dias', 'matheus', 0, 'assumiu', 'pendente', 'Já mandou os documentos. Ligar à tarde.'],
  ['Nilza Brandão', 'matheus', 2, 'terminou', 'falta_assinar', 'Falta assinar a procuração.'],
  ['Orlando Fagundes', 'juliana', 0, 'terminou', null, null],
  ['Cecília Amaral', 'juliana', 1, 'assumiu', 'pendente', 'Pediu para ligar amanhã cedo.'],
  ['Adelino Moraes', 'giovana', 0, 'terminou', null, null],
  ['Jandira Lopes', 'isadora', 3, 'terminou', null, null],
  /* resolvida ontem: some do Remarketing de hoje (fica à vista só no dia em que resolveu) */
  ['Zilda Pires', 'matheus', 1, 'terminou', 'fechado', 'Assinou. Contrato com o administrativo.'],
];
function linhasDoRemarketing(hoje: string, agora: number, iso: (t: number) => string): LinhaDemo[] {
  return DO_REMARKETING.flatMap(([nome, quem, atras, fonte, situacao, observacao], k): LinhaDemo[] => {
    const a = EQUIPE.find((x) => x.id === quem);
    if (!a) return [];
    const id = `r${String(k + 1).padStart(2, '0')}`;
    const dia = passoDiaUtil(hoje, -atras);
    const j = janela(dia);
    const passou = j.ini + Math.max(0, Math.min(j.fim, agora) - 60_000 - j.ini) * ((k + 1) / (DO_REMARKETING.length + 1));
    const mexeu = Math.min(passou + 50 * 60_000, agora);
    const preenchida = !!(situacao || observacao);
    const resolvida = situacao === 'fechado' || situacao === 'nao_deu';
    return [{
      id: `pl-${id}-${dia}`, secao: 'remarketing', atendenteId: a.uid, atendente: a.nome, contatoId: id, conversaId: `demo-${id}`,
      cliente: nome, telefone: `55${telefoneFicticio({ ...CLIENTES[0], id, nome }).replace(/\D/g, '')}`,
      dia, primeiroDia: dia, diasUteis: 0, categoria: fonte === 'terminou' ? 'quente' : 'documentacao',
      categoriaAgora: resolvida ? null : fonte === 'terminou' ? 'quente' : 'documentacao', origem: 'iris',
      senha: false, ordemEm: iso(passou), ultimaMsgEm: iso(passou - 5 * 60_000), clienteEsperando: false, passouEm: iso(passou),
      passagens: 1, fonte,
      ligarEm: null, contatoTipo: preenchida ? 'ligacao' : null, situacao, observacao, motivo: null,
      resolvidoEm: resolvida ? iso(mexeu) : null, atualizadoEm: iso(preenchida ? mexeu : passou), atualizadoPor: preenchida ? a.nome : null,
      cardAberto: true, remarketing: true,
    }];
  });
}

/** as que vieram da Fila antiga: no dia útil anterior (ficam em "Para resolver" enquanto o card estiver aberto), sem
    passagem da Iris e quase sem nada preenchido (uma por atendente já marcada como pendente; outra com a senha do INSS).
    A hora de ordenar é a última mensagem do cliente antes da importação */
function linhasDaFila(hoje: string, agora: number, iso: (t: number) => string): LinhaDemo[] {
  const dia = passoDiaUtil(hoje, -1);
  const { ini } = janela(dia);
  return [...NOMES_DA_FILA, DA_FILA_CARD_FECHADO].map((nome, k): LinhaDemo => {
    /* a penúltima da lista ficou sem dono nenhum: só o administrador vê ("Sem atendente", como no banco). Não é uma do
       Matheus: a vista dele na demonstração continua a mesma */
    const semDono = k === NOMES_DA_FILA.length - 2;
    const a = semDono ? { uid: '', nome: 'Sem atendente' } : EQUIPE[k % EQUIPE.length];
    const id = `f${String(k + 1).padStart(2, '0')}`;
    const volta = Math.floor(k / EQUIPE.length);
    const cat = CATEGORIAS_DA_FILA[volta % CATEGORIAS_DA_FILA.length];
    const pendente = volta === 0;
    const ordem = ini - (((k * 37) % 70) + 2) * 3_600_000;
    return {
      id: `pl-${id}-${dia}`, secao: 'dia', atendenteId: a.uid, atendente: a.nome, contatoId: id, conversaId: `demo-${id}`,
      cliente: nome, telefone: `55${telefoneFicticio({ ...CLIENTES[0], id, nome }).replace(/\D/g, '')}`,
      dia, primeiroDia: dia, diasUteis: 0, categoria: cat, categoriaAgora: cat, origem: 'fila',
      senha: volta === 3, ordemEm: iso(ordem), ultimaMsgEm: iso(mensagemDemo(id, agora) ?? ordem),
      clienteEsperando: ESPERANDO_DEMO.has(id), fonte: null,
      passouEm: null, passagens: 1, ligarEm: null, contatoTipo: null, situacao: pendente ? 'pendente' : null,
      observacao: pendente ? 'Cliente da Fila. Ligar para retomar.' : null, motivo: null, resolvidoEm: null,
      atualizadoEm: iso(ini + (k + 1) * 60_000), atualizadoPor: pendente ? a.nome : null,
      cardAberto: nome !== DA_FILA_CARD_FECHADO,
    };
  });
}

function linhasDaIris(hoje: string, agora: number,
  pessoas: { id: string; nome: string; atendente: string; cat: Categoria; fone: string; senha: boolean }[],
  iso: (t: number) => string): LinhaDemo[] {
  /* a posição de cada um dentro da janela do seu dia (espalhados na ordem da lista) */
  const porDia = new Map<number, number>();
  const ordem = EXEMPLOS.map(([, atras]) => { const i = porDia.get(atras) ?? 0; porDia.set(atras, i + 1); return i; });
  return EXEMPLOS.flatMap(([id, atras, daEquipe, contatoTipo, ligar, observacao, card], k): LinhaDemo[] => {
    const p = pessoas.find((x) => x.id === id);
    const a = p && EQUIPE.find((x) => x.id === p.atendente);
    if (!p || !a) return [];
    const dia = passoDiaUtil(hoje, -atras);
    const j = janela(dia);
    const teto = Math.min(j.fim, agora) - 60_000;
    const passou = j.ini + Math.max(0, teto - j.ini) * ((ordem[k] + 1) / ((porDia.get(atras) ?? 1) + 1));
    const preenchida = !!(daEquipe || contatoTipo || ligar || observacao);
    const mexeu = Math.min(passou + 35 * 60_000, agora);
    /* o Kanban decidiu hoje (fechou ou Não elegível): a planilha pintou sozinha na hora — à vista hoje, com a cor */
    const kanban = DO_KANBAN_DEMO[id];
    const noKanban = kanban ? Math.min(agora, Math.max(janela(hoje).ini + 60_000, agora - kanban[2] * 60_000)) : null;
    const situacao = kanban ? kanban[0] : daEquipe;
    const resolvida = situacao === 'fechado' || situacao === 'nao_deu';
    /* o telefone como o cadastro guarda (com 55); de vez em quando sem o nono dígito, como chega às vezes (a tela põe) */
    const dig = `55${p.fone.replace(/\D/g, '')}`;
    const semNove = k % 4 === 3 && /[6-9]/.test(dig[5] ?? '');
    const cat = p.cat === 'historico' ? 'quente' : p.cat;
    return [{
      id: `pl-${id}-${dia}`, secao: 'dia', atendenteId: a.uid, atendente: a.nome, contatoId: id, conversaId: `demo-${id}`,
      cliente: p.nome, telefone: semNove ? dig.slice(0, 4) + dig.slice(5) : dig,
      dia, primeiroDia: dia, diasUteis: 0, categoria: cat, categoriaAgora: situacao === 'fechado' ? null : cat, origem: 'iris',
      senha: p.senha, ordemEm: iso(passou), ultimaMsgEm: iso(mensagemDemo(id, agora) ?? passou - 3 * 60_000),
      clienteEsperando: ESPERANDO_DEMO.has(id), passouEm: iso(passou),
      passagens: id === 'c04' ? 2 : 1,
      /* dono 28/11: a Iris terminou, ou a equipe assumiu (desligou a Iris) — dois exemplos */
      fonte: ASSUMIDOS_DEMO.has(id) ? 'assumiu' : 'terminou',
      ligarEm: ligar ? iso(Date.parse(`${hoje}T${ligar}:00-03:00`)) : null, contatoTipo, situacao, observacao,
      motivo: kanban?.[1] ?? null,
      resolvidoEm: noKanban != null ? iso(noKanban) : resolvida ? iso(mexeu) : null,
      atualizadoEm: iso(noKanban ?? (preenchida ? mexeu : passou)), atualizadoPor: preenchida ? a.nome : null,
      cardAberto: kanban ? false : card !== false,
    }];
  });
}

/** a situação ainda aberta: sem cor, Pendente ou Só falta assinar */
const emAberto = (s: Situacao | null) => s == null || s === 'pendente' || s === 'falta_assinar';

/** o planilha_dia_listar a partir das linhas guardadas (a demonstração; as regras do banco):
    - "Do dia" = quem a Iris passou naquele dia; quem veio da Fila antiga nunca entra em "Do dia" (não teve passagem) e,
      no próprio dia da importação, nem aparece;
    - "Para resolver" (28/11) = de um dia anterior, ainda aberta (sem cor, Pendente ou Só falta assinar) com o card do
      cliente aberto no Kanban, ou resolvida desde o começo desta janela (fica à vista com a cor). Sem prazo de dias e a
      mesma regra para quem a Iris passou e para quem veio da Fila: fica até ser marcado Fechado ou Não deu para fechar,
      ou até o card ser fechado no Kanban */
export function listarLinhas(linhas: ReadonlyArray<LinhaDemo>, dia: string, atendenteId: string | null): LinhaPlanilha[] {
  const { ini } = janela(dia);
  return linhas.filter((r) => !atendenteId || r.atendenteId === atendenteId).flatMap(({ cardAberto, remarketing, ...r }): LinhaPlanilha[] => {
    if (r.primeiroDia > dia || r.dia > dia) return [];
    const na = (secao: SecaoPlanilha): LinhaPlanilha[] => [{ ...r, secao, diasUteis: diasUteisEntre(r.primeiroDia, dia) }];
    const resolvidaNaJanela = !!r.resolvidoEm && Date.parse(r.resolvidoEm) >= ini;
    /* o Remarketing (dono 30/11): sem prazo de dia — aberto com o card aberto, o que entrou no dia e o resolvido no dia */
    if (remarketing) return r.dia === dia || (emAberto(r.situacao) && cardAberto) || resolvidaNaJanela ? na('remarketing') : [];
    if (r.dia === dia) return r.origem === 'fila' ? [] : na('dia');
    return (emAberto(r.situacao) && cardAberto) || resolvidaNaJanela ? na('resolver') : [];
  });
}

/** a fase da demonstração: assumido = com atendente; o resto, uma fase fixa por cliente */
const FASES_DEMO: FaseCliente[] = ['qualificando', 'proposta', 'documentos', 'esperando', 'govbr', 'esperando', 'atendente'];
function faseDemo(l: LinhaPlanilha): FaseCliente {
  if (l.fonte === 'assumiu') return 'atendente';
  let h = 0;
  for (const c of l.contatoId) h = (h * 31 + c.charCodeAt(0)) % 997;
  return FASES_DEMO[h % FASES_DEMO.length];
}

/* a demonstração guarda a planilha fora da página (vale até recarregar; nada é gravado) */
let loja: LinhaDemo[] | null = null;
const lerLoja = () => (loja ??= linhasDeExemplo());
const espera = (ms: number) => (ms > 0 ? new Promise<void>((r) => { setTimeout(r, ms); }) : Promise.resolve());

/** a fonte da demonstração: o que o banco faz, na memória (as mesmas regras do dia, de "Para resolver" e do salvar) */
export function fontePlanilhaLocal({ atrasoMs = 250 }: { atrasoMs?: number } = {}): FontePlanilha {
  return {
    modo: 'demo',
    info: async (dia) => { await espera(atrasoMs / 2); return infoLocal(dia); },
    listar: async (dia, atendenteId) => {
      await espera(atrasoMs);
      return listarLinhas(lerLoja(), dia, atendenteId).map((l) => ({ ...l, fase: faseDemo(l), ...ligacaoDemo(l) }));
    },
    salvar: async (id, campo, valor) => {
      await espera(atrasoMs);
      const linhas = lerLoja();
      const i = linhas.findIndex((r) => r.id === id);
      if (i < 0) throw new Error('Linha não encontrada.');
      const v = validarValor(campo, valor);
      const r = linhas[i];
      const agora = new Date().toISOString();
      const resolvidoEm = campo !== 'situacao' ? r.resolvidoEm : v === 'fechado' || v === 'nao_deu' ? r.resolvidoEm ?? agora : null;
      linhas[i] = { ...comCampo(r, campo, v), cardAberto: r.cardAberto, resolvidoEm, atualizadoEm: agora, atualizadoPor: r.atendente };
      return { atualizadoEm: agora, resolvidoEm };
    },
  };
}

/** a fonte da demonstração para a tela (a mesma enquanto a página estiver aberta) */
export function useFontePlanilhaLocal(): FontePlanilha {
  return useMemo(() => fontePlanilhaLocal(), []);
}
