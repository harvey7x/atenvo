import { describe, expect, it } from 'vitest';
import { clienteEsperando, perguntaEmAberto, primeiroNomeCliente, textoDaReativacao } from './allanaReativar';

const lana = (text: string) => ({ dir: 'out' as const, text, agenteIa: 'lana' as const });
const eq = (text: string) => ({ dir: 'out' as const, text });
const cli = (text: string) => ({ dir: 'in' as const, text });
const nota = (text: string) => ({ dir: 'out' as const, text, tipo: 'nota_interna', nota: { mencoesNomes: [], automatica: true } });

describe('o que a Allana fala ao ser reativada', () => {
  it('repete a pergunta dela que ficou sem resposta', () => {
    expect(textoDaReativacao('MARIA SOUZA', [cli('oi'), lana('Certo. Você recebe aposentadoria ou pensão?')]))
      .toBe('Oi, Maria! Sou eu, a Allana. Voltei para continuar o seu atendimento. Só faltou você me responder: Você recebe aposentadoria ou pensão?');
  });
  it('a pergunta continua em aberto se só a equipe escreveu depois', () => {
    expect(perguntaEmAberto([lana('Qual é o seu banco?'), eq('Já te retorno'), nota('assumiu')])).toBe('Qual é o seu banco?');
  });
  it('não repete pergunta que o cliente já respondeu', () => {
    expect(textoDaReativacao('Ana', [lana('Qual é o seu banco?'), cli('Caixa')])).toBe('Oi, Ana! Sou eu, a Allana. Voltei para continuar o seu atendimento.');
  });
  it('se apresenta quando nunca falou com ele', () => {
    expect(textoDaReativacao('~ 🌹', [cli('oi')])).toBe('Oi! Aqui é a Allana. Vou continuar o seu atendimento por aqui.');
  });
  it('sabe quando o cliente está esperando, sem contar nota nem envio que falhou', () => {
    expect(clienteEsperando([lana('Oi'), cli('Quanto fica?'), nota('assumiu'), { ...eq('x'), status: 'falhou' }])).toEqual({ esperando: true, texto: 'Quanto fica?' });
    expect(clienteEsperando([cli('Quanto fica?'), eq('Fica 100')]).esperando).toBe(false);
  });
  it('nome estranho não entra na mensagem', () => {
    expect(primeiroNomeCliente('Identidade protegida')).toBe('');
    expect(primeiroNomeCliente('5551999')).toBe('');
    expect(primeiroNomeCliente('josé carlos')).toBe('José');
  });
});
