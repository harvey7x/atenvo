// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import PlanilhaClientes, { type PropsPlanilha } from './PlanilhaClientes';
import PaginaPlanilha from './PaginaPlanilha';
import {
  AVISO_HORARIO, SITUACOES, anoForaDoHorario, avisoDeLeitura, buscaDoPedido, comCampo, contagem, contarPartes, decidirAoSair, decidirHorario,
  decidirTexto, erroDaPlanilha, faltaObservacao, horaMaisRecente, lerEmPaginas, rotuloDaPassagem,
  diaDaPlanilha, diaHora, diasUteisEntre, dicaDaIris, doisNomes, fontePlanilhaLocal, foneDaPlanilha, infoDaRpc, infoLocal,
  isoDoDatetimeLocal, janela, limitesDoHorario, linhaDaRpc, linhasDeExemplo, listarLinhas, mesclarLinhas, mudouDesdeOErro, nomeParaAviso,
  opcoesDeAtendente, ordemEstavel, ordenarLinhas, passaBusca, passoDiaUtil, resumoPlanilha, rotuloDia, textoDesde, textoJanela, textoLigacao,
  textoParaResolver, validarValor, valorDatetimeLocal, vazioDaPlanilha,
  type FontePlanilha, type InfoDia, type LinhaDemo, type LinhaPlanilha, type LinhaPlanilhaRpc,
} from './planilha';
import { EQUIPE } from './dados';

// o MemoryRouter e o Link usam useLayoutEffect: no render de servidor o React só avisa (ruído) — como no SinoPainel.test
const erroOriginal = console.error;
vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => {
  if (String(a[0]).includes('useLayoutEffect does nothing on the server')) return;
  erroOriginal(...a);
});

/* dono 28/11: "a planilha do dia útil D tem quem a Iris passou das 18h do dia útil anterior às 18h de D" */
const emBrasilia = (s: string) => new Date(`${s}-03:00`);
/* o "agora" fixo dos testes do horário (os anos aceitos vão do ano passado ao próximo: 2025 a 2027) */
const AGORA = emBrasilia('2026-11-28T10:00:00');
const rpc =(p: Partial<LinhaPlanilhaRpc> = {}): LinhaPlanilhaRpc => ({
  id: 'l1', secao: 'dia', atendente_id: 'u1', atendente: 'Juliana', contato_id: 'c1', conversa_id: 'cv1', cliente: 'MARIA DA SILVA',
  telefone: '555199998888', dia: '2026-11-30', primeiro_dia: '2026-11-30', dias_uteis: 0, categoria: 'quente',
  categoria_agora: 'quente', passou_em: '2026-11-30T13:20:00+00:00', passagens: 1, ligar_em: null, contato_tipo: 'ligacao',
  situacao: 'pendente', observacao: 'Ligar à tarde', resolvido_em: null, atualizado_em: '2026-11-30T13:30:00+00:00', atualizado_por: 'Juliana',
  ...p,
});

describe('o dia da planilha (a mesma regra do servidor)', () => {
  it('sexta antes das 18h é a de sexta; às 18h já é a de segunda', () => {
    expect(diaDaPlanilha(emBrasilia('2026-11-27T17:59:00'))).toBe('2026-11-27');
    expect(diaDaPlanilha(emBrasilia('2026-11-27T18:00:00'))).toBe('2026-11-30');
  });
  it('sábado e domingo: a de segunda', () => {
    expect(diaDaPlanilha(emBrasilia('2026-11-28T10:00:00'))).toBe('2026-11-30');
    expect(diaDaPlanilha(emBrasilia('2026-11-29T23:30:00'))).toBe('2026-11-30');
  });
  it('feriado na segunda (Finados, 02/11/2026): a de terça', () => {
    expect(diaDaPlanilha(emBrasilia('2026-10-30T18:00:00'))).toBe('2026-11-03');
    expect(diaDaPlanilha(emBrasilia('2026-11-02T09:00:00'))).toBe('2026-11-03');
    expect(diaDaPlanilha(emBrasilia('2026-11-03T17:59:00'))).toBe('2026-11-03');
  });
  it('o relógio é o de Brasília, qualquer que seja o fuso do computador', () => {
    expect(diaDaPlanilha(new Date('2026-11-27T20:59:00Z'))).toBe('2026-11-27');
    expect(diaDaPlanilha(new Date('2026-11-27T21:00:00Z'))).toBe('2026-11-30');
  });
  it('a janela de segunda vai de sexta 18h a segunda 18h', () => {
    expect(janela('2026-11-30')).toEqual({ ini: Date.parse('2026-11-27T18:00:00-03:00'), fim: Date.parse('2026-11-30T18:00:00-03:00') });
    expect(janela('2026-11-26')).toEqual({ ini: Date.parse('2026-11-25T18:00:00-03:00'), fim: Date.parse('2026-11-26T18:00:00-03:00') });
    /* a terça depois do feriado começa na sexta */
    expect(janela('2026-11-03').ini).toBe(Date.parse('2026-10-30T18:00:00-03:00'));
  });
  it('o passo de dia útil pula o fim de semana e o feriado, para trás e para a frente', () => {
    expect(passoDiaUtil('2026-11-30', -1)).toBe('2026-11-27');
    expect(passoDiaUtil('2026-11-27', 1)).toBe('2026-11-30');
    expect(passoDiaUtil('2026-11-23', -1)).toBe('2026-11-19'); /* 20/11, Consciência Negra */
    expect(passoDiaUtil('2026-11-19', 1)).toBe('2026-11-23');
    expect(passoDiaUtil('2026-10-30', 1)).toBe('2026-11-03'); /* 02/11, Finados */
    expect(passoDiaUtil('2026-11-03', -1)).toBe('2026-10-30');
    expect(passoDiaUtil('2026-11-30', -5)).toBe('2026-11-23');
    expect(passoDiaUtil('2026-11-30', 0)).toBe('2026-11-30');
    expect(diasUteisEntre('2026-11-26', '2026-11-30')).toBe(2);
    expect(diasUteisEntre('2026-11-30', '2026-11-30')).toBe(0);
  });
  it('o dia da demonstração (planilha_dia_info)', () => {
    expect(infoLocal(undefined, emBrasilia('2026-11-28T10:00:00'))).toEqual({
      dia: '2026-11-30', hoje: '2026-11-30', anterior: '2026-11-27', seguinte: '2026-12-01',
      ini: '2026-11-27T21:00:00.000Z', fim: '2026-11-30T21:00:00.000Z',
    });
    /* pediu o feriado: o próximo dia útil */
    expect(infoLocal('2026-11-20', emBrasilia('2026-11-28T10:00:00')).dia).toBe('2026-11-23');
  });
});

