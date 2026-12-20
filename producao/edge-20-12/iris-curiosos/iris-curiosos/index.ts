// iris-curiosos — 30/11. A Iris recupera quem chamou pelo anúncio de EMPRÉSTIMO e nunca respondeu a abertura: até 4
// ÁUDIOS sobre a portabilidade mesmo sem margem (o "não" das outras financeiras). Quem é devido e quando: RPC
// iris_curiosos_devidos (migration 20261130210000: horário 8–20h, ritmo por número, para quando o cliente responde, proibições
// gerais da Iris). Aqui só o ENVIO: reserva o toque (único por conversa+n) ANTES de mandar, manda a nota de voz pela
// Evolution e grava a mensagem como do ROBÔ (origem 'bot', sem autor) — nunca como de atendente, para não calar o robô.
// Chamada: cron a cada 5 min com o cabeçalho x-curiosos-secret (webhook_config 'iris_curiosos'). { dry_run: true } só lê.
// Envio incerto (sem resposta da Evolution) fica 'incerto' e a conversa nunca recebe outro áudio deste fluxo.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const URL_SB = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const EVO = (Deno.env.get('EVOLUTION_API_URL') ?? '').replace(/\/+$/, '');
const EVO_KEY = Deno.env.get('EVOLUTION_API_KEY') ?? '';
const BUCKET = 'script-midia';
const POR_RODADA = 6;
const PAUSA_MS = 20_000;          // entre um cliente e outro (nunca rajada)
const ORCAMENTO_MS = 100_000;     // não começa envio novo depois disto
const PAUSA_PECA_MS = 4_000;      // entre os dois áudios do mesmo toque

/** Os áudios de cada toque (v4, 30/11 — roteiro do dono; voz da Iris, em script-midia). O toque 2 são DOIS áudios seguidos
 * (a explicação da portabilidade passa das 600 letras de um áudio). A transcrição aparece no atendimento. */
