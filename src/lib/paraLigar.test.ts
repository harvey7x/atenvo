import { beforeEach, describe, expect, it, vi } from 'vitest';
const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) }, isSupabaseConfigured: true }));
import { conversasParaLigar, garantirParaLigar, paraLigar } from './paraLigar';

describe('conversas das minhas ligações', () => {
  beforeEach(() => rpc.mockReset());
  it('só as minhas, com conversa', () => {
    expect([...conversasParaLigar([{ conversa_id: 'a', meu: true }, { conversa_id: 'b', meu: false }, { conversa_id: null, meu: true }])]).toEqual(['a']);
  });
  it('busca uma vez por minuto e, com erro, fica com o que tinha', async () => {
    rpc.mockResolvedValueOnce({ data: { ligacoes: [{ conversa_id: 'eva', meu: true }] }, error: null });
    const t = Date.parse('2026-12-17T15:00:00Z');
    expect((await garantirParaLigar('o', t)).has('eva')).toBe(true);
    await garantirParaLigar('o', t + 1000);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_ini: '2026-12-10T03:00:00.000Z', p_fim: '2026-12-22T03:00:00.000Z' });  // ligação de dias atrás (não atendeu) ainda abre
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'x' } });
    await garantirParaLigar('o', t + 70_000);
    expect(paraLigar('o').has('eva')).toBe(true);
    expect(paraLigar('outra').size).toBe(0);
  });
});
