// planilha-dia-envio/pdf.ts — a PLANILHA DE CLIENTES de uma atendente em PDF (A4 deitado), para o grupo da equipe às
// 22:12, junto com o relatório do dia (dono 28/11; 18:30 até 30/11). Módulo PURO: sem rede, sem env, sem relógio (o "gerada às" vem de geradoEm).
// A mesma cara da tela: Cliente (com a linha pequena: "Passou 30/11 10:20 · Prioridade", "Desde 26/11 · 2 dias úteis" ou
// "Veio da Fila · Prioridade" e a marca "Senha do INSS"; no Remarketing, "Recuperado 30/11 10:20"), Telefone, Horário agendado, Mensagem ou ligação, Situação (com
// as cores do dono: amarelo Pendente, laranja Só falta assinar, verde Fechado, vermelho Não deu para fechar) e
// Observações. Tudo centralizado, só o Cliente à esquerda (regra do dono). Sem CPF; da senha do INSS, só a marca; a
// observação que parece ter senha já vem oculta do banco.
// Fontes padrão (Helvetica, WinAnsi): todo texto passa por winAnsi() — emoji some.
import { PDFDocument, StandardFonts, rgb } from 'npm:pdf-lib@1.17.1';
import type { PDFFont, PDFPage } from 'npm:pdf-lib@1.17.1';

export type Linha = {
  cliente: string; telefone: string | null; ligar_em: string | null; contato_tipo: string | null; situacao: string | null;
  observacao: string | null; obs_oculta: boolean; categoria: string | null; passou_em: string | null; passagens: number;
  senha: boolean; origem: string; primeiro_dia: string | null; dias_uteis: number; resolvido_em: string | null;
  /** como entrou (dono 28/11): a Iris terminou ou a equipe assumiu */
  fonte?: string | null;
};
export type Numeros = {
  dia: number; dia_pendente: number; dia_falta_assinar: number; dia_fechado: number; dia_nao_deu: number; dia_sem_cor: number;
  dia_sem_obs: number; resolver: number; resolver_pendente: number; resolver_falta_assinar: number; resolver_sem_cor: number;
  resolver_resolvidas: number;
  /** o Remarketing (dono 30/11; o banco de antes não manda) */
  remarketing?: number; remarketing_pendente?: number; remarketing_falta_assinar?: number; remarketing_sem_cor?: number;
  remarketing_resolvidas?: number;
};
export type DadosAtendente = {
  atendente_id: string; atendente: string; do_dia: Linha[]; mexidas: Linha[]; numeros: Numeros;
  /** dono 30/11: quem o Henrique recuperou e entrou no dia ou a equipe mexeu no dia (o banco de antes não manda) */
  remarketing?: Linha[];
};
type Secao = 'dia' | 'resolver' | 'remarketing';
export type DadosDia = { dia: string; ini: string; fim: string; atendentes: DadosAtendente[] };

// ————— texto seguro para WinAnsi (o mesmo da avaliação diária) —————
const CP1252_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const WINANSI = new Set<number>([
  ...Array.from({ length: 0x7e - 0x20 + 1 }, (_, i) => 0x20 + i),
  ...Array.from({ length: 0xff - 0xa0 + 1 }, (_, i) => 0xa0 + i),
  ...[...CP1252_EXTRA].map((ch) => ch.codePointAt(0) ?? 0x20),
]);
const TROCAS: Record<string, string> = {
  '→': ' – ', '←': ' – ', '−': '–', '‐': '-', '‑': '-', '‒': '–', '―': '—', '✓': '', '✔': '', ' ': ' ',
  ' ': ' ', ' ': ' ', '​': '', '‌': '', '‍': '', '️': '', '﻿': '', '­': '',
};
export function winAnsi(s: unknown): string {
  const orig = String(s ?? '').normalize('NFC').replace(/[\r\n\t\v\f]+/g, ' ');
  let out = '';
  for (const ch of orig) {
    const cp = ch.codePointAt(0) ?? 0;
    const troca = TROCAS[ch];
    if (troca !== undefined) { out += troca; continue; }
    if (WINANSI.has(cp)) { out += ch; continue; }
    const base = ch.normalize('NFKD').replace(/\p{M}/gu, '');
    if (base && [...base].every((b) => WINANSI.has(b.codePointAt(0) ?? 0))) out += base;
  }
  return out.replace(/ {2,}/g, ' ').trim();
}

