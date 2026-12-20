// modelo.ts — porta FIEL da montagem do modelo J (modo "dia") do ~/Atenvo/relatorios-v3/relatorio.py.
// montarModelo(diaBruto, periodo, antBruto, antPeriodo, dolar, agora) → J, o mesmo objeto que o Python grava em
// saida/modelo-Relatorio-diario-CAF-AAAA-MM-DD.json e que o historia.ts transforma no HTML animado.
//   diaBruto  = { dados: avaliacao_diaria_dados(dia), extras: avaliacao_diaria_extras(dia) }   (dados/dia-AAAA-MM-DD.json)
//   periodo   = o P do coleta.py (dados/periodo-DIA-DIA.json); o dólar vem à parte (HTTP do Banco Central)
//   ant*      = o mesmo dia da semana anterior (dia − 7); sem um dos dois, o relatório sai sem as variações
//   dolar     = série 1 do BCB [{data:'DD/MM/AAAA', valor:'5.5430'}]; usada quando o período não traz a sua
// Puro (sem rede, sem relógio: "agora" entra por parâmetro). Regras da casa: números iguais aos do Dashboard; nunca a
// sigla de "não elegível" em texto; custo da IA é estimativa (tokens × preço oficial × dólar do Banco Central).
// Na dúvida, o comportamento é o do Python (inclusive os arredondamentos: ver ./py.ts).
import { capitalize, iMax, milhar, pyRound, soma } from './py.ts';

// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>;
export type DiaBruto = { dados: Obj; extras: Obj };
export type Periodo = Obj;
export type Dolar = Array<{ data: string; valor: string | number }>;
export type Modelo = {
  modo: string; titulo: string; parcial: boolean; rot_ant: string | null; frase: string; gerado: string; nome: string;
  kpis: Array<{ r: string; v: number; d: number | null; t: string; rs?: boolean }>;
  serie: { rot: string[]; sub: string[] | null; v: number[][] };
  camps: Array<{ nome: string; curto: string; cor: string; novas: number; fech: number; ne: number; ret: number; d: number | null }>;
  jornada: Array<[string, number]>; calor: number[][] | null; horas: number[];
  ne: { tot: number; robo: number; equipe: number; novas: number; motivos: Array<[string, number, number]> };
  robo: { entraram: number; terminaram: number; elegiveis: number; pararam: number; onde: Array<[string, number]> };
  iris: { funil: Array<[string, number]>; resp: Array<[string, number, string]> };
  hum: Array<[string, number, boolean]>; hum_tot: number; hum_resolver: number; credito: string[];
  custo: { tot: number; dia: Array<[string, number]>; voz: number; pontas: Array<[string, number]> };
  equipe: Array<{ nome: string; rec: number; fech: number; msgs: number; par: number; par24: number }>;
  parados: { tot: number; t24: number; t72: number };
  proj: { dia: string; restam: number; novas: number; fech: number; aceites: number; custo: number } | null;
  fora_pct: number; fds_pct: number; decisoes: string[][]; avisos_theo: number; retomadas: number;
};

const CAMPS = ['diego', 'antonio', 'antonio2', 'juros'] as const;
const NOME: Record<string, string> = { diego: 'Empréstimo · Diego', antonio: 'Empréstimo · Antônio', antonio2: 'Empréstimo · Antônio 2.0', juros: 'Juros abusivos · Andrius' };
const CURTO: Record<string, string> = { diego: 'Diego', antonio: 'Antônio', antonio2: 'Antônio 2.0', juros: 'Juros' };
const COR: Record<string, string> = { diego: '#1F56B8', antonio: '#9CC0FF', antonio2: '#4C8DFF', juros: '#5B6472' };
const SEM = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']; const SEML = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const PRECO = { in: 0.75, out: 3.75, cache: 0.075, voz_txt: 0.50, voz_audio: 9.00, tok_s: 25 };   // US$ por 1 milhão; dobra em 01/01/2027
const ROT_HUM: Record<string, string> = {
  coleta_extratos: 'Entrega para a equipe tirar os extratos (processo)', auxilio_senha: 'Cliente precisa de ajuda com a senha do INSS', representacao: 'Cliente é representante de outra pessoa',
  quer_falar_valores: 'Cliente insiste em saber valores', nao_entendeu: 'A Iris não entendeu o cliente', comprovante_fora_janela: 'Comprovante fora dos meses aceitos',
  saida_descartada_persistente: 'Resposta barrada pela checagem interna', foto_nao_carregou: 'Foto não carregou', docs_completos_fechar: 'Documentos completos: fechar', cpf_divergente: 'CPF diferente do documento',
};
const RESOLVE_ANTES = new Set(['quer_falar_valores', 'nao_entendeu', 'comprovante_fora_janela']);