describe('o que a planilha mostra', () => {
  it('o dia, a janela e o "Desde"', () => {
    expect(rotuloDia('2026-11-30')).toBe('Segunda, 30/11');
    expect(rotuloDia('2026-12-01')).toBe('Terça, 01/12');
    expect(textoJanela('2026-11-27T21:00:00.000Z', '2026-11-30T21:00:00.000Z')).toBe('Da sexta, 27/11 às 18h até segunda, 30/11 às 18h');
    expect(textoDesde('2026-11-26', 2)).toBe('Desde 26/11 · 2 dias úteis');
    expect(textoDesde('2026-11-27', 1)).toBe('Desde 27/11 · 1 dia útil');
    expect(textoDesde('2026-11-30', 0)).toBe('Desde 30/11');
  });
  it('o telefone ganha o nono dígito, como no resto do sistema', () => {
    expect(foneDaPlanilha('555199998888')).toBe('(51) 99999-8888');
    expect(foneDaPlanilha('5551999998888')).toBe('(51) 99999-8888');
    expect(foneDaPlanilha('51999998888')).toBe('(51) 99999-8888');
    expect(foneDaPlanilha('555133334444')).toBe('(51) 3333-4444');
    expect(foneDaPlanilha(null)).toBe('');
    expect(foneDaPlanilha('123')).toBe('123');
  });
  it('as horas são as de Brasília, qualquer que seja o fuso do computador ("28/11 14:20" e o campo de data e hora)', () => {
    expect(diaHora('2026-11-28T17:20:00Z')).toBe('28/11 14:20');
    /* a meia-noite que vira em Brasília, não no computador */
    expect(diaHora('2026-11-30T02:30:00Z')).toBe('29/11 23:30');
    expect(diaHora('2026-11-30T09:05:00-03:00')).toBe('30/11 09:05');
    expect(diaHora(null)).toBe('—');
    expect(valorDatetimeLocal('2026-11-30T12:05:00Z')).toBe('2026-11-30T09:05');
    expect(valorDatetimeLocal(null)).toBe('');
    /* o que vai para o banco: Brasília, fuso fixo (sem horário de verão desde 2019) */
    expect(isoDoDatetimeLocal('2026-11-30T09:05', AGORA)).toBe('2026-11-30T09:05:00-03:00');
    expect(Date.parse(isoDoDatetimeLocal('2026-11-30T09:05', AGORA)!)).toBe(Date.parse('2026-11-30T12:05:00Z'));
    expect(valorDatetimeLocal(isoDoDatetimeLocal('2026-12-01T00:10', AGORA))).toBe('2026-12-01T00:10');
    expect(isoDoDatetimeLocal('', AGORA)).toBeNull();
    expect(isoDoDatetimeLocal('2026-11-30', AGORA)).toBeNull();
    expect(isoDoDatetimeLocal('2026-02-30T10:00', AGORA)).toBeNull();
    expect(isoDoDatetimeLocal('2026-11-30T24:00', AGORA)).toBeNull();
  });
  it('o ano do horário: do ano passado ao próximo (0026 e 2614 pedem para conferir o ano; a data certa salva)', () => {
    /* o calendário do navegador: 1º de janeiro do ano passado, 00:00, a 31 de dezembro do próximo, 23:59 */
    expect(limitesDoHorario(AGORA)).toEqual({ min: '2025-01-01T00:00', max: '2027-12-31T23:59' });
    /* o ano conta em Brasília: 31/12 às 22h em Brasília já é 01/01 em UTC, e ainda vale o ano de Brasília */
    expect(limitesDoHorario(new Date('2027-01-01T01:00:00Z'))).toEqual({ min: '2025-01-01T00:00', max: '2027-12-31T23:59' });
    for (const v of ['0026-11-30T14:00', '2614-11-30T14:00', '2024-12-31T23:59', '2028-01-01T00:00', '026114-11-30T14:00']) {
      expect(anoForaDoHorario(v, AGORA)).toBe(true);
      expect(isoDoDatetimeLocal(v, AGORA)).toBeNull();
    }
    expect(isoDoDatetimeLocal('2025-01-01T00:00', AGORA)).toBe('2025-01-01T00:00:00-03:00');
    expect(isoDoDatetimeLocal('2027-12-31T23:59', AGORA)).toBe('2027-12-31T23:59:00-03:00');
    expect(anoForaDoHorario('', AGORA)).toBe(false);
    const b = { base: '2026-11-30T14:00', externo: '2026-11-30T14:00', incompleto: false, agora: AGORA };
    /* ao sair: o editor fica aberto com "Confira o ano." (não "Escolha a hora também"); escolhendo, espera e nada vai */
    expect(decidirHorario({ ...b, rascunho: '0026-11-30T14:00', saindo: true })).toEqual({ acao: 'completar', falta: 'ano' });
    expect(decidirHorario({ ...b, rascunho: '2614-11-30T14:00', saindo: true })).toEqual({ acao: 'completar', falta: 'ano' });
    expect(decidirHorario({ ...b, rascunho: '2614-11-30T14:00', saindo: false })).toEqual({ acao: 'esperar' });
    expect(AVISO_HORARIO.ano).toBe('Confira o ano.');
    expect(AVISO_HORARIO.hora).toBe('Escolha a hora também');
    /* a data certa salva, ao sair e na espera */
    expect(decidirHorario({ ...b, rascunho: '2026-12-02T09:00', saindo: true })).toEqual({ acao: 'salvar', iso: '2026-12-02T09:00:00-03:00' });
    expect(decidirHorario({ ...b, rascunho: '2027-01-04T09:00', saindo: false })).toEqual({ acao: 'salvar', iso: '2027-01-04T09:00:00-03:00' });
    /* o dia sem a hora continua pedindo a hora */
    expect(decidirHorario({ ...b, rascunho: '', incompleto: true, saindo: true })).toEqual({ acao: 'completar', falta: 'hora' });
    /* um horário guardado num ano que o editor já não aceita ("Para resolver" sem prazo): abrir e sair sem mudar não pede
       nada; mudar para outro ano de fora pede */
    const velho = { base: '2024-05-10T10:00', externo: '2024-05-10T10:00', incompleto: false, agora: AGORA };
    expect(decidirHorario({ ...velho, rascunho: '2024-05-10T10:00', saindo: true })).toEqual({ acao: 'adotar' });
    expect(decidirHorario({ ...velho, rascunho: '2024-05-11T10:00', saindo: true })).toEqual({ acao: 'completar', falta: 'ano' });
    expect(decidirHorario({ ...velho, rascunho: '2026-12-01T10:00', saindo: true })).toEqual({ acao: 'salvar', iso: '2026-12-01T10:00:00-03:00' });
  });
  it('sair do campo sem mudar nada não regrava o valor velho (o que a releitura trouxe fica)', () => {
    /* entrou com "A"; a releitura trouxe "C" de outra pessoa; saiu sem mexer: fica o "C" */
    expect(decidirTexto({ texto: 'A', base: 'A', externo: 'C' })).toBe('adotar');
    /* mexeu: vale o que escreveu */
    expect(decidirTexto({ texto: 'D', base: 'A', externo: 'C' })).toBe('salvar');
    /* escreveu o mesmo que já está salvo, ou só espaço a mais: nada a salvar */
    expect(decidirTexto({ texto: 'C ', base: 'A', externo: 'C' })).toBe('adotar');
    expect(decidirTexto({ texto: ' A ', base: 'A', externo: 'A' })).toBe('adotar');
    /* apagou tudo: salva o vazio; o texto que não salvou (erro) tenta de novo */
    expect(decidirTexto({ texto: '', base: 'A', externo: 'A' })).toBe('salvar');
    expect(decidirTexto({ texto: 'A', base: 'A', externo: 'B', comErro: true })).toBe('salvar');
  });
  it('a observação que não salvou não passa por cima de um texto mais novo de outra pessoa', () => {
    /* deu erro com "A" lá fora: enquanto continua "A", sair do campo tenta de novo (mesmo sem mexer) */
    expect(decidirTexto({ texto: 'X', base: 'X', externo: 'A', comErro: true, externoNoErro: 'A' })).toBe('salvar');
    /* outra pessoa escreveu "C" depois do erro: fica o "C" (o texto da pessoa não vai) */
    expect(decidirTexto({ texto: 'X', base: 'A', externo: 'C', comErro: true, externoNoErro: 'A' })).toBe('adotar');
    /* apagar também é mudar: a observação ficou vazia depois do erro */
    expect(decidirTexto({ texto: 'X', base: 'A', externo: '', comErro: true, externoNoErro: 'A' })).toBe('adotar');
    /* com erro, mas o campo tem o mesmo texto que está salvo (a célula voltou depois do erro): nada a mandar */
    expect(decidirTexto({ texto: 'A', base: 'A', externo: 'A', comErro: true, externoNoErro: 'A' })).toBe('adotar');
    expect(mudouDesdeOErro('A', 'A')).toBe(false);
    expect(mudouDesdeOErro('C', 'A')).toBe(true);
    expect(mudouDesdeOErro('A', '')).toBe(true);
    /* sem o valor do erro guardado: não dá para saber, tenta de novo (como antes) */
    expect(mudouDesdeOErro('C', null)).toBe(false);
    expect(mudouDesdeOErro('C', undefined)).toBe(false);
  });
  it('a célula da observação que sai da tela: salva o que mudou; com erro nunca tenta de novo sozinha', () => {
    const sem = { comErro: false, externoNoErro: null };
    /* sem erro: mudou desde que entrou no campo = salva; a última leitura trouxe o mesmo texto = nada */
    expect(decidirAoSair({ ...sem, texto: 'X', base: 'A', externo: 'A', agora: 'A' })).toBe('salvar');
    expect(decidirAoSair({ ...sem, texto: 'X', base: 'A', externo: 'A', agora: 'X' })).toBe('descartar');
    expect(decidirAoSair({ ...sem, texto: 'A', base: 'A', externo: 'A', agora: undefined })).toBe('descartar');
    /* com erro: não manda de novo (o aviso do erro já apareceu), nem depois de entrar de novo no campo */
    expect(decidirAoSair({ texto: 'X', base: 'X', externo: 'A', comErro: true, externoNoErro: 'A', agora: 'A' })).toBe('descartar');
    /* a linha saiu da lista: não se sabe o valor de agora, não manda */
    expect(decidirAoSair({ texto: 'X', base: 'A', externo: 'A', comErro: true, externoNoErro: 'A', agora: undefined })).toBe('descartar');
    /* outra pessoa escreveu depois do erro: diz */
    expect(decidirAoSair({ texto: 'X', base: 'A', externo: 'A', comErro: true, externoNoErro: 'A', agora: 'C' })).toBe('mudou');
    /* o salvar que "deu erro" chegou (a leitura trouxe o próprio texto): não diz nada */
    expect(decidirAoSair({ texto: 'X', base: 'A', externo: 'A', comErro: true, externoNoErro: 'A', agora: 'X' })).toBe('descartar');
  });
  it('a leitura em páginas: segue pelo último id, para na página curta e não perde quem sai no meio', async () => {
    const ids = Array.from({ length: 2700 }, (_, i) => ({ id: `id-${String(i).padStart(5, '0')}` }));
    const pedidos: (string | null)[] = [];
    const pagina = (lista: { id: string }[]) => async (depoisDe: string | null) => {
      pedidos.push(depoisDe);
      return lista.filter((r) => depoisDe == null || r.id > depoisDe).slice(0, 1000);
    };
    expect((await lerEmPaginas(pagina(ids))).length).toBe(2700);
    expect(pedidos).toEqual([null, 'id-00999', 'id-01999']);
    /* duas linhas de antes saem entre a 1ª e a 2ª página: nenhuma das de depois fica de fora */
    let vez = 0;
    const saem = async (depoisDe: string | null) => {
      vez += 1;
      const lista = vez === 1 ? ids : ids.filter((r) => r.id !== 'id-00010' && r.id !== 'id-00020');
      return lista.filter((r) => depoisDe == null || r.id > depoisDe).slice(0, 1000);
    };
    const lidas = await lerEmPaginas(saem);
    expect(lidas.length).toBe(2700);
    expect(new Set(lidas.map((r) => r.id)).size).toBe(2700);
    /* exatamente 1000: pede mais uma e para na vazia */
    const mil = ids.slice(0, 1000);
    expect((await lerEmPaginas(pagina(mil))).length).toBe(1000);
  });
  it('o erro do banco em português: "sem acesso à fila" vira "Sem acesso à planilha."', () => {
    expect(erroDaPlanilha({ code: '42501', message: 'sem acesso à fila' }, 'ler')).toBe('Sem acesso à planilha.');
    expect(erroDaPlanilha({ code: '42501', message: 'este cliente é de outro atendente' }, 'salvar')).toBe('Este cliente é de outro atendente.');
    expect(erroDaPlanilha({ message: 'Failed to fetch' }, 'ler')).toBe('Sem conexão com o servidor agora. Tente de novo em instantes.');
    expect(erroDaPlanilha({ code: 'XX000', message: 'boom' }, 'ler')).toBe('Não deu para carregar a planilha agora.');
  });
  it('o horário: o dia sem a hora pede a hora; sem mudança fica o de agora; escolhendo, só a data completa vai', () => {
    const b = { base: '2026-11-30T14:00', externo: '2026-11-30T14:00', agora: AGORA };
    /* o dia sem a hora (o navegador manda vazio e badInput): ao sair, pede a hora (o editor fica aberto); escolhendo, espera */
    expect(decidirHorario({ ...b, rascunho: '', incompleto: true, saindo: true })).toEqual({ acao: 'completar', falta: 'hora' });
    expect(decidirHorario({ ...b, rascunho: '', incompleto: true, saindo: false })).toEqual({ acao: 'esperar' });
    /* sem horário antes e só o dia escolhido: também pede (antes, sumia calado) */
    expect(decidirHorario({ base: '', externo: '', rascunho: '', incompleto: true, saindo: true, agora: AGORA }))
      .toEqual({ acao: 'completar', falta: 'hora' });
    /* abriu e fechou sem mudar, e a releitura trouxe outro horário: fica o de agora */
    expect(decidirHorario({ base: '2026-11-30T14:00', externo: '2026-11-30T16:00', rascunho: '2026-11-30T14:00', incompleto: false, saindo: true, agora: AGORA }))
      .toEqual({ acao: 'adotar' });
    /* mudou: salva (no horário de Brasília), também na espera depois de escolher */
    expect(decidirHorario({ ...b, rascunho: '2026-11-30T15:30', incompleto: false, saindo: false }))
      .toEqual({ acao: 'salvar', iso: '2026-11-30T15:30:00-03:00' });
    /* apagou tudo: só ao sair tira o horário (na espera, nunca) */
    expect(decidirHorario({ ...b, rascunho: '', incompleto: false, saindo: true })).toEqual({ acao: 'salvar', iso: null });
    expect(decidirHorario({ ...b, rascunho: '', incompleto: false, saindo: false })).toEqual({ acao: 'esperar' });
  });
  it('o nome no aviso: o primeiro e o último nome (o mesmo da Fila); sem nome (o telefone), o texto inteiro', () => {
    expect(nomeParaAviso('Maria da Silva')).toBe('Maria Silva');
    expect(nomeParaAviso('  Maria   do Carmo Ribeiro ')).toBe('Maria Ribeiro');
    expect(nomeParaAviso('Benedito')).toBe('Benedito');
    expect(nomeParaAviso('(51) 99999-8888')).toBe('(51) 99999-8888');
    /* sem nome e sem telefone: o rótulo inteiro, não "Sem" */
    expect(nomeParaAviso('Sem nome')).toBe('Sem nome');
    expect(doisNomes('Maria do Carmo Ribeiro')).toBe('Maria Ribeiro');
  });
  it('o horário salvo sozinho vira a base: voltar ao valor de quando abriu é uma mudança de verdade', () => {
    /* abriu com 14:00, salvou 15:00 sozinho (a base passa a ser 15:00), voltou para 14:00 e saiu: salva 14:00 */
    expect(decidirHorario({ rascunho: '2026-11-30T14:00', base: '2026-11-30T15:00', externo: '2026-11-30T15:00', incompleto: false, saindo: true, agora: AGORA }))
      .toEqual({ acao: 'salvar', iso: '2026-11-30T14:00:00-03:00' });
    /* salvou 15:00 sozinho e a releitura trouxe 16:00 de outra pessoa: sair sem mexer adota o 16:00 (não grava o 15:00) */
    expect(decidirHorario({ rascunho: '2026-11-30T15:00', base: '2026-11-30T15:00', externo: '2026-11-30T16:00', incompleto: false, saindo: true, agora: AGORA }))
      .toEqual({ acao: 'adotar' });
  });
  it('editando, a ordem para: quem estava fica no lugar (mesmo mudando de parte ou de atendente), o novo entra no fim', () => {
    const a = linhaDaRpc(rpc({ id: 'a', passou_em: '2026-11-30T12:00:00Z' }));
    const b = linhaDaRpc(rpc({ id: 'b', passou_em: '2026-11-30T13:00:00Z' }));
    const c = linhaDaRpc(rpc({ id: 'c', passou_em: '2026-11-30T14:00:00Z' }));
    /* a releitura: "a" foi passada de novo (iria para o topo), "b" mudou de parte e de atendente, "d" é nova */
    const a2: LinhaPlanilha = { ...a, passouEm: '2026-11-30T15:00:00Z' };
    const b2: LinhaPlanilha = { ...b, secao: 'resolver', atendenteId: 'u2' };
    const d = linhaDaRpc(rpc({ id: 'd', passou_em: '2026-11-30T14:30:00Z' }));
    const ideal = ordenarLinhas([a2, c, d]);
    expect(ideal.map((l) => l.id)).toEqual(['a', 'd', 'c']);
    expect(ordemEstavel(ideal, [a2, b2, c, d], ['a', 'b', 'c']).map((l) => l.id)).toEqual(['a', 'b', 'c', 'd']);
    /* nada na tela antes: a ordem de sempre */
    expect(ordemEstavel(ideal, [a2, b2, c, d], []).map((l) => l.id)).toEqual(['a', 'd', 'c']);
  });
  it('o resumo: cada cor, sem cor, sem observação e o cliente esperando (dono 04/12)', () => {
    expect(resumoPlanilha([
      { situacao: 'pendente', observacao: 'ok', clienteEsperando: true }, { situacao: 'pendente', observacao: '  ' },
      { situacao: 'falta_assinar', observacao: 'x' }, { situacao: 'fechado', observacao: 'x', clienteEsperando: false },
      { situacao: 'nao_deu', observacao: null, clienteEsperando: true }, { situacao: null, observacao: null },
      { situacao: null, observacao: 'y' },
    ])).toEqual({ pendente: 2, falta_assinar: 1, fechado: 1, nao_deu: 1, semCor: 2, semObservacao: 3, esperando: 2, total: 7 });
    expect(resumoPlanilha([]).total).toBe(0);
  });
  it('o motivo do Kanban explica o vermelho: a observação não falta (dono 08/12)', () => {
    expect(resumoPlanilha([
      { situacao: 'nao_deu', observacao: null, motivo: 'Não elegível — Cliente sem interesse' },
      { situacao: 'nao_deu', observacao: null, motivo: null },
    ])).toMatchObject({ nao_deu: 2, semObservacao: 1 });
    expect(faltaObservacao({ situacao: 'nao_deu', observacao: '', motivo: 'Não elegível — Cliente sem interesse' })).toBe(false);
    expect(faltaObservacao({ situacao: 'nao_deu', observacao: '' })).toBe(true);
    expect(faltaObservacao({ situacao: null, observacao: '' })).toBe(false);
  });
  it('a equipe muda a Situação: o motivo do Kanban sai (como no banco); a observação e o mesmo valor não mexem nele', () => {
    const v = linhaDaRpc(rpc({ situacao: 'nao_deu', motivo: 'Não elegível — Cliente sem interesse', observacao: null }));
    expect(comCampo(v, 'situacao', 'pendente')).toMatchObject({ situacao: 'pendente', motivo: null });
    expect(comCampo(v, 'situacao', 'fechado')).toMatchObject({ situacao: 'fechado', motivo: null });
    expect(comCampo(v, 'situacao', 'nao_deu').motivo).toBe('Não elegível — Cliente sem interesse');
    expect(comCampo(v, 'observacao', 'Ligou e confirmou').motivo).toBe('Não elegível — Cliente sem interesse');
  });
  it('a linha do banco vira a da tela (o que não se conhece fica vazio)', () => {
    expect(linhaDaRpc(rpc())).toMatchObject({
      id: 'l1', secao: 'dia', atendenteId: 'u1', atendente: 'Juliana', contatoId: 'c1', conversaId: 'cv1', cliente: 'Maria da Silva',
      telefone: '555199998888', dia: '2026-11-30', primeiroDia: '2026-11-30', diasUteis: 0, categoria: 'quente',
      categoriaAgora: 'quente', passouEm: '2026-11-30T13:20:00+00:00', passagens: 1, ligarEm: null, contatoTipo: 'ligacao',
      situacao: 'pendente', observacao: 'Ligar à tarde', resolvidoEm: null, atualizadoEm: '2026-11-30T13:30:00+00:00', atualizadoPor: 'Juliana',
    });
    expect(linhaDaRpc(rpc({
      secao: 'resolver', situacao: 'roxo', contato_tipo: 'email', categoria: 'historico', categoria_agora: null, dias_uteis: '2',
      passagens: null, cliente: '', conversa_id: null, primeiro_dia: '2026-11-26', atendente: null,
    }))).toMatchObject({
      secao: 'resolver', situacao: null, contatoTipo: null, categoria: null, categoriaAgora: null, diasUteis: 2, passagens: 1,
      cliente: '(51) 99999-8888', conversaId: null, primeiroDia: '2026-11-26', atendente: 'Sem atendente',
    });
    /* sem CPF na planilha (dono 28/11) */
    expect('cpf' in linhaDaRpc(rpc())).toBe(false);
    /* o banco manda "Sem nome" para quem não tem nome no cadastro: aparece o telefone (sem telefone, "Sem nome") */
    expect(linhaDaRpc(rpc({ cliente: 'Sem nome' })).cliente).toBe('(51) 99999-8888');
    expect(linhaDaRpc(rpc({ cliente: 'Sem nome', telefone: null })).cliente).toBe('Sem nome');
  });
  it('o cliente sem dono nenhum (só o administrador recebe): "Sem atendente", e a escolha da atendente sem null e sem repetir', () => {
    const semDono = linhaDaRpc(rpc({ id: 's1', atendente_id: null, atendente: null }));
    expect(semDono).toMatchObject({ atendenteId: '', atendente: 'Sem atendente' });
    const linhas = [
      linhaDaRpc(rpc({ id: 'a1' })), linhaDaRpc(rpc({ id: 'a2' })), semDono, linhaDaRpc(rpc({ id: 's2', atendente_id: null, atendente: null })),
      linhaDaRpc(rpc({ id: 'g1', atendente_id: 'u2', atendente: 'Giovana' })),
    ];
    const ops = opcoesDeAtendente(linhas, null);
    expect(ops).toEqual([{ id: 'u2', nome: 'Giovana' }, { id: 'u1', nome: 'Juliana' }, { id: '', nome: 'Sem atendente' }]);
    const semNullNemRepetida = (o: { id: string }[]) => {
      expect(o.every((x) => typeof x.id === 'string' && x.id !== 'null')).toBe(true);
      expect(new Set(o.map((x) => x.id)).size).toBe(o.length);
    };
    semNullNemRepetida(ops);
    /* a escolhida que já está na lista não repete; a que não tem ninguém no dia (até "Sem atendente") continua, uma vez */
    expect(opcoesDeAtendente(linhas, 'u1')).toEqual(ops);
    expect(opcoesDeAtendente(linhas, '')).toEqual(ops);
    const semNinguem = opcoesDeAtendente([linhas[0]], '', (id) => (id === '' ? 'Sem atendente' : undefined));
    expect(semNinguem).toEqual([{ id: 'u1', nome: 'Juliana' }, { id: '', nome: 'Sem atendente' }]);
    semNullNemRepetida(semNinguem);
    expect(opcoesDeAtendente([], 'u9')).toEqual([{ id: 'u9', nome: 'Atendente' }]);
  });
  it('origem: quem veio da Fila antiga (o banco de antes não manda a coluna: Iris)', () => {
    expect(linhaDaRpc(rpc()).origem).toBe('iris');
    expect(linhaDaRpc(rpc({ origem: 'fila' })).origem).toBe('fila');
    expect(linhaDaRpc(rpc({ origem: 'outra' })).origem).toBe('iris');
  });
  it('em "Para resolver": "Veio da Fila · …" só para quem veio da Fila e a Iris ainda não passou; senão "Desde …"', () => {
    const r = linhaDaRpc(rpc({ secao: 'resolver', primeiro_dia: '2026-11-26', dias_uteis: 2 }));
    expect(textoParaResolver(r)).toBe('Desde 26/11 · 2 dias úteis');
    const daFila = { ...r, origem: 'fila' as const, passouEm: null };
    expect(textoParaResolver(daFila)).toBe('Veio da Fila · Prioridade');
    /* a categoria de agora na fila vale mais que a de quando entrou; sem ela, a de quando entrou */
    expect(textoParaResolver({ ...daFila, categoria: 'quente', categoriaAgora: 'documentacao' })).toBe('Veio da Fila · Documentação');
    expect(textoParaResolver({ ...daFila, categoria: 'sem_resposta', categoriaAgora: null })).toBe('Veio da Fila · Sem resposta');
    expect(textoParaResolver({ ...daFila, categoria: null, categoriaAgora: null })).toBe('Veio da Fila');
    /* a Iris já passou (o banco ainda não trocou a origem): "Desde …" */
    expect(textoParaResolver({ ...r, origem: 'fila' })).toBe('Desde 26/11 · 2 dias úteis');
  });
  it('a dica da linha pequena só existe quando a Iris passou (quem veio da Fila sem passagem não tem)', () => {
    const r = linhaDaRpc(rpc({ passou_em: '2026-11-30T13:20:00Z', passagens: 2 }));
    expect(dicaDaIris(r)).toBe('A Iris passou 30/11 10:20 · Prioridade · passou 2 vezes');
    expect(dicaDaIris({ ...r, passagens: 1, categoria: null })).toBe('A Iris passou 30/11 10:20');
    /* a equipe assumiu (desligou a Iris): a dica diz */
    expect(dicaDaIris({ ...r, fonte: 'assumiu' })).toBe('A equipe assumiu 30/11 10:20 · Prioridade');
    expect(rotuloDaPassagem('assumiu')).toBe('Assumido');
    expect(rotuloDaPassagem('terminou')).toBe('Passou');
    expect(rotuloDaPassagem(null)).toBe('Passou');
    expect(dicaDaIris({ ...r, passouEm: null })).toBeUndefined();
  });
  it('a senha do INSS (só a presença) e a hora de ordenar vêm do banco; o banco de antes não manda: sem senha', () => {
    expect(linhaDaRpc(rpc({ senha: true, ordem_em: '2026-11-27T12:00:00Z' }))).toMatchObject({ senha: true, ordemEm: '2026-11-27T12:00:00Z' });
    expect(linhaDaRpc(rpc())).toMatchObject({ senha: false, ordemEm: null });
    expect(linhaDaRpc(rpc({ senha: null, ordem_em: '' }))).toMatchObject({ senha: false, ordemEm: null });
    /* dono 02/12: a última mensagem do cliente (o banco de antes não manda: null) */
    expect(linhaDaRpc(rpc({ ultima_msg_em: '2026-12-02T18:40:00Z' })).ultimaMsgEm).toBe('2026-12-02T18:40:00Z');
    expect(linhaDaRpc(rpc()).ultimaMsgEm).toBeNull();
    expect(linhaDaRpc(rpc({ ultima_msg_em: '' })).ultimaMsgEm).toBeNull();
    /* dono 04/12: o cliente mandou a última mensagem (o banco de antes não manda: não está esperando) */
    expect(linhaDaRpc(rpc({ cliente_esperando: true })).clienteEsperando).toBe(true);
    expect(linhaDaRpc(rpc({ cliente_esperando: false })).clienteEsperando).toBe(false);
    expect(linhaDaRpc(rpc({ cliente_esperando: null })).clienteEsperando).toBe(false);
    expect(linhaDaRpc(rpc()).clienteEsperando).toBe(false);
    /* dono 08/12: o motivo do card perdido no Kanban, só no vermelho (o banco de antes não manda: null) */
    expect(linhaDaRpc(rpc({ situacao: 'nao_deu', motivo: 'Não elegível — Cliente sem interesse' })).motivo).toBe('Não elegível — Cliente sem interesse');
    expect(linhaDaRpc(rpc({ situacao: 'fechado', motivo: 'Não elegível — Cliente sem interesse' })).motivo).toBeNull();
    expect(linhaDaRpc(rpc({ situacao: 'nao_deu', motivo: ' ' })).motivo).toBeNull();
    expect(linhaDaRpc(rpc({ situacao: 'nao_deu' })).motivo).toBeNull();
    /* dono 28/11: como entrou — a Iris terminou ou a equipe assumiu (o banco de antes não manda: null) */
    expect(linhaDaRpc(rpc({ fonte: 'assumiu' }))).toMatchObject({ fonte: 'assumiu' });
    expect(linhaDaRpc(rpc({ fonte: 'terminou' }))).toMatchObject({ fonte: 'terminou' });
    expect(linhaDaRpc(rpc({ fonte: 'aviso' }))).toMatchObject({ fonte: null });
    expect(linhaDaRpc(rpc())).toMatchObject({ fonte: null });
  });
  it('uma lista só (dono 02/12): a hora mais recente primeiro — a última mensagem do cliente ou a entrada —, qualquer parte; a senha e a categoria não puxam para cima', () => {
    const l = (id: string, p: Partial<LinhaPlanilhaRpc>) => linhaDaRpc(rpc({ id, ordem_em: null, passou_em: null, ...p }));
    const linhas = [
      l('dia-cedo', { secao: 'dia', passou_em: '2026-12-02T12:00:00Z', ultima_msg_em: '2026-12-02T11:58:00Z' }),
      l('dia-senha', { secao: 'dia', passou_em: '2026-12-02T13:00:00Z', senha: true }),
      /* o caso do dono: em "Para resolver" desde o dia 26, mandou mensagem agora há pouco — vai para o topo */
      l('resolver-mandou', { secao: 'resolver', passou_em: '2026-11-26T15:00:00Z', ordem_em: '2026-11-26T15:00:00Z', ultima_msg_em: '2026-12-02T18:40:00Z' }),
      l('resolver-parado', {
        secao: 'resolver', passou_em: '2026-11-25T15:00:00Z', ordem_em: '2026-11-25T15:00:00Z', ultima_msg_em: '2026-11-25T14:58:00Z',
        categoria: 'quente', categoria_agora: 'quente', senha: true,
      }),
      /* quem veio da Fila: a última mensagem na importação */
      l('fila', { secao: 'resolver', origem: 'fila', ordem_em: '2026-11-27T10:00:00Z' }),
      l('remarketing', { secao: 'remarketing', passou_em: '2026-12-02T14:30:00Z', fonte: 'terminou' }),
      /* a equipe assumiu hoje um cliente que não escreve há dias: entra pela hora em que foi assumido */
      l('assumido', { secao: 'dia', fonte: 'assumiu', passou_em: '2026-12-02T16:00:00Z', ultima_msg_em: '2026-11-28T10:00:00Z' }),
      l('sem-hora-b', { secao: 'resolver', cliente: 'Bruno Alves' }),
      l('sem-hora-a', { secao: 'resolver', cliente: 'Ângela Alves' }),
    ];
    expect(ordenarLinhas(linhas).map((x) => x.id)).toEqual([
      'resolver-mandou', 'assumido', 'remarketing', 'dia-senha', 'dia-cedo', 'fila', 'resolver-parado', 'sem-hora-a', 'sem-hora-b',
    ]);
    /* a mesma hora: o nome */
    const mesma = [l('b', { cliente: 'Bruno', passou_em: '2026-12-02T12:00:00Z' }), l('a', { cliente: 'Ângela', passou_em: '2026-12-02T12:00:00Z' })];
    expect(ordenarLinhas(mesma).map((x) => x.id)).toEqual(['a', 'b']);
    /* com todas as atendentes: a mesma ordem, sem separar por atendente */
    const j = l('j', { atendente_id: 'u1', atendente: 'Juliana', passou_em: '2026-12-02T12:00:00Z' });
    const g = l('g', { atendente_id: 'u2', atendente: 'Giovana', passou_em: '2026-12-02T13:00:00Z' });
    const j2 = l('j2', { atendente_id: 'u1', atendente: 'Juliana', passou_em: '2026-12-02T14:00:00Z' });
    expect(ordenarLinhas([j, g, j2]).map((x) => x.id)).toEqual(['j2', 'g', 'j']);
    expect(horaMaisRecente({ ultimaMsgEm: null, ordemEm: null, passouEm: null })).toBe(0);
  });
  it('a contagem do topo: quantos de cada parte (a lista é uma só)', () => {
    const l = (id: string, secao: 'dia' | 'resolver' | 'remarketing') => linhaDaRpc(rpc({ id, secao }));
    expect(contarPartes([l('1', 'dia'), l('2', 'resolver'), l('3', 'resolver'), l('4', 'remarketing')])).toEqual({ dia: 1, resolver: 2, remarketing: 1 });
    expect(contarPartes([])).toEqual({ dia: 0, resolver: 0, remarketing: 0 });
  });
  it('o "Ver na planilha": a linha do cliente (a do dia antes da de resolver) e a busca que mostra só ela', () => {
    const linhas = [
      linhaDaRpc(rpc({ id: 'r', secao: 'resolver', contato_id: 'k1', telefone: '555199998888' })),
      linhaDaRpc(rpc({ id: 'd', secao: 'dia', contato_id: 'k1', telefone: '555199998888' })),
      linhaDaRpc(rpc({ id: 's', secao: 'resolver', contato_id: 'k2', telefone: null, cliente: 'Dirce Moraes' })),
    ];
    /* os dígitos como a tela mostra (com o nono dígito posto) */
    expect(buscaDoPedido(linhas, 'k1')).toEqual({ linha: linhas[1], busca: '51999998888' });
    expect(passaBusca(linhas[1], buscaDoPedido(linhas, 'k1')!.busca)).toBe(true);
    /* sem telefone: o nome */
    expect(buscaDoPedido(linhas, 'k2')).toEqual({ linha: linhas[2], busca: 'Dirce Moraes' });
    /* não está na planilha */
    expect(buscaDoPedido(linhas, 'k9')).toBeNull();
  });
  it('a demonstração segue o banco: "Para resolver" fica até Fechado ou Não deu para fechar, ou até o card fechar no Kanban', () => {
    /* a da Iris, passada na sexta 27/11 (a janela de segunda 30/11 começa na sexta às 18h) */
    const daIris: LinhaDemo = {
      ...linhaDaRpc(rpc({ id: 'i', dia: '2026-11-27', primeiro_dia: '2026-11-27', situacao: null, observacao: null })), cardAberto: true,
    };
    /* a que veio da Fila (sem passagem da Iris), importada na sexta */
    const daFila: LinhaDemo = { ...daIris, id: 'f', origem: 'fila', passouEm: null };
    for (const l of [daIris, daFila]) {
      const resolver = (r: Partial<LinhaDemo>, dia = '2026-11-30') => listarLinhas([{ ...l, ...r }], dia, null).map((x) => x.secao);
      /* de um dia anterior, aberta (sem cor, Pendente ou Só falta assinar) com o card aberto: em "Para resolver" */
      expect(resolver({})).toEqual(['resolver']);
      expect(resolver({ situacao: 'pendente' })).toEqual(['resolver']);
      expect(resolver({ situacao: 'falta_assinar' })).toEqual(['resolver']);
      /* o card fechado no Kanban: some */
      expect(resolver({ cardAberto: false })).toEqual([]);
      expect(resolver({ situacao: 'pendente', cardAberto: false })).toEqual([]);
      /* resolvida dentro da janela de hoje: fica à vista, com o card aberto ou fechado; resolvida antes dela: some */
      expect(resolver({ situacao: 'fechado', resolvidoEm: '2026-11-30T12:00:00Z' })).toEqual(['resolver']);
      expect(resolver({ situacao: 'nao_deu', resolvidoEm: '2026-11-27T21:00:00Z', cardAberto: false })).toEqual(['resolver']);
      expect(resolver({ situacao: 'fechado', resolvidoEm: '2026-11-27T20:59:00Z' })).toEqual([]);
      expect(resolver({ situacao: 'nao_deu', resolvidoEm: '2026-11-26T12:00:00Z' })).toEqual([]);
      /* sem prazo de dias: semanas depois, ainda aberta e com o card aberto, continua */
      expect(resolver({}, '2026-12-21')).toEqual(['resolver']);
      /* fora da Fila (sem categoria agora), mas com o card aberto: continua (a Fila tirava e punha sozinha) */
      expect(resolver({ categoriaAgora: null })).toEqual(['resolver']);
      /* antes do dia dela: não existe */
      expect(resolver({}, '2026-11-26')).toEqual([]);
      /* a atendente vê só as dela */
      expect(listarLinhas([l], '2026-11-30', 'outra')).toEqual([]);
    }
    /* no dia dela: a da Iris em "Do dia" (mesmo com o card fechado); a da Fila nem aparece (não teve passagem) */
    expect(listarLinhas([daIris], '2026-11-27', null).map((l) => l.secao)).toEqual(['dia']);
    expect(listarLinhas([{ ...daIris, cardAberto: false }], '2026-11-27', null).map((l) => l.secao)).toEqual(['dia']);
    expect(listarLinhas([daFila], '2026-11-27', null)).toEqual([]);
    /* os dias úteis desde o primeiro dia; e a tela não recebe o card */
    const [r] = listarLinhas([daIris], '2026-12-02', null);
    expect(r.diasUteis).toBe(3);
    expect('cardAberto' in r).toBe(false);
  });
  it('"Buscar cliente": pelo nome sem acento e sem maiúscula, ou por um pedaço do telefone', () => {
    const l = linhaDaRpc(rpc({ cliente: 'Iracema Gonçalves', telefone: '555199998888' }));
    expect(passaBusca(l, '')).toBe(true);
    expect(passaBusca(l, 'iracema')).toBe(true);
    expect(passaBusca(l, 'GONCALVES')).toBe(true);
    expect(passaBusca(l, 'irácema gon')).toBe(true);
    expect(passaBusca(l, 'maria')).toBe(false);
    /* o telefone como está no cadastro e como a tela mostra (com o nono dígito posto) */
    expect(passaBusca(l, '9999-8888')).toBe(true);
    expect(passaBusca(l, '(51) 99999')).toBe(true);
    expect(passaBusca(l, '51 99999 8888')).toBe(true);
    /* dois dígitos não buscam no telefone */
    expect(passaBusca(l, '51')).toBe(false);
  });
  it('o dia do banco (planilha_dia_info)', () => {
    const i = { dia: '2026-11-30', hoje: '2026-11-30', anterior: '2026-11-27', seguinte: '2026-12-01', ini: '2026-11-27T21:00:00+00:00', fim: '2026-11-30T21:00:00+00:00' };
    expect(infoDaRpc(i)).toEqual(i);
    expect(infoDaRpc(null)).toBeNull();
    expect(infoDaRpc({ dia: '2026-11-30' })).toBeNull();
  });
  it('a releitura não apaga o que acabou de ser salvo (fica a versão mais nova da linha)', () => {
    const salva = linhaDaRpc(rpc({ observacao: 'nova', atualizado_em: '2026-11-30T14:00:00+00:00' }));
    const lida = linhaDaRpc(rpc({ observacao: 'velha', atualizado_em: '2026-11-30T13:30:00+00:00', dias_uteis: 1 }));
    const [m] = mesclarLinhas([salva], [lida]);
    expect(m.observacao).toBe('nova');
    expect(m.diasUteis).toBe(1);
    const deOutro = linhaDaRpc(rpc({ observacao: 'de outra pessoa', atualizado_em: '2026-11-30T15:00:00+00:00' }));
    expect(mesclarLinhas([salva], [deOutro])[0].observacao).toBe('de outra pessoa');
    expect(mesclarLinhas(null, [lida])).toEqual([lida]);
    /* a releitura sem novidade devolve o mesmo objeto (a linha da tabela não redesenha) */
    const igual = linhaDaRpc(rpc());
    expect(mesclarLinhas([igual], [linhaDaRpc(rpc())])[0]).toBe(igual);
    /* o dono mudou (o administrador repassou o cliente): vale o de agora */
    expect(mesclarLinhas([igual], [linhaDaRpc(rpc({ atendente_id: 'u2', atendente: 'Giovana' }))])[0].atendenteId).toBe('u2');
    /* dono 08/12: a equipe mudou a cor da linha que o Kanban pintou — a leitura de antes não traz o motivo de volta */
    const mudou = linhaDaRpc(rpc({ situacao: 'pendente', atualizado_em: '2026-11-30T14:00:00+00:00' }));
    const deAntes = linhaDaRpc(rpc({ situacao: 'nao_deu', motivo: 'Não elegível — Cliente sem interesse', atualizado_em: '2026-11-30T13:30:00+00:00' }));
    expect(mesclarLinhas([mudou], [deAntes])[0]).toMatchObject({ situacao: 'pendente', motivo: null });
  });
  it('o salvar confere o valor como o banco', () => {
    expect(validarValor('situacao', 'fechado')).toBe('fechado');
    expect(validarValor('situacao', null)).toBeNull();
    expect(validarValor('contato_tipo', '')).toBeNull();
    expect(() => validarValor('situacao', 'verde')).toThrow('Valor inválido.');
    expect(() => validarValor('contato_tipo', 'email')).toThrow('Valor inválido.');
    expect(validarValor('observacao', '  oi  ')).toBe('oi');
    expect(() => validarValor('observacao', 'x'.repeat(2001))).toThrow('Valor inválido.');
    expect(() => validarValor('ligar_em', 'amanhã')).toThrow('Valor inválido.');
  });
});

