import { describe, expect, it } from 'vitest';
import { demoResultados, normalizarResultados, type ResultadosAllana } from './painelAllana';
import { demoGastos, prever } from './allanaCustos';
import { frasePrincipal, lerNumeros } from './leituraAllana';

/** um período montado à mão: só os números que cada caso precisa */
function periodo(totais: Record<string, number>, funil: Record<string, number> = {}, porDia: Record<string, number | string>[] = [], anterior: Record<string, number> = {}): ResultadosAllana {
  return normalizarResultados({
    periodo: { de: '2026-12-12', ate: '2026-12-18', dias: 7 }, totais, totais_anterior: anterior, funil,
    por_dia: porDia,
  }, '2026-12-12', '2026-12-18');
}

describe('leitura automática', () => {
  it('acha a maior perda do funil (só onde a base tem 5 clientes ou mais)', () => {
    const r = periodo({ falou: 100 }, { atendidos: 100, responderam: 80, qualificados: 20, visita_marcada: 4, vieram: 0 });
    const l = lerNumeros({ r });
    const funil = l.find((x) => x.chave === 'funil')!;
    expect(funil.titulo).toBe('Maior perda: entre responderam e qualificados (75%)');
    expect(funil.texto).toBe('60 de 80 clientes não passaram desse ponto.');
    expect(funil.tom).toBe('ruim');
    expect(funil.filtro).toBe('responderam');
  });

  it('comparecimento abaixo de 50% vira alerta de faltas; visita sem presença marcada pede ação', () => {
    const r = periodo({ veio: 2, faltou: 3, visita_sem_registro: 4 });
    const l = lerNumeros({ r });
    const c = l.find((x) => x.chave === 'comparecimento')!;
    expect(c.titulo).toBe('Faltaram 3 de 5 visitas');
    expect(c.texto).toContain('40%');
    expect(c.tom).toBe('ruim');
    expect(l.find((x) => x.chave === 'sem-presenca')?.titulo).toBe('4 visitas já passaram sem presença marcada');
  });

  it('dia com mais fechamentos e custo por fechamento que caiu', () => {
    const dias = ['2026-12-16', '2026-12-17', '2026-12-18'].map((dia, i) => ({ dia, fechados: [1, 4, 2][i] }));
    const r = periodo({ fechou: 7, falou: 50 }, {}, dias, { fechou: 4 });
    const l = lerNumeros({ r, custo: { atual: 70, anterior: 60 } });
    expect(l.find((x) => x.chave === 'melhor-dia')?.titulo).toBe('Dia com mais fechamentos: quinta, 17/dez');
    const c = l.find((x) => x.chave === 'custo-fechamento')!;
    // agora 70/7 = R$ 10; antes 60/4 = R$ 15 → caiu 33%
    expect(c.titulo).toBe('Custo por fechamento caiu 33%');
    expect(c.tom).toBe('bom');
  });

  it('sem número suficiente não inventa frase', () => {
    const r = periodo({});
    expect(lerNumeros({ r, custo: { atual: null, anterior: null } })).toEqual([]);
  });

  it('saldo acabando vem primeiro e leva para a previsão', () => {
    const g = demoGastos();
    const p = prever({ ...g, saldo: 20 }, 20);
    const l = lerNumeros({ r: demoResultados('2026-12-12', '2026-12-18'), custo: { atual: 300, anterior: 250 }, previsao: p });
    expect(l[0].chave).toBe('saldo');
    expect(l[0].tom).toBe('alerta');
    expect(l[0].ir).toBe('/allana/previsao');
    expect(l.length).toBeLessThanOrEqual(6);
  });

  it('a frase de cima resume o período', () => {
    const r = periodo({ falou: 562, fechou: 17, visita_marcada: 34 });
    const f = frasePrincipal(r, 41.03);
    expect({ forte: f.forte, fraca: f.fraca.replace(/\u00a0/g, ' ') }).toEqual({ forte: '562 clientes atendidos, 17 fecharam.', fraca: '34 visitas marcadas · R$ 2,41 por fechamento.' });
  });
});