const n = (v: number | null | undefined, casas = 0) => (v === null || v === undefined ? '—' : milhar(Number(v), casas));
const pct = (a: number | null | undefined, b: number | null | undefined, casas = 1) => (!b ? '—' : n(100.0 * (a || 0) / b, casas) + '%');
const rs = (v: number) => 'R$ ' + n(v, 2);
const d2 = (v: number) => String(v).padStart(2, '0');
const int = (v: unknown) => Math.trunc(Number(v));

// datas "AAAA-MM-DD" (sem fuso: contas em UTC)
const deIso = (s: string) => new Date(s + 'T00:00:00Z');
const iso = (d: Date) => d.toISOString().slice(0, 10);
const maisDias = (s: string, k: number) => { const d = deIso(s); d.setUTCDate(d.getUTCDate() + k); return iso(d); };
const diaSemana = (s: string) => (deIso(s).getUTCDay() + 6) % 7;   // weekday() do Python: segunda = 0
const partes = (s: string) => ({ ano: Number(s.slice(0, 4)), mes: Number(s.slice(5, 7)), dia: Number(s.slice(8, 10)) });

/** collections.Counter: chave ausente vale 0; guarda a ordem de entrada (o most_common desempata por ela) */
class Contador {
  m = new Map<string, number>();
  add(k: string, v: number) { this.m.set(k, (this.m.get(k) ?? 0) + v); }
  get(k: string): number { return this.m.get(k) ?? 0; }
  tem(k: string): boolean { return this.m.has(k); }
  junta(o: Contador) { for (const [k, v] of o.m) this.add(k, v); }
  valores(): number[] { return [...this.m.values()]; }
  maisComuns(q?: number): Array<[string, number]> { const l = [...this.m.entries()].sort((a, b) => b[1] - a[1]); return q === undefined ? l : l.slice(0, q); }
}
type Atendente = { rec: Contador; fech: Contador; ne: Contador; msgs: number; conversas: number; distribuidos: number; fechados: number; ne_marcados: number };
type Agregado = ReturnType<typeof carrega>;

