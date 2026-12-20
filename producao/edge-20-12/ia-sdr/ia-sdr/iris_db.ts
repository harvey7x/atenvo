// IRIS (31/10) — o que a Iris lê e grava no banco, pelo contrato comum das partes (RPCs service_role).
//
// TODA chamada é tolerante: tabela/coluna/função que ainda não existe (migração da Iris não aplicada) devolve o
// "desligado"/vazio — nunca derruba o turno da IA de hoje. Nada aqui roda com a Iris desligada no número.
import { irisCanalDe, type FormaRetorno, type IrisCanal, type IrisTexto, type OpcaoLigacao, type Periodo } from './iris.ts';

// deno-lint-ignore no-explicit-any
type Admin = any;

/** bot_canal_config.iris_config (+ numeros_teste) do número. Coluna ausente / erro / desligada → null. */
export async function lerIrisCanal(admin: Admin, canalId: string): Promise<IrisCanal | null> {
  try {
    const { data, error } = await admin.from('bot_canal_config').select('iris_config, numeros_teste').eq('canal_id', canalId).maybeSingle();
    if (error || !data) return null;
    return irisCanalDe((data as Record<string, unknown>).iris_config, (data as Record<string, unknown>).numeros_teste);
  } catch { return null; }
}

/** iris_ativa_para(p_canal, p_telefone): ligada + somente_teste → só os numeros_teste. Erro → desligada. */
export async function irisAtivaPara(admin: Admin, canalId: string, telefone: string): Promise<{ ativa: boolean; erro?: string }> {
  try {
    const { data, error } = await admin.rpc('iris_ativa_para', { p_canal: canalId, p_telefone: telefone });
    if (error) return { ativa: false, erro: String(error.message ?? 'erro').slice(0, 160) };
    return { ativa: data === true };
  } catch (e) { return { ativa: false, erro: String((e as Error)?.message ?? 'erro').slice(0, 160) }; }
}

/** iris_textos inteira (são poucas linhas). Sem a tabela → mapa vazio (vale o rascunho de reserva, só para teste). */
export async function carregarTextosIris(admin: Admin): Promise<Map<string, IrisTexto>> {
  const mapa = new Map<string, IrisTexto>();
  try {
    const { data, error } = await admin.from('iris_textos').select('id, texto, tipo, selo, aprovado, audio_path, duracao_s');
    if (error || !Array.isArray(data)) return mapa;
    for (const r of data as Array<Record<string, unknown>>) {
      const id = String(r.id ?? '').trim();
      if (!id) continue;
      mapa.set(id, {
        id, texto: String(r.texto ?? ''), tipo: r.tipo === 'audio' ? 'audio' : 'texto', selo: String(r.selo ?? ''),
        aprovado: r.aprovado === true, audio_path: r.audio_path ? String(r.audio_path) : null,
        duracao_s: Number.isFinite(Number(r.duracao_s)) ? Number(r.duracao_s) : null, fonte: 'banco',
      });
    }
  } catch { /* sem a tabela: reserva */ }
  return mapa;
}

function paraBase64(bytes: Uint8Array): string {
  let bin = ''; const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(bin);
}
/** O áudio fixo (bucket script-midia, iris/<id>-<hash>.ogg) em base64 — a Evolution recusa link na nota de voz. */
export async function baixarAudioIris(admin: Admin, path: string): Promise<string | null> {
  try {
    if (!path) return null;
    const { data, error } = await admin.storage.from('script-midia').download(path);
    if (error || !data) return null;
    const bytes = new Uint8Array(await data.arrayBuffer());
    if (!bytes.length || bytes.length > 5 * 1024 * 1024) return null;   // áudio fixo tem de 5 a 20 s: dezenas de KB
    return paraBase64(bytes);
  } catch { return null; }
}

