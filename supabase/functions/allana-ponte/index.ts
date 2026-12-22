// PONTE Atenvo ⇄ Lana (Allana IA) — pedido do dono 15/12.
// Os clientes continuam no Atenvo (caixa de entrada, Kanban, equipe). A Lana só pensa e responde:
//   - o que o cliente escreve numa conversa da lista da Lana (public.allana_conversas) vai para a Allana;
//   - a resposta da Lana volta para cá (/resposta, assinada) e sai pelo MESMO número, pelo evolution-send;
//   - se alguém da equipe escrever na conversa, a Lana sai dela (a Allana recebe /equipe).
//   - /tick: retomada em ritmo lento das conversas da fila public.allana_fila (clientes que ficaram parados) e,
//     com prioridade, a chamada de quem NÃO COMPARECEU ao presencial (tipo 'faltou', dono 15/12).
//   - a Lana marcou horário na agenda dela (evento 'agendou') → presencial na agenda do Atenvo + aviso no grupo.
// NADA sai sem a conversa estar na lista/fila. Desligar tudo: update public.allana_ponte_config set ativo = false.
//
// Rotas:
//   POST /allana-ponte/entrada   { mensagem_id }  ← gatilho do banco (x-ponte-segredo)
//   POST /allana-ponte/resposta  evento da Allana (x-allana-assinatura = sha256=HMAC(ALLANA_SEGREDO, corpo))
//   POST /allana-ponte/tick      ← cron (x-ponte-segredo)
//   GET  /allana-ponte/conta     (login no Atenvo)       a conta da CAF na Allana: ativa? saldo? (18/12)
//   POST /allana-ponte/entrar    (administrador)          código de uso único que abre a área da Allana no Atenvo (18/12)
//   (21/12) o /tick também vigia o saldo de 5 em 5 min: saldo ou parte da Anthropic acabando → ícone + WhatsApp do dono
//   POST /allana-ponte/custos    (admin/supervisor)       atualiza agora o custo real por cliente (o tick faz a cada 10 min) (18/12)
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { enviadorDe } from '../evolution-send/transporte.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ALLANA_URL = (Deno.env.get('ALLANA_URL') ?? '').replace(/\/+$/, '');   // .../functions/v1/integracao
const ALLANA_CHAVE = Deno.env.get('ALLANA_CHAVE') ?? '';
const ALLANA_SEGREDO = Deno.env.get('ALLANA_SEGREDO') ?? '';
const BUCKET = 'script-midia';

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
const admin = (): SupabaseClient => createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
const enc = new TextEncoder();

function igual(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}
async function hmac(seg: string, raw: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(seg), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(raw)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function segredoPonte(db: SupabaseClient): Promise<string> {
  const { data } = await db.from('webhook_config').select('secret').eq('chave', 'allana_ponte').maybeSingle();
  return (data?.secret as string) ?? '';
}
async function config(db: SupabaseClient): Promise<Any> {
  const { data } = await db.from('allana_ponte_config').select('*').eq('id', 1).maybeSingle();
  return data ?? { ativo: false };
}
async function allana(rota: string, body: unknown): Promise<{ ok: boolean; status: number; data: Any }> {
  try {
    const r = await fetch(`${ALLANA_URL}/${rota}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ALLANA_CHAVE}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: { erro: String((e as Error)?.message ?? e).slice(0, 200) } };
  }
}
/** Move a oportunidade aberta do contato para a coluna `nomeColuna` do mesmo funil, só se ainda estiver antes dela. */
async function moverParaDocumentos(db: SupabaseClient, conversaId: string, nomeColuna = 'aguardando atendente'): Promise<string | null> {
  const { data: c } = await db.from('conversas').select('contato_id, organizacao_id').eq('id', conversaId).maybeSingle();
  if (!c?.contato_id) return null;
  const { data: o } = await db.from('oportunidades').select('id, funil_id, coluna_id').eq('organizacao_id', c.organizacao_id)
    .eq('contato_id', c.contato_id).eq('status', 'em_andamento').order('atualizado_em', { ascending: false }).limit(1).maybeSingle();
  if (!o) return null;
  const { data: cols } = await db.from('funil_colunas').select('id, nome, ordem').eq('funil_id', o.funil_id);
  const alvo = (cols ?? []).find((x: Any) => String(x.nome).trim().toLowerCase() === nomeColuna);
  const atual = (cols ?? []).find((x: Any) => x.id === o.coluna_id);
  if (!alvo || (atual && atual.ordem >= alvo.ordem)) return null;
  const { data: ult } = await db.from('oportunidades').select('ordem').eq('coluna_id', alvo.id).order('ordem', { ascending: false }).limit(1).maybeSingle();
  const { error } = await db.from('oportunidades').update({ coluna_id: alvo.id, ordem: (ult?.ordem ?? 0) + 1 }).eq('id', o.id);
  return error ? null : alvo.nome;
}
/** A Lana acabou de passar para a equipe: o aviso da passagem chegava ANTES das últimas mensagens dela (a confirmação da
 *  visita) e elas eram recusadas. Até 3 min depois da passagem feita pela própria Lana, e sem ninguém da equipe ter falado, saem. */
async function despedidaDaPassagem(db: SupabaseClient, convId: string): Promise<boolean> {
  const desde = new Date(Date.now() - 3 * 60000).toISOString();
  const { count: passou } = await db.from('mensagens').select('id', { count: 'exact', head: true }).eq('conversa_id', convId)
    .eq('tipo', 'nota_interna').ilike('conteudo', '%lana passou este cliente para a equipe%').gte('criado_em', desde);
  if (!passou) return false;
  const { count: equipe } = await db.from('mensagens').select('id', { count: 'exact', head: true }).eq('conversa_id', convId)
    .eq('direcao', 'saida').neq('tipo', 'nota_interna').or('autor_id.not.is.null,origem.eq.telefone').gte('criado_em', desde);
  return !equipe;
}
async function nota(db: SupabaseClient, conv: Any, texto: string) {
  await db.from('mensagens').insert({
    organizacao_id: conv.organizacao_id, conversa_id: conv.id, direcao: 'saida', tipo: 'nota_interna',
    conteudo: texto, autor_id: null, origem: 'bot', status: 'enviada', metadados: { fluxo: 'allana', agente: 'lana' },
  });
}
/** 16/12: a passagem vira um aviso no ícone da Allana para o atendente da conversa (com a voz dela). Repetida em 30 min: um aviso só. */
async function avisarAtendente(db: SupabaseClient, conv: Any, tipo: 'passou' | 'falha', resumo: string) {
  const { count } = await db.from('allana_avisos').select('id', { count: 'exact', head: true }).eq('conversa_id', conv.id)
    .gte('criado_em', new Date(Date.now() - 30 * 60000).toISOString());
  if (count) return;
  const { error } = await db.from('allana_avisos').insert({ organizacao_id: conv.organizacao_id, conversa_id: conv.id, tipo, resumo: resumo.slice(0, 1000) || null });
  if (error) throw new Error(error.message);
}
/** Envia pelo evolution-send (modo serviço): mesmo número, mesma checagem de destino; sem assinatura de atendente. */
async function enviar(db: SupabaseClient, body: Record<string, unknown>): Promise<{ ok: boolean; id?: string; erro?: string }> {
  const { data: cfg } = await db.from('webhook_config').select('secret').eq('chave', 'agendamento').maybeSingle();
  const r = await fetch(`${SUPABASE_URL}/functions/v1/evolution-send`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${SERVICE_ROLE}`, 'x-agendamento-secret': String(cfg?.secret ?? '') },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  }).catch((e) => ({ ok: false, json: async () => ({ error: String(e) }) } as unknown as Response));
  const d: Any = await r.json().catch(() => ({}));
  if (!r.ok || !d?.ok) return { ok: false, erro: String(d?.error ?? `http_${r.status}`).slice(0, 200) };
  return { ok: true, id: d?.mensagem?.id };
}

/** 'Identidade protegida' é aviso da nossa tela, não nome: a Allana chegou a escrever "Oi Identidade" (17/12). */
const nomeReal = (n: unknown) => { const t = String(n ?? ''); return /^identidade protegida$/i.test(t.trim()) ? '' : t; };
/** Histórico da conversa no formato da Allana (cliente / robo / equipe), do mais antigo ao mais novo. */
async function historico(db: SupabaseClient, convId: string): Promise<Any[]> {
  const { data } = await db.from('mensagens').select('id, direcao, tipo, conteudo, autor_id, origem, metadados, criado_em')
    .eq('conversa_id', convId).neq('tipo', 'nota_interna').order('criado_em', { ascending: false }).limit(60);
  const lista = ((data ?? []) as Any[]).reverse();
  // (19/12, dono: "cliente que já mandou toda a documentação está sendo chamado de novo pedindo documento") as fotos e PDFs
  // que o cliente mandou (até para a equipe) vão com o link, para a Allana LER e saber o que já chegou. As 8 mais recentes.
  const comMidia = new Set(lista.filter((m) => m.direcao === 'entrada' && (m.tipo === 'imagem' || m.tipo === 'documento') && m.metadados?.anexo_path)
    .slice(-8).map((m) => m.id));
  // (21/12, revisão) áudio do cliente que ficou sem transcrição (chegou enquanto a Allana não estava na conversa): vai com o link,
  // para a Allana poder ouvir em vez de ver só "[áudio]". Os 4 mais recentes.
  for (const m of lista.filter((m) => m.direcao === 'entrada' && m.tipo === 'audio' && m.metadados?.anexo_path
         && !String(m.metadados?.transcricao ?? '').trim()).slice(-4)) comMidia.add(m.id);
  const out: Any[] = [];
  for (const m of lista) {
    const meta = m.metadados ?? {};
    let texto = (m.conteudo ?? '').toString().trim();
    if (m.tipo !== 'texto') {
      const lido = (meta.transcricao ?? meta.legenda ?? '').toString().trim();
      const rot = ({ audio: 'áudio', imagem: 'foto', video: 'vídeo', documento: 'documento' } as Record<string, string>)[m.tipo] ?? m.tipo;
      texto = `[${rot}${lido ? `: ${lido}` : ''}]${texto && texto !== lido ? ` ${texto}` : ''}`;
    }
    const de = m.direcao === 'entrada' ? 'cliente' : m.autor_id ? 'equipe' : 'robo';
    let midia: Any = undefined;
    if (comMidia.has(m.id)) {
      const { data: s } = await db.storage.from(BUCKET).createSignedUrl(String(meta.anexo_path), 86400).catch(() => ({ data: null }));
      if (s?.signedUrl) midia = { tipo: m.tipo, url: s.signedUrl, mime: meta.mime ?? null };
    }
    if (texto) out.push({ de, texto, em: m.criado_em, id: `atv-${m.id}`, ...(midia ? { midia } : {}) });
  }
  return out;
}
/** (19/12) documentos que o cliente já entregou, pelo sistema da empresa: vai em TODA chamada da Allana, não só na "ligar". */
async function docsProntos(db: SupabaseClient, convId: string): Promise<string[] | null> {
  const { data, error } = await db.rpc('allana_docs_prontos', { p_conversa: convId });
  if (error) { console.error('docs_prontos', error.message); return null; }
  return Array.isArray(data) ? data as string[] : null;
}

