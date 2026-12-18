// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { demoResultados } from '../../data/painelAllana';
import { demoGastos, demoPessoas, normalizarCustoPeriodo } from '../../data/allanaCustos';

/* Monta as telas com os números de exemplo (a rota /allana é ligada por outra parte do sistema). */
const DADOS = demoResultados('2026-12-12', '2026-12-18');
const PESSOAS = demoPessoas('2026-12-12', '2026-12-18');
const GASTOS = demoGastos();
const CUSTO = normalizarCustoPeriodo({ total: 300, com_cliente: 280, conversa_sem_cliente: 5, outros: [{ motivo: 'Montagem e testes do agente', valor: 15 }], clientes_com_custo: 900 }, '2026-12-12', '2026-12-18');
const pronto = <T,>(data: T) => ({ data, isError: false, isFetching: false, isPending: false, error: null, refetch: () => {} });
vi.mock('@/data/painelAllana', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../data/painelAllana')>()),
  useResultadosAllana: () => pronto(DADOS),
}));
vi.mock('@/data/allanaCustos', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../data/allanaCustos')>()),
  usePessoasAllana: () => pronto(PESSOAS),
  useGastosAllana: () => pronto(GASTOS),
  useCustoPeriodoAllana: () => pronto(CUSTO),
  useConversaPrevia: () => pronto(undefined),
}));
vi.mock('../lib/periodoAllana', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/periodoAllana')>()),
  usePeriodoAllana: () => ({ hoje: '2026-12-18', escolha: '7', setEscolha: () => {}, pers: { de: '2026-12-12', ate: '2026-12-18' }, setPers: () => {}, de: '2026-12-12', ate: '2026-12-18', cortado: false, inicio: '2026-12-15' }),
}));

const { default: PainelAllana } = await import('./PainelAllana');
const { default: PessoasAllana } = await import('./PessoasAllana');
const html = (el: JSX.Element) => renderToString(<MemoryRouter>{el}</MemoryRouter>).split('<!-- -->').join('');

describe('Visão geral da Allana', () => {
  it('mostra os números principais, o funil, a leitura automática, visitas, ligações, follow-up, custos e as definições', () => {
    const h = html(<PainelAllana />);
    for (const t of ['Atendidos', 'Visitas marcadas', 'Passaram da hora sem resultado', 'Repassados à equipe', 'Fechados', 'Custo total', 'Custo por fechamento',
      'Do primeiro contato ao fechamento', 'O que os números dizem', 'Visitas no escritório', 'Ligações', 'Follow-up e retomadas',
      'Quanto custou', 'Quanto saiu cada resultado', 'Como cada número é contado', 'Ver as pessoas']) {
      expect(h).toContain(t);
    }
    // barras: uma coluna por dia no gráfico de cima; nenhum gráfico de linha
    expect(h.match(/class="al-bc-col[ "]/g)?.length).toBe(7);
    expect(h).not.toMatch(/<polyline|stroke-dasharray/);
    expect(h).toContain(DADOS.totais.falou.toLocaleString('pt-BR'));
    // a leitura automática tem pelo menos uma frase calculada
    expect(h).toMatch(/class="al-lei"/);
  });
});

describe('Pessoas atendidas', () => {
  it('tabela com busca, grupos, filtros e uma linha por cliente (até 50 de cara)', () => {
    const h = html(<PessoasAllana />);
    for (const t of ['Pessoas atendidas', 'Buscar por nome', 'Atendidos', 'Todos do período', 'Pararam de responder', 'Qualificados', 'Última mensagem', 'Situação', 'Com quem está', 'Custo']) expect(h).toContain(t);
    expect(h.match(/class="al-tl" role="row"/g)?.length).toBe(Math.min(50, PESSOAS.pessoas.length));
  });
});
