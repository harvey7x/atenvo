import { describe, expect, it } from 'vitest';
import { REVER_INTEIRA_MS, cargaInteira, chaveAlcance, filtroRecentes, foraDasRecentes, lerAlcance, manterAntigas, marcarInteira, pedirInteira, termoSeguro } from './alcanceLista';

const CORTE = 1_000_000;
const c = (id: string, p: Record<string, unknown> = {}) => ({ id, lastAtMs: CORTE - 1, ...p });

describe('lista leve: recentes primeiro, antigas sob demanda', () => {
  it('não lida, fixada ou pedindo pessoa nunca é "antiga"', () => {
    expect(foraDasRecentes(c('a'), CORTE)).toBe(true);
    expect(foraDasRecentes(c('a', { unread: 1 }), CORTE)).toBe(false);
    expect(foraDasRecentes(c('a', { fixada: true }), CORTE)).toBe(false);
    expect(foraDasRecentes(c('a', { precisaHumano: true }), CORTE)).toBe(false);
    expect(foraDasRecentes(c('a', { lastAtMs: CORTE }), CORTE)).toBe(false);
    expect(foraDasRecentes(c('a', { lastAtMs: CORTE + 5, arquivada: true }), CORTE)).toBe(true);
  });
  it('antiga já na tela não some quando as recentes pousam; recente que sumiu do banco sai', () => {
    const atual = [c('velha'), c('arq', { arquivada: true }), c('nova', { lastAtMs: CORTE + 1 }), c('excluida', { lastAtMs: CORTE + 1 })];
    expect(manterAntigas(atual, [c('nova', { lastAtMs: CORTE + 9 })], CORTE).map((x) => x.id)).toEqual(['nova', 'velha', 'arq']);
    const carga = [c('n')];
    expect(manterAntigas(undefined, carga, CORTE)).toBe(carga);
  });
  it('a carteira inteira só vem pedida, e depois a cada 30 minutos', () => {
    expect(cargaInteira({ querTudo: false, tudoEm: 0 }, 1)).toBe(false);
    expect(cargaInteira({ querTudo: true, tudoEm: 0 }, 1)).toBe(true);
    expect(cargaInteira({ querTudo: true, tudoEm: 10 }, 11)).toBe(false);
    expect(cargaInteira({ querTudo: true, tudoEm: 10 }, 11, true)).toBe(true);   // memória limpa: as antigas foram junto
    expect(cargaInteira({ querTudo: false, tudoEm: 0 }, 11, true)).toBe(false);
    expect(cargaInteira({ querTudo: true, tudoEm: 10 }, 10 + REVER_INTEIRA_MS)).toBe(true);
  });
  it('o pedido vale por pessoa e só dispara uma vez', () => {
    const eu = chaveAlcance('org', 'eu');
    expect(pedirInteira(eu)).toBe(true);
    expect(pedirInteira(eu)).toBe(false);
    marcarInteira(eu, 77);
    expect(lerAlcance(eu)).toEqual({ querTudo: true, tudoEm: 77 });
    expect(lerAlcance(chaveAlcance('org', 'outra')).querTudo).toBe(false);
  });
  it('filtro do banco e termo sem caractere que quebra a consulta', () => {
    expect(filtroRecentes(0)).toContain('ultima_interacao_em.gte.1970-01-01T00:00:00.000Z');
    expect(filtroRecentes(0)).toContain('nao_lidas.gt.0');
    expect(termoSeguro('Maria, (Silva)%')).toBe('Maria Silva');
  });
});
