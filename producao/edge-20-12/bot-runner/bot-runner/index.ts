// bot-runner — motor do bot de atendimento inicial. MODO SEGURO:
//  * dry_run=true por DEFAULT (não envia nada; grava outbox como 'simulada'). Quem chama decide.
//  * ENVIO real roteia por canais.transporte via enviadorDe (Evolution OU Cloud API) — mesma
//    implementação do envio manual. Falha/transporte não suportado vira motivo explícito no outbox.
//  * auth por x-bot-secret == webhook_config.bot_runner. Deploy com --no-verify-jwt.
//  * Chamado pelos webhooks (evolution/cloud) com dry_run vindo de flag; master global e config do
//    canal ainda precisam estar ligados. Em teste passa-se force=true (com dry_run) sem enviar.
//  * Pausa se humano assumir/responder ou se o cliente mandar áudio (sem transcrição).
//  * Coleta de nome -> atualiza contato com segurança + Kanban idempotente. CPF nunca completo em nota/UI.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  DEFAULT_COPY, decideProximo, calcularDelays, avaliarLeadQuente, montarResumo, primeiroNome,
  validarNome, extrairCpf,
  type Copy, type Etapa,
} from './fluxo.ts';
import { gerarResposta, transcreverAudio, pareceDificil, parseEstado, type Msg } from './ia.ts';
import { systemMatheo } from './prompt.ts';
import { saidaSuja } from './guardrail.ts';
// ENVIO: reusa o MESMO adaptador do envio manual (evolution-send). enviadorDe(canal) roteia por
// canais.transporte — Evolution (Baileys) OU Cloud API oficial — devolvendo sempre { key: { id } }.
// Importar (não copiar) garante UMA implementação de envio Cloud API, sem duas divergindo no tempo.
import { enviadorDe } from '../evolution-send/transporte.ts';
// Motor determinístico por BOTÕES (sem IA). Puro; o bot-runner é quem envia/persiste.
import { proximoPasso, proximoPassoSuporte, chaveTel, deveHandoff48h, telaComoTexto, opcoesDaTela, inferirGenero, type Tela, type ResultadoPasso } from './fluxo_botoes.ts';
// Motor determinístico dos fluxos de MÍDIA (abertura com vídeo/imagem → SIM/NÃO → nome → CPF).
// Puro; quem envia e fecha é o runner. Serve DOIS fluxos, roteados por fluxo_slug (PERFIS_MIDIA):
// caf_video_juros_v1 (VSL de juros, vídeo) e caf_emprestimo_v1 (campanha de empréstimo, imagem).
import { proximoPassoVideo, montarCopyVideo, telasAberturaIris, bracoDoTeste, TIMEOUT_BENEFICIO_MS, type CopyVideo, type TelaVideo, type ResultadoVideo, type ModoBeneficio } from './fluxo_video.ts';
// TRAVA "pergunta que não saiu": passo só avança de verdade quando o cliente recebeu a pergunta;
// senão fica marcado envio_pendente_<fluxo> e a próxima mensagem reenvia. Puro (ver o arquivo).
import { decidirPendencia, lerPendente, deveReemitir, avancouBotoes, reemitirMidia, PASSOS_ESPERAM_MIDIA, PASSOS_ESPERAM_BOTOES } from './envio_pendente.ts';
import { avancarCf, responderCf, interpolar, gatilhoBate, type EstadoCf, type PassoCustom } from './fluxo_custom.ts';
import { montarCopyEmprestimo } from './fluxo_emprestimo.ts';
// "humano já respondeu?" — puro; ignora a resposta automática do WhatsApp ao formulário (09/10).
import { humanoRespondeuEm, saidasSemHumanoVelho } from './humano.ts';
// hotfix 26/10: fluxo reiniciado pelo sistema (volta pelo anúncio) → no fecho a sessão antiga volta a ser da IA
import { reativarSessaoReiniciada, semDonoAposConflito } from './reativacao.ts';
// IRIS (31/10, D02/D09): quem para no meio do robô recebe UM áudio fixo da Iris — varredura + retomada por conversa.
// Atrás do interruptor do número (bot_canal_config.iris_config + iris_ativa_para): desligada, nada daqui roda.
import { irisVarredura, tratarIrisRetomadaRobo, passoComRetomadaIris } from './iris_robo.ts';
// ABERTURA DA IRIS (13/11): no 1º contato, áudio gravado da Iris + gancho do nome no lugar da mídia + SIM/NÃO.
// Liga por canal (mensagens.<fluxo>.iris_abertura); sem a chave nada muda. Ver iris_abertura.ts.
import { enviarVozIris, prepararVoz, type VozPreparada } from './iris_voz_robo.ts';
import { prepararAberturaIris, enviarAudioAberturaIris, tratarIrisLembrete, irisLembreteVarredura, ABERTURA_COM_DESCULPA, MOTIVOS_SEM_GEMEO, irisPodeAtender, type AberturaIrisPronta, type EnvioAudioAbertura } from './iris_abertura.ts';
// TIMEOUT do transporte novo (evolution.ts 29/10): envio que estourou o tempo pode ter saído — o eco é adotado
// em vez de virar "humano respondeu". Sem TIMEOUT não existe marca e nada disto roda.
import { ehEnvioIncerto, adotarEco, adotarIncertos, lerIncertos, juntarIncertos, type EnvioIncerto } from './envio_incerto.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
// Fluxo por IA (default LIGADO). Se cair (quota/crédito/timeout), o index usa o copy determinístico.
const IA_ATIVA = (Deno.env.get('IA_ATIVA') ?? 'sim').toLowerCase() === 'sim';
// Fluxo por BOTÕES (determinístico). Roteado por canal via bot_canal_config.fluxo_slug começando
// com 'botoes'. Freio de emergência global: BOT_BOTOES_ATIVO='nao'. Reversível sem redeploy.
const BOTOES_ATIVO = (Deno.env.get('BOT_BOTOES_ATIVO') ?? 'sim').toLowerCase() !== 'nao';

// ---- FLUXOS DE MÍDIA: um motor (fluxo_video.ts), um PERFIL por slug. Tudo que difere entre
//      eles mora aqui — copy, arquivo enviado, etiqueta e os campos de estado. `prefixo` gera os
//      campos em dados_qualificacao (passo_<prefixo>, tentativas_<prefixo>, <prefixo>_abertura_em,
//      <prefixo>_concluido, <prefixo>_recusado_em) — com 'video' dá exatamente os nomes que já
//      estão gravados em produção, então nada de migração de dados. Fluxo novo = uma linha aqui.
interface PerfilMidia {
  prefixo: string;                         // namespace dos campos de estado e dos contadores
  etiqueta: string;                        // etiqueta aplicada no contato quando o lead fecha
  fluxoMeta: string;                       // mensagens.metadados.fluxo (rastreio no inbox)
  midiaNome: string;                       // fileName enviado ao transporte
  midiaMime: string;                       // mimetype declarado no envio
  logAcao: string;                         // audit_log.acao dos eventos deste fluxo
  montarCopy: (cfg: unknown) => CopyVideo;  // jsonb do canal -> copy completa (default por fluxo)
  /** FORMULÁRIO DO ANÚNCIO (inbound_tipo 'formulario') faz o fluxo andar como SIM + nome (09/10).
   *  Sem a flag, o formulário é ignorado neste fluxo (comportamento da v34 do webhook). */
  aceitaFormulario?: boolean;
  /** PERGUNTA DO BENEFÍCIO (20/10, liga pela copy perguntar_beneficio): o que a resposta faz.
   *  'ia_sempre' = toda resposta fecha e a IA abre lendo-a; 'ia_sem_beneficio' = só quem NÃO recebe
   *  (ou incerto/áudio) vai pra IA perguntar do parente — o 'sim' fecha como hoje. Ver fluxo_video.ts. */
  modoBeneficio: ModoBeneficio;
  /** o FECHO normal (concluirAnalise) entrega pra IA SDR quando o canal tem ia_enabled. FALSE no JUROS:
   *  lá a IA só existe pra pergunta do parente (encaminharIaBeneficio) — ligar ia_enabled no canal
   *  NUNCA pode pôr a IA de EMPRÉSTIMO (pré-aprovada, documentos, gov.br) no fecho do juros. */
  iaNoFecho: boolean;
}
const PERFIS_MIDIA: Record<string, PerfilMidia> = {
  // JUROS fica SEM formulário de propósito: a abertura é o VSL (o vídeo é o argumento — pular para o
  // CPF tiraria o vídeo do funil) e o formulário quase não aparece lá (1 em 14 dias). Ligar = 1 flag.
  caf_video_juros_v1: {
    prefixo: 'video', etiqueta: 'bot-video-v1', fluxoMeta: 'video_juros',
    midiaNome: 'vsl-juros-30s.mp4', midiaMime: 'video/mp4', logAcao: 'fluxo_video',
    montarCopy: (cfg) => montarCopyVideo(cfg),
    modoBeneficio: 'ia_sem_beneficio', iaNoFecho: false,
  },
  caf_emprestimo_v1: {
    prefixo: 'emprestimo', etiqueta: 'bot-emprestimo-v1', fluxoMeta: 'emprestimo',
    midiaNome: 'emprestimo-negativados.png', midiaMime: 'image/png', logAcao: 'fluxo_emprestimo',
    montarCopy: (cfg) => montarCopyEmprestimo(cfg),
    aceitaFormulario: true,   // 78 de 81 formulários em 14 dias são deste canal
    modoBeneficio: 'ia_sempre', iaNoFecho: true,
  },
};
// SLUGS DE TESTE (20/10): v2 = MESMO perfil do v1 (prefixo, etiqueta, campos de estado). Servem só de
// bot_canal_config.fluxo_slug_teste — a copy (com perguntar_beneficio) vem de mensagens.<slug v2>, e o
// fluxo_slug de produção continua v1 (o evolution-webhook reconhece o formulário pelo slug 'v1').
PERFIS_MIDIA.caf_video_juros_v2 = PERFIS_MIDIA.caf_video_juros_v1;
PERFIS_MIDIA.caf_emprestimo_v2 = PERFIS_MIDIA.caf_emprestimo_v1;

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, x-bot-secret', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

