// historia.ts — porta FIEL do ~/Atenvo/relatorios-v3/historia.py (relatório animado, versão 3 de 28/11).
// montarHtml(J, pdfUrl?) devolve o HTML único (celular primeiro, funciona sem JavaScript; "?parado" desliga a animação).
// É só montagem de texto: mesma ordem, mesmos textos, mesmo CSS/JS (./estatico.ts). O teste de paridade compara
// a saída com a do Python byte a byte. Regra da casa: nunca a sigla de "não elegível" em texto de tela.
import { CSS, JS, LOGO } from './estatico.ts';
import { capitalize, esc as e, iMax, milhar, pyFixed, pyFloat, pyRound } from './py.ts';
import type { Modelo } from './modelo.ts';

const n = (v: number | null | undefined, c = 0) => milhar(Number(v || 0), c);
const rs = (v: number | null | undefined) => 'R$ ' + n(v, 2);
const pct = (a: number | null | undefined, b: number | null | undefined, c = 0) => (!b ? '—' : n(100.0 * (a || 0) / b, c) + '%');
const razao = (a: number | null | undefined, b: number | null | undefined) => (b ? 100.0 * (a || 0) / b : 0.0);
const SEML = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const AZ = '#4C8DFF', AZ2 = '#8FB8FF', VD = '#35C27A', VM = '#F2695C';
const d2 = (v: number) => String(v).padStart(2, '0');
const somaL = (l: number[]) => l.reduce((t, x) => t + x, 0);

/** flt: o valor é float no Python (o inteiro sai "12.0" no data-v) */
function conta(v: number, o: { rs?: boolean; casas?: number; suf?: string; flt?: boolean } = {}): string {
  const rs_ = !!o.rs, casas = o.casas ?? 0, suf = o.suf ?? '';
  return `<b class="ct" data-v="${o.flt ? pyFloat(v) : String(v)}" data-c="${rs_ ? 2 : casas}" data-rs="${rs_ ? 1 : 0}" data-s="${suf}">${rs_ ? rs(v) : n(v, casas)}${suf}</b>`;
}
function selo(d: number | null, tom = 'bom'): string {
  if (d === null || d === undefined) return '<i class="dl nt">sem comparação</i>';
  if (Math.abs(d) < 1) return '<i class="dl nt">= igual</i>';
  const c = tom === 'nt' ? 'nt' : (d > 0 ? 'up' : 'dn');
  return `<i class="dl ${c}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}%</i>`;
}
function card(corpo: string, cls = 'c12', titulo = '', nota = '', extra = ''): string {
  const cab = titulo ? `<header><h3>${titulo}</h3>${extra}</header>` : '';
  return `<article class="cd rv ${cls}">${cab}${corpo}${nota ? `<footer>${nota}</footer>` : ''}</article>`;
}
function stat(rot: string, valor: string, sub = '', cls = ''): string {
  return `<div class="st ${cls}"><span>${e(rot)}</span>${valor}${sub ? `<small>${sub}</small>` : ''}</div>`;
}

/** gráfico de colunas com eixo, linha da média e valor ao toque; vals = números ou listas (empilhadas) */
function barras(vals: Array<number | number[]>, rots: string[], o: { cores?: string[] | null; nomes?: string[] | null; sub?: string[] | null; alto?: number; unid?: string; media?: boolean; dinheiro?: boolean } = {}): string {
  const { cores = null, nomes = null, sub = null, alto = 190, unid = '', media = true, dinheiro = false } = o;
  const tot = vals.map((v) => (Array.isArray(v) ? somaL(v) : v)); const mx = Math.max(...tot, 1e-9); const im = iMax(tot);
  const f = dinheiro ? (v: number) => rs(v) : (v: number) => n(v);
  const md = somaL(tot) / Math.max(tot.length, 1); const out = [`<div class="bc" style="--h:${alto}px">`];
  out.push(`<div class="bc-g"><i style="bottom:100%"><u>${f(mx)}</u></i><i style="bottom:50%"><u>${f(mx / 2)}</u></i><i style="bottom:0"><u>0</u></i>`
    + (media && tot.length > 2 ? `<i class="md" style="bottom:${pyFixed(100.0 * md / mx, 1)}%"><u>média ${f(md)}</u></i>` : '') + '</div><div class="bc-c">');
  vals.forEach((v, i) => {
    const partes = Array.isArray(v) ? v : [v];
    let dica = `${rots[i] ? rots[i] : i}${sub ? ' · ' + sub[i] : ''} — ${f(tot[i])}${unid ? ' ' + unid : ''}`;
    if (nomes && Array.isArray(v)) dica += ' | ' + partes.map((p, j) => (p ? `${nomes[j]} ${n(p)}` : null)).filter((x) => x !== null).join(' · ');
    const segs = partes.map((p, j) => (p ? `<i style="height:${pyFixed(100.0 * p / mx, 2)}%;background:${cores ? cores[j] : ''}"></i>` : '')).join('');
    out.push(`<div class="b${i === im ? ' mx' : ''}" style="--i:${i}" data-t="${e(dica)}">${i === im ? `<em>${f(tot[i])}</em>` : ''}<div class="b-p">${segs}</div></div>`);
  });
  out.push('</div></div><div class="bc-x">' + rots.map((r, i) => `<span>${e(r)}${sub ? `<small>${e(sub[i])}</small>` : ''}</span>`).join('') + '</div>');
  return out.join('');
}

