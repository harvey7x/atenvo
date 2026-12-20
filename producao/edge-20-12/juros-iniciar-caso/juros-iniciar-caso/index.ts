// juros-iniciar-caso — LÊ a resposta do cliente a "Podemos iniciar seu caso?" (JUROS, clientes do Matheus).
// Chamada pelo cron juros_iniciar_caso_ler (todo minuto, só quando há resposta nova).
// NÃO envia nada: devolve a leitura para public.juros_iniciar_caso_registrar, que (se confirmou)
// agenda o ÁUDIO 2 para 3 min depois da confirmação, com as travas no banco (humano, opt-out, card,
// atendente, número). Enquanto o áudio 2 espera na fila, continua lendo: "não, errei" cancela.
// Ver migração *_juros_iniciar_caso.sql.
//
// POST {}                       → rodada normal (secret-gated: x-bot-secret = webhook_config 'juros_iniciar_caso')
// POST {dry_run:true, amostras} → SÓ lê amostras e devolve (não toca em conversa nenhuma). Para teste.
//   amostras: [{texto}] | [{anexo_path, mime, tipo:'audio'|'figurinha'}]
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { chamarGeminiJson, comRetry, ehErro404Modelo, ehSobrecarga, MODELO_DEFAULT, modeloEnvChat } from '../ia-sdr/gemini.ts';
import { decidirConversa, lerMensagem, resumo, SCHEMA, type MsgCliente } from './leitura.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const LIMITE_CICLO = 5;                // conversas por rodada
const LIMITE_MSGS = 12;                // mensagens novas por conversa por rodada (o resto fica p/ o próximo minuto)
const ORCAMENTO_MS = 80_000;           // não começa conversa nova depois disso
const PRAZO_LEITURA_MS = 100_000;      // não lê mensagem nova depois disso (pg_net espera 120 s; o lease é 6 min)
const FALLBACK = ['gemini-3.5-flash', 'gemini-flash-latest'];

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, x-bot-secret', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

function seguroIgual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Gemini com JSON estrito: modelo do env (ou 3.6-flash) com retry; sobrecarga/404 → tenta os reservas 1x cada.
async function gemini(p: { system: string; partes: { text?: string; inline_data?: { mime_type: string; data: string } }[] }) {
  const principal = modeloEnvChat() || MODELO_DEFAULT;
  const args = { system: p.system, partes: p.partes, schema: SCHEMA, temperatura: 0, maxTokens: 1024, semPensar: true };
  try {
    return (await comRetry(() => chamarGeminiJson(principal, args))).json;
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (!ehSobrecarga(msg) && !ehErro404Modelo(msg)) throw e;
    let ultimo: unknown = e;
    for (const m of FALLBACK.filter((x) => x !== principal)) {
      try { return (await chamarGeminiJson(m, args)).json; } catch (e2) { ultimo = e2; }
    }
    throw ultimo;
  }
}

/** Falha de DISPONIBILIDADE da IA (fora do ar, sem crédito, sobrecarga, rede): não conta para pular mensagem —
 *  um "sim" em áudio não pode se perder porque a IA caiu 10 min. */
function ehIndisponivel(msg: string): boolean {
  return ehSobrecarga(msg) || /ia_fora|sem_api_key|gemini 4(01|02|03|04|29)|credit|quota|billing|fetch failed|network/i.test(msg);
}

