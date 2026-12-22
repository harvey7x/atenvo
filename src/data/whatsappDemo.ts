export interface WaMessage {
  dir: 'in' | 'out';
  text?: string;
  time: string;
  pdf?: { name: string; meta: string };
  /** #7 mensagem enviada pelo celular (origem === 'telefone'). */
  viaTelefone?: boolean;
  /** status de entrega da Evolution (pendente/enviada/entregue/lida/falhou). */
  status?: string;
  /** id real da mensagem (para retry sem duplicar e ação "Ver erro"). */
  id?: string;
  /** id de cliente da bolha otimista (sem linha no banco ainda) — p/ reconciliar/timeout sem id real. */
  cid?: string;
  /** id REAL da linha no banco, gravado na bolha otimista quando o envio confirma —
   *  a reconciliação mata a bolha assim que o histórico do servidor contém este id. */
  idReal?: string;
  /** URL local (objectURL) da mídia recém-anexada — a bolha otimista renderiza daqui
   *  enquanto o upload/envio acontece, sem esperar URL assinada do bucket. */
  localUrl?: string;
  /** mídia recebida mas ainda não baixada (download falhou) — UI mostra "indisponível" + recarregar. */
  midiaPendente?: boolean;
  /** motivo sanitizado da falha (quando status = falhou). */
  erro?: string;
  /** tipo da mensagem: texto | imagem | audio | video | documento. */
  tipo?: string;
  /** cartão de contato compartilhado (metadados.contato) — o v2 desenha o cartão. */
  contato?: { nome: string; telefone: string } | null;
  /** caminho do anexo no bucket privado (mídia); a URL assinada é gerada sob demanda. */
  anexoPath?: string;
  /** URL PÚBLICA da mídia quando ela não tem anexo no bucket privado — imagens e vídeos do fluxo
   *  do robô (metadados.media_url, bucket público bot-midia). A bolha usa só quando não há anexoPath. */
  midiaUrl?: string;
  /** metadados de mídia para renderização. */
  mime?: string;
  tamanho?: number | null;
  nome?: string;
  /** data da mensagem (AAAA-MM-DD) — usada no nome sugerido do arquivo baixado. */
  dataISO?: string;
  /** ISO COMPLETO (não fatiado) da mensagem — base do separador de dia no fuso de SP. */
  tsISO?: string;
  /** id externo (WhatsApp) — necessário para citar esta mensagem numa resposta (quoted). */
  idExterno?: string;
  /** id local da mensagem que ESTA respondeu (link de resposta). */
  respondidaAId?: string;
  /** v2 (aditivo): mensagem do bot de atendimento (origem 'bot') — selo "◈ Matheo". */
  origemBot?: boolean;
  /** 28/11: qual IA falou (Iris, Henrique, Helena) — metadados.agente gravado pelo ia-sdr; sem ele o selo é o de sempre */
  agenteIa?: 'iris' | 'henrique' | 'helena' | 'lana';
  /** v2 (aditivo): transcrição do áudio quando o backend gravar metadados.transcricao. */
  transcricao?: string;
  /** reações (26/11): a nossa (metadados.minha_reacao) e a do cliente (metadados.reacao_cliente) */
  minhaReacao?: string | null;
  reacaoCliente?: string | null;
  /** o que é este arquivo, segundo a IA da empresa (metadados.doc_*, 25/11): RG, comprovante, extrato… */
  doc?: import('./documentosIa').DocIa | null;
  /** prévia da mensagem citada, para renderizar a mini-caixa dentro da bolha. */
  quoted?: { remetente?: string; tipo?: string; texto?: string };
  /** NOTA INTERNA (tipo 'nota_interna', migration 99): só a equipe vê, nunca vai ao cliente. `automatica` = gravada
   *  pelo próprio sistema (ligação registrada, pedido do gestor), sem autor. */
  nota?: { autorNome?: string; mencoesNomes: string[]; automatica: boolean };
}

/** #6 último canal/número usado para falar com a conversa. */
export interface WaUltimoCanal {
  canalId: string | null;
  alias: string | null;
  numero: string | null;
  provider: string | null;
  em: string | null;
}

