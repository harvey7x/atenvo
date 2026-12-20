// avaliacao-diaria/pdf2.ts — RELATÓRIO DO DIA EM PDF, FORMATO NOVO (pedido do dono, 16/11/2026:
// "todos os relatórios do dia precisam ser assim", igual ao relatório do mês): gráficos, ícones e
// as métricas completas — entradas por hora e por campanha, quem voltou (origem × campanha),
// não elegíveis com motivo e quem marcou, robô, fechados por campanha e por atendente, Iris do
// dia (atendeu, qualificou, aceitou, custo) e pontos de atenção.
//
// Módulo PURO, como pdf.ts: sem rede, sem env, sem relógio. Tudo sai de AvaliacaoDados (RPC
// avaliacao_diaria_dados) + ExtrasDia (RPC avaliacao_diaria_extras). Reaproveita de pdf.ts o
// winAnsi, as datas, o período, "seguiram elegíveis" e o texto dos alertas, então a mensagem e os
// dois PDFs nunca discordam sobre número nem sobre o que é alerta.
//
// REGRAS DO DONO que continuam valendo: SÓ O DIA (nenhum número, coluna ou frase compara com o dia
// anterior); cabeçalho "Dados de hoje até 22:00"; NUNCA a sigla "NE" (sempre "não elegível").
//
// Layout: A4 retrato (595,28 × 841,89 pt), margens de 40 pt, 7 páginas, coordenadas de cima para
// baixo. Cada página é desenhada em fluxo e MEDIDA: se algo passar do rodapé o módulo LANÇA erro
// ("layout estourou"), e quem chama (index.ts) cai no PDF antigo em vez de mandar um PDF cortado.
//
// Fontes: Helvetica / Helvetica-Bold (WinAnsi). Todo texto passa por winAnsi().
import { PDFDocument, StandardFonts, rgb } from 'npm:pdf-lib@1.17.1';
import type { PDFFont, PDFPage } from 'npm:pdf-lib@1.17.1';
import type { AvaliacaoDados, CampanhaAval } from './comum.ts';
import { ddmm, horaCheia, listarAlertas, retornosDe } from './comum.ts';
import { dataPorExtenso, elegiveisDe, geradoEmBrt, nomeArquivoPdf, periodoDados, textoAlerta, winAnsi } from './pdf.ts';

export { nomeArquivoPdf };

// ————— dados extras (RPC avaliacao_diaria_extras) —————

export interface FunilIris {
  atendidas_sessoes?: number; atendidas_contatos?: number; coorte_novas?: number; qualificadas?: number; reprovadas?: number;
  propostas_portab?: number; aceite_sim?: number; aceite_duvida?: number; aceite_nao?: number;
  docs_algum?: number; docs_completos?: number; fechou_aceite?: number;
}
export interface IaDia {
  calls?: number; tin?: number; tout?: number; cache?: number; sessoes?: number; sessoes_iris?: number;
  calls_iris?: number; tin_iris?: number; tout_iris?: number;
  voz_notas?: number; voz_chars?: number; voz_segundos?: number;
  maiores_conversas?: { chamadas: number; tokens_in: number; tokens_out: number }[];
}
export interface CreditoDia { falhas?: number; primeira?: string | null; ultima?: string | null; episodios?: { de: string; ate: string | null }[] }
export interface PessoaExtras {
  usuario_id: string; nome: string; msgs?: number; conversas?: number;
  rec?: Record<string, number>; fech?: Record<string, number>; ne?: Record<string, number>;
}
export interface NeCampanha { ne: number; robo: number; equipe: number; motivos?: { motivo: string; n: number; robo?: number }[] }
export interface QuemNe { tipo: 'robo' | 'pessoa'; usuario_id: string | null; nome: string; n: number }
export interface ExtrasDia {
  dia: string; ate?: string | null;
  /** Não elegíveis do dia por campanha (canais.campanha, como o Dashboard) e quem marcou (todas as origens). v2 da RPC; JSON antigo não tem. */
  ne_campanhas?: Record<string, NeCampanha>;
  ne_quem?: QuemNe[];
  entradas_hora?: Record<string, number[]>;
  fechados_campanhas?: Record<string, number>;
  equipe_campanhas?: PessoaExtras[];
  iris?: { funil?: FunilIris; ia?: IaDia; credito?: CreditoDia };
  gerado_em?: string;
}

/** Tarifa usada na ESTIMATIVA de custo (US$ por milhão de tokens). Fontes divergem; o PDF avisa que pode dobrar. */
export const PRECO = { entrada: 0.75, saida: 3.75, cache: 0.075 };

// ————— tokens visuais —————

const LARG = 595.28, ALT = 841.89, MX = 40, W = LARG - 2 * MX;
const TOPO = 70, LIMITE = 794;
const INK = '#14171c', INK2 = '#4b5563', MUTED = '#8a93a0', LINE = '#e4e8ee', BG2 = '#f5f7fa', BRAND = '#19c37d';
const COR: Record<string, string> = { diego: '#2a78d6', antonio: '#eb6834', antonio2: '#6250d6', juros: '#1baf7a' };
const NOME: Record<string, string> = { diego: 'Diego', antonio: 'Antônio', antonio2: 'Antônio 2.0', juros: 'Juros' };
const ORDEM = ['diego', 'antonio', 'antonio2', 'juros'];
const ROTULO_PARA_CHAVE: Record<string, string> = {
  'Empréstimo · Diego': 'diego', 'Empréstimo · Antônio': 'antonio', 'Empréstimo · Antônio 2.0': 'antonio2', 'Juros abusivos · Andrius': 'juros',
};
const MOTIVOS: Record<string, string> = {
  sem_beneficio_inss: 'Não recebe benefício do INSS', sem_emprestimo_banco: 'Sem empréstimo nas 5 financeiras', nao_mora_rs: 'Mora fora do RS',
  sem_interesse: 'Sem interesse', muitos_processos: 'Já tem muitos processos', sem_categoria: 'Sem motivo informado',
};