export interface AtendenteIris {
  id: string | null; nome: string | null;
  // 01/11 (N1): o que o banco já devolve em iris_atendente_json — o artigo ("a"/"o"), o turno e o turno falado
  artigo?: 'a' | 'o' | null; turno?: 'manha' | 'tarde' | 'ambos' | null; turno_falado?: string | null;
}
export interface PeriodosDono { atendente: AtendenteIris | null; periodos: OpcaoLigacao[] }
function lerAtendente(at: unknown): AtendenteIris | null {
  if (!at || typeof at !== 'object') return null;
  const a = at as Record<string, unknown>;
  const turno = a.turno === 'manha' || a.turno === 'tarde' || a.turno === 'ambos' ? a.turno : null;
  return {
    id: a.id ? String(a.id) : null, nome: a.nome ? String(a.nome) : null,
    artigo: a.artigo === 'a' || a.artigo === 'o' ? a.artigo : null, turno, turno_falado: a.turno_falado ? String(a.turno_falado) : null,
  };
}
/** iris_periodos_do_dono(p_conversa): os próximos 3 dias úteis em que o DONO do cliente atende. */
export async function periodosDoDono(admin: Admin, conversaId: string): Promise<PeriodosDono | null> {
  try {
    const { data, error } = await admin.rpc('iris_periodos_do_dono', { p_conversa: conversaId });
    if (error || !data || typeof data !== 'object') return null;
    const d = data as Record<string, unknown>;
    const periodos = (Array.isArray(d.periodos) ? d.periodos : []).map((p) => p as Record<string, unknown>)
      .filter((p) => (p.periodo === 'manha' || p.periodo === 'tarde') && /^\d{4}-\d{2}-\d{2}/.test(String(p.dia ?? '')))
      .map((p) => ({ dia: String(p.dia).slice(0, 10), periodo: p.periodo as Periodo, rotulo: p.rotulo_falado ? String(p.rotulo_falado) : undefined }));
    return { atendente: lerAtendente(d.atendente), periodos };
  } catch { return null; }
}

export interface LigacaoRpc { ok: boolean; ligacao_id: string | null; atendente: string | null; dia_falado: string | null; periodo_falado: string | null; erro?: string }
/** iris_marcar_ligacao: grava a ligação, cria o lembrete do atendente e a notificação no sino (lado do banco). */
export async function marcarLigacao(admin: Admin, o: { conversaId: string; dia: string; periodo: Periodo; hora: string | null; motivo: string | null }): Promise<LigacaoRpc> {
  try {
    const { data, error } = await admin.rpc('iris_marcar_ligacao', {
      p_conversa: o.conversaId, p_dia: o.dia, p_periodo: o.periodo, p_hora: o.hora ?? null, p_motivo: o.motivo ?? null,
    });
    if (error) return { ok: false, ligacao_id: null, atendente: null, dia_falado: null, periodo_falado: null, erro: String(error.message ?? 'erro').slice(0, 160) };
    const d = (data ?? {}) as Record<string, unknown>;
    if (d.ok !== true) return { ok: false, ligacao_id: null, atendente: null, dia_falado: null, periodo_falado: null, erro: String(d.erro ?? 'nao_marcou').slice(0, 160) };
    const at = d.atendente;
    const nome = at && typeof at === 'object' ? String((at as Record<string, unknown>).nome ?? '') : String(at ?? '');
    return {
      ok: true, ligacao_id: d.ligacao_id ? String(d.ligacao_id) : null, atendente: nome.trim() || null,
      dia_falado: d.dia_falado ? String(d.dia_falado) : null, periodo_falado: d.periodo_falado ? String(d.periodo_falado) : null,
    };
  } catch (e) { return { ok: false, ligacao_id: null, atendente: null, dia_falado: null, periodo_falado: null, erro: String((e as Error)?.message ?? 'erro').slice(0, 160) }; }
}