// ------------------------------------------------------------------ entrada (gatilho do banco)
/** Esta conversa já é de uma pessoa? (cliente de quem está fora da Allana, ou alguém da equipe falou nela nos últimos 7 dias) */
async function jaEDePessoa(db: SupabaseClient, cfg: Any, convId: string): Promise<boolean> {
  const { data: c } = await db.from('conversas').select('atendente_id').eq('id', convId).maybeSingle();
  if (((cfg.atendentes_fora ?? []) as string[]).includes(String((c as Any)?.atendente_id ?? ''))) return true;
  const { count } = await db.from('mensagens').select('id', { count: 'exact', head: true }).eq('conversa_id', convId).eq('direcao', 'saida')
    .neq('tipo', 'nota_interna').or('autor_id.not.is.null,origem.eq.telefone').gte('criado_em', new Date(Date.now() - 7 * 86400000).toISOString());
  return (count ?? 0) > 0;
}
/** Recuperação por ligação (dono 16/12): horários livres do atendente agora, de 20 em 20 minutos. */
async function horariosLigacao(db: SupabaseClient, convId: string): Promise<Any> {
  const { data } = await db.rpc('ligacao_livres_conversa', { p_conversa: convId });
  const livres = Array.isArray(data) ? data : [];
  const { data: docs, error } = await db.rpc('allana_docs_prontos', { p_conversa: convId });   // 17/12: pede só o que falta
  if (error) console.error('docs_prontos', error.message);
  return { livres, ...(Array.isArray(docs) ? { docs } : {}), ate: livres.at(-1)?.dia ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(Date.now() + 2 * 86400000)) };
}
/** 17/12: em todo atendimento, os horários em que quem vai ligar está livre. Se falhar, a conversa segue sem a lista. */
async function agendaLigacao(db: SupabaseClient, convId: string): Promise<Any> {
  const { data, error } = await db.rpc('agenda_ligacao_conversa', { p_conversa: convId });
  if (error) console.error('agenda_ligacao', error.message);
  return (data as Any)?.livres?.length ? { agenda_ligacao: data } : {};
}
const NOTA_REATIVADA = 'Uma pessoa da equipe estava atendendo este cliente e devolveu a conversa para você. Leia tudo o que foi conversado, inclusive o que a equipe escreveu, e continue de onde parou: responda a última mensagem do cliente, sem recomeçar o roteiro, sem se apresentar de novo e sem repetir pergunta que ele já respondeu. O que a equipe combinou com ele vale.';
async function entrada(db: SupabaseClient, mensagemId: string): Promise<Any> {
  const { data: m } = await db.from('mensagens').select('id, conversa_id, organizacao_id, direcao, tipo, conteudo, autor_id, origem, metadados, criado_em')
    .eq('id', mensagemId).maybeSingle();
  if (!m) return { ok: true, nada: 'mensagem_nao_existe' };
  const { data: ac } = await db.from('allana_conversas').select('conversa_id, status, origem, reativada_pendente').eq('conversa_id', m.conversa_id).maybeSingle();
  if (!ac || ac.status !== 'ativa') return { ok: true, nada: 'fora_da_lana' };
  if (m.tipo === 'nota_interna') return { ok: true, nada: 'nota' };

  if (m.direcao === 'saida') {
    // só uma PESSOA da equipe tira a Lana: pelo Atenvo (autor_id) ou direto do aparelho (origem 'telefone').
    if (!m.autor_id && m.origem !== 'telefone') return { ok: true, nada: 'saida_automatica' };
    const { data: u } = m.autor_id ? await db.from('usuarios').select('*').eq('id', m.autor_id).maybeSingle() : { data: null };
    const r = await allana('equipe', { contato_id: m.conversa_id, texto: (m.conteudo ?? '[mídia]').toString().slice(0, 4000), id: `atv-${m.id}`, quem: ((u as Any)?.nome ?? (u as Any)?.nome_completo ?? 'Equipe') as string });
    await db.from('allana_conversas').update({ status: 'equipe', atualizado_em: new Date().toISOString() }).eq('conversa_id', m.conversa_id);
    return { ok: r.ok, equipe: true };
  }

  // cliente escreveu
  // FIM DE SEMANA (dono 18/12): cliente com a documentação completa que escreve no sábado/domingo recebe só o recado
  // automático (o tick manda) e a Allana não responde; na segunda 8h ela reassume pela fila.
  const { data: fds } = await db.rpc('allana_fds_segura', { p_conversa: m.conversa_id });
  if (fds === true) return { ok: true, nada: 'fds_recado' };
  const meta = m.metadados ?? {};
  let midia: Any = null;
  if (m.tipo !== 'texto' && meta.anexo_path) {
    const { data: s } = await db.storage.from(BUCKET).createSignedUrl(String(meta.anexo_path), 3600);
    if (s?.signedUrl) midia = { url: s.signedUrl, mime: meta.mime ?? null, nome: meta.nome ?? null };
  }
  const tipo = ['audio', 'imagem', 'documento', 'video'].includes(m.tipo) ? m.tipo : 'texto';
  const texto = (m.conteudo ?? meta.legenda ?? '').toString();
  if (!texto.trim() && !midia) return { ok: true, nada: 'vazia' };
  const { data: ct } = await db.from('conversas').select('contato_id, contatos(nome, email)').eq('id', m.conversa_id).maybeSingle();
  // 17/12: a Allana pede o e-mail; o que o cliente escrever vai para o cadastro (só se estava vazio)
  let email = String((ct as Any)?.contatos?.email ?? '').trim();
  const escrito = !email && m.tipo === 'texto' ? texto.match(/[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/i)?.[0]?.toLowerCase() : null;
  if (escrito) {
    const { error } = await db.from('contatos').update({ email: escrito }).eq('id', (ct as Any).contato_id).is('email', null);
    if (error) console.error('email_contato', error.message); else email = escrito;
  }
  // (22/12, dono) a equipe REATIVOU a Allana: na 1ª mensagem do cliente ela lê a conversa inteira (inclusive o que a equipe
  // escreveu enquanto estava com ele) e continua dali. O update com filtro garante que só uma mensagem faz isso.
  if (ac.reativada_pendente) {
    const { data: minha } = await db.from('allana_conversas').update({ reativada_pendente: false }).eq('conversa_id', m.conversa_id).eq('reativada_pendente', true).select('conversa_id');
    if (minha?.length) {
      const hist = await historico(db, m.conversa_id);
      const esta = midia ? hist.find((h) => h.id === `atv-${m.id}`) : null;
      if (esta && !esta.midia) esta.midia = { tipo, url: midia.url, mime: midia.mime };
      const pedido = {
        contato: { id: m.conversa_id, nome: nomeReal((ct as Any)?.contatos?.nome), ...(email ? { email } : {}) },
        historico: hist, tipo: 'assumir', nota: NOTA_REATIVADA,
        ...await agendaLigacao(db, m.conversa_id), docs: await docsProntos(db, m.conversa_id),
      };
      let v = await allana('retomar', pedido);
      if (!(v.ok && v.data?.ok)) v = await allana('retomar', pedido);
      if (v.ok && v.data?.ok) return { ok: true, reativada: true };
      // a Allana não conseguiu voltar: o cliente não fica esperando calado, a equipe é avisada
      console.error('[allana-ponte] reativada', m.conversa_id, v.status, JSON.stringify(v.data).slice(0, 160));
      await db.from('allana_conversas').update({ status: 'equipe', ultimo_erro: `reativada: ${JSON.stringify(v.data).slice(0, 160)}`, atualizado_em: new Date().toISOString() }).eq('conversa_id', m.conversa_id);
      const conv = { id: m.conversa_id, organizacao_id: m.organizacao_id, contato_id: (ct as Any)?.contato_id };
      await nota(db, conv, 'A Allana foi reativada, mas não conseguiu responder agora. O cliente está esperando: responda por aqui.');
      await avisarAtendente(db, conv, 'falha', 'Reativada, mas não conseguiu responder').catch(() => null);
      return { ok: false, erro: 'reativada_nao_chegou' };
    }
  }
  const r = await allana('mensagens', {
    contato: { id: m.conversa_id, nome: nomeReal((ct as Any)?.contatos?.nome), ...(email ? { email } : {}) },
    mensagem: { id: `atv-${m.id}`, tipo: midia ? tipo : 'texto', texto: texto || '', ...(midia ? { midia } : {}) },
    enviado_em: m.criado_em,
    ...(ac.origem === 'ligar' ? { ligacao: await horariosLigacao(db, m.conversa_id) } : await agendaLigacao(db, m.conversa_id)),
  });
  if (!r.ok) await db.from('allana_conversas').update({ ultimo_erro: `entrada: ${JSON.stringify(r.data).slice(0, 180)}`, atualizado_em: new Date().toISOString() }).eq('conversa_id', m.conversa_id);
  return { ok: r.ok, repassada: true };
}

// ------------------------------------------------------------------ resposta da Lana
async function resposta(db: SupabaseClient, b: Any): Promise<Any> {
  // painel e controle da fila, pedidos pela tela da Lana (mesma assinatura das respostas)
  if (b?.evento === 'painel') {
    const { data, error } = await db.rpc('allana_painel');
    if (error) return { ok: false, erro: error.message };
    const { data: sr } = await db.rpc('allana_sem_resposta', { p_horas: 72 });
    const motivos: Record<string, number> = {};
    for (const x of (sr ?? []) as Any[]) motivos[x.motivo] = (motivos[x.motivo] ?? 0) + 1;
    return { ok: true, painel: { ...(data as Any), sem_resposta: Object.entries(motivos).map(([motivo, n]) => ({ motivo, n })).sort((a, b) => b.n - a.n), sem_resposta_lista: ((sr ?? []) as Any[]).slice(0, 300) } };
  }
  if (b?.evento === 'fila') {
    const acao = String(b?.acao ?? '');
    if (acao !== 'pausar' && acao !== 'soltar') return { ok: false, erro: 'acao_invalida' };
    await db.from('allana_ponte_config').update({ retomada_ativa: acao === 'soltar', ...(acao === 'soltar' ? { ativo: true } : {}), atualizado_em: new Date().toISOString() }).eq('id', 1);
    return { ok: true, fila: acao === 'soltar' ? 'andando' : 'pausada' };
  }
  const convId = String(b?.contato?.id ?? '');
  if (!/^[0-9a-f-]{36}$/.test(convId)) return { ok: false, erro: 'contato_invalido' };
  const cfg = await config(db);
  const { data: ac } = await db.from('allana_conversas').select('conversa_id, status, origem').eq('conversa_id', convId).maybeSingle();
  const { data: conv } = await db.from('conversas').select('id, organizacao_id, contato_id').eq('id', convId).maybeSingle();
  if (!conv) return { ok: false, erro: 'conversa_nao_existe' };
  const evento = String(b?.evento ?? 'mensagem');

  if (evento === 'mensagem') {
    if (!cfg.ativo) return { ok: false, erro: 'ponte_desligada' };
    if (!ac || (ac.status !== 'ativa' && !(ac.status === 'equipe' && await despedidaDaPassagem(db, convId)))) return { ok: false, erro: 'conversa_fora_da_lana' };
    const m = b?.mensagem ?? {};
    // (22/12, item dos 52) o motor agora tenta de novo quando o número cai, sempre com o MESMO id (allana-<id>):
    // se essa mensagem já saiu, responde ok com o id dela e não manda de novo
    const allanaId = typeof m.id === 'string' && /^allana-[\w-]{8,80}$/.test(m.id) ? m.id : null;
    if (allanaId) {
      const { data: ja } = await db.from('mensagens').select('id').eq('conversa_id', convId).eq('direcao', 'saida')
        .eq('metadados->>allana_id', allanaId).limit(1).maybeSingle();
      if (ja) return { ok: true, id: (ja as Any).id, nada: 'repetida' };
    }
    // 20/12: trava única de saída — a mesma fala (texto ou áudio, pela transcrição) não vai duas vezes ao mesmo cliente em 10 min
    // (19/12 16h: rajada do cliente gerou o mesmo áudio 3–5 vezes em 5 conversas). Só para falas longas (>25 letras): "Combinado!" pode repetir.
    const fala = (m.texto ?? '').toString().trim();
    if (fala.length > 25) {
      const { data: rec } = await db.from('mensagens').select('conteudo, metadados').eq('conversa_id', convId).eq('direcao', 'saida')
        .gte('criado_em', new Date(Date.now() - 10 * 60000).toISOString()).limit(30);
      const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
      if ((rec ?? []).some((x: Any) => x?.metadados?.fluxo === 'allana' && (norm(x.conteudo) === norm(fala) || norm(x?.metadados?.transcricao) === norm(fala)))) {
        console.log('[allana-ponte] repetida, não enviada', convId);
        return { ok: true, nada: 'repetida' };
      }
    }
    let r: { ok: boolean; id?: string; erro?: string };
    if (m?.midia?.url && m.tipo === 'audio') {
      // áudio da Lana: baixa da Allana, guarda no bucket do Atenvo e manda como mensagem de voz
      const a = await fetch(String(m.midia.url), { signal: AbortSignal.timeout(30000) }).catch(() => null);
      if (!a?.ok) return { ok: false, erro: 'audio_nao_baixou' };
      const bytes = new Uint8Array(await a.arrayBuffer());
      const path = `${conv.organizacao_id}/allana/${crypto.randomUUID()}.ogg`;
      const up = await db.storage.from(BUCKET).upload(path, bytes, { contentType: 'audio/ogg', upsert: true });
      if (up.error) return { ok: false, erro: `upload: ${up.error.message}` };
      r = await enviar(db, { conversa_id: convId, midia_path: path, midia_tipo: 'audio', midia_mime: 'audio/ogg', midia_nome: 'lana.ogg', midia_tamanho: bytes.length, origem_audio: 'gravado' });
      if (r.ok && r.id) {
        const { data: row } = await db.from('mensagens').select('metadados').eq('id', r.id).maybeSingle();
        await db.from('mensagens').update({ origem: 'bot', metadados: { ...(row?.metadados ?? {}), fluxo: 'allana', agente: 'lana', transcricao: (m.texto ?? '').toString() || undefined, ...(allanaId ? { allana_id: allanaId } : {}) } }).eq('id', r.id);
      }
    } else {
      const texto = (m.texto ?? '').toString().trim();
      if (!texto) return { ok: true, nada: 'vazia' };
      r = await enviar(db, { conversa_id: convId, text: texto });
      if (r.ok && r.id) {
        const { data: row } = await db.from('mensagens').select('metadados').eq('id', r.id).maybeSingle();
        await db.from('mensagens').update({ origem: 'bot', metadados: { ...(row?.metadados ?? {}), fluxo: 'allana', agente: 'lana', ...(allanaId ? { allana_id: allanaId } : {}) } }).eq('id', r.id);
      }
    }
    await db.from('allana_conversas').update({ ultima_resposta_em: new Date().toISOString(), ultimo_erro: r.ok ? null : `envio: ${r.erro}`, atualizado_em: new Date().toISOString() }).eq('conversa_id', convId);
    return r.ok ? { ok: true, id: r.id } : { ok: false, erro: r.erro };
  }

  if (evento === 'precisa_humano') {
    const resumo = (b?.resumo ?? '').toString().trim();
    // 20/12: 'nao_entregue' = a resposta não chegou ao cliente (WhatsApp/número desconectado) — não é falha da IA, mas também não concluiu
    const naoEntregue = b?.motivo === 'nao_entregue';
    const falha = b?.motivo === 'falha' || naoEntregue;
    // cliente que faltou e REMARCOU o presencial: o card fica em "Reunião Marcada" (não vai para Documentos nem para a planilha)
    // pós-presencial: é só o retorno do atendimento → nunca mexe no card nem na planilha
    let remarcou = ac?.origem === 'pos_presencial' || (ac?.origem === 'confirmar' && await jaEDePessoa(db, cfg, convId));   // confirmação da visita: o card já está em "Reunião Marcada"
    if (!remarcou && ac?.origem === 'faltou' && conv.contato_id) {
      const { count } = await db.from('presenciais').select('id', { count: 'exact', head: true }).eq('contato_id', conv.contato_id)
        .eq('status', 'marcado').gte('quando', new Date().toISOString());
      remarcou = (count ?? 0) > 0;
    }
    // dono 15/12: a Lana terminou o atendimento → o card vai para a etapa "Documentos" (só avança, nunca volta)
    let movido = falha || remarcou ? null : await moverParaDocumentos(db, conv.id).catch(() => null);
    // 16/12: card marcado "não mora no RS" pelo DDD, mas o cliente entregou os documentos → reabre em "Documentos"
    if (!movido && !falha && !remarcou) {
      const { data: reab } = await db.rpc('allana_reabrir_com_documentos', { p_conversa: conv.id });
      if (reab) movido = 'Aguardando atendente';
    }
    // 16/12: ligação combinada com dia e hora entra na agenda de ligações do atendente
    // recuperação por ligação: dia e hora exatos → Agenda do atendente, 20 min entre uma e outra
    if (ac?.origem === 'ligar' && !falha && /Ligação combinada para/.test(resumo)) {
      const { data: g, error: ge } = await db.rpc('ligacao_marcar', { p_conversa: conv.id, p_resumo: resumo });
      const v = g as Any;
      await nota(db, conv, v?.ok ? `📞 A Allana marcou a ligação para ${v.quando}. Está na Agenda.\nCliente recuperado: tinha ficado sem retorno.\nResumo: ${resumo}`
        : `📞 A Allana combinou uma ligação, mas não entrou na Agenda (${ge?.message ?? v?.erro}). Marque à mão.\nResumo: ${resumo}`);
      if (v?.ok && v.ajustado) await enviar(db, { conversa_id: conv.id, text: `Só um ajuste no horário, tá? A sua ligação ficou para ${v.quando}. Se não der pra você, me avisa por aqui.` });
      await db.from('allana_conversas').update({ status: 'equipe', atualizado_em: new Date().toISOString() }).eq('conversa_id', convId);
      return { ok: true, ligacao: v?.quando ?? null };
    }
    // (22/12, casos Sandra e Caroline) o resumo nem sempre fala da ligação: o banco confere também o que a Allana confirmou ao cliente
    const { data: lig } = !falha ? await db.rpc('allana_registrar_ligacao', { p_conversa: conv.id, p_resumo: resumo }) : { data: null };
    // dono 15/12: tudo integrado → o cliente entra na Planilha de clientes (terminou = quente; falha = 'chamou')
    if (!remarcou) await db.rpc('allana_planilha_passou', { p_conversa: conv.id, p_concluiu: !falha }).then(() => null, () => null);
    await nota(db, conv, `🤖 Allana passou este cliente para a equipe${naoEntregue ? ' (a mensagem dela não chegou ao cliente: confira se o WhatsApp deste número está conectado)' : falha ? ' (a IA não conseguiu responder: veja a conversa)' : ''}.${movido ? `\nCard movido para "${movido}".` : ''}${resumo ? `\nResumo: ${resumo}` : ''}${(lig as Any)?.ok ? `\n📞 Ligação na agenda: ${(lig as Any).quando}.` : ''}`);
    await avisarAtendente(db, conv, falha ? 'falha' : 'passou', resumo).catch((e) => console.error('allana-ponte aviso', String(e).slice(0, 200)));
    if (ac) await db.from('allana_conversas').update({ status: 'equipe', atualizado_em: new Date().toISOString() }).eq('conversa_id', convId);
    return { ok: true };
  }
  // (22/12, itens dos 52) número da empresa caído: aviso pequeno no sino para os administradores (no máximo 1 a cada 2 h, quem controla é o motor)
  if (evento === 'numero_fora') {
    const texto = String(b?.texto ?? '').trim().slice(0, 400) || 'Mensagens da Allana não estão saindo: o WhatsApp de um número parece desconectado.';
    const { data: adms } = await db.from('organizacao_usuarios').select('usuario_id').eq('organizacao_id', conv.organizacao_id).eq('papel', 'admin').eq('status', 'ativo');
    if (adms?.length) await db.from('notificacoes').insert((adms as Any[]).map((a) => ({ organizacao_id: conv.organizacao_id, usuario_id: a.usuario_id, tipo: 'allana_numero_fora',
      titulo: 'Número do WhatsApp fora do ar', corpo: texto })));
    await nota(db, conv, `⚠️ ${texto}`);
    return { ok: true };
  }
  // alerta de uma conversa (urgente, visita combinada que não está na agenda, robô de outra empresa): nota na conversa + aviso no ícone do atendente
  if (evento === 'alerta') {
    const tipo = String(b?.tipo ?? '');
    if (!['urgente', 'visita_sem_agenda', 'robo'].includes(tipo)) return { ok: true, ignorado: `alerta_${tipo.slice(0, 30)}` };
    const texto = String(b?.texto ?? '').trim().slice(0, 600);
    await nota(db, conv, `${tipo === 'urgente' ? '🚨' : '⚠️'} ${texto || 'A Allana pediu atenção nesta conversa.'}`);
    const { count } = await db.from('allana_avisos').select('id', { count: 'exact', head: true }).eq('conversa_id', conv.id).eq('tipo', tipo)
      .gte('criado_em', new Date(Date.now() - 6 * 3600000).toISOString());
    if (!count) await db.from('allana_avisos').insert({ organizacao_id: conv.organizacao_id, conversa_id: conv.id, tipo, resumo: texto || null });
    return { ok: true };
  }
  if (evento === 'etapa_mudou') {
    // dono 15/12 ("tudo precisa ter integração"): a etapa que a Lana marca chega no card do Atenvo.
    // Qualificado/negociação → "Lead Qualificado" (só avança). Perdido → "Não elegível" com o motivo (mesma função
    // que a IA antiga usava). Fechado NÃO vem da Lana: quem fecha é a equipe.
    const chave = String(b?.etapa?.chave ?? '');
    if (chave === 'qualificado' || chave === 'negociacao') {
      const movido = await moverParaDocumentos(db, conv.id, 'lead qualificado').catch(() => null);
      // tinha sido descartado pela própria Lana e se mostrou elegível → o card volta (16/12)
      const { data: reaberto } = movido ? { data: false } : await db.rpc('oportunidade_reabrir_lana', { p_conversa: conv.id });
      if (reaberto) await nota(db, conv, '🤖 O cliente é elegível: card reaberto em "Lead Qualificado".');
      return { ok: true, movido, reaberto: !!reaberto };
    }
    if (chave === 'perdido') {
      const txt = String(b?.motivo_perda ?? '').trim();
      const t = txt.toLowerCase();
      const motivo = /\brs\b|rio grande|outro estado|n[aã]o mora/.test(t) ? 'nao_mora_rs'
        : /processo/.test(t) ? 'muitos_processos'
        : /empr[eé]stimo|consignad|banco/.test(t) ? 'sem_emprestimo_banco'
        : /benef|inss|aposent|bpc|loas|pens[aã]o/.test(t) ? 'sem_beneficio_inss'
        : /interesse|desist|n[aã]o quer/.test(t) ? 'sem_interesse' : null;
      const { error } = await db.rpc('oportunidade_nao_elegivel', { p_conversa: conv.id, p_motivo: motivo });
      await nota(db, conv, `🤖 Allana marcou este cliente como NÃO ELEGÍVEL${txt ? `: ${txt}` : ''}.${error ? '\n(Não consegui mover o card: mova à mão.)' : '\nCard movido para "Não elegível".'}`);
      return { ok: !error };
    }
    return { ok: true, ignorado: `etapa ${chave}` };
  }
  if (evento === 'agendou') {
    // dono 15/12: a Lana marcou (ou remarcou, depois do "não compareceu") → presencial na agenda do Atenvo,
    // card em "Reunião Marcada" e o aviso no grupo, como qualquer marcação
    const t = Date.parse(String(b?.agendamento?.inicio ?? ''));
    if (!Number.isFinite(t)) return { ok: false, erro: 'data_invalida' };
    const quandoISO = new Date(t).toISOString();
    const { data: r, error } = await db.rpc('presencial_marcar_lana', { p_conversa: conv.id, p_quando: quandoISO });
    const quando = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(t));
    if (error || (r !== 'marcado' && r !== 'remarcado' && r !== 'ja_marcado')) {
      await nota(db, conv, `📅 A Allana marcou presencial para ${quando}, mas não entrou na agenda de Presenciais (${error?.message ?? r}). Marque à mão.`);
      return { ok: false, erro: error?.message ?? String(r) };
    }
    if (r !== 'ja_marcado') await nota(db, conv, `📅 A Allana ${r === 'remarcado' ? 'remarcou' : 'marcou'} o presencial para ${quando}. Já está na agenda de Presenciais e o aviso vai para o grupo.`);
    return { ok: true, presencial: r };
  }
  if (evento === 'desmarcou') {
    // dono 18/12: o cliente desistiu da visita na conversa → a Allana desmarcou e o presencial sai da agenda do Atenvo
    const { data: r, error } = await db.rpc('presencial_desmarcar_lana', { p_conversa: conv.id });
    if (error) {
      await nota(db, conv, `❌ A Allana desmarcou a visita deste cliente, mas não consegui tirar da agenda de Presenciais (${error.message}). Desmarque à mão.`);
      return { ok: false, erro: error.message };
    }
    if (r === 'desmarcado') await nota(db, conv, '❌ O cliente desistiu da visita e a Allana desmarcou. Já saiu da agenda de Presenciais.');
    return { ok: true, presencial: r };
  }
  if (evento === 'dados_cliente') {
    // dono 17/12: o nome completo e o CPF que a Allana pegou ficam no cadastro (é o nome que aparece no topo da conversa)
    const { data, error } = await db.rpc('allana_gravar_dados', { p_conversa: conv.id, p_nome: b?.dados?.nome ?? null, p_cpf: b?.dados?.cpf ?? null });
    if (error) console.error('allana-ponte dados', error.message);
    return error ? { ok: false, erro: 'dados_nao_gravados' } : { ok: true, gravou: data };
  }
  if (evento === 'conversa_encerrada') {
    if (ac?.status === 'ativa') await db.from('allana_conversas').update({ status: 'encerrada', atualizado_em: new Date().toISOString() }).eq('conversa_id', convId);
    return { ok: true };
  }
  return { ok: true, ignorado: evento };
}