const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
function mix(c1: string, c2: string, t: number): string {
  const a = [1, 3, 5].map((i) => parseInt(c1.slice(i, i + 2), 16));
  const b = [1, 3, 5].map((i) => parseInt(c2.slice(i, i + 2), 16));
  return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
const rampa = (t: number) => mix('#eef3fa', '#1d56a8', Math.pow(Math.max(0, Math.min(1, t)), 0.85));
function tintaSobre(bg: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b < 150 ? '#ffffff' : INK;
}

const n0 = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const num = (v: number): string => Math.round(n0(v)).toLocaleString('pt-BR');
const dec = (v: number, c = 1): string => v.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
const pct = (p: number, b: number, c = 0): string => (b > 0 ? `${dec((p / b) * 100, c)}%` : '–');
const usd = (v: number, c = 2): string => 'US$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });

// ————— caneta (primitivas sobre pdf-lib; y de cima para baixo) —————

type Alinha = 'e' | 'c' | 'd';
interface OptTxt { t?: number; b?: boolean; c?: string; a?: Alinha; max?: number }
interface OptRet { fill?: string; stroke?: string; sw?: number; r?: number }

const ICONES: Record<string, string> = {
  inbox: 'M3 13l3-8h12l3 8v6H3z M3 13h5l1.5 3h5L16 13h5',
  ne: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M6.5 6.5l11 11',
  check: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M7.5 12.5l3 3 6-7',
  iris: 'M8 8h8a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3z M12 8V5 M10.5 5h3 M9.5 12.4h.1 M14.5 12.4h.1',
  cost: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M14.5 9c-.6-1-1.6-1.5-2.7-1.5-1.5 0-2.6.8-2.6 2 0 3 5.8 1.5 5.8 4.5 0 1.3-1.2 2.2-2.8 2.2-1.3 0-2.4-.6-3-1.7 M12 6v1.5 M12 16.5V18',
  volta: 'M5 12a7 7 0 1 1 2.2 5.1 M5 18v-5h5',
  alerta: 'M12 4l9 16H3z M12 10v4.5 M12 17.2v.1',
};

class Caneta {
  constructor(public pg: PDFPage, public f: PDFFont, public fb: PDFFont, public log?: string[]) {}
  fonte(b?: boolean): PDFFont { return b ? this.fb : this.f; }
  larg(s: string, t: number, b = false): number { return this.fonte(b).widthOfTextAtSize(winAnsi(s), t); }
  /** Corta com reticências para caber em `max`. */
  caber(s: string, max: number, t: number, b = false): string {
    let r = winAnsi(s);
    if (this.larg(r, t, b) <= max) return r;
    while (r.length > 1 && this.larg(r + '...', t, b) > max) r = r.slice(0, -1);
    return r.trimEnd() + '...';
  }
  texto(s: string, x: number, yBase: number, o: OptTxt = {}): void {
    const t = o.t ?? 8, b = !!o.b;
    let r = winAnsi(s);
    if (!r) return;
    if (o.max) r = this.caber(r, o.max, t, b);
    this.log?.push(r);
    const w = this.larg(r, t, b);
    const px = o.a === 'c' ? x - w / 2 : o.a === 'd' ? x - w : x;
    this.pg.drawText(r, { x: px, y: ALT - yBase, size: t, font: this.fonte(b), color: hex(o.c ?? INK) });
  }
  /** Quebra em linhas que cabem em `w`. */
  quebrar(s: string, w: number, t: number, b = false): string[] {
    const pal = winAnsi(s).split(' ').filter(Boolean);
    const linhas: string[] = [];
    let cur = '';
    for (const p of pal) {
      const teste = cur ? `${cur} ${p}` : p;
      if (cur && this.larg(teste, t, b) > w) { linhas.push(cur); cur = p; } else cur = teste;
    }
    if (cur) linhas.push(cur);
    return linhas;
  }
  /** Texto com **negrito**, quebrado em `w`; devolve a altura usada. */
  rico(s: string, x: number, y: number, w: number, t: number, o: { c?: string; lh?: number; medir?: boolean } = {}): number {
    const lh = o.lh ?? t * 1.42;
    if (!o.medir) this.log?.push(winAnsi(s.replace(/\*\*/g, '')));
    const runs: { p: string; b: boolean; cola: boolean }[] = [];
    s.split('**').forEach((seg, i) => {
      const txt = winAnsi(seg);
      const partes = txt.split(' ');
      partes.forEach((p, j) => {
        if (!p) return;
        // sem espaço entre este pedaço e o anterior (ex.: "**Juros**:" ou "**99 s**.")
        const cola = j === 0 && i > 0 && !/^\s/.test(txt) && runs.length > 0;
        runs.push({ p, b: i % 2 === 1, cola });
      });
    });
    let cx = x, cy = y + t, linhas = 1;
    const esp = this.larg(' ', t);
    for (const r of runs) {
      const rw = this.larg(r.p, t, r.b);
      if (r.cola) cx -= esp;
      if (cx > x && cx + rw > x + w) { cx = x; cy += lh; linhas++; }
      if (!o.medir) this.pg.drawText(r.p, { x: cx, y: ALT - cy, size: t, font: this.fonte(r.b), color: hex(o.c ?? '#232831') });
      cx += rw + esp;
    }
    return linhas * lh;
  }
  alturaRico(s: string, w: number, t: number, lh?: number): number { return this.rico(s, 0, 0, w, t, { lh, medir: true }); }
  ret(x: number, y: number, w: number, h: number, o: OptRet = {}): void {
    const r = Math.min(o.r ?? 0, w / 2, h / 2);
    if (r <= 0.1) {
      this.pg.drawRectangle({ x, y: ALT - y - h, width: w, height: h, color: o.fill ? hex(o.fill) : undefined, borderColor: o.stroke ? hex(o.stroke) : undefined, borderWidth: o.stroke ? (o.sw ?? 0.7) : 0 });
      return;
    }
    const d = `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`;
    this.pg.drawSvgPath(d, { x, y: ALT - y, color: o.fill ? hex(o.fill) : undefined, borderColor: o.stroke ? hex(o.stroke) : undefined, borderWidth: o.stroke ? (o.sw ?? 0.7) : 0 });
  }
  linha(x1: number, y1: number, x2: number, y2: number, c = LINE, sw = 0.6): void {
    this.pg.drawLine({ start: { x: x1, y: ALT - y1 }, end: { x: x2, y: ALT - y2 }, thickness: sw, color: hex(c) });
  }
  bolinha(cx: number, cy: number, r: number, fill: string): void {
    this.pg.drawCircle({ x: cx, y: ALT - cy, size: r, color: hex(fill) });
  }
  caminho(d: string, x: number, y: number, escala: number, o: { fill?: string; stroke?: string; sw?: number } = {}): void {
    this.pg.drawSvgPath(d, { x, y: ALT - y, scale: escala, color: o.fill ? hex(o.fill) : undefined, borderColor: o.stroke ? hex(o.stroke) : undefined, borderWidth: o.stroke ? (o.sw ?? 1.8) : 0, borderLineCap: 1 as never });
  }
  icone(nome: string, x: number, y: number, cor: string, tam = 18): void {
    this.caminho(ICONES[nome], x, y, tam / 24, { stroke: cor, sw: 1.8 });
  }
}

// ————— componentes —————

function cabecalho(c: Caneta, d: AvaliacaoDados): void {
  // logo: anel verde aberto + estrela
  const r = 12.8, cx = 17, cy = 21, a0 = (-52 * Math.PI) / 180, a1 = a0 + (322 * Math.PI) / 180;
  const p = (a: number) => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
  c.caminho(`M ${p(a0)} A ${r} ${r} 0 1 1 ${p(a1)}`, MX, 22, 0.5, { stroke: BRAND, sw: 3.7 });
  c.caminho('M30.5 4 L32.3 9.2 L37.5 11 L32.3 12.8 L30.5 18 L28.7 12.8 L23.5 11 L28.7 9.2 Z', MX, 22, 0.5, { fill: BRAND });
  c.texto('Atenvo', MX + 27, 32, { t: 10, b: true });
  c.texto('CAF  ·  RELATÓRIO DO DIA', MX + 27, 41, { t: 6.2, c: MUTED });
  const pill = `${ddmm(d.dia)}/${String(d.dia).slice(0, 4)}`;
  const w = c.larg(pill, 7.6, true) + 16;
  c.ret(LARG - MX - w, 26, w, 15, { fill: BG2, r: 7.5 });
  c.texto(pill, LARG - MX - w / 2, 36.2, { t: 7.6, b: true, c: INK2, a: 'c' });
  c.linha(MX, 52, LARG - MX, 52, BRAND, 1.5);
}

function rodape(c: Caneta, d: AvaliacaoDados, n: number, total: number): void {
  c.linha(MX, 806, LARG - MX, 806, LINE);
  const ger = geradoEmBrt(d.gerado_em);
  c.texto(`${periodoDados(d)}${ger ? `  ·  gerado em ${ger}` : ''}`, MX, 816, { t: 6, c: MUTED });
  c.texto(`${n} / ${total}`, LARG - MX, 816, { t: 6, c: MUTED, a: 'd' });
}

function titulo(c: Caneta, t: string, sub: string, kicker?: string): number {
  let y = TOPO;
  if (kicker) { c.texto(kicker, MX, y + 6, { t: 6.4, b: true, c: BRAND }); y += 10; }
  c.texto(t, MX, y + 17, { t: 18, b: true });
  y += 24;
  const h = c.rico(sub, MX, y, Math.min(W, 420), 8.6, { c: INK2 });
  return y + h + 8;
}

function h2(c: Caneta, t: string, y: number): number {
  c.texto(t, MX, y + 9, { t: 9.4, b: true });
  return y + 16;
}

function kpis(c: Caneta, y: number, itens: { icone: string; cor?: string; valor: string; rotulo: string; nota?: string; corValor?: string }[]): number {
  const gap = 6, n = itens.length, w = (W - gap * (n - 1)) / n, h = 62;
  itens.forEach((k, i) => {
    const x = MX + i * (w + gap);
    c.ret(x, y, w, h, { stroke: LINE, r: 7 });
    c.icone(k.icone, x + 8, y + 7, k.cor ?? BRAND, 15);
    c.texto(k.valor, x + 8, y + 40, { t: 18, b: true, c: k.corValor ?? INK, max: w - 14 });
    c.texto(k.rotulo, x + 8, y + 50, { t: 7.4, b: true, max: w - 12 });
    if (k.nota) c.texto(k.nota, x + 8, y + 58, { t: 6, c: MUTED, max: w - 12 });
  });
  return y + h + 8;
}

function bullets(c: Caneta, y: number, itens: string[], w = W): number {
  let yy = y;
  for (const s of itens) {
    c.ret(MX, yy + 3.2, 4.2, 4.2, { fill: BRAND, r: 1 });
    const h = c.rico(s, MX + 10, yy, w - 10, 8);
    yy += h + 3.6;
  }
  return yy;
}

function nota(c: Caneta, s: string, y: number, w = W): number {
  return y + c.rico(s, MX, y, w, 6.5, { c: MUTED, lh: 8.6 }) + 4;
}

interface Col { t: string; w: number; a?: 'e' | 'd' }
type Cel = string | { t: string; b?: boolean; c?: string; ponto?: string };
function tabela(c: Caneta, y: number, cols: Col[], linhas: Cel[][], o: { rh?: number } = {}): number {
  const rh = o.rh ?? 17, tot = cols.reduce((s, k) => s + k.w, 0);
  const xs: number[] = [];
  let ax = MX;
  for (const k of cols) { xs.push(ax); ax += (k.w / tot) * W; }
  const larg = (i: number) => (cols[i].w / tot) * W;
  cols.forEach((k, i) => {
    const d = (k.a ?? (i === 0 ? 'e' : 'd')) === 'd';
    c.texto(k.t.toUpperCase(), d ? xs[i] + larg(i) - 4 : xs[i] + 4, y + 10, { t: 5.8, b: true, c: MUTED, a: d ? 'd' : 'e', max: larg(i) - 6 });
  });
  c.linha(MX, y + 14, MX + W, y + 14);
  let yy = y + 14;
  for (const l of linhas) {
    l.forEach((cel, i) => {
      const k = cols[i], d = (k.a ?? (i === 0 ? 'e' : 'd')) === 'd';
      const o2 = typeof cel === 'string' ? { t: cel } : cel;
      let x0 = d ? xs[i] + larg(i) - 4 : xs[i] + 4;
      if (o2.ponto) { c.bolinha(x0 + 3.2, yy + rh / 2, 3.2, o2.ponto); x0 += 11; }
      c.texto(o2.t, x0, yy + rh / 2 + 2.8, { t: 7.6, b: o2.b, c: o2.c, a: d ? 'd' : 'e', max: larg(i) - 10 - (o2.ponto ? 11 : 0) });
    });
    yy += rh;
    c.linha(MX, yy, MX + W, yy, '#eef1f5');
  }
  return yy + 4;
}

interface Seg { v: number; cor: string; txt: string[] }
function barras100(c: Caneta, y: number, linhas: { rot: string; sub?: string; segs: Seg[] }[], o: { rh?: number; lw?: number } = {}): number {
  const rh = o.rh ?? 30, lw = o.lw ?? 86, bh = 15, pw = W - lw - 4;
  linhas.forEach((l, i) => {
    const yy = y + i * rh;
    c.texto(l.rot, MX + lw - 8, yy + rh / 2 + 1.5, { t: 8, b: true, a: 'd', max: lw - 10 });
    if (l.sub) c.texto(l.sub, MX + lw - 8, yy + rh / 2 + 9.5, { t: 5.8, c: MUTED, a: 'd', max: lw - 10 });
    const tot = l.segs.reduce((s, g) => s + Math.max(0, g.v), 0) || 1;
    let x = MX + lw;
    const yb = yy + (rh - bh) / 2;
    for (const g of l.segs) {
      if (g.v <= 0) continue;
      const w = (pw * g.v) / tot;
      c.ret(x, yb, Math.max(w - 1, 0.8), bh, { fill: g.cor });
      for (const cand of g.txt) {
        if (w >= c.larg(cand, 7.2, true) + 8) { c.texto(cand, x + w / 2, yb + bh / 2 + 2.5, { t: 7.2, b: true, c: tintaSobre(g.cor), a: 'c' }); break; }
      }
      x += w;
    }
  });
  return y + linhas.length * rh + 2;
}

function barrasH(c: Caneta, y: number, linhas: { rot: string; sub?: string; v: number; cor: string; fmt?: string }[], o: { rh?: number; lw?: number } = {}): number {
  const rh = o.rh ?? 28, lw = o.lw ?? 86, bh = 12, pw = W - lw - 46;
  const max = Math.max(...linhas.map((l) => l.v), 1e-9);
  linhas.forEach((l, i) => {
    const yy = y + i * rh;
    c.texto(l.rot, MX + lw - 8, yy + rh / 2 + 1.5, { t: 8, b: true, a: 'd', max: lw - 10 });
    if (l.sub) c.texto(l.sub, MX + lw - 8, yy + rh / 2 + 9.5, { t: 5.8, c: MUTED, a: 'd', max: lw - 10 });
    c.ret(MX + lw, yy + (rh - bh) / 2, pw, bh, { fill: BG2, r: 3 });
    if (l.v > 0) c.ret(MX + lw, yy + (rh - bh) / 2, Math.max((pw * l.v) / max, 2), bh, { fill: l.cor, r: 3 });
    c.texto(l.fmt ?? num(l.v), MX + lw + pw + 6, yy + rh / 2 + 3, { t: 8.4, b: true });
  });
  return y + linhas.length * rh + 2;
}

function legenda(c: Caneta, y: number, itens: [string, string][]): number {
  let x = MX;
  for (const [t, cor] of itens) {
    const w = c.larg(t, 7) + 18;
    if (x + w > MX + W) { x = MX; y += 11; }
    c.ret(x, y + 1, 6.4, 6.4, { fill: cor, r: 1.5 });
    c.texto(t, x + 10, y + 7, { t: 7, c: INK2 });
    x += w + 8;
  }
  return y + 14;
}

function matriz(c: Caneta, y: number, o: {
  linhas: string[]; colunas: string[]; cores?: string[]; valores: number[][]; sub?: string[][]; sombra: number[][]; rh?: number; lw?: number;
}): number {
  const rh = o.rh ?? 28, lw = o.lw ?? 110, cw = (W - lw) / o.colunas.length;
  o.colunas.forEach((col, j) => {
    const cx = MX + lw + j * cw + cw / 2;
    if (o.cores?.[j]) c.ret(cx - 18, y, 36, 2.2, { fill: o.cores[j], r: 1 });
    c.texto(col, cx, y + 13, { t: 7.6, b: true, a: 'c', max: cw - 6 });
  });
  o.linhas.forEach((lin, i) => {
    const yy = y + 20 + i * rh;
    c.texto(lin, MX + lw - 8, yy + rh / 2 + 2.6, { t: 7.8, b: true, a: 'd', max: lw - 10 });
    o.colunas.forEach((_, j) => {
      const v = o.valores[i][j];
      const temSub = !!o.sub?.[i][j];
      const bg = v ? rampa(o.sombra[i][j]) : '#fafbfc';
      const x = MX + lw + j * cw + 1.2;
      c.ret(x, yy + 1.2, cw - 2.4, rh - 2.4, { fill: bg, r: 3 });
      const cx = x + (cw - 2.4) / 2;
      if (v || temSub) {
        const ink = v ? tintaSobre(bg) : '#9aa3af';
        c.texto(num(v), cx, yy + rh / 2 + (o.sub ? 0.5 : 3.4), { t: 9, b: !!v, c: ink, a: 'c' });
        if (temSub) c.texto(o.sub![i][j], cx, yy + rh / 2 + 8.6, { t: 5.6, c: ink, a: 'c', max: cw - 8 });
      } else {
        c.texto('–', cx, yy + rh / 2 + 3, { t: 8.5, c: '#c4cad3', a: 'c' });
      }
    });
  });
  return y + 20 + o.linhas.length * rh + 2;
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (v <= m * e) return m * e;
  return 10 * e;
}

function colunasHora(c: Caneta, y: number, h: number, hora: Record<string, number[]>, chaves: string[], ate: string | null | undefined): number {
  const ml = 24, mb = 14, mt = 10, pw = W - ml - 2, ph = h - mb - mt;
  const tot = Array.from({ length: 24 }, (_, i) => chaves.reduce((s, k) => s + n0(hora[k]?.[i]), 0));
  const ymax = niceMax(Math.max(...tot, 1) * 1.1);
  for (let i = 0; i <= 4; i++) {
    const yy = y + mt + ph - (ph * i) / 4;
    c.linha(MX + ml, yy, MX + W, yy, LINE, 0.5);
    c.texto(num((ymax * i) / 4), MX + ml - 4, yy + 2, { t: 6, c: MUTED, a: 'd' });
  }
  const bw = pw / 24;
  const corte = horaCheia(ate);
  const hc = corte ? parseInt(corte.slice(0, 2), 10) : 24;
  for (let i = 0; i < 24; i++) {
    const x = MX + ml + i * bw + bw * 0.15, w = bw * 0.7;
    let ycur = y + mt + ph;
    for (const k of chaves) {
      const v = n0(hora[k]?.[i]);
      if (v <= 0) continue;
      const hh = (ph * v) / ymax;
      ycur -= hh;
      c.ret(x, ycur + 0.4, w, Math.max(hh - 0.4, 0.4), { fill: COR[k] ?? MUTED });
    }
    if (tot[i] > 0) c.texto(String(tot[i]), x + w / 2, y + mt + ph - (ph * tot[i]) / ymax - 2, { t: 5.6, b: true, c: INK2, a: 'c' });
    if (i % 3 === 0 || i === 23) c.texto(`${i}h`, x + w / 2, y + h - 3, { t: 6, c: i >= hc ? '#c4cad3' : MUTED, a: 'c' });
  }
  return y + h + 4;
}

// ————— cálculos —————

interface CampCalc { c: CampanhaAval; k: string; nome: string; novas: number; retornos: number; entradas: number; ne: number; neRobo: number; neEq: number; motivos: { motivo: string; n: number }[]; fech: number }
function calcCampanhas(d: AvaliacaoDados, x: ExtrasDia): CampCalc[] {
  const lista = (d.campanhas ?? []).map((c) => {
    const k = ORDEM.includes(c.chave) ? c.chave : (ROTULO_PARA_CHAVE[c.rotulo] ?? c.chave);
    const ret = retornosDe(c);
    const entradas = n0(c.entradas);
    const novas = c.entradas_novas != null ? n0(c.entradas_novas) : Math.max(0, entradas - ret);
    const nx = x.ne_campanhas?.[k];
    const motivos = nx ? (nx.motivos ?? []).map((m) => ({ motivo: m.motivo, n: n0(m.n) }))
      : (c.ne_motivos ?? []).map((m) => ({ motivo: m.motivo || m.rotulo || 'sem_categoria', n: n0(m.n) }));
    return {
      c, k, nome: NOME[k] ?? winAnsi(c.rotulo), novas, retornos: ret, entradas,
      ne: nx ? n0(nx.ne) : n0(c.ne), neRobo: nx ? n0(nx.robo) : n0(c.ne_robo), neEq: nx ? n0(nx.equipe) : n0(c.ne_equipe), motivos,
      fech: n0(x.fechados_campanhas?.[k]),
    };
  });
  const pos = (k: string) => { const i = ORDEM.indexOf(k); return i < 0 ? ORDEM.length : i; };
  return lista.sort((a, b) => pos(a.k) - pos(b.k));
}

/** Não elegíveis e fechados de leads de OUTROS números (fora das 4 campanhas): o Dashboard também conta. */
function outrosNumeros(x: ExtrasDia): { ne: number; neRobo: number; neEq: number; fech: number } {
  const o = x.ne_campanhas?.outros;
  return { ne: n0(o?.ne), neRobo: n0(o?.robo), neEq: n0(o?.equipe), fech: n0(x.fechados_campanhas?.outros) };
}

function custoIA(ia: IaDia): { total: number; iris: number } {
  const calc = (tin: number, tout: number, cache: number) => ((tin - cache) * PRECO.entrada + cache * PRECO.cache + tout * PRECO.saida) / 1e6;
  const tin = n0(ia.tin), tout = n0(ia.tout), cache = n0(ia.cache);
  const share = tin > 0 ? n0(ia.tin_iris) / tin : 0;
  return { total: calc(tin, tout, cache), iris: calc(n0(ia.tin_iris), n0(ia.tout_iris), cache * share) };
}

function origemParaChave(rotulo: string): string {
  return ROTULO_PARA_CHAVE[winAnsi(rotulo).length ? rotulo : ''] ?? (/outros/i.test(rotulo) ? 'outros' : rotulo);
}

// ————— páginas —————

const TOTAL = 7;

function bulletsResumo(d: AvaliacaoDados, x: ExtrasDia, cs: CampCalc[]): string[] {
  const t = d.totais;
  const out: string[] = [];
  const novas = cs.reduce((s, k) => s + k.novas, 0), ret = cs.reduce((s, k) => s + k.retornos, 0);
  const melhor = cs.find((k) => k.c.chave === d.melhor_trafego);
  out.push(`**${num(n0(t.entradas))} entradas** no dia: ${num(novas)} pessoas novas e ${num(ret)} que já estavam no sistema e voltaram pelo anúncio.` +
    (melhor ? ` ${melhor.nome} foi o melhor tráfego.` : ''));
  const ou = outrosNumeros(x);
  const ne = cs.reduce((s, k) => s + k.ne, 0) + ou.ne, neRobo = cs.reduce((s, k) => s + k.neRobo, 0) + ou.neRobo, neEq = cs.reduce((s, k) => s + k.neEq, 0) + ou.neEq;
  const mot = new Map<string, number>();
  for (const k of cs) for (const m of k.motivos) mot.set(m.motivo, (mot.get(m.motivo) ?? 0) + m.n);
  for (const m of x.ne_campanhas?.outros?.motivos ?? []) mot.set(m.motivo, (mot.get(m.motivo) ?? 0) + n0(m.n));
  const topMot = [...mot.entries()].sort((a, b) => b[1] - a[1])[0];
  out.push(`**${num(ne)} não elegíveis** marcados: ${num(neRobo)} pelo robô e ${num(neEq)} pela equipe.` + (topMot ? ` Motivo mais comum: ${minus1(MOTIVOS[topMot[0]] ?? topMot[0])} (${num(topMot[1])}).` : ''));
  const fechTot = n0(t.fechados);
  const porCamp = cs.filter((k) => k.fech > 0).map((k) => `${k.nome} ${k.fech}`);
  if (ou.fech) porCamp.push(`outros números ${ou.fech}`);
  out.push(fechTot > 0 ? `**${num(fechTot)} ${fechTot === 1 ? 'fechado' : 'fechados'}** no dia` + (porCamp.length ? ` (${porCamp.join(', ')}).` : '.') : '**Nenhum fechado** registrado no dia.');
  // maior fluxo de retorno entre campanhas
  let melhorFluxo: { n: number; dest: string; orig: string } | null = null;
  for (const k of cs) for (const o of k.c.retornos_origens ?? []) {
    const ok = origemParaChave(o.rotulo);
    if (ok === k.k || ok === 'outros') continue;
    if (!melhorFluxo || o.n > melhorFluxo.n) melhorFluxo = { n: o.n, dest: k.nome, orig: NOME[ok] ?? nomeOrigem(o.rotulo) };
  }
  if (melhorFluxo && melhorFluxo.n >= 3) out.push(`**Mesma gente em campanhas diferentes:** ${num(melhorFluxo.n)} retornos do ${melhorFluxo.dest} já tinham entrado pelo ${melhorFluxo.orig}.`);
  const f = x.iris?.funil;
  if (f && n0(f.atendidas_sessoes) > 0) {
    out.push(`**Iris:** ${num(n0(f.atendidas_sessoes))} atendimentos, ${num(n0(f.aceite_sim))} aceitaram a proposta e ${num(n0(f.docs_completos))} completaram os documentos.`);
  }
  if (x.iris?.ia && n0(x.iris.ia.calls) > 0) out.push(`**Custo da IA:** cerca de ${usd(custoIA(x.iris.ia).total)} no dia (estimativa), em ${num(n0(x.iris.ia.calls))} chamadas.`);
  const cred = x.iris?.credito;
  const alerta = listarAlertas(d)[0];
  if (n0(cred?.falhas) > 0) out.push(`**Atenção:** o crédito da IA acabou no dia (${num(n0(cred?.falhas))} falhas, das ${cred?.primeira} às ${cred?.ultima}).`);
  else if (alerta) out.push(`**Atenção:** ${textoAlerta(alerta, d).titulo}.`);
  return out;
}

/** 'Não recebe benefício do INSS' → 'não recebe benefício do INSS' (só a 1ª letra). */
function minus1(s: string): string {
  const t = winAnsi(s);
  return t ? t.charAt(0).toLocaleLowerCase('pt-BR') + t.slice(1) : t;
}

function nomeOrigem(r: string): string {
  const p = winAnsi(r).split('·').map((s) => s.trim()).filter(Boolean);
  return p[p.length - 1] ?? r;
}

function pagina1(c: Caneta, d: AvaliacaoDados, x: ExtrasDia, cs: CampCalc[]): void {
  let y = titulo(c, 'Resumo do dia', `${dataPorExtenso(d.dia)}. ${periodoDados(d)}.`, 'RELATÓRIO DIÁRIO');
  const t = d.totais, f = x.iris?.funil;
  const novas = cs.reduce((s, k) => s + k.novas, 0), ret = cs.reduce((s, k) => s + k.retornos, 0);
  const ou = outrosNumeros(x);
  const ne = cs.reduce((s, k) => s + k.ne, 0) + ou.ne;
  const neRoboT = cs.reduce((s, k) => s + k.neRobo, 0) + ou.neRobo, neEqT = cs.reduce((s, k) => s + k.neEq, 0) + ou.neEq;
  y = kpis(c, y, [
    { icone: 'inbox', valor: num(n0(t.entradas)), rotulo: 'Entradas', nota: `${num(novas)} novas + ${num(ret)} retornos` },
    { icone: 'ne', cor: '#d6453d', valor: num(ne), rotulo: 'Não elegíveis', nota: `${num(neRoboT)} robô · ${num(neEqT)} equipe` },
    { icone: 'check', valor: num(n0(t.fechados)), rotulo: 'Fechados', nota: 'casos completos no CAF' },
    { icone: 'iris', cor: '#6250d6', valor: num(n0(f?.atendidas_sessoes)), rotulo: 'Atendidos pela Iris', nota: `${num(n0(f?.aceite_sim))} aceitaram a proposta` },
  ]);
  y = h2(c, 'Em um minuto', y + 2);
  y = bullets(c, y, bulletsResumo(d, x, cs));
  y = h2(c, 'Entradas novas por hora', y + 6);
  const chaves = cs.map((k) => k.k);
  y = colunasHora(c, y, 168, x.entradas_hora ?? {}, chaves, d.ate);
  y = legenda(c, y, cs.map((k) => [k.nome, COR[k.k] ?? MUTED] as [string, string]));
  y = h2(c, 'Placar das campanhas', y + 4);
  const linhas: Cel[][] = cs.map((k) => [{ t: k.nome, b: true, ponto: COR[k.k] }, num(k.novas), num(k.retornos), `${num(k.ne)}`, { t: num(k.fech), b: true }]);
  if (ou.ne > 0 || ou.fech > 0) linhas.push([{ t: 'Outros números', c: INK2 }, '–', '–', num(ou.ne), num(ou.fech)]);
  linhas.push([{ t: 'Total', b: true }, { t: num(novas), b: true }, { t: num(ret), b: true }, { t: num(ne), b: true }, { t: num(n0(t.fechados)), b: true }]);
  y = tabela(c, y, [{ t: 'Campanha', w: 3 }, { t: 'Novas', w: 2 }, { t: 'Retornos', w: 2 }, { t: 'Não elegíveis', w: 2.4 }, { t: 'Fechados', w: 2 }], linhas);
  y = nota(c, 'Novas = pessoas que ainda não estavam no sistema. Retornos = pessoas que já estavam e mandaram a mensagem do anúncio de novo. Fechados = casos completos no CAF no dia. Campanha = a do número por onde o cliente entrou, inclusive números antigos do Diego (como no Dashboard).', y);
  if (y > LIMITE) throw new Error(`layout estourou: página 1 (${y.toFixed(0)})`);
}

function pagina2(c: Caneta, d: AvaliacaoDados, x: ExtrasDia, cs: CampCalc[]): void {
  let y = titulo(c, 'Entradas e retornos', 'Quantas pessoas chegaram por cada campanha e quem já estava no sistema e voltou por outra.');
  const novas = cs.reduce((s, k) => s + k.novas, 0), ret = cs.reduce((s, k) => s + k.retornos, 0), tot = novas + ret;
  y = h2(c, 'Quanto entrou em cada campanha', y);
  const linhas: Cel[][] = cs.map((k) => [{ t: k.nome, b: true, ponto: COR[k.k] }, num(k.novas), num(k.retornos), { t: num(k.entradas), b: true }, pct(k.novas, novas)]);
  linhas.push([{ t: 'Total', b: true }, { t: num(novas), b: true }, { t: num(ret), b: true }, { t: num(tot), b: true }, '100%']);
  y = tabela(c, y, [{ t: 'Campanha', w: 3 }, { t: 'Novas', w: 2 }, { t: 'Retornos', w: 2 }, { t: 'Entradas', w: 2 }, { t: 'Parte das novas', w: 2.6 }], linhas);
  y = barrasH(c, y + 2, cs.map((k) => ({ rot: k.nome, sub: `${num(k.novas)} novas + ${num(k.retornos)} retornos`, v: k.entradas, cor: COR[k.k] ?? MUTED })), { rh: 26 });
  const pico = Array.from({ length: 24 }, (_, i) => ({ h: i, n: cs.reduce((s, k) => s + n0(x.entradas_hora?.[k.k]?.[i]), 0) })).sort((a, b) => b.n - a.n)[0];
  if (pico && pico.n > 0) y = nota(c, `Hora mais forte do dia: ${pico.h}h, com ${num(pico.n)} pessoas novas (horário de Brasília).`, y);

  y = h2(c, 'De onde vieram os retornos', y + 8);
  const rk = ['diego', 'antonio', 'antonio2', 'juros'].filter((k) => cs.some((cc) => cc.k === k));
  const linhasM = [...rk.map((k) => `Entrou antes pelo ${NOME[k]}`), 'Entrou antes por outro número'];
  const val: number[][] = linhasM.map(() => cs.map(() => 0));
  cs.forEach((k, j) => {
    for (const o of k.c.retornos_origens ?? []) {
      const ok = origemParaChave(o.rotulo);
      const i = ok === 'outros' || !rk.includes(ok) ? linhasM.length - 1 : rk.indexOf(ok);
      val[i][j] += n0(o.n);
    }
  });
  const sub = val.map((r) => r.map((v, j) => (v && cs[j].retornos ? `${pct(v, cs[j].retornos)} da coluna` : '')));
  const sombra = val.map((r) => r.map((v, j) => (cs[j].retornos ? v / cs[j].retornos : 0)));
  if (ret > 0) {
    y = matriz(c, y, { linhas: linhasM, colunas: cs.map((k) => `Voltou no ${k.nome}`), cores: cs.map((k) => COR[k.k] ?? MUTED), valores: val, sub, sombra, rh: 27, lw: 140 });
    y = nota(c, `Cada coluna é a campanha onde a pessoa mandou mensagem agora. Cada linha, por onde ela tinha entrado antes. Total de retornos no dia: ${num(ret)}.`, y);
  } else {
    y = nota(c, 'Nenhum retorno no dia: ninguém que já estava no sistema mandou de novo a mensagem do anúncio.', y);
  }
  const cruz: string[] = [];
  for (const k of cs) for (const o of k.c.retornos_origens ?? []) {
    const ok = origemParaChave(o.rotulo);
    if (ok !== k.k && ok !== 'outros' && n0(o.n) > 0) cruz.push(`**${num(n0(o.n))}** ${n0(o.n) === 1 ? 'retorno' : 'retornos'} do ${k.nome} já ${n0(o.n) === 1 ? 'tinha' : 'tinham'} entrado pelo ${NOME[ok] ?? nomeOrigem(o.rotulo)}.`);
  }
  if (cruz.length) { y = h2(c, 'Mesma gente em campanhas diferentes', y + 6); y = bullets(c, y, cruz.slice(0, 5)); }
  if (y > LIMITE) throw new Error(`layout estourou: página 2 (${y.toFixed(0)})`);
}

function pagina3(c: Caneta, d: AvaliacaoDados, x: ExtrasDia, cs: CampCalc[]): void {
  let y = titulo(c, 'Quem não ficou elegível', 'Das pessoas novas do dia, quantas seguiram elegíveis, quem marcou os não elegíveis e por quê.');
  y = h2(c, 'Quantos seguiram elegíveis', y);
  const lin = cs.map((k) => {
    const e = elegiveisDe(k.c);
    const nao = Math.max(0, e.base - e.ap);
    return { rot: k.nome, sub: `${num(e.base)} novas`, segs: [
      { v: e.ap, cor: COR[k.k] ?? MUTED, txt: [`${num(e.ap)} seguiram`, num(e.ap)] },
      { v: nao, cor: '#c9cfd8', txt: [`${num(nao)} não seguiram (${pct(nao, e.base)})`, `${num(nao)} (${pct(nao, e.base)})`, num(nao)] },
    ] as Seg[] };
  });
  y = barras100(c, y, lin, { rh: 32 });
  y = nota(c, '"Seguiram" = pessoas novas do dia que não viraram não elegíveis até o corte. Quem entrou perto do corte ainda pode ser marcado.', y);

  y = h2(c, 'Quem marcou como não elegível', y + 6);
  const ou = outrosNumeros(x);
  const q = cs.map((k) => ({ rot: k.nome, sub: `${num(k.ne)} no total`, segs: [
    { v: k.neRobo, cor: '#2b3340', txt: [`robô ${num(k.neRobo)}`, num(k.neRobo)] },
    { v: k.neEq, cor: '#9aa5b4', txt: [`equipe ${num(k.neEq)}`, num(k.neEq)] },
  ] as Seg[] }));
  if (ou.ne > 0) q.push({ rot: 'Outros números', sub: `${num(ou.ne)} no total`, segs: [
    { v: ou.neRobo, cor: '#2b3340', txt: [`robô ${num(ou.neRobo)}`, num(ou.neRobo)] },
    { v: ou.neEq, cor: '#9aa5b4', txt: [`equipe ${num(ou.neEq)}`, num(ou.neEq)] },
  ] as Seg[] });
  y = barras100(c, y, q, { rh: 28 });
  y = legenda(c, y, [['Robô (regra do RS e IA)', '#2b3340'], ['Equipe', '#9aa5b4']]);
  const quem = (x.ne_quem ?? d.nao_elegiveis_quem ?? []).filter((p) => n0(p.n) > 0);
  if (quem.length) {
    y = h2(c, 'Por pessoa', y + 2);
    y = barrasH(c, y, quem.map((p) => ({ rot: p.tipo === 'robo' ? 'Robô' : winAnsi(p.nome), v: n0(p.n), cor: p.tipo === 'robo' ? '#2b3340' : '#9aa5b4' })), { rh: 20, lw: 70 });
  }
  y = h2(c, 'Por que não eram elegíveis', y + 4);
  // 2×2 cartões com os 5 principais motivos
  const gap = 8, cw = (W - gap) / 2, ch = 92;
  cs.forEach((k, i) => {
    const cx = MX + (i % 2) * (cw + gap), cy = y + Math.floor(i / 2) * (ch + 6);
    c.ret(cx, cy, cw, ch, { stroke: LINE, r: 6 });
    c.bolinha(cx + 10, cy + 11, 3.2, COR[k.k] ?? MUTED);
    c.texto(k.nome, cx + 17, cy + 14, { t: 8, b: true });
    c.texto(`${num(k.ne)} não elegíveis`, cx + cw - 8, cy + 14, { t: 6.4, c: MUTED, a: 'd' });
    const top = [...k.motivos].sort((a, b) => b.n - a.n).slice(0, 5);
    const mx = Math.max(...top.map((m) => n0(m.n)), 1);
    top.forEach((m, r) => {
      const yy = cy + 26 + r * 12;
      const rot = MOTIVOS[m.motivo] ?? winAnsi(m.motivo.replace(/_/g, ' '));
      c.texto(rot, cx + 9, yy + 5, { t: 6.8, max: cw - 100 });
      c.ret(cx + cw - 82, yy + 0.5, 56, 5, { fill: BG2, r: 2.5 });
      c.ret(cx + cw - 82, yy + 0.5, Math.max((56 * n0(m.n)) / mx, 1.5), 5, { fill: COR[k.k] ?? MUTED, r: 2.5 });
      c.texto(num(n0(m.n)), cx + cw - 9, yy + 5.4, { t: 7, b: true, a: 'd' });
    });
    if (!top.length) c.texto('Nenhum não elegível marcado.', cx + 9, cy + 34, { t: 7, c: MUTED });
  });
  y += Math.ceil(cs.length / 2) * (ch + 6);
  if (ou.ne > 0) y = nota(c, `Mais ${num(ou.ne)} ${ou.ne === 1 ? 'não elegível' : 'não elegíveis'} de leads de outros números (fora das quatro campanhas), que o Dashboard também conta.`, y);
  if (y > LIMITE) throw new Error(`layout estourou: página 3 (${y.toFixed(0)})`);
}

function pagina4(c: Caneta, d: AvaliacaoDados, x: ExtrasDia, cs: CampCalc[]): void {
  let y = titulo(c, 'O robô de cadastro', 'Quantas pessoas novas terminam nome, CPF e benefício, e em que pergunta as demais desistem.');
  y = h2(c, 'Onde as pessoas ficam no robô', y);
  const lin = cs.map((k) => {
    const r = k.c.robo;
    const paradas = n0(r.parou_sim_nao) + n0(r.parou_nome) + n0(r.parou_cpf) + n0(r.parou_beneficio);
    const outros = Math.max(0, n0(r.entraram) - n0(r.terminaram) - paradas);
    return { rot: k.nome, sub: `${num(n0(r.entraram))} no robô`, segs: [
      { v: n0(r.terminaram), cor: '#2b3340', txt: [`${num(n0(r.terminaram))} terminaram`, num(n0(r.terminaram))] },
      { v: n0(r.parou_sim_nao), cor: '#6b7686', txt: [`${num(n0(r.parou_sim_nao))} SIM/NÃO`, num(n0(r.parou_sim_nao))] },
      { v: n0(r.parou_nome), cor: '#97a1af', txt: [num(n0(r.parou_nome))] },
      { v: n0(r.parou_cpf), cor: '#bcc4cf', txt: [num(n0(r.parou_cpf))] },
      { v: n0(r.parou_beneficio), cor: '#cdd3db', txt: [num(n0(r.parou_beneficio))] },
      { v: outros, cor: '#e1e5ea', txt: [num(outros)] },
    ] as Seg[] };
  });
  y = barras100(c, y, lin, { rh: 32 });
  y = legenda(c, y, [['Terminaram o cadastro', '#2b3340'], ['Pararam no SIM/NÃO', '#6b7686'], ['Pararam no nome', '#97a1af'], ['Pararam no CPF', '#bcc4cf'], ['Outros (recusa, atendente assumiu)', '#e1e5ea']]);
  const linhas: Cel[][] = cs.map((k) => {
    const r = k.c.robo;
    return [{ t: k.nome, b: true, ponto: COR[k.k] }, num(n0(r.entraram)), num(n0(r.terminaram)), pct(n0(r.terminaram), n0(r.entraram)), pct(n0(r.parou_sim_nao), n0(r.entraram)), num(n0(r.entregues_elegiveis))];
  });
  y = tabela(c, y + 4, [{ t: 'Campanha', w: 2.6 }, { t: 'Entraram no robô', w: 2.4 }, { t: 'Terminaram', w: 2 }, { t: '% terminaram', w: 2.2 }, { t: '% no SIM/NÃO', w: 2.2 }, { t: 'Entregues e ainda elegíveis', w: 3.4 }], linhas);
  const ler: string[] = [];
  const tot = cs.reduce((s, k) => s + n0(k.c.robo.entraram), 0), ter = cs.reduce((s, k) => s + n0(k.c.robo.terminaram), 0);
  if (tot >= 10) ler.push(`No dia, **${pct(ter, tot)}** das pessoas novas que entraram no robô terminaram o cadastro (${num(ter)} de ${num(tot)}).`);
  const comBase = cs.filter((k) => n0(k.c.robo.entraram) >= 10);
  if (comBase.length) {
    const pior = [...comBase].sort((a, b) => n0(a.c.robo.terminaram) / n0(a.c.robo.entraram) - n0(b.c.robo.terminaram) / n0(b.c.robo.entraram))[0];
    ler.push(`A campanha com menos gente terminando foi o **${pior.nome}**: ${pct(n0(pior.c.robo.terminaram), n0(pior.c.robo.entraram))} terminaram e ${pct(n0(pior.c.robo.parou_sim_nao), n0(pior.c.robo.entraram))} pararam na pergunta SIM/NÃO.`);
  }
  const entr = cs.reduce((s, k) => s + n0(k.c.robo.entregues), 0), entE = cs.reduce((s, k) => s + n0(k.c.robo.entregues_elegiveis), 0);
  if (entr >= 10) ler.push(`O robô entregou **${num(entr)}** pessoas à equipe e **${num(entE)}** delas seguem elegíveis.`);
  const med = d.totais.robo_entrega_mediana_s;
  if (med != null && n0(med) > 0) ler.push(`Tempo mediano da abertura do robô até a entrega: **${n0(med) >= 120 ? `${dec(n0(med) / 60, 1)} min` : `${num(n0(med))} s`}**.`);
  if (ler.length) { y = h2(c, 'Leitura do dia', y + 4); y = bullets(c, y, ler); }
  y = nota(c, 'Só entram aqui pessoas novas que começaram o fluxo do robô. Quem já tinha falado com a CAF antes do dia, quem preencheu o formulário do anúncio e quem chegou por importação não passa por essa contagem.', y + 4);
  if (y > LIMITE) throw new Error(`layout estourou: página 4 (${y.toFixed(0)})`);
}

function pagina5(c: Caneta, d: AvaliacaoDados, x: ExtrasDia, cs: CampCalc[]): void {
  let y = titulo(c, 'Fechados e atendentes', 'Quantos clientes fecharam no dia, em qual campanha, e o que cada atendente fez.');
  const fechTot = n0(d.totais.fechados);
  y = kpis(c, y, [
    { icone: 'check', valor: num(fechTot), rotulo: 'Fechados no dia', nota: 'regra do pódio do CAF' },
    { icone: 'inbox', cor: '#2a78d6', valor: num(cs.reduce((s, k) => s + k.novas, 0)), rotulo: 'Pessoas novas', nota: 'nas campanhas' },
    { icone: 'volta', cor: '#eb6834', valor: num(cs.reduce((s, k) => s + k.retornos, 0)), rotulo: 'Retornos', nota: 'já estavam no sistema' },
  ]);
  y = h2(c, 'Fechados por campanha', y + 2);
  y = barrasH(c, y, cs.map((k) => ({ rot: k.nome, v: k.fech, cor: COR[k.k] ?? MUTED })), { rh: 22 });
  const outros = n0(x.fechados_campanhas?.outros);
  if (outros) y = nota(c, `${num(outros)} ${outros === 1 ? 'fechado' : 'fechados'} de leads de outros números, fora das quatro campanhas.`, y);
  if (fechTot === 0) y = nota(c, 'Nenhum caso completo registrado no CAF neste dia.', y);

  const pes = (x.equipe_campanhas ?? []).filter((p) => n0(p.msgs) > 0 || Object.values(p.rec ?? {}).some((v) => v > 0) || Object.values(p.fech ?? {}).some((v) => v > 0) || Object.values(p.ne ?? {}).some((v) => v > 0));
  const soma = (m?: Record<string, number>) => Object.values(m ?? {}).reduce((s, v) => s + n0(v), 0);
  const ordenado = [...pes].sort((a, b) => soma(b.fech) - soma(a.fech) || soma(b.rec) - soma(a.rec) || a.nome.localeCompare(b.nome, 'pt-BR'));
  if (ordenado.length) {
    y = h2(c, 'Fechados por atendente e por campanha', y + 6);
    const maxF = Math.max(...ordenado.flatMap((p) => cs.map((k) => n0(p.fech?.[k.k]))), 1);
    const val = ordenado.map((p) => [...cs.map((k) => n0(p.fech?.[k.k])), soma(p.fech)]);
    const sub = ordenado.map((p) => [...cs.map((k) => (n0(p.rec?.[k.k]) ? `de ${num(n0(p.rec?.[k.k]))} recebidos` : '')), soma(p.rec) ? `de ${num(soma(p.rec))} recebidos` : '']);
    const sombra = ordenado.map((p) => [...cs.map((k) => n0(p.fech?.[k.k]) / maxF), soma(p.fech) / Math.max(...ordenado.map((q) => soma(q.fech)), 1)]);
    y = matriz(c, y, { linhas: ordenado.map((p) => winAnsi(p.nome)), colunas: [...cs.map((k) => k.nome), 'Total'], cores: [...cs.map((k) => COR[k.k] ?? MUTED), INK], valores: val, sub, sombra, rh: 28, lw: 70 });
    y = nota(c, 'O número grande é de fechados. Embaixo, quantos leads o robô distribuiu àquela pessoa na campanha no dia.', y);
    y = h2(c, 'O dia de cada atendente', y + 6);
    const linhas: Cel[][] = ordenado.map((p) => [{ t: winAnsi(p.nome), b: true }, num(soma(p.rec)), { t: num(soma(p.fech)), b: true }, num(soma(p.ne)), num(n0(p.conversas)), num(n0(p.msgs))]);
    y = tabela(c, y, [{ t: 'Atendente', w: 3 }, { t: 'Leads recebidos', w: 2.4 }, { t: 'Fechados', w: 2 }, { t: 'Não elegíveis marcados', w: 3 }, { t: 'Conversas com mensagem', w: 3.2 }, { t: 'Mensagens enviadas', w: 2.8 }], linhas);
    y = nota(c, 'Leads recebidos = pessoas que o robô distribuiu à pessoa no dia. Não elegíveis marcados = marcações feitas por ela no dia, em qualquer campanha. Mensagens = enviadas pelo Atenvo (não inclui o digitado direto no celular).', y);
  } else {
    y = nota(c, 'Nenhuma atividade de atendente registrada no dia.', y + 6);
  }
  if (y > LIMITE) throw new Error(`layout estourou: página 5 (${y.toFixed(0)})`);
}

function funil(c: Caneta, y: number, passos: [string, number, string][]): number {
  const rh = 24, lw = 150, pw = W - lw - 90, max = Math.max(passos[0][1], 1);
  passos.forEach(([rot, v, sub], i) => {
    const yy = y + i * rh, cor = mix('#a9c4e6', '#1d56a8', Math.max(0, 1 - i / Math.max(passos.length - 1, 1)) * 0.95);
    c.texto(rot, MX + lw - 8, yy + rh / 2 + 2.8, { t: 8, b: true, a: 'd', max: lw - 10 });
    c.ret(MX + lw, yy + 4, pw, rh - 8, { fill: BG2, r: 3 });
    if (v > 0) c.ret(MX + lw, yy + 4, Math.max((pw * v) / max, 2), rh - 8, { fill: cor, r: 3 });
    c.texto(num(v), MX + lw + pw + 6, yy + rh / 2 + 3, { t: 9, b: true });
    c.texto(sub, MX + lw + pw + 6 + 28, yy + rh / 2 + 3, { t: 6.6, c: MUTED });
  });
  return y + passos.length * rh + 2;
}

function pagina6(c: Caneta, d: AvaliacaoDados, x: ExtrasDia, cs: CampCalc[]): void {
  let y = titulo(c, 'Iris: atendimento e custo', 'Quantos leads a Iris atendeu no dia, quantos aceitaram a proposta e quanto a IA gastou.');
  const f = x.iris?.funil ?? {}, ia = x.iris?.ia ?? {}, at = n0(f.atendidas_sessoes);
  y = kpis(c, y, [
    { icone: 'iris', cor: '#6250d6', valor: num(at), rotulo: 'Atendimentos da Iris', nota: `${num(n0(f.atendidas_contatos))} pessoas` },
    { icone: 'check', valor: num(n0(f.qualificadas)), rotulo: 'Qualificados', nota: at >= 10 ? `${pct(n0(f.qualificadas), at)} dos atendidos` : 'passaram nas financeiras' },
    { icone: 'volta', cor: '#2a78d6', valor: num(n0(f.aceite_sim)), rotulo: 'Aceitaram a proposta', nota: `${num(n0(f.propostas_portab))} propostas enviadas` },
    { icone: 'inbox', valor: num(n0(f.docs_completos)), rotulo: 'Documentos completos', nota: `${num(n0(f.docs_algum))} enviaram algum` },
  ]);
  y = h2(c, 'Do primeiro contato ao documento', y + 2);
  const base = Math.max(at, 1);
  y = funil(c, y, [
    ['Atendidos pela Iris', at, '100%'], ['Qualificados nas financeiras', n0(f.qualificadas), at >= 10 ? pct(n0(f.qualificadas), base) : ''],
    ['Receberam a proposta', n0(f.propostas_portab), at >= 10 ? pct(n0(f.propostas_portab), base) : ''], ['Aceitaram a proposta (sim)', n0(f.aceite_sim), at >= 10 ? pct(n0(f.aceite_sim), base) : ''],
    ['Completaram os documentos', n0(f.docs_completos), at >= 10 ? pct(n0(f.docs_completos), base) : ''],
  ]);
  y = nota(c, `Percentuais sobre os atendimentos do dia. Dúvidas sobre a proposta: ${num(n0(f.aceite_duvida))}. Recusas: ${num(n0(f.aceite_nao))}. Os passos não formam uma fila única: a proposta de portabilidade vale para parte dos leads, e os documentos também são pedidos a quem segue o fluxo de empréstimo.`, y);

  const custo = custoIA(ia);
  y = h2(c, 'Quanto a IA gastou no dia', y + 6);
  const calls = n0(ia.calls), tin = n0(ia.tin), tout = n0(ia.tout);
  const cw = (W - 8) / 2;
  c.ret(MX, y, cw, 118, { stroke: LINE, r: 6 });
  c.texto('Gasto estimado (Gemini)', MX + 10, y + 16, { t: 8, b: true });
  c.texto(usd(custo.total), MX + 10, y + 42, { t: 22, b: true });
  c.texto(`${num(calls)} chamadas · ${num(n0(ia.sessoes))} conversas`, MX + 10, y + 54, { t: 6.8, c: MUTED });
  const linhasC: [string, string][] = [
    ['Por conversa atendida', n0(ia.sessoes) ? usd(custo.total / n0(ia.sessoes), 3) : '–'],
    ['Por lead atendido pela Iris', at ? usd(custo.iris / at, 3) : '–'],
    ['Texto de saída por chamada', calls ? `${num(tout / calls)} tokens` : '–'],
    ['Parte da entrada em cache', tin ? `${dec((n0(ia.cache) / tin) * 100, 0)}%` : '–'],
  ];
  linhasC.forEach(([a, b], i) => {
    c.texto(a, MX + 10, y + 70 + i * 11, { t: 7, c: INK2 });
    c.texto(b, MX + cw - 10, y + 70 + i * 11, { t: 7, b: true, a: 'd' });
  });
  const x2 = MX + cw + 8;
  c.ret(x2, y, cw, 118, { stroke: LINE, r: 6 });
  c.texto('Voz e maiores conversas', x2 + 10, y + 16, { t: 8, b: true });
  c.texto(num(n0(ia.voz_notas)), x2 + 10, y + 42, { t: 22, b: true });
  c.texto(`notas de voz da Iris · ${num(n0(ia.voz_segundos) / 60)} min de áudio`, x2 + 10, y + 54, { t: 6.8, c: MUTED });
  const mc = ia.maiores_conversas ?? [];
  c.texto('Conversas com mais chamadas à IA', x2 + 10, y + 72, { t: 7, c: INK2 });
  if (mc.length) mc.slice(0, 3).forEach((m, i) => {
    c.texto(`${i + 1}. ${num(m.chamadas)} chamadas`, x2 + 10, y + 84 + i * 11, { t: 7 });
    c.texto(usd(((n0(m.tokens_in)) * PRECO.entrada + n0(m.tokens_out) * PRECO.saida) / 1e6), x2 + cw - 10, y + 84 + i * 11, { t: 7, b: true, a: 'd' });
  });
  else c.texto('Sem chamadas à IA no dia.', x2 + 10, y + 84, { t: 7, c: MUTED });
  y += 126;
  y = nota(c, `Valores em dólar, como o Google cobra. Estimativa pelos tokens registrados (US$ ${dec(PRECO.entrada, 2)} por milhão de entrada, US$ ${dec(PRECO.saida, 2)} de saída e US$ ${dec(PRECO.cache, 3)} de entrada em cache). Se a cobrança real for a tarifa cheia, todos os valores dobram. Custo das notas de voz não incluído. Conversas e gasto incluem também as conversas da IA que não são da Iris.`, y);

  y = h2(c, 'Crédito da IA no dia', y + 6);
  const cred = x.iris?.credito;
  y = linhaDoTempo(c, y, cred, d.ate);
  if (y > LIMITE) throw new Error(`layout estourou: página 6 (${y.toFixed(0)})`);
}

/** Linha de 24 h com as quedas de crédito do dia (ou o "tudo certo"). */
function linhaDoTempo(c: Caneta, y: number, cred: CreditoDia | undefined, ate: string | null | undefined): number {
  const falhas = n0(cred?.falhas);
  const hh = (s: string) => { const m = /T(\d{2}):(\d{2})$/.exec(s) ?? /^(\d{2}):(\d{2})$/.exec(s); return m ? parseInt(m[1], 10) + parseInt(m[2], 10) / 60 : 0; };
  const corte = horaCheia(ate); const fimDia = corte ? parseInt(corte.slice(0, 2), 10) + parseInt(corte.slice(3, 5), 10) / 60 : 24;
  if (falhas === 0) {
    c.icone('check', MX, y, BRAND, 15);
    c.texto('O crédito do Gemini não acabou neste dia: nenhuma falha por falta de crédito.', MX + 22, y + 11, { t: 8 });
    return y + 24;
  }
  const lw = 0, pw = W - lw;
  c.ret(MX, y + 4, pw, 16, { fill: '#f1f5fb', r: 2 });
  const eps = (cred?.episodios ?? []).length ? cred!.episodios! : [{ de: cred?.primeira ?? '00:00', ate: cred?.ultima ?? null }];
  for (const e of eps) {
    const a = Math.max(0, hh(e.de)), b = e.ate ? Math.min(fimDia, hh(e.ate)) : fimDia;
    const x1 = MX + (pw * a) / 24, x2 = MX + (pw * Math.max(b, a + 0.12)) / 24;
    c.ret(x1, y + 5, Math.max(x2 - x1, 2.5), 14, { fill: '#d6453d', r: 1.5 });
  }
  for (let h = 0; h <= 24; h += 3) {
    c.linha(MX + (pw * h) / 24, y + 20, MX + (pw * h) / 24, y + 23, MUTED, 0.5);
    c.texto(`${h}h`, MX + (pw * h) / 24, y + 31, { t: 6, c: MUTED, a: 'c' });
  }
  c.texto(`${num(falhas)} falhas por falta de crédito, das ${cred?.primeira} às ${cred?.ultima}. Nesse tempo a Iris não responde e a conversa fica parada.`, MX, y + 46, { t: 7.8, c: '#9d2b25', b: true, max: W });
  return y + 54;
}

function pagina7(c: Caneta, d: AvaliacaoDados, x: ExtrasDia, cs: CampCalc[]): void {
  let y = titulo(c, 'Pontos de atenção', 'O que merece olhar agora e como ler cada número deste relatório.');
  const alertas = listarAlertas(d);
  const cred = x.iris?.credito;
  const itens: { cor: string; t: string; fato: string; linha?: string }[] = [];
  if (n0(cred?.falhas) > 0) itens.push({ cor: '#d6453d', t: 'Crédito da IA acabou', fato: `${num(n0(cred?.falhas))} falhas por falta de crédito, das ${cred?.primeira} às ${cred?.ultima}.`, linha: 'Ação: recarregar no Google AI Studio e conferir que a Iris voltou a responder.' });
  for (const a of alertas.slice(0, 5)) {
    const t = textoAlerta(a, d);
    itens.push({ cor: a.nivel === 'critico' ? '#d6453d' : '#e08a00', t: t.titulo, fato: t.fato, linha: t.linha ? `${t.tipoLinha}: ${t.linha}` : undefined });
  }
  const mc = x.iris?.ia?.maiores_conversas ?? [];
  if (mc[0] && n0(mc[0].chamadas) >= 150) itens.push({ cor: '#e08a00', t: 'Conversa com muitas chamadas à IA', fato: `Uma única conversa fez ${num(n0(mc[0].chamadas))} chamadas à IA no dia.`, linha: 'Ação: investigar o motivo e, se for repetição, limitar as chamadas por conversa.' });
  if (!itens.length) {
    c.icone('check', MX, y, BRAND, 16);
    c.texto('Nenhum alerta no dia: campanhas com entradas, números conectados e crédito da IA em dia.', MX + 24, y + 12, { t: 8.6, b: true });
    y += 30;
  } else {
    for (const it of itens) {
      const h = 14 + c.alturaRico(it.fato, W - 26, 7.8) + (it.linha ? c.alturaRico(it.linha, W - 26, 7.4) : 0) + 4;
      c.ret(MX, y, W, h, { stroke: LINE, r: 6 });
      c.bolinha(MX + 11, y + 11, 3.6, it.cor);
      c.texto(it.t, MX + 20, y + 13.5, { t: 8.6, b: true, max: W - 30 });
      let yy = y + 17;
      yy += c.rico(it.fato, MX + 20, yy, W - 30, 7.8);
      if (it.linha) c.rico(it.linha, MX + 20, yy, W - 30, 7.4, { c: INK2 });
      y += h + 5;
    }
  }
  y = h2(c, 'Como ler os números', y + 8);
  const defs: [string, string][] = [
    ['Período.', `${periodoDados(d)}. Só o dia: nada aqui compara com outro dia.`],
    ['Novas e retornos.', 'Pessoa nova = ainda não estava no sistema. Retorno = já estava e mandou de novo a mensagem do anúncio. Cada pessoa conta uma vez por campanha.'],
    ['Não elegível.', 'Marcado pelo robô (regra do RS e IA) ou pela equipe, com o motivo mostrado na página 3. Por campanha, igual ao Dashboard: conta a campanha do número por onde o cliente entrou, inclusive números antigos.'],
    ['Seguiram elegíveis.', 'Pessoas novas do dia que não viraram não elegíveis até o corte.'],
    ['Fechado.', 'Caso completo no CAF, pela regra do pódio e por quem recebe o crédito da venda. A soma é a do Dashboard do Atenvo.'],
    ['Iris.', 'Atendimentos em que a Iris falou com o cliente. Custo e conversas da IA incluem também as conversas atendidas pela IA que não são da Iris.'],
    ['Custo.', 'Estimativa em dólar a partir dos tokens. Não inclui notas de voz nem outros serviços do Google.'],
  ];
  const cw = (W - 12) / 2;
  let yl = y, yr = y;
  defs.forEach(([a, b], i) => {
    const col = i % 2, xx = MX + col * (cw + 12);
    const yy = col === 0 ? yl : yr;
    const h = c.rico(`**${a}** ${b}`, xx, yy, cw, 7.2, { c: INK2, lh: 9.4 });
    if (col === 0) yl += h + 5; else yr += h + 5;
  });
  y = Math.max(yl, yr);
  if (y > LIMITE) throw new Error(`layout estourou: página 7 (${y.toFixed(0)})`);
}

// ————— montagem —————

/** Relatório do dia em PDF, formato novo (A4, 7 páginas). Função pura: mesmos dados → mesmos bytes. */
export async function montarPdfNovo(d: AvaliacaoDados, x: ExtrasDia, log?: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const fb = await doc.embedFont(StandardFonts.HelveticaBold);
  const cs = calcCampanhas(d, x);
  const paginas: ((c: Caneta, d: AvaliacaoDados, x: ExtrasDia, cs: CampCalc[]) => void)[] = [pagina1, pagina2, pagina3, pagina4, pagina5, pagina6, pagina7];
  paginas.forEach((fn, i) => {
    const pg = doc.addPage([LARG, ALT]);
    const c = new Caneta(pg, f, fb, log);
    cabecalho(c, d);
    fn(c, d, x, cs);
    rodape(c, d, i + 1, TOTAL);
  });
  doc.setTitle(winAnsi(`Relatório do dia CAF — ${ddmm(d.dia)}/${String(d.dia ?? '').slice(0, 4)}`), { showInWindowTitleBar: true });
  doc.setAuthor('Atenvo');
  doc.setSubject('Relatório do dia da Central de Assessoria Financeira');
  doc.setCreator('Atenvo');
  doc.setProducer('Atenvo');
  doc.setLanguage('pt-BR');
  const ms = d.gerado_em ? Date.parse(String(d.gerado_em).replace(/(\.\d{3})\d+/, '$1')) : NaN;
  if (Number.isFinite(ms)) { doc.setCreationDate(new Date(ms)); doc.setModificationDate(new Date(ms)); }
  return await doc.save();
}

/** Todo texto DESENHADO no PDF novo, na ordem (conferência nos testes: sem "NE", sem comparação, números certos). */
export async function textoDoPdfNovo(d: AvaliacaoDados, x: ExtrasDia): Promise<string[]> {
  const log: string[] = [];
  await montarPdfNovo(d, x, log);
  return log;
}