// ————— datas e números (Brasília: UTC−3 fixo, sem horário de verão desde 2019) —————
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const emSP = (iso: string) => {
  const d = new Date(Date.parse(iso) - 3 * 3_600_000).toISOString();
  return { dia: d.slice(0, 10), hora: d.slice(11, 16) };
};
const ddmm = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const semana = (dia: string) => DIAS[new Date(Date.UTC(+dia.slice(0, 4), +dia.slice(5, 7) - 1, +dia.slice(8, 10))).getUTCDay()];
/** "segunda, 30/11" */
export const diaPorExtenso = (dia: string) => `${semana(dia)}, ${ddmm(dia)}`;
const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "Da sexta, 27/11 às 18h até segunda, 30/11 às 18h" (a mesma frase da tela) */
export function textoJanela(ini: string, fim: string): string {
  const a = emSP(ini); const b = emSP(fim);
  const h = (x: string) => (x.endsWith(':00') ? `${Number(x.slice(0, 2))}h` : x.replace(':', 'h'));
  return `Da ${diaPorExtenso(a.dia)} às ${h(a.hora)} até ${diaPorExtenso(b.dia)} às ${h(b.hora)}`;
}
const diaHora = (iso: string) => { const x = emSP(iso); return `${ddmm(x.dia)} ${x.hora}`; };
/** os dígitos do cadastro (555199998888) → "(51) 99999-8888" — como a tela (foneDaPlanilha): o celular que chega sem o
    nono dígito (o WhatsApp guarda os do RS assim) ganha o 9; fixo (começa com 2 a 5) fica com 8 dígitos */
export function fone(t: string | null): string {
  let d = String(t ?? '').replace(/\D/g, '');
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) {
    const n = d.slice(2);
    return /[6-9]/.test(n[0]) ? `(${d.slice(0, 2)}) 9${n.slice(0, 4)}-${n.slice(4)}` : `(${d.slice(0, 2)}) ${n.slice(0, 4)}-${n.slice(4)}`;
  }
  return d || '—';
}
const SITUACAO: Record<string, string> = {
  pendente: 'Pendente', falta_assinar: 'Só falta assinar', fechado: 'Fechado', nao_deu: 'Não deu para fechar',
};
const CONTATO: Record<string, string> = { mensagem: 'Mensagem', ligacao: 'Ligação' };
const CATEGORIA: Record<string, string> = { quente: 'Prioridade', documentacao: 'Documentação', sem_resposta: 'Sem resposta' };

/** a linha pequena embaixo do nome (a mesma da tela) */
export function linhaPequena(l: Linha, secao: Secao): string {
  const cat = l.categoria && CATEGORIA[l.categoria] ? ` · ${CATEGORIA[l.categoria]}` : '';
  /* o Remarketing (dono 30/11): "Recuperado 30/11 10:20 · Prioridade" (o Henrique recuperou) ou "Assumido …" */
  if (secao === 'remarketing') {
    return l.passou_em ? `${l.fonte === 'assumiu' ? 'Assumido' : 'Recuperado'} ${diaHora(l.passou_em)}${cat}` : '';
  }
  if (secao === 'dia') {
    return l.passou_em ? `${l.fonte === 'assumiu' ? 'Assumido' : 'Passou'} ${diaHora(l.passou_em)}${cat}${l.passagens > 1 ? ` · ${l.passagens}x` : ''}` : '';
  }
  if (l.origem === 'fila' && !l.passou_em) return `Veio da Fila${cat}`;
  if (!l.primeiro_dia) return '';
  const n = l.dias_uteis;
  return `Desde ${ddmm(l.primeiro_dia)} · ${n} ${n === 1 ? 'dia útil' : 'dias úteis'}`;
}