function funil(itens: Array<[string, number]>, destaque: number | null = null): string {
  const base = Math.max(itens[0][1], 1); const out = ['<div class="fns">'];
  itens.forEach(([r, v], i) => {
    out.push(`<div class="fn" style="--i:${i};--w:${pyFixed(Math.max(100.0 * v / base, 1.5), 1)}%" data-t="${e(r)} — ${n(v)} (${pct(v, base)} de quem entrou)"><div class="fn-h"><span><u>${i + 1}</u>${e(r)}</span>${conta(v)}<em>${pct(v, base)}</em></div><div class="fn-b"><i></i></div></div>`);
    if (i < itens.length - 1) {
      const q = itens[i][1] - itens[i + 1][1];
      out.push(`<div class="fn-q${destaque === i ? ' pior' : ''}" style="--i:${i}"><b>${pct(itens[i + 1][1], itens[i][1])}</b> seguem · ${n(q)} ficam aqui${destaque === i ? ' · maior vazamento' : ''}</div>`);
    }
  });
  out.push('</div>'); return out.join('');
}

/** barras horizontais: (rótulo, valor, nota, cor) */
function linhas(itens: Array<[string, number, (string | null)?, (string | null)?]>, total: number | null = null, cor: string | null = null): string {
  const mx = Math.max(...itens.map((it) => it[1]), 1); const out = ['<div class="lns">'];
  itens.forEach((it, i) => {
    const c = (it.length > 3 && it[3] ? it[3] : cor) || '';
    const nota = it.length > 2 && it[2] ? it[2] : '';
    out.push(`<div class="ln" style="--i:${i}" data-t="${e(it[0])} — ${n(it[1])}${total ? ' (' + pct(it[1], total) + ' do total)' : ''}"><div class="ln-t"><span>${e(it[0])}</span><b>${n(it[1])}</b>${total ? `<em>${pct(it[1], total)}</em>` : ''}</div>`
      + `<div class="ln-b"><i style="--w:${pyFixed(Math.max(100.0 * it[1] / mx, 1.2), 1)}%;${c ? 'background:' + c : ''}"></i></div>${nota ? `<small>${e(nota)}</small>` : ''}</div>`);
  });
  out.push('</div>'); return out.join('');
}

function rosca(p: number, rot: string, cor = AZ): string { return `<div class="rc" style="--p:${pyFixed(p, 1)};--c:${cor}"><div><b>${n(p)}%</b><span>${e(rot)}</span></div></div>`; }
/** barra dividida: (rótulo, valor, cor) */
function faixa(partes: Array<[string, number, string]>): string {
  const t = somaL(partes.map((x) => x[1])) || 1;
  return ('<div class="fx">' + partes.map((x) => (x[1] ? `<i style="flex:${Math.max(x[1], 0.001)};background:${x[2]}" data-t="${e(x[0])} — ${n(x[1])} (${pct(x[1], t)})"></i>` : '')).join('') + '</div><div class="fx-l">'
    + partes.map((x) => `<div><i style="background:${x[2]}"></i><span>${e(x[0])}</span><b>${n(x[1])}</b><em>${pct(x[1], t)}</em></div>`).join('') + '</div>');
}

