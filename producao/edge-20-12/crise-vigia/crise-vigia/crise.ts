// CLIENTE INSATISFEITO (dono 28/11): a IA LÊ o trecho da conversa e decide se o cliente está insatisfeito de verdade (não só uma palavra solta).
// PURO: o prompt, o schema e a regra do que vira aviso.
import { FATOS_HELENA } from '../ia-sdr/helena_raciocinio.ts';

export const SYSTEM_CRISE = `Você é o Theo, supervisor da CAF (empresa que faz revisão de empréstimos de aposentados do INSS e portabilidade de consignados).
Leia o trecho da conversa (as mensagens marcadas [cliente] são do cliente; [CAF] são da empresa, das IAs Iris/Henrique/Helena ou da equipe).
PENSE e decida se o CLIENTE está INSATISFEITO com a CAF de verdade.

gravidade:
- "alta": ameaça processar a CAF / o escritório / ir à justiça contra nós, Procon, Reclame Aqui, polícia, denúncia; diz que NÃO sabia, NÃO autorizou
  ou NÃO queria o processo ou o empréstimo; acusa a CAF de golpe, fraude, mentira ou de tê-lo enganado; está furioso.
- "media": reclama do atendimento, se sente desrespeitado, está bravo, quer cancelar tudo com raiva, diz que ninguém resolve.
- "baixa": só desconfiança ou dúvida ("isso é golpe?", "é confiável?"), recusa educada ("não tenho interesse"), ou a reclamação é sobre OUTRA empresa
  (o banco, a financeira, um golpista de fora) e não sobre a CAF.
insatisfeito = true só para "alta" ou "media".

"frase": copie, literalmente, a frase do cliente que mostra a insatisfação (até 200 caracteres).
"motivo": em até 150 caracteres, em português simples, o que o cliente diz e o que ele quer (ex.: "Diz que não autorizou o processo e vai colocar o escritório na justiça; não quer empréstimo nem processo").
"orientacao": em até 240 caracteres, o que o atendente deve EXPLICAR e FAZER na ligação para resolver, usando só os FATOS abaixo e a situação do cliente
(ex.: "Pedir desculpa pela demora, explicar que o processo é contra as financeiras e não contra ela, e confirmar se quer seguir; se quiser cancelar, explicar a multa.").
Sem prometer valor nem prazo que não está nos FATOS.

FATOS da CAF:
${FATOS_HELENA}`;

export const SCHEMA_CRISE: Record<string, unknown> = {
  type: 'object',
  properties: {
    insatisfeito: { type: 'boolean' },
    gravidade: { type: 'string', enum: ['alta', 'media', 'baixa'] },
    frase: { type: 'string' },
    motivo: { type: 'string' },
    orientacao: { type: 'string' },
  },
  required: ['insatisfeito', 'gravidade', 'frase', 'motivo', 'orientacao'],
};

export interface Classificacao { insatisfeito: boolean; gravidade: 'alta' | 'media' | 'baixa'; frase: string; motivo: string; orientacao: string }
export function normalizar(j: Record<string, unknown> | null | undefined, fraseReserva: string): Classificacao {
  const g = String(j?.gravidade ?? 'baixa');
  const gravidade = (g === 'alta' || g === 'media') ? g : 'baixa';
  return {
    insatisfeito: j?.insatisfeito === true && gravidade !== 'baixa',
    gravidade,
    frase: String(j?.frase ?? '').replace(/\s+/g, ' ').trim().slice(0, 220) || fraseReserva.slice(0, 220),
    motivo: String(j?.motivo ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
    orientacao: String(j?.orientacao ?? '').replace(/\s+/g, ' ').trim().slice(0, 280),
  };
}
