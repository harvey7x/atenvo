import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/supabase', () => ({ supabase: null, isPrevia: false, isSupabaseConfigured: false }));
import {
  brlFino, contarFiltro, custoPorResultado, demoGastos, demoPessoas, filtrarPessoas, haQuanto, marcos, normalizarGastos, normalizarPessoas,
  passaBusca, passaFiltro, prever, type Gastos, type Pessoa,
} from './allanaCustos';
import { CHAVES_TOTAIS, type Totais } from './painelAllana';

const p = (x: Partial<Pessoa>): Pessoa => ({ id: 'x', tipos: [], dela: 0, cliente: 0, equipeMsgs: 0, custo: 0, cobrancas: 0, allanaAtiva: false, ...x });

describe('pessoas', () => {
  it('normaliza a resposta crua sem quebrar com campo ausente', () => {
    const r = normalizarPessoas({ pessoas: [{ id: 'a', tipos: ['falou'], custo: '0.0123', equipe_msgs: 2 }], custo: { total: '10.5', outros: [{ motivo: 'm', valor: '1' }] } }, '2026-12-12', '2026-12-18');
    expect(r.pessoas[0]).toMatchObject({ id: 'a', tipos: ['falou'], custo: 0.0123, equipeMsgs: 2, dela: 0 });
    expect(r.custo).toMatchObject({ total: 10.5, comCliente: 0, outros: [{ motivo: 'm', valor: 1 }] });
    expect(normalizarPessoas(null, 'a', 'b').pessoas).toEqual([]);
  });
  it('cada filtro pega os clientes certos (qualificado = repassou, visita ou ligação)', () => {
    const ps = [p({ id: '1', tipos: ['falou', 'repassado'] }), p({ id: '2', tipos: ['falou', 'ligacao_marcada'] }), p({ id: '3', tipos: ['falou'] }),
      p({ id: '4', tipos: [], custo: 0.2 }), p({ id: '5', tipos: ['followup', 'followup_respondeu'] })];
    expect(contarFiltro(ps, 'todos')).toBe(5);
    expect(contarFiltro(ps, 'atendidos')).toBe(3);
    expect(contarFiltro(ps, 'qualificados')).toBe(2);
    expect(contarFiltro(ps, 'so_custo')).toBe(1);
    expect(contarFiltro(ps, 'recuperados')).toBe(1);
    expect(passaFiltro(ps[0], 'fechou')).toBe(false);
  });
  it('busca por nome sem acento, final do telefone, atendente e etapa', () => {
    const x = p({ nome: 'José Antônio', tel: '(51) •••••-1234', equipe: 'Juliana', etapa: 'Documentos' });
    expect(passaBusca(x, 'jose antonio')).toBe(true);
    expect(passaBusca(x, '1234')).toBe(true);
    expect(passaBusca(x, 'juliana')).toBe(true);
    expect(passaBusca(x, 'document')).toBe(true);
    expect(passaBusca(x, 'maria')).toBe(false);
    expect(passaBusca(x, '')).toBe(true);
    // número colado inteiro compara os 4 últimos; número que não bate não cai no nome
    expect(passaBusca(x, '(51) 99876-1234')).toBe(true);
    expect(passaBusca(x, '5678')).toBe(false);
  });
  it('filtros novos: pararam, ligação atrasada; "só custo" não pega quem veio ou fechou', () => {
    const ps = [p({ id: '1', tipos: ['falou', 'respondeu', 'parou'] }), p({ id: '2', tipos: ['ligacao_atrasada'] }),
      p({ id: '3', tipos: ['veio'], custo: 0.3 }), p({ id: '4', tipos: [], custo: 0.2 })];
    expect(contarFiltro(ps, 'pararam')).toBe(1);
    expect(contarFiltro(ps, 'ligacao_atrasada')).toBe(1);
    expect(contarFiltro(ps, 'so_custo')).toBe(1);
  });
  it('ordena por recente, custo ou mensagens', () => {
    // recentes = a última mensagem da conversa (ultMsg); sem ela, o último evento
    const ps = [p({ id: 'a', ult: '2026-12-18T13:00:00Z', ultMsg: '2026-12-18T10:00:00Z', custo: 1, dela: 1 }), p({ id: 'b', ult: '2026-12-18T12:00:00Z', custo: 0.1, dela: 9 }), p({ id: 'c', ult: '2026-12-17T12:00:00Z', custo: 3 })];
    expect(filtrarPessoas(ps, 'todos', '', 'recentes').map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(filtrarPessoas(ps, 'todos', '', 'custo').map((x) => x.id)).toEqual(['c', 'a', 'b']);
    expect(filtrarPessoas(ps, 'todos', '', 'mensagens')[0].id).toBe('b');
  });
  it('o que aconteceu: do mais importante para o menos, sem repetir', () => {
    expect(marcos(p({ tipos: ['falou', 'respondeu', 'repassado', 'fechou', 'retomada', 'followup'] })).map((m) => m.rotulo))
      .toEqual(['Fechou', 'Repassou à equipe', 'Chamado de novo', 'Respondeu', 'Ela falou']);
    expect(marcos(p({ tipos: [], custo: 0.1 }))[0].rotulo).toMatch(/Só custo/);
  });
});

describe('custo', () => {
  it('custo por resultado = gasto do período ÷ clientes; sem clientes vira "—"', () => {
    const t = Object.fromEntries(CHAVES_TOTAIS.map((k) => [k, 0])) as Totais;
    t.falou = 593; t.visita_marcada = 38; t.fechou = 0;
    const r = custoPorResultado(281.56, t);
    expect(r.find((x) => x.chave === 'atendidos')!.valor).toBeCloseTo(0.4748, 3);
    expect(r.find((x) => x.chave === 'visita')!.valor).toBeCloseTo(7.409, 2);
    expect(r.find((x) => x.chave === 'fechou')!.valor).toBeNull();
  });
  it('centavos de verdade abaixo de R$ 1', () => {
    expect(brlFino(0.027).replace(/\s/g, ' ')).toBe('R$ 0,027');
    expect(brlFino(12.5).replace(/\s/g, ' ')).toBe('R$ 12,50');
  });
  it('há quanto tempo', () => {
    const agora = Date.parse('2026-12-18T12:00:00Z');
    expect(haQuanto('2026-12-18T11:56:00Z', agora)).toBe('há 4 min');
    expect(haQuanto('2026-12-18T09:00:00Z', agora)).toBe('há 3 h');
    expect(haQuanto(undefined, agora)).toBe('ainda não');
  });
});

/* uma semana real resumida: seg a sex R$ 60 (R$ 10 de reativação), sábado R$ 30, sem domingo; hoje (sex) R$ 20 até agora.
   11/12 é o 1º dia (começou no meio do dia: R$ 5) e fica fora da média */
function semana(): Gastos {
  const dias = ['2026-12-11', '2026-12-12', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'].map((dia) => {
    const sab = dia === '2026-12-12';
    const hoje = dia === '2026-12-18';
    const total = dia === '2026-12-11' ? 5 : hoje ? 20 : sab ? 30 : 60;
    return { dia, total, comCliente: total, clientes: 100, recarga: 0,
      motivos: hoje ? { 'Clientes sem resposta que a IA assumiu': 20 } : sab ? { 'Clientes sem resposta que a IA assumiu': 30 }
        : { 'Clientes sem resposta que a IA assumiu': 50, 'Reativação de clientes parados': 10 } };
  });
  (dias[2].motivos as Record<string, number>)['Montagem e testes do agente'] = 15; dias[2].total += 15;
  return normalizarGastos({
    hoje: '2026-12-18', desde: '2026-12-11', saldo: 100,
    dias: dias.map((d) => ({ dia: d.dia, total: d.total, com_cliente: d.comCliente, clientes: d.clientes, recarga: 0, motivos: d.motivos })),
    motivos: { '7': [{ motivo: 'Reativação de clientes parados', valor: 40, cobrancas: 100, clientes_com_gasto: 100, acionados: 100, responderam: 60 }] },
    fila: [{ tipo: 'retomada', pendentes: 30, enviadas_7d: 60 }, { tipo: 'assumir', pendentes: 0, enviadas_7d: 500 }],
    fila_dias: [1, 2, 3, 4, 5, 6],
  });
}

