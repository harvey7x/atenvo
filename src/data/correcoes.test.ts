import { describe, expect, it } from 'vitest';
import { filtrar, recusaDoPrint, type Correcao, type StatusCorrecao } from './correcoes';

const c = (id: string, status: StatusCorrecao) => ({ id, status }) as Correcao;
describe('correções', () => {
  it('abertas = aberta e corrigindo; resolvidas = corrigida e não era erro', () => {
    const l = [c('a', 'aberta'), c('b', 'corrigindo'), c('c', 'corrigida'), c('d', 'sem_erro')];
    expect(filtrar(l, 'abertas').map((x) => x.id)).toEqual(['a', 'b']);
    expect(filtrar(l, 'resolvidas').map((x) => x.id)).toEqual(['c', 'd']);
  });
  it('o print: só imagem, até 10 MB e no máximo três', () => {
    expect(recusaDoPrint({ type: 'image/png', size: 1000 }, 0)).toBeNull();
    expect(recusaDoPrint({ type: 'application/pdf', size: 1000 }, 0)).toMatch(/imagem/);
    expect(recusaDoPrint({ type: 'image/png', size: 11 * 1024 * 1024 }, 0)).toMatch(/10 MB/);
    expect(recusaDoPrint({ type: 'image/png', size: 1000 }, 3)).toMatch(/no máximo 3/);
  });
});
