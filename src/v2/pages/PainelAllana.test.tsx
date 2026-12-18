// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { demoResultados } from '../../data/painelAllana';

/* Monta a tela com os números de exemplo (a rota /allana é ligada por outra parte do sistema). */
const DADOS = demoResultados('2026-12-12', '2026-12-18');
vi.mock('@/data/painelAllana', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../data/painelAllana')>()),
  useResultadosAllana: () => ({ data: DADOS, isError: false, isFetching: false, error: null, refetch: () => {} }),
}));

const { default: PainelAllana } = await import('./PainelAllana');

describe('Resultados da Allana', () => {
  it('mostra os cartões, o funil, as barras por dia, follow-up, visitas, ligações e as definições', () => {
    const html = renderToString(<PainelAllana />).split('<!-- -->').join('');
    for (const t of ['Resultados da Allana', 'Atendidos', 'Qualificados', 'Repassados à equipe', 'Fecharam', 'Visitas marcadas', 'Vieram à visita',
      'Ligações marcadas', 'Recuperados', 'Do primeiro contato ao fechamento', 'Dia a dia', 'Follow-up e retomadas', 'Visitas no escritório',
      'Comparecimento', 'Como cada número é contado']) {
      expect(html).toContain(t);
    }
    // barras: uma coluna por dia em cada um dos 4 quadros; nenhum gráfico de linha
    expect(html.match(/class="pa-dia-col/g)?.length).toBe(7 * 4);
    expect(html).not.toMatch(/<polyline|stroke-dasharray/);
    expect(html).toContain(DADOS.funil.atendidos.toLocaleString('pt-BR'));
  });
});