/** a legenda da mensagem no grupo e o nome do arquivo (textos para o dono aprovar) */
export const legendaDe = (atendente: string, dia: string) => `Planilha de clientes · ${atendente} · ${diaPorExtenso(dia)}`;
export const nomeArquivoDe = (atendente: string, dia: string) =>
  `Planilha de clientes - ${winAnsi(atendente).replace(/[\\/:*?"<>|]+/g, '')} - ${dia.slice(8, 10)}-${dia.slice(5, 7)}.pdf`;

// ————— desenho —————
const W = 842; const H = 595; const M = 30;
const cor = (hex: string) => rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);
const TX = cor('#141210'); const CINZA = cor('#5F6670'); const FIO = cor('#E3E5E8'); const CAB = cor('#F2F3F5');
const AZUL = cor('#1F56B8'); const VERM = cor('#B3261E');
const TINTA: Record<string, { linha: string; pilula: string; ponto: string }> = {
  pendente: { linha: '#FFF4C7', pilula: '#FCE291', ponto: '#E3AE12' },
  falta_assinar: { linha: '#FFE7D4', pilula: '#FDCAA4', ponto: '#EE8A3C' },
  fechado: { linha: '#E3F5EA', pilula: '#BEE8CE', ponto: '#2FA866' },
  nao_deu: { linha: '#FDE2E4', pilula: '#F7C0C4', ponto: '#DC4653' },
};
/** as colunas: Cliente à esquerda, o resto centralizado (regra do dono) */
const COLS = [
  { t: 'CLIENTE', w: 190 }, { t: 'TELEFONE', w: 96 }, { t: 'HORÁRIO AGENDADO', w: 86 }, { t: 'MENSAGEM OU LIGAÇÃO', w: 96 },
  { t: 'SITUAÇÃO', w: 118 }, { t: 'OBSERVAÇÕES', w: W - 2 * M - (190 + 96 + 86 + 96 + 118) },
];

type Ctx = { doc: PDFDocument; f: PDFFont; fb: PDFFont; pg: PDFPage; y: number; paginas: PDFPage[] };

function cortar(t: string, f: PDFFont, tam: number, larg: number): string {
  let s = winAnsi(t);
  if (f.widthOfTextAtSize(s, tam) <= larg) return s;
  while (s.length > 1 && f.widthOfTextAtSize(s + '…', tam) > larg) s = s.slice(0, -1);
  return s.trimEnd() + '…';
}
/** quebra em linhas que cabem na largura; até maxLinhas (a última corta com …) */
function quebrar(t: string, f: PDFFont, tam: number, larg: number, maxLinhas: number): string[] {
  const palavras = winAnsi(t).split(' ').filter(Boolean);
  const linhas: string[] = [];
  let atual = '';
  for (let p of palavras) {
    while (f.widthOfTextAtSize(p, tam) > larg && p.length > 1) {     // palavra maior que a coluna: parte
      let i = p.length; while (i > 1 && f.widthOfTextAtSize(p.slice(0, i), tam) > larg) i--;
      if (atual) { linhas.push(atual); atual = ''; }
      linhas.push(p.slice(0, i)); p = p.slice(i);
    }
    const tent = atual ? `${atual} ${p}` : p;
    if (f.widthOfTextAtSize(tent, tam) <= larg) atual = tent; else { linhas.push(atual); atual = p; }
  }
  if (atual) linhas.push(atual);
  if (linhas.length <= maxLinhas) return linhas;
  const r = linhas.slice(0, maxLinhas);
  r[maxLinhas - 1] = cortar(`${r[maxLinhas - 1]} ${linhas[maxLinhas]}`, f, tam, larg);
  if (!r[maxLinhas - 1].endsWith('…')) r[maxLinhas - 1] = cortar(r[maxLinhas - 1] + ' …', f, tam, larg);
  return r;
}
const texto = (c: Ctx, t: string, x: number, y: number, tam: number, f: PDFFont, color = TX) =>
  c.pg.drawText(winAnsi(t), { x, y: H - y, size: tam, font: f, color });