type Audio = { path: string; segundos: number; transcricao: string };
export const AUDIOS: Record<number, Audio[]> = {
  1: [{ path: 'de300000-0000-4000-8000-000000000001/wa-midia/iris-curioso-v4-1.ogg', segundos: 31.8,
      transcricao: 'Oi, aqui é a Iris, da CAF! Eu vi que você chamou a gente, mas não deu continuidade e não respondeu mais. Eu só queria te informar uma coisa: se você está procurando empréstimo nas financeiras, provavelmente não vai conseguir. Sabe por quê? A maioria dos aposentados e pensionistas está sem margem. Mas aqui a gente tem uma solução pra você: a gente consegue fazer a portabilidade dos seus empréstimos consignados e liberar um valor acima de mil e quinhentos reais. E, caso você não saiba o que é portabilidade, eu te explico direitinho. Gostaria de saber um pouco mais?' }],
  2: [{ path: 'de300000-0000-4000-8000-000000000001/wa-midia/iris-curioso-v4-2a.ogg', segundos: 26.9,
      transcricao: 'Oi de novo, é a Iris! Deixa eu te explicar o que é a portabilidade, porque muita gente não conhece. Sabe aqueles empréstimos consignados que já descontam do seu benefício todo mês? Na portabilidade, um banco com condições melhores quita esses empréstimos e passa a cuidar deles. Você continua com o desconto em folha, com a mesma parcela de sempre, e ainda sobra um valor acima de mil e quinhentos reais pra você, liberado em até sete dias.' },
    { path: 'de300000-0000-4000-8000-000000000001/wa-midia/iris-curioso-v4-2b.ogg', segundos: 20.5,
      transcricao: 'E a diferença pro empréstimo é grande. O empréstimo precisa de margem, cria uma parcela nova e vem com juros novos. A portabilidade não precisa de margem, não cria parcela nova e não aumenta os seus juros. Por isso ela não prejudica a sua vida financeira: você recebe um dinheiro e continua pagando o mesmo de sempre. Quer que eu veja se dá pra fazer no seu caso?' }],
  3: [{ path: 'de300000-0000-4000-8000-000000000001/wa-midia/iris-curioso-v4-3.ogg', segundos: 16.6,
      transcricao: 'Bom dia, aqui é a Iris! Passei pra te lembrar: mesmo sem margem, a portabilidade pode liberar mais de mil e quinhentos reais pra você, sem parcela nova e sem juros mais altos, porque você continua pagando o mesmo de sempre. A análise é gratuita e é feita aqui mesmo, pelo WhatsApp. Quer que eu faça a sua?' }],
  4: [{ path: 'de300000-0000-4000-8000-000000000001/wa-midia/iris-curioso-v4-4.ogg', segundos: 19.5,
      transcricao: 'Oi, é a Iris! Essa é a última vez que eu te chamo, tá? Eu não queria que você desistisse por causa do não das financeiras. Sem margem não sai empréstimo, mas a portabilidade pode sair, e libera um valor pra você sem mexer no quanto você paga hoje. Se quiser saber se dá no seu caso, é só me responder aqui que eu faço a sua análise na hora.' }],
};

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
function igual(a: string, b: string) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
function b64(bytes: Uint8Array) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Devido = { conversa_id: string; contato_id: string; canal_id: string; organizacao_id: string; instancia: string; telefone: string; n: number };

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const admin = createClient(URL_SB, SERVICE, { auth: { persistSession: false } });
  const seg = req.headers.get('x-curiosos-secret') ?? '';
  const { data: wc } = await admin.from('webhook_config').select('secret').eq('chave', 'iris_curiosos').maybeSingle();
  if (!wc?.secret || !igual(seg, wc.secret as string)) return json({ error: 'unauthorized' }, 401);
  const body = await req.json().catch(() => ({})) as { dry_run?: boolean; limite?: number; teste_n?: number };
  const t0 = Date.now();
  // TESTE: manda os áudios do toque n para os números de teste da config, pelo 1º número de empréstimo conectado (não grava nada)
  if (body.teste_n) {
    const pecas = AUDIOS[Number(body.teste_n)];
    const { data: cfg } = await admin.from('iris_curiosos_config').select('numeros_teste, canais').limit(1).maybeSingle();
    const { data: k } = await admin.from('canais').select('instancia_externa').in('id', (cfg?.canais ?? []) as string[]).eq('status_integracao', 'conectado').limit(1).maybeSingle();
    if (!pecas || !k?.instancia_externa || !(cfg?.numeros_teste ?? []).length) return json({ error: 'teste sem áudio, número ou canal' }, 400);
    const res = [];
    for (const tel of cfg!.numeros_teste as string[]) {
      for (const a of pecas) {
        const bytes = await baixar(admin, a.path);
        if (!bytes) return json({ error: 'sem_audio ' + a.path }, 500);
        const r = await enviar(k.instancia_externa as string, tel, bytes);
        res.push({ path: a.path, status: r.status, erro: r.erro });
        await dormir(PAUSA_PECA_MS);
      }
    }
    return json({ ok: true, teste: true, res });
  }
  const { data: devidos, error } = await admin.rpc('iris_curiosos_devidos', { p_limite: Math.min(Math.max(Number(body.limite) || POR_RODADA, 1), 20) });
  if (error) return json({ error: 'devidos: ' + error.message }, 500);
  const lista = (devidos ?? []) as Devido[];
  if (body.dry_run) return json({ ok: true, dry_run: true, devidos: lista.map((d) => ({ conversa_id: d.conversa_id, n: d.n })) });
  if (!EVO || !EVO_KEY) return json({ error: 'Evolution não configurada' }, 503);

  const cache = new Map<string, Uint8Array>();
  const pegar = async (path: string) => { let b = cache.get(path); if (!b) { b = await baixar(admin, path) ?? undefined; if (b) cache.set(path, b); } return b ?? null; };
  const saida: Record<string, unknown>[] = [];
  for (let i = 0; i < lista.length; i++) {
    if (Date.now() - t0 > ORCAMENTO_MS) break;
    if (i > 0) await dormir(PAUSA_MS);
    const d = lista[i]; const pecas = AUDIOS[d.n];
    if (!pecas?.length || !d.instancia || !d.telefone) { saida.push({ conversa_id: d.conversa_id, n: d.n, res: 'pulado' }); continue; }
    // 0) todos os áudios do toque na mão ANTES de reservar (nunca manda meio toque por falta de arquivo)
    const bytesPecas: Uint8Array[] = [];
    for (const a of pecas) { const b = await pegar(a.path); if (b) bytesPecas.push(b); }
    if (bytesPecas.length !== pecas.length) { saida.push({ conversa_id: d.conversa_id, n: d.n, res: 'sem_audio' }); continue; }
    // 1) reserva (único conversa+n): uma 2ª rodada nunca manda o mesmo toque
    const { data: res, error: eRes } = await admin.from('iris_curiosos_toques')
      .insert({ organizacao_id: d.organizacao_id, conversa_id: d.conversa_id, canal_id: d.canal_id, n: d.n, status: 'enviando' }).select('id').single();
    if (eRes) { saida.push({ conversa_id: d.conversa_id, n: d.n, res: 'ja_reservado' }); continue; }
    const fechar = (campos: Record<string, unknown>) => admin.from('iris_curiosos_toques').update(campos).eq('id', res.id);
    // 2) os áudios, um depois do outro
    let primeiroId: string | null = null; let primeiraMsg: string | null = null; let falha: { status: string; erro: string } | null = null;
    for (let p = 0; p < pecas.length; p++) {
      if (p > 0) await dormir(PAUSA_PECA_MS);
      const a = pecas[p]; const bytes = bytesPecas[p];
      const r = await enviar(d.instancia, d.telefone, bytes);
      if (r.erro) {
        const certo = r.status >= 400 && r.status < 500;   // recusa clara: não saiu
        // se o 1º já saiu, o toque conta como enviado (nunca reenvia), mas fica o erro anotado
        falha = { status: p === 0 ? (certo ? 'falhou' : 'incerto') : 'enviado', erro: `peça ${p + 1}: ${r.erro}` };
        break;
      }
      // 3) a mensagem como do ROBÔ (se o eco do webhook chegou antes como 'telefone', ela vira do robô)
      const sufixo = pecas.length > 1 ? String.fromCharCode(97 + p) : '';
      const meta = {
        fluxo: 'emprestimo', etapa: 'aguardando_sim_nao', anexo_path: a.path, mime: 'audio/ogg', nome: `iris-curioso-${d.n}${sufixo}.ogg`,
        tamanho: bytes.length, ptt: true, seconds: a.segundos,
        iris: { tipo: 'curioso', n: d.n, peca: p + 1, etapa: 'robo_curiosos', transcricao: a.transcricao, aprovado: true },
      };
      let msgId: string | null = null;
      const { data: m, error: eM } = await admin.from('mensagens').insert({
        organizacao_id: d.organizacao_id, conversa_id: d.conversa_id, direcao: 'saida', tipo: 'audio', conteudo: null,
        autor_id: null, origem: 'bot', status: 'enviada', id_externo: r.id, metadados: meta,
      }).select('id').maybeSingle();
      if (!eM) msgId = (m?.id as string) ?? null;
      else if (String(eM.code ?? '') === '23505') {
        const { data: up } = await admin.from('mensagens').update({ origem: 'bot', status: 'enviada', metadados: meta })
          .eq('id_externo', r.id).eq('conversa_id', d.conversa_id).is('autor_id', null).select('id').maybeSingle();
        msgId = (up?.id as string) ?? null;
      }
      if (p === 0) { primeiroId = r.id; primeiraMsg = msgId; }
    }
    if (falha && falha.status !== 'enviado') { await fechar({ status: falha.status, erro: falha.erro }); saida.push({ conversa_id: d.conversa_id, n: d.n, res: falha.status }); continue; }
    await fechar({ status: 'enviado', id_externo: primeiroId, mensagem_id: primeiraMsg, enviado_em: new Date().toISOString(), erro: falha?.erro ?? null });
    saida.push({ conversa_id: d.conversa_id, n: d.n, res: falha ? 'enviado_parcial' : 'enviado' });
  }
  return json({ ok: true, devidos: lista.length, resultado: saida });
});

// deno-lint-ignore no-explicit-any
async function baixar(admin: any, path: string): Promise<Uint8Array | null> {
  const { data: blob, error } = await admin.storage.from(BUCKET).download(path);
  if (error || !blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

async function enviar(inst: string, tel: string, bytes: Uint8Array): Promise<{ id: string | null; erro: string | null; status: number }> {
  let id: string | null = null; let erro: string | null = null; let status = 0;
  try {
    const r = await fetch(`${EVO}/message/sendWhatsAppAudio/${encodeURIComponent(inst)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: EVO_KEY },
      body: JSON.stringify({ number: tel, audio: b64(bytes), encoding: true }), signal: AbortSignal.timeout(45_000),
    });
    status = r.status; const t = await r.text();
    if (!r.ok) erro = `evolution ${r.status}: ${t.slice(0, 200)}`;
    else { try { id = (JSON.parse(t)?.key?.id as string) ?? null; } catch { /* sem json */ } if (!id) erro = 'sem_id_retorno'; }
  } catch (e) { erro = 'sem_resposta: ' + String((e as Error)?.message ?? e).slice(0, 160); }
  return { id, erro, status };
}