// O handler tem NOME (31/10): a varredura da Iris pede a retomada de cada conversa ao PRÓPRIO runner, em processo
// (sem rede), para que ela passe pelas mesmas guardas de uma mensagem do cliente.
async function atender(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // ---- auth por secret ----
    const secretHeader = req.headers.get('x-bot-secret') ?? '';
    const { data: wc } = await admin.from('webhook_config').select('secret').eq('chave', 'bot_runner').maybeSingle();
    if (!wc?.secret || secretHeader !== wc.secret) return json({ error: 'unauthorized' }, 401);

    const body = await req.json().catch(() => ({})) as {
      // inbound_tipo: 'texto' | 'audio' | 'formulario' (evolution-webhook v36: formulário do anúncio,
      // inbound_text vazio — o nome é lido do metadados.formulario da mensagem no banco)
      conversa_id?: string; inbound_text?: string; inbound_tipo?: string; inbound_msg_id?: string;
      inbound_audio_b64?: string; inbound_audio_mime?: string; // áudio p/ transcrição (opcional; webhook passa quando houver)
      dry_run?: boolean; force?: boolean; start?: boolean;
      /** RETOMADA de formulário travado (backlog 09/10, aprovado pelo dono): só vale com
       *  inbound_tipo 'formulario'. Sem a linha do formulário segue com nome ausente (pede o nome)
       *  e abre com a saudação do dono ("Olá, bom dia|boa tarde|boa noite, tudo bem?"). */
      retomada_formulario?: boolean;
      /** TIMEOUT DA PERGUNTA DO BENEFÍCIO (20/10): chamada do cron bot_beneficio_timeout (SQL, mesma
       *  auth x-bot-secret), sem inbound. Só age em passo 'aguardando_beneficio' perguntado há
       *  ≥ TIMEOUT_BENEFICIO_MS: fecha em SILÊNCIO pelo caminho normal — ou, se há resposta que o robô
       *  não processou, processa ela (ver tratarComVideo). */
      timeout_beneficio?: boolean;
      /** IRIS (31/10): VARREDURA do cron, sem conversa_id — acha quem parou no meio do robô nos números com a Iris
       *  ligada e pede a retomada de cada um (iris_robo.ts). `limite` = conversas por rodada. */
      iris_varredura?: boolean; limite?: number;
      /** IRIS (31/10): RETOMADA de uma conversa parada num passo do robô (quem chama é a varredura), sem inbound.
       *  Passa pelas guardas de sempre e manda UM áudio fixo da Iris, ou nada (tratarIrisRetomadaRobo). */
      iris_retomada?: boolean;
      /** LEMBRETE da abertura da Iris (13/11): VARREDURA do cron (sem conversa_id) e o pedido de UMA conversa (sem inbound).
       *  Só texto, uma vez por conversa, atrás de iris_config.lembrete_abertura (iris_abertura.ts). */
      iris_lembrete_varredura?: boolean; iris_lembrete?: boolean;
    };
    const dryRun = body.dry_run !== false;      // DEFAULT seguro: dry_run=true
    const force = body.force === true;
    const timeoutBeneficio = body.timeout_beneficio === true;
    const irisRetomada = body.iris_retomada === true;
    const irisLembrete = body.iris_lembrete === true;
    // ---- IRIS: VARREDURA (cron). Cada conversa encontrada volta para este mesmo handler com iris_retomada, em
    //      processo — as guardas abaixo valem para ela como para uma mensagem do cliente. Sem número com a Iris
    //      ligada, a varredura sai na 1ª consulta. ----
    if (body.iris_varredura === true && !body.conversa_id) {
      const segredo = String(wc.secret);
      return json(await irisVarredura({
        admin, dryRun, limite: body.limite,
        chamar: async (corpo) => (await atender(new Request('http://bot-runner.interno/', {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-bot-secret': segredo }, body: JSON.stringify(corpo),
        }))).json(),
      }));
    }
    // ---- IRIS: VARREDURA DO LEMBRETE (cron, 13/11): idem — cada conversa volta com iris_lembrete, em processo. ----
    if (body.iris_lembrete_varredura === true && !body.conversa_id) {
      const segredo = String(wc.secret);
      return json(await irisLembreteVarredura({
        admin, dryRun, limite: body.limite,
        chamar: async (corpo) => (await atender(new Request('http://bot-runner.interno/', {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-bot-secret': segredo }, body: JSON.stringify(corpo),
        }))).json(),
      }));
    }
    if (!body.conversa_id) return json({ error: 'conversa_id_obrigatorio' }, 400);
    const conversaId = body.conversa_id;

    // ---- estado + conversa (com responsavel_id + precisa_humano) ----
    const { data: estado } = await admin.rpc('bot_estado_get_or_create', { p_conversa: conversaId });
    if (!estado) return json({ error: 'conversa_inexistente' }, 404);
    const { data: conv } = await admin.from('conversas')
      .select('id, organizacao_id, contato_id, canal_id, atendente_id, precisa_humano, contatos(responsavel_id)').eq('id', conversaId).maybeSingle();
    if (!conv) return json({ error: 'conversa_inexistente' }, 404);
    const responsavelId = (Array.isArray(conv.contatos) ? conv.contatos[0]?.responsavel_id : (conv.contatos as any)?.responsavel_id) ?? null;
    const logRunner = async (outcome: string, motivo?: string | null, extra: Record<string, unknown> = {}) => {
      try { await admin.from('audit_log').insert({ usuario_id: null, acao: 'bot_runner', entidade: 'conversas', entidade_id: conversaId, dados_depois: { outcome, motivo: motivo ?? null, dry_run: dryRun, ...extra }, organizacao_id: conv.organizacao_id }); } catch { /* log best-effort */ }
    };

    // ---- IA SDR: conversa com ia_sessao (ativa/pausada/handoff/concluída) NÃO é do bot ----
    // A IA responde pelo worker ia-sdr (cron); pausada/handoff/concluída = humano no comando.
    // Só 'encerrada' devolve a conversa ao comportamento normal (o fluxo já está em 'fim' e o
    // motor responde 'fluxo_encerrado' sozinho). Guarda cedo: nada de trabalho nem envio aqui.
    const { data: sessaoIa } = await admin.from('ia_sessoes')
      .select('id, status').eq('conversa_id', conversaId).neq('status', 'encerrada').maybeSingle();
    if (sessaoIa) { await logRunner('bot_ignorado', `ia_sessao_${sessaoIa.status}`); return json({ ok: true, skipped: 'ia_sessao', ia_status: sessaoIa.status }); }

    // ---- ALLANA: conversa que está com ela NÃO é do robô (16/12: ele deu boas-vindas por cima dela em 2 conversas) ----
    // Erro na consulta = segue como antes.
    if (!dryRun) {
      const { data: comAllana } = await admin.from('allana_conversas').select('status').eq('conversa_id', conversaId).eq('status', 'ativa').maybeSingle();
      // 18/12: nem sem saldo. A Allana manda o aviso de instabilidade e responde na recarga; o robô deixava "só um instante" e o cliente sem aviso.
      if (comAllana) { await logRunner('bot_ignorado', 'com_allana'); return json({ ok: true, skipped: 'com_allana' }); }
    }

    // ---- guardas (antes de qualquer trabalho) ----
    if (estado.pausado) { await logRunner('bot_ignorado', 'ja_pausado'); return json({ ok: true, skipped: 'ja_pausado', motivo: estado.motivo_pausa }); }
    // idempotência: mesmo inbound já processado nesta conversa (o timeout do benefício não é inbound)
    if (!body.start && !timeoutBeneficio && body.inbound_msg_id && estado.ultimo_inbound_msg_id === body.inbound_msg_id) {
      await logRunner('inbound_duplicado', body.inbound_msg_id); return json({ ok: true, skipped: 'inbound_duplicado' });
    }
    // precisa_humano: não responde (preserva a flag; não pausa)
    if (conv.precisa_humano) { await logRunner('bot_ignorado', 'precisa_humano'); return json({ ok: true, skipped: 'precisa_humano' }); }
    // lock por conversa (lease 30s): evita execução concorrente
    const { data: claimed } = await admin.rpc('bot_claim_conversa', { p_conversa: conversaId, p_ttl_seg: 30 });
    if (!claimed) { await logRunner('lock_ativo', 'execucao_concorrente'); return json({ ok: true, skipped: 'lock_ativo' }); }
    try {
    try {
    // B3.4: gancho de falha CONTROLADA (só via x-bot-secret; o webhook nunca envia). Prova o caminho
    // bot_falhou: cai no catch (loga + retorna 200) e o finally libera o lock. Inerte em produção.
    if ((body as { _forcar_falha?: boolean })._forcar_falha) throw new Error('falha_controlada_teste');
    const { data: canal } = await admin.from('canais')
      .select('id, nome_interno, instancia_externa, origem_tipo, transporte, cloud_phone_number_id').eq('id', conv.canal_id).maybeSingle();
    const { data: cfg } = await admin.from('bot_canal_config')
      .select('mensagens, intervalo_min_ms, intervalo_max_ms, fluxo_slug, fluxo_slug_teste, numeros_teste, ia_fluxo_id').eq('canal_id', conv.canal_id).maybeSingle();
    const { data: cfgOrg } = await admin.from('bot_config')
      .select('intervalo_min_ms, intervalo_max_ms').eq('organizacao_id', conv.organizacao_id).maybeSingle();

    const copy: Copy = (cfg?.mensagens as Copy) ?? DEFAULT_COPY;
    const min = cfg?.intervalo_min_ms ?? cfgOrg?.intervalo_min_ms ?? 1800;
    const max = cfg?.intervalo_max_ms ?? cfgOrg?.intervalo_max_ms ?? 3500;
    const canalNome = canal?.nome_interno ?? '—';
    const origem = canal?.origem_tipo ?? 'WhatsApp';
    const dados = (estado.dados_qualificacao ?? {}) as Record<string, unknown>;
    const iaFluxoId = (cfg as { ia_fluxo_id?: string | null } | null)?.ia_fluxo_id ?? null;

    // ---- MODO TESTE POR NÚMERO: numeros_teste não-vazio E o telefone do contato batendo
    //      (chave canônica chaveTel — cobre o 9º dígito oscilante) -> ESTA conversa roda o
    //      fluxo_slug_teste. Sem match, fluxoEfetivo === fluxo_slug: produção intocada por
    //      construção. O telefone vem da MESMA fonte do envio (contato_identidades, principal
    //      primeiro) — o número que casa é o número que receberia a mensagem.
    let fluxoEfetivo = cfg?.fluxo_slug ?? '';
    let ehNumeroTeste = false;
    const numerosTeste = ((cfg?.numeros_teste ?? []) as string[]).filter(Boolean);
    if (numerosTeste.length && cfg?.fluxo_slug_teste) {
      const { data: identT } = await admin.from('contato_identidades')
        .select('valor_normalizado').eq('contato_id', conv.contato_id).eq('tipo', 'whatsapp')
        .not('valor_normalizado', 'is', null).order('principal', { ascending: false }).limit(1).maybeSingle();
      const telContato = identT?.valor_normalizado ?? '';
      if (telContato && numerosTeste.some((n) => chaveTel(n) === chaveTel(telContato))) {
        fluxoEfetivo = cfg.fluxo_slug_teste as string;
        ehNumeroTeste = true;
        await logRunner('fluxo_teste_ativo', fluxoEfetivo, { dry_run: dryRun });
      }
    }

    // ---- CANAL SEM FLUXO DE PRODUÇÃO: fluxo_slug vazio = bot MUDO para todo mundo. É assim que
    //      um canal roda em MODO TESTE EXCLUSIVO: bot_enabled=true + fluxo_slug='' +
    //      fluxo_slug_teste/numeros_teste. Quem está na allowlist já teve fluxoEfetivo trocado
    //      acima; qualquer outro lead sai por aqui sem receber nada. Sem esta trava, um canal
    //      ligado sem slug cairia no fluxo por IA — mensagem automática para lead real, que é
    //      exatamente o que o modo teste existe para evitar. ----
    if (!fluxoEfetivo && !iaFluxoId) {
      await logRunner('bot_ignorado', 'sem_fluxo_configurado', { dry_run: dryRun });
      return json({ ok: true, skipped: 'sem_fluxo_configurado', conversa_id: conversaId });
    }

    // ---- TIMEOUT DA PERGUNTA DO BENEFÍCIO (cron bot_beneficio_timeout, 20/10): só segue se esta
    //      conversa roda um fluxo de MÍDIA (fluxo custom vence o slug: aí nunca) parado em
    //      'aguardando_beneficio' há ≥ TIMEOUT_BENEFICIO_MS. Qualquer outra coisa = o lead andou (ou nunca
    //      esteve lá) → nada. As guardas de cima (sessão de IA, pausado, precisa_humano, lock) já valeram;
    //      as de baixo (humano respondeu, bot_pode_atuar, freio) valem igual a um inbound. Resposta que
    //      chegou e o robô não processou vira a resposta (tratarComVideo, lerRespostaPerdidaBeneficio). ----
    if (timeoutBeneficio) {
      const perfilT = iaFluxoId ? null : PERFIS_MIDIA[fluxoEfetivo];
      const perguntadoMs = Date.parse(String(dados.beneficio_perguntado_em ?? ''));
      const motivoT = !perfilT ? 'timeout_beneficio_sem_fluxo_midia'
        : dados[`passo_${perfilT.prefixo}`] !== 'aguardando_beneficio' ? 'timeout_beneficio_fora_do_passo'
        : !Number.isFinite(perguntadoMs) ? 'timeout_beneficio_sem_marca'
        : Date.now() - perguntadoMs < TIMEOUT_BENEFICIO_MS ? 'timeout_beneficio_cedo' : null;
      if (motivoT) {
        await logRunner('bot_ignorado', motivoT, { dry_run: dryRun });
        return json({ ok: true, skipped: motivoT, conversa_id: conversaId });
      }
    }

    // ---- IRIS: RETOMADA de quem parou no meio do robô (D02/D09, 31/10; chamada da varredura, sem inbound): só segue
    //      em fluxo de MÍDIA (fluxo custom vence o slug: aí nunca) parado num passo que tem áudio da Iris. As guardas
    //      de baixo (humano respondeu, bot_pode_atuar, freio) valem igual a uma mensagem do cliente; force nunca. O
    //      resto (interruptor, horário, teto, texto) é com tratarIrisRetomadaRobo, lá embaixo. ----
    if (irisRetomada) {
      const perfilI = iaFluxoId ? null : PERFIS_MIDIA[fluxoEfetivo];
      const motivoI = force ? 'iris_retomada_sem_force'
        : !perfilI ? 'iris_retomada_sem_fluxo_midia'
        : !passoComRetomadaIris(dados[`passo_${perfilI.prefixo}`]) ? 'iris_retomada_fora_do_passo' : null;
      if (motivoI) {
        await logRunner('bot_ignorado', motivoI, { dry_run: dryRun });
        return json({ ok: true, skipped: motivoI, conversa_id: conversaId });
      }
    }

    // ---- IRIS: LEMBRETE da abertura (13/11; chamado da varredura, sem inbound): só em fluxo de MÍDIA parado no pedido do
    //      nome. As guardas de baixo (humano respondeu, bot_pode_atuar, freio) valem igual a uma mensagem do cliente;
    //      force nunca. O resto (interruptor, horário, teto, texto) é com tratarIrisLembrete, lá embaixo. ----
    if (irisLembrete) {
      const perfilL = iaFluxoId ? null : PERFIS_MIDIA[fluxoEfetivo];
      const motivoL = force ? 'iris_lembrete_sem_force'
        : !perfilL ? 'iris_lembrete_sem_fluxo_midia'
        : dados[`passo_${perfilL.prefixo}`] !== 'aguardando_nome' ? 'iris_lembrete_fora_do_passo' : null;
      if (motivoL) {
        await logRunner('bot_ignorado', motivoL, { dry_run: dryRun });
        return json({ ok: true, skipped: motivoL, conversa_id: conversaId });
      }
    }

    // ---- FORMULÁRIO DO ANÚNCIO (09/10): só segue no fluxo de mídia que aceita formulário
    //      (PERFIS_MIDIA.aceitaFormulario — hoje só o empréstimo). Fluxo custom/IA, botões, JUROS e
    //      a IA de copy ignoram, exatamente como antes (o webhook v34 nem chamava). Sai ANTES da guarda
    //      de humano: formulário em fluxo que não o usa não pode ter efeito nenhum. ----
    const ehFormulario = body.inbound_tipo === 'formulario';
    if (ehFormulario && (iaFluxoId || !PERFIS_MIDIA[fluxoEfetivo]?.aceitaFormulario)) {
      await logRunner('bot_ignorado', 'formulario_fluxo_sem_suporte', { dry_run: dryRun, fluxo: fluxoEfetivo || null });
      return json({ ok: true, skipped: 'formulario_fluxo_sem_suporte', conversa_id: conversaId });
    }

    // ---- TIMEOUT DO TRANSPORTE (envio_incerto.ts): envio do robô que estourou o tempo e cujo eco ainda não foi
    //      adotado. O eco atrasado é gravado pelo webhook como saída 'telefone' (= gente): adota ANTES da guarda de
    //      humano, senão o robô pausaria por causa da própria mensagem. Sem a marca (o normal), nada roda aqui. ----
    if (dados.envio_incerto != null) {
      const antes = Array.isArray(dados.envio_incerto) ? (dados.envio_incerto as unknown[]).length : -1;
      const { adotados, restantes } = await adotarIncertos(admin, conversaId, lerIncertos(dados.envio_incerto));
      if (adotados > 0 || restantes.length !== antes) {
        try { await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: null, p_dados: { envio_incerto: restantes.length ? restantes : null } }); } catch { /* best-effort */ }
        dados.envio_incerto = restantes.length ? restantes : null;
      }
      if (adotados > 0) await logRunner('eco_adotado', 'timeout_transporte', { adotados, restantes: restantes.length });
    }

    // ---- humano ativo vs cliente dormente ----
    // humanoRespondeu = ALGUÉM humano já enviou nesta conversa (painel ou celular). temDono = o CONTATO
    // já tem responsável. A distinção é o que separa "atendimento ao vivo" (fica quieto) de "cliente
    // que voltou do nada" (fluxo de suporte). A resposta automática do WhatsApp ao formulário
    // ("Agradecemos o envio do formulário…") NÃO é humano — humano.ts.
    const { data: humano } = await admin.from('mensagens')
      .select('id, autor_id, origem, tipo, conteudo, metadados, criado_em')
      .eq('conversa_id', conversaId).eq('direcao', 'saida')
      .order('criado_em', { ascending: false }).limit(50);
    // RETOMADA (22/10, dono: "responda todo mundo que remandou e a gente não atendeu"): o cron SQL
    // retomada_atendimento marca dados_qualificacao.retomada_em antes de chamar o runner. Com a marca
    // RECENTE (<2h), humano de ANTES dela não emudece o robô — a conversa estava abandonada e o cliente
    // remandou; humano DEPOIS da marca pausa como sempre. Sem a marca, nada muda.
    const marcoRetomadaMs = (() => {
      const t = Date.parse(String((dados as { retomada_em?: unknown }).retomada_em ?? ''));
      return Number.isFinite(t) && Date.now() - t < 2 * 60 * 60_000 ? t : null;
    })();
    const saidasMarco = marcoRetomadaMs == null ? (humano ?? [])
      : (humano ?? []).filter((m) => Date.parse(String((m as { criado_em?: string | null }).criado_em ?? '')) > marcoRetomadaMs);
    // 15/11 (leitura da Iris): humano que o robô já deixou >24 h para trás (reabertura depois de dias) não pausa o robô — ver humano.ts
    const saidasRegua = saidasSemHumanoVelho(saidasMarco as Array<{ autor_id: string | null; origem: string | null; tipo: string | null; conteudo?: string | null; metadados?: unknown; criado_em?: string | null }>);
    const humanoRespondeu = humanoRespondeuEm(saidasRegua);
    const temDono = responsavelId != null;

    // atendimento AO VIVO (humano já respondeu aqui) -> pausa e fica quieto (não atropela o consultor).
    if (humanoRespondeu) {
      const { texto, json: rj } = montarResumo({ dados, canalNome, origem, etapa: estado.etapa, leadQuente: estado.lead_quente, leadQuenteMotivos: estado.lead_quente_motivos ?? [] });
      await admin.rpc('bot_pausar', { p_conversa: conversaId, p_motivo: 'humano_assumiu', p_resumo_texto: texto, p_resumo_json: rj });
      await logRunner('bot_ignorado', 'humano_assumiu');
      return json({ ok: true, paused: 'humano_assumiu', dry_run: dryRun });
    }

    // CLIENTE que já tem dono e voltou numa conversa dormente -> FLUXO DE SUPORTE (não re-roteia).
    // Respeita os mesmos freios do fluxo de botões (BOT_BOTOES_ATIVO + dry_run/allowlist no envio).
    // !estado.pausado: se a conversa está pausada (ex.: acabou de completar a qualificação = handoff),
    // NÃO abre suporte — cai pro humano em silêncio. Evita "Oi de novo?" logo após o fecho.
    if (temDono && !estado.pausado && BOTOES_ATIVO && fluxoEfetivo.startsWith('botoes')) {
      return await tratarSuporte({
        admin, conversaId, conv, canal, estado, responsavelId,
        inboundText: body.inbound_text ?? '', inboundTipo: body.inbound_tipo ?? 'texto',
        inboundMsgId: body.inbound_msg_id ?? null, dryRun, logRunner,
      });
    }

    // ---- elegibilidade (fonte de verdade: master/canal/saúde/nova/opp/destino). Bloqueia ANTES do áudio:
    //      "bot off = nada acontece" (master off, canal não habilitado, humano, precisa_humano → ignora). ----
    const { data: eleg } = await admin.rpc('bot_pode_atuar', { p_conversa: conversaId });
    if (!eleg?.elegivel && !force) {
      // LACUNA DAS 48h: lead que abandonou o fluxo por botões (tem passo) e voltou depois da trava
      // 'conversa_antiga' NÃO fica mudo -> cai pra humano (handoff) + 1 balão tranquilizador.
      // (Completado/atribuído retorna 'bot_pausado'/'ja_tem_responsavel', não 'conversa_antiga'.)
      if (BOTOES_ATIVO && fluxoEfetivo.startsWith('botoes') && deveHandoff48h(eleg?.motivo, dados.passo_botoes as string | undefined)) {
        return await tratarLeadRetornou48h({ admin, conversaId, conv, canal, dryRun, logRunner });
      }
      await logRunner('bot_ignorado', eleg?.motivo ?? 'inelegivel'); return json({ ok: true, skipped: 'inelegivel', elegibilidade: eleg });
    }

    // ---- FREIO DE SEGURANÇA DO NÚMERO (só Evolution/QR): aquecimento pós-conexão, queda 401/403
    //      recente, entrega instável e rampa de volume por idade do chip (RPC bot_freio_canal).
    //      Rajada do bot derrubou 3 números de empréstimo — por isso vale ATÉ com force (kick em
    //      massa) e NÃO é furado por dry_run=false. Número de teste passa (volume desprezível).
    //      Lead barrado fica pro humano (distribuição automática em 20 min). ----
    //      (09/10: só com BOT_FREIO_ATIVO=sim — a RPC bot_freio_canal ainda NÃO existe no banco;
    //      o freio nunca foi ao ar e não pode virar chamada com erro a cada execução.)
    if (!ehNumeroTeste && Deno.env.get('BOT_FREIO_ATIVO') === 'sim') {
      const { data: freio, error: freioErr } = await admin.rpc('bot_freio_canal', { p_conversa: conversaId });
      if (!freioErr && freio && freio.liberado === false) {
        await logRunner('bot_freado', freio.motivo ?? 'freio', { freio });
        return json({ ok: true, skipped: 'freio_canal', freio });
      }
    }

    // ======== FLUXO CUSTOM (montado no painel — IA configurável): quando o canal está vinculado
    //          a um ia_fluxo_id, o interpretador VENCE o slug de fábrica. Roda DEPOIS de todos os
    //          gates (pausado/idempotência/humano/bot_pode_atuar) e ANTES de botões/mídia/IA — o
    //          vínculo do painel é a intenção explícita mais nova. Sem ia_fluxo_id, nada abaixo muda.
    //          (Áudio aqui ainda não é transcrito: vira resposta vazia → reprompt; transcrição = fase 2.)
    if (iaFluxoId) {
      return await tratarComFluxoCustom({
        admin, conversaId, conv, canal, estado, fluxoId: iaFluxoId, min, max,
        inboundText: body.inbound_text ?? '',
        inboundMsgId: body.inbound_msg_id ?? null, dryRun, logRunner,
      });
    }

    // ---- DESVIO: fluxo determinístico por BOTÕES (canais com fluxo_slug 'botoes*') ----
    // Fica ANTES do áudio e da IA de propósito: NESTE canal o bot NUNCA chama ia.ts (nem a
    // transcrição de áudio, nem a geração). A IA continua no código para os outros canais.
    // Reversível: muda o fluxo_slug do canal (config) ou desliga BOT_BOTOES_ATIVO (env).
    // dry_run continua valendo (o motor simula em vez de enviar).
    if (BOTOES_ATIVO && fluxoEfetivo.startsWith('botoes')) {
      // GATE DE ANÚNCIO: o fluxo de crédito é SÓ pra quem chegou do tráfego de anúncio (1º inbound com
      // `referral` de Click-to-WhatsApp, gravado pelo webhook em mensagens.metadados.referral). Lead novo
      // SEM referral não engata (humano atende). Só gateia na ENTRADA (sem passo salvo) — quem já está no
      // meio segue. Reversível por env (CREDITO_SO_ANUNCIO=nao desliga o gate).
      // Gate SÓ no Cloud (1390): lá o referral de anúncio existe e é o filtro "só tráfego pago". Nos
      // canais Evolution (LUIZA) NÃO há referral — o gate não se aplica e TODO lead novo engata.
      const SO_ANUNCIO = (Deno.env.get('CREDITO_SO_ANUNCIO') ?? 'sim').toLowerCase() !== 'nao';
      const dqBot = (estado.dados_qualificacao ?? {}) as Record<string, unknown>;
      const jaNoFluxo = !!dqBot.passo_botoes;
      if (SO_ANUNCIO && canal?.transporte === 'cloud_api' && !jaNoFluxo) {
        const { data: inbs } = await admin.from('mensagens').select('metadados').eq('conversa_id', conversaId).eq('direcao', 'entrada').limit(50);
        const veioDeAnuncio = (inbs ?? []).some((m: any) => m?.metadados?.referral);
        if (!veioDeAnuncio) {
          await logRunner('fluxo_botoes', 'nao_engatou_sem_referral', { dry_run: dryRun });
          return json({ ok: true, fluxo: 'botoes', skipped: 'sem_referral_anuncio', conversa_id: conversaId });
        }
      }
      return await tratarComBotoes({
        admin, conversaId, conv, canal, estado,
        inboundText: body.inbound_text ?? '', inboundTipo: body.inbound_tipo ?? 'texto',
        inboundMsgId: body.inbound_msg_id ?? null, dryRun, logRunner,
      });
    }

    // ---- DESVIO: fluxos de MÍDIA (caf_video_juros_v1, caf_emprestimo_v1) — roteados por
    //      fluxo_slug via PERFIS_MIDIA. SEM IA e SEM guardrail: a copy é FIXA e aprovada pelo dono
    //      — a do vídeo cita "tem direito de receber valores", que o saidaSuja barraria
    //      (afirma_direito); guardrail é trava de SAÍDA DE IA, não de copy estática. ----
    const perfilMidia = PERFIS_MIDIA[fluxoEfetivo];
    if (perfilMidia) {
      const SO_ANUNCIO = (Deno.env.get('CREDITO_SO_ANUNCIO') ?? 'sim').toLowerCase() !== 'nao';
      const dqV = (estado.dados_qualificacao ?? {}) as Record<string, unknown>;
      const passoMidia = dqV[`passo_${perfilMidia.prefixo}`];
      // GATE DE ANÚNCIO (só Cloud API, onde o referral de Click-to-WhatsApp existe): lead novo que
      // não veio do anúncio não engata — humano atende. Número de teste passa direto.
      if (!ehNumeroTeste && SO_ANUNCIO && canal?.transporte === 'cloud_api' && !passoMidia) {
        const { data: inbs } = await admin.from('mensagens').select('metadados').eq('conversa_id', conversaId).eq('direcao', 'entrada').limit(50);
        const veioDeAnuncio = (inbs ?? []).some((m: any) => m?.metadados?.referral);
        if (!veioDeAnuncio) {
          await logRunner(perfilMidia.logAcao, 'nao_engatou_sem_referral', { dry_run: dryRun });
          return json({ ok: true, fluxo: perfilMidia.prefixo, skipped: 'sem_referral_anuncio', conversa_id: conversaId });
        }
      }
      // MIGRAÇÃO DE FLUXO: lead que já estava NO MEIO do fluxo por botões quando o canal trocou
      // de fluxo_slug TERMINA o trilho antigo — mandar a abertura nova pra quem ia responder o CPF
      // seria recomeçar do zero na cara do cliente. Quem nunca entrou (sem passo_botoes) ou já
      // terminou ('fim') segue no fluxo de mídia normalmente.
      if (BOTOES_ATIVO && !!dqV.passo_botoes && dqV.passo_botoes !== 'fim' && !passoMidia) {
        // o fluxo por botões não conhece formulário: não responde a ele
        if (ehFormulario) {
          await logRunner(perfilMidia.logAcao, 'formulario_ignorado_meio_do_botoes', { dry_run: dryRun });
          return json({ ok: true, fluxo: 'botoes', skipped: 'formulario_meio_do_botoes', conversa_id: conversaId });
        }
        await logRunner(perfilMidia.logAcao, 'continua_no_botoes_meio_do_fluxo', { dry_run: dryRun });
        return await tratarComBotoes({
          admin, conversaId, conv, canal, estado,
          inboundText: body.inbound_text ?? '', inboundTipo: body.inbound_tipo ?? 'texto',
          inboundMsgId: body.inbound_msg_id ?? null, dryRun, logRunner,
        });
      }
      // IRIS: o LEMBRETE não passa pelo motor — o trilho fica onde está; sai só UM texto (ou nada)
      if (irisLembrete) {
        const tpt = (canal?.transporte ?? 'evolution') as string;
        const tptOk = (tpt === 'cloud_api' && !!canal?.cloud_phone_number_id) || (tpt === 'evolution' && !!canal?.instancia_externa);
        return json(await tratarIrisLembrete({
          admin, conversaId, conv, perfil: perfilMidia, estado, dryRun, logRunner,
          tx: tptOk ? enviadorDe(canal) : null,
        }));
      }
      // IRIS: a retomada não passa pelo motor — o trilho fica onde está; sai só o áudio (ou nada)
      if (irisRetomada) {
        return json(await tratarIrisRetomadaRobo({
          admin, conversaId, conv, canal, estado, perfil: perfilMidia, dryRun, logRunner,
          // (canal sem transporte nem chega aqui: tratarIrisRetomadaRobo confere antes de enviar)
          enviarAudio: (destino, base64) => enviadorDe(canal ?? {}).sendWhatsAppAudio(destino, base64, undefined, 'audio/ogg'),
        }));
      }
      return await tratarComVideo({
        admin, conversaId, conv, canal, estado, perfil: perfilMidia,
        copyVideo: perfilMidia.montarCopy(((cfg?.mensagens ?? {}) as Record<string, unknown>)[fluxoEfetivo]),
        min, max,
        inboundText: body.inbound_text ?? '', inboundTipo: body.inbound_tipo ?? 'texto',
        inboundMsgId: body.inbound_msg_id ?? null, dryRun, logRunner,
        retomadaFormulario: body.retomada_formulario === true && body.inbound_tipo === 'formulario',
        timeoutBeneficio,
        inboundAudioB64: body.inbound_audio_b64 ?? null, inboundAudioMime: body.inbound_audio_mime ?? null,
      });
    }

    // ---- áudio: tenta transcrever (Gemini). Sucesso → trata como texto. Falha/sem base64 → comportamento atual (aviso + pausa) ----
    let inboundText = body.inbound_text ?? '';
    if (body.inbound_tipo === 'audio') {
      const temB64 = !!body.inbound_audio_b64;
      const transcrito = body.inbound_audio_b64 ? await transcreverAudio(body.inbound_audio_b64, body.inbound_audio_mime) : null;
      if (transcrito) {
        inboundText = transcrito; // segue o fluxo como se fosse texto
        await logRunner('audio_transcrito', null, { chars: transcrito.length });
      } else {
        // base64 veio mas a transcrição voltou vazia (quota/áudio corrompido/formato) → visível no audit_log,
        // distinto de "áudio grande/não-fiado" (sem base64). Em ambos, cai no aviso+pausa abaixo (nunca silêncio).
        if (temB64) await logRunner('audio_transcricao_falhou', body.inbound_audio_mime ?? null);
        const rows = await enfileirar(admin, conversaId, conv.canal_id, 'audio', [copy.audio], calcularDelays(1, min, max));
        const enviados = await drenar(admin, rows, dryRun, canal, conv);
        const { texto, json: rj } = montarResumo({ dados, canalNome, origem, etapa: estado.etapa, leadQuente: estado.lead_quente, leadQuenteMotivos: estado.lead_quente_motivos ?? [] });
        await admin.rpc('bot_pausar', { p_conversa: conversaId, p_motivo: 'audio', p_resumo_texto: texto, p_resumo_json: rj });
        await logRunner('bot_ignorado', 'audio');
        return json({ ok: true, paused: 'audio', dry_run: dryRun, mensagens: [copy.audio], enviados_reais: enviados });
      }
    }

    // ======== FLUXO POR IA (plano A) — se cair/desligado, segue pro determinístico (plano B) abaixo ========
    if (IA_ATIVA) {
      const respostaIa = await tratarComIA({
        admin, conversaId, conv, canal, estado, dados, copy, min, max,
        inboundText, inboundMsgId: body.inbound_msg_id ?? null, dryRun, canalNome, origem, logRunner,
      }).catch(async (e) => { await logRunner('ia_indisponivel', (e as Error)?.message?.slice(0, 160)); return null; });
      if (respostaIa) return respostaIa;
      // respostaIa === null → IA fora do ar ou guardrail barrou 2x → cai no determinístico (rede de segurança)
    }

    // ---- decide a etapa (DETERMINÍSTICO — rede de segurança) ----
    const etapaAtual = (body.start ? 'inicio' : (estado.etapa === 'ia' ? 'inicio' : estado.etapa)) as Etapa | 'inicio';
    const dec = decideProximo(etapaAtual, inboundText, dados);

    // validação falhou (nome/CPF): reprompt 1x, senão segue com "não informado"
    if (!dec.valid) {
      const reprompts = estado.reprompts ?? 0;
      if (reprompts < 1) {
        const key = dec.reprompt ?? 'generico';
        const rows = await enfileirar(admin, conversaId, conv.canal_id, `reprompt_${etapaAtual}_${reprompts}`, [copy.reprompt[key]], calcularDelays(1, min, max));
        const enviados = await drenar(admin, rows, dryRun, canal, conv);
        await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: etapaAtual, p_dados: {}, p_reprompts: reprompts + 1, p_inbound_msg: body.inbound_msg_id ?? null });
        return json({ ok: true, dry_run: dryRun, etapa: etapaAtual, reprompt: key, mensagens: [copy.reprompt[key]], enviados_reais: enviados });
      }
      // já reprovou 1x: aceita como "não informado" e força avanço
      dec.valid = true; dec.dados = { [`${etapaAtual}_status`]: 'nao_informado' };
      dec.copyKey = etapaAtual === 'aguardando_nome' ? 'apos_banco' : 'apos_cpf'; // segue pedindo próximo passo
    }

    // ---- ações de coleta (nome/CPF/lead quente) ----
    let primeiro = '';
    if (dec.acoes.coletarNome) {
      await admin.rpc('bot_coletar_nome', { p_conversa: conversaId, p_nome: dec.acoes.coletarNome });
      primeiro = primeiroNome(dec.acoes.coletarNome);
    }
    if (dec.acoes.coletarCpf) {
      await admin.rpc('bot_registrar_cpf', { p_conversa: conversaId, p_cpf_digits: dec.acoes.coletarCpf.digits, p_cpf_mascarado: dec.acoes.coletarCpf.mascarado });
    }
    const motivosLQ = Array.from(new Set([...(dec.leadQuenteMotivos ?? []), ...avaliarLeadQuente({ ...dados, ...dec.dados }, inboundText)]));
    if (motivosLQ.length > 0) await admin.rpc('bot_marcar_lead_quente', { p_conversa: conversaId, p_motivos: motivosLQ });

    // ---- monta mensagens do burst ----
    const brutos = dec.copyKey ? (copy[dec.copyKey] as string[]) : [];
    const mensagens = brutos.map((m) => m.replaceAll('{primeiro_nome}', primeiro || 'tudo bem'));

    // ---- enfileira + drena (dry_run => 'simulada', sem envio) ----
    const rows = mensagens.length ? await enfileirar(admin, conversaId, conv.canal_id, dec.copyKey as string, mensagens, calcularDelays(mensagens.length, min, max)) : [];
    const enviados = await drenar(admin, rows, dryRun, canal, conv);

    // ---- avança etapa / conclui ----
    await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: dec.proximaEtapa, p_dados: dec.dados, p_reprompts: 0, p_inbound_msg: body.inbound_msg_id ?? null });

    let resumo: unknown = undefined;
    if (dec.concluir) {
      const dadosFinais = { ...dados, ...dec.dados };
      const lq = motivosLQ.length > 0 || estado.lead_quente;
      const r = montarResumo({ dados: dadosFinais, canalNome, origem, etapa: 'concluido', leadQuente: lq, leadQuenteMotivos: motivosLQ });
      await admin.rpc('bot_concluir', { p_conversa: conversaId, p_resumo_texto: r.texto, p_resumo_json: r.json });
      resumo = r.json;
    }

    await logRunner('bot_respondeu', null, { mensagens: mensagens.length, enviados_reais: enviados, etapa_nova: dec.proximaEtapa });
    return json({
      ok: true, dry_run: dryRun, elegibilidade: eleg,
      etapa_anterior: etapaAtual, etapa_nova: dec.proximaEtapa,
      acoes: dec.acoes, lead_quente_motivos: motivosLQ,
      mensagens, enviados_reais: enviados, resumo,
    });
    } catch (e) {
      await logRunner('bot_falhou', (e as Error)?.message?.slice(0, 200));
      return json({ ok: false, skipped: 'bot_falhou', erro: (e as Error)?.message?.slice(0, 200) }, 200);
    }
    } finally {
      await admin.rpc('bot_release_conversa', { p_conversa: conversaId });
    }
  } catch (e) { return json({ error: (e as Error)?.message ?? 'erro' }, 500); }
}
Deno.serve(atender);

