// avaliacao-diaria/pdf.ts — RELATÓRIO DIÁRIO EM PDF da avaliação diária (vai anexado logo
// depois do resumo no grupo). Módulo PURO: sem rede, sem env, sem relógio — tudo sai de
// AvaliacaoDados; o "gerado em" do rodapé vem de d.gerado_em. Tipos, regras, helpers e os
// alertas ESTRUTURADOS vêm de comum.ts (listarAlertas), então o PDF e a mensagem nunca
// discordam sobre números nem sobre o que é alerta.
//
// SÓ O DIA (decisão do dono, 29/10: "não vamos fazer essas comparações, eles estão se
// confundindo"): nenhum número, coluna, série, variação ou nome do dia anterior. Os campos *_ant
// do JSON só servem à DETECÇÃO de alertas (comum.ts). Com corte (d.ate = '22:00', relatório das
// 22h do próprio dia) o cabeçalho diz "Dados de hoje até 22:00"; sem corte, o dia inteiro.
//
// Layout: A4 retrato (595×842 pt), margens de 40 pt, grade de 8 pt, sempre 2 páginas.
//   1. Visão do dia — faixa de cabeçalho (com o período dos dados), 4 KPIs do dia, alertas por
//      gravidade (crítico × atenção; com mais de 4, lista compacta de 2 linhas cada), tabela de
//      campanhas (melhor tráfego no título da seção e realçado na linha) e gráfico por campanha
//      — entradas × seguiram elegíveis — com ALTURA FIXA (as mensagens atrasadas aparecem
//      empilhadas na barra de entradas, em âmbar).
//   2. Detalhe — não elegíveis do dia: "Quem marcou" (o robô e cada pessoa, com barras; Total =
//      total do dia) ao lado de "Por quê" (todos os motivos somando as campanhas; robô × equipe
//      na barra); robô por campanha (terminaram + onde pararam: 1ª pergunta, nome, CPF,
//      [benefício], recusaram e ATENDENTE — as colunas somam começaram − terminaram), equipe
//      (com a coluna NÃO ELEGÍVEIS = os mesmos números do "Quem marcou") e "como ler este
//      relatório". O robô conta SÓ lead novo (quem já tinha falado com a CAF antes do dia não
//      entra). Por campanha, os não elegíveis e o motivo principal ficam na tabela da página 1.
//
// NÃO ELEGÍVEL nunca vira a sigla "NE" no papel (pedido do dono, 29/10): títulos, colunas,
// legendas e o "como ler" escrevem "não elegível"/"não elegíveis" (conferido nos testes).
// Cada página é MEDIDA antes de desenhar: se não couber, aperta o espaçamento (DENSIDADES); se
// ainda faltar espaço, o gráfico vai para a página 2 no lugar do "como ler" e SÓ ENTÃO os alertas
// viram lista compacta (o fato nunca é cortado) — o gráfico nunca some. Nada passa do rodapé,
// nada se sobrepõe.
//
// MENSAGENS ATRASADAS (reinjetadas): entradas que eram mensagens antigas de um número que
// estava desconectado. Elas distorcem o dia, então o PDF mostra sempre as duas leituras:
// o número cru e o dia SEM as atrasadas (em âmbar). "Seguiram elegíveis" usa
// aproveitaveis_novas (só clientes novos), que é a mesma régua do melhor tráfego.
//
// JÁ ESTAVAM NO SISTEMA (dono, 30/10): quem já tinha entrado antes e voltou pela mensagem do
// anúncio CONTA nas entradas — o Gerenciador de Anúncios conta essas pessoas —, sempre com aviso
// em azul: a linha do cartão Entradas ("N já estavam no sistema"), a etiqueta da campanha, a nota
// embaixo da tabela (por qual tráfego cada grupo tinha entrado antes e, quando alguma entrada veio
// sem a mensagem do anúncio, quantos vieram pelo anúncio: o número que bate com o Gerenciador) e
// a parte azul-clara da barra de entradas. "Seguiram elegíveis" e o melhor tráfego continuam só
// com os clientes novos.
//
// ENTREGAS DO ROBÔ (dono, 30/10: "quanto ele tá concluindo, quanto ele tá entregando"; a mesma
// régua do Dashboard, dash_v5_robo): o cartão Robô concluiu diz quantos o robô entregou à equipe
// e quantos desses seguem elegíveis; a seção do robô na página 2 ganha o tempo até entregar
// (mediana) no título e a coluna SEGUEM ELEGÍVEIS. JSON antigo (sem as entregas) sai como antes.
//
// Fontes padrão do PDF (Helvetica / Helvetica-Bold, codificação WinAnsi): todo texto passa por
// winAnsi() antes de ser medido ou desenhado — emoji some; "≥", "▲", "─"… (de rótulos do banco)
// viram texto.
//
// Privacidade: só contagens, nomes da equipe e motivos. Nada de cliente (o JSON nem traz).

import { PDFDocument, StandardFonts, rgb } from 'npm:pdf-lib@1.17.1';
import type { Color, PDFFont, PDFPage } from 'npm:pdf-lib@1.17.1';
import {
  type Alerta, type AvaliacaoDados, type CampanhaAval, type LacunaAval, type PessoaAval,
  BASE_MIN_PCT, FIM_DO_DIA,
  caiuForte, codigoMotivo, ddmm, desconectado, desde, diasZerada, diaSemanaTitulo, diretasDe, duracaoCurta, estadoDosNumerosConhecido,
  horaCheia, lacunaExpediente, lacunaNoHorario, limpar, listarAlertas, minutos, motivosDoDia, n0, neCampanhasDe, nivelZerada,
  novasDe, num, ondePararam, ordenarCampanhas, ordenarEquipe, origensRetorno, pct, peloAnuncioDe, plural, quemMarcou,
  reinjetadasDe, retornosDe, rotulo, rotuloMotivoDia, somaReinjetadas, somaRetornos, temEntregasRobo, zeradaDoisDias,
} from './comum.ts';

// ————— página, grade e paleta —————

const LARG = 595;
const ALT = 842;
const MARGEM = 40;
const UTIL = LARG - 2 * MARGEM; // 515
/** Fio do rodapé; o conteúdo termina pelo menos 12 pt acima dele. */
const TOPO_RODAPE = ALT - 30;
const FIM = TOPO_RODAPE - 12;
/** Altura da maiúscula da Helvetica (em). Todo texto é posicionado pelo TOPO da maiúscula. */
const CAP = 0.718;
const ALT_FAIXA = 80;
const ALT_FAIXA_2 = 40;
const PAGINAS = 2;
/** Altura FIXA do bloco do gráfico (com o título da seção): o leiaute não muda de um dia pro outro. */
const GRAFICO_H = 150;
/** Acima disto os alertas viram lista compacta (2 linhas cada). */
const MAX_CARTOES = 4;
/** Campanha cuja maioria das entradas foi de mensagens atrasadas (distorce o robô). */
const FRACAO_ATRASO = 0.5;

