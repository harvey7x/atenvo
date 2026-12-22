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
vi.mock('@/context/OrgContext', () => ({ useOrg: () => ({ currentOrg: { id: 'org-teste', role: 'admin' } }) }));
vi.mock('@/data/allanaDia', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/data/allanaDia')>()),
  useParadosCredito: () => ({ data: [] }),
}));
vi.mock('@/data/disparoResultados', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../data/disparoResultados')>()),
  useDisparos: () => pronto({ agora: '2026-12-18T12:00:00Z', disparos: [], respondentes: [] }),
}));
vi.mock('@/data/kanbanFluxo', async (importOriginal) => {
  const o = await importOriginal<typeof import('../../data/kanbanFluxo')>();
  return {
    ...o,
    useFluxoKanban: () => pronto(o.normalizarFluxo({
      criados: 50,
      etapas: [
        { id: 'n', nome: 'Lead Novo', ordem: 0, entraram: 52, sairam: 40, ate_chegar_min: 0, na_etapa_min: 11, agora: 12, parados: 3 },
        { id: 'q', nome: 'Lead Qualificado', ordem: 1, entraram: 30, sairam: 20, ate_chegar_min: 8, na_etapa_min: 1500, agora: 10, parados: 6 },
        { id: 'd', nome: 'Coleta de documentação', ordem: 3, entraram: 9, sairam: 2, ate_chegar_min: 3600, na_etapa_min: 25, agora: 7, parados: 1 },
      ],
      coorte: [{ nome: 'Coleta de documentação', ordem: 3, status: 'em_andamento', n: 7 }],
      por_dia: [{ dia: '2026-12-18', coluna: 'n', n: 9 }],
      movimentos: [],
    })),
  };
});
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
    // barras: uma coluna por dia no gráfico de cima e no "Por dia" do Kanban (7 dias cada); nenhum gráfico de linha
    expect(h.match(/class="al-bc-col[ "]/g)?.length).toBe(14);
    // área do Kanban (20/12): entradas, tempo de cada etapa e onde ficaram
    for (const t of ['Como os clientes andaram no Kanban', 'Entraram em Novos', 'Foram para qualificação', 'Foram para documentação', 'Mapa do funil', 'Avançaram', 'Saíram do funil', 'Onde ficaram', 'Por dia']) expect(h).toContain(t);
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