// ---- helpers de outbox ----
async function enfileirar(admin: any, conversaId: string, canalId: string, etapa: string, textos: string[], delays: number[]) {
  const { data, error } = await admin.rpc('bot_enfileirar', { p_conversa: conversaId, p_canal: canalId, p_etapa: etapa, p_textos: textos, p_delays_ms: delays });
  if (error) throw new Error(error.message);
  return (data ?? []) as Array<{ id: string; ordem: number; texto: string; enviar_apos: string }>;
}

async function drenar(admin: any, rows: Array<{ id: string; ordem: number; texto: string; enviar_apos: string }>, dryRun: boolean, canal: any, conv: any): Promise<number> {
  let enviados = 0;
  const ordenadas = [...rows].sort((a, b) => a.ordem - b.ordem);
  // destino (só necessário para envio real)
  let destino: string | null = null;
  if (!dryRun) {
    const { data: ident } = await admin.from('contato_identidades')
      .select('valor_normalizado').eq('contato_id', conv.contato_id).eq('tipo', 'whatsapp')
      .not('valor_normalizado', 'is', null).order('principal', { ascending: false }).limit(1).maybeSingle();
    destino = ident?.valor_normalizado ?? null;
  }
  // transporte do canal decide o caminho de saída (NÃO a existência de instancia_externa): um canal
  // Cloud API sai pela Graph API, um canal Evolution pela instância Baileys. Default 'evolution'.
  const transporte = (canal?.transporte ?? 'evolution') as string;
  for (const row of ordenadas) {
    if (dryRun) { await admin.rpc('bot_registrar_envio', { p_saida: row.id, p_status: 'simulada' }); continue; }
    const espera = new Date(row.enviar_apos).getTime() - Date.now();
    await sleep(espera);
    // pré-checagens: cada bloqueio tem MOTIVO EXPLÍCITO — nunca um 'sem_instancia' mudo para um
    // canal Cloud (o falso motivo de antes). Falha nunca vira silêncio (mesma regra do remarketing).
    const bloqueio = !destino ? 'sem_destino'
      : (transporte === 'cloud_api' && !canal?.cloud_phone_number_id) ? 'sem_phone_number_id'
      : (transporte === 'evolution' && !canal?.instancia_externa) ? 'sem_instancia'
      : (transporte !== 'cloud_api' && transporte !== 'evolution') ? `transporte_nao_suportado:${transporte}`
      : null;
    if (bloqueio) { await admin.rpc('bot_registrar_envio', { p_saida: row.id, p_status: 'falhou', p_erro: bloqueio }); continue; }
    try {
      // enviadorDe roteia por transporte e devolve { key: { id } }; sem id => trata como falha
      // (mesmo critério de aceite do envio manual). O adaptador Cloud lança com a mensagem da Meta
      // (ex.: janela 24h, CLOUD_API_ATIVO off) — que vira o motivo registrado, nunca um silêncio.
      const sent = await enviadorDe(canal).sendText(destino!, row.texto);
      const idExterno = sent?.key?.id ?? null;
      if (!idExterno) throw new Error('sem_id_retorno');
      const { data: msg } = await admin.from('mensagens').insert({
        organizacao_id: conv.organizacao_id, conversa_id: conv.id, direcao: 'saida', tipo: 'texto',
        conteudo: row.texto, autor_id: null, origem: 'bot', status: 'enviada', id_externo: idExterno,
      }).select('id').maybeSingle();
      await admin.rpc('bot_registrar_envio', { p_saida: row.id, p_status: 'enviada', p_mensagem: msg?.id ?? null, p_id_externo: idExterno });
      enviados++;
    } catch (e) {
      await admin.rpc('bot_registrar_envio', { p_saida: row.id, p_status: 'falhou', p_erro: String((e as Error)?.message ?? 'falha_envio').slice(0, 300) });
    }
  }
  return enviados;
}

// ---- histórico da conversa -> mensagens p/ a IA (últimas ~20; só texto do lead e do bot) ----
async function carregarHistorico(admin: any, conversaId: string): Promise<Msg[]> {
  const { data } = await admin.from('mensagens')
    .select('direcao, tipo, conteudo, origem, criado_em').eq('conversa_id', conversaId)
    .eq('tipo', 'texto').order('criado_em', { ascending: true }).limit(40);
  const msgs: Msg[] = [];
  for (const m of (data ?? []) as any[]) {
    if (!m.conteudo) continue;
    if (m.direcao === 'entrada') msgs.push({ role: 'user', content: String(m.conteudo) });
    else if (m.direcao === 'saida' && m.origem === 'bot') msgs.push({ role: 'assistant', content: String(m.conteudo) });
  }
  return msgs.slice(-20);
}

// ---- move a oportunidade para a coluna do funil pelo NOME (PRESENCIAL / REUNIÃO MARCADA / LEAD NOVO) ----
async function moverColunaPorNome(admin: any, oppId: string, nomeColuna: string): Promise<void> {
  const { data: opp } = await admin.from('oportunidades').select('funil_id').eq('id', oppId).maybeSingle();
  if (!opp?.funil_id) return;
  const { data: col } = await admin.from('funil_colunas').select('id')
    .eq('funil_id', opp.funil_id).eq('nome', nomeColuna).eq('arquivada', false).maybeSingle();
  if (col?.id) await admin.from('oportunidades').update({ coluna_id: col.id }).eq('id', oppId);
}

// ======== FLUXO POR BOTÕES: motor determinístico (sem IA) para o canal oficial ========
// Lê o passo atual (dados_qualificacao.passo_botoes) + o toque do lead (payload_id da mensagem
// inbound, que o cloud-webhook já gravou em metadados) e decide a próxima tela via proximoPasso
// (puro). Envia pela Cloud API, ou SIMULA em dry_run. Observável no audit_log (acao='fluxo_botoes')
// e — o toque do lead — na própria tabela mensagens.
// FECHO (4B.2): consultores fixos (ids conferidos na tabela usuarios). Roteamento por gênero:
// mulher -> Matheus; homem -> Giovana/Juliana; ambíguo -> humano decide (sem consultor).
// `cartao` = nome exibido no vCard (com cargo). Feminino p/ Giovana/Juliana, masculino p/ Matheus.
const CONSULTORES = {
  matheus: { id: '4ac197b4-9600-4756-81aa-1ac29280df09', nome: 'Matheus', chave: 'matheus', cartao: 'Consultor Matheus' },
  giovana: { id: 'a31b5fcb-d378-4490-83fe-a47a7c1ee847', nome: 'Giovana', chave: 'giovana', cartao: 'Consultora Giovana' },
  juliana: { id: 'd7e59652-d3eb-4d7d-8830-7fc780701a8e', nome: 'Juliana', chave: 'juliana', cartao: 'Consultora Juliana' },
  luiz: { id: 'd189e143-6cab-49c0-98d3-b030453a3c86', nome: 'Luiz', chave: 'luiz', cartao: 'Consultor Luiz' },
  isadora: { id: '94f9343a-0a9f-4b4f-9bd3-804f5483170c', nome: 'Isadora', chave: 'isadora', cartao: 'Consultora Isadora' },
};
// Nome FIXO exibido no cartão (vCard) do handoff de crédito. O número é sempre o do Murillo (5329,
// vem da tela do motor); a distribuição interna (consultor_roteado) NÃO aparece pro cliente (decisão
// do dono 2026-08-04). Genérico de propósito.
const CARD_ATENDIMENTO_NOME = 'CAF Atendimento';

// Conta atribuições de um consultor até agora (dados_qualificacao.consultor_roteado). Base do rodízio.
async function contarRoteados(admin: any, chave: string): Promise<number> {
  const { count } = await admin.from('bot_conversa_estado')
    .select('conversa_id', { count: 'exact', head: true })
    .eq('dados_qualificacao->>consultor_roteado', chave);
  return count ?? 0;
}
// Rodízio por CONTAGEM: manda o próximo homem pro consultor com MENOS atribuições até agora
// (empate -> Giovana). Alterna G,J,G,J e se auto-corrige. Marca em dados_qualificacao.consultor_roteado.
async function proximoConsultorHomem(admin: any): Promise<{ id: string; nome: string; chave: string; cartao: string }> {
  const g = await contarRoteados(admin, 'giovana');
  const j = await contarRoteados(admin, 'juliana');
  return g <= j ? CONSULTORES.giovana : CONSULTORES.juliana;
}
// Rodízio por CONTAGEM entre os TRÊS (Giovana/Juliana/Matheus) — usado no gênero AMBÍGUO, pra ninguém
// ficar sem dono. Menor contagem vence; empate segue a ordem estável giovana, juliana, matheus.
async function proximoConsultorTres(admin: any): Promise<{ id: string; nome: string; chave: string; cartao: string }> {
  const [g, j, m] = await Promise.all([contarRoteados(admin, 'giovana'), contarRoteados(admin, 'juliana'), contarRoteados(admin, 'matheus')]);
  const counts: Record<string, number> = { giovana: g, juliana: j, matheus: m };
  const ordem = [CONSULTORES.giovana, CONSULTORES.juliana, CONSULTORES.matheus];
  return ordem.reduce((best, c) => (counts[c.chave] < counts[best.chave] ? c : best), ordem[0]);
}

// Resolve o destino do lead + o modo de envio (allowlist/dry_run). Compartilhado pelo fluxo e pelo
// handoff das 48h — UMA fonte da verdade pro "isto sai real ou é simulado".
async function resolverEnvio(admin: any, conv: any, dryRun: boolean): Promise<{ destino: string | null; numeroLiberado: boolean; dryRunEfetivo: boolean }> {
  const { data: ident } = await admin.from('contato_identidades')
    .select('valor_normalizado').eq('contato_id', conv.contato_id).eq('tipo', 'whatsapp')
    .not('valor_normalizado', 'is', null).order('principal', { ascending: false }).limit(1).maybeSingle();
  const destino = ident?.valor_normalizado ?? null;
  const allowlist = (Deno.env.get('CLOUD_BOT_ENVIO_REAL_ALLOWLIST') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const numeroLiberado = !!destino && allowlist.some((a) => chaveTel(a) === chaveTel(destino));
  return { destino, numeroLiberado, dryRunEfetivo: dryRun && !numeroLiberado };
}

// LACUNA DAS 48h: lead abandonou no meio e voltou depois da trava 'conversa_antiga'. Em vez de silêncio,
// faz o handoff (reusa bot_pausar + precisa_humano) e manda 1 balão tranquilizador. A PAUSA é a trava
// anti-repetição: na próxima msg, bot_pode_atuar retorna 'bot_pausado' e esta regra não re-dispara.
async function tratarLeadRetornou48h(p: {
  admin: any; conversaId: string; conv: any; canal: any; dryRun: boolean;
  logRunner: (o: string, m?: string | null, e?: Record<string, unknown>) => Promise<void>;
}): Promise<Response> {
  const { admin, conversaId, conv, canal, dryRun, logRunner } = p;
  const MSG = 'Oi! Um dos nossos consultores já vai te atender. 🙂';   // balão fixo, limpo no guardrail
  const logFluxo = async (evento: string, extra: Record<string, unknown> = {}) => {
    try { await admin.from('audit_log').insert({ usuario_id: null, acao: 'fluxo_botoes', entidade: 'conversas', entidade_id: conversaId, dados_depois: { evento, ...extra }, organizacao_id: conv.organizacao_id }); } catch { /* best-effort */ }
  };
  // handoff pro humano (mecânica existente): pausa + precisa_humano com rótulo lead_retornou_48h.
  try { await admin.rpc('bot_pausar', { p_conversa: conversaId, p_motivo: 'lead_retornou_48h' }); } catch { /* best-effort */ }
  try {
    await admin.from('conversas').update({ precisa_humano: true, precisa_humano_motivo: 'lead_retornou_48h', precisa_humano_em: new Date().toISOString() }).eq('id', conversaId);
  } catch { /* best-effort */ }
  // 1 balão tranquilizador (respeitando dry_run/allowlist como o resto do fluxo).
  const { destino, dryRunEfetivo } = await resolverEnvio(admin, conv, dryRun);
  let enviado = false; let erro: string | null = null;
  if (dryRunEfetivo || !destino) {
    if (!destino) erro = 'sem_destino';
    await logFluxo('mostrar_tela_simulada', { passo_novo: 'lead_retornou_48h', tela: { tipo: 'texto', corpo: MSG }, motivo: erro });
  } else if (((canal?.transporte ?? 'evolution') === 'cloud_api' && !canal?.cloud_phone_number_id)
          || ((canal?.transporte ?? 'evolution') === 'evolution' && !canal?.instancia_externa)
          || ((canal?.transporte ?? 'evolution') !== 'cloud_api' && (canal?.transporte ?? 'evolution') !== 'evolution')) {
    erro = 'transporte_nao_suportado'; await logFluxo('tela_falhou', { erro });
  } else {
    try {
      const sent = await enviadorDe(canal).sendText(destino, MSG);
      const idExterno = sent?.key?.id ?? null;
      if (!idExterno) throw new Error('sem_id_retorno');
      await admin.from('mensagens').insert({ organizacao_id: conv.organizacao_id, conversa_id: conv.id, direcao: 'saida', tipo: 'texto', conteudo: MSG, autor_id: null, origem: 'bot', status: 'enviada', id_externo: idExterno, metadados: { fluxo: 'botoes', tela: { tipo: 'texto', corpo: MSG } } });
      enviado = true;
    } catch (e) { erro = String((e as Error)?.message ?? 'falha_envio').slice(0, 300); await logFluxo('tela_falhou', { erro }); }
  }
  await logFluxo('lead_retornou_48h', { dry_run: dryRunEfetivo, enviado, erro });
  await logRunner('fluxo_botoes', 'lead_retornou_48h', { dry_run: dryRunEfetivo, enviado, erro });
  return json({ ok: true, fluxo: 'botoes', lead_retornou_48h: true, dry_run: dryRunEfetivo, enviado, erro });
}

// FLUXO DE SUPORTE: cliente que já tem dono voltou numa conversa dormente. Mini-menu -> resumo ->
// handoff pro DONO (mantém responsavel_id, NÃO re-roteia). Cooldown de 3h entre conversas + o passo
// 'suporte_fim' barra repetição na mesma conversa. Áudio é bem-vindo (não é fora do trilho).
async function tratarSuporte(p: {
  admin: any; conversaId: string; conv: any; canal: any; estado: any; responsavelId: string;
  inboundText: string; inboundTipo: string; inboundMsgId: string | null; dryRun: boolean;
  logRunner: (o: string, m?: string | null, e?: Record<string, unknown>) => Promise<void>;
}): Promise<Response> {
  const { admin, conversaId, conv, canal, estado, responsavelId, inboundText, inboundTipo, inboundMsgId, dryRun, logRunner } = p;
  const dq = (estado.dados_qualificacao ?? {}) as Record<string, unknown>;
  const passo = (dq.passo_suporte as string | undefined) ?? null;
  const logFluxo = async (evento: string, extra: Record<string, unknown> = {}) => {
    try { await admin.from('audit_log').insert({ usuario_id: null, acao: 'fluxo_botoes', entidade: 'conversas', entidade_id: conversaId, dados_depois: { evento, fluxo: 'suporte', ...extra }, organizacao_id: conv.organizacao_id }); } catch { /* best-effort */ }
  };
  // handoff pro DONO: pausa + precisa_humano (rótulo suporte_cliente). NÃO mexe no responsavel_id.
  const handoff = async (evt: string) => {
    try { await admin.rpc('bot_pausar', { p_conversa: conversaId, p_motivo: 'suporte_cliente' }); } catch { /* best-effort */ }
    try { await admin.from('conversas').update({ precisa_humano: true, precisa_humano_motivo: 'suporte_cliente', precisa_humano_em: new Date().toISOString() }).eq('id', conversaId); } catch { /* best-effort */ }
    await logFluxo(evt);
  };

  // já concluiu o suporte NESTA conversa -> não re-mostra o menu; só reforça o handoff pro dono.
  if (passo === 'suporte_fim') {
    await handoff('suporte_repetido');
    await logRunner('fluxo_botoes', 'suporte_repetido', { dry_run: dryRun });
    return json({ ok: true, fluxo: 'suporte', repetido: true, dry_run: dryRun });
  }

  // COOLDOWN 3h ENTRE conversas (só antes de MOSTRAR o menu): viu o menu há <3h em alguma conversa
  // deste contato? Então não mostra de novo — só passa pro dono. (Repetição na mesma conversa já é
  // barrada pelo passo acima.)
  if (passo === null) {
    const { data: convs } = await admin.from('conversas').select('id').eq('contato_id', conv.contato_id);
    const ids = (convs ?? []).map((c: any) => c.id);
    let cooldown = false;
    if (ids.length) {
      const { data: estados } = await admin.from('bot_conversa_estado').select('dados_qualificacao').in('conversa_id', ids);
      const limite = Date.now() - 3 * 3600 * 1000;
      cooldown = (estados ?? []).some((e: any) => { const t = e?.dados_qualificacao?.suporte_menu_em; return t && new Date(t).getTime() >= limite; });
    }
    if (cooldown) {
      await handoff('suporte_cooldown');
      await logRunner('fluxo_botoes', 'suporte_cooldown', { dry_run: dryRun });
      return json({ ok: true, fluxo: 'suporte', cooldown: true, dry_run: dryRun });
    }
  }

  // nome do cliente (contato) + nome do consultor DONO (responsavel_id)
  const { data: ct } = await admin.from('contatos').select('nome').eq('id', conv.contato_id).maybeSingle();
  const { data: dono } = await admin.from('usuarios').select('nome').eq('id', responsavelId).maybeSingle();
  const primeiroNome = ((ct?.nome ?? '').trim().split(/\s+/)[0]) || 'tudo bem';
  const consultor = ((dono?.nome ?? '').trim().split(/\s+/)[0]) || 'um consultor';

  // o toque do lead (id do botão) vem em mensagens.metadados.payload_id
  let toqueId: string | null = null;
  if (inboundMsgId) {
    const { data: m } = await admin.from('mensagens').select('metadados').eq('id', inboundMsgId).maybeSingle();
    toqueId = ((m?.metadados ?? {}) as Record<string, unknown>).payload_id as string | undefined ?? null;
  }
  const ehAudio = inboundTipo === 'audio';
  const r = proximoPassoSuporte(passo, { texto: inboundText || '', ehAudio, toqueId }, { primeiroNome, consultor }, dq);
  await logFluxo('suporte_entrada', { passo_atual: passo, texto: inboundText || null, eh_audio: ehAudio, decisao: r.acao });
  if (r.acao === 'nada') { await logRunner('fluxo_botoes', `suporte_${r.motivo}`, { dry_run: dryRun }); return json({ ok: true, fluxo: 'suporte', motivo: r.motivo, dry_run: dryRun }); }

  // guardrail (defesa em profundidade) — nenhum balão pode citar valor/%/prazo/promessa.
  const suja = r.telas.flatMap((t) => ('corpo' in t ? [{ corpo: t.corpo, v: saidaSuja(t.corpo) }] : [])).find((x) => x.v);
  if (suja) { await logFluxo('guardrail_bloqueou', { violacao: suja.v }); await logRunner('fluxo_botoes', 'suporte_guardrail_bloqueou', { dry_run: dryRun }); return json({ ok: true, fluxo: 'suporte', bloqueado: suja.v }); }

  // envia/simula (respeitando dry_run/allowlist como o resto)
  const { destino, dryRunEfetivo } = await resolverEnvio(admin, conv, dryRun);
  let enviados = 0; let erro: string | null = null;
  if (dryRunEfetivo || !destino) {
    if (!destino) erro = 'sem_destino';
    for (let i = 0; i < r.telas.length; i++) await logFluxo('mostrar_tela_simulada', { ordem: i, passo_novo: r.passoNovo, tela: r.telas[i], motivo: erro });
  } else if (((canal?.transporte ?? 'evolution') === 'cloud_api' && !canal?.cloud_phone_number_id)
          || ((canal?.transporte ?? 'evolution') === 'evolution' && !canal?.instancia_externa)
          || ((canal?.transporte ?? 'evolution') !== 'cloud_api' && (canal?.transporte ?? 'evolution') !== 'evolution')) {
    erro = 'transporte_nao_suportado'; await logFluxo('tela_falhou', { erro });
  } else {
    const tx = enviadorDe(canal);
    for (let i = 0; i < r.telas.length; i++) {
      if (i > 0) await sleep(1000);
      const tela = r.telas[i];
      // Evolution (sem botões): o menu de suporte vira texto; Cloud envia o botão de verdade.
      const textoTela = tx.ehCloud ? (tela as { corpo: string }).corpo : telaComoTexto(tela);
      try {
        const sent = (tx.ehCloud && tela.tipo === 'botoes')
          ? await tx.sendBotoes(destino, tela.corpo, tela.botoes.map((b) => ({ id: b.id, titulo: b.titulo })))
          : await tx.sendText(destino, textoTela);
        const idExterno = sent?.key?.id ?? null;
        if (!idExterno) throw new Error('sem_id_retorno');
        await admin.from('mensagens').insert({ organizacao_id: conv.organizacao_id, conversa_id: conv.id, direcao: 'saida', tipo: 'texto', conteudo: textoTela, autor_id: null, origem: 'bot', status: 'enviada', id_externo: idExterno, metadados: { fluxo: 'suporte', tela } });
        enviados++;
      } catch (e) { erro = String((e as Error)?.message ?? 'falha_envio').slice(0, 300); await logFluxo('tela_falhou', { ordem: i, erro }); break; }
    }
  }

  // fim do suporte -> handoff pro dono (pausa + precisa_humano), mantendo o responsavel_id.
  if (r.acoes?.finalizarSuporte) await handoff('suporte_concluido');

  // persiste o passo + (na 1ª vez) o timestamp do menu pro cooldown + a qualificação.
  const entrouNoMenu = passo === null;
  await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: estado.etapa, p_dados: { passo_suporte: r.passoNovo, ultimas_opcoes: opcoesDaTela(r.telas), ...(entrouNoMenu ? { suporte_menu_em: new Date().toISOString() } : {}), ...(r.acoes?.salvarQualificacao ?? {}) }, p_reprompts: 0, p_inbound_msg: inboundMsgId });
  await logRunner('fluxo_botoes', `suporte_${r.passoNovo}`, { dry_run: dryRunEfetivo, baloes: r.telas.length, enviados, erro });
  return json({ ok: true, fluxo: 'suporte', passo_novo: r.passoNovo, baloes: r.telas.length, enviados, erro, dry_run: dryRunEfetivo });
}

