import { describe, expect, it } from 'vitest';
import {
  comparecimento, demoResultados, diasEntre, intervalo, MAX_DIAS, normalizarResultados, passosFunil, pct, rotuloPeriodo, somaDias, variacao,
} from './painelAllana';

const HOJE = '2026-12-18';

describe('período', () => {
  it('hoje, 7 e 30 dias incluem o dia de hoje', () => {
    expect(intervalo('hoje', HOJE)).toEqual({ de: HOJE, ate: HOJE });
    expect(intervalo('7', HOJE)).toEqual({ de: '2026-12-12', ate: HOJE });
    expect(intervalo('30', HOJE)).toEqual({ de: '2026-11-19', ate: HOJE });
    expect(diasEntre('2026-11-19', HOJE)).toBe(30);
  });
  it('personalizado: desvira datas trocadas, não passa de hoje e corta o que é longo demais', () => {
    expect(intervalo('personalizado', HOJE, { de: '2026-12-17', ate: '2026-12-10' })).toEqual({ de: '2026-12-10', ate: '2026-12-17' });
    expect(intervalo('personalizado', HOJE, { de: '2026-12-10', ate: '2027-01-05' })).toEqual({ de: '2026-12-10', ate: HOJE });
    const longo = intervalo('personalizado', HOJE, { de: '2026-01-01', ate: HOJE });
    expect(diasEntre(longo.de, longo.ate)).toBe(MAX_DIAS);
  });
  it('soma dias atravessando o mês e diz o período em palavras', () => {
    expect(somaDias('2026-12-01', -1)).toBe('2026-11-30');
    expect(rotuloPeriodo(HOJE, HOJE, HOJE)).toBe('hoje');
    expect(rotuloPeriodo('2026-12-17', '2026-12-17', HOJE)).toBe('ontem');
    expect(rotuloPeriodo('2026-12-12', HOJE, HOJE)).toBe('12/dez a 18/dez');
  });
});

describe('contas', () => {
  it('porcentagem sem base vira "sem número", não 0% nem divisão por zero', () => {
    expect(pct(3, 0)).toBeNull();
    expect(pct(1, 3)).toBe(33);
  });
  it('variação contra o período anterior', () => {
    expect(variacao(12, 10)).toMatchObject({ chip: '+20%', tom: 'bom', seta: 'up' });
    expect(variacao(8, 10)).toMatchObject({ chip: '−20%', tom: 'ruim', seta: 'down' });
    expect(variacao(8, 10, true)).toMatchObject({ tom: 'bom' });          // faltaram: cair é bom
    expect(variacao(5, 0)).toMatchObject({ chip: null, tom: 'neutro' });   // a Allana começou em 15/12: antes não existia
    expect(variacao(0, 0).contexto).toMatch(/sem número/);
  });
  it('comparecimento só conta quem teve a presença marcada', () => {
    expect(comparecimento({ veio: 7, faltou: 9 })).toBe(44);
    expect(comparecimento({ veio: 0, faltou: 0 })).toBeNull();
  });
  it('funil: cada passo contra o anterior; fecharam contra os qualificados', () => {
    // vieram conta só contra as visitas que JÁ aconteceram (visitaPassou), não contra as marcadas para depois
    const p = passosFunil({ atendidos: 1120, responderam: 729, qualificados: 206, visitaMarcada: 50, visitaPassou: 38, vieram: 7, fecharam: 23, naoElegiveis: 0, conversando: 0, pararam: 0 });
    expect(p.map((x) => x.doAnterior)).toEqual([null, 65, 28, 24, 18, 11]);
    expect(p[5].rotuloBase).toBe('dos qualificados');
    expect(p[2].doTotal).toBe(18);
  });
});

describe('a resposta da função', () => {
  it('campo faltando vira zero e o funil chega no formato da tela', () => {
    const r = normalizarResultados({
      periodo: { de: '2026-12-12', ate: HOJE, dias: 7 }, totais: { falou: '1120', veio: 7 },
      por_dia: [{ dia: HOJE, atendidos: 205 }], funil: { atendidos: 1120, visita_marcada: 38 },
    }, '2026-12-12', HOJE);
    expect(r.totais.falou).toBe(1120);
    expect(r.totais.followup).toBe(0);
    expect(r.totaisAnterior.falou).toBe(0);
    expect(r.porDia[0]).toMatchObject({ dia: HOJE, atendidos: 205, vieram: 0 });
    expect(r.funil.visitaMarcada).toBe(38);
  });
  it('nulo não quebra', () => {
    const r = normalizarResultados(null, HOJE, HOJE);
    expect(r.periodo).toEqual({ de: HOJE, ate: HOJE, dias: 1 });
    expect(r.porDia).toEqual([]);
  });
});

describe('demonstração', () => {
  it('um dia por barra, funil que só diminui e período anterior do mesmo tamanho', () => {
    const d = demoResultados('2026-12-12', HOJE);
    expect(d.porDia).toHaveLength(7);
    const f = d.funil;
    expect(f.atendidos).toBeGreaterThanOrEqual(f.responderam);
    expect(f.responderam).toBeGreaterThanOrEqual(f.qualificados);
    expect(f.qualificados).toBeGreaterThanOrEqual(f.visitaMarcada);
    expect(f.visitaMarcada).toBeGreaterThanOrEqual(f.vieram);
    expect(f.qualificados).toBeGreaterThanOrEqual(f.fecharam);
    expect(d.anterior).toMatchObject({ de: '2026-12-05', ate: '2026-12-11', completo: true });
    expect(d.totais.chamados_responderam).toBeLessThanOrEqual(d.totais.chamados);
  });
});