// ------------------------------------------------------------------ tick: retomada lenta da fila
function horaBRT(d = new Date()): { h: number; dow: number } {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hourCycle: 'h23', weekday: 'short' }).formatToParts(d);
  const h = Number(p.find((x) => x.type === 'hour')?.value ?? 0);
  const wd = p.find((x) => x.type === 'weekday')?.value ?? 'Mon';
  return { h, dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(wd) };
}

/** Saldo da carteira da Allana; avisa no sino do Atenvo (no máximo a cada 6 h) quando dá para menos de ~80 conversas. */
async function saldoAllana(db: SupabaseClient, cfg: Any): Promise<number | null> {
  try {
    const r = await fetch(`${ALLANA_URL}/conta`, { headers: { authorization: `Bearer ${ALLANA_CHAVE}` }, signal: AbortSignal.timeout(8000) });
    const d: Any = await r.json().catch(() => null);
    const conta = d?.conta ?? d;
    if (!r.ok || conta?.saldo == null || conta?.chave_propria === true) return null;
    const saldo = Number(conta.saldo);
    if (!Number.isFinite(saldo)) return null;
    const avisar = saldo < 20 && (!cfg.saldo_avisado_em || Date.now() - Date.parse(cfg.saldo_avisado_em) > 6 * 3600000);
    // (21/12, revisão) a parte da inteligência (Anthropic) da CAF pode zerar com a carteira cheia: a Allana só manda "instabilidade".
    // Nesse caso a fila e o remarketing esperam (allana_sem_credito no banco) e andam sozinhos depois da recarga.
    const zerado = Array.isArray(conta?.aviso_saldo) && (conta.aviso_saldo as Any[]).some((a) => a?.nivel === 'zerado' && ['saldo', 'anthropic'].includes(a?.tipo));
    await db.from('allana_ponte_config').update({ saldo, saldo_em: new Date().toISOString(), sem_credito_em: zerado ? (cfg.sem_credito_em ?? new Date().toISOString()) : null,
      ...(avisar ? { saldo_avisado_em: new Date().toISOString() } : {}) }).eq('id', 1);
    if (zerado) return 0;
    if (avisar) {
      const donos: string[] = (cfg.atendentes_fora ?? []) as string[];
      const { data: canal } = await db.from('canais').select('organizacao_id').eq('id', (cfg.vigia_canais ?? [])[0]).maybeSingle();
      if (canal) await db.from('notificacoes').insert(donos.map((u) => ({ organizacao_id: (canal as Any).organizacao_id, usuario_id: u, tipo: 'allana_saldo',
        titulo: 'Saldo da Allana acabando', corpo: `Restam R$ ${saldo.toFixed(2).replace('.', ',')} na carteira. Sem saldo ela para de responder os clientes.` })));
    }
    return saldo;
  } catch { return null; }
}

