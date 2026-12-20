// REATIVAÇÃO da sessão da IA no FECHO de um fluxo REINICIADO pelo sistema (hotfix 26/10).
// A volta pelo anúncio (cron anuncio_fluxo_zero → SQL anuncio_fluxo_zero_executar) põe a sessão da conversa em
// 'encerrada', zera o robô (dados_qualificacao = { retomada_em }) e o fluxo roda DO ZERO. No fecho, o
// criarSessaoIaSdr fazia upsert ignoreDuplicates: a linha antiga (encerrada) ficava como estava — a IA nunca abria
// (não perguntava o benefício nem as financeiras) e o lead ficava esperando humano (Patricia, Carla, Laura, Estela).
// Regra do dono: "o fluxo se reinicia do zero" → no fecho a IA assume IGUAL a um lead novo. Espelha o
// ia_conversa_recomecar (etapa, ativa, processar_apos agora, tentativas_erro 0, dados novos) MENOS os documentos:
// docs / cobertura_extratos / e-mail já recebidos ficam no checklist. ATENÇÃO: ao passar nas portas a IA manda de
// novo a pré-aprovada + a lista FIXA de documentos (DOC_TEMPLATE), como pra um lead novo — o checklist guardado só
// pesa nos turnos seguintes.
// Só reativa: sessão 'encerrada' PELO REINÍCIO (dados.encerrada_por = fluxo_zero_anuncio / reinicio_fluxo_anuncio_23_10
// — o retomada_robo também grava retomada_em sem reiniciar nada) + reinício recente (dados_qualificacao.retomada_em
// < 24 h) + IA não desligada pelo atendente (desativado_manual, o mesmo do anuncio_fluxo_zero_candidatos) + sem
// representação (aguardando_humano='representacao') e sem recusa registrada (recusou) — as mesmas exclusões do
// anuncio_ia_zero_candidatos e as que o emprestimo_pos_fluxo_candidatos lê desta sessão — + contato fora de opt-out,
// dentro do RS, sem card ganho e não NE. Qualquer dúvida/erro de leitura → NÃO reativa. O UPDATE é condicional
// (status ainda 'encerrada'): corrida com o toggle não religa.
// Não reativou com a sessão sabidamente encerrada (MOTIVOS_SEM_DONO) → quem chama trata como "IA não assumiu"
// (fallback de sempre: alerta + distribuição marca precisa_humano se ninguém pegar) — nunca silêncio.
// (retomada_atendimento_log não é legível pelo service_role — sem GRANT — por isso a marca é a do estado do robô.)

export const JANELA_REATIVACAO_MS = 24 * 60 * 60_000;
const FOLGA_RELOGIO_MS = 5 * 60_000;
/** marcas de quem encerra a sessão AO REINICIAR o fluxo (anuncio_fluxo_zero_executar / juros_reinicio_lote_tick) */
export const MARCAS_REINICIO = new Set(['fluxo_zero_anuncio', 'reinicio_fluxo_anuncio_23_10']);
/** não reativou e a sessão está ENCERRADA (ninguém é dono): o fecho trata como IA que não assumiu */
export const MOTIVOS_SEM_DONO = new Set([
  'representacao', 'recusa_registrada', 'encerrada_sem_marca_de_reinicio', 'sem_reinicio', 'reinicio_fora_da_janela',
  'erro_leitura_elegibilidade', 'erro_update',
  // 29/11: desligada à mão DEPOIS do reinício — ninguém é dono: o fecho trata como "IA não assumiu" (alerta à equipe), nunca silêncio
  'ia_desligada_pelo_atendente',
]);

export interface SessaoExistente { id?: string; status?: string | null; etapa?: string | null; dados?: Record<string, unknown> | null }

export interface EntradaReativacao {
  sessao: SessaoExistente | null;
  /** bot_conversa_estado.dados_qualificacao.retomada_em lido no início do request (marca do reinício) */
  retomadaEm: unknown;
  agoraMs: number;
  optout: boolean; foraRs: boolean; ganho: boolean; naoElegivel: boolean;
}
export type DecisaoReativacao = { reativar: true } | { reativar: false; motivo: string };

