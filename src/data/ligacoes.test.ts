import { describe, expect, it } from 'vitest';
import { agrupar, contar, daVez, depoisDe, faixaDoDia, falaQuando, foneBR, linkTel, noExpediente, paraAvisar, pedidoDiferente, porAtendente, situacao, sugerir, melhorHora, vagaLivre, type Ligacao } from './ligacoes';

const AGORA = Date.parse('2026-12-16T14:00:00Z'); // 11h em Brasília
const em = (m: number) => new Date(AGORA + m * 60_000).toISOString();
const lig = (m: number, x: Partial<Ligacao> = {}): Ligacao => ({ id: String(m), origem: 'allana', conversa_id: 'c', contato_id: null, cliente: 'Ana', telefone: null, atendente_id: 'u', atendente: 'Giovana', meu: true,
  quando: em(m), pedido: em(m), duracao: 15, forma: 'ligacao', status: 'marcada', assunto: null, marcado_por: 'Allana', resultado_em: null, resultado_por: null, ...x });

describe('ligações', () => {
  it('diz quanto falta ou quanto atrasou', () => {
    expect(situacao(lig(8), AGORA)).toEqual({ texto: 'daqui a 8 min', tom: 'calmo' });
    expect(situacao(lig(5), AGORA).tom).toBe('agora');
    expect(situacao(lig(0), AGORA)).toEqual({ texto: 'é agora', tom: 'agora' });
    expect(situacao(lig(-12), AGORA)).toEqual({ texto: 'atrasada há 12 min', tom: 'atrasada' });
    expect(situacao(lig(-75), AGORA).texto).toBe('atrasada há 1h15');
  });
  it('a da vez é a mais antiga sem resultado', () => {
    expect(daVez([lig(15), lig(-30), lig(-60, { status: 'realizada' })])?.id).toBe('-30');
    expect(daVez([lig(-5, { status: 'nao_atendeu' })])).toBeNull();
  });
  it('avisa só o dono da ligação, de hoje, passada da hora, sem resultado e sem "Agora não"', () => {
    const l = [lig(-5), lig(0), lig(3), lig(-6, { meu: false }), lig(-7, { status: 'realizada' }), lig(-8, { forma: 'mensagem' }), lig(-1440)];
    expect(paraAvisar(l, AGORA).map((x) => x.id)).toEqual(['-5', '0']);
    expect(paraAvisar(l, AGORA, { '-5': AGORA + 1 }).map((x) => x.id)).toEqual(['0']);
    expect(paraAvisar(l, AGORA, { '-5': AGORA }).map((x) => x.id)).toEqual(['-5', '0']);
  });
  it('o aviso respeita o expediente', () => {
    expect(noExpediente(AGORA)).toBe(true);
    expect(noExpediente(Date.parse('2026-12-16T22:00:00Z'))).toBe(false); // 19h
    expect(noExpediente(Date.parse('2026-12-16T10:59:00Z'))).toBe(false); // 7h59
  });
  it('conta feitas, realizadas, não atendidas e as que ninguém ligou', () => {
    const l = [lig(-60, { status: 'realizada' }), lig(-45, { status: 'nao_atendeu' }), lig(-30), lig(30), lig(45, { atendente: 'Isadora' })];
    expect(contar(l, AGORA)).toEqual({ marcadas: 5, feitas: 2, realizadas: 1, naoAtendidas: 1, faltam: 3, atrasadas: 1 });
    expect(porAtendente(l, AGORA).map((x) => [x.nome, x.marcadas, x.atrasadas])).toEqual([['Giovana', 4, 1], ['Isadora', 1, 0]]);
  });
  it('telefone e horário pedido', () => {
    expect(foneBR('5551998871234')).toBe('(51) 99887-1234');
    expect(foneBR('555133334444')).toBe('(51) 3333-4444');
    expect(linkTel('51998871234')).toBe('tel:+5551998871234');
    expect(pedidoDiferente(lig(15, { pedido: em(0) }))).toBe('11:00');
    expect(pedidoDiferente(lig(15))).toBeNull();
  });
});