/** CUSTOS (18/12): o extrato real do saldo da CAF na Allana, por conversa e por dia (GET /integracao/custos), gravado aqui
 *  para a área da Allana no Atenvo (custo de cada cliente, consumo, previsão). A cada 10 min no tick; `forcar` = 1 min. */
async function sincronizarCustos(db: SupabaseClient, forcar = false): Promise<Any> {
  const { data: est } = await db.from('allana_custo_estado').select('sincronizado_em, erro_em').eq('id', 1).maybeSingle();
  const ult = Math.max(Date.parse((est as Any)?.sincronizado_em ?? '') || 0, Date.parse((est as Any)?.erro_em ?? '') || 0);
  if (Date.now() - ult < (forcar ? 60_000 : 10 * 60_000)) return { pulou: true };
  const desde = new Date(Date.now() - 40 * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  let erro = '';
  try {
    const r = await fetch(`${ALLANA_URL}/custos?desde=${desde}`, { headers: { authorization: `Bearer ${ALLANA_CHAVE}` }, signal: AbortSignal.timeout(30000) });
    const d: Any = await r.json().catch(() => null);
    if (!r.ok || !d?.ok) erro = `allana_${r.status}`;
    else {
      const { data, error } = await db.rpc('allana_custos_gravar', { p: d });
      if (!error) return { ok: true, ...(data as Any) };
      erro = `gravar: ${error.message}`.slice(0, 200);
    }
  } catch (e) { erro = String((e as Error)?.message ?? e).slice(0, 200); }
  console.error('[allana-ponte] custos', erro);
  await db.from('allana_custo_estado').upsert({ id: 1, erro, erro_em: new Date().toISOString() });
  return { erro };
}

/** FIM DE SEMANA (dono 18/12, ver migration 20261218230000_allana_fds_recado): o cliente com a documentação completa que
 *  escreve no sábado/domingo recebe UMA vez o recado fixo (3 balões, sem IA) pelo mesmo número; a Allana não responde.
 *  Segunda 8h: quem recebeu o recado entra na fila 'assumir' (lote fds-segunda) e a Allana continua de onde parou. */
async function fimDeSemana(db: SupabaseClient, cfg: Any): Promise<Any> {
  if (cfg.fds_recado_ativo === false) return null;
  const { data: seg, error: es } = await db.rpc('allana_fds_segunda', { p_executar: true });
  if (es) console.error('allana-ponte fds-segunda', es.message);
  const { error: ef } = await db.rpc('allana_fds_segurar_fila');
  if (ef) console.error('allana-ponte fds-fila', ef.message);
  const { data: pend, error: ep } = await db.rpc('allana_fds_recado_pendentes', { p_executar: true });
  if (ep) { console.error('allana-ponte fds-recado', ep.message); return { erro: ep.message }; }
  const lista = ((pend as Any)?.lista ?? []) as Any[];
  if (!lista.length) return (seg as Any)?.n ? { segunda: (seg as Any).n } : null;
  const { data: textos } = await db.rpc('allana_fds_textos');
  let enviados = 0;
  for (const x of lista) {
    let erro: string | null = null;
    for (const [i, texto] of ((textos ?? []) as string[]).entries()) {
      if (i) await new Promise((r) => setTimeout(r, 1500));   // balões separados, na ordem
      const r = await enviar(db, { conversa_id: x.conversa_id, text: texto });
      if (!r.ok) { erro = r.erro ?? 'envio'; break; }
      if (r.id) {
        const { data: row } = await db.from('mensagens').select('metadados').eq('id', r.id).maybeSingle();
        await db.from('mensagens').update({ origem: 'bot', metadados: { ...(row?.metadados ?? {}), fluxo: 'fds_recado' } }).eq('id', r.id);
      }
    }
    await db.rpc('allana_fds_recado_marcar', { p_id: x.id, p_ok: !erro, p_erro: erro });
    if (!erro) enviados++;
  }
  return { recados: enviados, de: lista.length, segunda: (seg as Any)?.n ?? 0 };
}

async function tick(db: SupabaseClient): Promise<Any> {
  const cfg = await config(db);
  const fds = await fimDeSemana(db, cfg).catch((e) => ({ erro: String((e as Error)?.message ?? e).slice(0, 120) }));
  if (!cfg.ativo) return { ok: true, nada: 'ponte_desligada', fds };
  // com a retomada pausada, a chamada de quem não compareceu ao presencial continua saindo
  const soFaltou = !cfg.retomada_ativa;
  if (soFaltou && cfg.faltou_ativo === false && !cfg.vigia_ativo) return { ok: true, nada: 'retomada_desligada' };
  const { h, dow } = horaBRT();
  const dentroLote = h >= (cfg.hora_ini ?? 9) && h < (cfg.hora_fim ?? 19) && (cfg.dias ?? [1, 2, 3, 4, 5, 6]).includes(dow);
  // VIGIA (dono 15/12: "os clientes não fiquem sem resposta"): quem escreveu e ninguém respondeu → a Lana assume na hora
  const dentroVigia = !!cfg.vigia_ativo && h >= (cfg.vigia_hora_ini ?? 8) && h < (cfg.vigia_hora_fim ?? 21);
  // dono 16/12 (atender TODOS): quem acabou de escrever é atendido a qualquer hora; o acumulado só no horário do vigia
  const novos24h = !!cfg.vigia_ativo && cfg.vigia_novos_24h === true;
  if (!dentroLote && !dentroVigia && !novos24h) return { ok: true, nada: 'fora_do_horario' };
  let vigia: Any = null;
  if (dentroVigia || novos24h) vigia = (await db.rpc('allana_vigia_enfileirar', { p_executar: true })).data ?? null;
  // VISITAS (dono 16/12): confirmar a presença ~3 h antes; e insistir uma 2ª vez com quem faltou e não respondeu
  await db.rpc('presencial_confirmar_enfileirar', { p_executar: true }).then(({ error }) => error && console.error('allana-ponte confirmar', error.message));
  if (dentroLote) await db.rpc('presencial_faltou_insistir', { p_executar: true }).then(({ error }) => error && console.error('allana-ponte faltou-2', error.message));
  // SALDO (16/12): sem saldo a Allana fica muda. Então não tira ninguém do robô gratuito: a fila espera e anda sozinha após a recarga
  const saldo = await saldoAllana(db, cfg);
  // (22/12) sem saldo, só a confirmação de visita continua: quem marcou não pode ficar sem o lembrete
  const semSaldo = saldo !== null && saldo < 1;
  let q = db.from('allana_fila').select('id, conversa_id, canal_id, tipo, nota, prioridade, lote').eq('status', 'agendada')
    .lte('agendar_para', new Date().toISOString());
  if (!dentroLote) q = q.in('tipo', h >= 8 && h < 20 ? ['assumir', 'confirmar', 'levar', 'ligar'] : ['assumir', 'confirmar', 'levar']);
  if (semSaldo) q = q.in('tipo', ['confirmar', 'levar']);
  else if (!dentroVigia && !dentroLote) q = q.gte('prioridade', 22);
  else if (soFaltou) q = q.in('tipo', cfg.faltou_ativo === false ? ['assumir', 'confirmar', 'levar', 'ligar'] : ['faltou', 'pos_presencial', 'assumir', 'confirmar', 'levar', 'ligar']);
  // "faltou" (prioridade 10) passa na frente da retomada em lote
  // olha a fila inteira (não só os 20 primeiros): com muitos de um número na frente, os outros números ficavam parados
  const { data: fila } = await q.order('prioridade', { ascending: false }).order('agendar_para').limit(1000);
  const feitos: Any[] = [];
  const canaisUsados = new Set<string>();
  const assumidosTick = new Map<string, number>();
  const novosTick = new Map<string, number>();
  const umaHora = new Date(Date.now() - 3600000).toISOString();
  const devolver = (f: Any, novo: boolean) => {   // cancelado não gasta a vez do número
    const m = novo ? novosTick : f.tipo === 'assumir' ? assumidosTick : null;
    if (m) m.set(f.canal_id, Math.max(0, (m.get(f.canal_id) ?? 1) - 1)); else canaisUsados.delete(f.canal_id);
  };
  for (const f of (fila ?? []) as Any[]) {
    if (f.tipo === 'assumir' && !dentroVigia && f.prioridade < 22) continue;
    // dono 16/12: parados antigos só com saldo sobrando (abaixo de R$ 50 o saldo fica para quem escreve na hora)
    if (String(f.lote ?? '').startsWith('antigos') && (saldo === null || saldo < 50)) continue;
    const novo = f.tipo === 'assumir' && f.prioridade >= 22;
    if (f.tipo === 'confirmar' || f.tipo === 'levar') {
      // tem hora para sair: não entra na fila de 14 min nem na cota do lote. 1 por número a cada tick e 3 min entre elas
      if (h < 8 || h >= 20 || canaisUsados.has(f.canal_id)) continue;
      const { data: vale } = await db.rpc(f.tipo === 'levar' ? 'presencial_levar_vale' : 'presencial_confirmar_vale', { p_fila: f.id });
      if (vale !== true) { await db.from('allana_fila').update({ status: 'cancelada', erro: 'visita_mudou' }).eq('id', f.id); continue; }
      const { count: agorinha } = await db.from('allana_fila').select('id', { count: 'exact', head: true }).eq('canal_id', f.canal_id)
        .or('tipo.neq.assumir,prioridade.lt.22').eq('status', 'enviada').gte('enviada_em', new Date(Date.now() - 3 * 60000 + 15000).toISOString());
      if ((agorinha ?? 0) > 0) { canaisUsados.add(f.canal_id); assumidosTick.set(f.canal_id, 99); continue; }   // a próxima vez do número é dela
      canaisUsados.add(f.canal_id);
    } else if (novo) {
      // acabou de escrever: não espera a vez do acumulado. Até 2 por número a cada minuto, com teto por hora.
      if ((novosTick.get(f.canal_id) ?? 0) >= 2) continue;
      const teto = cfg.vigia_por_hora ?? 20;   // teto aprovado pelo dono, somando novos e acumulado
      const { count: naHora } = await db.from('allana_fila').select('id', { count: 'exact', head: true }).eq('canal_id', f.canal_id)
        .eq('tipo', 'assumir').eq('status', 'enviada').gte('enviada_em', umaHora);
      if ((naHora ?? 0) >= teto) { novosTick.set(f.canal_id, 99); continue; }
      novosTick.set(f.canal_id, (novosTick.get(f.canal_id) ?? 0) + 1);
      canaisUsados.add(f.canal_id);
    } else if (f.tipo === 'assumir') {
      // resposta a quem escreveu: sem o intervalo de 14 min do lote; 1 por número a cada tick, espaçado (60/teto min) e com teto por hora
      if ((assumidosTick.get(f.canal_id) ?? 0) >= 1) continue;
      const espaco = new Date(Date.now() - (60 / Math.max(1, cfg.vigia_por_hora ?? 20)) * 60000 + 15000).toISOString();
      const { count: agorinha } = await db.from('allana_fila').select('id', { count: 'exact', head: true }).eq('canal_id', f.canal_id)
        .in('tipo', ['assumir', 'confirmar', 'levar']).eq('status', 'enviada').gte('enviada_em', espaco);
      if ((agorinha ?? 0) > 0) { assumidosTick.set(f.canal_id, 99); continue; }
      const { count: naHora } = await db.from('allana_fila').select('id', { count: 'exact', head: true }).eq('canal_id', f.canal_id)
        .eq('tipo', 'assumir').eq('status', 'enviada').gte('enviada_em', umaHora);
      // o acumulado para antes do teto: sempre sobra vez para quem acabou de escrever
      if ((naHora ?? 0) >= Math.ceil((cfg.vigia_por_hora ?? 20) * 0.8)) { assumidosTick.set(f.canal_id, 99); continue; }
      assumidosTick.set(f.canal_id, (assumidosTick.get(f.canal_id) ?? 0) + 1);
      canaisUsados.add(f.canal_id);   // o lote de retomada não sai no mesmo tick deste número
    } else {
    if (canaisUsados.has(f.canal_id)) continue;   // no máximo 1 cliente por número a cada tick
    // intervalo mínimo e cota do dia por número
    // dono 16/12: na recuperação por ligação, alguns números andam mais rápido (nunca menos de 5 min)
    const doNumero = f.tipo === 'ligar' ? Number(cfg.ligar_intervalo_por_numero?.[f.canal_id]) : NaN;
    const desde = new Date(Date.now() - (doNumero >= 5 ? doNumero : cfg.intervalo_min ?? 14) * 60000).toISOString();
    const { count: recentes } = await db.from('allana_fila').select('id', { count: 'exact', head: true }).eq('canal_id', f.canal_id).neq('tipo', 'assumir').eq('status', 'enviada').gte('enviada_em', desde);
    if ((recentes ?? 0) > 0) { canaisUsados.add(f.canal_id); continue; }   // número em espera: pula os outros dele sem consultar de novo
    const diaBRT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());   // AAAA-MM-DD
    const { count: hoje } = await db.from('allana_fila').select('id', { count: 'exact', head: true }).eq('canal_id', f.canal_id).not('tipo', 'in', '(assumir,confirmar,faltou,levar,ligar)').eq('status', 'enviada').gte('enviada_em', new Date(`${diaBRT}T00:00:00-03:00`).toISOString());
    // quem não compareceu é pedido do dono, caso a caso: respeita os 14 min, mas não fica preso na cota do dia (16/12)
    if (f.tipo !== 'faltou' && f.tipo !== 'ligar' && (hoje ?? 0) >= Number(cfg.cota_por_canal?.[f.canal_id] ?? cfg.cota_dia_por_numero ?? 30)) { canaisUsados.add(f.canal_id); continue; }
    canaisUsados.add(f.canal_id);
    }

    // conferência de última hora: alguém da equipe falou depois que a fila foi montada? conversa fechada? → cancela
    const { data: conv } = await db.from('conversas').select('id, organizacao_id, canal_id, contato_id, atendente_id, contatos(nome, email)').eq('id', f.conversa_id).maybeSingle();
    // (varredura 15/12) cliente de quem está fora da Lana (Matheus: "os meus clientes tu não vai mexer") → nunca sai,
    // mesmo que tenha entrado na fila antes da trava existir ou ganhado dono depois
    const fora: string[] = (cfg.atendentes_fora ?? []) as string[];
    let reservado = false;
    // exceção (dono 16/12, "Confirma as minhas"): a confirmação de presença sai para os clientes dele também
    // e (dono 16/12) a recuperação por ligação vale para os leads dos quatro, "do Matheus" também
    if (conv && fora.length && f.tipo !== 'ligar' && !(f.tipo === 'confirmar' && cfg.confirmar_todos === true)) {
      const { count: dele } = await db.from('mensagens').select('id', { count: 'exact', head: true }).eq('conversa_id', f.conversa_id)
        .eq('direcao', 'saida').in('autor_id', fora);
      reservado = (dele ?? 0) > 0 || (!novo && fora.includes(String((conv as Any).atendente_id ?? '')));
    }
    if (reservado) {
      await db.from('allana_fila').update({ status: 'cancelada', erro: 'cliente_reservado' }).eq('id', f.id);
      // o número não perde a vez por causa de um cancelado
      devolver(f, novo);
      continue;
    }
    const { data: fq } = await db.from('allana_fila').select('criado_em').eq('id', f.id).maybeSingle();
    const { count: equipe } = await db.from('mensagens').select('id', { count: 'exact', head: true }).eq('conversa_id', f.conversa_id)
      .eq('direcao', 'saida').or('autor_id.not.is.null,origem.eq.telefone').gte('criado_em', fq?.criado_em ?? new Date().toISOString());   // 'telefone' = equipe respondeu direto do aparelho
    if (!conv || (equipe ?? 0) > 0) {
      await db.from('allana_fila').update({ status: 'cancelada', erro: !conv ? 'conversa_sumiu' : 'equipe_ja_respondeu' }).eq('id', f.id);
      devolver(f, novo);
      continue;
    }
    // pedido de correção (lote 'correcao-…', posto pela equipe/dono para a Allana refazer um passo, caso Neoli 19/12):
    // a última mensagem ser da própria Allana é justamente o erro a corrigir, então não cancela por isso
    if (f.tipo === 'assumir' && !String(f.lote ?? '').startsWith('correcao')) {
      // o robô respondeu nesse meio-tempo (fez outra pergunta)? então não é mais "sem resposta": não fala junto
      const { data: ult } = await db.from('mensagens').select('direcao, origem, conteudo, autor_id').eq('conversa_id', f.conversa_id)
        .neq('tipo', 'nota_interna').order('criado_em', { ascending: false }).limit(1).maybeSingle();
      const u = ult as Any;
      // (a última pode ser o recado do fim de semana: na segunda a Allana reassume por cima dele)
      if (u && u.direcao === 'saida' && !/^Já vou seguir com a sua análise|^Na segunda-feira a gente te dá retorno/i.test(String(u.conteudo ?? ''))) {
        await db.from('allana_fila').update({ status: 'cancelada', erro: 'robo_respondeu' }).eq('id', f.id);
        devolver(f, novo);
        continue;
      }
    }
    // o relógio roda a cada minuto: reserva a linha antes de chamar, para dois relógios nunca falarem com o mesmo cliente
    const { data: minha } = await db.from('allana_fila').update({ status: 'enviada', enviada_em: new Date().toISOString(), erro: null })
      .eq('id', f.id).eq('status', 'agendada').select('id');
    if (!minha?.length) continue;
    // chamada pedida pela empresa: 'faltou' (não compareceu) ou 'pos_presencial' (perguntar se veio e se foi bem atendido)
    const faltou = f.tipo === 'faltou' || f.tipo === 'pos_presencial' || f.tipo === 'assumir' || f.tipo === 'confirmar' || f.tipo === 'levar' || f.tipo === 'ligar';
    await db.from('allana_conversas').upsert({ conversa_id: f.conversa_id, canal_id: f.canal_id, status: 'ativa', origem: f.lote === 'fds-segunda' ? 'fds' : faltou ? f.tipo : 'retomada', ultimo_erro: null, atualizado_em: new Date().toISOString() });
    // o freio do robô não chama mais esta conversa depois (a Lana já está nela)
    await db.from('bot_freio_fila').delete().eq('conversa_id', f.conversa_id);
    // o robô antigo do Atenvo não responde junto nesta conversa
    await db.from('bot_conversa_estado').upsert({ conversa_id: f.conversa_id, organizacao_id: (conv as Any).organizacao_id, canal_id: (conv as Any).canal_id, contato_id: (conv as Any).contato_id, pausado: true, motivo_pausa: 'lana' }, { onConflict: 'conversa_id' });
    const hist = await historico(db, f.conversa_id);
    if (f.tipo === 'ligar') f.nota = (await db.rpc('ligacao_convite_texto', { p_conversa: f.conversa_id })).data ?? f.nota;   // bom dia / boa tarde na hora de sair
    const r = await allana('retomar', {
      contato: { id: f.conversa_id, nome: nomeReal((conv as Any)?.contatos?.nome), ...((conv as Any)?.contatos?.email ? { email: (conv as Any).contatos.email } : {}) },
      historico: hist,
      nota: faltou ? (f.nota ?? 'O cliente não compareceu ao atendimento presencial: pergunte o motivo e se quer remarcar.')
        : (cfg.nota_retomada ?? 'Comece pelo áudio #retomada (pedido de desculpas pela demora). Depois continue de onde parou: se faltar alguma pergunta da qualificação, faça só a que falta; se a qualificação já estiver completa, siga para a proposta do roteiro.'),
      ...(faltou ? { tipo: f.tipo } : {}),
      ...(f.tipo === 'ligar' ? { ligacao: await horariosLigacao(db, f.conversa_id) } : await agendaLigacao(db, f.conversa_id)),
      docs: await docsProntos(db, f.conversa_id),
      // 16/12: a Allana só passa com a documentação completa; aqui ela confirma a visita e devolve a quem já atendia
      ...(f.tipo === 'confirmar' || f.tipo === 'levar' ? { devolver: await jaEDePessoa(db, cfg, f.conversa_id) } : {}),
    });
    if (r.ok && r.data?.ok) {
      // estava também na retomada: já está sendo atendido, não recebe a segunda chamada
      if (f.tipo === 'assumir') await db.from('allana_fila').update({ status: 'cancelada', erro: 'ja_atendido' }).eq('conversa_id', f.conversa_id).eq('status', 'agendada').eq('tipo', 'retomada');
      feitos.push(f.conversa_id);
    } else {
      await db.from('allana_fila').update({ status: 'erro', erro: JSON.stringify(r.data).slice(0, 200) }).eq('id', f.id);
      await db.from('allana_conversas').update({ status: 'pausada', ultimo_erro: `retomar: ${JSON.stringify(r.data).slice(0, 160)}` }).eq('conversa_id', f.conversa_id);
    }
  }
  return { ok: true, retomadas: feitos.length, vigia: vigia ? { candidatos: vigia.candidatos, enfileirados: vigia.enfileirados } : null, fds };
}