describe('previsão', () => {
  it('média por tipo de dia sem montagem/testes e sem a fila; sem domingo usa a média geral e avisa', () => {
    const p = prever(semana(), 100);
    expect(p.base.util).toBeCloseTo(50, 5);          // 60 - 10 de reativação (os 15 de testes ficam de fora)
    expect(p.base.sab).toBeCloseTo(30, 5);
    expect(p.base.semAmostra).toEqual(['dom']);
    expect(p.base.dom).toBeCloseTo((50 * 4 + 30) / 5, 5);
    expect(p.base.testes).toBe(15);
    expect(p.frase).toMatch(/gasto real de 5 dias/);
    expect(p.frase).toMatch(/domingo ainda sem dado/);
    expect(p.base.fora.map((x) => x.dia)).toEqual(['2026-12-11']);   // o 1º dia, parcial
  });
  it('o dia em que o saldo zerou (e o seguinte) fica fora da média', () => {
    const g = semana();
    // saldo de agora 0,50: de trás para frente, 17/12 terminou com R$ 20,50 e 16/12 com 80,50… nenhum zerou
    expect(prever(g, 0.5).base.fora.map((x) => x.dia)).toEqual(['2026-12-11']);
    // com recarga de R$ 100 hoje (meio-dia) e saldo 80: 17/12 terminou em 0 → 17/12 fica fora da média
    g.movimentos = [{ em: '2026-12-18T15:00:00Z', tipo: 'recarga', valor: 100 }];
    const p = prever(g, 80);
    expect(p.base.fora.map((x) => x.dia)).toContain('2026-12-17');
    expect(p.base.dias).not.toContain('2026-12-17');
  });
  it('saldo nulo não vira zero: previsão sem "acaba hoje" e sem "falta recarregar"', () => {
    const g = semana(); g.saldo = null;   // nem o saldo de agora nem o do extrato
    const p = prever(g, null);
    expect(p.saldoDesconhecido).toBe(true);
    expect(p.fimDoMes.falta).toBeNull();
    expect(p.acabaEm).toBeNull();
  });
  it('a fila: custo real por cliente × clientes esperando, no ritmo real, só até acabar', () => {
    const p = prever(semana(), 100);
    const f = p.fila[0];
    expect(f.custoCliente).toBeCloseTo(0.4, 5);       // R$ 40 ÷ 100 clientes chamados
    expect(f.porDia).toBeCloseTo(10, 5);             // 60 em 6 dias de fila na semana
    expect(f.total).toBeCloseTo(12, 5);              // 30 × 0,40
    expect(f.diasParaAcabar).toBe(4);                // sex 20, sáb 10, dom não roda, seg 0: 4 dias do calendário
    expect(p.fila.find((x) => x.tipo === 'assumir')).toBeUndefined();
  });
  it('hoje conta só o que falta do dia típico; o saldo acaba no dia certo', () => {
    const p = prever(semana(), 100);
    expect(p.gastoHoje).toBe(20);
    expect(p.restanteHoje).toBeCloseTo(50 + 4 - 20, 5); // dia útil + 10 da fila × 0,40 − o que já gastou
    // sobra 66: sáb 19/12 = 30 + 4 → 32; dom 20/12 = 46 → acaba no domingo
    expect(p.acabaEm).toEqual({ dia: '2026-12-20', emDias: 2 });
    expect(p.proximos[0]).toMatchObject({ dia: '2026-12-19' });
    expect(p.proximos[0].previsto).toBeCloseTo(34, 5);
  });
  it('até o fim do mês e quanto falta recarregar', () => {
    const p = prever(semana(), 100);
    expect(p.fimDoMes.dia).toBe('2026-12-31');
    expect(p.fimDoMes.precisa).toBeGreaterThan(p.mes30 * 0.3);
    expect(p.fimDoMes.falta!).toBeCloseTo(p.fimDoMes.precisa - 100, 5);
    expect(p.recarga30!).toBeGreaterThan(0);
  });
  it('sem nenhum dia completo, não inventa número', () => {
    const g = semana();
    g.dias = g.dias.filter((d) => d.dia === g.hoje);
    const p = prever(g, 100);
    expect(p.semBase).toBe(true);
    expect(p.frase).toMatch(/Ainda não há/);
  });
  it('saldo zerado = acaba hoje', () => {
    expect(prever(semana(), 0).acabaEm).toEqual({ dia: '2026-12-18', emDias: 0 });
  });
});

describe('demonstração', () => {
  it('a prévia tem gente, custo e uma previsão calculável', () => {
    const d = demoPessoas('2026-12-12', '2026-12-18');
    expect(d.pessoas.length).toBeGreaterThan(50);
    expect(d.custo.comCliente).toBeGreaterThan(0);
    expect(prever(demoGastos(), 129.42).semBase).toBe(false);
  });
});