/** Decide se a sessão antiga (conflito do upsert) volta a ser da IA como sessão nova. Puro. */
export function decidirReativacao(e: EntradaReativacao): DecisaoReativacao {
  const s = e.sessao;
  if (!s) return { reativar: false, motivo: 'sem_sessao' };
  if (s.status !== 'encerrada') return { reativar: false, motivo: `sessao_${s.status ?? 'desconhecida'}` };
  const d = (s.dados ?? {}) as Record<string, unknown>;
  // 29/11 (dono, caso Jessica: voltou pelo anúncio, o robô refez tudo e a IA não assumiu por um "desligar a IA" de AGOSTO — "isso não pode
  // acontecer de jeito nenhum"): o desligar à mão vale só se for DEPOIS do reinício pelo anúncio. Desligado antes (ou sem data) = o fluxo
  // recomeçou do zero e a IA atende como lead novo.
  const tReinicio = Date.parse(String(e.retomadaEm ?? ''));
  const tDesligou = Date.parse(String(d.desligado_manual_em ?? ''));
  const desligadoDepoisDoReinicio = Number.isFinite(tDesligou) && Number.isFinite(tReinicio) && tDesligou > tReinicio;
  if ((d.desativado_manual === true || d.desativado_manual === 'true') && (desligadoDepoisDoReinicio || !Number.isFinite(tReinicio))) {
    return { reativar: false, motivo: 'ia_desligada_pelo_atendente' };
  }
  // mesmos nomes do anuncio_ia_zero_candidatos (menor/tutela/curatela = humano; recusa reconhecida pela IA)
  if (d.aguardando_humano === 'representacao') return { reativar: false, motivo: 'representacao' };
  if (d.recusou === true || d.recusou === 'true') return { reativar: false, motivo: 'recusa_registrada' };
  if (!MARCAS_REINICIO.has(String(d.encerrada_por ?? ''))) return { reativar: false, motivo: 'encerrada_sem_marca_de_reinicio' };
  const t = Date.parse(String(e.retomadaEm ?? ''));
  if (!Number.isFinite(t)) return { reativar: false, motivo: 'sem_reinicio' };
  if (e.agoraMs - t > JANELA_REATIVACAO_MS || t - e.agoraMs > FOLGA_RELOGIO_MS) return { reativar: false, motivo: 'reinicio_fora_da_janela' };
  // mesmos nomes do anuncio_fluxo_zero_candidatos
  if (e.optout) return { reativar: false, motivo: 'optout' };
  if (e.foraRs) return { reativar: false, motivo: 'fora_rs' };
  if (e.ganho) return { reativar: false, motivo: 'cliente_fechado' };
  if (e.naoElegivel) return { reativar: false, motivo: 'nao_elegivel' };
  return { reativar: true };
}

/** Cards do contato → ganho / NE (perdido|cancelado sem nenhum em_andamento), como no anuncio_fluxo_zero_candidatos. */
export function situacaoOpps(status: string[]): { ganho: boolean; naoElegivel: boolean } {
  const tem = (x: string) => status.includes(x);
  return { ganho: tem('ganho'), naoElegivel: (tem('perdido') || tem('cancelado')) && !tem('em_andamento') };
}

/** A semente tem a resposta do benefício com horário válido? (espelho de beneficioRoboDe/marcoBeneficioRobo do ia-sdr
 *  para dados sem processado_ate e sem abertura_enviada — o caso de uma sessão recém-nascida). */
export function sementeTemMarcoBeneficio(semente: Record<string, unknown> | null | undefined): boolean {
  const b = semente?.beneficio_robo;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return false;
  const o = b as Record<string, unknown>;
  if (o.perguntou === false) return false;
  const em = typeof o.em === 'string' ? o.em.trim() : '';
  return !!em && Number.isFinite(Date.parse(em));
}

/** dados da sessão reativada = os de uma sessão NOVA (semente do chamador) + corte de leitura + e-mail já colhido +
 *  marca de auditoria. Lead novo sem semente lê a partir do nascimento (criado_em, aqui antigo) → processado_ate =
 *  agora faz o mesmo e não reingere o histórico velho. Com a resposta do benefício semeada, quem manda é o marco
 *  dela (o ia-sdr só usa o marco SEM processado_ate) — igual ao lead novo semeado. Nada do processo antigo fica
 *  (abertura_enviada, aguardando_humano, financeiras_*, recusou, retomada_auto_em…). Puro. */
export function dadosReativacao(p: {
  semente?: Record<string, unknown>; antigos?: Record<string, unknown> | null; agoraIso: string;
  de: { status: string | null; etapa: string | null }; retomadaEm: string;
}): Record<string, unknown> {
  const a = (p.antigos ?? {}) as Record<string, unknown>;
  const email = typeof a.email === 'string' && a.email.trim() ? a.email : null;
  return {
    ...(sementeTemMarcoBeneficio(p.semente) ? {} : { processado_ate: p.agoraIso }),
    ...(email ? { email } : {}),
    ...(a.email_a_criar === true ? { email_a_criar: true } : {}),
    reativada_fluxo_zero_em: p.agoraIso,
    // auditoria (aninhado: nenhuma trava lê daqui): de onde veio a sessão
    reativada_de: {
      status: p.de.status, etapa: p.de.etapa, retomada_em: p.retomadaEm,
      encerrada_por: typeof a.encerrada_por === 'string' ? a.encerrada_por : null,
      humano_antes: typeof a.aguardando_humano === 'string' ? a.aguardando_humano : null,
    },
    ...(p.semente ?? {}),
  };
}