const centro = (c: Ctx, t: string, x: number, w: number, y: number, tam: number, f: PDFFont, color = TX) => {
  const s = cortar(t, f, tam, w - 8);
  c.pg.drawText(s, { x: x + (w - f.widthOfTextAtSize(s, tam)) / 2, y: H - y, size: tam, font: f, color });
};
const caixa = (c: Ctx, x: number, y: number, w: number, h: number, fill?: ReturnType<typeof cor>, borda?: ReturnType<typeof cor>) =>
  c.pg.drawRectangle({ x, y: H - y - h, width: w, height: h, ...(fill ? { color: fill } : {}), ...(borda ? { borderColor: borda, borderWidth: 0.6 } : {}) });

function novaPagina(c: Ctx) {
  c.pg = c.doc.addPage([W, H]);
  c.paginas.push(c.pg);
  c.y = M;
}
function cabecalhoTabela(c: Ctx) {
  /* o título que não cabe numa linha vai em duas (HORÁRIO / AGENDADO), sem cortar */
  const H_CAB = 24;
  caixa(c, M, c.y, W - 2 * M, H_CAB, CAB);
  let x = M;
  COLS.forEach((col, i) => {
    let linhas = [col.t];
    if (c.fb.widthOfTextAtSize(winAnsi(col.t), 7.5) > col.w - 10) {
      const p = col.t.split(' ');
      const meio = Math.ceil(p.length / 2);
      linhas = [p.slice(0, meio).join(' '), p.slice(meio).join(' ')];
    }
    linhas.forEach((t, k) => {
      const y = c.y + (linhas.length === 1 ? 15 : 10 + k * 9);
      if (i === 0) texto(c, t, x + 6, y, 7.5, c.fb, CINZA);
      else centro(c, t, x, col.w, y, 7.5, c.fb, CINZA);
    });
    x += col.w;
  });
  c.y += H_CAB;
}
const ALTURA_RODAPE = 26;
function cabe(c: Ctx, h: number) { return c.y + h <= H - M - ALTURA_RODAPE; }

function linhaDaTabela(c: Ctx, l: Linha, secao: Secao) {
  const obsW = COLS[5].w - 12;
  const obs = l.obs_oculta ? ['(oculta: pode ter senha)'] : l.observacao ? quebrar(l.observacao, c.f, 8, obsW, 4) : ['—'];
  const h = Math.max(30, 10 + obs.length * 10);
  if (!cabe(c, h)) { novaPagina(c); cabecalhoTabela(c); }
  const t = l.situacao ? TINTA[l.situacao] : undefined;
  if (t) caixa(c, M, c.y, W - 2 * M, h, cor(t.linha));
  c.pg.drawLine({ start: { x: M, y: H - c.y - h }, end: { x: W - M, y: H - c.y - h }, thickness: 0.5, color: FIO });
  const meio = c.y + h / 2;
  let x = M;
  // Cliente: o nome e a linha pequena (com a marca da senha do INSS no fim)
  const sub = linhaPequena(l, secao);
  const marca = l.senha ? 'Senha do INSS' : '';
  texto(c, cortar(l.cliente, c.fb, 9, COLS[0].w - 12), x + 6, meio - 1, 9, c.fb);
  if (sub || marca) {
    const larg = COLS[0].w - 12;
    const mw = marca ? c.fb.widthOfTextAtSize(marca, 7) + 8 : 0;
    const s = sub ? cortar(sub, c.f, 7.5, larg - mw) : '';
    texto(c, s, x + 6, meio + 9, 7.5, c.f, CINZA);
    if (marca) {
      const mx = x + 6 + (s ? c.f.widthOfTextAtSize(s, 7.5) + 6 : 0);
      caixa(c, mx - 2, meio + 2.5, c.fb.widthOfTextAtSize(marca, 7) + 4, 9.5, undefined, AZUL);
      texto(c, marca, mx, meio + 9.5, 7, c.fb, AZUL);
    }
  }
  x += COLS[0].w;
  centro(c, fone(l.telefone), x, COLS[1].w, meio + 3, 8.5, c.f); x += COLS[1].w;
  centro(c, l.ligar_em ? diaHora(l.ligar_em) : '—', x, COLS[2].w, meio + 3, 8.5, c.f); x += COLS[2].w;
  centro(c, l.contato_tipo ? CONTATO[l.contato_tipo] ?? '—' : '—', x, COLS[3].w, meio + 3, 8.5, c.f); x += COLS[3].w;
  // Situação: a pílula com a cor do dono
  if (l.situacao && t) {
    const rot = SITUACAO[l.situacao] ?? l.situacao;
    const pw = Math.min(COLS[4].w - 12, c.fb.widthOfTextAtSize(winAnsi(rot), 8) + 16);
    caixa(c, x + (COLS[4].w - pw) / 2, meio - 7, pw, 14, cor(t.pilula));
    centro(c, rot, x, COLS[4].w, meio + 3, 8, c.fb);
  } else centro(c, '—', x, COLS[4].w, meio + 3, 8.5, c.f, CINZA);
  x += COLS[4].w;
  // Observações (até 4 linhas, centralizadas)
  const y0 = meio - (obs.length * 10) / 2 + 7;
  obs.forEach((o, i) => centro(c, o, x, COLS[5].w, y0 + i * 10, 8, c.f, l.obs_oculta || !l.observacao ? CINZA : TX));
  c.y += h;
}

