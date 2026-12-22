/* O QUE A ALLANA VAI FALAR AO SER REATIVADA (dono 22/12: "eu tenho que saber o que ela vai falar").
   Regra fixa, sem IA: a pessoa vê o texto, muda se quiser e o cliente recebe exatamente aquilo. */
import type { WaMessage } from '@/data/whatsappDemo';

type Msg = Pick<WaMessage, 'dir' | 'text' | 'transcricao' | 'agenteIa' | 'nota' | 'tipo' | 'status'>;
const conta = (m: Msg) => !m.nota && m.tipo !== 'nota_interna' && m.tipo !== 'sistema' && m.status !== 'falhou';
const fala = (m: Msg) => (m.text || m.transcricao || '').replace(/\s+/g, ' ').trim();

/** o cliente foi o último a falar: a mensagem dele ainda não teve resposta */
export function clienteEsperando(msgs: Msg[]): { esperando: boolean; texto: string } {
  const u = msgs.filter(conta).slice(-1)[0];
  if (!u || u.dir !== 'in') return { esperando: false, texto: '' };
  return { esperando: true, texto: fala(u) };
}

/** a última pergunta da Allana, só se o cliente não escreveu nada depois dela */
export function perguntaEmAberto(msgs: Msg[]): string {
  const m = msgs.filter(conta);
  for (let i = m.length - 1; i >= 0 && m[i].dir === 'out'; i--) {
    if (m[i].agenteIa !== 'lana') continue;
    const p = (fala(m[i]).match(/[^.!?]*\?/g) ?? []).slice(-1)[0]?.trim() ?? '';
    if (p.length >= 8 && p.length <= 220) return p;
  }
  return '';
}

export function primeiroNomeCliente(nome: string | null | undefined): string {
  const p = (nome ?? '').trim().split(/\s+/)[0] ?? '';
  if (!/^\p{L}{2,}$/u.test(p) || /^(cliente|contato|identidade|sem)$/i.test(p)) return '';
  return p[0].toLocaleUpperCase('pt-BR') + p.slice(1).toLocaleLowerCase('pt-BR');
}

export function textoDaReativacao(nome: string | null | undefined, msgs: Msg[]): string {
  const n = primeiroNomeCliente(nome);
  const jaFalou = msgs.some((m) => m.agenteIa === 'lana' && !m.nota);
  const abre = `Oi${n ? `, ${n}` : ''}! ${jaFalou ? 'Sou eu, a Allana. Voltei para continuar o seu atendimento.' : 'Aqui é a Allana. Vou continuar o seu atendimento por aqui.'}`;
  const p = perguntaEmAberto(msgs);
  return p ? `${abre} Só faltou você me responder: ${p}` : abre;
}