async function tratarComBotoes(p: {
  admin: any; conversaId: string; conv: any; canal: any; estado: any;
  inboundText: string; inboundTipo: string; inboundMsgId: string | null; dryRun: boolean;
  logRunner: (o: string, m?: string | null, e?: Record<string, unknown>) => Promise<void>;
}): Promise<Response> {
  const { admin, conversaId, conv, canal, estado, inboundText, inboundTipo, inboundMsgId, dryRun, logRunner } = p;
  const logFluxo = async (evento: string, extra: Record<string, unknown> = {}) => {
    try {
      await admin.from('audit_log').insert({
        usuario_id: null, acao: 'fluxo_botoes', entidade: 'conversas', entidade_id: conversaId,
        dados_depois: { evento, dry_run: dryRun, ...extra }, organizacao_id: conv.organizacao_id,
      });
    } catch { /* log best-effort: nunca quebra o fluxo */ }
  };

  const dq = (estado.dados_qualificacao ?? {}) as Record<string, unknown>;
  const passoAtual = (dq.passo_botoes as string | undefined) ?? null;
  const tentativas = Number(dq.tentativas ?? 0) || 0;   // contador do passo (zera ao avançar)
  // o toque do lead: o id do botão/lista fica em mensagens.metadados.payload_id (gravado pelo webhook)
  let toqueId: string | null = null;
  if (inboundMsgId) {
    const { data: m } = await admin.from('mensagens').select('metadados').eq('id', inboundMsgId).maybeSingle();
    toqueId = ((m?.metadados ?? {}) as Record<string, unknown>).payload_id as string | undefined ?? null;
  }
  const ehAudio = inboundTipo === 'audio';
  // __canal_transporte: hint transiente pro motor decidir o FECHO (Cloud → cartão Murillo; Evolution/LUIZA
  // → sem cartão, atendido no próprio número). NÃO é persistido (só entra no dados de leitura do motor).
  const pendente = lerPendente<Tela>(dq.envio_pendente_botoes);
  const rMotor = proximoPasso(passoAtual, { texto: inboundText || '', ehAudio, toqueId }, tentativas, { ...dq, __canal_transporte: canal?.transporte });
  // PERGUNTA PENDENTE (envio_pendente.ts): resposta que não avança vira REENVIO da tela que não saiu.
  const reemite = rMotor.acao === 'enviar' && deveReemitir(pendente, passoAtual, avancouBotoes(rMotor, passoAtual));
  const r: ResultadoPasso = reemite
    ? { acao: 'enviar', telas: pendente!.telas, passoNovo: passoAtual!, tentativas, encerra: false }
    : rMotor;
  await logFluxo('entrada_recebida', { passo_atual: passoAtual, toque_id: toqueId, texto: inboundText || null, eh_audio: ehAudio, tentativas_antes: tentativas, decisao: r.acao, ...(reemite ? { reemite_pendente: pendente!.passo, falhas_antes: pendente!.falhas } : {}) });

  if (r.acao === 'nada') {
    await logRunner('fluxo_botoes', r.motivo, { dry_run: dryRun });
    return json({ ok: true, fluxo: 'botoes', dry_run: dryRun, skipped: r.motivo, passo_atual: passoAtual });
  }

  // BANNER: imagem promocional anteposta SÓ na abertura inicial (não em re-prompt), canal Cloud, com
  // CREDITO_BANNER_URL setada. A Meta baixa a URL pública sozinha (sendMedia image por link). Enviado
  // ANTES dos balões, no ramo de envio real abaixo (e só logado em dry_run).
  const ehAberturaInicial = passoAtual == null && r.passoNovo === 'aguardando_abertura';
  const bannerUrl = (Deno.env.get('CREDITO_BANNER_URL') ?? '').trim();
  const ehCloudCanal = (canal?.transporte ?? 'evolution') === 'cloud_api';
  const deveBanner = ehAberturaInicial && ehCloudCanal && !!bannerUrl;

  // ---- TRAVA de conteúdo (defesa em profundidade): nenhum balão pode citar valor/%/prazo/promessa.
  //      O texto das telas é FIXO e já respeita as travas; isto barra um erro FUTURO de conteúdo
  //      antes de qualquer envio/simulação. Reusa o mesmo guardrail da IA (saidaSuja). ----
  const suja = r.telas.flatMap((t) => ('corpo' in t ? [{ corpo: t.corpo, v: saidaSuja(t.corpo) }] : [])).find((x) => x.v);
  if (suja) {
    await logFluxo('guardrail_bloqueou', { passo_novo: r.passoNovo, violacao: suja.v, corpo: suja.corpo.slice(0, 200) });
    await logRunner('fluxo_botoes', 'guardrail_bloqueou', { dry_run: dryRun, violacao: suja.v });
    return json({ ok: true, fluxo: 'botoes', dry_run: dryRun, bloqueado: suja.v, passo_atual: passoAtual });
  }

  // ---- AÇÕES de estado (guardar nome/CPF). Rodam também em dry_run: o fluxo AVANÇA de estado
  //      (passo/nome/CPF ficam salvos pra a próxima mensagem continuar) — só o ENVIO é simulado.
  //      CPF vai pelo bot_registrar_cpf: completo só em contatos.cpf, mascarado em dados_qualificacao. ----
  if (r.acoes?.salvarNome) {
    try { await admin.rpc('bot_coletar_nome', { p_conversa: conversaId, p_nome: r.acoes.salvarNome }); } catch { /* best-effort */ }
    await logFluxo('salvou_nome', { primeiro: r.acoes.salvarNome.split(/\s+/)[0] ?? '' });
  }
  if (r.acoes?.salvarCpf) {
    try { await admin.rpc('bot_registrar_cpf', { p_conversa: conversaId, p_cpf_digits: r.acoes.salvarCpf.digits, p_cpf_mascarado: r.acoes.salvarCpf.mascarado }); } catch { /* best-effort */ }
    await logFluxo('salvou_cpf', { cpf_mascarado: r.acoes.salvarCpf.mascarado });   // nunca o CPF cru
  }
  // salvarQualificacao NÃO tem RPC dedicada: os pares chave→valor são persistidos no MERGE do
  // bot_avancar_etapa (p_dados) logo abaixo. Aqui só registramos pra observabilidade.
  if (r.acoes?.salvarQualificacao) {
    await logFluxo('salvou_qualificacao', { dados: r.acoes.salvarQualificacao });
  }

  // ---- FECHO (4B.2): resolve o consultor ANTES de enviar (o cartão vCard precisa do NOME dele).
  //      mulher -> Matheus; homem -> rodízio Giovana/Juliana; ambíguo -> sem consultor (humano decide,
  //      cartão sai como "CAF – Assessoria"). A ATRIBUIÇÃO no banco acontece depois do envio. ----
  let consultorFinal: { id: string; nome: string; chave: string; cartao: string } | null = null;
  let conversaJaTemDono = false;
  let finalizarDados: Record<string, unknown> = {};
  if (r.acoes?.finalizar) {
    const g = r.acoes.finalizar.genero;
    // Distribuição: decidida no BANCO (RPC bot_rotear_consultor): mulher -> Matheus; homem ->
    // Giovana/Juliana alternando; ambíguo -> menor placar. Placar é DO DIA (fuso SP), com teto
    // de +3 sobre quem tem menos e trava de nunca sobrescrever atendente já definido.
    // Fallback = régua local antiga (all-time), pro fecho nunca ficar sem dono se a RPC cair.
    try {
      const { data, error } = await admin.rpc('bot_rotear_consultor', { p_conversa: conversaId, p_genero: g });
      if (error) throw error;
      const rot = Array.isArray(data) ? data[0] : data;
      if (rot?.ja_tinha_atendente) conversaJaTemDono = true;
      else consultorFinal = (CONSULTORES as Record<string, typeof CONSULTORES.matheus>)[rot?.consultor_chave ?? ''] ?? null;
    } catch {
      if (g === 'mulher') consultorFinal = CONSULTORES.matheus;
      else if (g === 'homem') consultorFinal = await proximoConsultorHomem(admin);
      else consultorFinal = await proximoConsultorTres(admin);
    }
    const roteamento = conversaJaTemDono ? 'ja_tinha_dono' : (consultorFinal ? 'auto' : 'indefinido');
    // Cartão: NOME genérico fixo (o número é sempre o do Murillo, vem da tela do motor). A distribuição
    // interna fica só no responsavel_id — não aparece no vCard. (Fallback p/ preferências antigas.)
    const nomeCartao = r.acoes.finalizar.preferencia === 'contato_murillo' ? CARD_ATENDIMENTO_NOME : (consultorFinal?.cartao ?? 'CAF – Assessoria');
    for (const t of r.telas) if (t.tipo === 'contato') t.nome = nomeCartao;
    finalizarDados = { genero: g, preferencia: r.acoes.finalizar.preferencia, roteamento,
      ...(consultorFinal ? { consultor_roteado: consultorFinal.chave } : {}),
      // handoff_em: marca o instante do handoff pro cron credito-nudge medir os +5/+10/+15 min.
      ...(r.acoes.finalizar.preferencia === 'contato_murillo' ? { handoff_em: new Date().toISOString() } : {}) };
    await logFluxo('roteou_fecho', finalizarDados);
  }

  // ---- destino + ALLOWLIST de envio real (trava de teste). Por padrão o dry_run global vale pra
  //      TODOS. Um número na CLOUD_BOT_ENVIO_REAL_ALLOWLIST (e SÓ ele) tem o envio real ligado;
  //      qualquer outro continua simulado. Allowlist vazia = dry_run total (default seguro).
  //      Comparo por chave canônica; se não casar, fica dry (falha pro lado seguro). ----
  const { destino, numeroLiberado, dryRunEfetivo } = await resolverEnvio(admin, conv, dryRun);
  await logFluxo('modo_envio', { destino_chave: destino ? chaveTel(destino) : null, numero_liberado: numeroLiberado, dry_run_global: dryRun, dry_run_efetivo: dryRunEfetivo });

  // ---- mostra a SEQUÊNCIA de balões: SIMULA em dry_run_efetivo (só loga cada um), envia caso contrário ----
  let enviados = 0; let erro: string | null = null;
  const entregue: boolean[] = r.telas.map(() => false);   // tela i chegou ao transporte (tem id)
  if (dryRunEfetivo) {
    if (deveBanner) await logFluxo('banner_simulado', { url: bannerUrl });
    for (let i = 0; i < r.telas.length; i++) await logFluxo('mostrar_tela_simulada', { ordem: i, passo_novo: r.passoNovo, tela: r.telas[i] });
  } else {
    const transporte = (canal?.transporte ?? 'evolution') as string;
    // A campanha por BOTÕES (Cloud API) envia botões/lista/vCard; a campanha por TEXTO (Evolution,
    // ex.: LUIZA) roda o MESMO fluxo mas renderiza cada tela como texto (telaComoTexto). Só o
    // transporte desconhecido é bloqueio — motivo explícito, nunca silêncio (regra do remarketing).
    const bloqueio = !destino ? 'sem_destino'
      : (transporte === 'cloud_api' && !canal?.cloud_phone_number_id) ? 'sem_phone_number_id'
      : (transporte === 'evolution' && !canal?.instancia_externa) ? 'sem_instancia'
      : (transporte !== 'cloud_api' && transporte !== 'evolution') ? `transporte_nao_suportado:${transporte}`
      : null;
    if (bloqueio) {
      erro = bloqueio;
      await logFluxo('tela_falhou', { passo_novo: r.passoNovo, erro });
    } else {
      const tx = enviadorDe(canal);
      // BANNER antes dos balões (Cloud + abertura inicial): a Meta baixa a URL pública sozinha. Usa o 1º
      // balão (a SAUDAÇÃO) como LEGENDA → imagem + saudação viram UMA mensagem. Best-effort: se falhar, o
      // fluxo segue e a saudação sai normal (não pulamos o balão 0). Só pula o balão 0 se o banner SAIU.
      let pulaPrimeiro = false;
      if (deveBanner) {
        const legenda = (r.telas[0]?.tipo === 'texto') ? (r.telas[0] as { corpo: string }).corpo : undefined;
        try {
          const b = await tx.sendMedia(destino!, 'image', 'image/jpeg', bannerUrl, 'banner.jpg', legenda);
          const idB = b?.key?.id ?? null;
          if (idB) {
            pulaPrimeiro = !!legenda;   // a saudação foi como legenda: não repetir como balão
            if (pulaPrimeiro) entregue[0] = true;
            await admin.from('mensagens').insert({
              organizacao_id: conv.organizacao_id, conversa_id: conv.id, direcao: 'saida', tipo: 'imagem',
              conteudo: legenda ?? '📷', autor_id: null, origem: 'bot', status: 'enviada', id_externo: idB,
              metadados: { fluxo: 'botoes', etapa: 'banner', url: bannerUrl },
            });
          }
          await logFluxo('banner_enviado', { id_externo: idB, com_legenda: !!legenda });
          await sleep(1000);
        } catch (e) {
          await logFluxo('banner_falhou', { erro: String((e as Error)?.message ?? 'falha').slice(0, 200) });
        }
      }
      for (let i = (pulaPrimeiro ? 1 : 0); i < r.telas.length; i++) {
        if (i > 0) await sleep(1000);   // respiro entre balões: chega como conversa, não bloco único
        const tela = r.telas[i];
        // transporte SEM interativos (Evolution): toda tela vira texto; a decisão do fluxo é a mesma.
        const textoTela = tx.ehCloud ? null : telaComoTexto(tela);
        try {
          let sent: { key?: { id?: string } };
          if (!tx.ehCloud) sent = await tx.sendText(destino!, textoTela!);
          else if (tela.tipo === 'botoes') sent = await tx.sendBotoes(destino!, tela.corpo, tela.botoes.map((b) => ({ id: b.id, titulo: b.titulo })));
          else if (tela.tipo === 'lista') sent = await tx.sendLista(destino!, tela.corpo, tela.tituloBotao, tela.secoes.map((s) => ({ titulo: s.titulo, itens: s.itens })));
          else if (tela.tipo === 'contato') sent = await tx.sendContato(destino!, tela.nome, tela.telefone);
          else sent = await tx.sendText(destino!, tela.corpo);
          const idExterno = sent?.key?.id ?? null;
          if (!idExterno) throw new Error('sem_id_retorno');
          entregue[i] = true;
          const conteudoTela = textoTela ?? (tela.tipo === 'contato' ? `📇 ${tela.nome} — ${tela.telefone}` : tela.corpo);
          await admin.from('mensagens').insert({
            organizacao_id: conv.organizacao_id, conversa_id: conv.id, direcao: 'saida', tipo: 'texto',
            conteudo: conteudoTela, autor_id: null, origem: 'bot', status: 'enviada', id_externo: idExterno,
            metadados: { fluxo: 'botoes', tela, ...(reemite ? { reenvio_pendente: true } : {}) },
          });
          enviados++;
          await logFluxo('tela_enviada', { ordem: i, tela, id_externo: idExterno });
        } catch (e) {
          erro = String((e as Error)?.message ?? 'falha_envio').slice(0, 300);
          await logFluxo('tela_falhou', { ordem: i, tela, erro });
          break;   // parou num balão: não segue derramando os próximos
        }
      }
    }
  }

  // ---- TRAVA "pergunta que não saiu" (envio_pendente.ts) — mesma regra do fluxo de mídia. Abertura
  //      que não saiu nada: sem passo_botoes e sem abertura_em (o credito-nudge ancora em abertura_em
  //      e cutucaria quem nunca recebeu a abertura). ----
  const pend = decidirPendencia({
    passoAtual, passoNovo: r.passoNovo, telas: r.telas, entregue, envioReal: !dryRunEfetivo, erro,
    passosQueEsperam: PASSOS_ESPERAM_BOTOES, botSaiDeCena: !!(r.escalarHumano || r.acoes?.finalizar || r.encerra),
    pendenteAnterior: pendente, agoraIso: new Date().toISOString(),
  });
  if (pend.falhou) {
    await logFluxo('envio_falhou', {
      passo_atual: passoAtual, passo_novo: r.passoNovo, erro, enviados, baloes: r.telas.length, reemissao: reemite,
      passo_gravado: !pend.naoGravarPasso,
      pendente: pend.pendente ? { passo: pend.pendente.passo, telas: pend.pendente.telas.length, falhas: pend.pendente.falhas } : null,
    });
  }
  if (pend.naoGravarPasso) {
    await logRunner('fluxo_botoes', 'envio_falhou_abertura', { dry_run: dryRunEfetivo, baloes: r.telas.length, enviados, erro });
    return json({ ok: true, fluxo: 'botoes', dry_run: dryRunEfetivo, passo_novo: passoAtual, passo_gravado: false, baloes: r.telas.length, enviados, erro });
  }

  // ---- SAIU DO TRILHO 2x: para o bot NESTA conversa E acende "precisa de humano" no painel.
  //      Reusa os mesmos mecanismos da IA: bot_pausar (bot_pode_atuar passa a bloquear) +
  //      conversas.precisa_humano (o card do WhatsApp já mostra o alerta). Vale em dry_run também —
  //      é decisão de estado, não mensagem ao cliente (o balão tranquilizador é simulado). ----
  if (r.escalarHumano) {
    // rótulo derivado do passo (ask_nome / ask_cpf) — o MECANISMO é o mesmo; só o motivo fica honesto.
    const motivoEscala = `fluxo_botoes_${r.passoNovo}`;
    try { await admin.rpc('bot_pausar', { p_conversa: conversaId, p_motivo: 'fluxo_botoes_precisa_humano' }); } catch { /* best-effort */ }
    try {
      await admin.from('conversas').update({
        precisa_humano: true, precisa_humano_motivo: motivoEscala, precisa_humano_em: new Date().toISOString(),
      }).eq('id', conversaId);
    } catch { /* best-effort */ }
    await logFluxo('sinalizou_humano', { passo: r.passoNovo, motivo: `${r.passoNovo}_2_tentativas` });
  }

  // ---- FECHO: grava o RESPONSÁVEL e faz o HANDOFF. Consultor definido -> contatos.responsavel_id
  //      (o trigger propaga pro conversas.atendente_id, o card mostra o consultor) + bot_pausar
  //      (para o bot / handoff pro humano). Ambíguo -> precisa_humano (sem consultor, humano escolhe
  //      quem assume). Os balões (cartão inclusive) já foram enviados ACIMA, então a pausa não os corta. ----
  if (r.acoes?.finalizar) {
    if (consultorFinal) {
      try { await admin.from('contatos').update({ responsavel_id: consultorFinal.id }).eq('id', conv.contato_id); } catch { /* best-effort */ }
      try { await admin.rpc('bot_pausar', { p_conversa: conversaId, p_motivo: 'humano_assumiu' }); } catch { /* best-effort */ }
    } else if (conversaJaTemDono) {
      // conversa já tem atendente humano: NÃO mexe na atribuição; só pausa o bot (fluxo acabou).
      try { await admin.rpc('bot_pausar', { p_conversa: conversaId, p_motivo: 'humano_assumiu' }); } catch { /* best-effort */ }
    } else {
      try {
        await admin.from('conversas').update({
          precisa_humano: true, precisa_humano_motivo: 'fluxo_botoes_roteamento_indefinido', precisa_humano_em: new Date().toISOString(),
        }).eq('id', conversaId);
      } catch { /* best-effort */ }
    }
  }

  // ---- avança o passo + contador. bot_avancar_etapa faz MERGE em dados_qualificacao e grava
  //      ultimo_inbound_msg_id (idempotência). p_etapa recebe o valor ATUAL (a coluna etapa tem
  //      CHECK e não aceita 'botoes'; o passo real vive em dados_qualificacao.passo_botoes).
  //      'tentativas' é o contador do passo — zera sozinho quando o passoNovo é diferente. ----
  // ultimas_opcoes: ids das opções da tela recém-mostrada (canal por texto: "1"/"2" viram a opção certa
  // no próximo turno). Sempre gravado (mesmo []) pra não sobrar lista velha de uma tela anterior.
  await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: estado.etapa, p_dados: { passo_botoes: r.passoNovo, tentativas: r.tentativas, ultimas_opcoes: opcoesDaTela(r.telas), ...(ehAberturaInicial ? { abertura_em: new Date().toISOString() } : {}), ...(r.acoes?.salvarQualificacao ?? {}), ...((pend.pendente || pendente) ? { envio_pendente_botoes: pend.pendente } : {}), ...finalizarDados }, p_reprompts: 0, p_inbound_msg: inboundMsgId });

  await logRunner('fluxo_botoes', r.passoNovo, { dry_run: dryRunEfetivo, baloes: r.telas.length, enviados, erro, tentativas: r.tentativas, escalou: !!r.escalarHumano, encerra: r.encerra, envio_falhou: pend.falhou, pendente: !!pend.pendente, reemitiu: reemite });
  return json({ ok: true, fluxo: 'botoes', dry_run: dryRunEfetivo, passo_novo: r.passoNovo, baloes: r.telas.length, enviados, erro, tentativas: r.tentativas, escalou: !!r.escalarHumano, pendente: !!pend.pendente });
}