// ------------------------------------------------------------------ A ÁREA DA ALLANA DENTRO DO ATENVO (dono 18/12)
// Pessoa logada no Atenvo (a função é --no-verify-jwt: o login é conferido aqui). O navegador chama direto, por isso o CORS.
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
};
const jsonCors = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'content-type': 'application/json' } });
async function logado(req: Request): Promise<string | null> {
  const auth = req.headers.get('authorization') ?? '';
  if (!/^Bearer\s+\S+/i.test(auth)) return null;
  const u = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY') ?? '', { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data, error } = await u.auth.getUser();
  return error || !data.user ? null : data.user.id;
}
/** administrador da CAF = organizacao_usuarios.papel 'admin' e ativo (é o que a tela usa) */
async function ehAdmin(db: SupabaseClient, uid: string): Promise<boolean> {
  const { data } = await db.from('organizacao_usuarios').select('papel').eq('usuario_id', uid).eq('status', 'ativo').eq('papel', 'admin').limit(1);
  return !!data?.length;
}
async function ativo(db: SupabaseClient, uid: string): Promise<boolean> {
  const { data } = await db.from('organizacao_usuarios').select('papel').eq('usuario_id', uid).eq('status', 'ativo').limit(1);
  return !!data?.length;
}
// ---------------------------------------------------------------------
// SALDO ACABANDO (dono 21/12: "no ícone e no WhatsApp"). A parte da CAF na Anthropic zerou às 7h e 58 clientes
// receberam "instabilidade" por 3 h sem ninguém ver. A Allana diz em /conta (aviso_saldo) quando o saldo da empresa
// ou a parte dela na Anthropic está acabando (menos de meio dia de gasto) ou zerou. Aqui: grava o aviso (o ícone da
// Allana mostra para os administradores) e manda UMA mensagem para aviso_saldo_telefone pelo número aviso_saldo_canal.
// Repete no máximo a cada 6 h por tipo e nível; zerado avisa na hora; quando volta, o aviso some do ícone.
const reais = (v: number) => `R$ ${Number(v ?? 0).toFixed(2).replace('.', ',')}`;
function textoSaldo(empresa: string, a: { tipo: string; nivel: string; valor: number; horas: number | null }): string {
  const oque = a.tipo === 'saldo' ? 'o saldo' : `o crédito da Anthropic separado para a ${empresa}`;
  const como = a.tipo === 'saldo' ? 'Recarregue na área da Allana no Atenvo' : `Ponha crédito na Anthropic para a ${empresa}`;
  if (a.nivel === 'zerado') return `Allana da ${empresa} PAROU: acabou ${oque}. Os clientes estão recebendo o aviso de instabilidade. ${como}.`;
  const dura = a.horas == null ? '' : a.horas < 1 ? ', dá para menos de 1 hora' : `, dá para umas ${a.horas} ${a.horas === 1 ? 'hora' : 'horas'}`;
  return `Allana da ${empresa}: ${oque} está acabando. Sobram ${reais(a.valor)}${dura}. ${como}, senão ela para de responder os clientes.`;
}
async function vigiarSaldo(db: SupabaseClient): Promise<Any> {
  const cfg = await config(db);
  if (!cfg.aviso_saldo_canal) return { nada: 'sem_canal_de_aviso' };
  const r = await allanaGet('conta');
  if (!r.ok || !Array.isArray(r.data?.aviso_saldo)) return { nada: 'conta_indisponivel' };
  const { data: canal } = await db.from('canais').select('id, organizacao_id, nome_interno, transporte, instancia_externa, cloud_phone_number_id, status_integracao, ativo, envio_restrito')
    .eq('id', cfg.aviso_saldo_canal).maybeSingle();
  if (!canal) return { nada: 'canal_de_aviso_nao_existe' };
  const org = canal.organizacao_id as string;
  const empresa = String(r.data.empresa ?? 'empresa').split(' - ')[0].trim() || 'empresa';
  const lista = r.data.aviso_saldo as { tipo: string; nivel: string; valor: number; horas: number | null }[];
  // o que voltou ao normal sai do ícone
  const ativos = lista.map((a) => a.tipo);
  const fechar = db.from('allana_saldo_avisos').update({ resolvido_em: new Date().toISOString() }).eq('organizacao_id', org).is('resolvido_em', null);
  await (ativos.length ? fechar.not('tipo', 'in', `(${ativos.join(',')})`) : fechar);
  const feitos: Any[] = [];
  for (const a of lista) {
    if (!['saldo', 'anthropic'].includes(a.tipo) || !['baixo', 'zerado'].includes(a.nivel)) continue;
    const { data: ult } = await db.from('allana_saldo_avisos').select('id, nivel, criado_em').eq('organizacao_id', org).eq('tipo', a.tipo)
      .is('resolvido_em', null).order('criado_em', { ascending: false }).limit(1).maybeSingle();
    const piorou = a.nivel === 'zerado' && ult?.nivel !== 'zerado';
    if (ult && !piorou && Date.now() - Date.parse(ult.criado_em) < 6 * 3600_000) continue;
    if (ult) await db.from('allana_saldo_avisos').update({ resolvido_em: new Date().toISOString() }).eq('id', ult.id);
    const texto = textoSaldo(empresa, a);
    const { data: novo, error: errGravar } = await db.from('allana_saldo_avisos').insert({ organizacao_id: org, tipo: a.tipo, nivel: a.nivel, valor: a.valor, horas: a.horas, texto })
      .select('id').single();
    let whatsapp = 'sem_telefone', erro: string | null = null;
    const tel = String(cfg.aviso_saldo_telefone ?? '').replace(/\D/g, '');
    if (tel.length >= 12) {
      if (!canal.ativo || canal.status_integracao !== 'conectado' || canal.envio_restrito) { whatsapp = 'falhou'; erro = `número ${canal.nome_interno} fora do ar`; }
      else {
        try { await enviadorDe(canal).sendText(tel, texto); whatsapp = 'enviado'; }
        catch (e) { whatsapp = 'falhou'; erro = String((e as Error)?.message ?? e).slice(0, 300); }
      }
    }
    if (novo) await db.from('allana_saldo_avisos').update({ whatsapp_status: whatsapp, whatsapp_erro: erro, whatsapp_em: new Date().toISOString() }).eq('id', novo.id);
    feitos.push({ tipo: a.tipo, nivel: a.nivel, whatsapp, ...(erro ? { erro: erro.slice(0, 160) } : {}), ...(errGravar ? { gravar: errGravar.message.slice(0, 160) } : {}) });
  }
  return { avisos: feitos.length ? feitos : undefined, abertos: ativos.length };
}
async function allanaGet(rota: string): Promise<{ ok: boolean; data: Any }> {
  try {
    const r = await fetch(`${ALLANA_URL}/${rota}`, { headers: { authorization: `Bearer ${ALLANA_CHAVE}` }, signal: AbortSignal.timeout(15000) });
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  } catch { return { ok: false, data: {} }; }
}
/** GET|POST /conta (login): a conta da CAF na Allana — ativa? saldo? (o saldo só para o administrador)
 *  POST /entrar (administrador): código de uso único que abre as telas da Allana dentro do Atenvo */