export interface WaContact {
  id: string;
  name: string;
  phone: string;
  chip: string;
  time: string;
  unread: number;
  /** derivados (modo real) para destaque/ordenação de "aguardando resposta". */
  aberta?: boolean;
  aguardando?: boolean;
  aguardandoDesde?: string | null;
  lastAtMs?: number;
  tabs: string[];
  status: string;
  /** id/cor do status configurável (conversa_status_def). */
  statusId?: string | null;
  statusCor?: string | null;
  /** canal (id) da conversa, usado como padrão em "Responder por". */
  canalId?: string | null;
  /** Caso D: conversa sem número de resposta confirmado (origem LID, sem identidade PN). */
  semDestino?: boolean;
  /** O WhatsApp escondeu o telefone (só @lid): dá para responder, mas não aparece o número. */
  numeroOculto?: boolean;
  /** SLA (S4.2): conversa marcada como "precisa de atendimento humano". */
  precisaHumano?: boolean;
  /** Por que a IA pediu humano (conversas.precisa_humano_motivo — slug) e quando (…_em, ISO):
   *  alimentam o evento de handoff no fio da conversa aberta. */
  precisaHumanoMotivo?: string | null;
  precisaHumanoEm?: string | null;
  /** IA/bot atendendo esta conversa AGORA (ia_sessoes.status='ativa' && !desativado_manual) —
   *  MESMA fórmula do botão do cabeçalho. Chega pela lista via fetch paralelo (padrão etapasPorContato). */
  iaAtiva?: boolean;
  /** 12/11 (trava do envio): a Iris/IA atende AGORA — iaAtiva E o número dela conectado com a IA ligada
   *  (regra do banco ia_atendendo_agora). É o que trava a caixa de escrever e marca "Iris atendendo". */
  iaAtendendo?: boolean;
  /** o número da sessão é da Iris (iris_config.ativo) — o selo diz "Iris"; senão, "IA". */
  iaIris?: boolean;
  /** 28/11: qual IA cuida da conversa (ia_sessoes.dados.agente) — 'henrique' = remarketing (mora na aba Remarketing,
   *  fora do WhatsApp), 'helena' = pós-venda; vazio = a Iris. */
  iaAgente?: string | null;
  /** status BRUTO da sessão de IA: 'ativa' | 'pausada' | 'handoff' | 'concluida' | 'encerrada' (undefined/null = sem sessão). */
  iaStatus?: string | null;
  /** DEMO da barra de IA: etapa atual do fluxo (real vem do RPC ia_conversa_estado, não da lista). */
  iaEtapa?: string | null;
  /** DEMO da barra de IA: motivo (slug) pelo qual a IA pediu humano — espelha dados->>'aguardando_humano'. */
  iaAguardando?: string | null;
  /** Inbox Etapa A: estado de arquivamento/fixação/silêncio da conversa. */
  arquivada?: boolean;
  fixada?: boolean;
  /** 26/11: fixada só na lista de quem fixou (Reviza, recurso crm-extra) */
  fixadaMinha?: boolean;
  silenciada?: boolean;
  /** id do contato (para abrir em Contatos e editar). */
  contatoId?: string | null;
  /** conversas.criado_em (ISO) — higiene: separa conversa NOVA (bloqueia já) de ANTIGA (adaptação). */
  criadaEm?: string | null;
  /** id do usuário responsável (contatos.responsavel_id). */
  respId?: string | null;
  /** id do atendente da CONVERSA (conversas.atendente_id) — 1ª preferência p/ a etiqueta. */
  atendenteId?: string | null;
  /** etapa/coluna atual do Kanban (oportunidade do contato) — etiqueta [CONTRATOS]. */
  etapa?: string | null;
  /** a coluna é a ENTRADA do funil (não conta como oportunidade avançada). */
  etapaEntrada?: boolean;
  /** resultado da coluna (ganho/perdido/neutro) — só para a cor da etiqueta. */
  etapaResultado?: 'ganho' | 'perdido' | 'neutro' | null;
  /** cor da COLUNA do Kanban — a etiqueta da lista/cabeçalho usa exatamente a mesma cor do quadro. */
  etapaCor?: string | null;
  /** status da oportunidade — ganho/perdido/cancelado vencem a etapa na etiqueta de SITUAÇÃO. */
  oppStatus?: 'em_andamento' | 'ganho' | 'perdido' | 'cancelado' | null;
  /** responsável da oportunidade (3ª preferência p/ a etiqueta de atendente). */
  oppRespId?: string | null;
  /** CANAL ATUAL do atendimento (conversas.canal_id -> nome_interno). Ex.: ANDRIUS, URA, LUIZA, RMKT. */
  canalAtual?: string | null;
  /** Conversa PRESA neste canal (conversas.canal_preso_id): entrada por outro número não rouba
   *  mais o atendimento. Hoje só o chip do Murillo prende. NULL = regra normal. */
  canalPresoId?: string | null;
  last: string;
  email: string;
  stage: string;
  resp: string;
  origin: string;
  tags: string[];
  lastInter: string;
  ultimoCanal?: WaUltimoCanal | null;
  notes: string;
  doc: { name: string; meta: string } | null;
  msgs: WaMessage[];
}