// ---------------------------------------------------------------------------------------------------------------
// 01/11 — N1 "pergunta e avisa", eventos com detalhe (guarda crítica), motivo da trava e o corte do /clean
// ---------------------------------------------------------------------------------------------------------------
export interface AvisoRpc extends LigacaoRpc {
  forma: FormaRetorno;
  atendente_falado: string | null;         // "a Juliana"
  atendenteInfo: AtendenteIris | null;
  agora_no_turno: boolean | null;          // o dono estava no horário dele quando o aviso saiu (fora → T73)
  dia: string | null; periodo: Periodo | null;
}
const falhaAviso = (forma: FormaRetorno, erro: string): AvisoRpc => ({
  ok: false, ligacao_id: null, atendente: null, dia_falado: null, periodo_falado: null, erro: erro.slice(0, 160),
  forma, atendente_falado: null, atendenteInfo: null, agora_no_turno: null, dia: null, periodo: null,
});
const rpcInexistente = (e: { code?: string; message?: string } | null | undefined): boolean =>
  !!e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function|does not exist/i.test(String(e.message ?? '')));

/** iris_avisar_retorno (migração 20261101210000): avisa o DONO do cliente (lembrete + sino) do retorno que o cliente
 *  escolheu — ligação (dia/período) ou mensagem. Sem a função no banco (migração não aplicada) a LIGAÇÃO cai na
 *  iris_marcar_ligacao de 31/10 (o mesmo aviso); a MENSAGEM não tem caminho antigo → erro (quem chama avisa a equipe). */
export async function avisarRetorno(admin: Admin, o: { conversaId: string; forma: FormaRetorno; dia: string | null; periodo: Periodo | null; hora: string | null; motivo: string | null }): Promise<AvisoRpc> {
  try {
    const { data, error } = await admin.rpc('iris_avisar_retorno', {
      p_conversa: o.conversaId, p_forma: o.forma, p_dia: o.dia ?? null, p_periodo: o.periodo ?? null, p_hora: o.hora ?? null, p_motivo: o.motivo ?? null,
    });
    if (error) {
      if (rpcInexistente(error) && o.forma === 'ligacao' && o.dia && o.periodo) {
        const r = await marcarLigacao(admin, { conversaId: o.conversaId, dia: o.dia, periodo: o.periodo, hora: o.hora, motivo: o.motivo });
        return { ...r, forma: 'ligacao', atendente_falado: null, atendenteInfo: null, agora_no_turno: null, dia: r.ok ? o.dia : null, periodo: r.ok ? o.periodo : null };
      }
      return falhaAviso(o.forma, String(error.message ?? 'erro'));
    }
    const d = (data ?? {}) as Record<string, unknown>;
    if (d.ok !== true) return falhaAviso(o.forma, String(d.erro ?? 'nao_avisou'));
    const info = lerAtendente(d.atendente);
    const nome = info?.nome ?? (typeof d.atendente === 'string' ? d.atendente : null);
    return {
      ok: true, ligacao_id: d.ligacao_id ? String(d.ligacao_id) : null, atendente: nome ? String(nome).trim() || null : null,
      dia_falado: d.dia_falado ? String(d.dia_falado) : null, periodo_falado: d.periodo_falado ? String(d.periodo_falado) : null,
      forma: d.forma === 'mensagem' ? 'mensagem' : o.forma, atendente_falado: d.atendente_falado ? String(d.atendente_falado) : null,
      atendenteInfo: info, agora_no_turno: typeof d.agora_no_turno === 'boolean' ? d.agora_no_turno : null,
      dia: d.dia ? String(d.dia).slice(0, 10) : o.dia, periodo: d.periodo === 'manha' || d.periodo === 'tarde' ? d.periodo : o.periodo,
    };
  } catch (e) { return falhaAviso(o.forma, String((e as Error)?.message ?? 'erro')); }
}

/** iris_evento_registrar (migração 20261101210000): evento com DETALHE (jsonb) — 'guarda_critica' {categoria, trecho} e os
 *  'conversa_*' desta frente. Melhor esforço: sem a função no banco, nada (o evento do ia_eventos continua). */
