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
const ORCAMENTO_MS = 110_000;     // não começa envio novo depois disto

/** Os 4 áudios (gerados com a voz da Iris e guardados em script-midia). A transcrição aparece no atendimento. */
export const AUDIOS: Record<number, { path: string; segundos: number; transcricao: string }> = {
  1: { path: 'de300000-0000-4000-8000-000000000001/wa-midia/iris-curioso-1.ogg', segundos: 18.5,
    transcricao: 'Oi, aqui é a Iris, da CAF! Deixa eu adivinhar: você já tentou empréstimo em outras financeiras e todas disseram que você não tem margem, né? Pois é, isso acontece com a maioria. Mas aqui é diferente: mesmo sem margem, a gente consegue liberar um dinheiro pra você pela portabilidade. Me manda o seu nome completo que eu vejo agora!' },
  2: { path: 'de300000-0000-4000-8000-000000000001/wa-midia/iris-curioso-2.ogg', segundos: 16.5,
    transcricao: 'Oi de novo, é a Iris! Olha, quando a financeira diz que não tem margem, ela tá falando de empréstimo novo. A portabilidade é outra coisa: a gente leva os seus consignados pra um banco melhor e libera um valor pra você, sem parcela nova e sem juros altos. Você continua pagando igual. Me manda o seu nome completo, tá?' },
  3: { path: 'de300000-0000-4000-8000-000000000001/wa-midia/iris-curioso-3.ogg', segundos: 17.1,
    transcricao: 'Bom dia, aqui é a Iris! Sabe aquele não que você ouviu nas outras financeiras? Muita gente que ouviu esse mesmo não já recebeu dinheiro com a gente pela portabilidade. E não prejudica a sua vida financeira, porque não cria parcela nova. Me responde com o seu nome completo que eu faço a sua análise na hora.' },
  4: { path: 'de300000-0000-4000-8000-000000000001/wa-midia/iris-curioso-4.ogg', segundos: 15,
    transcricao: 'Oi, é a Iris! Essa é a última vez que eu te chamo, tá? Eu não queria que você desistisse por causa do não das outras financeiras. Mesmo sem margem, a portabilidade pode liberar um dinheiro pra você. Se quiser, é só me mandar um oi, que eu faço a sua análise na mesma hora.' },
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
  // TESTE: manda o áudio n para os números de teste da config, pelo 1º número de empréstimo conectado (não grava nada)
  if (body.teste_n) {
    const a = AUDIOS[Number(body.teste_n)];
    const { data: cfg } = await admin.from('iris_curiosos_config').select('numeros_teste, canais').limit(1).maybeSingle();
    const { data: k } = await admin.from('canais').select('instancia_externa').in('id', (cfg?.canais ?? []) as string[]).eq('status_integracao', 'conectado').limit(1).maybeSingle();
    if (!a || !k?.instancia_externa || !(cfg?.numeros_teste ?? []).length) return json({ error: 'teste sem áudio, número ou canal' }, 400);
    const { data: blob } = await admin.storage.from(BUCKET).download(a.path);
    if (!blob) return json({ error: 'sem_audio' }, 500);
    const audio = b64(new Uint8Array(await blob.arrayBuffer()));
    const res = [];
    for (const tel of cfg!.numeros_teste as string[]) {
      const r = await fetch(`${EVO}/message/sendWhatsAppAudio/${encodeURIComponent(k.instancia_externa as string)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: EVO_KEY }, body: JSON.stringify({ number: tel, audio, encoding: true }),
      });
      res.push({ status: r.status });
    }
    return json({ ok: true, teste: true, res });
  }
  const { data: devidos, error } = await admin.rpc('iris_curiosos_devidos', { p_limite: Math.min(Math.max(Number(body.limite) || POR_RODADA, 1), 20) });
  if (error) return json({ error: 'devidos: ' + error.message }, 500);
  const lista = (devidos ?? []) as Devido[];
  if (body.dry_run) return json({ ok: true, dry_run: true, devidos: lista.map((d) => ({ conversa_id: d.conversa_id, n: d.n })) });
  if (!EVO || !EVO_KEY) return json({ error: 'Evolution não configurada' }, 503);

  const audios = new Map<number, Uint8Array>();
  const saida: Record<string, unknown>[] = [];
  for (let i = 0; i < lista.length; i++) {
    if (Date.now() - t0 > ORCAMENTO_MS) break;
    if (i > 0) await dormir(PAUSA_MS);
    const d = lista[i]; const a = AUDIOS[d.n];
    if (!a || !d.instancia || !d.telefone) { saida.push({ conversa_id: d.conversa_id, n: d.n, res: 'pulado' }); continue; }
    // 1) reserva (único conversa+n): uma 2ª rodada nunca manda o mesmo áudio
    const { data: res, error: eRes } = await admin.from('iris_curiosos_toques')
      .insert({ organizacao_id: d.organizacao_id, conversa_id: d.conversa_id, canal_id: d.canal_id, n: d.n, status: 'enviando' }).select('id').single();
    if (eRes) { saida.push({ conversa_id: d.conversa_id, n: d.n, res: 'ja_reservado' }); continue; }
    const fechar = (campos: Record<string, unknown>) => admin.from('iris_curiosos_toques').update(campos).eq('id', res.id);
    // 2) o áudio
    let bytes = audios.get(d.n);
    if (!bytes) {
      const { data: blob, error: eDl } = await admin.storage.from(BUCKET).download(a.path);
      if (eDl || !blob) { await admin.from('iris_curiosos_toques').delete().eq('id', res.id); saida.push({ n: d.n, res: 'sem_audio' }); continue; }
      bytes = new Uint8Array(await blob.arrayBuffer()); audios.set(d.n, bytes);
    }
    // 3) o envio
    let idExterno: string | null = null; let erro: string | null = null; let status = 0;
    try {
      const r = await fetch(`${EVO}/message/sendWhatsAppAudio/${encodeURIComponent(d.instancia)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: EVO_KEY },
        body: JSON.stringify({ number: d.telefone, audio: b64(bytes), encoding: true }), signal: AbortSignal.timeout(45_000),
      });
      status = r.status; const t = await r.text();
      if (!r.ok) erro = `evolution ${r.status}: ${t.slice(0, 200)}`;
      else { try { idExterno = (JSON.parse(t)?.key?.id as string) ?? null; } catch { /* sem json */ } if (!idExterno) erro = 'sem_id_retorno'; }
    } catch (e) { erro = 'sem_resposta: ' + String((e as Error)?.message ?? e).slice(0, 160); }
    if (erro) {
      const certo = status >= 400 && status < 500;   // recusa clara: não saiu
      await fechar({ status: certo ? 'falhou' : 'incerto', erro });
      saida.push({ conversa_id: d.conversa_id, n: d.n, res: certo ? 'falhou' : 'incerto' });
      continue;
    }
    // 4) a mensagem como do ROBÔ (se o eco do webhook chegou antes como 'telefone', ela vira do robô)
    const meta = {
      fluxo: 'emprestimo', etapa: 'aguardando_sim_nao', anexo_path: a.path, mime: 'audio/ogg', nome: `iris-curioso-${d.n}.ogg`,
      tamanho: bytes.length, ptt: true, seconds: a.segundos,
      iris: { tipo: 'curioso', n: d.n, etapa: 'robo_curiosos', transcricao: a.transcricao, aprovado: true },
    };
    let msgId: string | null = null;
    const { data: m, error: eM } = await admin.from('mensagens').insert({
      organizacao_id: d.organizacao_id, conversa_id: d.conversa_id, direcao: 'saida', tipo: 'audio', conteudo: null,
      autor_id: null, origem: 'bot', status: 'enviada', id_externo: idExterno, metadados: meta,
    }).select('id').maybeSingle();
    if (!eM) msgId = (m?.id as string) ?? null;
    else if (String(eM.code ?? '') === '23505') {
      const { data: up } = await admin.from('mensagens').update({ origem: 'bot', status: 'enviada', metadados: meta })
        .eq('id_externo', idExterno).eq('conversa_id', d.conversa_id).is('autor_id', null).select('id').maybeSingle();
      msgId = (up?.id as string) ?? null;
    }
    await fechar({ status: 'enviado', id_externo: idExterno, mensagem_id: msgId, enviado_em: new Date().toISOString() });
    saida.push({ conversa_id: d.conversa_id, n: d.n, res: 'enviado' });
  }
  return json({ ok: true, devidos: lista.length, resultado: saida });
});
