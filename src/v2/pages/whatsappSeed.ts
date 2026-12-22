import type { WaContact, WaMessage } from '@/data/whatsappDemo';

/* ------------------------------------------------------------------
   Seed do demo do WhatsApp v2 — cenário do mockup pg-wa enriquecido:
   urgências com cronômetro, não-lidas, bot "◈ Matheo", áudio com
   transcrição (.transc), documento, quoted, etapa do Kanban, opt-out
   (Cleusa, contato 'wa-cleusa-ct' em relacionamento_bloqueio demo).
   Nada aqui toca backend: WA_REAL=false ⇒ ações locais.
   ------------------------------------------------------------------ */

const IN = (text: string, time: string, extra?: Partial<WaMessage>): WaMessage => ({ dir: 'in', text, time, ...extra });
const OUT = (text: string, time: string, extra?: Partial<WaMessage>): WaMessage => ({ dir: 'out', text, time, status: 'lida', ...extra });

export function seedWa(): WaContact[] {
  const agora = Date.now();
  const min = 60_000;
  const iso = (t: number) => new Date(t).toISOString();
  const base: WaContact = {
    id: '', name: '', phone: '', chip: 'LUIZA', time: '', unread: 0, tabs: [], status: 'Em atendimento',
    last: '', email: '', stage: '', resp: '', origin: 'WhatsApp', tags: [], lastInter: '', notes: '', doc: null, msgs: [],
    canalAtual: 'LUIZA', contatoId: null, respId: null, aguardando: false,
  };
  return [
    {
      ...base,
      id: 'wa-maria', name: 'Maria Aparecida Souza', phone: '5551988124407', contatoId: 'wa-maria-ct',
      time: '14:38', unread: 2, lastAtMs: agora - 4 * min, aguardando: true, aguardandoDesde: iso(agora - 4 * min),
      etapa: 'Documentação', etapaCor: '#f59e0b', respId: 'u-mock', iaAtiva: true, iaStatus: 'ativa', iaEtapa: 'coleta_docs',
      last: 'Áudio · 0:34', lastInter: 'há 4 min', tags: ['Urgente'], notes: 'Prefere áudio. A filha ajuda com o celular — ligar depois das 18h.',
      msgs: [
        /* dias antes: documentos e links FICTÍCIOS — vitrine de "Mídia, documentos e links" no painel do cliente (25/11) */
        OUT('Para tirar o histórico de empréstimos, entre em https://meu.inss.gov.br e toque em "Extrato de Empréstimo". Se preferir, a gente te ajuda por ligação.', '10:12', { tsISO: iso(agora - 3 * 1440 * min), id: 'wm-a1', origemBot: true }),
        IN('', '10:40', { tsISO: iso(agora - 3 * 1440 * min + 28 * min), id: 'wm-a2', tipo: 'documento', nome: 'Historico_Emprestimos_INSS.pdf', mime: 'application/pdf', tamanho: 312_448, localUrl: '/demo-midia/extrato-emprestimos-ficticio.pdf' }),
        OUT('Perfeito, chegou certinho! Agora me manda o RG ou a CNH, frente e verso.', '10:41', { tsISO: iso(agora - 3 * 1440 * min + 29 * min), id: 'wm-a3', origemBot: true }),
        IN('', '09:05', { tsISO: iso(agora - 2 * 1440 * min), id: 'wm-a4', tipo: 'documento', nome: 'RG_frente_e_verso.pdf', mime: 'application/pdf', tamanho: 1_148_204, localUrl: '/demo-midia/rg-ficticio.pdf' }),
        IN('Minha filha disse que dá pra ver por aqui também: https://www.gov.br/inss', '09:07', { tsISO: iso(agora - 2 * 1440 * min + 2 * min), id: 'wm-a5' }),
        /* áudio SEM transcrição — vitrine do "Transcrever" (IA com a chave da própria empresa, 25/11); o texto inventado
           sai de TRANSCRICOES_DEMO em data/iaPropria.ts */
        IN('', '09:12', { tsISO: iso(agora - 2 * 1440 * min + 7 * min), id: 'wm-a6', tipo: 'audio', localUrl: '/demo-midia/voz-cliente-maria.m4a', ...( { seconds: 19 } as Partial<WaMessage>) }),
        IN('Boa tarde! Vi o anúncio de vocês sobre desconto no benefício.', '14:31', { tsISO: iso(agora - 11 * min), id: 'wm-1' }),
        OUT('Boa tarde, dona Maria! Aqui é o Matheo, da Alfa Group. Muitos aposentados têm descontos que valem a pena verificar. Posso conferir o seu?', '14:32', { tsISO: iso(agora - 10 * min), id: 'wm-2', origemBot: true }),
        IN('Pode sim, meu filho', '14:35', { tsISO: iso(agora - 7 * min), id: 'wm-3' }),
        IN('', '14:38', {
          tsISO: iso(agora - 4 * min), id: 'wm-4', tipo: 'audio', localUrl: '/demo-midia/voz-cliente-maria.m4a',
          transcricao: 'Meu nome é Maria Aparecida, eu recebo aposentadoria desde 2019 e vi uns descontos que eu não reconheço.',
          ...( { seconds: 34 } as Partial<WaMessage>),
        }),
        // fotos "ruins" (escuras, tortas, amareladas) de documentos FICTÍCIOS — vitrine do visualizador com melhoria
        IN('', '14:38', { tsISO: iso(agora - 4 * min), id: 'wm-5', tipo: 'imagem', localUrl: '/demo-midia/conta-luz-ficticia.jpg', nome: 'conta-luz.jpg', mime: 'image/jpeg' }),
        IN('', '14:38', { tsISO: iso(agora - 4 * min), id: 'wm-6', tipo: 'imagem', localUrl: '/demo-midia/extrato-ficticio.jpg', nome: 'extrato.jpg', mime: 'image/jpeg' }),
        // dados FICTÍCIOS — vitrine do "Identificar senha / e-mail" (o bot não capta senha; o atendente marca)
        IN('Meu email é maria.aparecida.demo@gmail.com', '14:39', { tsISO: iso(agora - 3 * min), id: 'wm-7' }),
        IN('A senha do meu INSS é Maria@2019', '14:39', { tsISO: iso(agora - 3 * min), id: 'wm-8' }),
      ],
    },
    {
      ...base,
      id: 'wa-jose', name: 'José Carlos Ferreira', phone: '5551987770001', contatoId: 'wa-jose-ct',
      time: '14:02', unread: 1, lastAtMs: agora - 58 * min, aguardando: true, aguardandoDesde: iso(agora - 58 * min),
      /* sessão AINDA ATIVA com aguardando_humano = o estado âmbar VIVO (a IA está de pé,
         esperando um humano ajudar com a senha; se fosse 'pausada' o flag seria resto morto) */
      etapa: 'EM ATENDIMENTO', respId: null, chip: 'LUIZA', iaAtiva: true, iaStatus: 'ativa', iaEtapa: 'extratos', iaAguardando: 'auxilio_senha', precisaHumano: true,
      precisaHumanoMotivo: 'auxilio_senha', precisaHumanoEm: iso(agora - 57 * min),
      last: 'Não consegui entrar no aplicativo…', lastInter: 'há 58 min', tags: ['Revisão de contrato'],
      msgs: [
        IN('Não consegui entrar no aplicativo do banco, moço.', '14:02', { tsISO: iso(agora - 58 * min), id: 'wj-1' }),
      ],
    },
    {
      ...base,
      /* Cenário de HANDOFF completo: o bot atendeu, a cliente não tem acesso ao gov.br,
         a IA pediu humano (sem_acesso_govbr) e o Henrique assumiu — no mesmo fio ficam
         bolhas do bot (marca IA), o evento de handoff e a resposta humana. */
      id: 'wa-ivone', name: 'Ivone Castro dos Santos', phone: '5551987770009', contatoId: 'wa-ivone-ct',
      time: '14:22', unread: 0, lastAtMs: agora - 18 * min, respId: 'u-mock',
      /* triagem_govbr = etapa real do fluxo onde este handoff acontece (sem acesso ao gov.br) */
      etapa: 'EM ATENDIMENTO', iaStatus: 'handoff', iaEtapa: 'triagem_govbr', iaAguardando: 'sem_acesso_govbr', precisaHumano: true,
      precisaHumanoMotivo: 'sem_acesso_govbr', precisaHumanoEm: iso(agora - 26 * min),
      last: 'Ah, que bom! Obrigada, meu filho', lastInter: 'há 18 min', tags: ['Revisão de contrato'],
      msgs: [
        IN('Boa tarde! Quero ver isso dos descontos no meu benefício', '13:50', { tsISO: iso(agora - 32 * min), id: 'wi-1' }),
        OUT('Boa tarde, dona Ivone! Aqui é a Allana, da Alfa Group. Para eu conferir os descontos, a senhora tem acesso ao Meu INSS (gov.br)?', '13:52', { tsISO: iso(agora - 30 * min), id: 'wi-2', origemBot: true, agenteIa: 'lana' }),
        IN('Nunca usei isso de gov, meu filho. Não tenho senha não', '13:55', { tsISO: iso(agora - 27 * min), id: 'wi-3' }),
        OUT('Dona Ivone, aqui é o Henrique, da equipe da Alfa. Pode deixar que sigo com a senhora daqui — vamos criar o acesso juntos, passo a passo.', '14:02', { tsISO: iso(agora - 20 * min), id: 'wi-4' }),
        IN('Ah, que bom! Obrigada, meu filho', '14:04', { tsISO: iso(agora - 18 * min), id: 'wi-5' }),
      ],
    },
    {
      ...base,
      /* contatoId kct-5 = mesmo cliente do seed do Kanban (lead kl-5) e da ficha judicial
         demo — o painel da conversa mostra a ficha real com o envio à planilha simulado.
         canalId aponta o canal seed LUIZA (fonte Tráfego) → sugestão de Tráfego CAMPANHA. */
      id: 'wa-antonio', name: 'Antônio Pereira Lima', phone: '5551987770002', contatoId: 'kct-5', canalId: 'wa-canal-luiza',
      time: '13:47', unread: 0, lastAtMs: agora - 33 * min, aguardando: true, aguardandoDesde: iso(agora - 33 * min),
      etapa: 'Qualificado', etapaCor: '#8b5cf6', respId: 'u-mock', tags: ['Juros abusivos'],
      last: 'Matheo: Perfeito, seu Antônio…', lastInter: 'há 33 min',
      msgs: [
        IN('Recebi a carta do banco aqui', '13:40', { tsISO: iso(agora - 40 * min), id: 'wa-1' }),
        IN('', '13:44', { tsISO: iso(agora - 36 * min), id: 'wa-2', tipo: 'documento', nome: 'Contrato_Emprestimo.pdf', mime: 'application/pdf', tamanho: 1_258_291 }),
        OUT('Perfeito, seu Antônio. Recebi o contrato — vou analisar os descontos e te retorno ainda hoje.', '13:47', { tsISO: iso(agora - 33 * min), id: 'wa-3', origemBot: true }),
      ],
    },
    {
      ...base,
      id: 'wa-terezinha', name: 'Terezinha M. Alves', phone: '5551987770003', contatoId: 'wa-terezinha-ct',
      time: '11:20', unread: 0, lastAtMs: agora - 200 * min, respId: 'u-mock', chip: 'URA', canalAtual: 'URA',
      /* sessão pausada SEM pendência = barra neutra "IA pausada" (bolinha neutra + Reativar ghost) */
      iaStatus: 'pausada', iaEtapa: 'qualificacao_inss',
      last: 'Você: Combinado, te ligo amanhã.', lastInter: 'há 3 h',
      msgs: [
        IN('Pode me ligar amanhã de manhã?', '11:18', { tsISO: iso(agora - 202 * min), id: 'wt-1' }),
        OUT('Combinado, te ligo amanhã.', '11:20', { tsISO: iso(agora - 200 * min), id: 'wt-2', quoted: { remetente: 'Terezinha M. Alves', tipo: 'texto', texto: 'Pode me ligar amanhã de manhã?' } }),
      ],
    },
    {
      ...base,
      id: 'wa-sebastiao', name: 'Sebastião R. Nunes', phone: '5551987770004', contatoId: 'wa-sebastiao-ct',
      time: '10:05', unread: 0, lastAtMs: agora - 275 * min, respId: null, status: 'Pendente',
      last: 'Obrigado, moço. Deus abençoe', lastInter: 'há 4 h',
      msgs: [
        OUT('Seu Sebastião, sua análise inicial está pronta — não achamos descontos indevidos. Qualquer coisa é só chamar!', '10:02', { tsISO: iso(agora - 278 * min), id: 'ws-1', viaTelefone: true }),
        IN('Obrigado, moço. Deus abençoe', '10:05', { tsISO: iso(agora - 275 * min), id: 'ws-2' }),
      ],
    },
    /* ---- FECHADOS (ganho): moram na aba Fechados / pós-venda. Dois AGUARDANDO
       resposta (acendem o selo vermelho da aba) e dois em dia. ---- */
    {
      ...base,
      id: 'wa-odete', name: 'Odete F. Carvalho', phone: '5551987770006', contatoId: 'wa-odete-ct',
      time: '12:50', unread: 2, lastAtMs: agora - 110 * min, aguardando: true, aguardandoDesde: iso(agora - 110 * min),
      oppStatus: 'ganho', respId: 'u-mock', tags: ['Juros abusivos'],
      last: 'O advogado já deu entrada no meu processo?', lastInter: 'há 1 h 50',
      msgs: [
        OUT('Dona Odete, seu contrato está fechado! Agora nossa equipe jurídica prepara a entrada do processo, tá bem?', '09:10', { tsISO: iso(agora - 330 * min), id: 'wo-1' }),
        IN('Boa tarde! O advogado já deu entrada no meu processo?', '12:48', { tsISO: iso(agora - 112 * min), id: 'wo-2' }),
        IN('Minha filha pediu pra eu perguntar, desculpa incomodar', '12:50', { tsISO: iso(agora - 110 * min), id: 'wo-3' }),
      ],
    },
    {
      ...base,
      id: 'wa-pedro', name: 'Pedro Henrique Dias', phone: '5551987770007', contatoId: 'wa-pedro-ct',
      time: '14:18', unread: 1, lastAtMs: agora - 24 * min, aguardando: true, aguardandoDesde: iso(agora - 24 * min),
      oppStatus: 'ganho', respId: 'u-mock', tags: ['Revisão de contrato'],
      last: 'Chegou uma carta do banco aqui, mando foto?', lastInter: 'há 24 min',
      msgs: [
        IN('Moço, chegou uma carta do banco aqui, mando foto?', '14:18', { tsISO: iso(agora - 24 * min), id: 'wp-1' }),
      ],
    },
    {
      ...base,
      id: 'wa-neusa', name: 'Neusa Trindade', phone: '5551987770008', contatoId: 'wa-neusa-ct',
      time: 'Ontem', unread: 0, lastAtMs: agora - 1320 * min, oppStatus: 'ganho', respId: 'u-mock', status: 'Fechada',
      last: 'Você: Qualquer novidade do fórum eu te aviso…', lastInter: 'ontem', tags: ['Juros abusivos'],
      msgs: [
        IN('Tem novidade do meu caso?', '15:02', { tsISO: iso(agora - 1325 * min), id: 'wn-1' }),
        OUT('Dona Neusa, seu processo segue andando normal — qualquer novidade do fórum eu te aviso por aqui, combinado?', '15:07', { tsISO: iso(agora - 1320 * min), id: 'wn-2' }),
      ],
    },
    {
      ...base,
      id: 'wa-joaob', name: 'João Batista Ramos', phone: '5551987770010', contatoId: 'wa-joaob-ct',
      time: 'Seg', unread: 0, lastAtMs: agora - 4300 * min, oppStatus: 'ganho', respId: 'u-mock', status: 'Fechada',
      last: 'Você: Recebido, seu João! Já encaminhei…', lastInter: 'há 3 dias', tags: ['Revisão de contrato'],
      msgs: [
        IN('', '10:40', { tsISO: iso(agora - 4305 * min), id: 'wb-1', tipo: 'documento', nome: 'Comprovante_Residencia.pdf', mime: 'application/pdf', tamanho: 482_112 }),
        OUT('Recebido, seu João! Já encaminhei pro jurídico — era o último documento que faltava.', '10:45', { tsISO: iso(agora - 4300 * min), id: 'wb-2' }),
      ],
    },
    {
      ...base,
      id: 'wa-cleusa', name: 'Cleusa M. Barros', phone: '5551987770005', contatoId: 'wa-cleusa-ct',
      time: 'Ontem', unread: 0, lastAtMs: agora - 1500 * min, respId: 'u-mock', status: 'Fechada',
      // perdida via oppStatus (como no dado real) — NÃO via etapa string; a situação vira 'perdido'
      etapa: 'Documentação', etapaCor: '#f59e0b', oppStatus: 'perdido',
      last: 'Não tenho interesse, obrigada.', lastInter: 'ontem',
      msgs: [
        IN('Não tenho interesse, obrigada.', '16:12', { tsISO: iso(agora - 1500 * min), id: 'wc-1' }),
        OUT('Sem problema, dona Cleusa! Deixamos seu contato em paz. Qualquer coisa, estamos por aqui.', '16:15', { tsISO: iso(agora - 1497 * min), id: 'wc-2', status: 'lida' }),
      ],
    },
    /* ---- REMARKETING (28/11): clientes que pararam de responder à Iris e o HENRIQUE chamou pelo MURILLO CHIP.
       Moram SÓ na aba Remarketing (iaAgente 'henrique'), fora do WhatsApp. Falas = as aprovadas do Henrique. ---- */
    ...henriqueDemo(base, agora, min, iso),
  ];
}