export interface WaScript { t: string; m: string; }

const IN = (text: string, time: string): WaMessage => ({ dir: 'in', text, time });
const OUT = (text: string, time: string): WaMessage => ({ dir: 'out', text, time });

export const WA_CONTACTS: WaContact[] = [
  {
    id: 'antonio', name: 'Antônio César', phone: '(11) 99555-1234', chip: 'Chip 1', time: '09:31', unread: 3,
    tabs: ['todos', 'meus', 'pendentes'], status: 'Em atendimento',
    last: 'Bom dia! Gostaria de entender melhor sobre a revisão do meu contrato.',
    email: 'antonio.cesar@email.com', stage: 'Em análise', resp: 'Henrique', origin: 'WhatsApp — Chip 1',
    tags: ['Revisão de contrato', 'Juros abusivos'], lastInter: 'Hoje, 09:31',
    notes: 'Cliente relata juros acima do mercado. Solicitou análise de contrato. Aguardar parecer da área jurídica.',
    doc: { name: 'Contrato_Emprestimo.pdf', meta: 'PDF · 1,2 MB · 09:23' },
    msgs: [
      IN('Bom dia! Gostaria de entender melhor sobre a revisão do meu contrato de empréstimo. Acredito que estou pagando juros abusivos.', '09:21'),
      OUT('Bom dia, Antônio! Claro, podemos analisar seu contrato e verificar se há juros abusivos. Pode me enviar o contrato em PDF?', '09:22'),
      { dir: 'in', pdf: { name: 'Contrato_Emprestimo.pdf', meta: 'PDF · 1,2 MB' }, time: '09:23' },
      IN('Aqui está o contrato. Fiz uma simulação em outro banco e as condições são bem melhores. Por isso acredito que os juros estão altos.', '09:24'),
      OUT('Recebido! Vamos analisar e retorno em breve com um parecer.', '09:24'),
    ],
  },
  {
    id: 'marina', name: 'Marina Lopes', phone: '(11) 99888-4455', chip: 'Chip 1', time: '09:15', unread: 2,
    iaAtiva: true, iaStatus: 'ativa', iaEtapa: 'extratos', iaAguardando: 'auxilio_extratos', precisaHumano: true, precisaHumanoMotivo: 'auxilio_extratos',
    tabs: ['todos', 'meus', 'pendentes'], status: 'Em atendimento',
    last: 'Enviei os documentos solicitados conforme combinado.',
    email: 'marina.lopes@email.com', stage: 'Em análise', resp: 'Henrique', origin: 'WhatsApp — Chip 1',
    tags: ['Documentação', 'Renegociação'], lastInter: 'Hoje, 09:15',
    notes: 'Documentos recebidos. Iniciar conferência e análise do contrato.',
    doc: { name: 'Documentos_Marina.pdf', meta: 'PDF · 2,1 MB · 09:12' },
    msgs: [
      IN('Bom dia! Enviei os documentos solicitados conforme combinado.', '09:10'),
      OUT('Perfeito, Marina! Recebi os documentos. Vou iniciar a conferência e a análise, e te retorno em seguida.', '09:15'),
    ],
  },
  {
    id: 'carlos', name: 'Carlos Eduardo', phone: '(11) 99333-6677', chip: 'Chip 2', time: '08:47', unread: 1,
    iaAtiva: true, iaStatus: 'ativa', iaEtapa: 'coleta_docs',
    tabs: ['todos', 'naoatrib', 'pendentes'], status: 'Pendente',
    last: 'Quais dados são necessários para iniciar a análise?',
    email: 'carlos.eduardo@email.com', stage: 'Novo lead', resp: 'Não atribuído', origin: 'WhatsApp — Chip 2',
    tags: ['Primeiro contato'], lastInter: 'Hoje, 08:47',
    notes: 'Lead novo. Aguardando atribuição de responsável.', doc: null,
    msgs: [IN('Olá! Quais dados são necessários para iniciar a análise?', '08:47')],
  },
  {
    id: 'juliana', name: 'Juliana M.', phone: '(11) 99222-1188', chip: 'Chip 3', time: 'Ontem', unread: 1,
    iaStatus: 'handoff', iaEtapa: 'extratos', iaAguardando: 'sem_acesso_govbr', precisaHumano: true, precisaHumanoMotivo: 'sem_acesso_govbr',
    tabs: ['todos', 'meus', 'pendentes'], status: 'Em atendimento',
    last: 'Preciso de uma atualização sobre meu processo.',
    email: 'juliana.m@email.com', stage: 'Em processo', resp: 'Henrique', origin: 'WhatsApp — Chip 3',
    tags: ['Acompanhamento'], lastInter: 'Ontem, 17:40',
    notes: 'Cliente solicitou atualização do andamento. Verificar status com o jurídico.', doc: null,
    msgs: [IN('Oi! Preciso de uma atualização sobre meu processo, por favor.', '17:40')],
  },
  {
    id: 'rafael', name: 'Rafael Souza', phone: '(11) 99111-2200', chip: 'Chip 2', time: 'Ontem', unread: 2,
    iaStatus: 'pausada',
    tabs: ['todos', 'naoatrib', 'pendentes'], status: 'Pendente',
    last: 'Ainda não entendi as opções, pode explicar?',
    email: 'rafael.souza@email.com', stage: 'Novo lead', resp: 'Não atribuído', origin: 'WhatsApp — Chip 2',
    tags: ['Dúvida'], lastInter: 'Ontem, 16:05',
    notes: 'Lead com dúvidas sobre as opções. Necessário retorno explicativo.', doc: null,
    msgs: [IN('Ainda não entendi as opções, pode explicar melhor como funciona?', '16:05')],
  },
];

