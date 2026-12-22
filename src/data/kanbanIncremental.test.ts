import { describe, expect, it } from 'vitest';
import { CHEIA_MS, desdeDaMarca, maiorMarca, mesclarMudancas, precisaCheia } from './kanbanIncremental';

const c = (id: string, p: Partial<{ respId: string | null; status: string; ordem: number; criadoEm: string; atualizadoEm: string; nome: string }> = {}) =>
  ({ id, respId: 'eu', status: 'em_andamento', ordem: 0, criadoEm: '2026-12-01T00:00:0' + id + 'Z', atualizadoEm: '2026-12-20T00:00:00Z', nome: id, ...p });
const novo = '2026-12-21T00:00:00Z';

describe('kanban: só o que mudou', () => {
  const base = [c('1'), c('2'), c('3')];
  it('sem mudança (ou só a folga repetida) devolve a mesma lista', () => {
    expect(mesclarMudancas(base, [], 'eu')).toBe(base);
    expect(mesclarMudancas(base, [c('2')], 'eu')).toBe(base);
  });
  it('troca o card que mudou e deixa os outros intactos', () => {
    const r = mesclarMudancas(base, [c('2', { nome: 'x', atualizadoEm: novo })], 'eu');
    expect(r.map((x) => x.nome)).toEqual(['1', 'x', '3']);
    expect(r[0]).toBe(base[0]);
  });
  it('card passado para outra pessoa sai do quadro; de quem vê todos, não', () => {
    const passou = c('2', { respId: 'outra', atualizadoEm: novo });
    expect(mesclarMudancas(base, [passou], 'eu').map((x) => x.id)).toEqual(['1', '3']);
    expect(mesclarMudancas(base, [passou], null)).toHaveLength(3);
  });
  it('card recebido entra na ordem certa; de outra pessoa não entra', () => {
    expect(mesclarMudancas(base, [c('9', { ordem: -1, atualizadoEm: novo })], 'eu').map((x) => x.id)).toEqual(['9', '1', '2', '3']);
    expect(mesclarMudancas(base, [c('9', { respId: 'outra', atualizadoEm: novo })], 'eu')).toBe(base);
  });
  it('status fora do quadro sai', () => {
    expect(mesclarMudancas(base, [c('1', { status: 'arquivado', atualizadoEm: novo })], 'eu').map((x) => x.id)).toEqual(['2', '3']);
  });
  it('lê tudo na 1ª vez, quando algo invalidou e a cada 5 minutos', () => {
    const m = { marca: novo, cheiaEm: 1000 };
    expect(precisaCheia(undefined, true, false, 1000)).toBe(true);
    expect(precisaCheia(m, false, false, 1000)).toBe(true);
    expect(precisaCheia(m, true, true, 1000)).toBe(true);
    expect(precisaCheia(m, true, false, 1000 + CHEIA_MS)).toBe(true);
    expect(precisaCheia(m, true, false, 9000)).toBe(false);
  });
  it('a marca só anda para a frente e a busca começa 30 s antes', () => {
    expect(maiorMarca(novo, [c('1')])).toBe(novo);
    expect(maiorMarca('2026-12-19T00:00:00Z', [c('1', { atualizadoEm: novo })])).toBe(novo);
    expect(desdeDaMarca(novo)).toBe('2026-12-20T23:59:30.000Z');
  });
});