type Alvo = { conversa_id: string; organizacao_id: string; status: string; audio1_enviado_em: string; ultima_avaliada_em: string | null };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const inicio = Date.now();
  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    const secretHeader = req.headers.get('x-bot-secret') ?? '';
    const { data: wc } = await admin.from('webhook_config').select('secret').eq('chave', 'juros_iniciar_caso').maybeSingle();
    if (!wc?.secret || !seguroIgual(secretHeader, wc.secret as string)) return json({ error: 'unauthorized' }, 401);

    const baixar = async (path: string): Promise<Uint8Array> => {
      const { data, error } = await admin.storage.from('script-midia').download(path);
      if (error || !data) throw new Error(`storage: ${error?.message ?? 'sem arquivo'}`);
      return new Uint8Array(await data.arrayBuffer());
    };
    const registrar = async (p: Record<string, unknown>) => {
      const { data, error } = await admin.rpc('juros_iniciar_caso_registrar', p);
      return error ? { erro_rpc: error.message } : data;
    };

    const body = await req.json().catch(() => ({})) as { dry_run?: boolean; amostras?: Array<{ texto?: string; anexo_path?: string; mime?: string; tipo?: string }> };

    // ---- TESTE: lê amostras soltas, sem conversa, sem gravar nada ----
    if (body.dry_run) {
      const out = [];
      for (const a of (body.amostras ?? []).slice(0, 40)) {
        const fig = a.tipo === 'figurinha';
        const m: MsgCliente = a.anexo_path
          ? { id: 'teste', tipo: fig ? 'imagem' : 'audio', conteudo: null, criado_em: new Date().toISOString(),
              metadados: { anexo_path: a.anexo_path, mime: a.mime ?? (fig ? 'image/webp' : 'audio/ogg'), ...(fig ? { nome: 'sticker.webp' } : {}) } }
          : { id: 'teste', tipo: 'texto', conteudo: a.texto ?? '', criado_em: new Date().toISOString(), metadados: {} };
        try { out.push({ entrada: a.texto ?? a.anexo_path, ...(await lerMensagem(m, [], gemini, baixar)) }); }
        catch (e) { out.push({ entrada: a.texto ?? a.anexo_path, erro: String((e as Error)?.message ?? e).slice(0, 200) }); }
      }
      return json({ dry_run: true, resultados: out });
    }

    // ---- RODADA NORMAL ----
    const { data: alvos, error: eAlvos } = await admin.rpc('juros_iniciar_caso_reivindicar', { p_limite: LIMITE_CICLO });
    if (eAlvos) return json({ error: eAlvos.message }, 500);
    const lista = (alvos ?? []) as Alvo[];
    const resultados: unknown[] = [];
    // IA caiu nesta rodada → as próximas chamadas falham NA HORA ('ia_fora', não conta p/ pular mensagem),
    // mas a rodada continua: "sim"/"não" que a regra decide sozinha ainda são lidos para TODOS os clientes.
    let iaFora = false;
    const g = async (p: Parameters<typeof gemini>[0]) => {
      if (iaFora) throw new Error('ia_fora');
      try { return await gemini(p); }
      catch (e) { if (ehIndisponivel(String((e as Error)?.message ?? e))) iaFora = true; throw e; }
    };

    for (const a of lista) {
      if (Date.now() - inicio > ORCAMENTO_MS) { resultados.push({ conversa_id: a.conversa_id, adiado: true }); continue; } // lease expira sozinho
      const marca = a.ultima_avaliada_em ?? a.audio1_enviado_em;
      // NOVAS: o banco filtra (sem perder microssegundos no JS), em ordem, com teto por rodada
      const { data: novasRaw, error: eN } = await admin.from('mensagens')
        .select('id, tipo, conteudo, criado_em, metadados')
        .eq('conversa_id', a.conversa_id).eq('direcao', 'entrada')
        .gt('criado_em', marca).order('criado_em', { ascending: true }).limit(LIMITE_MSGS);
      // CONTEXTO: as 6 anteriores já lidas (depois do áudio 1)
      const { data: ctxRaw } = await admin.from('mensagens')
        .select('id, tipo, conteudo, criado_em, metadados')
        .eq('conversa_id', a.conversa_id).eq('direcao', 'entrada')
        .gt('criado_em', a.audio1_enviado_em).lte('criado_em', marca)
        .order('criado_em', { ascending: false }).limit(6);
      if (eN) { resultados.push({ conversa_id: a.conversa_id, erro: eN.message }); continue; }
      const novas = (novasRaw ?? []) as MsgCliente[];
      const contexto = ((ctxRaw ?? []) as MsgCliente[]).reverse().map((m) => resumo(m));

      const r = await decidirConversa(novas, contexto, g, baixar, { confirmarComIA: a.status === 'recusou', prazo: inicio + PRAZO_LEITURA_MS });
      const regs: unknown[] = [];
      // 1) o que foi lido com sucesso
      if (r.avaliadaAte) {
        regs.push(await registrar({
          p_conversa: a.conversa_id, p_decisao: r.decisao, p_avaliada_ate: r.avaliadaAte,
          p_msg_id: r.msg?.id ?? null, p_msg_em: r.msg?.criado_em ?? null,
          p_fonte: r.fonte ?? null, p_detalhe: r.detalhe ?? null,
        }));
      } else if (!r.erro) {
        // nada lido (corrida com o reivindicar, ou o prazo da rodada acabou) → só solta o lease, sem avançar a marca
        regs.push(await registrar({ p_conversa: a.conversa_id, p_decisao: 'indefinido', p_avaliada_ate: marca, p_detalhe: novas.length ? 'prazo da rodada' : 'sem mensagem nova' }));
      }
      // 2) a mensagem que falhou: indisponibilidade da IA não conta; erro do próprio arquivo pula SÓ ela após 5 tentativas
      if (r.erro) {
        const indisponivel = ehIndisponivel(r.erro.mensagem);
        regs.push(await registrar({
          p_conversa: a.conversa_id, p_decisao: 'erro', p_avaliada_ate: r.erro.msg.criado_em,
          p_detalhe: r.erro.mensagem.slice(0, 300), p_contar: !indisponivel,
        }));
      }
      resultados.push({ conversa_id: a.conversa_id, status_antes: a.status, decisao: r.decisao, fonte: r.fonte, lidas: r.lidas, erro: r.erro?.mensagem?.slice(0, 200), registro: regs });
      await admin.from('audit_log').insert({
        usuario_id: null, acao: r.erro ? 'juros_iniciar_caso_erro' : 'juros_iniciar_caso_leitura', entidade: 'conversas',
        entidade_id: a.conversa_id, organizacao_id: a.organizacao_id,
        dados_depois: { status_antes: a.status, decisao: r.decisao, fonte: r.fonte ?? null, lidas: r.lidas, msg_id: r.msg?.id ?? null, erro: r.erro?.mensagem?.slice(0, 300) ?? null, registro: regs },
      });
    }
    return json({ processadas: lista.length, ms: Date.now() - inicio, resultados });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e).slice(0, 300) }, 500);
  }
});