function resumo(c: Ctx, itens: { rotulo: string; n: number; ponto?: string; alerta?: boolean }[]) {
  let x = M;
  for (const it of itens) {
    const s = winAnsi(`${it.rotulo} ${it.n.toLocaleString('pt-BR')}`);
    const w = c.f.widthOfTextAtSize(s, 8.5) + (it.ponto ? 22 : 14);
    caixa(c, x, c.y, w, 17, undefined, it.alerta && it.n > 0 ? VERM : FIO);
    if (it.ponto) c.pg.drawCircle({ x: x + 9, y: H - c.y - 8.5, size: 2.8, color: cor(it.ponto) });
    texto(c, s, x + (it.ponto ? 15 : 7), c.y + 12, 8.5, c.f, it.alerta && it.n > 0 ? VERM : TX);
    x += w + 6;
  }
  c.y += 17;
}

/** o PDF de uma atendente num dia */
export async function montarPdf(d: DadosDia, a: DadosAtendente, geradoEm: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(winAnsi(`Planilha de clientes - ${a.atendente} - ${ddmm(d.dia)}`));
  doc.setAuthor('Atenvo');
  const c: Ctx = { doc, f: await doc.embedFont(StandardFonts.Helvetica), fb: await doc.embedFont(StandardFonts.HelveticaBold), pg: null as unknown as PDFPage, y: M, paginas: [] };
  novaPagina(c);
  const n = a.numeros;
  texto(c, `Planilha de clientes · ${a.atendente}`, M, c.y + 16, 17, c.fb); c.y += 26;
  texto(c, maiuscula(diaPorExtenso(d.dia)), M, c.y + 11, 11, c.fb); c.y += 15;
  texto(c, textoJanela(d.ini, d.fim), M, c.y + 9, 9, c.f, CINZA); c.y += 18;
  resumo(c, [
    { rotulo: 'Pendente', n: n.dia_pendente, ponto: TINTA.pendente.ponto },
    { rotulo: 'Só falta assinar', n: n.dia_falta_assinar, ponto: TINTA.falta_assinar.ponto },
    { rotulo: 'Fechado', n: n.dia_fechado, ponto: TINTA.fechado.ponto },
    { rotulo: 'Não deu para fechar', n: n.dia_nao_deu, ponto: TINTA.nao_deu.ponto },
    { rotulo: 'Sem cor', n: n.dia_sem_cor },
    { rotulo: 'Sem observação', n: n.dia_sem_obs, alerta: true },
  ]);
  c.y += 14;
  // Do dia
  texto(c, `Do dia (${n.dia.toLocaleString('pt-BR')})`, M, c.y + 11, 12, c.fb); c.y += 18;
  if (a.do_dia.length) { cabecalhoTabela(c); for (const l of a.do_dia) linhaDaTabela(c, l, 'dia'); }
  else { texto(c, 'Nenhum cliente do dia.', M, c.y + 10, 9, c.f, CINZA); c.y += 16; }
  // Para resolver: o que a equipe mexeu no dia, e os números
  if (!cabe(c, 80)) novaPagina(c); else c.y += 18;
  texto(c, `Para resolver: mexidos no dia (${a.mexidas.length.toLocaleString('pt-BR')})`, M, c.y + 11, 12, c.fb); c.y += 16;
  texto(c, `${n.resolver.toLocaleString('pt-BR')} em Para resolver no total · Pendente ${n.resolver_pendente.toLocaleString('pt-BR')} · ` +
    `Só falta assinar ${n.resolver_falta_assinar.toLocaleString('pt-BR')} · Sem cor ${n.resolver_sem_cor.toLocaleString('pt-BR')} · ` +
    `Resolvidos no dia ${n.resolver_resolvidas.toLocaleString('pt-BR')}`, M, c.y + 9, 8.5, c.f, CINZA);
  c.y += 16;
  if (a.mexidas.length) { cabecalhoTabela(c); for (const l of a.mexidas) linhaDaTabela(c, l, 'resolver'); }
  else { texto(c, 'Ninguém de Para resolver foi mexido no dia.', M, c.y + 10, 9, c.f, CINZA); c.y += 16; }
  // Remarketing (dono 30/11): quem o Henrique recuperou — o que entrou no dia ou a equipe mexeu no dia, e os números
  const rmk = a.remarketing ?? [];
  const q = (v: number | undefined) => (v ?? 0).toLocaleString('pt-BR');
  if (!cabe(c, 80)) novaPagina(c); else c.y += 18;
  texto(c, `Remarketing: entraram ou mexidos no dia (${rmk.length.toLocaleString('pt-BR')})`, M, c.y + 11, 12, c.fb); c.y += 16;
  texto(c, `${q(n.remarketing)} no Remarketing no total · Pendente ${q(n.remarketing_pendente)} · ` +
    `Só falta assinar ${q(n.remarketing_falta_assinar)} · Sem cor ${q(n.remarketing_sem_cor)} · ` +
    `Resolvidos no dia ${q(n.remarketing_resolvidas)}`, M, c.y + 9, 8.5, c.f, CINZA);
  c.y += 16;
  if (rmk.length) { cabecalhoTabela(c); for (const l of rmk) linhaDaTabela(c, l, 'remarketing'); }
  else { texto(c, 'Ninguém do Remarketing entrou ou foi mexido no dia.', M, c.y + 10, 9, c.f, CINZA); c.y += 16; }
  // rodapé em todas as páginas
  const g = emSP(geradoEm);
  c.paginas.forEach((p, i) => {
    const s = winAnsi(`Atenvo · Planilha de clientes · gerada em ${ddmm(g.dia)} às ${g.hora} · página ${i + 1} de ${c.paginas.length}`);
    p.drawText(s, { x: W - M - c.f.widthOfTextAtSize(s, 7.5), y: M - 8, size: 7.5, font: c.f, color: CINZA });
  });
  return await doc.save();
}

/** quem recebe a planilha: quem teve cliente do dia, mexeu em "Para resolver" no dia ou teve Remarketing no dia */
export const recebe = (a: DadosAtendente) => a.do_dia.length > 0 || a.mexidas.length > 0 || (a.remarketing?.length ?? 0) > 0;
/** quantas linhas vão no PDF */
export const linhasDoPdf = (a: DadosAtendente) => a.do_dia.length + a.mexidas.length + (a.remarketing?.length ?? 0);