// ======== FLUXO POR IA: gera resposta, passa pelo GUARDRAIL, persiste estado, roteia desfecho ========
// Retorna a Response quando responde; retorna null quando a IA cai ou o guardrail barra 2x
// (o chamador então usa o copy determinístico — a máquina de estados é a REDE DE SEGURANÇA).
async function tratarComIA(p: {
  admin: any; conversaId: string; conv: any; canal: any; estado: any; dados: Record<string, unknown>;
  copy: Copy; min: number; max: number; inboundText: string; inboundMsgId: string | null; dryRun: boolean;
  canalNome: string; origem: string; logRunner: (o: string, m?: string | null, e?: Record<string, unknown>) => Promise<void>;
}): Promise<Response | null> {
  const { admin, conversaId, conv, canal, estado, dados, min, max, inboundText, inboundMsgId, dryRun, canalNome, origem, logRunner } = p;

  // 1) histórico -> messages (+ inbound atual se ainda não estiver lá)
  const messages = await carregarHistorico(admin, conversaId);
  if (inboundText && (!messages.length || messages[messages.length - 1].content !== inboundText)) {
    messages.push({ role: 'user', content: inboundText });
  }
  if (!messages.length) messages.push({ role: 'user', content: 'Oi' }); // seed p/ abertura

  // 2) contexto (não repetir o que já sabe)
  const ctx: string[] = [];
  if (dados.nome_completo) ctx.push(`nome=${dados.nome_completo}`);
  if (dados.cpf_mascarado) ctx.push('cpf=ja_informado');
  if (dados.banco) ctx.push(`banco=${dados.banco}`);
  if (Array.isArray(dados.financeiras) && (dados.financeiras as string[]).length) ctx.push(`financeiras=${(dados.financeiras as string[]).join('/')}`);
  const system = systemMatheo(ctx.join(', ') || null);

  // 3) gera (Claude p/ difícil, Gemini p/ simples). Se ambos caírem, LANÇA -> chamador cai no determinístico.
  const dificil = pareceDificil(inboundText, dados, messages);
  let resposta = await gerarResposta({ messages, system, dificil });

  // 4) GUARDRAIL: separa texto/estado; sujo -> regenera 1x; ainda sujo -> descarta (null -> determinístico)
  let { texto, estado: est } = parseEstado(resposta);
  let violou = saidaSuja(texto);
  if (violou) {
    await logRunner('bot_guardrail', violou, { tentativa: 1, texto: texto.slice(0, 200) });
    const reforco = system + `\n\n⚠️ Você violou uma trava (${violou}): nunca cite valores, percentuais, prazos ou garantias. Reescreva sem isso.`;
    resposta = await gerarResposta({ messages, system: reforco, dificil: true });
    ({ texto, estado: est } = parseEstado(resposta));
    violou = saidaSuja(texto);
    if (violou) { await logRunner('bot_guardrail', violou, { tentativa: 2, descartado: true, texto: texto.slice(0, 200) }); return null; }
  }

  // 5) merge estado -> dados (SEM CPF cru: PII só via bot_registrar_cpf)
  const merge: Record<string, unknown> = {};
  if (est?.nome_completo) merge.nome_completo = est.nome_completo;
  if (est?.genero) merge.genero = est.genero;
  if (est?.banco) merge.banco = est.banco;
  if (Array.isArray(est?.financeiras) && est!.financeiras!.length) merge.financeiras = est!.financeiras;
  if (typeof est?.tem_emprestimo === 'boolean') merge.tem_emprestimo = est!.tem_emprestimo;
  if (typeof est?.interesse === 'boolean') merge.interesse = est!.interesse;
  if (est?.desfecho) merge.desfecho = est.desfecho;
  if (est?.dia_horario) merge.dia_horario = est.dia_horario;
  if (est?.resumo) merge.resumo = est.resumo;

  // 6) coletas (nome cria opp; cpf grava PII no contato + mascarado no estado)
  if (est?.nome_completo && validarNome(est.nome_completo)) {
    await admin.rpc('bot_coletar_nome', { p_conversa: conversaId, p_nome: est.nome_completo.trim() });
  }
  if (est?.cpf) {
    const cpf = extrairCpf(est.cpf);
    if (cpf.valido) await admin.rpc('bot_registrar_cpf', { p_conversa: conversaId, p_cpf_digits: cpf.digits, p_cpf_mascarado: cpf.mascarado });
  }

  // 7) lead quente: financeira-chave OU aceitou o presencial
  const fins = (Array.isArray(est?.financeiras) ? est!.financeiras! : []).map((s) => String(s).toLowerCase());
  const motivosLQ: string[] = [];
  if (fins.includes('agibank')) motivosLQ.push('citou_agibank');
  if (fins.includes('bmg')) motivosLQ.push('citou_bmg');
  if (fins.includes('facta')) motivosLQ.push('citou_facta');
  if (est?.desfecho === 'escritorio') motivosLQ.push('quer_presencial');
  if (motivosLQ.length) await admin.rpc('bot_marcar_lead_quente', { p_conversa: conversaId, p_motivos: motivosLQ });

  // 8) avança etapa 'ia' + merge + inbound (idempotência)
  await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: 'ia', p_dados: merge, p_reprompts: 0, p_inbound_msg: inboundMsgId });

  // 9) balões -> outbox (etapa ÚNICA por turno p/ não colidir no unique(conversa,etapa,ordem)) -> drena
  const baloes = texto.split(/\s*\|\|\s*/).map((s) => s.trim()).filter(Boolean).slice(0, 4);
  const tag = `ia_${inboundMsgId ?? Date.now()}`;
  const rows = baloes.length ? await enfileirar(admin, conversaId, conv.canal_id, tag, baloes, calcularDelays(baloes.length, min, max)) : [];
  const enviados = await drenar(admin, rows, dryRun, canal, conv);

  // 10) oportunidade + resumo: relê estado fresco (nome/cpf/opp já persistidos pelas RPCs acima)
  const { data: estFresh } = await admin.from('bot_conversa_estado').select('oportunidade_id, dados_qualificacao').eq('conversa_id', conversaId).maybeSingle();
  const oppId = estFresh?.oportunidade_id ?? null;
  const dadosFinais = (estFresh?.dados_qualificacao ?? { ...dados, ...merge }) as Record<string, unknown>;
  if (oppId && (est?.banco || fins.length)) {
    const patch: Record<string, unknown> = {};
    if (est?.banco) patch.instituicao = est.banco;      // banco -> instituicao
    if (fins.length) patch.etiquetas = fins;            // financeiras -> etiquetas
    if (Object.keys(patch).length) await admin.from('oportunidades').update(patch).eq('id', oppId);
  }

  // 11) desfecho / opt-out / humano
  if (est?.optout) {
    await admin.rpc('bot_pausar', { p_conversa: conversaId, p_motivo: 'optout' });
    await logRunner('bot_respondeu', 'optout', { mensagens: baloes.length, enviados_reais: enviados });
    return json({ ok: true, dry_run: dryRun, etapa_nova: 'ia', desfecho: 'optout', mensagens: baloes, enviados_reais: enviados });
  }
  if (est?.desfecho === 'atendente' || est?.quer_humano) {
    if (oppId) await moverColunaPorNome(admin, oppId, 'LEAD NOVO');
    await admin.from('conversas').update({ precisa_humano: true, precisa_humano_motivo: 'bot_encaminhou', precisa_humano_em: new Date().toISOString() }).eq('id', conversaId);
    await logRunner('bot_respondeu', 'encaminhou_humano', { mensagens: baloes.length, enviados_reais: enviados });
    return json({ ok: true, dry_run: dryRun, etapa_nova: 'ia', desfecho: 'atendente', mensagens: baloes, enviados_reais: enviados });
  }
  if (est?.desfecho === 'escritorio' || est?.desfecho === 'reuniao') {
    if (oppId) await moverColunaPorNome(admin, oppId, est.desfecho === 'escritorio' ? 'PRESENCIAL' : 'REUNIÃO MARCADA');
    const lq = motivosLQ.length > 0 || estado.lead_quente;
    const r = montarResumo({ dados: dadosFinais, canalNome, origem, etapa: 'concluido', leadQuente: lq, leadQuenteMotivos: motivosLQ });
    await admin.rpc('bot_concluir', { p_conversa: conversaId, p_resumo_texto: r.texto, p_resumo_json: r.json });
    await logRunner('bot_respondeu', `desfecho_${est.desfecho}`, { mensagens: baloes.length, enviados_reais: enviados });
    return json({ ok: true, dry_run: dryRun, etapa_nova: 'concluido', desfecho: est.desfecho, mensagens: baloes, enviados_reais: enviados, resumo: r.json });
  }

  await logRunner('bot_respondeu', 'ia', { mensagens: baloes.length, enviados_reais: enviados, dificil });
  return json({ ok: true, dry_run: dryRun, etapa_nova: 'ia', mensagens: baloes, enviados_reais: enviados, lead_quente_motivos: motivosLQ });
}

// ======== FLUXOS DE MÍDIA (vídeo de juros / imagem de empréstimo): mídia + SIM/NÃO + nome + CPF ========
// Espelha a estrutura do tratarComBotoes: o motor puro (fluxo_video.ts) decide; aqui envia
// (Cloud API por LINK público ou Evolution), persiste, aplica ações e avança o passo em
// dados_qualificacao.passo_<prefixo do perfil>. O FECHO acontece na hora do CPF (a etapa
// 'resultado' diferida foi removida a pedido do dono 2026-08-16 — depois do ack quem continua
// são os atendentes). O que difere entre os dois fluxos vive todo em PERFIS_MIDIA.
// PERGUNTA DO BENEFÍCIO (20/10, copy perguntar_beneficio): o CPF pergunta e o fecho vai pra RESPOSTA
// (passo 'aguardando_beneficio'); sem resposta em 10 min o cron bot_beneficio_timeout chama com
// timeout_beneficio e o fecho sai em silêncio. Estado em dados_qualificacao: beneficio_perguntado_em,
// beneficio_inss (classe), beneficio_resposta, beneficio_em, beneficio_msg_id.

// Etiqueta no padrão do painel: garante a linha no catálogo (etiquetas) e faz append do NOME
// nos arrays de contatos/conversas sem duplicar. Tudo best-effort — etiqueta nunca trava o fluxo.
async function aplicarEtiquetaBot(admin: any, orgId: string, nome: string, contatoId: string, conversaId: string | null): Promise<void> {
  try {
    const { data: ex } = await admin.from('etiquetas').select('id').eq('organizacao_id', orgId).eq('nome', nome).maybeSingle();
    if (!ex?.id) {
      const { data: maxRow } = await admin.from('etiquetas').select('ordem').eq('organizacao_id', orgId).order('ordem', { ascending: false }).limit(1).maybeSingle();
      await admin.from('etiquetas').insert({ organizacao_id: orgId, nome, cor: '#7c6df2', descricao: 'Aplicada pelo bot', ordem: ((maxRow?.ordem as number) ?? 0) + 1, ativo: true });
    }
  } catch { /* catálogo é cosmético; o nome no array vale sozinho */ }
  try {
    const { data: ct } = await admin.from('contatos').select('etiquetas').eq('id', contatoId).maybeSingle();
    const atuais = (ct?.etiquetas ?? []) as string[];
    if (!atuais.includes(nome)) await admin.from('contatos').update({ etiquetas: [...atuais, nome] }).eq('id', contatoId);
  } catch { /* best-effort */ }
  if (conversaId) {
    try {
      const { data: cv } = await admin.from('conversas').select('etiquetas').eq('id', conversaId).maybeSingle();
      const atuais = (cv?.etiquetas ?? []) as string[];
      if (!atuais.includes(nome)) await admin.from('conversas').update({ etiquetas: [...atuais, nome] }).eq('id', conversaId);
    } catch { /* best-effort */ }
  }
}

// DISTRIBUIÇÃO do lead dos fluxos de mídia ("distribua os leads", dono 2026-08-16): MESMO roteamento
// do fluxo de botões — RPC bot_rotear_consultor (placar do dia: mulher→Matheus, homem→Giovana/Juliana,
// incerto→menor placar; teto +3; trava de dono). Fallback = régua local all-time, pro lead nunca ficar
// sem dono se a RPC cair. Atribuído/já tinha dono → bot_pausar 'humano_assumiu' (o dono assume; limpa
// precisa_humano — o alerta 'concluido' segue aceso até alguém responder). Só se TUDO falhar e
// `marcarIndefinido` → precisa_humano de equipe. Usada pelo FECHO e (20/10) pelo JUROS sem benefício,
// que marca o motivo próprio DEPOIS (o 'humano_assumiu' daqui apagaria um precisa_humano anterior).
// Devolve os campos de rastreio do roteamento (vão pro dados_qualificacao).
async function distribuirLeadMidia(
  admin: any, conversaId: string, conv: any, nomeLead: string, marcarIndefinido: boolean,
  logFluxo: (e: string, x?: Record<string, unknown>) => Promise<void>,
): Promise<Record<string, unknown>> {
  const generoLead = inferirGenero(nomeLead);
  let consultorFinal: { id: string; nome: string; chave: string; cartao: string } | null = null;
  let jaTinhaDono = false;
  try {
    const { data, error } = await admin.rpc('bot_rotear_consultor', { p_conversa: conversaId, p_genero: generoLead });
    if (error) throw error;
    const rot = Array.isArray(data) ? data[0] : data;
    if (rot?.ja_tinha_atendente) jaTinhaDono = true;
    else consultorFinal = (CONSULTORES as Record<string, typeof CONSULTORES.matheus>)[rot?.consultor_chave ?? ''] ?? null;
  } catch {
    if (generoLead === 'mulher') consultorFinal = CONSULTORES.matheus;
    else if (generoLead === 'homem') consultorFinal = await proximoConsultorHomem(admin);
    else consultorFinal = await proximoConsultorTres(admin);
  }
  if (consultorFinal) {
    // o trigger trg_sync_responsavel_cliente propaga pro conversas.atendente_id + oportunidades
    try { await admin.from('contatos').update({ responsavel_id: consultorFinal.id }).eq('id', conv.contato_id); } catch { /* best-effort */ }
    try { await admin.rpc('bot_pausar', { p_conversa: conversaId, p_motivo: 'humano_assumiu' }); } catch { /* best-effort */ }
    await logFluxo('roteou_consultor', { genero: generoLead, consultor: consultorFinal.chave });
    return { genero: generoLead, consultor_roteado: consultorFinal.chave, roteamento: 'auto' };
  }
  if (jaTinhaDono) {
    try { await admin.rpc('bot_pausar', { p_conversa: conversaId, p_motivo: 'humano_assumiu' }); } catch { /* best-effort */ }
    await logFluxo('roteou_consultor', { genero: generoLead, ja_tinha_dono: true });
    return { genero: generoLead, roteamento: 'ja_tinha_dono' };
  }
  // com IA assumindo, precisa_humano fica APAGADO (o worker ia-sdr não atua em conversa
  // marcada pra humano); o lead sem dono é coberto pelo cron distribuir-leads-sem-dono.
  if (marcarIndefinido) {
    try {
      await admin.from('conversas').update({
        precisa_humano: true, precisa_humano_motivo: 'analise_pronta_contatar_hoje', precisa_humano_em: new Date().toISOString(),
      }).eq('id', conversaId);
    } catch { /* best-effort */ }
  }
  await logFluxo('roteamento_indefinido', { genero: generoLead });
  return { genero: generoLead, roteamento: 'indefinido' };
}

/** Mensagem da RESPOSTA ao benefício (20/10): id + criado_em (ISO) da entrada que o robô classificou.
 *  `em` recua pra 1ª entrada DEPOIS da pergunta (beneficio_perguntado_em) quando ela é anterior —
 *  rajada processada fora de ordem ("Sou CLT" antes do "Não"): a IA tem que ler as duas. Formulário
 *  não conta. Falha de leitura → nulls (a IA abre como sempre abriu). */
async function lerRespostaBeneficio(
  admin: any, conversaId: string, inboundMsgId: string | null, perguntadoEm: unknown,
): Promise<{ id: string | null; em: string | null }> {
  const iso = (v: unknown) => { const ms = Date.parse(String(v ?? '')); return Number.isFinite(ms) ? new Date(ms).toISOString() : null; };
  try {
    const { data: m } = inboundMsgId
      ? await admin.from('mensagens').select('id, criado_em')
          .eq('id', inboundMsgId).eq('conversa_id', conversaId).eq('direcao', 'entrada').maybeSingle()
      : { data: null };
    let id: string | null = m?.id ?? null;
    let em = iso(m?.criado_em);
    const desde = iso(perguntadoEm);
    if (desde) {
      const { data: prim } = await admin.from('mensagens').select('id, criado_em')
        .eq('conversa_id', conversaId).eq('direcao', 'entrada').gt('criado_em', desde).is('metadados->formulario', null)
        .order('criado_em', { ascending: true }).limit(1).maybeSingle();
      const emPrim = iso(prim?.criado_em);
      if (emPrim && (!em || emPrim < em)) { em = emPrim; id = id ?? prim.id; }
    }
    return { id, em };
  } catch {
    return { id: null, em: null };
  }
}

/** TIMEOUT do benefício (revisão 21/10): a ÚLTIMA entrada texto/áudio (formulário não) depois da
 *  pergunta (beneficio_perguntado_em) que o robô ainda não processou — a rajada corrige a 1ª ("Pensão |
 *  Na vdd n recebo mais"); o beneficio_robo.em recua pra 1ª (lerRespostaBeneficio), então a IA lê todas.
 *  Os mesmos tipos que o webhook despacha (texto/áudio). Sem marca/falha de leitura → null: fecha em
 *  silêncio como 'sem_resposta', como antes. */
async function lerRespostaPerdidaBeneficio(
  admin: any, conversaId: string, perguntadoEm: unknown, ultimoInboundId: string | null,
): Promise<{ id: string; conteudo: string | null; tipo: string } | null> {
  const ms = Date.parse(String(perguntadoEm ?? ''));
  if (!Number.isFinite(ms)) return null;
  try {
    const { data: m } = await admin.from('mensagens').select('id, conteudo, tipo')
      .eq('conversa_id', conversaId).eq('direcao', 'entrada').in('tipo', ['texto', 'audio'])
      .gt('criado_em', new Date(ms).toISOString()).is('metadados->formulario', null)
      .order('criado_em', { ascending: false }).limit(1).maybeSingle();
    // a que o robô já processou não volta (idempotência do inbound, como no main)
    if (!m?.id || m.id === ultimoInboundId) return null;
    return { id: m.id as string, conteudo: (m.conteudo as string | null) ?? null, tipo: String(m.tipo) };
  } catch {
    return null;
  }
}

// ======== IA SDR (Fase 1) ========
// No FECHO do fluxo de mídia, canal com bot_canal_config.ia_enabled=true entrega o lead pra IA
// SDR (edge ia-sdr, cron 1min) em vez de acionar o alerta "aguardando ligação". Em ia_modo_teste,
// SÓ cria sessão se o telefone do contato casar com bot_canal_config.numeros_teste por SUFIXO de
// 8 dígitos (o 9º dígito do Brasil oscila; sufixo-8 casa com e sem ele). Falha aqui NUNCA quebra
// o fecho: sem sessão => comportamento atual 100% preservado.
// opts (20/10, pergunta do benefício): `etapa` troca a etapa de nascimento (default qualificacao_inss;
// o JUROS nasce em 'juros_beneficio'); `dados` semeia ia_sessoes.dados (dados.beneficio_robo = a
// resposta que o robô já colheu — a IA lê só dali pra frente e não repete a pergunta); `soNova` =
// sessão que JÁ existia (conflito do upsert) conta como NÃO criada — quem chama tem plano B próprio.
// Hotfix 26/10: conflito com a sessão ENCERRADA de um fluxo que o sistema reiniciou do zero (volta pelo anúncio)
// → reativarSessaoReiniciada a põe 'ativa' como sessão nova (docs ficam) e ela conta como CRIADA (soNova incluso);
// encerrada que NÃO volta (semDonoAposConflito) conta como NÃO criada — o fecho não deixa o lead no vácuo.
async function criarSessaoIaSdr(
  admin: any, conversaId: string, conv: any, estado: any, telefone: string | null,
  logFluxo: (e: string, x?: Record<string, unknown>) => Promise<void>,
  opts: { etapa?: string; dados?: Record<string, unknown>; soNova?: boolean } = {},
): Promise<boolean> {
  try {
    const { data: cfgIa } = await admin.from('bot_canal_config')
      .select('ia_enabled, ia_modo_teste, numeros_teste').eq('canal_id', conv.canal_id).maybeSingle();
    if (!cfgIa?.ia_enabled) return false;
    if (cfgIa.ia_modo_teste) {
      const suf = (n: string) => n.replace(/\D/g, '').slice(-8);
      const lista = ((cfgIa.numeros_teste ?? []) as string[]).filter(Boolean);
      if (!telefone || !lista.some((n) => suf(n).length === 8 && suf(n) === suf(telefone))) return false;
    }
    // Reformulação do dono (17/09, ajuste): a IA volta a QUALIFICAR — nasce em 'qualificacao_inss' e
    // abre JÁ (sem espera) perguntando se é aposentado/pensionista e depois das financeiras. A
    // "pré-aprovada" + lista de documentos passa a ser enviada ao PASSAR na qualificação (não mais por tempo).
    const etapa = opts.etapa ?? 'qualificacao_inss';
    const { data: sess, error } = await admin.from('ia_sessoes').upsert({
      organizacao_id: conv.organizacao_id, canal_id: conv.canal_id, conversa_id: conversaId,
      contato_id: conv.contato_id, oportunidade_id: estado?.oportunidade_id ?? null,
      etapa, status: 'ativa', processar_apos: new Date().toISOString(),
      ...(opts.dados ? { dados: opts.dados } : {}),
    }, { onConflict: 'conversa_id', ignoreDuplicates: true }).select('id').maybeSingle();
    if (error) { await logFluxo('ia_sessao_falhou', { erro: String(error.message ?? '').slice(0, 200) }); return false; }
    const jaExistia = !sess?.id;
    let sessaoId = sess?.id ?? null;   // null = já existia sessão desta conversa (conflito): IA segue dona
    // conflito: sessão encerrada de fluxo reiniciado do zero → volta 'ativa' como nova (ver reativacao.ts)
    const reat = jaExistia
      ? await reativarSessaoReiniciada(admin, { conversaId, conv, estado, etapa, semente: opts.dados })
      : null;
    if (reat?.sessaoId) sessaoId = reat.sessaoId;
    const semeada = !!(opts.dados && 'beneficio_robo' in opts.dados);
    if (sessaoId) {
      try {
        await admin.from('ia_eventos').insert({
          sessao_id: sessaoId, conversa_id: conversaId, organizacao_id: conv.organizacao_id,
          tipo: 'sessao_criada', detalhe: { canal_id: conv.canal_id, ...(opts.etapa ? { etapa } : {}), ...(semeada ? { beneficio_robo: true } : {}),
            ...(reat?.sessaoId ? { reativada: true, de_status: reat.de.status, de_etapa: reat.de.etapa } : {}) },
        });
      } catch { /* auditoria best-effort */ }
    }
    await logFluxo('ia_sessao_criada', { sessao_id: sessaoId, ja_existia: jaExistia, etapa, ...(semeada ? { beneficio_robo: true } : {}),
      ...(reat ? (reat.sessaoId === null
        ? { reativada: false, motivo_reativacao: reat.motivo, ...(semDonoAposConflito(reat) ? { ia_nao_assumiu: true } : {}) }
        : { reativada: true, de: reat.de }) : {}) });
    if (!sessaoId && opts.soNova) return false;   // a sessão antiga não vai fazer o que o chamador precisa
    // hotfix 26/10: sessão encerrada que não voltou (representação, recusa, sem marca de reinício, erro…) → ninguém
    // fala com o lead: o fecho segue o caminho de "IA não assumiu" (alerta + precisa_humano se ninguém pegar)
    if (!sessaoId && semDonoAposConflito(reat)) return false;
    return true;
  } catch (e) {
    await logFluxo('ia_sessao_falhou', { erro: String((e as Error)?.message ?? '').slice(0, 200) });
    return false;
  }
}