async function areaAllana(req: Request, rota: string): Promise<Response> {
  const db = admin();
  const uid = await logado(req);
  if (!uid) return jsonCors({ erro: 'nao_autenticado' }, 401);
  if (rota === 'conta') {
    if (!await ativo(db, uid)) return jsonCors({ erro: 'sem_permissao' }, 403);
    const r = await allanaGet('conta');
    const c = r.ok ? r.data : null;
    if (!c || c.liberada === false) return jsonCors({ estado: 'sem-conta' });
    const adm = await ehAdmin(db, uid);
    if (!c.chave_propria && Number(c.saldo ?? 0) <= 0) return jsonCors({ estado: 'sem-saldo', ...(adm ? { saldo: 0 } : {}) });
    return jsonCors({ estado: 'ativa', ...(adm ? { saldo: Number(c.saldo ?? 0), gasto_mes: Number(c.gasto_mes ?? 0) } : {}) });
  }
  if (req.method !== 'POST') return jsonCors({ erro: 'metodo' }, 405);
  if (rota === 'custos') {
    const { data: g } = await db.from('organizacao_usuarios').select('papel').eq('usuario_id', uid).eq('status', 'ativo').in('papel', ['admin', 'supervisor']).limit(1);
    if (!g?.length) return jsonCors({ erro: 'sem_permissao' }, 403);
    return jsonCors(await sincronizarCustos(db, true));
  }
  if (!await ehAdmin(db, uid)) return jsonCors({ erro: 'sem_permissao' }, 403);
  const r = await allana('entrar', {});
  if (!r.ok || !r.data?.codigo) { console.error('[allana-ponte] entrar', r.status, JSON.stringify(r.data).slice(0, 160)); return jsonCors({ erro: 'allana_indisponivel' }, 502); }
  console.log('[allana-ponte] entrar por', uid);
  return jsonCors({ codigo: r.data.codigo });
}