describe('a demonstração', () => {
  const MATHEUS = EQUIPE.find((a) => a.id === 'matheus')!.uid;
  it('o Matheus tem a planilha cheia: do dia e para resolver, com cada cor', async () => {
    const f = fontePlanilhaLocal({ atrasoMs: 0 });
    const info = await f.info();
    const linhas = await f.listar(info.dia, MATHEUS);
    expect(linhas.every((l) => l.atendenteId === MATHEUS)).toBe(true);
    const resolver = linhas.filter((l) => l.secao === 'resolver');
    expect(linhas.filter((l) => l.secao === 'dia').length).toBe(10);
    /* 4 que a Iris passou nos dias anteriores + 6 que vieram da Fila antiga (dono 28/11), sem passagem da Iris */
    expect(resolver.filter((l) => l.origem === 'iris').length).toBe(4);
    const daFila = resolver.filter((l) => l.origem === 'fila');
    expect(daFila.length).toBe(6);
    expect(daFila.every((l) => l.passouEm === null && !!l.categoria)).toBe(true);
    expect(daFila.map((l) => textoParaResolver(l)).every((t) => t.startsWith('Veio da Fila · '))).toBe(true);
    /* a senha do INSS (só a presença) e a última mensagem de cada cliente */
    expect(linhas.some((l) => l.senha)).toBe(true);
    expect(linhas.every((l) => !!l.ultimaMsgEm)).toBe(true);
    expect(resolver.every((l) => !!l.ordemEm)).toBe(true);
    for (const s of SITUACOES) expect(linhas.some((l) => l.situacao === s.slug)).toBe(true);
    expect(linhas.some((l) => l.observacao) && linhas.some((l) => !l.observacao)).toBe(true);
    expect(resolver.every((l) => l.primeiroDia < info.dia && l.diasUteis >= 1 && l.diasUteis <= 3)).toBe(true);
    /* a que fechou num dia anterior não volta para resolver */
    expect(linhas.some((l) => l.contatoId === 'x06')).toBe(false);
    /* e aparece no dia dela */
    expect((await f.listar(info.anterior, MATHEUS)).some((l) => l.contatoId === 'x06' && l.secao === 'dia')).toBe(true);
    /* o administrador (sem filtro) recebe a equipe toda e o cliente sem dono ("Sem atendente"); cada atendente tem as
       suas 6 da Fila, menos uma que ficou com 5 (a outra ficou sem dono) — o Matheus continua com as 6 */
    const todas = await f.listar(info.dia, null);
    expect(new Set(todas.map((l) => l.atendenteId)).size).toBe(EQUIPE.length + 1);
    const semDono = todas.filter((l) => l.atendenteId === '');
    expect(semDono.map((l) => [l.atendente, l.origem])).toEqual([['Sem atendente', 'fila']]);
    const porAtendente = EQUIPE.map((a) => todas.filter((l) => l.atendenteId === a.uid && l.origem === 'fila').length);
    expect(porAtendente.reduce((s, n) => s + n, 0)).toBe(EQUIPE.length * 6 - 1);
    expect(porAtendente.every((n) => n === 5 || n === 6)).toBe(true);
    expect(porAtendente[EQUIPE.findIndex((a) => a.uid === MATHEUS)]).toBe(6);
    /* a atendente nunca recebe o cliente sem dono */
    for (const a of EQUIPE) expect((await f.listar(info.dia, a.uid)).some((l) => l.atendenteId === '')).toBe(false);
  });
  it('o Kanban decidiu hoje e a planilha pintou sozinha (dono 08/12: "Ficou não elegível, fica vermelho e o motivo. Fechou, fica verde")', () => {
    const agora = emBrasilia('2026-12-02T16:30:00').getTime();
    const linhas = listarLinhas(linhasDeExemplo(agora), diaDaPlanilha(agora), MATHEUS);
    const de = (id: string) => linhas.find((l) => l.contatoId === id);
    /* de dois dias atrás, marcado Não elegível hoje: continua na planilha, em "Para resolver", vermelho e com o motivo */
    expect(de('x05')).toMatchObject({ secao: 'resolver', situacao: 'nao_deu', motivo: 'Não elegível — Cliente sem interesse', observacao: null });
    /* do dia: vermelho, o motivo e a observação da equipe embaixo */
    expect(de('c03')).toMatchObject({
      secao: 'dia', situacao: 'nao_deu', motivo: 'Não elegível — Já tem muitos processos', observacao: 'Pediu para ligar de manhã.',
    });
    /* fechou hoje: verde, sem motivo */
    expect(de('x03')).toMatchObject({ secao: 'resolver', situacao: 'fechado', motivo: null });
    /* o resto da planilha não tem motivo */
    expect(linhas.filter((l) => l.motivo).map((l) => l.contatoId).sort()).toEqual(['c03', 'x05']);
    /* na planilha do dia seguinte, os resolvidos hoje saem de "Para resolver" (como os que a equipe pinta à mão) */
    const seguinte = listarLinhas(linhasDeExemplo(agora), passoDiaUtil(diaDaPlanilha(agora), 1), MATHEUS);
    expect(seguinte.some((l) => ['x05', 'x03', 'c03'].includes(l.contatoId))).toBe(false);
  });
  it('a lista única da demonstração: quem de "Para resolver" mandou mensagem há pouco fica no alto (dono 02/12)', () => {
    /* quarta 02/12 16:30: a Lurdes (Para resolver desde ontem) escreveu às 16:21 e a Terezinha (do dia) às 16:04 */
    const agora = emBrasilia('2026-12-02T16:30:00').getTime();
    const linhas = listarLinhas(linhasDeExemplo(agora), diaDaPlanilha(agora), MATHEUS);
    const ordem = ordenarLinhas(linhas);
    expect(ordem.slice(0, 2).map((l) => [l.cliente, l.secao])).toEqual([['Lurdes Machado', 'resolver'], ['Terezinha de Jesus Prado', 'dia']]);
    expect(diaHora(ordem[0].ultimaMsgEm)).toBe('02/12 16:21');
    /* dono 04/12: a marca "Cliente esperando" — as duas do alto mandaram a última mensagem; o f10 (mais embaixo) já teve
       resposta */
    expect(ordem.filter((l) => l.clienteEsperando).map((l) => l.contatoId).sort()).toEqual(['c05', 'c09', 'x04']);
    expect(ordem.slice(0, 2).every((l) => l.clienteEsperando)).toBe(true);
    expect(ordem.find((l) => l.contatoId === 'f10')?.clienteEsperando).toBe(false);
    /* as três partes na mesma lista */
    expect(new Set(ordem.map((l) => l.secao))).toEqual(new Set(['dia', 'resolver', 'remarketing']));
    /* e a hora mais recente nunca sobe na descida da lista */
    const horas = ordem.map((l) => horaMaisRecente(l));
    expect(horas.every((h, i) => i === 0 || h <= horas[i - 1])).toBe(true);
  });
  it('salvar muda a linha, confere o valor e marca a solução (a resolvida hoje continua à vista)', async () => {
    const f = fontePlanilhaLocal({ atrasoMs: 0 });
    const info = await f.info();
    const antes = await f.listar(info.dia, MATHEUS);
    const semCor = antes.find((l) => l.secao === 'dia' && !l.situacao)!;
    const r = await f.salvar(semCor.id, 'situacao', 'fechado');
    expect(r.resolvidoEm).not.toBeNull();
    const depois = (await f.listar(info.dia, MATHEUS)).find((l) => l.id === semCor.id)!;
    expect([depois.situacao, depois.resolvidoEm, depois.atualizadoEm]).toEqual(['fechado', r.resolvidoEm, r.atualizadoEm]);
    expect((await f.salvar(semCor.id, 'situacao', 'pendente')).resolvidoEm).toBeNull();
    const pendente = antes.find((l) => l.secao === 'resolver')!;
    await f.salvar(pendente.id, 'situacao', 'fechado');
    expect((await f.listar(info.dia, MATHEUS)).some((l) => l.id === pendente.id && l.secao === 'resolver' && l.situacao === 'fechado')).toBe(true);
    await expect(f.salvar(semCor.id, 'situacao', 'roxo')).rejects.toThrow('Valor inválido.');
    await expect(f.salvar('nao-existe', 'observacao', 'oi')).rejects.toThrow('Linha não encontrada.');
  });
  it('cada linha tem o card do Kanban: as de card fechado sem cor (uma da Iris, uma da Fila) não aparecem em "Para resolver"', () => {
    const agora = Date.now();
    const ex = linhasDeExemplo(agora);
    const fechados = ex.filter((l) => !l.cardAberto && !l.situacao);
    expect(fechados.map((l) => [l.contatoId, l.origem])).toEqual([['c30', 'iris'], ['f31', 'fila']]);
    expect(fechados.every((l) => !l.senha)).toBe(true);
    const hoje = diaDaPlanilha(agora);
    const vistas = listarLinhas(ex, hoje, null);
    for (const l of fechados) expect(vistas.some((x) => x.id === l.id)).toBe(false);
    /* dono 08/12: o card que fechou ou ficou Não elegível hoje pintou a linha — ela continua à vista, com a cor */
    const pintadas = ex.filter((l) => !l.cardAberto && l.situacao);
    expect(pintadas.map((l) => [l.contatoId, l.situacao]).sort()).toEqual([['c03', 'nao_deu'], ['x03', 'fechado'], ['x05', 'nao_deu']]);
    for (const l of pintadas) expect(vistas.find((x) => x.id === l.id)?.situacao).toBe(l.situacao);
    /* a da Iris continua no dia dela, em "Do dia" */
    const daIris = fechados[0];
    expect(listarLinhas(ex, daIris.dia, null).find((x) => x.id === daIris.id)?.secao).toBe('dia');
    /* as abertas de dias anteriores com o card aberto estão todas em "Para resolver" */
    const abertas = ex.filter((l) => !l.remarketing && l.cardAberto && l.dia < hoje && (!l.situacao || l.situacao === 'pendente' || l.situacao === 'falta_assinar'));
    expect(abertas.length).toBeGreaterThan(30);
    for (const l of abertas) expect(vistas.find((x) => x.id === l.id)?.secao).toBe('resolver');
  });
});