function hex(h: string): Color {
  const n = parseInt(h.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const COR = {
  navy: hex('#0F2A44'),
  azul: hex('#2563EB'),
  verde: hex('#15803D'),
  vermelho: hex('#B91C1C'),
  ambar: hex('#B45309'),
  g900: hex('#111827'),
  g700: hex('#374151'),
  g600: hex('#4B5563'),
  g400: hex('#9CA3AF'),
  borda: hex('#E5E7EB'),
  cartao: hex('#F8FAFC'),
  branco: hex('#FFFFFF'),
  zebra: hex('#F8FAFC'),
  total: hex('#F1F5F9'),
  trilho: hex('#E2E8F0'),
  grade: hex('#EEF1F5'),
  cinza300: hex('#CBD5E1'),
  /** Barra "Seguiram elegíveis" do gráfico. */
  verdeBarra: hex('#16A34A'),
  /** #F59E0B a 35% sobre branco: a parte atrasada da barra do gráfico. */
  atraso: hex('#FCDDAA'),
  /** #2563EB a 40% sobre branco: quem já estava no sistema, no topo da barra de entradas. */
  jaEstavam: hex('#A8C1F7'),
  equipeBarra: hex('#7FA2E6'),
  verdeFundo: hex('#F0FDF4'),
  verdeSelo: hex('#DCFCE7'),
  vermFundo: hex('#FEF2F2'),
  vermSelo: hex('#FEE2E2'),
  ambarSelo: hex('#FEF3C7'),
  faixaRotulo: hex('#8FB3E8'),
  faixaTexto: hex('#B9C8DA'),
};

/** Espaçamentos por nível: o primeiro que couber vence. */
interface Densidade {
  gap: number; hCamp: number; hCabCamp: number; hTotCamp: number;
  /** maxMot: linhas de cada painel (Quem marcou, Por quê); passoLista: altura de cada linha. */
  maxMot: number; passoLista: number; hRobo: number; hEquipe: number; maxPessoas: number;
  /** Respiro acima e abaixo de cada alerta da lista compacta. */
  padLista: number;
}
const DENSIDADES: Densidade[] = [
  { gap: 20, hCamp: 30, hCabCamp: 26, hTotCamp: 26, maxMot: 6, passoLista: 16, hRobo: 26, hEquipe: 22, maxPessoas: 12, padLista: 7 },
  { gap: 18, hCamp: 28, hCabCamp: 26, hTotCamp: 26, maxMot: 6, passoLista: 15, hRobo: 24, hEquipe: 20, maxPessoas: 12, padLista: 6.5 },
  { gap: 14, hCamp: 28, hCabCamp: 24, hTotCamp: 24, maxMot: 6, passoLista: 14, hRobo: 22, hEquipe: 18, maxPessoas: 12, padLista: 6 },
  { gap: 12, hCamp: 26, hCabCamp: 24, hTotCamp: 22, maxMot: 6, passoLista: 13, hRobo: 21, hEquipe: 17, maxPessoas: 12, padLista: 5 },
];

// ————— texto seguro para WinAnsi —————

const CP1252_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const WINANSI = new Set<number>([
  ...Array.from({ length: 0x7e - 0x20 + 1 }, (_, i) => 0x20 + i),
  ...Array.from({ length: 0xff - 0xa0 + 1 }, (_, i) => 0xa0 + i),
  ...[...CP1252_EXTRA].map((ch) => ch.codePointAt(0) ?? 0x20),
]);
/** Símbolos fora do WinAnsi com tradução legível (nada de "->" ou ">=" com cara de código). */
const TROCAS: Record<string, string> = {
  '→': ' – ', '←': ' – ', '⇒': ' – ', '↑': '+', '↓': '–', '▲': '+', '▼': '–', '△': '+', '▽': '–',
  '≥': 'a partir de ', '≤': 'até ', '≠': 'diferente de ', '−': '–', '‐': '-', '‑': '-', '‒': '–', '―': '—',
  '─': '–', '━': '–', '│': '|', '┃': '|', '✓': '', '✔': '', '✗': 'x', '✘': 'x', '★': '*', '☆': '*',
  '\u00A0': ' ', '\u2007': ' ', '\u2009': ' ', '\u200A': ' ', '\u202F': ' ', '\u2002': ' ', '\u2003': ' ',
  '\u200B': '', '\u200C': '', '\u200D': '', '\uFE0F': '', '\uFEFF': '', '\u00AD': '',
};

/**
 * Deixa o texto desenhável pela Helvetica padrão (WinAnsi): troca setas/símbolos conhecidos por
 * texto, tira acento só de letra fora do WinAnsi (ă → a) e remove o resto (emoji, caixa…).
 * Espaço que sobra nas pontas por causa de um caractere removido também sai ('Andrius ✅' →
 * 'Andrius'); o espaço que JÁ estava na ponta do original fica (' (38)' continua ' (38)').
 */
export function winAnsi(s: unknown): string {
  const orig = String(s ?? '').normalize('NFC').replace(/[\r\n\t\v\f]+/g, ' ');
  let out = '';
  for (const ch of orig) {
    const cp = ch.codePointAt(0) ?? 0;
    const troca = TROCAS[ch];
    if (troca !== undefined) {
      out += troca;
      continue;
    }
    if (WINANSI.has(cp)) {
      out += ch;
      continue;
    }
    const base = ch.normalize('NFKD').replace(/\p{M}/gu, '');
    if (base && [...base].every((b) => WINANSI.has(b.codePointAt(0) ?? 0))) out += base;
  }
  let r = out.replace(/ {2,}/g, ' ');
  if (!/^\s/.test(orig)) r = r.trimStart();
  if (!/\s$/.test(orig)) r = r.trimEnd();
  return r;
}

// ————— datas —————

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** '2026-10-27' → 'Terça-feira, 27 de outubro de 2026'. */
export function dataPorExtenso(iso: string): string {
  const [a, m, d] = String(iso ?? '').split('-').map(Number);
  const mes = MESES[(m || 1) - 1] ?? '';
  return `${diaSemanaTitulo(iso)}, ${d} de ${mes} de ${a}`;
}

/** '2026-10-20' → '20/10/2026' ('' se não for data). */
const dataBr = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

/** gerado_em (ISO, qualquer fuso) → 'dd/mm/aaaa hh:mm' em Brasília (UTC−3, sem horário de verão). */
export function geradoEmBrt(iso?: string | null): string {
  if (!iso) return '';
  const ms = Date.parse(String(iso).replace(/(\.\d{3})\d+/, '$1'));
  if (!Number.isFinite(ms)) return '';
  const t = new Date(ms - 3 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(t.getUTCDate())}/${p(t.getUTCMonth() + 1)}/${t.getUTCFullYear()} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`;
}

/** Nome do anexo: 'Relatorio-diario-CAF-2026-10-27.pdf' (sem acento, seguro pra WhatsApp). */
export function nomeArquivoPdf(d: Pick<AvaliacaoDados, 'dia'>): string {
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(String(d?.dia ?? '')) ? d.dia : String(d?.dia ?? 'sem-data').replace(/[^0-9A-Za-z-]/g, '');
  return `Relatorio-diario-CAF-${dia || 'sem-data'}.pdf`;
}

// ————— primitivas de desenho (coordenadas de cima pra baixo) —————

/** pg = null → só mede (nada é desenhado). log → cada texto DESENHADO é anotado (conferência nos testes). */
interface Ctx { pg: PDFPage | null; f: PDFFont; fb: PDFFont; log?: string[] }

interface Estilo { tam: number; negrito?: boolean; cor?: Color; alinhar?: 'esq' | 'dir' | 'centro'; max?: number; espaco?: number }
interface Trecho { t: string; negrito?: boolean; cor?: Color; tam?: number }

const soma = (xs: number[]): number => xs.reduce((s, v) => s + v, 0);
const medir = (c: Ctx): Ctx => ({ ...c, pg: null });

/**
 * Largura de um texto JÁ em WinAnsi, glifo a glifo e SEM kerning: o drawText do pdf-lib não aplica
 * kerning, mas o widthOfTextAtSize aplica — numa linha longa a diferença passa de 3 pt e o trecho
 * seguinte encavala. Cache por fonte (largura em 1000 unidades).
 */
const LARG_GLIFO = new WeakMap<PDFFont, Map<string, number>>();
function larguraFonte(fonte: PDFFont, t: string, tam: number): number {
  let m = LARG_GLIFO.get(fonte);
  if (!m) LARG_GLIFO.set(fonte, (m = new Map()));
  let w = 0;
  for (const ch of t) {
    let v = m.get(ch);
    if (v === undefined) m.set(ch, (v = fonte.widthOfTextAtSize(ch, 1000)));
    w += v;
  }
  return (w * tam) / 1000;
}

function largura(c: Ctx, s: string, tam: number, negrito = false, espaco = 0): number {
  const t = winAnsi(s);
  return larguraFonte(negrito ? c.fb : c.f, t, tam) + Math.max(0, t.length - 1) * espaco;
}

/** Corta com "…" até caber em max. */
function cortar(c: Ctx, s: string, tam: number, negrito: boolean, max: number, espaco = 0): string {
  let t = winAnsi(s);
  if (largura(c, t, tam, negrito, espaco) <= max) return t;
  while (t.length > 0 && largura(c, `${t.trimEnd()}…`, tam, negrito, espaco) > max) t = t.slice(0, -1);
  return t.trimEnd() ? `${t.trimEnd()}…` : '';
}

/** Desenha uma linha de texto com o topo da maiúscula em `topo`. Devolve a largura. */
function txt(c: Ctx, s: string, x: number, topo: number, e: Estilo): number {
  const esp = e.espaco ?? 0;
  const t = e.max != null ? cortar(c, s, e.tam, !!e.negrito, e.max, esp) : winAnsi(s);
  const w = largura(c, t, e.tam, !!e.negrito, esp);
  if (!c.pg || !t) return w;
  c.log?.push(t);
  const x0 = e.alinhar === 'dir' ? x - w : e.alinhar === 'centro' ? x - w / 2 : x;
  const fonte = e.negrito ? c.fb : c.f;
  const y = ALT - topo - CAP * e.tam;
  const color = e.cor ?? COR.g900;
  if (!esp) {
    c.pg.drawText(t, { x: x0, y, size: e.tam, font: fonte, color });
  } else {
    let xx = x0;
    for (const ch of t) {
      c.pg.drawText(ch, { x: xx, y, size: e.tam, font: fonte, color });
      xx += larguraFonte(fonte, ch, e.tam) + esp;
    }
  }
  return w;
}

/** Trechos na mesma linha (linhas de base alinhadas). max → corta o último trecho com "…". */
function trechos(
  c: Ctx, ts: Trecho[], x: number, topo: number, tam: number,
  alinhar: 'esq' | 'dir' | 'centro' = 'esq', corPadrao: Color = COR.g600, max?: number,
): number {
  let partes = ts.filter((p) => p.t);
  let ws = partes.map((p) => largura(c, p.t, p.tam ?? tam, p.negrito));
  if (max != null && soma(ws) > max) {
    const out: Trecho[] = [];
    let usado = 0;
    for (let i = 0; i < partes.length; i++) {
      if (usado + ws[i] <= max) {
        out.push(partes[i]);
        usado += ws[i];
        continue;
      }
      const resto = cortar(c, partes[i].t, partes[i].tam ?? tam, !!partes[i].negrito, max - usado);
      if (resto && resto !== '…') out.push({ ...partes[i], t: resto });
      break;
    }
    partes = out;
    ws = partes.map((p) => largura(c, p.t, p.tam ?? tam, p.negrito));
  }
  const total = soma(ws);
  let xx = alinhar === 'dir' ? x - total : alinhar === 'centro' ? x - total / 2 : x;
  partes.forEach((p, i) => {
    const t2 = p.tam ?? tam;
    txt(c, p.t, xx, topo + (tam - t2) * CAP, { tam: t2, negrito: p.negrito, cor: p.cor ?? corPadrao });
    xx += ws[i];
  });
  return total;
}

/** Quebra em linhas por palavra; a 1ª linha pode ter largura própria (max1). */
function quebrar(c: Ctx, s: string, tam: number, negrito: boolean, max: number, max1 = max): string[] {
  const palavras = winAnsi(s).split(' ').filter(Boolean);
  const linhas: string[] = [];
  let atual = '';
  for (const p of palavras) {
    const lim = linhas.length === 0 ? max1 : max;
    const tent = atual ? `${atual} ${p}` : p;
    if (largura(c, tent, tam, negrito) <= lim) {
      atual = tent;
      continue;
    }
    if (atual) linhas.push(atual);
    const lim2 = linhas.length === 0 ? max1 : max;
    atual = largura(c, p, tam, negrito) <= lim2 ? p : cortar(c, p, tam, negrito, lim2);
  }
  if (atual) linhas.push(atual);
  return linhas;
}

type Raios = [number, number, number, number]; // sup-esq, sup-dir, inf-dir, inf-esq

function caminhoRet(x: number, t: number, w: number, h: number, r: Raios): string {
  const [a, b, cc, dd] = r.map((v) => Math.max(0, Math.min(v, w / 2, h / 2)));
  const f = (v: number) => Number(v.toFixed(3));
  return [
    `M ${f(x + a)} ${f(t)}`, `H ${f(x + w - b)}`, b ? `A ${b} ${b} 0 0 1 ${f(x + w)} ${f(t + b)}` : '',
    `V ${f(t + h - cc)}`, cc ? `A ${cc} ${cc} 0 0 1 ${f(x + w - cc)} ${f(t + h)}` : '',
    `H ${f(x + dd)}`, dd ? `A ${dd} ${dd} 0 0 1 ${f(x)} ${f(t + h - dd)}` : '',
    `V ${f(t + a)}`, a ? `A ${a} ${a} 0 0 1 ${f(x + a)} ${f(t)}` : '', 'Z',
  ].filter(Boolean).join(' ');
}

function ret(c: Ctx, x: number, t: number, w: number, h: number, o: { fundo?: Color; borda?: Color; esp?: number; raio?: number | Raios }) {
  if (!c.pg || w <= 0 || h <= 0) return;
  const r: Raios = o.raio == null ? [0, 0, 0, 0] : typeof o.raio === 'number' ? [o.raio, o.raio, o.raio, o.raio] : o.raio;
  const opts: { color?: Color; borderColor?: Color; borderWidth?: number } = {};
  if (o.fundo) opts.color = o.fundo;
  if (o.borda) {
    opts.borderColor = o.borda;
    opts.borderWidth = o.esp ?? 0.75;
  }
  if (!opts.color && !opts.borderColor) return;
  if (r.every((v) => v === 0)) {
    c.pg.drawRectangle({ x, y: ALT - t - h, width: w, height: h, ...opts, borderWidth: opts.borderWidth ?? 0 });
  } else {
    c.pg.drawSvgPath(caminhoRet(x, t, w, h, r), { x: 0, y: ALT, ...opts });
  }
}

function fio(c: Ctx, x1: number, t1: number, x2: number, t2: number, cor: Color = COR.borda, esp = 0.75) {
  if (!c.pg) return;
  c.pg.drawLine({ start: { x: x1, y: ALT - t1 }, end: { x: x2, y: ALT - t2 }, thickness: esp, color: cor });
}

function bola(c: Ctx, cx: number, ct: number, r: number, cor: Color) {
  if (!c.pg) return;
  c.pg.drawCircle({ x: cx, y: ALT - ct, size: r, color: cor });
}

function estrela(c: Ctx, cx: number, ct: number, r: number, cor: Color) {
  if (!c.pg) return;
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push(`${(cx + rr * Math.cos(ang)).toFixed(2)} ${(ct + rr * Math.sin(ang)).toFixed(2)}`);
  }
  c.pg.drawSvgPath(`M ${pts.join(' L ')} Z`, { x: 0, y: ALT, color: cor });
}

const TAM_SELO = 7;
const ESP_SELO = 0.5;
const larguraSelo = (c: Ctx, s: string): number => largura(c, s, TAM_SELO, true, ESP_SELO) + 12;

/** Selo (pílula) com texto em caixa alta. Devolve a largura. */
function selo(c: Ctx, s: string, x: number, topo: number, cor: Color, fundo: Color, alinhar: 'esq' | 'dir' = 'esq'): number {
  const padX = 6, h = 14;
  const w = larguraSelo(c, s);
  const x0 = alinhar === 'dir' ? x - w : x;
  ret(c, x0, topo, w, h, { fundo, raio: h / 2 });
  txt(c, s, x0 + padX, topo + (h - TAM_SELO * CAP) / 2, { tam: TAM_SELO, negrito: true, cor, espaco: ESP_SELO });
  return w;
}

/** Legenda (quadradinho + texto), da direita pra esquerda. */
function legenda(c: Ctx, itens: { cor: Color; t: string }[], xDir: number, topo: number, tam = 8) {
  let x = xDir;
  for (const it of [...itens].reverse()) {
    const w = largura(c, it.t, tam);
    txt(c, it.t, x, topo, { tam, cor: COR.g600, alinhar: 'dir' });
    x -= w + 5;
    ret(c, x - 7, topo + (tam * CAP - 7) / 2, 7, 7, { fundo: it.cor, raio: 1.5 });
    x -= 7 + 14;
  }
}

/** Título de seção (11 pt) + metadado à direita (com estrela opcional) + fio. Devolve o topo do conteúdo. */
function secao(c: Ctx, titulo: string, topo: number, direita?: Trecho[], estrelaCor?: Color): number {
  const wT = txt(c, titulo, MARGEM, topo, { tam: 11, negrito: true, cor: COR.navy });
  if (direita?.length) {
    const tTopo = topo + (11 - 8.5) * CAP;
    const max = UTIL - wT - 24 - (estrelaCor ? 12 : 0);
    const w = trechos(c, direita, MARGEM + UTIL, tTopo, 8.5, 'dir', COR.g600, max);
    if (estrelaCor && w > 0) estrela(c, MARGEM + UTIL - w - 7, tTopo + 8.5 * CAP / 2, 4, estrelaCor);
  }
  fio(c, MARGEM, topo + 16, MARGEM + UTIL, topo + 16, COR.borda, 0.75);
  return topo + 24;
}

// ————— números derivados —————

type CampanhaPdf = CampanhaAval & { aproveitaveis_novas?: number | null };

/** Rótulo da campanha pronto pro desenho (sem marcador do WhatsApp, sem emoji, sem espaço sobrando). */
const rot = (cp: CampanhaAval): string => winAnsi(rotulo(cp)).replace(/ +([:;,.!?)])/g, '$1');

/** "57%" com base ≥ 10; "2 de 2" com base 1–9; "—" sem base. */
function taxaOuFracao(parte: number, base: number): string {
  const p = n0(parte), b = n0(base);
  if (b <= 0) return '—';
  return b >= BASE_MIN_PCT ? `${pct(p, b)}%` : `${num(p)} de ${num(b)}`;
}

/** 'Empréstimo · Antônio' → 'Antônio' (o que vem depois do último "·"). */
export function nomeCurto(r: string): string {
  const partes = winAnsi(limpar(r)).split('·').map((p) => p.trim()).filter(Boolean);
  return partes[partes.length - 1] ?? winAnsi(limpar(r));
}

/** A campanha traz aproveitaveis_novas E tem mensagens atrasadas → a régua é a dos clientes novos. */
const usaNovas = (cp: CampanhaAval): boolean =>
  reinjetadasDe(cp) > 0 && (cp as CampanhaPdf).aproveitaveis_novas != null;

/**
 * "Seguiram elegíveis": só CLIENTES NOVOS (quem já estava no sistema não abre oportunidade nova, então
 * não entra nem na conta nem na base). Com mensagens atrasadas, sobre as entradas novas sem elas
 * (novos − reinjetadas); atrasados = clientes das atrasadas que seguem elegíveis.
 */
export function elegiveisDe(cp: CampanhaAval): { ap: number; base: number; atrasados: number } {
  if (usaNovas(cp)) {
    const novas = n0((cp as CampanhaPdf).aproveitaveis_novas);
    return {
      ap: novas,
      base: Math.max(0, novasDe(cp) - reinjetadasDe(cp)),
      atrasados: Math.max(0, n0(cp.aproveitaveis) - novas),
    };
  }
  return { ap: n0(cp.aproveitaveis), base: novasDe(cp), atrasados: 0 };
}

/** A maioria dos clientes novos da campanha era mensagem atrasada (o robô dela, que só conta novos, fica distorcido). */
const maioriaAtrasada = (cp: CampanhaAval): boolean =>
  novasDe(cp) > 0 && reinjetadasDe(cp) / novasDe(cp) >= FRACAO_ATRASO;

/** Rótulo curto do motivo (coluna MOTIVO PRINCIPAL da página 1); o resto como na lista "Por quê". */
const MOTIVO_CURTO: Record<string, string> = {
  sem_beneficio_inss: 'Sem benefício INSS',
  sem_emprestimo_banco: 'Sem empréstimo nas 5',
  nao_mora_rs: 'Fora do RS',
  sem_interesse: 'Sem interesse',
  muitos_processos: 'Muitos processos',
};

function motivoCurto(m: { motivo?: string | null; rotulo?: string | null }): string {
  const cod = codigoMotivo(m);
  return (cod && MOTIVO_CURTO[cod]) || rotuloMotivoDia(cod, m.rotulo);
}

// ————— alertas: texto —————

/** 163 → '2h43'; 120 → '2h'; 45 → '45 min'. */
export function duracao(min: number): string {
  const m = Math.max(0, Math.round(n0(min)));
  const h = Math.floor(m / 60), r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h}h` : `${h}h${String(r).padStart(2, '0')}`;
}

/**
 * Minutos da lacuna dentro do expediente (08:00–20:00). O banco manda horas_expediente com 1 casa
 * (2,7 h = 2h42); quando a conta exata pelo HH:MM (10:43 − 08:00 = 2h43) está a até 6 min dele, vale
 * a exata — é a mesma medida, sem o arredondamento.
 */
function minutosExpediente(l: LacunaAval | null | undefined): number {
  if (!l) return 0;
  const banco = lacunaExpediente(l), exato = lacunaNoHorario(l);
  return exato > 0 && Math.abs(exato - banco) <= 6 ? exato : banco;
}

export interface TextoAlerta {
  /** '<sujeito> — <problema>' (ex.: 'Juros abusivos · Andrius — poucas entradas'). */
  titulo: string;
  /** Campanha (ou 'Sistema') e o problema, separados: a lista compacta corta só o sujeito. */
  sujeito: string;
  problema: string;
  fato: string;
  /** 'Ação' = o que fazer (número, anúncio); 'Leitura' = como ler o número distorcido do dia. */
  tipoLinha: 'Ação' | 'Leitura';
  linha: string;
}

const alertaTexto = (sujeito: string, problema: string, fato: string, tipoLinha: 'Ação' | 'Leitura', linha: string): TextoAlerta =>
  ({ titulo: `${sujeito} — ${problema}`, sujeito, problema, fato, tipoLinha, linha });

/** Título curto + fato com números DO DIA + ação/leitura, a partir do alerta estruturado. */
export function textoAlerta(a: Alerta, d: AvaliacaoDados): TextoAlerta {
  const camp = winAnsi(limpar(a.campanha ?? '')) || 'Campanha';
  const e = n0(a.entradas);
  switch (a.tipo) {
    case 'desconectado':
      return alertaTexto(camp, 'número desconectado',
        `O número estava fora do ar quando o relatório foi gerado. Entradas no dia: ${num(e)}.`,
        'Ação', 'reconectar o número; os clientes deste anúncio não estão chegando.');
    case 'zerada': {
      const n = Math.max(2, n0(a.dias_sem_entrada ?? 2));
      return alertaTexto(camp, `sem entradas há ${num(n)} dias`, a.ultima_entrada ? `Última entrada: ${ddmm(a.ultima_entrada)}.` : '',
        'Ação', 'verificar o número e o anúncio.');
    }
    case 'queda': {
      // a detecção compara com o dia anterior (comum.ts); o texto fala só do dia
      const quanto = e <= 0 ? 'Nenhuma entrada' : `Só ${num(e)} ${plural(e, 'entrada', 'entradas')}`;
      return alertaTexto(camp, 'poucas entradas', `${quanto} no dia.`, 'Ação', 'verificar se o anúncio está ativo.');
    }
    case 'atrasadas': {
      const r = n0(a.reinjetadas);
      const rTotal = somaReinjetadas(d.campanhas ?? []);
      const sem = n0(a.total_sem_atrasadas);
      const fato = e === 1 && r === 1
        ? 'O único cliente do dia escreveu com o número fora do ar e só entrou no sistema depois.'
        : `${num(r)} das ${num(e)} entradas ${plural(r, 'escreveu', 'escreveram')} com o número fora do ar e só ${plural(r, 'entrou', 'entraram')} no sistema depois.`;
      const quem = rTotal > r ? `sem os ${num(rTotal)} do número fora do ar (todas as campanhas)` : `sem ${plural(r, 'ele', 'eles')}`;
      return alertaTexto(camp, 'clientes do número fora do ar', fato,
        'Leitura', `${quem}, o dia teve ${num(sem)} ${plural(sem, 'entrada', 'entradas')}.`);
    }
    case 'lacuna': {
      const de = a.de ?? '00:00', ate = a.ate ?? '';
      const quando = minutos(ate) >= FIM_DO_DIA ? `${desde(de)} até a meia-noite` : `${desde(de)} às ${ate}`;
      const l: LacunaAval = d.lacuna && d.lacuna.de === a.de && d.lacuna.ate === a.ate ? d.lacuna : { de, ate, horas: 0 };
      const exp = minutosExpediente(l);
      return alertaTexto('Sistema', 'sem mensagens registradas',
        `Nenhuma mensagem de cliente ${quando}${exp > 0 ? ` (${duracao(exp)} dentro do expediente)` : ''}.`,
        'Leitura', `os números ${a.periodo ?? 'do dia'} podem estar incompletos.`);
    }
    default:
      return alertaTexto(camp, 'alerta', '', 'Leitura', '');
  }
}

/** Crítico primeiro; dentro do nível, a ordem de listarAlertas. */
const alertasOrdenados = (d: AvaliacaoDados): Alerta[] =>
  listarAlertas(d).map((a, i) => ({ a, i }))
    .sort((x, y) => (x.a.nivel === y.a.nivel ? x.i - y.i : x.a.nivel === 'critico' ? -1 : 1))
    .map((x) => x.a);

// ————— página 1 · cabeçalho —————

/**
 * Período dos dados (cabeçalho da página 1): com corte, "Dados de hoje até 22:00 (horário de
 * Brasília)"; sem corte, "Dados de 28/10, das 00:00 às 23:59 (horário de Brasília)".
 */
export function periodoDados(d: Pick<AvaliacaoDados, 'dia' | 'ate'>): string {
  const ate = horaCheia(d.ate);
  return ate
    ? `Dados de hoje até ${ate} (horário de Brasília)`
    : `Dados de ${ddmm(d.dia)}, das 00:00 às 23:59 (horário de Brasília)`;
}

function faixaPrincipal(c: Ctx, d: AvaliacaoDados) {
  ret(c, 0, 0, LARG, ALT_FAIXA, { fundo: COR.navy });
  ret(c, 0, ALT_FAIXA, LARG, 3, { fundo: COR.azul });
  txt(c, 'CENTRAL DE ASSESSORIA FINANCEIRA', MARGEM, 26, { tam: 7.5, negrito: true, cor: COR.faixaRotulo, espaco: 1.1 });
  txt(c, 'Relatório diário', MARGEM, 39, { tam: 22, negrito: true, cor: COR.branco });
  txt(c, dataPorExtenso(d.dia), LARG - MARGEM, 31, { tam: 11, negrito: true, cor: COR.branco, alinhar: 'dir', max: 280 });
  txt(c, periodoDados(d), LARG - MARGEM, 48.5, { tam: 8.5, cor: COR.faixaTexto, alinhar: 'dir', max: 280 });
}

function tituloPagina(c: Ctx, titulo: string, topo: number, direita?: string): number {
  txt(c, titulo, MARGEM, topo, { tam: 16, negrito: true, cor: COR.navy });
  if (direita) txt(c, direita, LARG - MARGEM, topo + (16 - 8.5) * CAP, { tam: 8.5, cor: COR.g400, alinhar: 'dir', max: 300 });
  return topo + 26;
}

// ————— página 1 · KPIs —————

interface Kpi { rot: string; val: string; sub: Trecho[]; extra?: string; corExtra?: Color }

/** Texto da 2ª linha (âmbar) do cartão Entradas: o dia sem as mensagens atrasadas. */
function linhaSemAtrasadas(d: AvaliacaoDados, cs: CampanhaAval[]): string | undefined {
  const rT = somaReinjetadas(cs);
  if (rT <= 0) return undefined;
  return `${num(Math.max(0, n0(d.totais?.entradas) - rT))} sem ${plural(rT, 'o', 'os')} ${num(rT)} fora do ar`;
}

/** 2ª linha (âmbar) do cartão Robô: a taxa sem as campanhas com maioria de mensagens atrasadas. */
function linhaRoboSemAtraso(d: AvaliacaoDados, cs: CampanhaAval[]): string | undefined {
  const fora = cs.filter(maioriaAtrasada);
  if (!fora.length) return undefined;
  const ent = n0(d.totais?.robo_entraram) - soma(fora.map((cp) => n0(cp.robo?.entraram)));
  const ter = n0(d.totais?.robo_terminaram) - soma(fora.map((cp) => n0(cp.robo?.terminaram)));
  if (ent <= 0) return undefined;
  const quem = fora.length === 1 ? nomeCurto(rot(fora[0])) : `as ${fora.length} fora do ar`;
  return `sem ${quem}: ${taxaOuFracao(Math.max(0, ter), ent)}`;
}

/** Não elegíveis do dia por quem marcou: "robô 40 · equipe 23" (nao_elegiveis_quem; equipe = soma das pessoas). */
export function linhaNaoElegiveisQuem(d: AvaliacaoDados): string {
  const q = quemMarcou(d);
  return `robô ${num(q.robo)} · equipe ${num(q.total - q.robo)}`;
}

/** 4 cartões só com o dia: número grande + uma linha de contexto do próprio dia (+ âmbar, se distorcido). */
function blocoKpis(c: Ctx, d: AvaliacaoDados, cs: CampanhaAval[], topo: number): number {
  const t = d.totais;
  const rEnt = n0(t.robo_entraram), rTer = n0(t.robo_terminaram);
  // entregas do robô (JSON novo): quantos ele passou à equipe e quantos desses seguem elegíveis;
  // a linha âmbar do dia distorcido (maioria do número fora do ar) tem prioridade sobre a verde
  const entregas = temEntregasRobo(d) && rEnt > 0;
  const rEntg = n0(t.robo_entregues), rEleg = n0(t.robo_entregues_elegiveis);
  const roboAtraso = linhaRoboSemAtraso(d, cs);
  const roboExtra = roboAtraso ?? (entregas && rEntg > 0 ? `${num(rEleg)} ${plural(rEleg, 'segue elegível', 'seguem elegíveis')}` : undefined);
  const nCamp = cs.length;
  const ja = somaRetornos(cs);
  const itens: Kpi[] = [
    {
      rot: 'ENTRADAS', val: num(t.entradas),
      // quem já estava no sistema conta nas entradas: o aviso fica no próprio cartão
      sub: ja > 0
        ? [{ t: `${num(ja)} já ${plural(ja, 'estava', 'estavam')} no sistema`, cor: COR.azul }]
        : [{ t: nCamp ? `${num(nCamp)} ${plural(nCamp, 'campanha', 'campanhas')}` : 'nenhuma campanha' }],
      extra: linhaSemAtrasadas(d, cs),
    },
    { rot: 'FECHADOS', val: num(t.fechados), sub: [{ t: 'no dia' }] },
    { rot: 'NÃO ELEGÍVEIS', val: num(t.ne), sub: [{ t: linhaNaoElegiveisQuem(d) }] },
    {
      rot: 'ROBÔ CONCLUIU',
      val: rEnt >= BASE_MIN_PCT ? `${pct(rTer, rEnt)}%` : rEnt > 0 ? `${num(rTer)} de ${num(rEnt)}` : '—',
      sub: [{
        t: entregas ? `${num(rEntg)} ${plural(rEntg, 'entregue', 'entregues')} à equipe`
          : rEnt >= BASE_MIN_PCT ? `${num(rTer)} de ${num(rEnt)}` : rEnt > 0 ? 'terminaram o fluxo' : 'ninguém começou o fluxo',
      }],
      extra: roboExtra,
      corExtra: roboAtraso ? COR.ambar : COR.verde,
    },
  ];
  const temExtra = itens.some((it) => it.extra);
  const gap = 8, w = (UTIL - 3 * gap) / 4, h = temExtra ? 86 : 74, pad = 11;
  const larg = w - 2 * pad;
  itens.forEach((it, i) => {
    const x = MARGEM + i * (w + gap);
    ret(c, x, topo, w, h, { fundo: COR.branco, borda: COR.borda, raio: 6 });
    txt(c, it.rot, x + pad, topo + 13, { tam: 7, negrito: true, cor: COR.g600, espaco: 0.8, max: larg });
    const tamV = largura(c, it.val, 24, true) <= larg ? 24 : 18;
    txt(c, it.val, x + pad, topo + 27, { tam: tamV, negrito: true, cor: COR.navy, max: larg });
    trechos(c, it.sub, x + pad, topo + h - (temExtra ? 28 : 18), 8.5, 'esq', COR.g600, larg);
    if (it.extra) txt(c, it.extra, x + pad, topo + h - 15, { tam: 8, cor: it.corExtra ?? COR.ambar, max: larg });
  });
  return topo + h;
}

// ————— página 1 · alertas —————

const ESTILO_NIVEL = {
  critico: { cor: COR.vermelho, fundo: COR.vermFundo as Color | undefined, borda: undefined as Color | undefined, selo: COR.vermSelo, rot: 'CRÍTICO' },
  atencao: { cor: COR.ambar, fundo: COR.branco as Color | undefined, borda: COR.borda as Color | undefined, selo: COR.ambarSelo, rot: 'ATENÇÃO' },
} as const;

/** Um cartão de alerta (título · fato · ação/leitura). Devolve a altura. */
function cartaoAlerta(c: Ctx, a: Alerta, d: AvaliacaoDados, x: number, topo: number, w: number): number {
  const est = ESTILO_NIVEL[a.nivel] ?? ESTILO_NIVEL.atencao;
  const tx = textoAlerta(a, d);
  const padL = 16, padR = 12, padT = 11, padB = 11, tamT = 10, tamC = 9, passo = 13, passoT = 13;
  const larg = w - padL - padR;
  const wSelo = larguraSelo(c, est.rot);
  const titulos = quebrar(c, tx.titulo, tamT, true, larg, larg - wSelo - 8);
  if (titulos.length > 2) titulos.splice(1, titulos.length - 1, cortar(c, titulos.slice(1).join(' '), tamT, true, larg));
  const fatos = quebrar(c, tx.fato, tamC, false, larg);
  const pre = `${tx.tipoLinha}: `;
  const wPre = largura(c, pre, tamC, true);
  const linhas = quebrar(c, tx.linha, tamC, false, larg, larg - wPre);
  const nLin = fatos.length + linhas.length;
  const extraT = (titulos.length - 1) * passoT;
  const h = Math.round(padT + extraT + tamT * CAP + 7 + (nLin - 1) * passo + tamC * CAP + padB);
  if (c.pg) {
    ret(c, x, topo, w, h, { fundo: est.fundo, borda: est.borda, raio: 5 });
    ret(c, x, topo, 4, h, { fundo: est.cor, raio: [5, 0, 0, 5] });
    selo(c, est.rot, x + w - padR, topo + padT - 3.5, est.cor, est.selo, 'dir');
    titulos.forEach((l, i) => txt(c, l, x + padL, topo + padT + i * passoT, { tam: tamT, negrito: true, cor: COR.g900 }));
    let y = topo + padT + extraT + tamT * CAP + 7;
    for (const l of fatos) {
      txt(c, l, x + padL, y, { tam: tamC, cor: COR.g600 });
      y += passo;
    }
    linhas.forEach((l, i) => {
      if (i === 0) {
        txt(c, pre, x + padL, y, { tam: tamC, negrito: true, cor: est.cor });
        txt(c, l, x + padL + wPre, y, { tam: tamC, cor: COR.g900 });
      } else {
        txt(c, l, x + padL, y, { tam: tamC, cor: COR.g900 });
      }
      y += passo;
    });
  }
  return h;
}

/**
 * Quebra trechos com estilos diferentes em linhas de até `max` pt, por palavra (o espaço fica
 * colado no fim da palavra). Nada é cortado, salvo uma palavra sozinha maior que a linha.
 */
function quebrarTrechos(c: Ctx, ts: Trecho[], tam: number, max: number): Trecho[][] {
  const pal: Trecho[] = ts.flatMap((p) => winAnsi(p.t).replace(/\s*$/, p.t.endsWith(' ') ? ' ' : '')
    .split(/(?<= )/).filter(Boolean).map((t) => ({ ...p, t })));
  const w = (p: Trecho, fim = false) => largura(c, fim ? p.t.trimEnd() : p.t, p.tam ?? tam, p.negrito);
  const linhas: Trecho[][] = [];
  let atual: Trecho[] = [];
  let usado = 0;
  for (const p of pal) {
    if (atual.length && usado + w(p, true) > max) {
      linhas.push(atual);
      atual = [];
      usado = 0;
    }
    const q = !atual.length && w(p, true) > max ? { ...p, t: cortar(c, p.t, p.tam ?? tam, !!p.negrito, max) } : p;
    atual.push(q);
    usado += w(q);
  }
  if (atual.length) linhas.push(atual);
  // sem espaço sobrando no fim da linha; trechos vizinhos com o mesmo estilo viram um só
  return linhas.map((l) => {
    const ult = l.length - 1;
    const limpa = l.map((p, i) => (i === ult ? { ...p, t: p.t.trimEnd() } : p)).filter((p) => p.t);
    return limpa.reduce<Trecho[]>((acc, p) => {
      const ant = acc[acc.length - 1];
      if (ant && ant.negrito === p.negrito && ant.cor === p.cor && ant.tam === p.tam) ant.t += p.t;
      else acc.push({ ...p });
      return acc;
    }, []);
  });
}

const LISTA = { padX: 12, tamT: 9, tamF: 8.5, passo: 10.5, gapT: 4.5 } as const;

interface ItemLista { cor: Color; titulo: string; linhas: Trecho[][]; h: number }

/** Conteúdo e altura de cada alerta da lista compacta (título; fato + "Ação: …" no crítico, quebrados). */
function itensLista(c: Ctx, alertas: Alerta[], d: AvaliacaoDados, padY: number): ItemLista[] {
  const { padX, tamT, tamF, passo, gapT } = LISTA;
  const max = UTIL - 2 * padX - 12;
  return alertas.map((a) => {
    const est = ESTILO_NIVEL[a.nivel] ?? ESTILO_NIVEL.atencao;
    const tx = textoAlerta(a, d);
    // só o nome da campanha encolhe: o problema ("queda forte"…) sempre aparece inteiro
    const sujeito = cortar(c, tx.sujeito, tamT, true, Math.max(60, max - largura(c, ` — ${tx.problema}`, tamT, true)));
    const comAcao = a.nivel === 'critico' && !!tx.linha;
    const corpo: Trecho[] = [];
    if (tx.fato) corpo.push({ t: comAcao ? `${tx.fato} ` : tx.fato, cor: COR.g600 });
    if (comAcao) corpo.push({ t: `${tx.tipoLinha}: `, negrito: true, cor: est.cor }, { t: tx.linha, cor: COR.g900 });
    const linhas = quebrarTrechos(c, corpo, tamF, max);
    const hCorpo = linhas.length ? gapT + (linhas.length - 1) * passo + tamF * CAP : 0;
    return { cor: est.cor, titulo: `${sujeito} — ${tx.problema}`, linhas, h: Math.round(padY + tamT * CAP + hCorpo + padY) };
  });
}

/**
 * Lista compacta (dias com muitos alertas, ou quando os cartões não cabem nem com o gráfico na
 * página 2): 2 linhas por alerta — título (bolinha da cor do nível) e o fato; no crítico, a
 * mesma linha leva também "Ação: …". O fato NUNCA é cortado: se não couber, quebra de linha.
 */
function listaAlertas(c: Ctx, alertas: Alerta[], d: AvaliacaoDados, topo: number, padY: number): number {
  const { padX, tamT, tamF, passo, gapT } = LISTA;
  const x0 = MARGEM + padX + 12;
  const itens = itensLista(c, alertas, d, padY);
  const h = soma(itens.map((it) => it.h));
  ret(c, MARGEM, topo, UTIL, h, { fundo: COR.branco, borda: COR.borda, raio: 5 });
  let y = topo;
  itens.forEach((it, i) => {
    if (i > 0) fio(c, MARGEM + padX, y, MARGEM + UTIL - padX, y, COR.borda, 0.5);
    const tt = y + padY;
    bola(c, MARGEM + padX + 3, tt + tamT * CAP / 2, 3, it.cor);
    txt(c, it.titulo, x0, tt, { tam: tamT, negrito: true, cor: COR.g900, max: MARGEM + UTIL - padX - x0 });
    it.linhas.forEach((l, j) => trechos(c, l, x0, tt + tamT * CAP + gapT + j * passo, tamF, 'esq', COR.g600));
    y += it.h;
  });
  return topo + h;
}

/** Texto da lista compacta, linha a linha (conferência nos testes: o fato nunca sai cortado). */
export async function textoListaCompacta(d: AvaliacaoDados): Promise<{ titulo: string; linhas: string[] }[]> {
  const doc = await PDFDocument.create();
  const c: Ctx = { pg: null, f: await doc.embedFont(StandardFonts.Helvetica), fb: await doc.embedFont(StandardFonts.HelveticaBold) };
  return itensLista(c, alertasOrdenados(d), d, 7).map((it) => ({
    titulo: it.titulo, linhas: it.linhas.map((l) => l.map((p) => p.t).join('')),
  }));
}

type ModoAlertas = 'cartoes' | 'compacto';

function blocoAlertas(c: Ctx, d: AvaliacaoDados, topo: number, modo: ModoAlertas, k: Densidade): number {
  const alertas = alertasOrdenados(d);
  const nC = alertas.filter((a) => a.nivel === 'critico').length;
  const nA = alertas.length - nC;
  let y = secao(c, 'Alertas', topo);
  // resumo por gravidade à direita do título (bolinha + contagem)
  const itens: { cor: Color; t: string }[] = [];
  if (nC) itens.push({ cor: COR.vermelho, t: `${nC} ${plural(nC, 'crítico', 'críticos')}` });
  if (nA) itens.push({ cor: COR.ambar, t: `${nA} de atenção` });
  if (!alertas.length) itens.push({ cor: COR.verde, t: 'nenhum alerta' });
  let xr = MARGEM + UTIL;
  const tTopo = topo + (11 - 8.5) * CAP;
  for (const it of [...itens].reverse()) {
    const w = txt(c, it.t, xr, tTopo, { tam: 8.5, negrito: true, cor: it.cor, alinhar: 'dir' });
    xr -= w + 5;
    bola(c, xr - 2.5, tTopo + 8.5 * CAP / 2, 2.5, it.cor);
    xr -= 5 + 14;
  }

  if (!alertas.length) {
    const h = 42;
    if (c.pg) {
      ret(c, MARGEM, y, UTIL, h, { fundo: COR.verdeFundo, raio: 5 });
      ret(c, MARGEM, y, 4, h, { fundo: COR.verde, raio: [5, 0, 0, 5] });
      txt(c, 'Nenhum alerta no dia', MARGEM + 16, y + 11, { tam: 10, negrito: true, cor: COR.verde });
      // o estado do número só vem no relatório do presente; dia passado não promete "conectados"
      const fraseOk = estadoDosNumerosConhecido(d.campanhas ?? [])
        ? 'Números conectados, campanhas recebendo entradas e sem falha no registro de mensagens.'
        : 'Campanhas recebendo entradas e sem falha no registro de mensagens.';
      txt(c, fraseOk, MARGEM + 16, y + 26, { tam: 9, cor: COR.g600, max: UTIL - 28 });
    }
    return y + h;
  }

  if (modo === 'compacto') return listaAlertas(c, alertas, d, y, k.padLista);
  const gap = 8;
  for (const a of alertas) y += cartaoAlerta(c, a, d, MARGEM, y, UTIL) + gap;
  return y - gap;
}

// ————— tabelas —————

interface Coluna { cab: string[]; w: number; al: 'esq' | 'dir' }
type Celula = (x: number, topo: number, w: number, h: number) => void;
interface LinhaTab { cel: Celula[]; fundo?: Color; marca?: Color; h?: number }
const PADX = 8;
const TAM_CAB = 7;

function tabela(
  c: Ctx, topo: number, cols: Coluna[], linhas: LinhaTab[], total: LinhaTab | null,
  o: { hCab: number; h: number; hTotal: number; grupo?: { de: number; ate: number; rot: string }; espacoCab?: number },
): number {
  const x0 = MARGEM;
  const xs: number[] = [];
  cols.forEach((_, i) => xs.push(i === 0 ? x0 : xs[i - 1] + cols[i - 1].w));
  // a 1ª coluna anda 2 pt pra dentro: o texto não encosta na barra lateral de destaque (3 pt)
  const caixa = (j: number): [number, number] => (j === 0 ? [xs[0] + 2, cols[0].w - 2] : [xs[j], cols[j].w]);
  let y = topo;
  if (o.grupo) {
    const g1 = xs[o.grupo.de] + 4, g2 = xs[o.grupo.ate] + cols[o.grupo.ate].w - 4;
    txt(c, o.grupo.rot, (g1 + g2) / 2, y, { tam: TAM_CAB, negrito: true, cor: COR.navy, alinhar: 'centro', espaco: 0.6 });
    fio(c, g1, y + 9, g2, y + 9, COR.cinza300, 0.75);
    y += 12;
  }
  const passoCab = 9;
  cols.forEach((col, i) => {
    col.cab.forEach((l, j) => {
      const tt = y + o.hCab - 8 - TAM_CAB * CAP - (col.cab.length - 1 - j) * passoCab;
      const [cx, cw] = caixa(i);
      const xx = col.al === 'dir' ? cx + cw - PADX : cx + PADX;
      txt(c, l, xx, tt, { tam: TAM_CAB, negrito: true, cor: COR.g600, alinhar: col.al, espaco: o.espacoCab ?? 0.3, max: col.w - PADX - 0.5 });
    });
  });
  y += o.hCab;
  fio(c, x0, y, x0 + UTIL, y, COR.navy, 0.9);
  linhas.forEach((l, i) => {
    const h = l.h ?? o.h;
    const fundo = l.fundo ?? (i % 2 === 1 ? COR.zebra : undefined);
    if (fundo) ret(c, x0, y, UTIL, h, { fundo });
    if (l.marca) ret(c, x0, y, 3, h, { fundo: l.marca });
    l.cel.forEach((cel, j) => cel(caixa(j)[0], y, caixa(j)[1], h));
    y += h;
    fio(c, x0, y, x0 + UTIL, y, COR.borda, 0.5);
  });
  if (total) {
    ret(c, x0, y, UTIL, o.hTotal, { fundo: COR.total });
    fio(c, x0, y, x0 + UTIL, y, COR.navy, 0.9);
    total.cel.forEach((cel, j) => cel(caixa(j)[0], y, caixa(j)[1], o.hTotal));
    y += o.hTotal;
  }
  return y;
}

/** Célula de uma linha só, centrada na vertical. */
function cel(c: Ctx, conteudo: string | Trecho[], al: 'esq' | 'dir', e: { tam?: number; negrito?: boolean; cor?: Color } = {}): Celula {
  return (x, topo, w, h) => {
    const tam = e.tam ?? 9;
    const ts: Trecho[] = typeof conteudo === 'string' ? [{ t: conteudo, negrito: e.negrito, cor: e.cor ?? COR.g900 }] : conteudo;
    trechos(c, ts, al === 'dir' ? x + w - PADX : x + PADX, topo + (h - tam * CAP) / 2, tam, al, COR.g900, al === 'dir' ? w - 2 * PADX : w - PADX - 3);
  };
}

/** Barra de progresso com cantos arredondados. */
function barra(c: Ctx, x: number, topo: number, w: number, h: number, fracao: number, cor: Color, trilho: Color = COR.trilho) {
  ret(c, x, topo, w, h, { fundo: trilho, raio: h / 2 });
  const f = Math.max(0, Math.min(1, fracao));
  if (f > 0) ret(c, x, topo, Math.max(h, w * f), h, { fundo: cor, raio: h / 2 });
}

// ————— etiquetas (nome + selos de texto, que QUEBRAM de linha em vez de cortar) —————

interface Etiqueta { t: string; cor: Color; icone: 'estrela' | 'bola' }
const TAM_ETQ = 7.5;
const PASSO_ETQ = 10;
const GAP_ETQ = 10;

const larguraEtiqueta = (c: Ctx, e: Etiqueta): number => (e.icone === 'estrela' ? 10 : 8) + largura(c, e.t, TAM_ETQ, true);

/** Distribui as etiquetas em linhas de até `max` pt; nenhuma é cortada (só se sozinha não couber). */
function linhasEtiquetas(c: Ctx, es: Etiqueta[], max: number): Etiqueta[][] {
  const linhas: Etiqueta[][] = [];
  let atual: Etiqueta[] = [];
  let w = 0;
  for (const e of es) {
    const we = larguraEtiqueta(c, e);
    if (atual.length && w + GAP_ETQ + we > max) {
      linhas.push(atual);
      atual = [];
      w = 0;
    }
    w += (atual.length ? GAP_ETQ : 0) + we;
    atual.push(e);
  }
  if (atual.length) linhas.push(atual);
  return linhas;
}

/** Altura da linha da tabela: a base + 10 pt por linha extra de etiquetas. */
function alturaComEtiquetas(c: Ctx, es: Etiqueta[], wCel: number, hBase: number): number {
  const n = linhasEtiquetas(c, es, wCel - PADX - 4).length;
  return hBase + Math.max(0, n - 1) * PASSO_ETQ;
}

function celNomeEtiquetas(c: Ctx, nome: string, etiquetas: Etiqueta[], tamNome = 9): Celula {
  return (x, topo, w, h) => {
    const max = w - PADX - 4;
    if (!etiquetas.length) {
      txt(c, nome, x + PADX, topo + (h - tamNome * CAP) / 2, { tam: tamNome, negrito: true, cor: COR.g900, max });
      return;
    }
    const ls = linhasEtiquetas(c, etiquetas, max);
    const bloco = tamNome * CAP + 5 + (ls.length - 1) * PASSO_ETQ + TAM_ETQ * CAP;
    const t1 = topo + (h - bloco) / 2;
    txt(c, nome, x + PADX, t1, { tam: tamNome, negrito: true, cor: COR.g900, max });
    ls.forEach((linha, li) => {
      const t2 = t1 + tamNome * CAP + 5 + li * PASSO_ETQ;
      const cy = t2 + TAM_ETQ * CAP / 2;
      let xx = x + PADX;
      for (const [i, e] of linha.entries()) {
        if (i > 0) xx += GAP_ETQ;
        if (e.icone === 'estrela') estrela(c, xx + 3.6, cy, 3.8, e.cor);
        else bola(c, xx + 2.4, cy, 2.4, e.cor);
        xx += e.icone === 'estrela' ? 10 : 8;
        xx += txt(c, e.t, xx, t2, { tam: TAM_ETQ, negrito: true, cor: e.cor, max: x + w - 4 - xx });
      }
    });
  };
}

// ————— página 1 · campanhas —————

function etiquetasCampanha(cp: CampanhaAval, d: AvaliacaoDados): Etiqueta[] {
  const out: Etiqueta[] = [];
  if (d.melhor_trafego && cp.chave === d.melhor_trafego) out.push({ t: 'Melhor tráfego', cor: COR.verde, icone: 'estrela' });
  if (desconectado(cp)) out.push({ t: 'Número desconectado', cor: COR.vermelho, icone: 'bola' });
  else if (zeradaDoisDias(cp)) {
    out.push({ t: `Sem entradas há ${num(diasZerada(cp))} dias`, cor: nivelZerada(cp) === 'critico' ? COR.vermelho : COR.ambar, icone: 'bola' });
  } else if (caiuForte(cp)) out.push({ t: 'Poucas entradas', cor: COR.vermelho, icone: 'bola' });
  const r = reinjetadasDe(cp);
  if (r > 0) out.push({ t: `${num(r)} com número fora do ar`, cor: COR.ambar, icone: 'bola' });
  const ja = retornosDe(cp);
  if (ja > 0) out.push({ t: `${num(ja)} já ${plural(ja, 'estava', 'estavam')} no sistema`, cor: COR.azul, icone: 'bola' });
  return out;
}

/** Só o dia: sem "dia anterior" nem "variação" (a largura delas foi pra campanha, motivo e números). */
const COLS_CAMPANHAS: Coluna[] = [
  { cab: ['CAMPANHA'], w: 150, al: 'esq' },
  { cab: ['ENTRADAS'], w: 60, al: 'dir' },
  { cab: ['SEGUIRAM', 'ELEGÍVEIS'], w: 72, al: 'dir' },
  { cab: ['NÃO', 'ELEGÍVEIS'], w: 60, al: 'dir' },
  { cab: ['MOTIVO', 'PRINCIPAL'], w: 114, al: 'esq' },
  { cab: ['ROBÔ', 'CONCLUIU'], w: 59, al: 'dir' },
];

/** "62  58%" (base ≥ 10); "2 de 3" (base 1–9); só o número sem base ou se passar de 100%. */
function celElegiveis(ap: number, base: number, negrito = false): Trecho[] {
  if (base >= BASE_MIN_PCT && ap <= base) {
    return [{ t: num(ap), cor: COR.g900, negrito }, { t: `  ${pct(ap, base)}%`, cor: COR.g400, tam: 7.5 }];
  }
  if (base > 0 && base < BASE_MIN_PCT && ap <= base) return [{ t: `${num(ap)} de ${num(base)}`, cor: COR.g900, negrito }];
  return [{ t: num(ap), cor: COR.g900, negrito }];
}

function blocoCampanhas(c: Ctx, d: AvaliacaoDados, cs: CampanhaAval[], topo: number, k: Densidade): number {
  // melhor tráfego no título da seção (item do pedido do dono, não só uma etiqueta na célula)
  const melhor = d.melhor_trafego ? cs.find((cp) => cp.chave === d.melhor_trafego) : undefined;
  const direita: Trecho[] = [];
  if (melhor) {
    const n = elegiveisDe(melhor).ap;
    const pre = 'Melhor tráfego: ';
    const pos = ` · ${num(n)} ${plural(n, 'novo seguiu elegível', 'novos seguiram elegíveis')}`;
    // o nome é que encolhe (com "…"); o número de clientes novos sempre aparece
    const livre = UTIL - largura(c, 'Campanhas', 11, true) - 36 - largura(c, pre, 8.5, true) - largura(c, pos, 8.5);
    direita.push(
      { t: pre, negrito: true, cor: COR.verde },
      { t: cortar(c, rot(melhor), 8.5, true, Math.max(60, livre)), negrito: true, cor: COR.g900 },
      { t: pos, cor: COR.g600 },
    );
  }
  let y = secao(c, 'Campanhas', topo, direita, melhor ? COR.verde : undefined);

  const motivo = (m: { motivo?: string | null; rotulo?: string | null; n: number } | null, ne: number, negrito = false): Trecho[] =>
    !m || n0(m.n) <= 0 || ne <= 0
      ? [{ t: '—', cor: COR.g400 }]
      : [{ t: motivoCurto(m), cor: COR.g700, negrito }, { t: ` (${num(m.n)})`, cor: COR.g400 }];
  const wNome = COLS_CAMPANHAS[0].w - 2;
  const linhas: LinhaTab[] = cs.map((cp) => {
    const ehMelhor = !!melhor && cp.chave === melhor.chave;
    const etq = etiquetasCampanha(cp, d);
    const el = elegiveisDe(cp);
    return {
      fundo: ehMelhor ? COR.verdeFundo : undefined,
      marca: ehMelhor ? COR.verde : undefined,
      h: alturaComEtiquetas(c, etq, wNome, k.hCamp),
      cel: [
        celNomeEtiquetas(c, rot(cp), etq),
        cel(c, num(cp.entradas), 'dir', { negrito: true, tam: 9.5 }),
        cel(c, celElegiveis(el.ap, el.base), 'dir'),
        cel(c, num(cp.ne), 'dir'),
        cel(c, motivo(cp.motivo_principal, n0(cp.ne)), 'esq', { tam: 8.2 }),
        cel(c, taxaOuFracao(cp.robo?.terminaram, cp.robo?.entraram), 'dir', { cor: n0(cp.robo?.entraram) ? COR.g900 : COR.g400 }),
      ],
    };
  });
  const t = d.totais;
  const algumaNova = cs.some(usaNovas);
  const apT = algumaNova ? soma(cs.map((cp) => elegiveisDe(cp).ap)) : n0(t.aproveitaveis ?? soma(cs.map((cp) => n0(cp.aproveitaveis))));
  const baseT = algumaNova ? soma(cs.map((cp) => elegiveisDe(cp).base)) : Math.max(0, n0(t.entradas) - somaRetornos(cs));
  const mg = motivosDoDia(d)[0] ?? null;
  const total: LinhaTab = {
    cel: [
      cel(c, 'Total', 'esq', { negrito: true, tam: 9 }),
      cel(c, num(t.entradas), 'dir', { negrito: true, tam: 9.5 }),
      cel(c, celElegiveis(apT, baseT, true), 'dir'),
      cel(c, num(t.ne), 'dir', { negrito: true }),
      cel(c, motivo(mg, n0(t.ne), true), 'esq', { tam: 8.2 }),
      cel(c, taxaOuFracao(t.robo_terminaram, t.robo_entraram), 'dir', { negrito: true }),
    ],
  };
  y = tabela(c, y, COLS_CAMPANHAS, linhas, total, { hCab: k.hCabCamp, h: k.hCamp, hTotal: k.hTotCamp });

  // nota das mensagens atrasadas: o dia sem elas + como ler "Seguiram elegíveis"
  const nota = notaAtrasadas(d, cs);
  if (nota) {
    const tam = 8.5, passo = 12;
    const ls = quebrar(c, nota, tam, false, UTIL - 4);
    y += 9;
    for (const l of ls) {
      txt(c, l, MARGEM + 2, y, { tam, cor: COR.g600 });
      y += passo;
    }
    y -= passo - tam * CAP;
  }
  // nota de quem já estava no sistema: por qual tráfego tinham entrado + o que veio pelo anúncio
  const ret = notaRetornos(d, cs);
  if (ret) y = paragrafos(c, ret, y + 9, NOTA.tam, NOTA.passo, NOTA.gapPar);
  return y;
}

const NOTA = { tam: 8.5, passo: 11.5, gapPar: 2 } as const;

/** Parágrafos de trechos, quebrados na largura útil, a partir de `topo` (topo da maiúscula). Devolve onde termina. */
function paragrafos(c: Ctx, ps: Trecho[][], topo: number, tam: number, passo: number, gapPar = 0): number {
  let y = topo;
  ps.forEach((p, i) => {
    if (i > 0) y += gapPar;
    for (const l of quebrarTrechos(c, p, tam, UTIL - 4)) {
      trechos(c, l, MARGEM + 2, y, tam, 'esq', COR.g600);
      y += passo;
    }
  });
  return y - (passo - tam * CAP);
}

const OUTROS_NUMEROS = 'outros números';

/** "Diego (12), Andrius (3) e outros números (1)": a campanha pelo nome curto, na ordem de origensRetorno. */
export function listaOrigens(cp: CampanhaAval): string {
  const itens = origensRetorno(cp).map((o) =>
    `${o.rotulo.toLocaleLowerCase('pt-BR') === OUTROS_NUMEROS ? OUTROS_NUMEROS : nomeCurto(o.rotulo)} (${num(o.n)})`);
  return itens.length <= 1 ? (itens[0] ?? '') : `${itens.slice(0, -1).join(', ')} e ${itens[itens.length - 1]}`;
}

/**
 * Nota de quem JÁ ESTAVA NO SISTEMA (null se ninguém e se nenhuma entrada veio sem a mensagem do
 * anúncio), em parágrafos de trechos, uma linha cada (o "como ler" explica o resto): (1) quantas
 * das entradas do dia já estavam no sistema; (2) uma linha por campanha com retorno: por qual
 * tráfego essas pessoas tinham entrado antes; (3) só quando alguma campanha teve entrada sem a
 * mensagem do anúncio: quantos vieram pelo anúncio em cada campanha (o número do Gerenciador de
 * Anúncios) e quantos clientes novos chegaram sem ela (os do número fora do ar ficam na nota deles).
 */
export function notaRetornos(d: AvaliacaoDados, cs: CampanhaAval[] = ordenarCampanhas(d.campanhas ?? [])): Trecho[][] | null {
  const ja = somaRetornos(cs);
  const ent = n0(d.totais?.entradas);
  const comAnuncio = cs.filter((cp) => peloAnuncioDe(cp) != null);
  const difere = comAnuncio.some((cp) => peloAnuncioDe(cp) !== n0(cp.entradas));
  const ps: Trecho[][] = [];
  if (ja > 0) {
    ps.push([
      { t: `Já ${plural(ja, 'estava', 'estavam')} no sistema: ${num(ja)} ${plural(ent, 'da', 'das')} ${num(ent)} ${plural(ent, 'entrada', 'entradas')}.`, negrito: true, cor: COR.azul },
      { t: ` ${plural(ja, 'Voltou', 'Voltaram')} pela mensagem do anúncio; ${plural(ja, 'tinha', 'tinham')} entrado antes por:` },
    ]);
    for (const cp of cs) {
      const n = retornosDe(cp);
      if (n <= 0) continue;
      const origens = listaOrigens(cp);
      ps.push([
        { t: `• ${rot(cp)}: `, negrito: true, cor: COR.g900 },
        { t: num(n), negrito: true, cor: COR.azul },
        { t: origens ? ` — ${origens}.` : '.' },
      ]);
    }
  }
  if (difere) {
    const dir = soma(cs.map(diretasDe));
    ps.push([
      { t: 'Pelo anúncio', negrito: true, cor: COR.g900 },
      { t: ' (como no Gerenciador de Anúncios): ' },
      { t: comAnuncio.map((cp) => `${nomeCurto(rot(cp))} ${num(peloAnuncioDe(cp) ?? 0)}`).join(' · '), negrito: true, cor: COR.g900 },
      { t: dir > 0 ? ` · ${num(dir)} sem a mensagem do anúncio.` : '.' },
    ]);
  }
  return ps.length ? ps : null;
}

/** A nota de quem já estava no sistema em texto corrido, um parágrafo por item (conferência nos testes). */
export function textoNotaRetornos(d: AvaliacaoDados, cs?: CampanhaAval[]): string[] | null {
  const ps = notaRetornos(d, cs);
  return ps ? ps.map((p) => winAnsi(p.map((x) => x.t).join(''))) : null;
}

/** Texto da nota de rodapé da tabela de campanhas (null sem mensagens atrasadas). */
export function notaAtrasadas(d: AvaliacaoDados, cs: CampanhaAval[] = ordenarCampanhas(d.campanhas ?? [])): string | null {
  const com = cs.filter((cp) => reinjetadasDe(cp) > 0);
  if (!com.length) return null;
  const rT = somaReinjetadas(cs);
  const sem = Math.max(0, n0(d.totais?.entradas) - rT);
  const de = com.length === 1 ? ` do ${rot(com[0])}` : '';
  let s = `Sem ${plural(rT, 'o', 'os')} ${num(rT)} ${plural(rT, 'cliente', 'clientes')}${de} que ${plural(rT, 'escreveu', 'escreveram')} com o número fora do ar, o dia teve ` +
    `${num(sem)} ${plural(sem, 'entrada', 'entradas')}.`;
  const atrasados = soma(com.filter(usaNovas).map((cp) => elegiveisDe(cp).atrasados));
  if (com.some(usaNovas)) {
    s += ' Em “Seguiram elegíveis” contam só os clientes novos' +
      (atrasados > 0 ? `; outros ${num(atrasados)} ${plural(atrasados, 'cliente do número fora do ar também segue elegível', 'clientes do número fora do ar também seguem elegíveis')}.` : '.');
  }
  return s;
}

// ————— gráfico (altura fixa) —————

/** Escala "bonita": passo de 1·2·2,5·5 × 10ⁿ (inteiro), 3–5 intervalos, topo o mais baixo possível. */
export function escalaBonita(max: number): { passo: number; topo: number } {
  const m = Math.max(0, n0(max));
  if (m <= 0) return { passo: 1, topo: 1 };
  let melhor: { passo: number; topo: number; n: number } | null = null;
  for (let pot = 1; pot <= 1e7; pot *= 10) {
    for (const mult of [1, 2, 2.5, 5]) {
      const passo = mult * pot;
      if (!Number.isInteger(passo)) continue;
      const topo = Math.ceil(m / passo) * passo;
      const n = topo / passo;
      if (n > 5 || (n < 3 && m >= 3)) continue;
      // topo mais baixo; no empate, o número de intervalos mais perto de 4
      if (!melhor || topo < melhor.topo || (topo === melhor.topo && Math.abs(n - 4) < Math.abs(melhor.n - 4))) {
        melhor = { passo, topo, n };
      }
    }
  }
  return melhor ? { passo: melhor.passo, topo: melhor.topo } : { passo: Math.ceil(m), topo: Math.ceil(m) };
}

/**
 * Gráfico SÓ DO DIA, por campanha: barra "Entradas" (azul; a parte de mensagens atrasadas
 * empilhada em cima, em âmbar) ao lado da barra "Seguiram elegíveis" (verde, mesma régua da
 * tabela: só clientes novos quando há atrasadas). Embaixo de cada grupo, o nome e, se houver,
 * "N atrasadas".
 */
function blocoGrafico(c: Ctx, cs: CampanhaAval[], topo: number, h = GRAFICO_H) {
  const temAtraso = cs.some((cp) => reinjetadasDe(cp) > 0);
  const temJa = cs.some((cp) => retornosDe(cp) > 0);
  const y0 = secao(c, 'Entradas por campanha', topo);
  legenda(c, [
    { cor: COR.azul, t: temJa ? 'Clientes novos' : 'Entradas' },
    ...(temAtraso ? [{ cor: COR.atraso, t: 'Número fora do ar' }] : []),
    ...(temJa ? [{ cor: COR.jaEstavam, t: 'Já estavam no sistema' }] : []),
    { cor: COR.verdeBarra, t: 'Seguiram elegíveis' },
  ], MARGEM + UTIL, topo + (11 - 8) * CAP);
  const eixo = 30;
  const plotX = MARGEM + eixo, plotW = UTIL - eixo;
  const slot = plotW / Math.max(1, cs.length);
  const plotTop = y0 + 14, plotBot = topo + h - (temAtraso ? 30 : 20);
  const plotH = plotBot - plotTop;
  const dados = cs.map((cp) => ({ e: n0(cp.entradas), r: reinjetadasDe(cp), j: retornosDe(cp), ap: elegiveisDe(cp).ap }));
  const maxV = Math.max(0, ...dados.flatMap((x) => [x.e, x.ap]));
  const rotulos = () => cs.forEach((cp, i) => {
    const cx = plotX + slot * i + slot / 2;
    txt(c, rot(cp), cx, plotBot + 8, { tam: 8.5, negrito: true, cor: COR.g900, alinhar: 'centro', max: slot - 12 });
    const r = dados[i].r;
    if (r > 0) {
      txt(c, `${num(r)} com número fora do ar`, cx, plotBot + 20,
        { tam: 7.5, negrito: true, cor: COR.ambar, alinhar: 'centro', max: slot - 12 });
    }
  });
  if (maxV === 0) {
    fio(c, plotX, plotBot, MARGEM + UTIL, plotBot, COR.g400, 0.8);
    txt(c, cs.length ? 'Nenhuma entrada no dia.' : 'Sem campanhas no dia.', plotX + plotW / 2,
      plotTop + plotH / 2 - 4, { tam: 8.5, cor: COR.g400, alinhar: 'centro' });
    rotulos();
    return;
  }
  const { passo, topo: topoEscala } = escalaBonita(maxV);
  const yDe = (v: number) => plotBot - (v / topoEscala) * plotH;
  for (let v = 0; v <= topoEscala + 1e-9; v += passo) {
    const yy = yDe(v);
    if (v > 0) fio(c, plotX, yy, MARGEM + UTIL, yy, COR.grade, 0.6);
    txt(c, num(v), plotX - 8, yy - 7 * CAP / 2, { tam: 7, cor: COR.g400, alinhar: 'dir' });
  }
  fio(c, plotX, plotBot, MARGEM + UTIL, plotBot, COR.g400, 0.8);
  const bw = Math.min(40, slot * 0.26), gapB = Math.min(6, slot * 0.04);
  dados.forEach(({ e, r, j, ap }, i) => {
    const cx = plotX + slot * i + slot / 2;
    const xEnt = cx - gapB / 2 - bw, xEl = cx + gapB / 2;
    const hE = plotBot - yDe(e), hNovas = plotBot - yDe(e - j - r), hNovasAtr = plotBot - yDe(e - j), hAp = plotBot - yDe(ap);
    // entradas empilhadas: novas (azul) embaixo, atrasadas (âmbar claro) no meio e quem já estava
    // no sistema (azul claro) em cima; só o pedaço de cima tem os cantos arredondados
    const topoArred: Raios = [2.5, 2.5, 0, 0];
    if (e - j - r > 0) ret(c, xEnt, plotBot - hNovas, bw, hNovas, { fundo: COR.azul, raio: r > 0 || j > 0 ? 0 : topoArred });
    if (r > 0) ret(c, xEnt, plotBot - hNovasAtr, bw, hNovasAtr - hNovas, { fundo: COR.atraso, raio: j > 0 ? 0 : topoArred });
    if (j > 0) ret(c, xEnt, plotBot - hE, bw, hE - hNovasAtr, { fundo: COR.jaEstavam, raio: topoArred });
    if (ap > 0) ret(c, xEl, plotBot - hAp, bw, hAp, { fundo: COR.verdeBarra, raio: [2.5, 2.5, 0, 0] });
    txt(c, num(e), xEnt + bw / 2, plotBot - hE - 5 - 8.5 * CAP, { tam: 8.5, negrito: true, cor: COR.g900, alinhar: 'centro' });
    txt(c, num(ap), xEl + bw / 2, plotBot - hAp - 5 - 8.5 * CAP, { tam: 8.5, negrito: true, cor: COR.verde, alinhar: 'centro' });
  });
  rotulos();
}

// ————— página 2 · cabeçalho —————

function faixaSecundaria(c: Ctx, d: AvaliacaoDados) {
  ret(c, 0, 0, LARG, ALT_FAIXA_2, { fundo: COR.navy });
  ret(c, 0, ALT_FAIXA_2, LARG, 2, { fundo: COR.azul });
  const t = (ALT_FAIXA_2 - 8.5 * CAP) / 2;
  const w = txt(c, 'Relatório diário', MARGEM, t, { tam: 8.5, negrito: true, cor: COR.branco });
  txt(c, '·  Central de Assessoria Financeira', MARGEM + w + 6, t, { tam: 8.5, cor: COR.faixaTexto });
  txt(c, dataPorExtenso(d.dia), LARG - MARGEM, t, { tam: 8.5, cor: COR.faixaTexto, alinhar: 'dir', max: 220 });
}

// ————— página 2 · não elegíveis: quem marcou e por quê —————

/** Uma linha dos painéis: rótulo, n e quantos desses o robô marcou (a parte azul da barra). */
export interface LinhaPainel { rot: string; n: number; robo: number; negrito?: boolean; agrupada?: boolean }

const PAINEL = { pad: 12, tamT: 9, tamL: 8.5, gapT: 10, gapDiv: 7 } as const;
/** Largura do painel "Quem marcou" (o "Por quê" fica com o resto da linha). */
const LARG_QUEM = 196;
const GAP_PAINEIS = 12;

/**
 * "Quem marcou": o robô SEMPRE na 1ª linha (mesmo com 0), depois cada pessoa por n (desc) e nome.
 * Mais linhas que `max` → as últimas pessoas viram "Outras N pessoas" (a soma não muda).
 */
export function linhasQuemMarcou(d: AvaliacaoDados, max = DENSIDADES[0].maxMot): LinhaPainel[] {
  const q = quemMarcou(d);
  let ps: LinhaPainel[] = q.pessoas.map((p) => ({ rot: winAnsi(p.nome) || 'Sem registro', n: p.n, robo: 0 }));
  if (1 + ps.length > max) {
    const fica = ps.slice(0, Math.max(0, max - 2));
    const resto = ps.slice(fica.length);
    ps = [...fica, { rot: `Outras ${resto.length} pessoas`, n: soma(resto.map((p) => p.n)), robo: 0, agrupada: true }];
  }
  return [{ rot: 'Robô', n: q.robo, robo: q.robo, negrito: true }, ...ps];
}

/**
 * "Por quê": todos os motivos do dia somando as campanhas (motivosDoDia, os mesmos rótulos da
 * mensagem), com quantos o robô marcou. Mais que `max` → "Outros N motivos" no fim.
 */
export function linhasPorQue(d: AvaliacaoDados, max = DENSIDADES[0].maxMot): LinhaPainel[] {
  const ms: LinhaPainel[] = motivosDoDia(d).map((m) => ({ rot: winAnsi(m.rotulo), n: m.n, robo: m.robo }));
  if (ms.length <= max) return ms;
  const fica = ms.slice(0, Math.max(1, max - 1));
  const resto = ms.slice(fica.length);
  return [...fica, {
    rot: `Outros ${resto.length} motivos`, n: soma(resto.map((m) => m.n)), robo: soma(resto.map((m) => m.robo)), agrupada: true,
  }];
}

/**
 * Painel com uma lista de barras pequenas (rótulo · barra · número) e o Total embaixo (= soma das
 * linhas). A barra é a fatia do total; a parte do robô sai em azul e a da equipe em azul claro.
 */
function painelLista(
  c: Ctx, titulo: string, linhas: LinhaPainel[], x: number, topo: number, w: number, k: Densidade,
  o: { hFixa?: number; legenda?: boolean; vazio?: string } = {},
): number {
  const { pad, tamT, tamL, gapT, gapDiv } = PAINEL;
  const total = soma(linhas.map((l) => l.n));
  const tTit = topo + pad;
  const tLin = tTit + tamT * CAP + gapT;
  const nLin = Math.max(1, linhas.length);
  const hNat = Math.round(tLin + (nLin - 1) * k.passoLista + tamL * CAP + 2 * gapDiv + tamL * CAP + pad - topo);
  const h = Math.max(o.hFixa ?? 0, hNat);
  // o Total fica no PÉ do painel: lado a lado, os dois Totais ficam na mesma linha
  const tTot = topo + h - pad - tamL * CAP;
  const tDiv = tTot - gapDiv;
  if (!c.pg) return h;
  ret(c, x, topo, w, h, { fundo: COR.branco, borda: COR.borda, raio: 6 });
  txt(c, titulo, x + pad, tTit, { tam: tamT, negrito: true, cor: COR.navy });
  if (o.legenda) {
    legenda(c, [{ cor: COR.azul, t: 'Robô' }, { cor: COR.equipeBarra, t: 'Equipe' }], x + w - pad, tTit + (tamT - 7.5) * CAP, 7.5);
  }
  const larg = w - 2 * pad;
  if (!linhas.length) {
    txt(c, o.vazio ?? 'Nada a mostrar.', x + pad, tLin, { tam: tamL, cor: COR.g400, max: larg });
  }
  const wNum = Math.max(largura(c, num(total), tamL, true), ...linhas.map((l) => largura(c, num(l.n), tamL, true)));
  const wRot = Math.min(larg * 0.6, Math.max(0, ...linhas.map((l) => largura(c, l.rot, tamL, !!l.negrito))));
  const xBar = x + pad + wRot + 10;
  const wBar = x + w - pad - wNum - 10 - xBar;
  const escala = Math.max(1, total);
  linhas.forEach((l, i) => {
    const tt = tLin + i * k.passoLista;
    txt(c, l.rot, x + pad, tt, { tam: tamL, negrito: l.negrito, cor: l.agrupada ? COR.g600 : COR.g700, max: wRot });
    txt(c, num(l.n), x + w - pad, tt, { tam: tamL, negrito: true, cor: l.n > 0 ? COR.g900 : COR.g400, alinhar: 'dir' });
    if (wBar < 16) return;
    const tb = tt + (tamL * CAP) / 2 - 2.5;
    ret(c, xBar, tb, wBar, 5, { fundo: COR.trilho, raio: 2.5 });
    const wTot = l.n > 0 ? Math.max(5, (wBar * l.n) / escala) : 0;
    const wRobo = l.robo > 0 && l.n > 0 ? Math.max(4, wTot * Math.min(1, l.robo / l.n)) : 0;
    if (wTot > 0) ret(c, xBar, tb, wTot, 5, { fundo: COR.equipeBarra, raio: 2.5 });
    if (wRobo > 0) ret(c, xBar, tb, wRobo, 5, { fundo: COR.azul, raio: wRobo >= wTot - 0.5 ? 2.5 : [2.5, 0, 0, 2.5] });
  });
  fio(c, x + pad, tDiv, x + w - pad, tDiv, COR.borda, 0.6);
  txt(c, 'Total', x + pad, tTot, { tam: tamL, negrito: true, cor: COR.g900 });
  txt(c, num(total), x + w - pad, tTot, { tam: tamL, negrito: true, cor: COR.g900, alinhar: 'dir' });
  return h;
}

/**
 * Não elegíveis do dia (só as campanhas do relatório): "Quem marcou" (robô + pessoas, com
 * barras) ao lado de "Por quê" (todos os motivos somando as campanhas; robô × equipe na barra).
 * Os dois Totais = o total do dia. Por campanha, o número e o motivo principal estão na tabela
 * da página 1. Sem nenhum não elegível no dia: uma faixa só, com a frase.
 */
function blocoNE(c: Ctx, d: AvaliacaoDados, topo: number, k: Densidade): number {
  const total = n0(d.totais?.ne);
  const y = secao(c, 'Não elegíveis', topo, [
    { t: `${num(total)} ${plural(total, 'marcado', 'marcados')} no dia`, negrito: true, cor: COR.g900 },
  ]);
  if (total <= 0) {
    const h = 34;
    ret(c, MARGEM, y, UTIL, h, { fundo: COR.cartao, borda: COR.borda, raio: 6 });
    txt(c, 'Nenhum não elegível no dia.', MARGEM + 12, y + (h - 8.5 * CAP) / 2, { tam: 8.5, cor: COR.g600 });
    return y + h;
  }
  const lq = linhasQuemMarcou(d, k.maxMot);
  const lp = linhasPorQue(d, k.maxMot);
  const wP = UTIL - LARG_QUEM - GAP_PAINEIS;
  const opP = { legenda: true, vazio: 'Motivos não informados.' };
  const h = Math.max(
    painelLista(medir(c), 'Quem marcou', lq, 0, 0, LARG_QUEM, k),
    painelLista(medir(c), 'Por quê', lp, 0, 0, wP, k, opP),
  );
  painelLista(c, 'Quem marcou', lq, MARGEM, y, LARG_QUEM, k, { hFixa: h });
  painelLista(c, 'Por quê', lp, MARGEM + LARG_QUEM + GAP_PAINEIS, y, wP, k, { ...opP, hFixa: h });
  return y + h;
}

// ————— página 2 · robô —————

const TAM_ROBO = 8.8;

/** "69  64%" (base ≥ 10) ou "2 de 2" (base 1–9). */
const trechosTerminaram = (ter: number, ent: number, negrito = false): Trecho[] =>
  ent >= BASE_MIN_PCT
    ? [{ t: num(ter), negrito: true, cor: COR.g900 }, { t: `  ${pct(ter, ent)}%`, cor: COR.g600, negrito }]
    : [{ t: `${num(ter)} de ${num(ent)}`, negrito: true, cor: COR.g900 }];

/** Terminaram: barra de progresso (mesma largura em todas as linhas: wTexto = maior texto da coluna) + número. */
function celTerminaram(c: Ctx, ter: number, ent: number, wTexto: number, negrito = false): Celula {
  return (x, topo, w, h) => {
    const tt = topo + (h - TAM_ROBO * CAP) / 2;
    if (ent <= 0) {
      txt(c, '—', x + w - PADX, tt, { tam: TAM_ROBO, cor: COR.g400, alinhar: 'dir' });
      return;
    }
    trechos(c, trechosTerminaram(ter, ent, negrito), x + w - PADX, tt, TAM_ROBO, 'dir');
    const wBar = w - 2 * PADX - wTexto - 10;
    if (wBar > 16) barra(c, x + PADX, topo + h / 2 - 3, wBar, 6, ter / ent, COR.azul);
  };
}

/** "17  33%" (base ≥ 10), "2 de 3" (base 1–9), "—" sem ninguém entregue: os entregues que seguem elegíveis. */
function celElegiveisRobo(c: Ctx, eleg: number, entg: number, negrito = false): Celula {
  if (entg <= 0) return cel(c, '—', 'dir', { cor: COR.g400, tam: TAM_ROBO });
  const ts: Trecho[] = entg >= BASE_MIN_PCT
    ? [{ t: num(eleg), negrito: true, cor: COR.g900 }, { t: `  ${pct(eleg, entg)}%`, cor: COR.g400, tam: 7.5, negrito }]
    : [{ t: `${num(eleg)} de ${num(entg)}`, negrito: true, cor: COR.g900 }];
  return cel(c, ts, 'dir', { tam: TAM_ROBO });
}

/**
 * Título da seção do robô: "84 de 125 terminaram o fluxo (67%)"; com as entregas (JSON novo),
 * "84 de 125 concluíram e foram entregues à equipe (67%) · mediana de 1,9 min" — se algum dia
 * concluir e entregar divergirem, as duas contas aparecem separadas.
 */
export function metaRobo(d: AvaliacaoDados): string {
  const t = d.totais;
  const ent = n0(t.robo_entraram), ter = n0(t.robo_terminaram);
  if (ent <= 0) return 'Ninguém começou o fluxo no dia';
  const taxaTer = ent >= BASE_MIN_PCT ? ` (${pct(ter, ent)}%)` : '';
  if (!temEntregasRobo(d)) return `${num(ter)} de ${num(ent)} ${plural(ter, 'terminou', 'terminaram')} o fluxo${taxaTer}`;
  const entg = n0(t.robo_entregues);
  const med = entg > 0 ? duracaoCurta(t.robo_entrega_mediana_s) : null;
  const tempo = med ? ` · mediana de ${med}` : '';
  return entg === ter
    ? `${num(ter)} de ${num(ent)} ${plural(ter, 'concluiu e foi entregue', 'concluíram e foram entregues')} à equipe${taxaTer}${tempo}`
    : `${num(ter)} de ${num(ent)} ${plural(ter, 'concluiu', 'concluíram')}${taxaTer} · ${num(entg)} ${plural(entg, 'entregue', 'entregues')} à equipe${tempo}`;
}

function blocoRobo(c: Ctx, d: AvaliacaoDados, cs: CampanhaAval[], topo: number, k: Densidade): number {
  const t = d.totais;
  const ent = n0(t.robo_entraram), ter = n0(t.robo_terminaram);
  const entregas = temEntregasRobo(d);
  // JSON antigo: o título de sempre, em dois trechos (número e taxa)
  const meta: Trecho[] = entregas || ent <= 0
    ? [{ t: metaRobo(d), negrito: true, cor: COR.g900 }]
    : [
      { t: `${num(ter)} de ${num(ent)} ${plural(ter, 'terminou', 'terminaram')} o fluxo`, negrito: true, cor: COR.g900 },
      ...(ent >= BASE_MIN_PCT ? [{ t: ` (${pct(ter, ent)}%)`, negrito: true, cor: COR.g900 }] : []),
    ];
  let y = secao(c, 'Robô por campanha', topo, meta);
  y += 2;
  const R = (cp: CampanhaAval) => cp.robo ?? ({} as CampanhaAval['robo']);
  // ONDE PARARAM fecha a conta: 1ª pergunta + nome + CPF (+ benefício) + recusaram + ATENDENTE
  // (escalou para humano, atendente assumiu ou não elegível no meio do fluxo) = começaram − terminaram.
  const onde = cs.map((cp) => ondePararam(R(cp)));
  const somaO = (f: (o: ReturnType<typeof ondePararam>) => number) => soma(onde.map(f));
  // BENEFÍCIO só aparece quando alguém parou nele. Só o dia: sem a coluna "dia anterior".
  // A largura da ATENDENTE saiu da CAMPANHA (o maior rótulo, "Juros abusivos · Andrius", ainda
  // cabe inteiro), da barra de TERMINARAM e de folga das colunas de número. Com BENEFÍCIO a barra
  // de TERMINARAM fica curta (celTerminaram só a desenha se sobrar espaço; senão, só o número).
  // CAMPANHA com 128 (6 pt tirados da TERMINARAM): a etiqueta "maioria do número fora do ar"
  // (~104 pt) cabe inteira ao lado da bolinha.
  const comBeneficio = somaO((o) => o.beneficio) > 0;
  // ENTREGAS (JSON novo): + SEGUEM ELEGÍVEIS (os entregues que não viraram não elegível) logo depois
  // de TERMINARAM. Larguras medidas: cabeçalho (7 pt) + 8,5 pt de folga; com BENEFÍCIO o cabeçalho
  // perde o espaçamento entre letras e "1ª PERG." quebra em duas linhas, senão não cabe.
  const cols: Coluna[] = entregas
    ? (comBeneficio
      ? [
        { cab: ['CAMPANHA'], w: 120, al: 'esq' },
        { cab: ['COMEÇARAM'], w: 56, al: 'dir' },
        { cab: ['TERMINARAM'], w: 57, al: 'dir' },
        { cab: ['SEGUEM', 'ELEGÍVEIS'], w: 46, al: 'dir' },
        { cab: ['1ª', 'PERG.'], w: 32, al: 'dir' },
        { cab: ['NOME'], w: 29, al: 'dir' },
        { cab: ['CPF'], w: 22, al: 'dir' },
        { cab: ['BENEFÍCIO'], w: 47, al: 'dir' },
        { cab: ['RECUSARAM'], w: 54, al: 'dir' },
        { cab: ['ATENDENTE'], w: 52, al: 'dir' },
      ]
      : [
        { cab: ['CAMPANHA'], w: 123, al: 'esq' },
        { cab: ['COMEÇARAM'], w: 58, al: 'dir' },
        { cab: ['TERMINARAM'], w: 77, al: 'dir' },
        { cab: ['SEGUEM', 'ELEGÍVEIS'], w: 50, al: 'dir' },
        { cab: ['1ª PERG.'], w: 41, al: 'dir' },
        { cab: ['NOME'], w: 31, al: 'dir' },
        { cab: ['CPF'], w: 24, al: 'dir' },
        { cab: ['RECUSARAM'], w: 57, al: 'dir' },
        { cab: ['ATENDENTE'], w: 54, al: 'dir' },
      ])
    : comBeneficio
    ? [
      { cab: ['CAMPANHA'], w: 128, al: 'esq' },
      { cab: ['COMEÇARAM'], w: 58, al: 'dir' },
      { cab: ['TERMINARAM'], w: 66, al: 'dir' },
      { cab: ['1ª PERG.'], w: 42, al: 'dir' },
      { cab: ['NOME'], w: 32, al: 'dir' },
      { cab: ['CPF'], w: 28, al: 'dir' },
      { cab: ['BENEFÍCIO'], w: 50, al: 'dir' },
      { cab: ['RECUSARAM'], w: 57, al: 'dir' },
      { cab: ['ATENDENTE'], w: 54, al: 'dir' },
    ]
    : [
      { cab: ['CAMPANHA'], w: 128, al: 'esq' },
      { cab: ['COMEÇARAM'], w: 60, al: 'dir' },
      { cab: ['TERMINARAM'], w: 101, al: 'dir' },
      { cab: ['1ª PERG.'], w: 46, al: 'dir' },
      { cab: ['NOME'], w: 36, al: 'dir' },
      { cab: ['CPF'], w: 32, al: 'dir' },
      { cab: ['RECUSARAM'], w: 58, al: 'dir' },
      { cab: ['ATENDENTE'], w: 54, al: 'dir' },
    ];
  const iFim = cols.length - 1;
  const larguraTer = (te: number, en: number, ng = false) =>
    en > 0 ? soma(trechosTerminaram(te, en, ng).map((p) => largura(c, p.t, TAM_ROBO, p.negrito))) : 0;
  const wTexto = Math.max(larguraTer(ter, ent, true), ...cs.map((cp) => larguraTer(n0(R(cp).terminaram), n0(R(cp).entraram))));
  const zeroCinza = (v: number, negrito = false) => cel(c, num(v), 'dir', { cor: v > 0 ? COR.g900 : COR.g400, negrito, tam: 8.8 });
  const colunasOnde = (o: ReturnType<typeof ondePararam>, negrito = false): Celula[] => [
    zeroCinza(o.primeira, negrito), zeroCinza(o.nome, negrito), zeroCinza(o.cpf, negrito),
    ...(comBeneficio ? [zeroCinza(o.beneficio, negrito)] : []),
    zeroCinza(o.recusaram, negrito), zeroCinza(o.atendente, negrito),
  ];
  const elegiveis = (r: Partial<CampanhaAval['robo']>, negrito = false): Celula[] =>
    entregas ? [celElegiveisRobo(c, n0(r.entregues_elegiveis), n0(r.entregues), negrito)] : [];
  const linhas: LinhaTab[] = cs.map((cp, i) => {
    const r = R(cp);
    const etq: Etiqueta[] = maioriaAtrasada(cp) ? [{ t: 'maioria do número fora do ar', cor: COR.ambar, icone: 'bola' }] : [];
    return {
      h: Math.max(k.hRobo, etq.length ? 26 : 0),
      cel: [
        celNomeEtiquetas(c, rot(cp), etq, 8.8),
        zeroCinza(n0(r.entraram)),
        celTerminaram(c, n0(r.terminaram), n0(r.entraram), wTexto),
        ...elegiveis(r),
        ...colunasOnde(onde[i]),
      ],
    };
  });
  const total: LinhaTab = {
    cel: [
      cel(c, 'Total', 'esq', { negrito: true, tam: 8.8 }),
      cel(c, num(ent), 'dir', { negrito: true, tam: 8.8 }),
      celTerminaram(c, ter, ent, wTexto, true),
      ...elegiveis({ entregues: n0(t.robo_entregues), entregues_elegiveis: n0(t.robo_entregues_elegiveis) }, true),
      ...colunasOnde({
        primeira: somaO((o) => o.primeira), nome: somaO((o) => o.nome), cpf: somaO((o) => o.cpf),
        beneficio: somaO((o) => o.beneficio), recusaram: somaO((o) => o.recusaram), atendente: somaO((o) => o.atendente),
      }, true),
    ],
  };
  return tabela(c, y, cols, linhas, total, {
    hCab: entregas ? 26 : 22, h: k.hRobo, hTotal: k.hRobo, grupo: { de: entregas ? 4 : 3, ate: iFim, rot: 'ONDE PARARAM' },
    espacoCab: entregas && comBeneficio ? 0 : 0.3,
  });
}

// ————— página 2 · equipe —————

function blocoEquipe(c: Ctx, d: AvaliacaoDados, topo: number, k: Densidade, maxPessoas: number): number {
  const t = d.totais;
  const f = n0(t.fechados);
  const y = secao(c, 'Equipe', topo, [
    { t: `${num(f)} ${plural(f, 'fechado', 'fechados')} no dia`, negrito: true, cor: COR.g900 },
    { t: ' · recebeu e fechou de todos os números', cor: COR.g400 },
  ]);
  const eq = ordenarEquipe(d.equipe ?? []);
  if (!eq.length) {
    txt(c, 'Nenhuma pessoa ativa na equipe.', MARGEM, y, { tam: 8.5, cor: COR.g400 });
    return y + 8.5 * CAP;
  }
  // NÃO ELEGÍVEIS = os que a pessoa marcou nas campanhas do relatório (ne_campanhas): os mesmos
  // números do "Quem marcou" e da mensagem
  type L = { nome: string; distribuidos: number; fechados: number; naoEleg: number; agrupado?: boolean };
  let pessoas: L[] = eq.map((p: PessoaAval) => ({
    nome: limpar(p.nome), distribuidos: n0(p.distribuidos), fechados: n0(p.fechados), naoEleg: neCampanhasDe(p, d),
  }));
  if (pessoas.length > maxPessoas) {
    const fica = pessoas.slice(0, maxPessoas - 1);
    const resto = pessoas.slice(maxPessoas - 1);
    pessoas = [...fica, {
      nome: `Outras ${resto.length} pessoas`, agrupado: true,
      distribuidos: soma(resto.map((p) => p.distribuidos)), fechados: soma(resto.map((p) => p.fechados)),
      naoEleg: soma(resto.map((p) => p.naoEleg)),
    }];
  }
  const maxF = Math.max(0, ...eq.map((p) => n0(p.fechados)));
  const lideres = maxF > 0 ? eq.filter((p) => n0(p.fechados) === maxF).length : 0;
  const maxR = Math.max(1, ...pessoas.map((p) => p.distribuidos));
  const cols: Coluna[] = [
    { cab: ['NOME'], w: 168, al: 'esq' },
    { cab: ['RECEBEU'], w: 187, al: 'dir' },
    { cab: ['FECHOU'], w: 80, al: 'dir' },
    { cab: ['NÃO ELEGÍVEIS'], w: 80, al: 'dir' },
  ];
  const linhas: LinhaTab[] = pessoas.map((p) => {
    const top = !p.agrupado && maxF > 0 && p.fechados === maxF;
    const comSelo = top && lideres === 1;
    return {
      fundo: top ? COR.verdeFundo : undefined,
      marca: top ? COR.verde : undefined,
      cel: [
        (x, tp, w, h) => {
          const tt = tp + (h - 9 * CAP) / 2;
          const wSelo = comSelo ? larguraSelo(c, 'MAIS FECHOU') : 0;
          const wn = txt(c, p.nome, x + PADX, tt, {
            tam: 9, negrito: !p.agrupado, cor: p.agrupado ? COR.g600 : COR.g900, max: w - PADX - 10 - (wSelo ? wSelo + 8 : 0),
          });
          if (comSelo) selo(c, 'MAIS FECHOU', x + PADX + wn + 8, tp + (h - 14) / 2, COR.verde, COR.verdeSelo);
        },
        (x, tp, w, h) => {
          const tt = tp + (h - 9 * CAP) / 2;
          txt(c, num(p.distribuidos), x + w - PADX, tt, { tam: 9, negrito: true, cor: p.distribuidos ? COR.g900 : COR.g400, alinhar: 'dir' });
          const bx = x + 14, bw = w - PADX - 14 - 34;
          barra(c, bx, tp + h / 2 - 2.5, bw, 5, p.distribuidos / maxR, COR.equipeBarra);
        },
        (x, tp, w, h) => {
          const tt = tp + (h - 9 * CAP) / 2;
          const wv = txt(c, num(p.fechados), x + w - PADX, tt, {
            tam: 9, negrito: true, cor: top ? COR.verde : p.fechados ? COR.g900 : COR.g400, alinhar: 'dir',
          });
          if (top) estrela(c, x + w - PADX - wv - 7, tt + 9 * CAP / 2, 3.6, COR.verde);
        },
        cel(c, num(p.naoEleg), 'dir', { tam: 9, cor: p.naoEleg ? COR.g600 : COR.g400 }),
      ],
    };
  });
  const total: LinhaTab = {
    cel: [
      cel(c, 'Total', 'esq', { negrito: true, tam: 9 }),
      cel(c, num(soma(pessoas.map((p) => p.distribuidos))), 'dir', { negrito: true, tam: 9 }),
      cel(c, num(soma(pessoas.map((p) => p.fechados))), 'dir', { negrito: true, tam: 9 }),
      cel(c, num(soma(pessoas.map((p) => p.naoEleg))), 'dir', { negrito: true, tam: 9 }),
    ],
  };
  return tabela(c, y, cols, linhas, total, { hCab: 22, h: k.hEquipe, hTotal: k.hEquipe + 2 });
}

// ————— página 2 · como ler —————

/** Definições (só do dia; com corte, "Seguiram elegíveis" vale até o horário do corte). */
export function comoLer(d: Pick<AvaliacaoDados, 'ate'>): [string, string][] {
  const ate = horaCheia(d.ate);
  return [
    ['Entradas:', 'clientes diferentes que chegaram pelo número de cada campanha no dia, contando quem já estava no sistema.'],
    ['Já estavam no sistema:', 'já tinham entrado antes (por qualquer campanha ou número) e voltaram pela mensagem do anúncio; o Gerenciador de Anúncios também conta.'],
    ['Seguiram elegíveis:', `clientes novos do dia que não foram marcados como não elegíveis até ${ate ?? 'o fim do período'}; quem escreveu com o número fora do ar não conta.`],
    ['Não elegível:', 'cliente que não pode seguir com o processo (ex.: não recebe benefício do INSS). Pode ser marcado pelo robô ou por alguém da equipe.'],
    ['Melhor tráfego:', 'campanha com mais clientes novos que seguiram elegíveis; quem escreveu com o número fora do ar não conta.'],
    ['Robô concluiu:', 'dos clientes novos que começaram o fluxo do robô no dia, quantos chegaram ao fim; quem conclui é entregue na hora a um atendente. Seguem elegíveis: os entregues que não foram marcados como não elegíveis.'],
    ['Recebeu:', 'clientes distribuídos à pessoa no dia, de qualquer número.'],
    ['Fechou:', 'negócios ganhos creditados a ela no dia.'],
    ['Quem marcou:', 'o robô ou a pessoa que marcou cada não elegível do dia nas campanhas (podem ser clientes que chegaram antes); a coluna “Não elegíveis” da Equipe usa os mesmos números.'],
  ];
}

function blocoComoLer(c: Ctx, d: AvaliacaoDados, topo: number): number {
  const pad = 14, tam = 8.5, passo = 12;
  const larg = UTIL - 2 * pad;
  const linhas: { termo?: string; resto: string }[] = [];
  for (const [termo, def] of comoLer(d)) {
    const wT = largura(c, termo, tam, true) + 4;
    quebrar(c, def, tam, false, larg, larg - wT).forEach((l, i) => linhas.push(i === 0 ? { termo, resto: l } : { resto: l }));
  }
  const tTit = topo + pad;
  const tLin = tTit + 9.5 * CAP + 10;
  const h = Math.round(tLin + (linhas.length - 1) * passo + tam * CAP + pad - topo);
  if (!c.pg) return topo + h;
  ret(c, MARGEM, topo, UTIL, h, { fundo: COR.cartao, borda: COR.borda, raio: 6 });
  txt(c, 'Como ler este relatório', MARGEM + pad, tTit, { tam: 9.5, negrito: true, cor: COR.navy });
  let y = tLin;
  for (const l of linhas) {
    let x = MARGEM + pad;
    if (l.termo) x += txt(c, l.termo, x, y, { tam, negrito: true, cor: COR.g900 }) + 4;
    txt(c, l.resto, x, y, { tam, cor: COR.g600 });
    y += passo;
  }
  return topo + h;
}

// ————— rodapé —————

function rodape(c: Ctx, d: AvaliacaoDados, pagina: number, total: number) {
  fio(c, MARGEM, TOPO_RODAPE, MARGEM + UTIL, TOPO_RODAPE, COR.borda, 0.6);
  const quando = geradoEmBrt(d.gerado_em);
  const ref = quando ? ` · ${quando}` : dataBr(d.dia) ? ` · Referente a ${dataBr(d.dia)}` : '';
  const t = TOPO_RODAPE + 9;
  txt(c, `Gerado automaticamente pelo Atenvo${ref}`, MARGEM, t, { tam: 7.5, cor: COR.g400, max: 380 });
  txt(c, `Página ${pagina} de ${total}`, MARGEM + UTIL, t, { tam: 7.5, cor: COR.g400, alinhar: 'dir' });
}

// ————— montagem das páginas —————

interface Plano1 { k: Densidade; modo: ModoAlertas; hGrafico: number; folga: number; fim: number }
interface Plano2 { k: Densidade; maxPessoas: number; comoLer: boolean; hGrafico: number; fim: number }
/** Menor altura aceitável do gráfico no último recurso (dias absurdos: muitas campanhas, alertas e pessoas). */
const GRAFICO_MIN = 104;

/** Página 1. Devolve onde o conteúdo termina. `folga` = espaço extra entre os blocos (sobra da página). */
function pagina1(c: Ctx, d: AvaliacaoDados, cs: CampanhaAval[], p: Plano1): number {
  const k = p.k, g = k.gap + p.folga;
  faixaPrincipal(c, d);
  // o período dos dados já está na faixa; aqui, o que a página traz (como na página 2)
  let y = tituloPagina(c, 'Visão do dia', ALT_FAIXA + 3 + 18, `Resumo, alertas e campanhas · ${ddmm(d.dia)}`);
  y = blocoKpis(c, d, cs, y) + g;
  y = blocoAlertas(c, d, y, p.modo, k) + g;
  y = blocoCampanhas(c, d, cs, y, k);
  if (!p.hGrafico) return y;
  blocoGrafico(c, cs, y + g, p.hGrafico);
  return y + g + p.hGrafico;
}

/** Página 2. Devolve onde o conteúdo termina. O gráfico só vem pra cá quando não coube na página 1. */
function pagina2(c: Ctx, d: AvaliacaoDados, cs: CampanhaAval[], p: Plano2): number {
  const k = p.k;
  faixaSecundaria(c, d);
  let y = tituloPagina(c, 'Detalhe', ALT_FAIXA_2 + 2 + 20, `Não elegíveis, robô e equipe · ${ddmm(d.dia)}`);
  y = blocoNE(c, d, y, k) + k.gap;
  y = blocoRobo(c, d, cs, y, k) + k.gap;
  y = blocoEquipe(c, d, y, k, p.maxPessoas);
  if (p.hGrafico) {
    blocoGrafico(c, cs, y + k.gap, p.hGrafico);
    return y + k.gap + p.hGrafico;
  }
  return p.comoLer ? blocoComoLer(c, d, y + Math.min(k.gap, 20)) : y;
}

/** Alertas em cartões (até 4) ou lista compacta (mais de 4; ou quando os cartões não cabem). */
const modosAlertas = (d: AvaliacaoDados): ModoAlertas[] => (listarAlertas(d).length > MAX_CARTOES ? ['compacto'] : ['cartoes', 'compacto']);

/** Página 1 com o gráfico de altura `hGrafico` (0 = sem gráfico) e os alertas em `modo`: a 1ª densidade que cabe, ou null. */
function planoPagina1(c: Ctx, d: AvaliacaoDados, cs: CampanhaAval[], hGrafico: number, modo: ModoAlertas): Plano1 | null {
  const m = medir(c);
  for (const k of DENSIDADES) {
    const fim = pagina1(m, d, cs, { k, modo, hGrafico, folga: 0, fim: 0 });
    if (fim <= FIM) {
      // a sobra vira respiro entre os blocos (até 8 pt em cada um); o resto fica embaixo
      const nGaps = hGrafico ? 3 : 2;
      const folga = Math.max(0, Math.min(8, Math.floor((FIM - fim) / (nGaps + 1))));
      return { k, modo, hGrafico, folga, fim: fim + nGaps * folga };
    }
  }
  return null;
}

/** O 1º modo de alertas (na ordem de modosAlertas) em que a página 1 cabe com o gráfico de altura `hGrafico`. */
const planoPagina1Modos = (c: Ctx, d: AvaliacaoDados, cs: CampanhaAval[], hGrafico: number): Plano1 | null =>
  modosAlertas(d).map((modo) => planoPagina1(c, d, cs, hGrafico, modo)).find((p) => p) ?? null;

/** Página 1 sem gráfico no modo mais denso possível: onde o conteúdo termina. */
function fimPagina1Denso(c: Ctx, d: AvaliacaoDados, cs: CampanhaAval[]): { k: Densidade; modo: ModoAlertas; fim: number } {
  const k = DENSIDADES[DENSIDADES.length - 1];
  const modo: ModoAlertas = 'compacto';
  return { k, modo, fim: pagina1(medir(c), d, cs, { k, modo, hGrafico: 0, folga: 0, fim: 0 }) };
}

/**
 * Página 2: a 1ª densidade que cabe; no limite, menos motivos por cartão e pessoas agrupadas.
 * `reduzido` = precisou agrupar motivos ou pessoas (algum dado deixou de aparecer um a um).
 */
function planoPagina2(c: Ctx, d: AvaliacaoDados, cs: CampanhaAval[], hGrafico: number): Plano2 & { cabe: boolean; reduzido: boolean } {
  const m = medir(c);
  const comoLer = !hGrafico;
  const fim = (k: Densidade, maxPessoas: number, cl: boolean) => pagina2(m, d, cs, { k, maxPessoas, comoLer: cl, hGrafico, fim: 0 });
  for (const k of DENSIDADES) {
    const f = fim(k, k.maxPessoas, comoLer);
    if (f <= FIM) return { k, maxPessoas: k.maxPessoas, comoLer, hGrafico, fim: f, cabe: true, reduzido: false };
  }
  // dado vem antes de definição: sem o "como ler", mas com todos os motivos e todas as pessoas
  if (comoLer) {
    for (const k of DENSIDADES) {
      const f = fim(k, k.maxPessoas, false);
      if (f <= FIM) return { k, maxPessoas: k.maxPessoas, comoLer: false, hGrafico, fim: f, cabe: true, reduzido: false };
    }
  }
  // último recurso, nesta ordem: encolhem os motivos, agrupa pessoas (a equipe pesa mais)
  const ultimo = DENSIDADES[DENSIDADES.length - 1];
  for (let p = ultimo.maxPessoas; p >= 2; p--) {
    for (let mot = ultimo.maxMot; mot >= 1; mot--) {
      const k = { ...ultimo, maxMot: mot };
      const f = fim(k, p, false);
      if (f <= FIM) {
        const reduzido = mot < ultimo.maxMot || p < ultimo.maxPessoas;
        return { k, maxPessoas: p, comoLer: false, hGrafico, fim: f, cabe: true, reduzido };
      }
    }
  }
  const k = { ...ultimo, maxMot: 1 };
  return { k, maxPessoas: 2, comoLer: false, hGrafico, fim: fim(k, 2, false), cabe: false, reduzido: true };
}

/**
 * Alertas e gráfico, nesta ordem (o 1º que cabe vence):
 *   (1) alertas em CARTÕES, gráfico na página 1 (altura cheia);
 *   (2) cartões, gráfico na página 2 no lugar do "como ler" (altura cheia, sem agrupar motivos
 *       nem pessoas);
 *   (3) só então a LISTA COMPACTA de alertas: gráfico na página 1; depois na página 2;
 *   (4) gráfico encolhido até GRAFICO_MIN na página 1; (5) na página 2 (agrupando motivos e
 *       pessoas só o necessário). Nunca some.
 * Com mais de MAX_CARTOES alertas não há cartões: começa direto no (3).
 */
function planejar(c: Ctx, d: AvaliacaoDados, cs: CampanhaAval[]): { p1: Plano1; p2: Plano2 } {
  for (const modo of modosAlertas(d)) {
    const cheio = planoPagina1(c, d, cs, GRAFICO_H, modo);
    if (cheio) return { p1: cheio, p2: planoPagina2(c, d, cs, 0) };
    const p1Sem = planoPagina1(c, d, cs, 0, modo);
    if (!p1Sem) continue;
    const p2Com = planoPagina2(c, d, cs, GRAFICO_H);
    // com cartões, levar o gráfico pra página 2 só vale se lá não precisar agrupar nenhum dado
    if (p2Com.cabe && (modo === 'compacto' || !p2Com.reduzido)) return { p1: p1Sem, p2: p2Com };
  }
  const p1Sem = planoPagina1Modos(c, d, cs, 0) ?? { ...fimPagina1Denso(c, d, cs), hGrafico: 0, folga: 0 };
  // encolhido: o modo/densidade da página 1 que deixa mais espaço pro gráfico
  const denso = fimPagina1Denso(c, d, cs);
  const sobra1 = FIM - denso.fim - denso.k.gap;
  if (sobra1 >= GRAFICO_MIN) {
    const p1 = planoPagina1Modos(c, d, cs, Math.min(GRAFICO_H, Math.floor(sobra1)));
    if (p1) return { p1, p2: planoPagina2(c, d, cs, 0) };
  }
  const p2Sem = planoPagina2(c, d, cs, 0);
  // encolhido na página 2: a menor altura aceitável com o mínimo de agrupamento; o que sobrar
  // nesse plano ainda cresce o gráfico (até a altura cheia)
  const p2Min = planoPagina2(c, d, cs, GRAFICO_MIN);
  if (p2Min.cabe) {
    const h = Math.min(GRAFICO_H, GRAFICO_MIN + Math.floor(FIM - p2Min.fim));
    const p2 = h > GRAFICO_MIN ? planoPagina2(c, d, cs, h) : p2Min;
    return { p1: p1Sem, p2: p2.cabe ? p2 : p2Min };
  }
  // dia impossível: o gráfico fica na página com mais espaço, com o que sobrar (página 2 no
  // máximo de agrupamento)
  const ultimo = DENSIDADES[DENSIDADES.length - 1];
  const fim2Denso = pagina2(medir(c), d, cs, { k: { ...ultimo, maxMot: 1 }, maxPessoas: 2, comoLer: false, hGrafico: 0, fim: 0 });
  const sobra2 = FIM - fim2Denso - ultimo.gap;
  const h1 = Math.floor(sobra1), h2 = Math.floor(sobra2);
  if (h1 >= h2 && h1 > 40) return { p1: { ...denso, hGrafico: h1, folga: 0, fim: denso.fim + denso.k.gap + h1 }, p2: p2Sem };
  if (h2 > 40) return { p1: p1Sem, p2: planoPagina2(c, d, cs, h2) };
  return { p1: p1Sem, p2: p2Sem };
}

async function prepararPdf(d: AvaliacaoDados) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const fb = await doc.embedFont(StandardFonts.HelveticaBold);
  const cs = ordenarCampanhas(d.campanhas ?? []);
  const dados: AvaliacaoDados = {
    ...d, campanhas: cs, equipe: d.equipe ?? [], totais: d.totais ?? ({} as AvaliacaoDados['totais']),
  };
  const base: Ctx = { pg: null, f, fb };
  const { p1, p2 } = planejar(base, dados, cs);
  return { doc, base, cs, dados, p1, p2 };
}

/**
 * Onde o conteúdo de cada página termina (pt, de cima pra baixo), o limite acima do rodapé, em
 * que página ficou o gráfico (e com que altura) e se os alertas saíram em cartões ou em lista.
 * Usado nos testes de robustez: nada pode passar de `limite`.
 */
export async function medirLayout(d: AvaliacaoDados): Promise<{
  pagina1: number; pagina2: number; limite: number; grafico: boolean; paginaGrafico: 1 | 2 | null;
  alturaGrafico: number; alertas: ModoAlertas; comoLer: boolean; pessoasAgrupadas: boolean; motivosAgrupados: boolean;
  quemAgrupado: boolean;
}> {
  const { p1, p2, dados } = await prepararPdf(d);
  const h = p1.hGrafico || p2.hGrafico;
  return {
    pagina1: p1.fim, pagina2: p2.fim, limite: FIM, grafico: h > 0,
    paginaGrafico: p1.hGrafico ? 1 : p2.hGrafico ? 2 : null, alturaGrafico: h, alertas: p1.modo,
    comoLer: p2.comoLer,
    pessoasAgrupadas: (dados.equipe ?? []).length > p2.maxPessoas,
    motivosAgrupados: motivosDoDia(dados).length > p2.k.maxMot,
    quemAgrupado: 1 + quemMarcou(dados).pessoas.length > p2.k.maxMot,
  };
}

/**
 * Todo texto que o PDF desenha (já em WinAnsi), na ordem do desenho. Conferência nos testes:
 * nada de comparação com o dia anterior pode chegar ao papel.
 */
export async function textoDoPdf(d: AvaliacaoDados): Promise<string[]> {
  const log: string[] = [];
  await desenhar(d, log);
  return log;
}

/** Relatório diário em PDF (A4, 2 páginas). Função pura: mesmos dados → mesmos bytes. */
export async function montarPdf(d: AvaliacaoDados): Promise<Uint8Array> {
  return await desenhar(d);
}

async function desenhar(d: AvaliacaoDados, log?: string[]): Promise<Uint8Array> {
  const { doc, base: b0, cs, dados, p1, p2 } = await prepararPdf(d);
  const base: Ctx = log ? { ...b0, log } : b0;

  const pag1 = doc.addPage([LARG, ALT]);
  pagina1({ ...base, pg: pag1 }, dados, cs, p1);
  rodape({ ...base, pg: pag1 }, dados, 1, PAGINAS);

  const pag2 = doc.addPage([LARG, ALT]);
  pagina2({ ...base, pg: pag2 }, dados, cs, p2);
  rodape({ ...base, pg: pag2 }, dados, 2, PAGINAS);

  doc.setTitle(winAnsi(`Relatório diário CAF — ${ddmm(dados.dia)}/${String(dados.dia ?? '').slice(0, 4)}`), { showInWindowTitleBar: true });
  doc.setAuthor('Atenvo');
  doc.setSubject('Avaliação diária da Central de Assessoria Financeira');
  doc.setCreator('Atenvo');
  doc.setProducer('Atenvo');
  doc.setLanguage('pt-BR');
  const ms = dados.gerado_em ? Date.parse(String(dados.gerado_em).replace(/(\.\d{3})\d+/, '$1')) : NaN;
  if (Number.isFinite(ms)) {
    doc.setCreationDate(new Date(ms));
    doc.setModificationDate(new Date(ms));
  }
  return await doc.save();
}