async function tratarComVideo(p: {
  admin: any; conversaId: string; conv: any; canal: any; estado: any; copyVideo: CopyVideo;
  perfil: PerfilMidia;
  min: number; max: number; inboundText: string; inboundTipo: string; inboundMsgId: string | null;
  dryRun: boolean; logRunner: (o: string, m?: string | null, e?: Record<string, unknown>) => Promise<void>;
  retomadaFormulario?: boolean;
  /** chamada do cron do timeout da pergunta do benefício (o main já validou passo + relógio) */
  timeoutBeneficio?: boolean;
  /** o áudio do cliente (o webhook manda quando cabe): só a conversa aberta pela Iris o transcreve */
  inboundAudioB64?: string | null; inboundAudioMime?: string | null;
}): Promise<Response> {
  const { admin, conversaId, conv, canal, estado, perfil, min, max, dryRun, logRunner } = p;
  let copyVideo: CopyVideo = p.copyVideo;
  // let: o TIMEOUT do benefício troca a entrada pela resposta que o robô não processou (ver abaixo)
  let { inboundText, inboundTipo, inboundMsgId } = p;
  const retomada = p.retomadaFormulario === true;
  let timeout = p.timeoutBeneficio === true;
  // campos de estado deste fluxo (com prefixo 'video' são os mesmos nomes de sempre)
  const campoPasso = `passo_${perfil.prefixo}`;
  const campoTentativas = `tentativas_${perfil.prefixo}`;
  const campoPendente = `envio_pendente_${perfil.prefixo}`;
  const logFluxo = async (evento: string, extra: Record<string, unknown> = {}) => {
    try {
      await admin.from('audit_log').insert({
        usuario_id: null, acao: perfil.logAcao, entidade: 'conversas', entidade_id: conversaId,
        dados_depois: { evento, dry_run: dryRun, ...extra }, organizacao_id: conv.organizacao_id,
      });
    } catch { /* log best-effort: nunca quebra o fluxo */ }
  };

  const dq = (estado.dados_qualificacao ?? {}) as Record<string, unknown>;
  const passoAtual = (dq[campoPasso] as string | undefined) ?? null;
  // TESTE A/B DA ABERTURA (dono 14/11, "Versão B"): metade dos leads NOVOS do canal recebe a abertura em TEXTO (braço B:
  // saudação + gancho do dinheiro + "Posso ver quanto você consegue? Responde SIM"), a outra metade a abertura de hoje
  // (braço A: áudio da Iris). O jsonb do fluxo traz `ab_abertura` {ativo, pct_b} e `ab_b` (as bolhas do braço B, que se
  // sobrepõem ao copy). O braço fica GRAVADO em dados.ab_abertura na 1ª execução (a conversa nunca troca de braço no meio).
  // Quem já está no braço B segue nele mesmo com o teste desligado (não quebra conversa em andamento). Sem a chave: nada muda.
  const abCfg = (copyVideo as unknown as { ab_abertura?: { ativo?: unknown; pct_b?: unknown; voz?: unknown } }).ab_abertura;
  const abB = (copyVideo as unknown as { ab_b?: unknown }).ab_b;
  const abTemB = !!abB && typeof abB === 'object' && !Array.isArray(abB);
  let bracoAB: 'A' | 'B' | null = dq.ab_abertura === 'B' ? 'B' : dq.ab_abertura === 'A' ? 'A' : null;
  if (!bracoAB && abTemB && abCfg?.ativo === true && (!passoAtual || passoAtual === 'inicio') && inboundTipo !== 'formulario' && !timeout
      && dq.iris_abertura_desculpa !== true && !dq.iris_abertura_em && (await irisPodeAtender(admin, { conv })).ok) {
    // (a Iris ligada para o número é condição: a abertura B diz "Me chamo Iris" — com a Iris desligada o lead fica no braço A, sem marca)
    const escolhido: 'A' | 'B' = bracoDoTeste(conversaId, abCfg.pct_b);
    let gravou = false;
    if (!dryRun) {
      try { const { error: eAb } = await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: null, p_dados: { ab_abertura: escolhido } }); gravou = !eAb; } catch { gravou = false; }
    }
    // sem gravar o braço o teste não vale (os passos seguintes usariam outro texto): fica no braço A de sempre, sem marca
    if (gravou || dryRun) bracoAB = escolhido;
    await logFluxo('ab_abertura_braco', { braco: escolhido, gravou, ...(dryRun ? { dry_run: true } : {}) });
  }
  if (bracoAB === 'B' && abTemB) copyVideo = montarCopyVideo({ ...copyVideo, ...(abB as Record<string, unknown>), iris_abertura: null });
  const tentativas = Number(dq[campoTentativas] ?? 0) || 0;
  const desvios = Number(dq.desvios_midia ?? 0) || 0;
  // TIMEOUT com RESPOSTA PERDIDA (revisão 21/10): o cliente respondeu a pergunta do benefício e o robô
  // não processou (o dispatch do webhook bateu no lock deste run — texto/áudio não re-tenta —, runner
  // fora, canal ruim na hora…). Entrada texto/áudio (formulário não) DEPOIS da pergunta e ainda não
  // processada vira a RESPOSTA: o motor a lê como inbound normal, com envio e reemissão de pendente.
  // Lida aqui, o mais tarde possível (logo antes do motor), pra pegar também quem respondeu enquanto
  // este run passava pelas guardas. Quem responde DEPOIS daqui é resposta atrasada — igual a quem
  // responde um segundo depois do fecho (o passo já é outro e o robô não a lê).
  let respostaRecuperada = false;
  if (timeout && passoAtual === 'aguardando_beneficio') {
    const perdida = await lerRespostaPerdidaBeneficio(admin, conversaId, dq.beneficio_perguntado_em, estado.ultimo_inbound_msg_id ?? null);
    if (perdida) {
      inboundText = perdida.conteudo ?? ''; inboundTipo = perdida.tipo; inboundMsgId = perdida.id;
      timeout = false; respostaRecuperada = true;
      await logFluxo('beneficio_resposta_recuperada', { msg_id: perdida.id, tipo: perdida.tipo });
    }
  }
  // o webhook despacha texto|audio|formulario; formulário tem trilho próprio no motor (SIM + nome),
  // o resto que não é texto = fora do trilho (desvio de áudio/mídia)
  const ehForm = inboundTipo === 'formulario';
  let ehAudio = inboundTipo !== 'texto' && !ehForm;   // let: a transcrição do áudio do cliente (abertura da Iris) o desliga
  const pendente = lerPendente<TelaVideo>(dq[campoPendente]);
  const campoFormEm = `${perfil.prefixo}_formulario_em`;
  const formEmMs = Date.parse(String(dq[campoFormEm] ?? ''));
  const msDesdeFormulario = Number.isFinite(formEmMs) ? Date.now() - formEmMs : null;

  // FORMULÁRIO: o nome vem do BANCO (metadados.formulario que o webhook gravou nesta mensagem de
  // entrada) — nunca do corpo do request. Sem a linha (id errado/conversa errada) não faz nada.
  let formulario: { nome: string | null } | null = null;
  if (ehForm) {
    const { data: fm } = inboundMsgId
      ? await admin.from('mensagens').select('metadados')
          .eq('id', inboundMsgId).eq('conversa_id', conversaId).eq('direcao', 'entrada').maybeSingle()
      : { data: null };
    const f = (fm?.metadados as Record<string, unknown> | null)?.formulario as Record<string, unknown> | undefined;
    if (f && typeof f === 'object') {
      formulario = { nome: typeof f.nome === 'string' ? f.nome : null };
    } else if (retomada) {
      formulario = { nome: null };   // retomada sem a linha do form (antes de 04/10 o form não era gravado) → pede o nome
    } else {
      await logFluxo('formulario_nao_encontrado', { passo_atual: passoAtual, inbound_msg_id: inboundMsgId });
      await logRunner(perfil.logAcao, 'formulario_nao_encontrado', { dry_run: dryRun });
      return json({ ok: true, fluxo: perfil.prefixo, dry_run: dryRun, skipped: 'formulario_nao_encontrado', passo_atual: passoAtual });
    }
  }

  // ABERTURA DA IRIS (13/11): só no 1º contato (sem passo), com texto/áudio (formulário e timeout têm trilho próprio) e
  // só se o canal liga a chave. A Iris só abre se o áudio está PRONTO (aprovado, baixado, Iris ligada para o número);
  // senão a chave é descartada e a abertura sai como sempre saiu — o cliente nunca fica sem resposta.
  // UMA tentativa por conversa: a marca iris_abertura_em é gravada ANTES do envio e, com ela, a Iris nunca abre de novo
  // (o mesmo áudio não vai duas vezes ao mesmo cliente).
  let copyMotor: CopyVideo = copyVideo;
  let irisPronta: AberturaIrisPronta | null = null;
  let audioAbertura: EnvioAudioAbertura | null = null;
  const idAberturaBase = typeof copyVideo.iris_abertura === 'string' ? copyVideo.iris_abertura.trim() : '';
  // 14/11: reabertura de quem ficou sem resposta (dados.iris_abertura_desculpa, gravado pelo lote do banco) abre com o gêmeo "com desculpa"
  let idAberturaIris = dq.iris_abertura_desculpa === true && ABERTURA_COM_DESCULPA[idAberturaBase] ? ABERTURA_COM_DESCULPA[idAberturaBase] : idAberturaBase;
  const primeiroContato = !passoAtual || passoAtual === 'inicio';
  const semIris = (motivo: string) => { copyMotor = { ...copyVideo, iris_abertura: null }; irisPronta = null; return logFluxo('iris_abertura_fora', { texto_id: idAberturaIris, motivo }); };
  if (idAberturaIris && primeiroContato && !ehForm && !timeout) {
    const idadeMarca = Date.now() - Date.parse(String(dq.iris_abertura_em ?? ''));
    if (dq.iris_abertura_em && Number.isFinite(idadeMarca) && idadeMarca >= 0 && idadeMarca < 120_000) {
      // OUTRA execução está abrindo esta conversa agora (o lease do lock é de 30 s; o áudio pode levar mais): quem fala é
      // ela — esta fica quieta em vez de mandar a abertura de sempre POR CIMA do áudio da Iris.
      await logFluxo('iris_abertura_em_andamento', { idade_ms: idadeMarca });
      await logRunner(perfil.logAcao, 'iris_abertura_em_andamento', { dry_run: dryRun });
      return json({ ok: true, fluxo: perfil.prefixo, dry_run: dryRun, skipped: 'iris_abertura_em_andamento', passo_atual: passoAtual });
    }
    if (dq.iris_abertura_em) {
      await semIris('ja_tentou');
    } else if (!telasAberturaIris(copyVideo)) {
      await semIris('sem_gancho');   // áudio sem o pedido do nome embaixo não abre: nunca sai o áudio e depois a abertura de sempre
    } else {
      let pr = await prepararAberturaIris(admin, { conv, textoId: idAberturaIris });
      if (!pr.ok && idAberturaIris !== idAberturaBase && MOTIVOS_SEM_GEMEO.has(pr.motivo)) {
        await logFluxo('iris_abertura_sem_gemeo', { texto_id: idAberturaIris, motivo: pr.motivo });
        idAberturaIris = idAberturaBase;   // o gêmeo não está pronto: a abertura normal da Iris
        pr = await prepararAberturaIris(admin, { conv, textoId: idAberturaIris });
      }
      if (!pr.ok) {
        await semIris(pr.motivo);
      } else {
        irisPronta = pr.pronta;
        await logFluxo('iris_abertura_pronta', { texto_id: idAberturaIris });
        // PRÉ-PASSO: a nota de voz sai ANTES do motor. Se falhar de vez (erro certo do transporte), a abertura de sempre
        // sai nesta mesma execução — o cliente nunca fica mudo por causa de um problema só do endpoint de áudio.
        const pre = await resolverEnvio(admin, conv, dryRun);
        const tpt = (canal?.transporte ?? 'evolution') as string;
        const tptOk = (tpt === 'cloud_api' && !!canal?.cloud_phone_number_id) || (tpt === 'evolution' && !!canal?.instancia_externa);
        if (!pre.dryRunEfetivo && pre.destino && tptOk) {
          // a marca é a garantia do "uma vez só": se ela NÃO gravar, o áudio não sai (abertura de sempre)
          let marcaOk = false;
          try {
            const { error: eMarca } = await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: null, p_dados: { iris_abertura_em: new Date().toISOString(), iris_abertura_texto: idAberturaIris } });
            marcaOk = !eMarca;
          } catch { marcaOk = false; }
          if (!marcaOk) await semIris('marca_nao_gravada');
          else audioAbertura = await enviarAudioAberturaIris({
            admin, conv, tx: enviadorDe(canal), destino: pre.destino, pronta: irisPronta, fluxoMeta: perfil.fluxoMeta, etapa: 'aguardando_nome',
          });
          if (audioAbertura?.res === 'falhou') {
            await logFluxo('tela_falhou', { ordem: 0, tipo: 'iris_audio', erro: audioAbertura.erro });
            await semIris('envio_audio_falhou');
            audioAbertura = null;
          } else if (audioAbertura) {
            await logFluxo(audioAbertura.res === 'enviado' ? 'tela_enviada' : 'tela_falhou', {
              ordem: 0, tipo: 'iris_audio', texto_id: idAberturaIris,
              ...(audioAbertura.res === 'enviado' ? { id_externo: audioAbertura.idExterno, mensagem_id: audioAbertura.mensagemId, ...(audioAbertura.ecoAdotado ? { eco_adotado: true } : {}) } : { erro: audioAbertura.erro, incerto: true }),
            });
            // a Iris abriu: daqui em diante a conversa é "da Iris" (recusa clara, áudio do cliente transcrito)
            try {
              const { error: eOk } = await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: null, p_dados: { iris_abertura_ok: true } });
              if (eOk) await logFluxo('iris_abertura_ok_nao_gravado', { erro: String(eOk.message ?? '').slice(0, 120) });   // sem ela: recusa/transcrição ficam desligadas (robô de sempre)
            } catch { /* best-effort */ }
          }
        }
      }
    }
  } else if (idAberturaIris) {
    copyMotor = { ...copyVideo, iris_abertura: null };   // fora do 1º contato a chave nunca vale (nem como reenvio)
  }
  // ÁUDIO DO CLIENTE na conversa aberta pela Iris (nome ou CPF falado): transcreve (Gemini) e segue como texto — quem
  // ouviu uma voz responde com voz. Sem áudio no corpo, sem chave ou transcrição vazia: o comportamento de sempre.
  let audioTranscrito = false;
  // (abertura B em texto, 14/11: quem responde SIM/nome/CPF por voz também é transcrito — a mesma regra, a partir do pedido do SIM)
  const passosComVoz = dq.iris_abertura_ok === true ? ['aguardando_nome', 'aguardando_cpf', 'recusado']
    : bracoAB === 'B' ? ['aguardando_sim_nao', 'aguardando_nome', 'aguardando_cpf', 'recusado'] : [];
  if (!ehForm && !timeout && ehAudio && p.inboundAudioB64 && passoAtual && passosComVoz.includes(passoAtual)) {
    const t = await transcreverAudio(p.inboundAudioB64, p.inboundAudioMime ?? undefined);
    if (t) { inboundText = t; inboundTipo = 'texto'; ehAudio = false; audioTranscrito = true; await logFluxo('audio_transcrito', { passo: passoAtual, chars: t.length }); }   // nunca o texto (pode ser CPF)
    else await logFluxo('audio_transcricao_falhou', { passo: passoAtual });
  }
  // EXPLICAÇÃO EM ÁUDIO (abertura B do JUROS): a marca iris_explicacao_em é gravada ANTES de gerar a voz; outra execução que chegue enquanto
  // a 1ª ainda está gerando (a voz leva alguns segundos) fica quieta — a explicação nunca sai duas vezes.
  if (bracoAB === 'B' && copyVideo.nome_antes === true && passoAtual === 'aguardando_nome' && dq.iris_explicacao_em) {
    const idadeExp = Date.now() - Date.parse(String(dq.iris_explicacao_em));
    if (Number.isFinite(idadeExp) && idadeExp >= 0 && idadeExp < 120_000) {
      await logFluxo('iris_explicacao_em_andamento', { idade_ms: idadeExp });
      await logRunner(perfil.logAcao, 'iris_explicacao_em_andamento', { dry_run: dryRun });
      return json({ ok: true, fluxo: perfil.prefixo, dry_run: dryRun, skipped: 'iris_explicacao_em_andamento', passo_atual: passoAtual });
    }
  }
  const rMotor = proximoPassoVideo(
    passoAtual,
    timeout
      ? { texto: '', ehAudio: false, timeoutBeneficio: true }
      : { texto: ehForm ? '' : (inboundText || ''), ehAudio, formulario, msDesdeFormulario, ...(audioTranscrito ? { deAudio: true } : {}) },
    tentativas, desvios, dq, copyMotor, { modoBeneficio: perfil.modoBeneficio },
  );
  // PERGUNTA PENDENTE (o cliente nunca a recebeu): resposta que não avança o funil vira REENVIO das
  // telas pendentes — sem gastar tentativa/desvio. Resposta que avança segue o motor normalmente.
  // Formulário nunca vira reenvio (é dado estruturado, não resposta livre); o ruído colado no
  // formulário ('nada' do motor) reenvia a pergunta pendente se houver — envio_pendente.reemitirMidia.
  // O timeout do benefício também nunca (não é mensagem do cliente: fecha em silêncio).
  const reemite = reemitirMidia({ ehFormulario: ehForm, r: rMotor, pendente, passoAtual, ehTimeout: timeout });
  const rBase: ResultadoVideo = reemite
    ? { acao: 'enviar', telas: pendente!.telas, passoNovo: passoAtual!, tentativas, desvios }
    : rMotor;
  // retomada aprovada pelo dono: a saudação dele abre a continuação (quem espera há dias)
  const r: ResultadoVideo = retomada && rBase.acao === 'enviar'
    ? { ...rBase, telas: [{ tipo: 'texto', corpo: saudacaoDono() }, ...rBase.telas] }
    : rBase;
  await logFluxo('entrada_recebida', {
    passo_atual: passoAtual, texto: (ehForm || audioTranscrito) ? null : (inboundText || null), eh_audio: ehAudio || audioTranscrito,   // transcrição (pode ser CPF falado) nunca vai para o log
    // formulário: nunca o e-mail nem o nome (o primeiro nome sai no evento salvou_nome)
    ...(ehForm ? { formulario: true, formulario_nome_presente: !!formulario?.nome } : {}),
    ...(msDesdeFormulario != null && !ehForm ? { ms_desde_formulario: msDesdeFormulario } : {}),
    ...(timeout ? { timeout_beneficio: true } : {}),
    ...(respostaRecuperada ? { resposta_recuperada: true } : {}),
    tentativas_antes: tentativas, desvios_antes: desvios, decisao: r.acao,
    ...(r.acao === 'nada' ? { motivo: r.motivo } : {}),
    ...(reemite ? { reemite_pendente: pendente!.passo, falhas_antes: pendente!.falhas } : {}),
  });

  // (varredura 11/12, caso Eliane 07ce5381 e mais 7 conversas) o cliente manda 2–3 mensagens seguidas ("Olá bom dia" / "Aqui é a Eliane" / "Tinha
  // falado contigo") enquanto a abertura sai: cada uma virava um "Pode me responder com *SIM* ou *NÃO*…" — o mesmo balão 2x em 1 s. Se a
  // ÚLTIMA fala do robô já é esse lembrete (menos de 90 s) e a mensagem do cliente foi escrita ANTES dele sair (rajada: ele ainda não tinha
  // visto a pergunta), não ganha outro (nem gasta tentativa). Quem leu o lembrete e respondeu outra coisa continua recebendo como antes.
  if (r.acao === 'enviar' && passoAtual === 'aguardando_sim_nao' && r.passoNovo === 'aguardando_sim_nao' && !reemite && !timeout
      && r.telas.length === 1 && r.telas[0].tipo === 'texto' && r.telas[0].corpo === copyMotor.reprompt_sim_nao) {
    try {
      const { data: ultBot } = await admin.from('mensagens').select('criado_em, conteudo').eq('conversa_id', conversaId).eq('direcao', 'saida')
        .order('criado_em', { ascending: false }).limit(1).maybeSingle();
      const { data: msgIn } = inboundMsgId
        ? await admin.from('mensagens').select('criado_em').eq('id', inboundMsgId).maybeSingle()
        : { data: null };
      const escreveuAntes = !!msgIn?.criado_em && !!ultBot?.criado_em && Date.parse(String(msgIn.criado_em)) < Date.parse(String(ultBot.criado_em));
      if (ultBot?.criado_em && escreveuAntes && String(ultBot.conteudo ?? '') === copyMotor.reprompt_sim_nao && Date.now() - Date.parse(String(ultBot.criado_em)) < 90_000) {
        await logFluxo('reprompt_rajada_suprimido', {});
        await logRunner(perfil.logAcao, 'reprompt_rajada', { dry_run: dryRun });
        return json({ ok: true, fluxo: perfil.prefixo, dry_run: dryRun, skipped: 'reprompt_rajada', passo_atual: passoAtual });
      }
    } catch { /* na dúvida, manda como antes */ }
  }
  if (r.acao === 'nada') {
    await logRunner(perfil.logAcao, r.motivo, { dry_run: dryRun });
    return json({ ok: true, fluxo: perfil.prefixo, dry_run: dryRun, skipped: r.motivo, passo_atual: passoAtual });
  }

  // ---- AÇÕES de estado (rodam também em dry_run: o fluxo AVANÇA; só o envio é simulado) ----
  if (r.acoes?.salvarNome) {
    try { await admin.rpc('bot_coletar_nome', { p_conversa: conversaId, p_nome: r.acoes.salvarNome }); } catch { /* best-effort */ }
    await logFluxo('salvou_nome', { primeiro: r.acoes.salvarNome.split(/\s+/)[0] ?? '', ...(r.acoes.viaFormulario ? { via_formulario: true } : {}) });
  }
  if (r.acoes?.salvarCpf) {
    try { await admin.rpc('bot_registrar_cpf', { p_conversa: conversaId, p_cpf_digits: r.acoes.salvarCpf.digits, p_cpf_mascarado: r.acoes.salvarCpf.mascarado }); } catch { /* best-effort */ }
    await logFluxo('salvou_cpf', { cpf_mascarado: r.acoes.salvarCpf.mascarado });   // nunca o CPF cru
  }
  if (r.acoes?.registrarRecusa) {
    await aplicarEtiquetaBot(admin, conv.organizacao_id, 'remarketing-bot', conv.contato_id, conversaId);
    // "estado concluído motivo recusou": marca concluido_em; a etapa NÃO vira 'concluido', então
    // o trigger de qualificado não dispara e um SIM depois reentra (limparRecusa).
    try { await admin.from('bot_conversa_estado').update({ concluido_em: new Date().toISOString() }).eq('conversa_id', conversaId); } catch { /* best-effort */ }
    await logFluxo('recusou');
  }
  if (r.acoes?.limparRecusa) {
    try { await admin.from('bot_conversa_estado').update({ concluido_em: null }).eq('conversa_id', conversaId); } catch { /* best-effort */ }
    await logFluxo('reentrou_apos_recusa');
  }
  // RESPOSTA DO BENEFÍCIO: a mensagem (id + criado_em) vai pro estado e pra semente da IA — a IA lê
  // como "novas" só as entradas a partir de beneficio_robo.em (o CPF nunca; a resposta, texto ou áudio,
  // sempre). Timeout: sem mensagem, a IA (EMPRÉSTIMO) abre como sempre abriu.
  const benef = r.acoes?.salvarBeneficio ?? null;
  const msgBenef = benef && benef.classe !== 'sem_resposta'
    ? await lerRespostaBeneficio(admin, conversaId, inboundMsgId, dq.beneficio_perguntado_em)
    : { id: null, em: null };
  const beneficioRobo = benef && benef.classe !== 'sem_resposta'
    ? { perguntou: true, classe: benef.classe, resposta: benef.resposta, msg_id: msgBenef.id, em: msgBenef.em }
    : null;
  if (benef) {
    if (benef.classe === 'sem_resposta') await logFluxo('beneficio_timeout', { modo: perfil.modoBeneficio });
    else await logFluxo('beneficio_respondido', { classe: benef.classe, modo: perfil.modoBeneficio, passo_novo: r.passoNovo, msg_id: msgBenef.id });
  }

  // ---- destino + dry_run/allowlist: MESMA régua do fluxo de botões (resolverEnvio) ----
  const { destino, dryRunEfetivo } = await resolverEnvio(admin, conv, dryRun);
  let enviados = 0; let erro: string | null = null;
  let explicouVia: 'audio' | 'texto' | null = null;   // abertura B do JUROS: como a explicação saiu
  const entregue: boolean[] = r.telas.map(() => false);   // tela i chegou ao transporte (tem id)
  const incertosNovos: EnvioIncerto[] = [];   // TIMEOUT sem eco ainda (envio_incerto.ts): a próxima execução adota
  if (audioAbertura?.res === 'incerto') incertosNovos.push(audioAbertura.alvo);   // áudio da Iris sem eco ainda: a próxima execução adota (nunca reenvia)
  if (dryRunEfetivo) {
    if (!destino) erro = 'sem_destino';
    for (let i = 0; i < r.telas.length; i++) await logFluxo('mostrar_tela_simulada', { ordem: i, passo_novo: r.passoNovo, tela: r.telas[i], motivo: erro });
  } else if (!destino) {
    // envio REAL sem número (contato só com @lid / sem identidade whatsapp — kick com force fura o
    // 'sem_destino_envio' do bot_pode_atuar): é FALHA, não simulação. Antes caía no ramo simulado.
    erro = 'sem_destino'; await logFluxo('tela_falhou', { passo_novo: r.passoNovo, erro });
  } else if (((canal?.transporte ?? 'evolution') === 'cloud_api' && !canal?.cloud_phone_number_id)
          || ((canal?.transporte ?? 'evolution') === 'evolution' && !canal?.instancia_externa)
          || ((canal?.transporte ?? 'evolution') !== 'cloud_api' && (canal?.transporte ?? 'evolution') !== 'evolution')) {
    erro = 'transporte_nao_suportado'; await logFluxo('tela_falhou', { erro });
  } else {
    const tx = enviadorDe(canal);
    // EXPLICAÇÃO EM ÁUDIO (abertura B do JUROS): as notas de voz começam a ser GERADAS juntas, antes do 1º envio (em paralelo), com um orçamento
    // único de 60 s para a voz; se estourar, o que faltar sai em texto. `ab_abertura.voz:false` (jsonb) desliga só a voz (tudo em texto).
    const prazoVoz = Date.now() + 60_000;
    const vozPrep = new Map<number, Promise<VozPreparada>>();
    r.telas.forEach((t, i) => {
      if (t.tipo === 'iris_voz') {
        vozPrep.set(i, prepararVoz({ admin, conv, modelo: t.modelo, id: t.id, nome: String(r.acoes?.salvarNome ?? dq.nome_completo ?? ''), deadline: prazoVoz, semVoz: abCfg?.voz === false }));
      }
    });
    for (let i = 0; i < r.telas.length; i++) {
      // respiro entre balões: padrão do bot_config (1800–3500ms), como o fluxo por copy
      if (i > 0) await sleep(min + Math.round(Math.random() * Math.max(0, max - min)));
      const tela = r.telas[i];
      // ABERTURA DA IRIS: a nota de voz já saiu (ou não) no PRÉ-PASSO, uma vez só — o laço nunca a envia (nem como
      // reenvio de pendência). Enviada = entregue; incerta (TIMEOUT sem eco) = mídia: não trava o gancho nem o passo.
      if (tela.tipo === 'iris_audio') {
        if (audioAbertura?.res === 'enviado') { entregue[i] = true; enviados++; }
        continue;
      }
      // EXPLICAÇÃO EM ÁUDIO COM O NOME (abertura B do JUROS): gera a voz, envia e, se a voz falhar, manda o MESMO texto em balões.
      if (tela.tipo === 'iris_voz') {
        try { await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: null, p_dados: { iris_explicacao_em: new Date().toISOString() } }); } catch { /* best-effort */ }
        const v = await enviarVozIris({
          admin, conv, tx, destino: destino!, modelo: tela.modelo, id: tela.id,
          nome: String(r.acoes?.salvarNome ?? dq.nome_completo ?? ''), fluxoMeta: perfil.fluxoMeta, etapa: r.passoNovo,
          preparada: await vozPrep.get(i), deadline: prazoVoz,
        });
        if (v.res === 'audio' || v.res === 'texto') {
          entregue[i] = true; enviados++; explicouVia = v.res;
          await logFluxo('tela_enviada', { ordem: i, tipo: 'iris_voz', via: v.res, ...(v.res === 'texto' ? { motivo_voz: v.motivoVoz, baloes: v.baloes } : { segundos: v.segundos }) });
        } else if (v.res === 'incerto') {
          entregue[i] = true; explicouVia = 'audio'; incertosNovos.push(v.alvo);   // pode ter saído: nunca reenvia (o eco é adotado depois)
          await logFluxo('tela_falhou', { ordem: i, tipo: 'iris_voz', erro: v.erro, incerto: true });
        } else {
          erro = v.erro; await logFluxo('tela_falhou', { ordem: i, tipo: 'iris_voz', erro: v.erro });
          break;
        }
        continue;
      }
      const inicioEnvio = new Date().toISOString();   // TIMEOUT: o eco desta tentativa não é anterior a isto
      try {
        let sent: { key?: { id?: string } };
        const ehMidia = tela.tipo === 'video' || tela.tipo === 'imagem';
        if (ehMidia) {
          // por LINK público do Storage: Cloud API manda type video/image { link, caption } e a
          // Meta baixa sozinha; a Evolution faz o mesmo com mediatype video|image.
          const mediatype = tela.tipo === 'imagem' ? 'image' : 'video';
          sent = await tx.sendMedia(destino!, mediatype, perfil.midiaMime, tela.url, perfil.midiaNome, tela.caption);
        } else {
          sent = await tx.sendText(destino!, tela.corpo);
        }
        const idExterno = sent?.key?.id ?? null;
        if (!idExterno) throw new Error('sem_id_retorno');
        entregue[i] = true;
        await admin.from('mensagens').insert({
          organizacao_id: conv.organizacao_id, conversa_id: conv.id, direcao: 'saida',
          tipo: ehMidia ? tela.tipo : 'texto',
          conteudo: ehMidia ? tela.caption : tela.corpo,
          autor_id: null, origem: 'bot', status: 'enviada', id_externo: idExterno,
          metadados: {
            fluxo: perfil.fluxoMeta, etapa: r.passoNovo, ...(ehMidia ? { media_url: tela.url } : {}), ...(reemite ? { reenvio_pendente: true } : {}),
            // abertura B em texto: a bolha em que a Iris se apresenta leva a mesma marca do áudio T80 (o ia-sdr não se apresenta de novo)
            ...(tela.tipo === 'texto' && tela.apresentacaoIris ? { iris: { tipo: 'abertura', texto_id: 'T84', selo: 'seu', aprovado: true, apresentacao: true, canal_abertura: 'texto_b' } } : {}),
          },
        });
        enviados++;
        await logFluxo('tela_enviada', { ordem: i, tipo: tela.tipo, id_externo: idExterno });
      } catch (e) {
        erro = String((e as Error)?.message ?? 'falha_envio').slice(0, 300);
        // TIMEOUT do transporte (evolution.ts 29/10, envio_incerto.ts): pode ter saído. O eco que aparecer logo
        // em seguida prova a entrega — a linha dele vira a do robô e a tela conta como entregue; sem eco, a marca
        // envio_incerto fica para a próxima execução adotar. O burst segue a MESMA regra de uma falha.
        const incerto: EnvioIncerto | null = ehEnvioIncerto(erro) ? {
          tipo: tela.tipo, conteudo: tela.tipo === 'texto' ? tela.corpo : tela.caption, em: inicioEnvio,
          meta: { fluxo: perfil.fluxoMeta, etapa: r.passoNovo, ...(tela.tipo !== 'texto' ? { media_url: tela.url } : {}), ...(reemite ? { reenvio_pendente: true } : {}) },
        } : null;
        // espera curta: a bolha de TEXTO decide o passo/pendência (8 s); a mídia nunca trava o funil (4 s) — eco que
        // chegar depois é adotado pela marca na próxima execução
        const eco = incerto ? await adotarEco(admin, conv.id, incerto, { esperarMs: tela.tipo === 'texto' ? 8_000 : 4_000 }) : null;
        if (eco) {
          entregue[i] = true; enviados++;
          await logFluxo('tela_enviada', { ordem: i, tipo: tela.tipo, id_externo: eco.id_externo, eco_adotado: true, erro });
        } else {
          if (incerto) incertosNovos.push(incerto);
          await logFluxo('tela_falhou', { ordem: i, tipo: tela.tipo, erro, ...(incerto ? { incerto: true } : {}) });
        }
        // MÍDIA NUNCA TRAVA O FUNIL: vídeo/imagem falhou → loga e SEGUE pro próximo balão (a
        // pergunta SIM/NÃO sai mesmo assim). Falha de TEXTO interrompe o burst (padrão do fluxo
        // de botões). Vale a legenda: quem não viu a imagem ainda recebe o resto do trilho.
        if (tela.tipo !== 'video' && tela.tipo !== 'imagem') break;
      }
    }
  }

  // a explicação saiu (áudio ou texto): marca no estado (o ia-sdr lê as MENSAGENS: metadados.iris.explicou / texto_id T88 — ver iris_voz_robo.ts)
  if (explicouVia) {
    try { await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: null, p_dados: { iris_explicacao_ok: true, iris_explicacao_via: explicouVia } }); } catch { /* best-effort */ }
  }

  // ---- TRAVA "pergunta que não saiu" (envio_pendente.ts): decide ANTES de persistir. Abertura que
  //      não chegou NADA não grava passo/abertura_em; passo que espera resposta grava a marca
  //      envio_pendente_<prefixo> com o que faltou (a próxima mensagem reenvia). Falha sempre vira
  //      evento 'envio_falhou' no audit_log — nunca mais um "avançou mudo". ----
  const pend = decidirPendencia({
    passoAtual, passoNovo: r.passoNovo, telas: r.telas, entregue, envioReal: !dryRunEfetivo, erro,
    passosQueEsperam: PASSOS_ESPERAM_MIDIA, botSaiDeCena: !!(r.acoes?.concluirAnalise || r.acoes?.escalarHumano || r.acoes?.encaminharIaBeneficio),
    pendenteAnterior: pendente, agoraIso: new Date().toISOString(),
    pedidoJaVisto: audioAbertura?.res === 'enviado',
  });
  if (pend.falhou) {
    await logFluxo('envio_falhou', {
      passo_atual: passoAtual, passo_novo: r.passoNovo, erro, enviados, baloes: r.telas.length, reemissao: reemite,
      passo_gravado: !pend.naoGravarPasso,
      pendente: pend.pendente ? { passo: pend.pendente.passo, telas: pend.pendente.telas.length, falhas: pend.pendente.falhas } : null,
    });
  }
  if (pend.naoGravarPasso) {
    // a abertura não tem ações de estado (motor: passo null → só telas), então sair aqui não deixa
    // nada pela metade. Sem bot_avancar_etapa: ultimo_inbound_msg_id fica livre pro reprocesso.
    // (Formulário antes da abertura: o nome dele já foi salvo pelo bot_coletar_nome — inofensivo,
    // é o nome que o lead digitou; a próxima mensagem recomeça pela abertura normal.)
    // TIMEOUT sem eco: só a marca envio_incerto (p_inbound_msg nulo mantém o reprocesso livre)
    if (incertosNovos.length) {
      try { await admin.rpc('bot_avancar_etapa', { p_conversa: conversaId, p_etapa: null, p_dados: { envio_incerto: juntarIncertos(lerIncertos(dq.envio_incerto), incertosNovos) } }); } catch { /* best-effort */ }
    }
    await logRunner(perfil.logAcao, 'envio_falhou_abertura', { dry_run: dryRunEfetivo, baloes: r.telas.length, enviados, erro });
    return json({ ok: true, fluxo: perfil.prefixo, dry_run: dryRunEfetivo, passo_novo: passoAtual, passo_gravado: false, baloes: r.telas.length, enviados, erro });
  }

  if (r.acoes?.perguntouBeneficio) await logFluxo('beneficio_perguntado', { entregue: !pend.falhou, pendente: !!pend.pendente });

  // ---- FECHO (CPF válido; com a pergunta do benefício ligada, a RESPOSTA ou o timeout dela):
  //      qualifica a oportunidade + DISTRIBUI o lead — TUDO agora, junto do ack (era o fecho do
  //      worker quando existia o 'resultado' diferido; a mecânica é a mesma).
  //      Roda também em dry_run: é decisão de estado, não mensagem ao cliente. ----
  let dadosFecho: Record<string, unknown> = {};
  if (r.acoes?.concluirAnalise) {
    // ---- IA SDR (Fase 1): canal com bot_canal_config.ia_enabled entrega o PÓS-FECHO pra IA.
    //      A sessão nasce aqui (etapa qualificacao_inss) e o worker ia-sdr assume a conversa no
    //      próximo minuto. Com IA assumindo: SEM alerta "aguardando ligação" (o time ligaria no
    //      meio da coleta) e SEM precisa_humano no roteamento indefinido — todo o resto do fecho
    //      (etiqueta, roteamento/distribuição, opp qualificada, estado concluído) segue IGUAL.
    //      Só em envio REAL (dry_run simulado não põe IA falando com gente de verdade) e só no
    //      perfil com iaNoFecho (o JUROS nunca: lá a IA é só a do parente, mais abaixo).
    //      Fecho vindo da RESPOSTA do benefício (20/10): a sessão nasce SEMEADA com a resposta
    //      (dados.beneficio_robo) — a IA não repete a pergunta. Timeout: sem semente (abre como hoje). ----
    const sementeIa = passoAtual === 'aguardando_beneficio' && beneficioRobo
      ? { etapa: 'qualificacao_inss', dados: { beneficio_robo: beneficioRobo } }
      : {};
    const iaAssumiu = perfil.iaNoFecho && !dryRunEfetivo && await criarSessaoIaSdr(admin, conversaId, conv, estado, destino, logFluxo, sementeIa);

    // 1) alerta pros atendentes (tipo 'concluido' = "aguardando ligação"; passo ack_cpf).
    if (!iaAssumiu) {
    try {
      await admin.from('alertas_lead_quente').upsert({
        organizacao_id: conv.organizacao_id, conversa_id: conversaId, contato_id: conv.contato_id,
        passo: 'ack_cpf', abandonado_em: new Date().toISOString(), tipo: 'concluido',
      }, { onConflict: 'conversa_id,tipo', ignoreDuplicates: true });
    } catch (e) { await logFluxo('alerta_falhou', { erro: String((e as Error)?.message ?? '').slice(0, 200) }); }
    }

    // 2) etiqueta no contato (por fluxo: bot-video-v1 / bot-emprestimo-v1)
    await aplicarEtiquetaBot(admin, conv.organizacao_id, perfil.etiqueta, conv.contato_id, null);

    // 3) DISTRIBUIÇÃO (distribuirLeadMidia): roteia pro consultor; sem dono nenhum e sem IA →
    //    precisa_humano de equipe ('analise_pronta_contatar_hoje').
    dadosFecho = await distribuirLeadMidia(admin, conversaId, conv, String(dq.nome_completo ?? r.acoes?.salvarNome ?? ''), !iaAssumiu, logFluxo);

    // 4) move a opp pra coluna papel='qualificado' + evento 'qualificado' (padrão da casa).
    //    estado.oportunidade_id foi setado pelo bot_coletar_nome na etapa do nome.
    try {
      let oppId = (estado.oportunidade_id as string | null) ?? null;
      if (!oppId) {
        const { data: o } = await admin.from('oportunidades').select('id')
          .eq('organizacao_id', conv.organizacao_id).eq('contato_id', conv.contato_id).eq('status', 'em_andamento')
          .order('criado_em', { ascending: false }).limit(1).maybeSingle();
        oppId = o?.id ?? null;
      }
      if (oppId) {
        const { data: opp } = await admin.from('oportunidades').select('id, funil_id, coluna_id, status').eq('id', oppId).maybeSingle();
        if (opp?.status === 'em_andamento') {
          const { data: colQ } = await admin.from('funil_colunas').select('id')
            .eq('funil_id', opp.funil_id).eq('papel', 'qualificado').eq('arquivada', false).limit(1).maybeSingle();
          if (colQ?.id && colQ.id !== opp.coluna_id) {
            await admin.from('oportunidades').update({ coluna_id: colQ.id }).eq('id', oppId).eq('status', 'em_andamento');
            await admin.from('oportunidade_eventos').insert({
              organizacao_id: conv.organizacao_id, oportunidade_id: oppId, evento: 'qualificado',
              coluna_anterior_id: opp.coluna_id, coluna_nova_id: colQ.id, executado_por: null,
            });
            await logFluxo('opp_qualificada', { oportunidade_id: oppId, coluna_anterior: opp.coluna_id, coluna_nova: colQ.id });
          }
        }
      } else {
        await logFluxo('opp_nao_encontrada');
      }
    } catch (e) { await logFluxo('opp_qualificar_falhou', { erro: String((e as Error)?.message ?? '').slice(0, 200) }); }

    // 5) estado concluído (o trigger trg_opp_move_qualificado vira no-op — a coluna já mudou —
    //    e fica de rede de segurança se o move explícito falhar). O avanço de etapa acontece no
    //    bot_avancar_etapa logo abaixo (p_etapa 'concluido').
    try { await admin.from('bot_conversa_estado').update({ concluido_em: new Date().toISOString() }).eq('conversa_id', conversaId); } catch { /* best-effort */ }
    await logFluxo('analise_concluida', { dry_run: dryRunEfetivo });
  }

  // ---- JUROS SEM BENEFÍCIO (20/10, modo 'ia_sem_beneficio'): não recebe / incerto / áudio. A IA
  //      (etapa juros_beneficio, semeada com a resposta) pergunta do benefício/parente; resolvido o
  //      "sim" ela chama a RPC juros_beneficio_concluir (passo → 'fim' + fecho de hoje). Aqui: etiqueta
  //      + distribuição e só — SEM Lead Qualificado, SEM concluido_em, SEM etapa 'concluido' (nada de
  //      "Podemos iniciar seu caso?" nem SLA de qualificado pra quem talvez nem seja elegível). Sessão
  //      que não nasce (IA desligada/fora do teste/erro/sessão antiga da conversa; dry_run) →
  //      precisa_humano 'beneficio_nao_sem_ia': o atendente pergunta do parente. NUNCA cai no 'fim'. ----
  if (r.acoes?.encaminharIaBeneficio) {
    const iaBenef = !dryRunEfetivo && await criarSessaoIaSdr(admin, conversaId, conv, estado, destino, logFluxo, {
      etapa: 'juros_beneficio', dados: beneficioRobo ? { beneficio_robo: beneficioRobo } : {}, soNova: true,
    });
    await aplicarEtiquetaBot(admin, conv.organizacao_id, perfil.etiqueta, conv.contato_id, null);
    dadosFecho = await distribuirLeadMidia(admin, conversaId, conv, String(dq.nome_completo ?? ''), false, logFluxo);
    // DEPOIS da distribuição: o bot_pausar('humano_assumiu') dela limpa o precisa_humano
    if (!iaBenef) {
      try {
        await admin.from('conversas').update({
          precisa_humano: true, precisa_humano_motivo: 'beneficio_nao_sem_ia', precisa_humano_em: new Date().toISOString(),
        }).eq('id', conversaId);
      } catch { /* best-effort */ }
    }
    await logFluxo('beneficio_encaminhado', { ia_assumiu: iaBenef, classe: benef?.classe ?? null });
  }

  // ---- 2ª falha (SIM/NÃO, nome, CPF ou 2º desvio de áudio): pausa + precisa_humano.
  //      bot_pausar com motivo próprio NÃO limpa precisa_humano (só 'humano_assumiu' limpa). ----
  if (r.acoes?.escalarHumano) {
    try { await admin.rpc('bot_pausar', { p_conversa: conversaId, p_motivo: `${perfil.logAcao}_${r.acoes.escalarHumano}` }); } catch { /* best-effort */ }
    try {
      await admin.from('conversas').update({ precisa_humano: true, precisa_humano_motivo: r.acoes.escalarHumano, precisa_humano_em: new Date().toISOString() }).eq('id', conversaId);
    } catch { /* best-effort */ }
    await logFluxo('sinalizou_humano', { passo: r.passoNovo, motivo: r.acoes.escalarHumano });
  }

  // ---- avança o passo. p_etapa mantém o valor atual (o passo real vive em passo_<prefixo>, como
  //      o fluxo de botões faz com passo_botoes) — EXCETO no fecho, que grava 'concluido' (dispara
  //      o trigger de qualificado como rede de segurança), e no JUROS sem benefício, que manda null
  //      (fica o que o banco tem — o 'pausado_humano' da distribuição não é desfeito por um valor lido
  //      antes dela); tentativas/desvios nos campos próprios. ----
  await admin.rpc('bot_avancar_etapa', {
    p_conversa: conversaId,
    p_etapa: r.acoes?.concluirAnalise ? 'concluido' : r.acoes?.encaminharIaBeneficio ? null : estado.etapa,
    p_dados: {
      [campoPasso]: r.passoNovo, [campoTentativas]: r.tentativas, desvios_midia: r.desvios,
      ...(passoAtual == null ? { [`${perfil.prefixo}_abertura_em`]: new Date().toISOString() } : {}),
      ...(r.acoes?.registrarRecusa ? { [`${perfil.prefixo}_concluido`]: 'recusou', [`${perfil.prefixo}_recusado_em`]: new Date().toISOString() } : {}),
      ...(r.acoes?.limparRecusa ? { [`${perfil.prefixo}_concluido`]: null } : {}),
      // o nome dado também vai junto do passo (o RPC bot_coletar_nome é best-effort: o "sim" do JUROS B lê dados.nome_completo)
      ...(r.acoes?.salvarNome ? { nome_completo: r.acoes.salvarNome } : {}),
      // formulário seguido: marca o horário (o motor usa pra filtrar o "Sim"/"Olá!" colado nele)
      ...(r.acoes?.viaFormulario ? { [campoFormEm]: new Date().toISOString() } : {}),
      // marca da pergunta que não saiu (null limpa; só escreve a chave quando há o que gravar/limpar)
      ...((pend.pendente || pendente) ? { [campoPendente]: pend.pendente } : {}),
      // PERGUNTA DO BENEFÍCIO: o relógio do timeout (entrou no passo, ou a pergunta pendente foi
      // reenviada — o cliente só a viu agora) e, na resposta/timeout, o que ele disse
      ...((r.acoes?.perguntouBeneficio || (reemite && passoAtual === 'aguardando_beneficio')) ? { beneficio_perguntado_em: new Date().toISOString() } : {}),
      ...(benef ? { beneficio_inss: benef.classe, beneficio_resposta: benef.resposta, beneficio_em: msgBenef.em, beneficio_msg_id: msgBenef.id } : {}),
      // TIMEOUT sem eco ainda (envio_incerto.ts): a próxima execução adota o eco antes da guarda de humano
      ...(incertosNovos.length ? { envio_incerto: juntarIncertos(lerIncertos(dq.envio_incerto), incertosNovos) } : {}),
      ...dadosFecho,
    },
    p_reprompts: 0, p_inbound_msg: inboundMsgId,
  });

  await logRunner(perfil.logAcao, r.passoNovo, { dry_run: dryRunEfetivo, baloes: r.telas.length, enviados, erro, tentativas: r.tentativas, desvios: r.desvios, escalou: !!r.acoes?.escalarHumano, envio_falhou: pend.falhou, pendente: !!pend.pendente, reemitiu: reemite, ...(r.acoes?.viaFormulario ? { via_formulario: true } : {}), ...(benef ? { beneficio: benef.classe } : {}), ...(timeout ? { timeout_beneficio: true } : {}), ...(respostaRecuperada ? { resposta_recuperada: true } : {}) });
  return json({ ok: true, fluxo: perfil.prefixo, dry_run: dryRunEfetivo, passo_novo: r.passoNovo, baloes: r.telas.length, enviados, erro, tentativas: r.tentativas, desvios: r.desvios, pendente: !!pend.pendente, ...(benef ? { beneficio: benef.classe } : {}) });
}