describe('a aba na tela', () => {
  const info: InfoDia = {
    dia: '2026-11-30', hoje: '2026-11-30', anterior: '2026-11-27', seguinte: '2026-12-01',
    ini: '2026-11-27T21:00:00.000Z', fim: '2026-11-30T21:00:00.000Z',
  };
  const linhas: LinhaPlanilha[] = [
    linhaDaRpc(rpc({ id: 'a', ultima_msg_em: '2026-11-30T17:05:00Z' })),
    linhaDaRpc(rpc({ id: 'b', cliente: 'José Ribamar Costa', situacao: null, observacao: null, contato_tipo: null })),
    linhaDaRpc(rpc({ id: 'c', cliente: 'Iracema Gomes', situacao: 'nao_deu', observacao: null, senha: true })),
    linhaDaRpc(rpc({ id: 'd', secao: 'resolver', dia: '2026-11-26', primeiro_dia: '2026-11-26', dias_uteis: 2, situacao: 'falta_assinar' })),
  ];
  const fonte: FontePlanilha = {
    modo: 'demo', info: async () => info, listar: async () => linhas,
    salvar: async () => ({ atualizadoEm: new Date().toISOString(), resolvidoEm: null }),
  };
  const tela = (p: Partial<PropsPlanilha> = {}) => renderToString(
    createElement(MemoryRouter, null, createElement(PlanilhaClientes, { fonte, admin: false, euId: 'u1', inicial: { info, linhas }, ...p })),
  );

  it('as colunas, as quatro cores, o "Para resolver" e nenhum emoji', () => {
    const html = tela();
    for (const t of ['Cliente', 'Última mensagem', 'Telefone', 'Horário agendado', 'Mensagem ou ligação', 'Situação', 'Observações', 'Conversa']) {
      expect(html).toContain(`>${t}</th>`);
    }
    expect(html).not.toContain('>Abrir</th>');
    expect(html).not.toContain('>CPF</th>');
    /* a hora em que a Iris passou fica embaixo do nome (sem coluna própria), no horário de Brasília; a dica tem a linha
       inteira e a passagem */
    expect(html).not.toContain('>Iris passou</th>');
    expect(html).toContain('Passou 30/11 10:20 · Prioridade');
    /* em "Do dia" a dica é a passagem inteira (sem repetir a linha pequena) */
    expect(html).toContain('title="A Iris passou 30/11 10:20 · Prioridade"');
    expect(html).toContain('aria-label="Resumo da planilha"');
    /* a última mensagem do cliente, no horário de Brasília (sem nenhuma: o traço) */
    expect(html).toContain('<td class="pcl-num">30/11 14:05</td>');
    expect(html).toContain('<td class="pcl-num">—</td>');
    /* a raiz não é .fp (a página pública do formulário pinta .fp) */
    expect(html).toContain('<section class="pcl"');
    expect(html).not.toContain('class="fp"');
    for (const s of ['Pendente', 'Só falta assinar', 'Fechado', 'Não deu para fechar']) expect(html).toContain(s);
    expect(html).toContain('Planilha de clientes');
    expect(html).toContain('Segunda, 30/11');
    expect(html).toContain('Da sexta, 27/11 às 18h até segunda, 30/11 às 18h');
    /* dono 02/12: uma lista só — a contagem de cada parte no topo e a marca em cada linha (as do dia e a de resolver juntas) */
    expect(html).not.toContain('Parte da planilha');
    expect(html).toMatch(/data-parte="dia"><i aria-hidden="true"><\/i>Do dia<b>3<\/b>/);
    expect(html).toMatch(/data-parte="resolver"><i aria-hidden="true"><\/i>Para resolver<b>1<\/b>/);
    expect(html).toMatch(/data-parte="remarketing"><i aria-hidden="true"><\/i>Remarketing<b>0<\/b>/);
    expect(html.match(/class="pcl-parte" data-parte="dia">Do dia</g)?.length).toBe(3);
    expect(html.match(/class="pcl-parte" data-parte="resolver">Para resolver</g)?.length).toBe(1);
    expect(html).toContain('Desde 26/11 · 2 dias úteis');
    expect(html.match(/<tr data-id=/g)?.length).toBe(4);
    expect(html).toContain('Sem observação');
    expect(html).toContain('(51) 99999-8888');
    expect(html).toContain('href="/whatsapp?conversa=cv1"');
    /* dono 09/12: a marca da senha do INSS saiu da planilha (no lugar, a fase) */
    expect(html).not.toContain('>Senha do INSS<');
    /* com a situação marcada e sem observação, o campo pede */
    expect(html).toContain('placeholder="Falta a observação"');
    expect(html).toContain('placeholder="Escreva a observação"');
    /* quem não é administrador não escolhe a atendente nem vê a coluna */
    expect(html).not.toContain('>Atendente</th>');
    expect(html).not.toMatch(/\p{Extended_Pictographic}/u);
  });
  it('o administrador sem linhas próprias abre em "Todas", com a coluna Atendente', () => {
    const html = tela({ admin: true, euId: 'outra-pessoa' });
    expect(html).toContain('>Atendente</th>');
    expect(html).toContain('>Todas</option>');
    expect(html).toContain('>Juliana</option>');
  });
  it('o administrador: "Sem atendente" uma vez só na escolha, com o valor vazio (nunca null)', () => {
    const semDono = (id: string) => linhaDaRpc(rpc({ id, contato_id: `k-${id}`, atendente_id: null, atendente: null }));
    const html = tela({ admin: true, euId: 'outra-pessoa', inicial: { info, linhas: [...linhas, semDono('n1'), semDono('n2')] } });
    const escolha = /<select class="pcl-sel pcl-sel-quem"[^>]*>(.*?)<\/select>/s.exec(html)?.[1] ?? '';
    expect([...escolha.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1])).toEqual(['todas', 'u1', '']);
    expect(escolha).toContain('<option value="">Sem atendente</option>');
    expect(escolha).not.toContain('null');
    /* na coluna Atendente, as linhas sem dono dizem "Sem atendente" */
    expect(html.match(/title="Sem atendente">Sem atendente<\/span>/g)?.length).toBe(2);
  });
  it('vazia: a frase do dono (a atendente, na planilha aberta agora)', () => {
    const html = tela({ inicial: { info, linhas: [] } });
    expect(html).toContain('Nenhum cliente nesta planilha ainda.');
    expect(html).toContain('Quando a Iris passar um cliente para você, ele aparece aqui sozinho.');
    expect(html).not.toMatch(/\p{Extended_Pictographic}/u);
  });
  it('vazia: o administrador olhando todas lê a frase sem o "para você"', () => {
    const html = tela({ admin: true, euId: 'outra-pessoa', inicial: { info, linhas: [] } });
    expect(html).toContain('Nenhum cliente nesta planilha ainda.');
    expect(html).toContain('Quando a Iris passar um cliente, ele aparece aqui sozinho.');
    expect(html).not.toContain('para você');
  });
  it('só com gente de dias anteriores: a lista mostra (sem o "Nenhum cliente do dia" nem o atalho)', () => {
    const html = tela({ inicial: { info, linhas: [linhas[3]] } });
    expect(html).toContain('<tr data-id="d"');
    expect(html).toContain('class="pcl-parte" data-parte="resolver">Para resolver<');
    expect(html).not.toContain('Nenhum cliente');
    expect(html).not.toContain('class="fi-link"');
  });
  it('as frases da planilha vazia: o dia aberto agora ou um que passou, e quem olha', () => {
    expect(vazioDaPlanilha({ abertaAgora: true, paraVoce: true }))
      .toEqual({ titulo: 'Nenhum cliente nesta planilha ainda.', texto: 'Quando a Iris passar um cliente para você, ele aparece aqui sozinho.' });
    expect(vazioDaPlanilha({ abertaAgora: true, paraVoce: false }))
      .toEqual({ titulo: 'Nenhum cliente nesta planilha ainda.', texto: 'Quando a Iris passar um cliente, ele aparece aqui sozinho.' });
    /* num dia que passou: só o título */
    expect(vazioDaPlanilha({ abertaAgora: false, paraVoce: true })).toEqual({ titulo: 'Nenhum cliente nesta planilha.' });
    expect(vazioDaPlanilha({ abertaAgora: false, paraVoce: false })).toEqual({ titulo: 'Nenhum cliente nesta planilha.' });
  });
  it('o aviso de erro da leitura não repete "Não deu para carregar a planilha"', () => {
    expect(avisoDeLeitura('Não deu para carregar a planilha agora.')).toBe('Não deu para carregar a planilha agora.');
    expect(avisoDeLeitura('Sem conexão com o servidor agora. Tente de novo em instantes.'))
      .toBe('Não deu para carregar a planilha: Sem conexão com o servidor agora. Tente de novo em instantes.');
    expect(avisoDeLeitura('Sem acesso à planilha.')).toBe('Não deu para carregar a planilha: Sem acesso à planilha.');
  });
  it('acima de 999, as contagens com o ponto do milhar (as partes, o resumo e o "Mostrando")', () => {
    expect(contagem(999)).toBe('999');
    expect(contagem(2700)).toBe('2.700');
    const muitas = Array.from({ length: 1200 }, (_, i) => linhaDaRpc(rpc({ id: `m${i}`, contato_id: `c${i}`, situacao: null, observacao: null })));
    const html = tela({ inicial: { info, linhas: muitas } }).replace(/<!-- -->/g, '');
    expect(html).toMatch(/Do dia<b>1\.200<\/b>/);
    expect(html).toMatch(/Sem cor<b>1\.200<\/b>/);
    expect(html).toContain('Mostrando 150 de 1.200');
  });
  it('desenha de 150 em 150; os números do topo contam a lista inteira', () => {
    const muitas = Array.from({ length: 200 }, (_, i) => linhaDaRpc(rpc({ id: `m${i}`, contato_id: `c${i}`, situacao: null, observacao: null })));
    const html = tela({ inicial: { info, linhas: muitas } }).replace(/<!-- -->/g, '');
    expect(html.match(/<tr data-id=/g)?.length).toBe(150);
    expect(html).toContain('Mostrando 150 de 200');
    expect(html).toContain('Mostrar mais 50');
    expect(html).toMatch(/Do dia<b>200<\/b>/);
    expect(html).toMatch(/Sem cor<b>200<\/b>/);
    expect(html).toContain('placeholder="Buscar cliente"');
  });
  it('a página da rota: o título "Planilha de clientes", sem a aba nem o nome da Fila', () => {
    const html = renderToString(createElement(MemoryRouter, null,
      createElement(PaginaPlanilha, { fonte, admin: false, euId: 'u1', inicial: { info, linhas } })));
    expect(html).toContain('<h1>Planilha de clientes</h1>');
    expect(html).toContain('Uma linha por cliente. O que você preenche salva na hora.');
    expect(html).not.toContain('que a Iris passou');
    expect(html).not.toContain('>Fila</button>');
    expect(html).not.toContain('Fila da Iris');
    /* a planilha não repete o título ao lado do dia */
    expect(html.match(/Planilha de clientes</g)?.length).toBe(1);
    expect(html).toMatch(/Do dia<b>3<\/b>/);
    expect(html).toContain('placeholder="Buscar cliente"');
    expect(html).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe('a ligação que o cliente marcou (dono 17/12: "deixe um ícone aqui, mostrando que o cliente marcou ligação")', () => {
  const as = (h: string) => emBrasilia(h).toISOString(), agora = emBrasilia('2026-12-17T13:00:00').getTime();
  it('o texto: hoje, amanhã, outro dia e a atrasada', () => {
    expect(textoLigacao(null, agora)).toBeNull();
    expect(textoLigacao(as('2026-12-17T14:00:00'), agora)).toEqual({ texto: 'Hoje 14:00', atrasada: false });
    expect(textoLigacao(as('2026-12-17T12:55:00'), agora)).toEqual({ texto: 'Hoje 12:55', atrasada: false });
    expect(textoLigacao(as('2026-12-17T09:20:00'), agora)).toEqual({ texto: 'Atrasada 09:20', atrasada: true });
    expect(textoLigacao(as('2026-12-16T09:20:00'), agora)).toEqual({ texto: 'Atrasada 16/12', atrasada: true });
    expect(textoLigacao(as('2026-12-18T09:20:00'), agora)).toEqual({ texto: 'Amanhã 09:20', atrasada: false });
    expect(textoLigacao(as('2026-12-21T11:00:00'), agora)).toEqual({ texto: '21/12 11:00', atrasada: false });
  });
  it('a linha mostra o telefone e a hora no lugar do "Agendar"; com outra pessoa, o nome de quem liga', () => {
    const info = infoLocal(null, emBrasilia('2026-11-30T15:00:00'));
    const daqui = new Date(Date.now() + 3_600_000).toISOString();
    const tela = (p: Partial<LinhaPlanilha>) => {
      const linhas = [{ ...linhaDaRpc(rpc()), ...p }];
      const fonte: FontePlanilha = { modo: 'demo', info: async () => info, listar: async () => linhas, salvar: async () => ({ atualizadoEm: '', resolvidoEm: null }) };
      return renderToString(createElement(MemoryRouter, null, createElement(PlanilhaClientes, { fonte, admin: false, euId: 'u1', inicial: { info, linhas } })));
    };
    expect(tela({})).not.toContain('pcl-lig'); expect(tela({})).toContain('Agendar');
    const minha = tela({ ligacaoEm: daqui, ligacaoQuem: 'Juliana', ligacaoMinha: true });
    expect(minha).toContain('pcl-lig-hora'); expect(minha).toContain('<span class="pcl-lig-quem">Ligação</span>'); /* dono 21/12: sempre a legenda */ expect(minha).not.toContain('>Agendar<');
    expect(tela({ ligacaoEm: daqui, ligacaoQuem: 'Isadora', ligacaoMinha: false })).toContain('Isadora liga');
    /* o horário que a equipe já tinha posto continua na linha */
    expect(tela({ ligacaoEm: daqui, ligacaoQuem: 'Juliana', ligarEm: '2026-11-30T17:00:00+00:00' })).toContain('30/11 14:00');
  });
});

describe('o Remarketing (dono 30/11: "uma aba de remarket… não precisa ser do dia… separada dos clientes do dia")', () => {
  it('o banco manda a parte "remarketing" e a tela guarda; a linha pequena diz "Recuperado" (ou "Assumido")', () => {
    const r = linhaDaRpc(rpc({ secao: 'remarketing', passou_em: '2026-11-30T13:20:00Z', fonte: 'terminou' }));
    expect(r.secao).toBe('remarketing');
    expect(linhaDaRpc(rpc({ secao: 'outra coisa' })).secao).toBe('dia');
    expect(rotuloDaPassagem('terminou', 'remarketing')).toBe('Recuperado');
    expect(rotuloDaPassagem('assumiu', 'remarketing')).toBe('Assumido');
    expect(rotuloDaPassagem('terminou', 'dia')).toBe('Passou');
    expect(dicaDaIris(r)).toBe('O Henrique recuperou 30/11 10:20 · Prioridade');
    expect(dicaDaIris({ ...r, fonte: 'assumiu' })).toBe('A equipe assumiu 30/11 10:20 · Prioridade');
  });
  it('sem prazo de dia: fica enquanto aberto com o card aberto; o resolvido fica só no dia em que resolveu', () => {
    const base: LinhaDemo = {
      ...linhaDaRpc(rpc({ id: 'r', secao: 'remarketing', dia: '2026-11-27', primeiro_dia: '2026-11-27', situacao: null, observacao: null })),
      cardAberto: true, remarketing: true,
    };
    const parte = (x: Partial<LinhaDemo>, dia = '2026-11-30') => listarLinhas([{ ...base, ...x }], dia, null).map((l) => l.secao);
    expect(parte({}, '2026-11-27')).toEqual(['remarketing']);
    expect(parte({})).toEqual(['remarketing']);
    expect(parte({}, '2026-12-21')).toEqual(['remarketing']);
    expect(parte({ situacao: 'falta_assinar' })).toEqual(['remarketing']);
    expect(parte({ cardAberto: false })).toEqual([]);
    expect(parte({ cardAberto: false }, '2026-11-27')).toEqual(['remarketing']);
    expect(parte({ situacao: 'fechado', resolvidoEm: '2026-11-30T12:00:00Z' })).toEqual(['remarketing']);
    expect(parte({ situacao: 'fechado', resolvidoEm: '2026-11-26T12:00:00Z' })).toEqual([]);
    expect(parte({}, '2026-11-26')).toEqual([]);
    /* nunca em "Do dia" nem em "Para resolver"; e a tela não recebe a marca */
    const [l] = listarLinhas([base], '2026-11-30', null);
    expect('remarketing' in l).toBe(false);
  });
  it('a demonstração tem quem o Henrique recuperou, à parte do Do dia, e o mais novo primeiro', () => {
    const agora = Date.now();
    const hoje = diaDaPlanilha(agora);
    const vistas = listarLinhas(linhasDeExemplo(agora), hoje, null);
    const rmk = vistas.filter((l) => l.secao === 'remarketing');
    expect(rmk.length).toBe(7);
    expect(rmk.some((l) => l.cliente === 'Zilda Pires')).toBe(false);
    expect(vistas.filter((l) => l.secao === 'dia').some((l) => l.contatoId.startsWith('r'))).toBe(false);
    const ordem = ordenarLinhas(rmk.filter((l) => l.atendente === 'Matheus')).map((l) => l.cliente);
    expect(ordem[ordem.length - 1]).toBe('Nilza Brandão');
  });
  it('a tela mostra o Remarketing na mesma lista, com a marca e a contagem (dono 02/12)', () => {
    const info: InfoDia = {
      dia: '2026-11-30', hoje: '2026-11-30', anterior: '2026-11-27', seguinte: '2026-12-01',
      ini: '2026-11-27T21:00:00.000Z', fim: '2026-11-30T21:00:00.000Z',
    };
    const linhas = [linhaDaRpc(rpc({ id: 'a' })), linhaDaRpc(rpc({ id: 'b', secao: 'remarketing', cliente: 'Orlando Fagundes', fonte: 'terminou' }))];
    const fonte: FontePlanilha = {
      modo: 'demo', info: async () => info, listar: async () => linhas,
      salvar: async () => ({ atualizadoEm: new Date().toISOString(), resolvidoEm: null }),
    };
    const html = renderToString(createElement(MemoryRouter, null,
      createElement(PlanilhaClientes, { fonte, admin: false, euId: 'u1', inicial: { info, linhas } }))).replace(/<!-- -->/g, '');
    expect(html).toMatch(/Do dia<b>1<\/b>/);
    expect(html).toMatch(/Remarketing<b>1<\/b>/);
    expect(html).toContain('Orlando Fagundes');
    expect(html).toContain('class="pcl-parte" data-parte="remarketing">Remarketing<');
  });
});