/** J = o modelo do relatorio.py (montarModelo); pdfUrl vazio na nuvem (sem botão de PDF). */
export function montarHtml(J: Modelo, pdfUrl = ''): string {
  const MES = J.modo === 'mes'; const PDF = pdfUrl || '';
  const S: string[] = []; const NAV: Array<[string, string]> = [];
  const sec = (sid: string, curto: string, olho: string, titulo: string, lede: string, corpo: string) => {
    const i = S.length + 1; NAV.push([sid, curto]);
    S.push(`<section class="sec" id="${sid}"><div class="sec-h rv"><span class="num">${d2(i)}</span><div><small>${e(olho)}</small><h2>${titulo}</h2>${lede ? `<p>${lede}</p>` : ''}</div></div><div class="gr">${corpo}</div></section>`);
  };

  const K = J.kpis; const C = J.camps; const cores = C.map((c) => c.cor); const nomes = C.map((c) => c.curto);
  const jr = J.jornada; const pior = iMax(jr.slice(0, -1).map((x, i) => x[1] - jr[i + 1][1]));
  const N = J.ne; const Rb = J.robo; const I = J.iris; const Cu = J.custo; const Pa = J.parados; const Pj = J.proj;
  const Eq = J.equipe.filter((x) => x.rec || x.fech); const hh = J.horas; const ip = hh.indexOf(Math.max(...hh));
  const tot_dia = J.serie.v.map((v) => somaL(v));
  const prop = I.funil[2][1], aceit = I.funil[3][1];
  // int × float do Python no data-v: o custo é 0 (inteiro) quando não houve custo, senão float; cada "ponta" é float
  // quando o divisor existe (pessoas novas, aceites, fechados) — a ponta "por conversa" zerada sai como inteiro.
  const custoFlt = (v: number) => v !== 0;
  const pontaFlt = [(v: number) => v !== 0 || !!K[0].v, (v: number) => v !== 0, (v: number) => v !== 0 || !!K[3].v, (v: number) => v !== 0 || !!K[4].v];

  // ───────── capa ─────────
  const tipo = !MES ? 'Relatório do dia' : 'Relatório do mês' + (J.parcial ? ' · parcial' : '');
  const kp = K.map((k, i) => `<div class="kp rv" style="--i:${i}"><span>${e(k.r)}</span>${conta(k.v, { rs: !!k.rs, flt: !!k.rs && custoFlt(k.v) })}${selo(k.d, k.t)}</div>`).join('');
  const capa = (`<section class="capa" id="resumo"><div class="capa-t"><div class="tag rv"><i></i>${e(tipo)} · CAF Assessoria</div><h1 class="rv">${e(J.titulo)}</h1><p class="lead rv">${J.frase}</p>`
    + `<p class="cmp rv">${J.rot_ant ? 'Os selos ▲▼ comparam com ' + e(J.rot_ant) + '.' : ''} Gerado em ${e(J.gerado)}.</p></div>`
    + `<div class="kps">${kp}</div>`
    + card(barras(J.serie.v, J.serie.rot, { cores, nomes, sub: J.serie.sub, alto: 170, unid: 'pessoas novas' }), 'c12 heroi',
      'Pessoas novas por ' + (MES ? 'dia' : 'hora'), '', '<div class="leg">' + C.map((c) => `<span><i style="background:${c.cor}"></i>${e(c.curto)}</span>`).join('') + '</div>') + '</section>');

  // ───────── em 30 segundos ─────────
  const bem: Array<[string, string]> = [], mal: Array<[string, string]> = [];
  if (K[4].d && K[4].d > 0) bem.push([`Fechados subiram ${K[4].d}%`, `${n(K[4].v)} no período, contra ${e(J.rot_ant)}.`]);
  if (K[0].d && K[0].d > 0) bem.push([`Entradas subiram ${K[0].d}%`, `${n(K[0].v)} pessoas novas chegaram.`]);
  bem.push([`${pct(aceit, prop)} das propostas foram aceitas`, `${n(aceit)} “sim” em ${n(prop)} propostas feitas pela Iris.`]);
  bem.push([`A IA fez ${pct(N.robo, N.tot)} da triagem`, `${n(N.robo)} não elegíveis que a equipe não precisou atender.`]);
  if (Eq.length && Eq[0].fech) bem.push([`${Eq[0].nome} lidera a equipe`, `${n(Eq[0].fech)} fechados, ${pct(Eq[0].fech, Eq[0].rec, 1)} de conversão.`]);
  if (K[4].v) bem.push([`Cada fechado custou ${rs(Cu.pontas[3][1])} de IA`, `${rs(Cu.tot)} no total do período.`]);
  if (Pa.tot) mal.push([`${n(Pa.tot)} clientes esperando resposta`, `${n(Pa.t24)} há mais de um dia, ${n(Pa.t72)} há mais de três.`]);
  if (J.credito.length) mal.push([`IA sem crédito em ${J.credito.length} dia(s)`, J.credito.join(', ') + '. Sem crédito a Iris fica muda.']);
  mal.push([`${n(jr[pior][1] - jr[pior + 1][1])} pessoas ficam em um só degrau`, `Entre “${e(jr[pior][0].toLowerCase())}” e “${e(jr[pior + 1][0].toLowerCase())}”.`]);
  if (K[0].d && K[0].d < 0) mal.push([`Entradas caíram ${Math.abs(K[0].d)}%`, `${n(K[0].v)} pessoas novas, contra ${e(J.rot_ant)}.`]);
  if (J.hum_resolver) mal.push([`${n(J.hum_resolver)} entregas que a Iris devia resolver`, 'Viraram pedido de atendente sem necessidade.']);
  if (Rb.pararam) mal.push([`${pct(Rb.pararam, Rb.entraram)} param no primeiro contato`, `${n(Rb.pararam)} pessoas não terminam o roteiro de entrada.`]);
  const lista = (itens: Array<[string, string]>, cls: string, sinal: string) => '<ul class="rsm ' + cls + '">' + itens.slice(0, 4).map(([t, d], i) => `<li style="--i:${i}"><i>${sinal}</i><div><b>${t}</b><span>${d}</span></div></li>`).join('') + '</ul>';
  sec('trinta', 'Resumo', 'Em 30 segundos', 'O que foi <b>bem</b> e o que <b>pede atenção</b>', '',
    card(lista(bem, 'ok', '✓'), 'c6', 'Foi bem') + card(lista(mal, 'at', '!'), 'c6', 'Pede atenção'));

  // ───────── 02 entradas ─────────
  const tn = somaL(C.map((c) => c.novas)) || 1; const maxNovas = Math.max(...C.map((x) => x.novas)) || 1;
  const tab = '<div class="tb"><div class="tb-h"><span>Campanha</span><span>Novas</span><span>Fechados</span><span>Conversão</span><span>Não eleg.</span></div>' + C.map((c, i) =>
    `<div class="tb-l" style="--i:${i}" data-t="${e(c.nome)} — ${n(c.novas)} novas, ${n(c.fech)} fechados"><span><i style="background:${c.cor}"></i>${e(c.nome)}${c.d !== null && c.d !== undefined ? selo(c.d) : ''}</span><span><b>${n(c.novas)}</b><em>${pct(c.novas, tn)}</em></span><span><b>${n(c.fech)}</b></span><span>${pct(c.fech, c.novas, 1)}</span><span>${pct(c.ne, c.novas)}</span>`
    + `<div class="ln-b"><i style="--w:${pyFixed(Math.max(razao(c.novas, maxNovas), 1), 1)}%;background:${c.cor}"></i></div></div>`).join('') + '</div>';
  const melhor = C[iMax(C.map((c) => c.novas))];
  const l2 = MES
    ? `O dia mais forte teve <b>${n(Math.max(...tot_dia))}</b> pessoas novas; a média foi de <b>${n(somaL(tot_dia) / Math.max(tot_dia.length, 1))}</b> por dia.`
    : `O pico foi às <b>${e(J.serie.rot[tot_dia.indexOf(Math.max(...tot_dia))])}h</b>, com <b>${n(Math.max(...tot_dia))}</b> pessoas novas em uma hora.`;
  sec('entradas', 'Entradas', 'De onde vieram', `<b>${n(K[0].v)}</b> pessoas novas chegaram`, l2,
    card(tab, 'c8', 'Resultado por campanha', `<b>${e(melhor.nome)}</b> trouxe ${pct(melhor.novas, tn)} das entradas. Conversão = fechados sobre pessoas novas da campanha.`)
    + '<div class="c4 pilha">' + card(stat('Campanha que mais trouxe', `<b>${e(melhor.curto)}</b>`, `${n(melhor.novas)} pessoas novas`), '') + card(stat('Voltaram a falar', conta(somaL(C.map((c) => c.ret))), 'clientes antigos que retornaram no período'), '') + '</div>');

  // ───────── 03 jornada ─────────
  sec('jornada', 'Jornada', 'Da entrada ao fechamento', 'A jornada inteira, <b>degrau por degrau</b>', 'Cada linha é uma etapa. A porcentagem à direita é sobre quem entrou; a linha fina entre as etapas mostra quantos seguem.',
    card(funil(jr, pior), 'c8', 'Funil completo')
    + '<div class="c4 pilha">' + card(stat('De cada 100 que entram', conta(pyRound(razao(jr[jr.length - 1][1], jr[0][1]), 1), { casas: 1, flt: true }), 'chegam ao fechamento'), 'dest')
    + card(stat('Maior vazamento', conta(jr[pior][1] - jr[pior + 1][1]), `entre “${e(jr[pior][0].toLowerCase())}” e “${e(jr[pior + 1][0].toLowerCase())}”`, 'ruim'), '')
    + card(stat('Aceite da proposta', conta(pyRound(razao(aceit, prop)), { suf: '%' }), `${n(aceit)} de ${n(prop)} propostas`), '') + '</div>');

  // ───────── 04 horários ─────────
  const fora = stat('Fora do horário da equipe', conta(J.fora_pct, { suf: '%' }), 'antes das 8h ou depois das 18h: a Iris atende sozinha');
  const H24 = Array.from({ length: 24 }, (_, h) => d2(h));
  if (MES && J.calor && J.calor.length) {
    const mxc = Math.max(...J.calor.map((l) => Math.max(...l))) || 1;
    const calor = ('<div class="hm"><div class="hm-h"><span></span>' + H24.map((h, i) => (i % 3 === 0 ? `<b>${h}</b>` : '<b></b>')).join('') + '</div>' + J.calor.map((l, w) =>
      `<div class="hm-l"><span>${SEML[w]}</span>` + l.map((v, h) => `<i style="--a:${pyFixed(0.06 + 0.94 * (v / mxc) ** 0.75, 2)};--i:${w * 2 + h}" data-t="${SEML[w]} ${d2(h)}h — média de ${n(v, 1)} pessoas"></i>`).join('') + '</div>').join('')
      + '<div class="hm-e"><span>menos</span><i style="--a:.1"></i><i style="--a:.3"></i><i style="--a:.55"></i><i style="--a:.8"></i><i style="--a:1"></i><span>mais gente</span></div></div>');
    sec('horarios', 'Horários', 'Dia da semana e hora', `O pico é às <b>${d2(ip)}h</b>`, 'Cada quadrado é uma hora de um dia da semana. Quanto mais forte o azul, mais gente chega.',
      card(calor, 'c8', 'Mapa de calor das entradas') + '<div class="c4 pilha">' + card(fora, 'dest') + card(stat('No fim de semana', conta(J.fds_pct, { suf: '%' }), 'das entradas chegam sábado e domingo'), '') + card(stat('Hora mais cheia', `<b>${d2(ip)}h</b>`, `${n(Math.max(...hh))} pessoas novas no período`), '') + '</div>'
      + card(barras(hh, H24, { alto: 130, unid: 'pessoas novas' }), 'c12', 'Pessoas novas por hora, somando o período'));
  } else {
    sec('horarios', 'Horários', 'Hora a hora', `O pico foi às <b>${d2(ip)}h</b>`, '',
      card(barras(hh, H24, { alto: 170, unid: 'pessoas novas' }), 'c8', 'Pessoas novas por hora') + '<div class="c4 pilha">' + card(fora, 'dest') + card(stat('Hora mais cheia', conta(Math.max(...hh)), `pessoas novas às ${d2(ip)}h`), '') + '</div>');
  }

  // ───────── 05 triagem ─────────
  sec('triagem', 'Triagem', 'Quem saiu do funil', `<b>${n(N.tot)}</b> não eram elegíveis`, `${pct(N.tot, N.novas)} das pessoas novas não podiam ser atendidas.`,
    card('<div class="rc-w">' + rosca(razao(N.robo, N.tot), 'pela IA') + '<div class="rc-l">' + stat('Marcados pela IA', conta(N.robo), 'atendimentos que a equipe não precisou fazer') + stat('Marcados pela equipe', conta(N.equipe)) + '</div></div>', 'c5', 'Quem fez a triagem')
    + card(linhas(N.motivos.map((m) => [m[0], m[1], `${m[2]}% marcados pela IA`]), N.tot), 'c7', 'Por que não eram elegíveis'));

  // ───────── 06 robô ─────────
  sec('robo', 'Robô', 'O primeiro contato', `O robô de entrada levou <b>${pct(Rb.terminaram, Rb.entraram)}</b> até o fim`, 'Ele pede nome, CPF e benefício antes de passar para a Iris.',
    card(funil([['Começaram a conversa', Rb.entraram], ['Deram nome, CPF e benefício', Rb.terminaram], ['Seguiram elegíveis para a Iris', Rb.elegiveis]]), 'c6', 'Do começo até a Iris')
    + card(linhas(Rb.onde.map((o_) => [o_[0], o_[1]]), Rb.entraram, AZ2), 'c6', 'Onde as pessoas param',
      'Desde 28/11 o robô insiste no CPF até conseguir, reconhece o nome mandado no lugar do CPF e não entrega mais ao atendente por isso. A linha “Foi para atendente” deve cair nos próximos relatórios.'));

  // ───────── 07 Iris ─────────
  const corResp: Record<string, string> = { 'Aceitou': VD, 'Recusou': VM };
  const resp = I.resp.map((x) => [x[0], x[1], corResp[x[0]] ?? AZ2] as [string, number, string]);
  sec('iris', 'Iris', 'IA de atendimento', `A Iris ouviu <b>${n(aceit)}</b> “sim”`, `De cada 100 propostas, <b>${n(razao(aceit, prop))}</b> foram aceitas, e <b>${n(I.funil[5][1])}</b> pessoas já entregaram a documentação completa para a equipe fechar.`,
    card(funil(I.funil), 'c7', 'O caminho dentro da Iris')
    + '<div class="c5 pilha">' + card(faixa(resp), '', 'Resposta à proposta') + card(stat('Conversas paradas retomadas', conta(J.retomadas), 'a Iris voltou sozinha ao cliente sem resposta'), '') + '</div>');

  // ───────── 08 entregas ─────────
  if (J.hum.length) {
    let lat = card(stat('Pedidos de atendente', conta(J.hum_tot), 'vezes em que a IA chamou alguém da equipe'), 'dest');
    if (J.hum_resolver) lat += card(stat('Ela devia resolver antes', conta(J.hum_resolver), 'valores, comprovante fora do mês e “não entendi”', 'ruim'), '');
    if (J.credito.length) lat += card(stat(`IA sem crédito em ${J.credito.length} dia(s)`, `<b class="md">${e(J.credito.join(', '))}</b>`, 'sem crédito a Iris não responde e o cliente esfria', 'ruim'), 'alerta');
    sec('entregas', 'Entregas', 'Quando a IA chama um atendente', `<b>${n(J.hum_tot)}</b> pedidos de atendente`, 'A maior parte é entrega normal de processo. Em vermelho, o que a Iris passa a tentar resolver sozinha antes de chamar alguém.',
      card(linhas(J.hum.map((h_) => [h_[0], h_[1], h_[2] ? 'ela deve resolver antes' : 'entrega normal de processo', h_[2] ? VM : null]), J.hum_tot), 'c8', 'Motivo de cada pedido') + `<div class="c4 pilha">${lat}</div>`);
  }

  // ───────── 09 custo ─────────
  const pontas = Cu.pontas.map((p, i) => { const v = pyRound(p[1], 2); return card(stat(capitalize(p[0]), conta(v, { rs: true, flt: (pontaFlt[i] ?? custoFlt)(p[1]) })), 'c3'); }).join('');
  const voz = `<div class="vz"><div class="ln-b"><i style="--w:${Cu.voz}%"></i></div><small><b>${Cu.voz}%</b> do custo é voz (áudio); o resto é texto.</small></div>`;
  sec('custo', 'Custo', 'Quanto custa atender', `A IA custou <b>${rs(Cu.tot)}</b>`, 'Estimativa pelos registros da IA, com o preço oficial do modelo e o dólar do Banco Central. Em janeiro de 2027 o preço do modelo dobra.',
    (Cu.dia.length > 1 ? card(barras(Cu.dia.map((d) => d[1]), Cu.dia.map((d) => d[0]), { alto: 150, dinheiro: true }), 'c8', 'Custo por dia') : '')
    + card(stat('Total do período', conta(Cu.tot, { rs: true, flt: custoFlt(Cu.tot) })) + voz, Cu.dia.length > 1 ? 'c4 dest' : 'c12 dest') + pontas);

  // ───────── 10 IAs ─────────
  const ia = (nome: string, papel: string, estado: string, on: boolean, itens: string[]) =>
    card(`<div class="ia-h"><span class="av">${nome[0]}</span><div><b>${e(nome)}</b><em class="${on ? 'on' : 'off'}"><i></i>${e(estado)}</em></div></div><p>${e(papel)}</p><ul>${itens.map((x) => `<li>${x}</li>`).join('')}</ul>`, 'c3 ia' + (on ? '' : ' off'));
  sec('ias', 'As IAs', 'Quem faz o quê', 'As <b>quatro IAs</b> da casa', 'Só a Iris e o robô têm números neste período. A Helena e o Henrique começaram em 28/11 e o Theo avisa a partir de segunda; cada um ganha os próprios números nos próximos relatórios.',
    ia('Iris', 'Atende, qualifica, propõe e colhe os documentos.', 'No ar', true, [`<b>${n(I.funil[0][1])}</b> pessoas atendidas`, `<b>${n(J.retomadas)}</b> conversas paradas retomadas`, 'Volta sozinha ao cliente sem resposta há 4 h'])
    + ia('Theo', 'Supervisor: cobra a equipe no grupo quando um cliente fica sem resposta.', 'Ligado em 28/11', true, ['Avisa de segunda a sexta, fora dos feriados', 'Marca o atendente e diz o que o cliente quer', 'Primeiros avisos: segunda, 30/11'])
    + ia('Helena', 'Pós-venda: acompanha o cliente depois do fechamento.', 'No ar desde 28/11', true, ['Atende os fechados do Antônio 2.0 e do Diego', 'Os números dela entram no próximo relatório'])
    + ia('Henrique', 'Remarketing: chama por outro número quem parou de responder.', 'Ligado em 28/11', true, ['Chama quem parou há mais de 10 dias, já com documentação', 'Até 25 clientes por dia, das 8h às 20h', 'Os números dele entram no próximo relatório']));

  // ───────── 11 equipe ─────────
  if (Eq.length) {
    const mxf = Math.max(...Eq.map((x) => x.fech), 1);
    const eq = '<div class="eq"><div class="eq-h"><span>Atendente</span><span>Fechados</span><span>Conversão</span><span>Recebeu</span><span>Mensagens</span><span>Sem resposta agora</span></div>' + Eq.map((x, i) =>
      `<div class="eq-l${i === 0 && x.fech ? ' um' : ''}" style="--i:${i}" data-t="${e(x.nome)} — ${n(x.fech)} fechados de ${n(x.rec)} recebidos"><span class="eq-n"><u>${i + 1}</u><i class="av">${e([...x.nome][0])}</i><b>${e(x.nome)}</b></span>`
      + `<span class="eq-f">${conta(x.fech)}<div class="ln-b"><i style="--w:${pyFixed(Math.max(100.0 * x.fech / mxf, 1.5), 1)}%"></i></div></span><span data-r="Conversão">${pct(x.fech, x.rec, 1)}</span><span data-r="Recebeu">${n(x.rec)}</span><span data-r="Mensagens">${n(x.msgs)}</span>`
      + `<span data-r="Sem resposta agora" class="${x.par ? 'ruim' : 'ok'}">${x.par ? n(x.par) + ' · ' + n(x.par24) + ' há +1 dia' : 'nenhum'}</span></div>`).join('') + '</div>';
    sec('equipe', 'Equipe', 'Cada atendente', (Eq[0].fech ? `<b>${e(Eq[0].nome)}</b> lidera com ${n(Eq[0].fech)} fechados` : 'A <b>equipe</b>'), 'Ordenado por fechados. A última coluna é a foto de agora: clientes daquele atendente esperando resposta.', card(eq, 'c12'));
  }

  // ───────── 12 parados ─────────
  if (Pa.tot) {
    const env = ([['há mais de 4 horas', Pa.tot], ['há mais de 1 dia', Pa.t24], ['há mais de 3 dias', Pa.t72]] as Array<[string, number]>).map(([r, v], i) =>
      `<div class="ev" style="--w:${pyFixed(Math.max(razao(v, Pa.tot), 4), 1)}%;--i:${i}" data-t="${r} — ${n(v)} clientes"><div class="ev-b"><i></i></div><div class="ev-t">${conta(v)}<span>${r}</span></div></div>`).join('');
    const feito = '<ol class="ps">' + [
      'A <b>Iris</b> volta sozinha ao cliente sem resposta há 4 h, quando a equipe não desligou a IA naquela conversa.',
      'O <b>Theo</b> avisa no grupo, marcando o atendente, com o nome do cliente, o número e o que ele está perguntando.',
      'O <b>robô</b> deixou de entregar ao atendente por nome, CPF ou SIM/NÃO.'].map((t, i) => `<li style="--i:${i}"><i>${i + 1}</i><span>${t}</span></li>`).join('') + '</ol>';
    sec('parados', 'Parados', 'O que está parado agora', `<b>${n(Pa.tot)}</b> clientes esperando resposta`, 'Foto do momento em que o relatório foi gerado: a última mensagem é do cliente e ninguém respondeu. Quase todos estão em conversas que a equipe assumiu.',
      card(env, 'c6 alerta', 'Há quanto tempo esperam') + card(feito, 'c6', 'O que já foi feito'));
  }

  // ───────── 13 projeção ─────────
  if (Pj) {
    const pj = ([['Pessoas novas', Pj.novas, false, K[0].v], ['Aceites da proposta', Pj.aceites, false, K[3].v], ['Fechados', Pj.fech, false, K[4].v], ['Custo da IA', Pj.custo, true, K[5].v]] as Array<[string, number, boolean, number]>).map(([r, v, d, h]) =>
      card(`<div class="pj"><span>${e(r)}</span>${conta(v, { rs: d, flt: d })}<div class="pj-b"><i style="--w:${pyFixed(Math.max(razao(h, v), 2), 1)}%"></i></div><small>hoje: <b>${d ? rs(h) : n(h)}</b> · faltam ${d ? rs(v - h) : n(v - h)}</small></div>`, 'c3')).join('');
    sec('projecao', 'Projeção', 'No ritmo atual', `O mês fecha em <b>${e(Pj.dia)}</b> assim`, `É a média por dia do período repetida nos ${Pj.restam} dias que faltam. Serve de referência, não de promessa: feriado, campanha nova ou falta de crédito mudam a conta.`, pj);
  }

  // ───────── 14 decisões ─────────
  if (J.decisoes.length) {
    sec('decisoes', 'Decisões', 'Do número à ação', 'O que <b>decidir agora</b>', '',
      J.decisoes.map((d, i) => card(`<div class="dc"><em>${i + 1}</em><div><b>${e(d[0])}</b><p>${e(d[1])}</p><div class="ac"><small>O que fazer</small>${e(d[2])}</div></div></div>`, J.decisoes.length > 1 ? 'c6' : 'c12')).join(''));
  }

  // ───────── 15 método ─────────
  const met = ['Entradas, não elegíveis, robô e equipe: as mesmas contas do <b>Dashboard</b>.', 'Fechados: o <b>placar da casa</b>, igual ao sistema administrativo.', 'Custo: estimativa pelos registros da IA, com o preço oficial e o dólar do Banco Central.'];
  if (J.rot_ant) met.push(`Selos ▲▼: variação contra <b>${e(J.rot_ant)}</b>. Variações acima de 300% não são mostradas.`);
  sec('metodo', 'Método', 'Como ler', 'De onde vêm <b>os números</b>', '', card('<ul class="mt">' + met.map((m) => `<li>${m}</li>`).join('') + '</ul>', 'c12'));

  const NAVH = '<a href="#resumo">Visão geral</a>' + NAV.map(([i, c]) => `<a href="#${i}">${e(c)}</a>`).join('');
  const pdf_bt = PDF ? `<a class="bt sec2" href="${e(PDF)}" target="_blank" rel="noopener">PDF</a>` : '';
  const topo = `<header id="topo"><div class="tp"><span class="lg">${LOGO}</span><div class="tp-n"><b>Atenvo · Relatório</b><small>${e(J.titulo)}</small></div>${pdf_bt}<button class="bt pr" id="comp" type="button">Compartilhar</button></div><nav id="ind">${NAVH}</nav><div id="prog"></div></header>`;
  const fim = `<div class="fim"><span>Atenvo · CAF Assessoria · gerado em ${e(J.gerado)} · uso interno</span><span>${PDF ? `<a href="${e(PDF)}" target=_blank rel=noopener>Baixar em PDF</a> · ` : ''}<a href="#resumo">Voltar ao início ↑</a></span></div>`;
  return (`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#06080D">`
    + `<meta name="robots" content="noindex,nofollow"><title>Relatório Atenvo · ${e(J.titulo)}</title><style>${CSS}</style></head><body>${topo}<main>${capa}${S.join('')}${fim}</main><div id="dica"></div><script>${JS}</script></body></html>`);
}