describe('calendário', () => {
  it('no mesmo horário, uma ao lado da outra; de 15 em 15, uma embaixo da outra', async () => {
    const { ladoALado } = await import('@/v2/pages/Agenda');
    const r = (m: number) => ({ inicio: em(m), duracaoMin: 15 });
    expect(ladoALado([r(0), r(0), r(15), r(60)]).map((x) => [x.col, x.n])).toEqual([[0, 2], [1, 2], [0, 1], [0, 1]]);
  });
});

describe('a fila e as sugestões', () => {
  it('separa atrasadas, próximas e feitas', () => {
    const g = agrupar([lig(30), lig(-20), lig(-1), lig(-40, { status: 'realizada' })], AGORA);
    expect([g.atrasadas, g.proximas, g.feitas].map((x) => x.map((y) => y.id))).toEqual([['-20'], ['-1', '30'], ['-40']]);
  });
  it('vaga: pula a ocupada, respeita o horário de quem liga e o fim de semana', () => {
    expect(vagaLivre([], AGORA + 60_000)).toBe(em(15)); // 11h01 → 11h15
    expect(vagaLivre([{ quando: em(15), duracao: 15 }], AGORA + 60_000)).toBe(em(30));
    expect(falaQuando(vagaLivre([], AGORA, ['13:00', '16:45']), AGORA)).toBe('hoje às 13:00');
    expect(falaQuando(vagaLivre([], Date.parse('2026-12-18T20:00:00Z')), AGORA)).toBe('seg 21/12 às 09:15'); // sexta 17h → segunda
  });
  const horas = [{ hora: 9, atendidas: 5, total: 11 }, { hora: 13, atendidas: 14, total: 18 }, { hora: 14, atendidas: 7, total: 8 }, { hora: 15, atendidas: 1, total: 1 }];
  it('a melhor hora só vale com ligações suficientes', () => {
    expect(melhorHora(horas)?.hora).toBe(14);
    expect(melhorHora([horas[0], horas[3]])).toBeNull();
  });
  it('sugere ainda hoje, a melhor hora e o próximo dia útil, sem repetir nem bater com outra', () => {
    const s = sugerir({ agora: AGORA, ocupadas: [{ quando: '2026-12-16T17:00:00Z', duracao: 15 }], horas, original: em(-30) });
    expect(s.map((x) => falaQuando(x.quando, AGORA))).toEqual(['hoje às 11:30', 'hoje às 14:15', 'amanhã às 10:30']);
    const noite = sugerir({ agora: Date.parse('2026-12-16T21:00:00Z'), ocupadas: [], horas, original: em(-30) });
    expect(noite.map((x) => falaQuando(x.quando, AGORA))).toEqual(['amanhã às 10:30', 'amanhã às 14:00']);
  });
  it('a régua abre quando há ligação fora das 9h às 17h', () => {
    expect(faixaDoDia([lig(0)])).toEqual([540, 1020]);
    expect(faixaDoDia([lig(465)])).toEqual([540, 1140]); // 18h45
  });
});

it('celular sem o 9 ganha o 9 para discar; fixo fica como está', () => {
  expect(foneBR('555199358913')).toBe('(51) 99935-8913');
  expect(linkTel('555199358913')).toBe('tel:+5551999358913');
  expect(foneBR('5551998871234')).toBe('(51) 99887-1234');
  expect(foneBR('555133221100')).toBe('(51) 3322-1100');
  expect(linkTel('555133221100')).toBe('tel:+555133221100');
});
it('só diz "no mesmo horário" quando é mesmo', () => {
  const s = sugerir({ agora: Date.parse('2026-12-16T21:00:00Z'), ocupadas: [], janela: ['13:00', '16:45'], horas: [], original: '2026-12-16T12:00:00Z' });
  expect(s.map((x) => [falaQuando(x.quando, Date.parse('2026-12-16T21:00:00Z')), x.motivo])).toEqual([['amanhã às 13:00', 'Primeiro horário livre']]);
});

it('o controle começa em 17/12: hoje e os dias passados ficam de fora', () => {
  const l = [lig(0), lig(0, { id: 'a', quando: '2026-12-17T02:59:00Z' }), lig(0, { id: 'b', quando: '2026-12-17T12:00:00Z' })];
  expect(depoisDe(l, '2026-12-17').map((x) => x.id)).toEqual(['b']);
});