/* Henrique (remarketing) na demonstração: um respondendo, um já com o atendente e um que ainda não respondeu. */
const HEN_AUDIO = (pron: string) => `Vou ser direto com ${pron}, tá? Eu vi que ${pron} andou procurando empréstimo em outras financeiras e esbarrou no que quase todo aposentado esbarra: `
  + `o benefício sem margem. Chato, né? Mas fica tranquila, que isso tem jeito, e eu consigo te ajudar a aumentar essa margem. `
  + `O primeiro caminho é a portabilidade dos seus consignados. Funciona assim: o banco Digio quita esses empréstimos, ou seja, ele compra a sua dívida e passa a cobrar no lugar do banco de hoje. `
  + `O desconto continua na folha, do mesmo jeito, ${pron} continua pagando o mesmo valor que já paga, e ainda sobra um troco acima de mil e quinhentos reais, que cai na sua conta em até sete dias.`;
function henriqueDemo(base: WaContact, agora: number, min: number, iso: (t: number) => string): WaContact[] {
  const hen = { origemBot: true, agenteIa: 'henrique' as const };
  const chip = { chip: 'MURILLO CHIP', canalAtual: 'MURILLO CHIP', canalId: 'wa-canal-murillo' };
  return [
    {
      ...base, ...chip,
      id: 'wa-rmk-aparecida', name: 'Aparecida Gomes da Silva', phone: '5551987770021', contatoId: 'wa-rmk-aparecida-ct',
      time: '15:12', unread: 1, lastAtMs: agora - 6 * min, aguardando: true, aguardandoDesde: iso(agora - 6 * min),
      etapa: 'REMARKETING', etapaCor: '#64748b', iaAtiva: true, iaStatus: 'ativa', iaAtendendo: true, iaAgente: 'henrique', status: 'Em atendimento',
      last: 'Quero sim, como faço?', lastInter: 'há 6 min',
      msgs: [
        OUT('Oi, Aparecida, boa tarde! Tudo bem? Aqui é o Henrique, da CAF.', '14:58', { tsISO: iso(agora - 20 * min), id: 'hr-1', ...hen }),
        OUT('', '14:58', { tsISO: iso(agora - 20 * min), id: 'hr-2', tipo: 'audio', transcricao: 'Dona Aparecida, ' + HEN_AUDIO('a senhora').replace(/^V/, 'v'), ...hen, ...({ seconds: 41 } as Partial<WaMessage>) }),
        OUT('Posso te mostrar como fica no seu caso?', '14:59', { tsISO: iso(agora - 19 * min), id: 'hr-3', ...hen }),
        IN('Quero sim, como faço?', '15:12', { tsISO: iso(agora - 6 * min), id: 'hr-4' }),
      ],
    },
    {
      ...base, ...chip,
      id: 'wa-rmk-benedito', name: 'Benedito Alves Pereira', phone: '5551987770022', contatoId: 'wa-rmk-benedito-ct',
      time: '11:52', unread: 0, lastAtMs: agora - 208 * min, respId: 'u-mock', resp: 'Você',
      etapa: 'REMARKETING', etapaCor: '#64748b', iaAtiva: false, iaStatus: 'pausada', iaAgente: 'henrique', status: 'Em atendimento',
      last: 'Recebi, seu Benedito! Agora falta só a conta de luz no seu nome.', lastInter: 'há 3 h',
      msgs: [
        OUT('Oi, Benedito, bom dia! Tudo bem? Aqui é o Henrique, da CAF.', '10:02', { tsISO: iso(agora - 318 * min), id: 'hb-1', ...hen }),
        OUT('Posso te mostrar como fica no seu caso?', '10:03', { tsISO: iso(agora - 317 * min), id: 'hb-2', ...hen }),
        IN('Pode mostrar', '10:30', { tsISO: iso(agora - 290 * min), id: 'hb-3' }),
        IN('Mandei a foto da identidade', '11:40', { tsISO: iso(agora - 220 * min), id: 'hb-4' }),
        OUT('Recebi, seu Benedito! Agora falta só a conta de luz no seu nome.', '11:52', { tsISO: iso(agora - 208 * min), id: 'hb-5' }),
      ],
    },
    {
      ...base, ...chip,
      id: 'wa-rmk-zilda', name: 'Zilda Ramos Teixeira', phone: '5551987770023', contatoId: 'wa-rmk-zilda-ct',
      time: '10:20', unread: 0, lastAtMs: agora - 300 * min,
      etapa: 'REMARKETING', etapaCor: '#64748b', iaAtiva: true, iaStatus: 'ativa', iaAtendendo: true, iaAgente: 'henrique', status: 'Em atendimento',
      last: 'Posso te mostrar como fica no seu caso?', lastInter: 'há 5 h',
      msgs: [
        OUT('Oi, Zilda, bom dia! Tudo bem? Aqui é o Henrique, da CAF.', '10:19', { tsISO: iso(agora - 301 * min), id: 'hz-1', ...hen }),
        OUT('Posso te mostrar como fica no seu caso?', '10:20', { tsISO: iso(agora - 300 * min), id: 'hz-2', ...hen }),
      ],
    },
  ];
}
