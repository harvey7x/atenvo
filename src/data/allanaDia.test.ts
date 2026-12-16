import { describe, expect, it } from 'vitest';
import { haQuanto, paraAgora, proximoAFalar, type AvisoAllana, quandoLigacao, quandoPresencial, type DiaAllana, type LigacaoDia } from './allanaDia';

const AGORA = Date.parse('2026-12-16T14:00:00Z'); // 11h em Brasília
const em = (m: number) => new Date(AGORA + m * 60_000).toISOString();
const lig = (m: number, x: Partial<LigacaoDia> = {}): LigacaoDia => ({ id: String(m), conversa_id: 'c', cliente: 'Ana', atendente: 'Giovana', meu: true, quando: em(m), hora: '11h', periodo: 'manha', forma: 'ligacao', ...x });
const dia = (x: Partial<DiaAllana>): DiaAllana => ({ eh_admin: false, ligacoes: [], presenciais: [], clientes: { passados: 0, passados_meus: 0, esperando: 0, esperando_meus: 0, lista: [] }, ...x });

describe('o número do ícone', () => {
  it('conta a ligação a partir de 15 min antes, e continua até a baixa', () => {
    expect(paraAgora(dia({ ligacoes: [lig(16)] }), AGORA)).toBe(0);
    expect(paraAgora(dia({ ligacoes: [lig(15), lig(-600)] }), AGORA)).toBe(2);
  });
  it('conta o presencial da última hora antes; depois da hora não', () => {
    const p = (m: number, meu = true) => ({ id: String(m), conversa_id: null, cliente: 'Zé', atendente: null, meu, quando: em(m) });
    expect(paraAgora(dia({ presenciais: [p(61), p(60), p(-5)] }), AGORA)).toBe(1);
  });
  it('não conta o que é de outra pessoa da equipe, nem sem dados', () => {
    expect(paraAgora(dia({ ligacoes: [lig(0, { meu: false })] }), AGORA)).toBe(0);
    expect(paraAgora(undefined, AGORA)).toBe(0);
  });
});

describe('os textos de hora', () => {
  it('ligação', () => {
    expect(quandoLigacao(lig(60), AGORA)).toEqual({ texto: '12:00', tom: 'calmo' });
    expect(quandoLigacao(lig(10), AGORA)).toEqual({ texto: '11:10 · daqui a 10 min', tom: 'agora' });
    expect(quandoLigacao(lig(0), AGORA)).toEqual({ texto: '11:00 · agora', tom: 'agora' });
    expect(quandoLigacao(lig(-125), AGORA)).toEqual({ texto: '08:55 · atrasada há 2h05', tom: 'atrasada' });
    expect(quandoLigacao(lig(60, { hora: null, periodo: 'tarde' }), AGORA).texto).toBe('à tarde');
  });
  it('presencial e espera', () => {
    expect(quandoPresencial({ id: 'p', conversa_id: null, cliente: 'Zé', atendente: null, meu: true, quando: em(-30) }, AGORA).texto).toBe('10:30 · falta marcar se veio');
    expect(haQuanto(em(-34), AGORA)).toBe('há 34 min');
    expect(haQuanto(em(-3000), AGORA)).toBe('há 2 dias');
  });
});

describe('o aviso de cliente passado', () => {
  const av = (id: string, m: number, falado = false): AvisoAllana => ({ id, conversa_id: 'c', cliente: 'Ana', tipo: 'passou', resumo: null, criado_em: em(-m), falado });
  it('fala só o recente, na ordem, uma vez', () => {
    const l = [av('velho', 40), av('a', 5), av('b', 1)];
    expect(proximoAFalar(l, AGORA, new Set())?.id).toBe('a');
    expect(proximoAFalar(l, AGORA, new Set(['a']))?.id).toBe('b');
    expect(proximoAFalar([{ ...av('velho', 400), chamar_em: em(-30) }], AGORA, new Set())?.id).toBe('velho');
    expect(proximoAFalar([av('a', 1, true)], AGORA, new Set())).toBeUndefined();
  });
});
