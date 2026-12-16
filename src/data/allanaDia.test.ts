import { describe, expect, it } from 'vitest';
import { haQuanto, lerResumo, ordenarNovos, paraAgora, resumoEquipe, tomEspera, quandoLigacao, quandoPresencial, type DiaAllana, type LigacaoDia } from './allanaDia';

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

describe('quem atender primeiro', () => {
  const e = (r: string | null) => lerResumo(r).etiquetas.join('+');
  it('etiquetas, com frases que a Allana escreve', () => {
    expect(e('Mandou CNH, comprovante de residência e a senha do gov.br; falta combinar o horário da ligação.')).toBe('pronto');
    expect(e('Mandou a identidade (frente e verso). Falta o comprovante de residência.')).toBe('falta');
    expect(e('Mandou CNH, comprovante, HISCON e carta de concessão; falta o histórico de créditos.')).toBe('falta');
    expect(e('Mandou RG dela e passou a senha do gov.br; sem comprovante de residência. Não pode atender ligação.')).toBe('falta+mensagem');
    expect(e('Enviou RG, comprovante e a senha do gov.br. Optou por atendimento por mensagem.')).toBe('mensagem');
  });
  it('na dúvida, nenhuma', () => {
    for (const r of [null, '', 'Recebe benefício e tem empréstimo na Facta. Falta confirmar a cidade.', 'Mandou CNH e conta de água, não lembra a senha do gov.br.',
      'Mandou RG e conta de luz; não tem senha do gov.br e vai avisar.', 'Visita marcada no escritório para 17/12 às 9h.', 'Aceitou a proposta e enviou a identidade.']) expect(e(r)).toBe('');
  });
  const c = (cliente: string, m: number, resumo: string | null, atendente = 'Ana', tipo: 'passado' | 'esperando' = 'passado') => ({ conversa_id: cliente, cliente, atendente, meu: false, tipo, desde: em(-m), resumo });
  const OK = 'Mandou CNH, comprovante e a senha do gov.br.';
  it('ordem: prontos, depois quem passou de 3 h, depois o mais antigo', () => {
    expect(ordenarNovos([c('novo', 5, null), c('velho', 200, null), c('pronto', 10, OK), c('meio', 90, null), c('prontoVelho', 300, OK)], AGORA).map((x) => x.cliente))
      .toEqual(['prontoVelho', 'pronto', 'velho', 'meio', 'novo']);
    expect([59, 60, 179, 180].map((m) => tomEspera(em(-m), AGORA))).toEqual(['calmo', 'atencao', 'atencao', 'demais']);
  });
  it('resumo da equipe por atendente', () => {
    const d = dia({ ligacoes: [lig(-30), lig(60)], clientes: { passados: 2, passados_meus: 0, esperando: 1, esperando_meus: 0, lista: [c('a', 20, null), c('b', 50, null), c('x', 400, null, 'Bia', 'esperando')] } });
    expect(resumoEquipe(d, AGORA)).toEqual([
      { nome: 'Ana', novos: 2, atrasadas: 0, esperando: 0, maisAntigo: em(-50) },
      { nome: 'Giovana', novos: 0, atrasadas: 1, esperando: 0, maisAntigo: null },
      { nome: 'Bia', novos: 0, atrasadas: 0, esperando: 1, maisAntigo: em(-400) },
    ]);
  });
});