// ======== FLUXO CUSTOM: executa o fluxo montado no painel (ia_fluxos, jsonb) ========
// Lógica pura em fluxo_custom.ts (ESPELHO do simulador do painel). Aqui: IO/envio/persistência,
// no MESMO padrão do fluxo de suporte — resolverEnvio (allowlist/dry), sendText balão a balão,
// insert em mensagens, estado via bot_avancar_etapa com p_etapa ATUAL (o CHECK não aceita custom;
// o passo real vive em dados_qualificacao.cf_*). Guardrail saidaSuja NÃO roda aqui de propósito:
// a copy é ESTÁTICA e do dono do fluxo (mesma decisão dos fluxos de mídia) — não é texto gerado.
async function tratarComFluxoCustom(p: {
  admin: any; conversaId: string; conv: any; canal: any; estado: any; fluxoId: string;
  min: number; max: number; inboundText: string; inboundMsgId: string | null; dryRun: boolean;
  logRunner: (outcome: string, motivo?: string | null, extra?: Record<string, unknown>) => Promise<void>;
}) {
  const { admin, conversaId, conv, canal, estado, fluxoId, min, max, inboundMsgId, dryRun, logRunner } = p;

  const { data: fluxo } = await admin.from('ia_fluxos').select('id, nome, passos, ativo, atualizado_em, gatilho').eq('id', fluxoId).maybeSingle();
  if (!fluxo || fluxo.ativo !== true) {
    // fluxo sumiu/desligado: bot MUDO neste canal (nunca cair no trilho de fábrica em silêncio)
    await logRunner('fluxo_custom', fluxo ? 'fluxo_inativo' : 'fluxo_sumiu', { fluxo_id: fluxoId });
    return json({ ok: true, fluxo: 'custom', skipped: fluxo ? 'fluxo_inativo' : 'fluxo_sumiu', conversa_id: conversaId });
  }
  const passos = (Array.isArray(fluxo.passos) ? fluxo.passos : []) as PassoCustom[];
  if (!passos.length) {
    await logRunner('fluxo_custom', 'fluxo_vazio', { fluxo_id: fluxoId });
    return json({ ok: true, fluxo: 'custom', skipped: 'fluxo_vazio', conversa_id: conversaId });
  }

  const dq = (estado.dados_qualificacao ?? {}) as Record<string, unknown>;
  const versao = String(fluxo.atualizado_em ?? '');
  // "mesmo fluxo" exige mesmo id E mesma versão: se o admin editou o fluxo enquanto a conversa
  // estava no meio, o índice de passo salvo pode apontar pra outro passo — mais seguro RECOMEÇAR
  // (cf_passo é posicional; sem isso, coletaria o dado errado — P2 da revisão).
  const mesmoFluxo = dq.cf_fluxo === fluxoId && dq.cf_versao === versao;
  if (mesmoFluxo && dq.cf_concluido === true) {
    // fluxo já terminou pra esta conversa: o bot cala e o humano segue
    await logRunner('fluxo_custom', 'pos_conclusao_silencio', { fluxo_id: fluxoId });
    return json({ ok: true, fluxo: 'custom', skipped: 'pos_conclusao', conversa_id: conversaId });
  }
  // GATILHO: só controla o INÍCIO. Se a conversa nunca entrou NESTE fluxo (primeira vez), o gatilho
  // decide se começa agora. 'palavra_chave' que não bate = bot fica quieto (re-testa na próxima
  // mensagem). Conversa já engajada neste fluxo (mesmo id, mesmo que versão nova) NUNCA é re-gateada.
  const jaNesteFluxo = dq.cf_fluxo === fluxoId;
  if (!jaNesteFluxo && !gatilhoBate(fluxo.gatilho, p.inboundText)) {
    await logRunner('fluxo_custom', 'gatilho_nao_bateu', { fluxo_id: fluxoId, tipo: (fluxo.gatilho as { tipo?: string })?.tipo ?? 'sempre' });
    return json({ ok: true, fluxo: 'custom', skipped: 'gatilho_nao_bateu', conversa_id: conversaId });
  }
  const cf: EstadoCf = mesmoFluxo
    ? {
        passo: Number(dq.cf_passo ?? 0) || 0,
        dados: ((dq.cf_dados ?? {}) as Record<string, string>),
        tentativas: Number(dq.cf_tentativas ?? 0) || 0,
        concluido: false,
      }
    : { passo: 0, dados: {}, tentativas: 0, concluido: false };   // 1ª vez, canal trocou de fluxo ou fluxo editado: recomeça

  const t = mesmoFluxo ? responderCf(passos, cf, p.inboundText) : avancarCf(passos, cf);
  // interpola {primeiro_nome}/{chave} nos balões usando o que já foi coletado (cf_dados do turno)
  // interpola {primeiro_nome}/{chave} nos textos E legendas de mídia (na ordem), com o que já foi coletado
  t.saidas = t.saidas.map((sd) => sd.tipo === 'texto'
    ? { tipo: 'texto' as const, texto: interpolar(sd.texto, t.estado.dados) }
    : { ...sd, legenda: interpolar(sd.legenda, t.estado.dados) });
  t.baloes = t.saidas.filter((sd) => sd.tipo === 'texto').map((sd) => (sd as { texto: string }).texto);

  const persistir = async (extra: Record<string, unknown> = {}) => {
    await admin.rpc('bot_avancar_etapa', {
      p_conversa: conversaId, p_etapa: estado.etapa,
      p_dados: {
        cf_fluxo: fluxoId, cf_versao: versao, cf_passo: t.estado.passo, cf_dados: t.estado.dados,
        // cf_concluido SEMPRE escrito (o merge do bot_avancar_etapa é raso; condicional deixaria
        // o `true` de um fluxo ANTERIOR grudado no novo — P1 da revisão): true encerra, false reabre.
        cf_tentativas: t.estado.tentativas, cf_concluido: t.estado.concluido, ...extra,
      },
      p_reprompts: 0, p_inbound_msg: inboundMsgId,
    });
  };

  // ---- escada estourada (2 reprompts + 1): pausa + humano, sem balão extra ----
  if (t.escalarHumano) {
    if (!dryRun) {
      await admin.from('conversas').update({ precisa_humano: true, precisa_humano_motivo: 'fluxo_custom_nao_entendeu', precisa_humano_em: new Date().toISOString() }).eq('id', conversaId);
      await admin.rpc('bot_pausar', { p_conversa: conversaId, p_motivo: 'fluxo_custom_escalou' });
    }
    await persistir();
    await logRunner('fluxo_custom', 'escalou_humano', { fluxo_id: fluxoId, passo: t.estado.passo });
    return json({ ok: true, fluxo: 'custom', escalou: true, conversa_id: conversaId });
  }

  // ---- envio (padrão suporte: allowlist/dry, texto puro — roda em Cloud E Evolution) ----
  const { destino, dryRunEfetivo } = await resolverEnvio(admin, conv, dryRun);

  // ---- PERSISTÊNCIA NA FICHA (ANTES do envio: o dado que o cliente já mandou entra na ficha mesmo
  //      se a mensagem de confirmação falhar). RPC GENÉRICA fluxo_persistir_dado — sem título INSS,
  //      sem clobber de dado já preenchido, CPF cru só na coluna própria. Só em envio real. ----
  if (t.coletou && !dryRunEfetivo) {
    try {
      const ehCpf = t.coletou.dado === 'cpf';
      await admin.rpc('fluxo_persistir_dado', {
        p_conversa: conversaId, p_dado: t.coletou.dado,
        p_valor: ehCpf ? (t.coletou.digits ?? '') : t.coletou.valor,
        p_valor_mascarado: ehCpf ? t.coletou.valor : null,
      });
      await logRunner('fluxo_custom', 'dado_persistido', { dado: t.coletou.dado, chave: t.coletou.chave });
    } catch (e) {
      // best-effort: falha aqui NUNCA trava o fluxo (o dado segue em cf_dados)
      await logRunner('fluxo_custom', 'persistencia_falhou', { dado: t.coletou.dado, erro: String((e as Error)?.message ?? '').slice(0, 160) });
    }
  } else if (t.coletou && dryRunEfetivo) {
    await logRunner('fluxo_custom', 'dado_persistido_simulado', { dado: t.coletou.dado });
  }
  let enviados = 0; let erro: string | null = null;
  const transporte = (canal?.transporte ?? 'evolution') as string;
  if (dryRunEfetivo || !destino) {
    if (!destino) erro = 'sem_destino';
    for (let i = 0; i < t.saidas.length; i++) {
      const sd = t.saidas[i];
      if (sd.tipo === 'midia') await logRunner('fluxo_custom', 'midia_simulada', { ordem: i, tipo: sd.midiaTipo, url: sd.url, motivo: erro });
      else await logRunner('fluxo_custom', 'balao_simulado', { ordem: i, texto: sd.texto.slice(0, 140), motivo: erro });
    }
  } else if ((transporte === 'cloud_api' && !canal?.cloud_phone_number_id)
          || (transporte === 'evolution' && !canal?.instancia_externa)
          || (transporte !== 'cloud_api' && transporte !== 'evolution')) {
    erro = 'transporte_nao_suportado';
    await logRunner('fluxo_custom', 'balao_falhou', { erro });
  } else {
    const tx = enviadorDe(canal);
    for (let i = 0; i < t.saidas.length; i++) {
      // teto de 1.8s por gap: itens × sleep + sends tem que caber no lease de 30s
      if (i > 0) await sleep(Math.min(min + Math.random() * (max - min), 1800));
      const sd = t.saidas[i];
      try {
        let sent;
        if (sd.tipo === 'midia') {
          const mtype = sd.midiaTipo === 'video' ? 'video' : 'image';
          const ext = (sd.url.toLowerCase().split('.').pop() || '').split(/[?#]/)[0];
          const MIMES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp' };
          const mime = MIMES[ext] || (sd.midiaTipo === 'video' ? 'video/mp4' : 'image/jpeg');
          const fname = (sd.url.split('/').pop() || '').split(/[?#]/)[0] || (sd.midiaTipo === 'video' ? 'video.mp4' : 'imagem.jpg');
          sent = await tx.sendMedia(destino, mtype, mime, sd.url, fname, sd.legenda || undefined);
        } else {
          sent = await tx.sendText(destino, sd.texto);
        }
        const idExterno = sent?.key?.id ?? null;
        if (!idExterno) throw new Error('sem_id_retorno');
        await admin.from('mensagens').insert({
          organizacao_id: conv.organizacao_id, conversa_id: conversaId, direcao: 'saida',
          tipo: sd.tipo === 'midia' ? (sd.midiaTipo === 'video' ? 'video' : 'imagem') : 'texto',
          conteudo: sd.tipo === 'midia' ? (sd.legenda || (sd.midiaTipo === 'video' ? '🎬 vídeo' : '🖼 imagem')) : sd.texto,
          autor_id: null, origem: 'bot', status: 'enviada', id_externo: idExterno,
          metadados: { fluxo: 'custom', fluxo_id: fluxoId, passo: t.estado.passo, ...(sd.tipo === 'midia' ? { media_url: sd.url, midia_tipo: sd.midiaTipo } : {}) },
        });
        enviados++;
      } catch (e) {
        const msg = String((e as Error)?.message ?? 'falha_envio').slice(0, 300);
        if (sd.tipo === 'midia') {
          // MÍDIA NUNCA TRAVA O FUNIL (paridade byte-a-byte com o fluxo de vídeo vivo): a mídia
          // pode falhar (URL, download síncrono do Baileys), mas a PERGUNTA/próximos balões ainda
          // saem. Loga e segue — não escala humano só porque a mídia caiu.
          await logRunner('fluxo_custom', 'midia_falhou', { ordem: i, url: sd.url, erro: msg });
          continue;
        }
        erro = msg;
        await logRunner('fluxo_custom', 'envio_falhou', { ordem: i, tipo: sd.tipo, erro });
        break;   // TEXTO falhou: não derrama os próximos itens e escala humano
      }
    }
  }

  // ---- falha de envio REAL no meio dos balões: o cliente recebeu parte (ou nada) e o estado ia
  //      avançar como se tivesse entregue tudo (P1). Em vez disso, chama humano e NÃO avança o passo
  //      (persiste o estado ANTERIOR pra não coletar resposta de um balão que o cliente não viu). ----
  if (erro && !dryRunEfetivo && destino) {
    await admin.from('conversas').update({ precisa_humano: true, precisa_humano_motivo: 'fluxo_custom_envio_falhou', precisa_humano_em: new Date().toISOString() }).eq('id', conversaId);
    await admin.rpc('bot_pausar', { p_conversa: conversaId, p_motivo: 'fluxo_custom_envio_falhou' });
    await admin.rpc('bot_avancar_etapa', {
      p_conversa: conversaId, p_etapa: estado.etapa,
      p_dados: { cf_fluxo: fluxoId, cf_versao: versao, cf_passo: cf.passo, cf_dados: cf.dados, cf_tentativas: cf.tentativas, cf_concluido: false },
      p_reprompts: 0, p_inbound_msg: inboundMsgId,
    });
    await logRunner('fluxo_custom', 'envio_falhou_handoff', { fluxo_id: fluxoId, enviados, erro });
    return json({ ok: true, fluxo: 'custom', envio_falhou: true, enviados_reais: enviados, erro, conversa_id: conversaId });
  }

  // ---- ações: o cf-state avança em dry_run (padrão da casa), mas efeitos REAIS (etiqueta, handoff,
  //      entrega pra IA) NÃO disparam em modo teste/dry — senão um teste marcaria/pausaria a conversa
  //      de verdade (P2 da revisão). Em dry, apenas registra o que ACONTECERIA. ----
  let iaAssumiu = false;
  let pediuIa = false;
  let pediuHumano = false;
  for (const a of t.acoes) {
    if (a.etiqueta) {
      if (dryRunEfetivo) await logRunner('fluxo_custom', 'etiqueta_simulada', { etiqueta: a.etiqueta });
      else await aplicarEtiquetaBot(admin, conv.organizacao_id, a.etiqueta, conv.contato_id, conversaId);
    }
    if (a.etiquetaId) {
      // etiqueta EXISTENTE (por id): resolve o NOME e aplica pelo MESMO caminho de sempre (arrays
      // text[] que o painel inteiro usa) — não mexe na junção por id, então nada dessincroniza.
      if (dryRunEfetivo) await logRunner('fluxo_custom', 'etiqueta_id_simulada', { etiqueta_id: a.etiquetaId });
      else {
        try {
          const { data: et } = await admin.from('etiquetas').select('nome')
            .eq('organizacao_id', conv.organizacao_id).eq('id', a.etiquetaId).maybeSingle();
          if (et?.nome) await aplicarEtiquetaBot(admin, conv.organizacao_id, et.nome, conv.contato_id, conversaId);
          else await logRunner('fluxo_custom', 'etiqueta_id_sumiu', { etiqueta_id: a.etiquetaId });
        } catch (e) { await logRunner('fluxo_custom', 'etiqueta_id_falhou', { erro: String((e as Error)?.message ?? '').slice(0, 200) }); }
      }
    }
    if (a.moverEtapaId) {
      // move a oportunidade da conversa pra coluna escolhida (só colunas NEUTRAS: ganho/perdido
      // exigem motivo — automação de fechamento é outra história). Best-effort, respeita dry_run.
      if (dryRunEfetivo) await logRunner('fluxo_custom', 'mover_etapa_simulada', { etapa_id: a.moverEtapaId });
      else {
        try {
          let oppId = (estado?.oportunidade_id as string | null) ?? null;
          if (!oppId) {
            const { data: o } = await admin.from('oportunidades').select('id')
              .eq('organizacao_id', conv.organizacao_id).eq('contato_id', conv.contato_id).eq('status', 'em_andamento')
              .order('criado_em', { ascending: false }).limit(1).maybeSingle();
            oppId = o?.id ?? null;
          }
          if (!oppId) { await logRunner('fluxo_custom', 'mover_etapa_sem_opp', { etapa_id: a.moverEtapaId }); }
          else {
            const { data: opp } = await admin.from('oportunidades').select('id, funil_id, coluna_id, status').eq('id', oppId).maybeSingle();
            const { data: col } = await admin.from('funil_colunas').select('id, funil_id, resultado, arquivada')
              .eq('organizacao_id', conv.organizacao_id).eq('id', a.moverEtapaId).maybeSingle();
            if (!opp || opp.status !== 'em_andamento') await logRunner('fluxo_custom', 'mover_etapa_opp_fechada', { etapa_id: a.moverEtapaId });
            else if (!col || col.arquivada) await logRunner('fluxo_custom', 'mover_etapa_col_invalida', { etapa_id: a.moverEtapaId });
            else if (col.funil_id !== opp.funil_id) await logRunner('fluxo_custom', 'mover_etapa_outro_funil', { etapa_id: a.moverEtapaId });
            else if (col.resultado !== 'neutro') await logRunner('fluxo_custom', 'mover_etapa_terminal_ignorada', { etapa_id: a.moverEtapaId, resultado: col.resultado });
            else if (col.id === opp.coluna_id) { await logRunner('fluxo_custom', 'mover_etapa_ja_na_coluna', { etapa_id: a.moverEtapaId }); }
            else {
              await admin.from('oportunidades').update({ coluna_id: col.id }).eq('id', oppId).eq('status', 'em_andamento');
              await logRunner('fluxo_custom', 'etapa_movida', { oportunidade_id: oppId, coluna_anterior: opp.coluna_id, coluna_nova: col.id });
            }
          }
        } catch (e) { await logRunner('fluxo_custom', 'mover_etapa_falhou', { erro: String((e as Error)?.message ?? '').slice(0, 200) }); }
      }
    }
    if (a.entregarIa) {
      pediuIa = true;
      if (!dryRunEfetivo && !iaAssumiu) {
        iaAssumiu = await criarSessaoIaSdr(admin, conversaId, conv, estado, destino,
          async (e: string, x?: Record<string, unknown>) => { await logRunner('fluxo_custom', e, x ?? {}); });
      }
    }
    if (a.chamarHumano) pediuHumano = true;
  }
  // pediu humano OU pediu IA e ela não assumiu (desligada/modo teste): não deixa o lead no vácuo →
  // humano. Em dry/teste NÃO pausa a conversa de verdade — só registra.
  if ((pediuHumano || (pediuIa && !iaAssumiu)) && !iaAssumiu) {
    if (dryRunEfetivo) {
      await logRunner('fluxo_custom', 'handoff_simulado', { motivo: pediuHumano ? 'chamar_humano' : 'ia_indisponivel' });
    } else {
      await admin.from('conversas').update({ precisa_humano: true, precisa_humano_motivo: 'fluxo_custom', precisa_humano_em: new Date().toISOString() }).eq('id', conversaId);
      await admin.rpc('bot_pausar', { p_conversa: conversaId, p_motivo: 'fluxo_custom_handoff' });
    }
  }

  await persistir();
  if (t.estado.concluido) {
    try { await admin.from('bot_conversa_estado').update({ concluido_em: new Date().toISOString() }).eq('conversa_id', conversaId); } catch { /* best-effort */ }
  }
  await logRunner('fluxo_custom', t.estado.concluido ? 'concluido' : `passo_${t.estado.passo}`, {
    fluxo_id: fluxoId, dry_run: dryRunEfetivo, itens: t.saidas.length, baloes: t.baloes.length, enviados, erro,
    ia_assumiu: iaAssumiu, aguardando: t.aguardando,
  });
  return json({ ok: true, fluxo: 'custom', dry_run: dryRunEfetivo, itens: t.saidas.length, enviados_reais: enviados, erro, conversa_id: conversaId });
}

/** Saudação do dono (mesma do emprestimo_pos_fluxo): "Olá, bom dia|boa tarde|boa noite, tudo bem?"
 *  pela hora de São Paulo. Só usada na retomada de formulário travado. */
function saudacaoDono(agora = new Date()): string {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hourCycle: 'h23' }).format(agora));
  return `Olá, ${h < 12 ? 'bom dia' : h < 18 ? 'boa tarde' : 'boa noite'}, tudo bem?`;
}
