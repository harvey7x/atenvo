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
  it('a perda de verdade: quem parou de responder (não elegível e quem ainda conversa ficam fora)', () => {
    const r = periodo({ falou: 100 }, { atendidos: 100, responderam: 80, qualificados: 20, visita_marcada: 4, vieram: 0, nao_elegiveis: 25, conversando: 10, pararam: 25 });
    const l = lerNumeros({ r });
    const funil = l.find((x) => x.chave === 'funil')!;
    expect(funil.titulo).toBe('25 clientes pararam de responder antes de terminar o atendimento');
    expect(funil.texto).toBe('De 80 que responderam: 20 qualificados, 25 não elegíveis, 10 ainda conversando.');
    expect(funil.tom).toBe('ruim');
    expect(funil.filtro).toBe('pararam');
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
    const r = periodo({ fechou: 7, falou: 50 }, {}, dias, { fechou: 5 });
    // sem "comparavel" (o período inclui hoje) não compara: só diz quanto custou
    expect(lerNumeros({ r, custo: { atual: 70, anterior: 75 } }).find((x) => x.chave === 'custo-fechamento')?.titulo).toMatch(/^Cada fechamento custou R\$\s10,00$/);
    const l = lerNumeros({ r, custo: { atual: 70, anterior: 75, comparavel: true } });
    expect(l.find((x) => x.chave === 'melhor-dia')?.titulo).toBe('Dia com mais fechamentos: quinta, 17/dez');
    const c = l.find((x) => x.chave === 'custo-fechamento')!;
    // agora 70/7 = R$ 10; antes 75/5 = R$ 15 → caiu 33%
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