export async function registrarEventoDetalhe(admin: Admin, conversaId: string, tipo: string, detalhe: Record<string, unknown>, etapa: string | null = null): Promise<boolean> {
  try {
    const { data, error } = await admin.rpc('iris_evento_registrar', { p_conversa: conversaId, p_tipo: tipo, p_detalhe: detalhe, p_etapa: etapa });
    return !error && (data as { ok?: unknown } | null)?.ok === true;
  } catch { return false; }
}

/** iris_motivo_nao_tocar(p_conversa, p_etapa, p_tipo, p_agora): o MOTIVO da trava (null = pode). Sem a função (ou erro)
 *  → cai no iris_pode_tocar (sim/não, sem motivo). Erro nos dois → não toca. */
export async function motivoNaoTocar(admin: Admin, conversaId: string, etapa: string, tipo: 'retomada' | 'recuperacao'): Promise<{ pode: boolean; motivo: string | null }> {
  try {
    const { data, error } = await admin.rpc('iris_motivo_nao_tocar', { p_conversa: conversaId, p_etapa: etapa, p_tipo: tipo });
    if (!error) return { pode: data == null, motivo: data == null ? null : String(data) };
  } catch { /* cai no sim/não */ }
  return { pode: await podeTocar(admin, conversaId, etapa, tipo), motivo: null };
}

/** iris_limpo_em(p_contato) — contrato da frente TESTE (/clean do número de teste): o instante da última limpeza. As
 *  travas e os "usados" da Iris ignoram o que for ANTERIOR a ele. Tolerante: sem a função, sem permissão ou erro → null
 *  (segue como hoje, sem corte). */
export async function limpoEm(admin: Admin, contatoId: string): Promise<string | null> {
  try {
    const { data, error } = await admin.rpc('iris_limpo_em', { p_contato: contatoId });
    if (error || data == null) return null;
    const s = String(data);
    return Number.isFinite(Date.parse(s)) ? new Date(Date.parse(s)).toISOString() : null;
  } catch { return null; }
}

/** iris_registrar_evento(p_conversa, p_etapa, p_tipo, p_texto_id) — medição e teto (5.7). Melhor esforço. */
export async function registrarEventoIris(admin: Admin, conversaId: string, etapa: string, tipo: 'retomada' | 'recuperacao' | 'audio' | 'objecao' | 'agendamento', textoId: string | null): Promise<void> {
  try { await admin.rpc('iris_registrar_evento', { p_conversa: conversaId, p_etapa: etapa, p_tipo: tipo, p_texto_id: textoId }); } catch { /* medição */ }
}

/** iris_pode_tocar: retomada (até 2 por etapa + teto de toques) e recuperação (1 por conversa). Erro → NÃO toca. */
export async function podeTocar(admin: Admin, conversaId: string, etapa: string, tipo: 'retomada' | 'recuperacao'): Promise<boolean> {
  try {
    const { data, error } = await admin.rpc('iris_pode_tocar', { p_conversa: conversaId, p_etapa: etapa, p_tipo: tipo });
    return !error && data === true;
  } catch { return false; }
}

/** dash_v5s_feriados() → date[] (a mesma lista da agenda). Erro → nenhum feriado conhecido. */
export async function feriadosIris(admin: Admin): Promise<Set<string>> {
  try {
    const { data, error } = await admin.rpc('dash_v5s_feriados');
    if (error || !Array.isArray(data)) return new Set();
    return new Set((data as unknown[]).map((d) => String(d).slice(0, 10)));
  } catch { return new Set(); }
}

/** Status da ligação marcada pela Iris (marcada | ligou | nao_atendeu | cancelada). */
export async function statusLigacao(admin: Admin, conversaId: string, ligacaoId: string | null): Promise<string | null> {
  try {
    let q = admin.from('ligacoes_marcadas').select('id, status').eq('conversa_id', conversaId);
    q = ligacaoId ? q.eq('id', ligacaoId) : q.order('criado_em', { ascending: false }).limit(1);
    const { data, error } = await q.maybeSingle();
    if (error || !data) return null;
    return String((data as Record<string, unknown>).status ?? '') || null;
  } catch { return null; }
}