/** carrega() do relatorio.py para UM dia (modo "dia") */
function carrega(dia: string, D: DiaBruto, P: Periodo) {
  const camp: Record<string, Contador> = {}, robo: Record<string, Contador> = {}, motivos: Record<string, Contador> = {}, motivosRobo: Record<string, Contador> = {};
  const hora: Record<string, number[]> = {};
  for (const k of CAMPS) { camp[k] = new Contador(); robo[k] = new Contador(); motivos[k] = new Contador(); motivosRobo[k] = new Contador(); hora[k] = new Array(24).fill(0); }
  const rotMotivo: Record<string, string> = {}; const credito: string[] = [];
  const calor: number[][] = Array.from({ length: 7 }, () => new Array(24).fill(0));
  const EQ = new Map<string, Atendente>(); const F = new Contador(); let fechadosT = 0;
  const novoEq = (): Atendente => ({ rec: new Contador(), fech: new Contador(), ne: new Contador(), msgs: 0, conversas: 0, distribuidos: 0, fechados: 0, ne_marcados: 0 });
  const eqDe = (nome: string) => { let a = EQ.get(nome); if (!a) { a = novoEq(); EQ.set(nome, a); } return a; };

  const dd: Obj = D.dados, ex: Obj = D.extras; const wd = diaSemana(dia);
  for (const c of (dd.campanhas ?? []) as Obj[]) {
    const k = c.chave as string;
    if (!(k in camp)) continue;
    for (const campo of ['entradas_novas', 'retornos', 'pelo_anuncio', 'diretas', 'aproveitaveis_novas', 'entradas']) camp[k].add(campo, c[campo] || 0);
    for (const [kk, vv] of Object.entries(c.robo || {})) {
      if ((typeof vv === 'number' || typeof vv === 'boolean') && !kk.startsWith('entrega_')) robo[k].add(kk, Number(vv));
    }
    for (const m of (c.ne_motivos || []) as Obj[]) rotMotivo[m.motivo] = m.rotulo;
  }
  for (const k of CAMPS) {
    const nc: Obj = (ex.ne_campanhas || {})[k] || {};
    camp[k].add('ne', nc.ne || 0); camp[k].add('ne_robo', nc.robo || 0); camp[k].add('ne_equipe', nc.equipe || 0);
    for (const m of (nc.motivos || []) as Obj[]) { motivos[k].add(m.motivo, m.n); motivosRobo[k].add(m.motivo, m.robo || 0); }
    camp[k].add('fechados', (ex.fechados_campanhas || {})[k] || 0);
    ((ex.entradas_hora || {})[k] || []).forEach((v: number | null, h: number) => { hora[k][h] += v || 0; calor[wd][h] += v || 0; });
  }
  for (const p of (dd.equipe || []) as Obj[]) {
    const a = eqDe(p.nome);
    a.distribuidos += p.distribuidos || 0; a.fechados += p.fechados || 0; a.ne_marcados += p.ne_marcados || 0;
  }
  for (const p of (ex.equipe_campanhas || []) as Obj[]) {
    const a = eqDe(p.nome);
    for (const campo of ['rec', 'fech', 'ne'] as const) for (const [k, v] of Object.entries(p[campo] || {})) a[campo].add(k, (v as number) || 0);
    a.msgs += p.msgs || 0; a.conversas += p.conversas || 0;
  }
  fechadosT += (dd.totais ?? {}).fechados || 0;
  const ir: Obj = ex.iris || {};
  for (const [kk, vv] of Object.entries(ir.funil || {})) F.add(kk, (vv as number) || 0);
  for (const _ep of ((ir.credito || {}).episodios || []) as unknown[]) credito.push(dia);

  const TOT: Record<string, number> = {};
  for (const c of ['entradas_novas', 'retornos', 'ne', 'ne_robo', 'ne_equipe', 'aproveitaveis_novas', 'fechados', 'pelo_anuncio', 'diretas']) TOT[c] = soma(CAMPS.map((k) => camp[k].get(c)));
  const FECH = fechadosT;

  // dólar do Banco Central: o do dia, ou o último antes dele (até 9 dias); sem nenhum na janela, o primeiro da série
  const dolar = new Map<string, number>();
  for (const r of (P.dolar || []) as Dolar) { const [d_, m_, a_] = String(r.data).split('/'); dolar.set(`${a_}-${d2(Number(m_))}-${d2(Number(d_))}`, Number(r.valor)); }
  const dolarDo = (d: string): number | null => {
    for (let i = 0; i < 10; i++) { const v = dolar.get(maisDias(d, -i)); if (v !== undefined) return v; }
    return dolar.size ? [...dolar.values()][0] : null;
  };
  const CUSTO: Array<{ dia: string; brl: number; brl_voz: number; calls: number; conversas: number }> = [];
  for (const r of (P.custo_dia || []) as Obj[]) {
    const f = (k: string) => Number(r[k] || 0);
    const usd_ia = ((f('tin') - f('cache')) * PRECO.in + f('cache') * PRECO.cache + f('tout') * PRECO.out) / 1e6;
    const usd_voz = (f('voz_chars') * PRECO.voz_txt + f('voz_s') * PRECO.tok_s * PRECO.voz_audio) / 1e6; const dol = dolarDo(r.dia);
    CUSTO.push({ dia: r.dia, brl: dol ? (usd_ia + usd_voz) * dol : 0, brl_voz: dol ? usd_voz * dol : 0, calls: int(f('calls')), conversas: int(f('conversas')) });
  }
  const ROBO = new Contador(); for (const k of CAMPS) ROBO.junta(robo[k]);
  return {
    P, camp, robo, hora, motivos, motivosRobo, rotMotivo, credito, calor, TOT, FECH, EQ, F, CUSTO,
    CUSTO_BRL: soma(CUSTO.map((c) => c.brl)), CUSTO_VOZ: soma(CUSTO.map((c) => c.brl_voz)), CONV_IA: soma(CUSTO.map((c) => c.conversas)),
    HUM: ((P.humano_motivo || []) as Obj[]).map((r) => [r.motivo as string, int(r.n)] as [string, number]),
    EV: Object.fromEntries(((P.eventos_iris || []) as Obj[]).map((r) => [r.tipo as string, int(r.n)])) as Record<string, number>,
    ROBO, PARADOS: (P.parados_agora || []) as Obj[],
  };
}

