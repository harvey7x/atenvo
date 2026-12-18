import { describe, expect, it } from 'vitest';
import { frase } from './Ditado';

describe('frase do ditado', () => {
  it('maiúscula no começo e espaços arrumados', () => { expect(frase('  a cliente   disse que só pode às 15h ')).toBe('A cliente disse que só pode às 15h'); });
  it('vazio continua vazio', () => { expect(frase('   ')).toBe(''); });
});