// (22/12, dono: "eu tenho que saber o que ela vai falar quando ela for reativada") POST /reativar (login): manda EXATAMENTE
// o texto que a pessoa viu e confirmou na tela, assinado pela Allana, e devolve a conversa para ela. Sem texto, ela não manda
// nada agora. Nos dois casos ela só volta a responder quando o cliente escrever (reativada_pendente, na entrada).
const ERROS_REATIVAR: Record<string, string> = {
  sem_permissao: 'Você não tem acesso a esta conversa.', allana_desligada: 'A Allana está desligada no momento.',
  cliente_fechado: 'Cliente fechado: a Allana não fala mais com ele.', nao_incomodar: 'Este contato pediu para não receber mensagens.',
  allana_nao_conhece: 'A Allana ainda não atendeu este cliente.', ja_esta_atendendo: 'A Allana já está atendendo este cliente.',
  conversa_nao_encontrada: 'Conversa não encontrada.',
};
async function reativar(req: Request): Promise<Response> {
  const db = admin();
  const uid = await logado(req);
  if (!uid) return jsonCors({ error: 'Entre de novo no sistema.' }, 401);
  const b: Any = await req.json().catch(() => ({}));
  const convId = String(b?.conversa_id ?? '');
  const texto = String(b?.mensagem ?? '').trim();
  if (!/^[0-9a-f-]{36}$/.test(convId)) return jsonCors({ error: 'Conversa não encontrada.' }, 400);
  if (texto.length > 1000) return jsonCors({ error: 'A mensagem ficou longa demais. Use até 1000 letras.' }, 400);
  const { data: erro, error } = await db.rpc('allana_reativar_pode', { p_conversa: convId, p_usuario: uid });
  if (error) { console.error('[allana-ponte] reativar pode', error.message); return jsonCors({ error: 'Não deu para reativar agora. Tente de novo.' }, 500); }
  if (erro) return jsonCors({ error: ERROS_REATIVAR[String(erro)] ?? 'Não deu para reativar.', code: erro }, 409);
  if (texto) {
    const r = await enviar(db, { conversa_id: convId, text: texto });
    if (!r.ok) return jsonCors({ error: `A mensagem não saiu, então a Allana não foi reativada: ${r.erro}` }, 502);
    if (r.id) {
      const { data: row } = await db.from('mensagens').select('metadados').eq('id', r.id).maybeSingle();
      await db.from('mensagens').update({ origem: 'bot', metadados: { ...(row?.metadados ?? {}), fluxo: 'allana', agente: 'lana', reativacao: true } }).eq('id', r.id);
    }
  }
  const { error: eg } = await db.rpc('allana_reativar_gravar', { p_conversa: convId, p_usuario: uid, p_mensagem: texto || null });
  if (eg) { console.error('[allana-ponte] reativar gravar', eg.message); return jsonCors({ error: texto ? 'A mensagem saiu, mas a Allana não foi reativada. Avise o administrador.' : 'Não deu para reativar agora. Tente de novo.' }, 500); }
  console.log('[allana-ponte] reativada', convId.slice(0, 8), texto ? 'com mensagem' : 'sem mensagem');
  return jsonCors({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const rota = new URL(req.url).pathname.split('/').filter(Boolean).at(-1);
  if (rota === 'conta' || rota === 'entrar' || rota === 'custos') {
    if (!ALLANA_URL || !ALLANA_CHAVE) return jsonCors({ erro: 'ponte_sem_configuracao' }, 503);
    try { return await areaAllana(req, rota); } catch (e) { console.error('[allana-ponte]', rota, (e as Error)?.message); return jsonCors({ erro: 'erro_interno' }, 500); }
  }
  if (req.method !== 'POST') return json({ erro: 'metodo' }, 405);
  if (rota === 'reativar') {
    try { return await reativar(req); } catch (e) { console.error('[allana-ponte] reativar', (e as Error)?.message); return jsonCors({ error: 'Não deu para reativar agora. Tente de novo.' }, 500); }
  }
  const db = admin();
  if (!ALLANA_URL || !ALLANA_CHAVE || !ALLANA_SEGREDO) return json({ erro: 'ponte_sem_configuracao' }, 503);

  if (rota === 'resposta') {
    const raw = await req.text();
    const sig = req.headers.get('x-allana-assinatura') ?? '';
    if (!sig.startsWith('sha256=') || !igual(sig.slice(7), await hmac(ALLANA_SEGREDO, raw))) return json({ erro: 'assinatura_invalida' }, 401);
    let b: Any;
    try { b = JSON.parse(raw); } catch { return json({ erro: 'json_invalido' }, 400); }
    const r = await resposta(db, b);
    // 4xx de regra (fora da Lana, ponte desligada) não deve fazer a Allana tentar de novo sem parar
    return json(r, r.ok ? 200 : r.erro === 'audio_nao_baixou' || String(r.erro ?? '').startsWith('upload') ? 502 : 409);
  }

  const seg = await segredoPonte(db);
  if (!seg || !igual(req.headers.get('x-ponte-segredo') ?? '', seg)) return json({ erro: 'nao_autorizado' }, 401);
  const b: Any = await req.json().catch(() => ({}));
  if (rota === 'entrada') return json(await entrada(db, String(b?.mensagem_id ?? '')));
  // (21/12, dono: "Assumir cliente") o banco avisa: a conversa sai da IA na Allana (ou volta, ao devolver).
  // Lá isso também cancela a resposta e os lembretes já programados para ela.
  if (rota === 'modo') {
    const conv = String(b?.conversa_id ?? ''); const modo = String(b?.modo ?? '');
    if (!conv || !['humano', 'ia'].includes(modo)) return json({ erro: 'pedido_invalido' }, 400);
    const r = await allana('modo', { contato_id: conv, modo, quem: String(b?.quem ?? 'A equipe').slice(0, 60) });
    console.log('[allana-ponte] modo', modo, conv.slice(0, 8), r.status, JSON.stringify(r.data).slice(0, 120));
    return json({ ok: r.ok, allana: r.data });
  }
  if (rota === 'tick') {
    const t = await tick(db);
    const custos = await sincronizarCustos(db).catch((e) => ({ erro: String((e as Error)?.message ?? e).slice(0, 120) }));
    const saldo = new Date().getMinutes() % 5 === 0 ? await vigiarSaldo(db).catch((e) => ({ erro: String((e as Error)?.message ?? e).slice(0, 120) })) : undefined;
    return json({ ...t, custos, ...(saldo ? { aviso_saldo: saldo } : {}) });
  }
  return json({ erro: 'rota_desconhecida' }, 404);
});