/** dt.datetime.now().strftime('%d/%m/%Y %H:%M') no horário de Brasília */
export function carimbo(agora: Date): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(agora).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

export function montarModelo(diaBruto: DiaBruto, periodo: Periodo, antBruto: DiaBruto | null, antPeriodo: Periodo | null, dolar: Dolar | null, agora: Date): Modelo {
  const INI = String(periodo.ini); const MODO = 'dia';
  const comDolar = (p: Periodo): Periodo => (p.dolar === undefined || p.dolar === null ? { ...p, dolar: dolar ?? [] } : p);
  const X = carrega(INI, diaBruto, comDolar(periodo));
  const ant_ini = maisDias(INI, -7);
  const ANT: Agregado | null = antBruto && antPeriodo ? carrega(ant_ini, antBruto, comDolar(antPeriodo)) : null;
  const M = X, TOT = X.TOT, F = X.F, FECH = X.FECH, EV = X.EV, HUM = X.HUM, R = X.ROBO, PARADOS = X.PARADOS, CUSTO = X.CUSTO, CUSTO_BRL = X.CUSTO_BRL, CONV_IA = X.CONV_IA;
  /** F.get(k) do Python: None quando a chave não veio (vira "—" no texto) */
  const Fg = (k: string): number | null => (F.tem(k) ? F.get(k) : null);
  const rot_motivo = (m: string) => capitalize(M.rotMotivo[m] || m.replaceAll('_', ' ')).replaceAll(' inss', ' INSS').replaceAll(' rs', ' RS');
  const parcial = false;   // só existe no relatório do mês
  const pi = partes(INI), pa = partes(ant_ini);
  const titulo = `${SEML[diaSemana(INI)]}, ${pi.dia} de ${MESES[pi.mes - 1]} de ${pi.ano}`;
  const rot_ant = `${SEM[diaSemana(ant_ini)]} ${d2(pa.dia)}/${d2(pa.mes)}`;
  const HORAS = Array.from({ length: 24 }, (_, h) => d2(h));
  const hh = HORAS.map((_, h) => soma(CAMPS.map((k) => M.hora[k][h])));

  // ---- leitura e decisões
  const tp = soma(PARADOS.map((r) => int(r.n))), t24 = soma(PARADOS.map((r) => int(r.mais_24h))), t72 = soma(PARADOS.map((r) => int(r.mais_72h)));
  const resolver = soma(HUM.filter(([m]) => RESOLVE_ANTES.has(m)).map(([, v]) => v)); const dias_credito = [...new Set(M.credito)].sort();
  const ddmm = (d: string) => `${d2(partes(d).dia)}/${d2(partes(d).mes)}`;
  const frase = `Entraram <b>${n(TOT.entradas_novas)}</b> pessoas novas, a Iris atendeu <b>${n(Fg('atendidas_contatos'))}</b>, `
    + `<b>${n(Fg('aceite_sim'))}</b> aceitaram a proposta e a equipe fechou <b>${n(FECH)}</b>.`;
  const decisoes = (): string[][] => {
    const Dc: string[][] = [];
    if (tp) Dc.push([`${n(tp)} clientes esperando resposta`, `${n(t24)} há mais de um dia e ${n(t72)} há mais de três. Quase todos em conversas que a equipe assumiu e parou.`, 'A partir de segunda o Theo cobra no grupo, marcando o atendente. Vale combinar com a equipe: quem assumiu, responde no mesmo dia.']);
    if (dias_credito.length) Dc.push([`A IA ficou sem crédito em ${dias_credito.length} dia(s)`, 'Dias: ' + dias_credito.map(ddmm).join(', ') + '. Sem crédito a Iris não responde e o lead esfria.', 'Recarregar com folga antes do fim de semana ou subir o valor da recarga; o custo médio é ' + rs(CUSTO_BRL / Math.max(CUSTO.length, 1)) + ' por dia.']);
    const et: Array<[string, number]> = [['atendidas', Fg('atendidas_contatos') || 0], ['qualificadas', Fg('qualificadas') || 0], ['com proposta', Fg('propostas_portab') || 0], ['que aceitaram', Fg('aceite_sim') || 0], ['com documentação completa', Fg('docs_completos') || 0]];
    const quedas: Array<[string, string, number, number]> = [];
    for (let i = 0; i < et.length - 1; i++) if (et[i][1]) quedas.push([et[i][0], et[i + 1][0], et[i][1] - et[i + 1][1], et[i][1]]);
    if (quedas.length) {
      const [a, b, q, base] = quedas[iMax(quedas.map((x) => x[2]))];
      Dc.push([`O maior vazamento: ${n(q)} pessoas`, `Entre as ${a} (${n(base)}) e as ${b}, ${pct(q, base, 0)} ficam pelo caminho.` + (a === 'atendidas' ? ` Dessas, ${n(Fg('reprovadas'))} foram reprovadas por não serem elegíveis.` : ''), 'É onde os 3 lembretes da Iris em 36 h e depois o Henrique vão trabalhar. Acompanhar esta etapa nos próximos relatórios.']);
    }
    const piores = CAMPS.filter((k) => M.robo[k].get('entraram') >= 30);
    if (piores.length) {
      const k = piores[iMax(piores.map((c) => -(M.robo[c].get('terminaram') / M.robo[c].get('entraram'))))];
      Dc.push([`${CURTO[k]}: só ${pct(M.robo[k].get('terminaram'), M.robo[k].get('entraram'), 0)} terminam o primeiro contato`, `${n(M.robo[k].get('pararam'))} de ${n(M.robo[k].get('entraram'))} param no meio do roteiro de entrada desta campanha.`, 'Rever a abertura desta campanha (texto e ordem das perguntas). O robô já insiste mais desde 28/11; medir o efeito.']);
    }
    if (resolver) Dc.push([`${n(resolver)} entregas que a Iris devia resolver`, 'Cliente perguntando valores, comprovante fora do mês e “não entendi” viraram pedido de atendente.', 'Aprovar os textos da regra “primeiro resolve, depois entrega” para ela entrar no ar.']);
    return Dc.slice(0, 5);
  };

  // ---- peças que o modelo usa (as mesmas das páginas do PDF)
  const et: Array<[string, number]> = [['Pessoas novas que entraram', TOT.entradas_novas], ['Atendidas pela Iris', Fg('atendidas_contatos') || 0], ['Qualificadas', Fg('qualificadas') || 0], ['Receberam a proposta', Fg('propostas_portab') || 0],
    ['Aceitaram a proposta', Fg('aceite_sim') || 0], ['Mandaram algum documento', Fg('docs_algum') || 0], ['Documentação completa', Fg('docs_completos') || 0], ['Fechados', FECH || 0]];
  const tm = new Contador(), tmr = new Contador();
  for (const k of CAMPS) { tm.junta(M.motivos[k]); tmr.junta(M.motivosRobo[k]); }
  const tot_h = soma(HUM.map(([, v]) => v));
  const av: Record<string, number> = Object.fromEntries(((M.P.avisos_grupo || []) as Obj[]).map((r) => [r.status as string, int(r.n)]));
  const par = new Map<string, Obj>(PARADOS.map((r) => [r.nome as string, r]));
  const fe_de = (a: Atendente) => soma(a.fech.valores()) || a.fechados;
  const eq = [...M.EQ.entries()].sort((a, b) => fe_de(b[1]) - fe_de(a[1])).filter(([, a]) => soma(a.rec.valores()) || a.distribuidos || fe_de(a) || a.msgs);
  const Dc = decisoes();

  /** variação (%) contra a semana anterior; nada quando não há base ou quando passa de 300% (o selo enganaria) */
  const _dv = (atual: number | null | undefined, antes: number | null | undefined): number | null => {
    if (ANT === null || !antes) return null;
    const v = 100.0 * ((atual || 0) - antes) / antes;
    return Math.abs(v) > 300 ? null : pyRound(v);
  };
  const A0 = ANT;
  const totalHoras = Math.max(soma(hh), 1);
  return {
    modo: MODO, titulo, parcial, rot_ant: ANT ? rot_ant : null, frase, gerado: carimbo(agora), nome: `Relatorio-diario-CAF-${INI}`,
    kpis: [{ r: 'Pessoas novas', v: TOT.entradas_novas, d: _dv(TOT.entradas_novas, A0?.TOT.entradas_novas), t: 'bom' }, { r: 'Não elegíveis', v: TOT.ne, d: _dv(TOT.ne, A0?.TOT.ne), t: 'nt' },
      { r: 'Atendidas pela Iris', v: Fg('atendidas_contatos') || 0, d: _dv(Fg('atendidas_contatos'), A0?.F.get('atendidas_contatos')), t: 'bom' }, { r: 'Aceitaram a proposta', v: Fg('aceite_sim') || 0, d: _dv(Fg('aceite_sim'), A0?.F.get('aceite_sim')), t: 'bom' },
      { r: 'Fechados', v: FECH || 0, d: _dv(FECH, A0?.FECH), t: 'bom' }, { r: 'Custo da IA', v: pyRound(CUSTO_BRL, 2), d: _dv(CUSTO_BRL, A0?.CUSTO_BRL), t: 'nt', rs: true }],
    serie: { rot: HORAS, sub: null, v: HORAS.map((_, h) => CAMPS.map((k) => M.hora[k][h])) },
    camps: CAMPS.map((k) => ({ nome: NOME[k], curto: CURTO[k], cor: COR[k], novas: M.camp[k].get('entradas_novas'), fech: M.camp[k].get('fechados'), ne: M.camp[k].get('ne'), ret: M.camp[k].get('retornos'), d: _dv(M.camp[k].get('entradas_novas'), A0?.camp[k].get('entradas_novas')) })),
    jornada: et.map(([r_, v_]) => [r_, v_]), calor: null, horas: hh,
    ne: { tot: TOT.ne, robo: TOT.ne_robo, equipe: TOT.ne_equipe, novas: TOT.entradas_novas, motivos: tm.maisComuns(6).map(([m, v]) => [rot_motivo(m), v, v ? pyRound(100.0 * tmr.get(m) / v) : 0]) },
    robo: { entraram: R.get('entraram'), terminaram: R.get('terminaram'), elegiveis: R.get('entregues_elegiveis'), pararam: R.get('pararam'), onde: [['Não respondeu SIM ou NÃO', R.get('parou_sim_nao')], ['Parou no nome', R.get('parou_nome')], ['Parou no CPF', R.get('parou_cpf')], ['Recusou', R.get('recusaram')], ['Foi para atendente', R.get('escalou_humano')]] },
    iris: {
      funil: [['Atendidas', Fg('atendidas_contatos') || 0], ['Qualificadas', Fg('qualificadas') || 0], ['Receberam a proposta', Fg('propostas_portab') || 0], ['Aceitaram', Fg('aceite_sim') || 0], ['Mandaram documento', Fg('docs_algum') || 0], ['Documentação completa', Fg('docs_completos') || 0]],
      resp: [['Aceitou', Fg('aceite_sim') || 0, '#3FB36B'], ['Ficou com dúvida', Fg('aceite_duvida') || 0, '#E0A63A'], ['Recusou', Fg('aceite_nao') || 0, '#F0685C']],
    },
    hum: HUM.slice(0, 6).map(([m, v]) => [ROT_HUM[m] ?? m.replaceAll('_', ' '), v, RESOLVE_ANTES.has(m)]), hum_tot: tot_h, hum_resolver: resolver, credito: dias_credito.map(ddmm),
    custo: {
      tot: pyRound(CUSTO_BRL, 2), dia: CUSTO.map((c) => [d2(partes(c.dia).dia), pyRound(c.brl || 0, 2)]), voz: CUSTO_BRL ? pyRound(100.0 * X.CUSTO_VOZ / CUSTO_BRL) : 0,
      pontas: [['por pessoa nova', TOT.entradas_novas ? CUSTO_BRL / TOT.entradas_novas : 0], ['por conversa', CONV_IA ? CUSTO_BRL / CONV_IA : 0], ['por aceite', Fg('aceite_sim') ? CUSTO_BRL / (Fg('aceite_sim') as number) : 0], ['por fechado', FECH ? CUSTO_BRL / FECH : 0]],
    },
    equipe: eq.map(([nome_, a]) => ({ nome: nome_, rec: soma(a.rec.valores()) || a.distribuidos, fech: fe_de(a), msgs: a.msgs, par: int((par.get(nome_) || {}).n ?? 0), par24: int((par.get(nome_) || {}).mais_24h ?? 0) })),
    parados: { tot: tp, t24, t72 }, proj: null,
    fora_pct: pyRound(100.0 * (soma(hh.slice(18, 24)) + soma(hh.slice(0, 8))) / totalHoras), fds_pct: pyRound(100.0 * (soma(M.calor[5]) + soma(M.calor[6])) / totalHoras),
    decisoes: Dc.map((x) => [...x]), avisos_theo: av.enviado ?? 0, retomadas: EV.retomada_lote ?? 0,
  };
}