export const WA_SCRIPTS: WaScript[] = [
  { t: 'Boas-vindas ao cliente', m: 'Olá {{nome_cliente}}, tudo bem? 👋 Sou {{seu_nome}} e será um prazer te ajudar a analisar seu contrato e identificar possíveis juros abusivos. Podemos começar?' },
  { t: 'Qualificação inicial', m: 'Para entender melhor o seu caso e verificar como podemos te ajudar, preciso de algumas informações rápidas.' },
  { t: 'Análise de contrato', m: 'Perfeito, {{nome_cliente}}. Vamos iniciar a análise do seu contrato para identificar possíveis juros abusivos e cobranças indevidas.' },
  { t: 'Juros abusivos identificados', m: 'Após a análise, identificamos indícios de juros abusivos no seu contrato, o que pode gerar devolução de valores.' },
  { t: 'Proposta de acordo', m: 'Com base na análise, podemos propor um acordo para reduzir o seu saldo devedor e quitar o contrato.' },
];

const PALETTE: Record<string, string> = {
  A: '#3f6f52', M: '#7a5a86', C: '#9a6b3d', J: '#5a6f9a', R: '#7a4d4d',
  P: '#5a8a86', H: '#3f6f52', B: '#6a5a3d', L: '#86577a', T: '#4d7a6a',
};

export function initials(name: string): string {
  const p = name.trim().split(/\s+/);
  return (((p[0] || '')[0] || '') + ((p[1] || '')[0] || '')).toUpperCase();
}
export function avatarColor(name: string): string {
  return PALETTE[initials(name)[0]] || '#5a6f9a';
}