/** Patch do UPDATE: os campos que o upsert de uma sessão nova gravaria + tentativas_erro 0. docs e
 *  cobertura_extratos NÃO entram (ficam como estão). Puro. */
export function patchReativacao(p: {
  etapa: string; dados: Record<string, unknown>; canalId: string; contatoId: string; oportunidadeId: string | null; agoraIso: string;
}): Record<string, unknown> {
  return {
    etapa: p.etapa, status: 'ativa', processar_apos: p.agoraIso, tentativas_erro: 0, dados: p.dados,
    canal_id: p.canalId, contato_id: p.contatoId, oportunidade_id: p.oportunidadeId, atualizado_em: p.agoraIso,
  };
}

export type ResultadoReativacao =
  | { sessaoId: string; de: { status: string | null; etapa: string | null } }
  | { sessaoId: null; motivo: string };

/** Conflito com sessão ENCERRADA que não foi reativada (ninguém fala com o lead): o fecho deve agir como "IA não
 *  assumiu". Sessão viva / desligada à mão / NE / ganho / opt-out / fora do RS / estado desconhecido → false (hoje). */
export function semDonoAposConflito(r: ResultadoReativacao | null): boolean {
  return !!r && r.sessaoId === null && MOTIVOS_SEM_DONO.has(r.motivo);
}

/** IO: lê a sessão antiga + elegibilidade, decide e faz o UPDATE condicional. Nunca lança. */
export async function reativarSessaoReiniciada(
  // deno-lint-ignore no-explicit-any
  admin: any,
  p: {
    conversaId: string; conv: { organizacao_id: string; canal_id: string; contato_id: string };
    // deno-lint-ignore no-explicit-any
    estado: any; etapa: string; semente?: Record<string, unknown>; agora?: Date;
  },
): Promise<ResultadoReativacao> {
  try {
    const agora = p.agora ?? new Date();
    const retomadaEm = ((p.estado?.dados_qualificacao ?? {}) as Record<string, unknown>).retomada_em ?? null;
    const { data: s, error: eS } = await admin.from('ia_sessoes')
      .select('id, status, etapa, dados').eq('conversa_id', p.conversaId).maybeSingle();
    if (eS) return { sessaoId: null, motivo: 'erro_leitura_sessao' };
    // corte barato antes das leituras de elegibilidade (sessão não encerrada / sem reinício / desligada)
    const pre = decidirReativacao({ sessao: s ?? null, retomadaEm, agoraMs: agora.getTime(), optout: false, foraRs: false, ganho: false, naoElegivel: false });
    if (!pre.reativar) return { sessaoId: null, motivo: pre.motivo };
    const [opt, rs, opps] = await Promise.all([
      admin.from('wa_optout').select('contato_id').eq('contato_id', p.conv.contato_id).limit(1),
      admin.rpc('fn_ddd_fora_rs', { p_contato: p.conv.contato_id }),
      admin.from('oportunidades').select('status').eq('organizacao_id', p.conv.organizacao_id).eq('contato_id', p.conv.contato_id),
    ]);
    if (opt?.error || rs?.error || opps?.error) return { sessaoId: null, motivo: 'erro_leitura_elegibilidade' };
    const so = situacaoOpps(((opps.data ?? []) as Array<{ status: unknown }>).map((o) => String(o.status)));
    const dec = decidirReativacao({
      sessao: s, retomadaEm, agoraMs: agora.getTime(),
      optout: ((opt.data ?? []) as unknown[]).length > 0, foraRs: rs.data === true, ...so,
    });
    if (!dec.reativar) return { sessaoId: null, motivo: dec.motivo };
    const agoraIso = agora.toISOString();
    const de = { status: (s.status as string | null) ?? null, etapa: (s.etapa as string | null) ?? null };
    const patch = patchReativacao({
      etapa: p.etapa,
      dados: dadosReativacao({ semente: p.semente, antigos: s.dados, agoraIso, de, retomadaEm: String(retomadaEm) }),
      canalId: p.conv.canal_id, contatoId: p.conv.contato_id,
      oportunidadeId: (p.estado?.oportunidade_id as string | null | undefined) ?? null, agoraIso,
    });
    const { data: up, error: eU } = await admin.from('ia_sessoes').update(patch)
      .eq('id', s.id).eq('status', 'encerrada').select('id');
    if (eU) return { sessaoId: null, motivo: 'erro_update' };
    if (!up?.length) return { sessaoId: null, motivo: 'status_mudou' };
    return { sessaoId: String(s.id), de };
  } catch {
    return { sessaoId: null, motivo: 'erro' };
  }
}
