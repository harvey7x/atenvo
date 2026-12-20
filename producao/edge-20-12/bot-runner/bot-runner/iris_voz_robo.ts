// iris_voz_robo.ts — a EXPLICAÇÃO EM ÁUDIO COM O NOME da pessoa (abertura B do JUROS, dono 14/11).
//
// Depois que a pessoa manda o nome, a Iris manda UMA nota de voz gerada na hora (iris-voz, a mesma voz de sempre):
// "Oi, dona Maria, tudo bem? Muito prazer, me chamo Iris… 30% de honorários do advogado." e, logo depois, a pergunta de interesse em texto.
//   - O modelo do texto tem {tratamento} (dona/seu pela lista de nomes do IBGE; sem certeza = sem tratamento) e {primeiro_nome}.
//   - Se a voz falhar de vez (geração, crédito, arquivo), sai o MESMO texto escrito, em balões curtos: ninguém fica sem a explicação.
//   - Falha INCERTA do envio (TIMEOUT sem eco) NUNCA reenvia nem manda o texto por cima: a marca envio_incerto adota o eco depois.
//   - metadados.iris {tipo:'explicacao', texto_id:'T87'/'T88', explicou:true} — as chaves que o ia-sdr lê (no ajuste da sessão do juros) para saber que a
//     explicação (T88 = os 30%) já foi dada; e iris_voz_dinamica:true no topo, para o transcript do modelo trazer a fala inteira.
import { generoDoNome, tratamentoDe } from '../iris-abertura/logica.ts';
import { primeiroNomeSeguro } from './fluxo_video.ts';
import { ehOgg, paraBase64, AUDIO_MAX_BYTES, copiaParaInbox, gravarMensagem } from './iris_robo.ts';
import { adotarEco, ehEnvioIncerto, type EnvioIncerto } from './envio_incerto.ts';

// deno-lint-ignore no-explicit-any
type Admin = any;

/** O texto FINAL da explicação para esta pessoa. Sem nome aproveitável: "Oi, tudo bem?" (nunca "Oi, , tudo bem?"). */
export function resolverModeloVoz(modelo: string, nomeCompleto: string): string {
  const pn = primeiroNomeSeguro(nomeCompleto);
  const g = pn ? generoDoNome(pn) : null;
  const trat = g ? tratamentoDe(g).tratamento : '';
  return modelo
    .replace(/\{tratamento\}/g, () => trat)
    .replace(/\{primeiro_nome\}/g, () => pn)
    .replace(/\{[a-z_]+\}/g, '')   // qualquer {x} que sobrou (ex.: {saudacao}) nunca é falado nem escrito
    .replace(/\s+,/g, ',').replace(/,(\s*,)+/g, ',').replace(/[ \t]{2,}/g, ' ').trim();
}

/** O mesmo texto em balões curtos (por frase, até ~230 caracteres): o fallback quando a voz não sai. */
export function baloesDoTexto(texto: string, max = 230): string[] {
  // frase maior que o limite é cortada na vírgula (balão curto no celular); o texto, juntado, é o mesmo
  const frases: string[] = [];
  for (const f of texto.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean)) {
    if (f.length <= max) { frases.push(f); continue; }
    let parte = '';
    for (const pedaco of f.split(/(?<=,)\s+/)) {
      if (parte && (parte + ' ' + pedaco).length > max) { frases.push(parte); parte = pedaco; } else parte = parte ? parte + ' ' + pedaco : pedaco;
    }
    if (parte) frases.push(parte);
  }
  const baloes: string[] = [];
  let atual = '';
  for (const f of frases) {
    if (atual && (atual + ' ' + f).length > max) { baloes.push(atual); atual = f; } else atual = atual ? atual + ' ' + f : f;
  }
  if (atual) baloes.push(atual);
  return baloes;
}

export type VozGerada = { ok: true; bytes: Uint8Array; duracaoS: number } | { ok: false; erro: string };

/** Gera a nota de voz (OGG/Opus) pelo iris-voz. Nunca lança. Uma nova tentativa só se a primeira falhar por motivo que não é crédito. */
export async function gerarVoz(texto: string, o: { timeoutMs?: number; tentativas?: number; deadline?: number } = {}): Promise<VozGerada> {
  if (texto.length > 600) return { ok: false, erro: 'texto_maior_que_600' };   // o iris-voz só fala até 600 caracteres
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const chave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!url || !chave) return { ok: false, erro: 'sem_credencial_voz' };
  const tentativas = Math.max(1, o.tentativas ?? 2);
  let ultimo = 'voz_indisponivel';
  for (let t = 0; t < tentativas; t++) {
    // orçamento de tempo: sem tempo para outra tentativa (ou com o prazo estourado) cai no texto
    const resta = o.deadline != null ? o.deadline - Date.now() : Infinity;
    if (resta < (t === 0 ? 8_000 : 20_000)) { ultimo = 'sem_tempo'; break; }
    try {
      const r = await fetch(`${url}/functions/v1/iris-voz`, {
        method: 'POST', headers: { apikey: chave, Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ texto }), signal: AbortSignal.timeout(Math.min(o.timeoutMs ?? 30_000, Number.isFinite(resta) ? Math.max(5_000, resta) : 30_000)),
      });
      const j = await r.json().catch(() => null) as { ok?: boolean; b64?: string; duracao_s?: number; erro?: string } | null;
      if (j?.ok && typeof j.b64 === 'string' && j.b64) {
        const bytes = Uint8Array.from(atob(j.b64), (c) => c.charCodeAt(0));
        if (!ehOgg(bytes) || bytes.length > AUDIO_MAX_BYTES) { ultimo = 'audio_invalido'; continue; }
        return { ok: true, bytes, duracaoS: Number(j.duracao_s) > 0 ? Number(j.duracao_s) : Math.max(10, Math.round(texto.length / 14)) };
      }
      ultimo = String(j?.erro ?? `http_${r.status}`).slice(0, 80);
      if (j?.erro === 'sem_credito') return { ok: false, erro: 'sem_credito' };
    } catch (e) {
      ultimo = String((e as Error)?.message ?? 'falha_voz').slice(0, 80);
    }
  }
  return { ok: false, erro: ultimo };
}

export interface VozPreparada {
  texto: string;
  /** esta parte (texto_id) já está na conversa: não gera nem envia de novo */
  jaEnviado: boolean;
  /** a geração JÁ em andamento (null = sem voz: a chave voz:false do teste ou texto longo demais) */
  voz: Promise<VozGerada> | null;
}

/** Prepara UMA parte: confere se ela já foi enviada (mensagens com metadados.iris.texto_id) e, se não, COMEÇA a gerar a voz já — o runner
 *  prepara as duas partes juntas, para as duas gerações andarem em paralelo. `deadline` = Date.now() + orçamento de voz. Nunca lança. */
export async function prepararVoz(c: {
  admin: Admin; conv: { id: string }; modelo: string; id: string; nome: string; deadline: number; semVoz?: boolean;
  gerar?: (texto: string, o?: { deadline?: number }) => Promise<VozGerada>;
}): Promise<VozPreparada> {
  const texto = resolverModeloVoz(c.modelo, c.nome);
  let jaEnviado = false;
  try {
    const { data } = await c.admin.from('mensagens').select('metadados').eq('conversa_id', c.conv.id).eq('direcao', 'saida')
      .order('criado_em', { ascending: false }).limit(60);
    jaEnviado = ((data ?? []) as Array<{ metadados?: { iris?: { texto_id?: string } } | null }>).some((m) => m.metadados?.iris?.texto_id === c.id);
  } catch { /* sem a leitura: segue (a guarda iris_explicacao_em ainda vale) */ }
  if (jaEnviado) return { texto, jaEnviado: true, voz: null };
  if (c.semVoz === true || texto.length > 600) return { texto, jaEnviado: false, voz: null };
  const gerar = c.gerar ?? ((t: string, o?: { deadline?: number }) => gerarVoz(t, o));
  return { texto, jaEnviado: false, voz: gerar(texto, { deadline: c.deadline }) };
}

export type EnvioVoz =
  | { res: 'audio'; idExterno: string; texto: string; segundos: number }
  | { res: 'texto'; texto: string; baloes: number; motivoVoz: string }
  | { res: 'incerto'; texto: string; alvo: EnvioIncerto; erro: string }
  | { res: 'falhou'; texto: string; erro: string };

/** Gera, envia e grava a explicação. Nunca lança. */
export async function enviarVozIris(c: {
  admin: Admin; conv: { id: string; organizacao_id: string };
  tx: {
    sendWhatsAppAudio(numero: string, audio: string, quoted?: unknown, mime?: string): Promise<{ key?: { id?: string } }>;
    sendText(numero: string, texto: string): Promise<{ key?: { id?: string } }>;
  };
  destino: string; modelo: string; id: string; nome: string; fluxoMeta: string; etapa: string;
  /** a parte já preparada (geração em andamento); sem ela, prepara aqui */
  preparada?: VozPreparada; deadline?: number; semVoz?: boolean;
  gerar?: (texto: string, o?: { deadline?: number }) => Promise<VozGerada>; esperaEcoMs?: number; pausaMs?: number;
}): Promise<EnvioVoz> {
  const prep = c.preparada ?? await prepararVoz({ admin: c.admin, conv: c.conv, modelo: c.modelo, id: c.id, nome: c.nome, deadline: c.deadline ?? Date.now() + 60_000, semVoz: c.semVoz, gerar: c.gerar });
  const texto = prep.texto;
  if (prep.jaEnviado) return { res: 'audio', idExterno: '', texto, segundos: 0 };   // já está na conversa (reexecução): nunca de novo
  const g: VozGerada = prep.voz ? await prep.voz.catch((): VozGerada => ({ ok: false, erro: 'falha_voz' })) : { ok: false, erro: c.semVoz ? 'voz_desligada' : 'texto_longo' };
  const metaBase = (extra: Record<string, unknown>) => ({
    fluxo: c.fluxoMeta, etapa: c.etapa,
    iris: { tipo: 'explicacao', etapa: 'robo_explicacao', texto_id: c.id, selo: 'seu', aprovado: true, transcricao: texto, explicou: true, ...extra },
  });
  if (g.ok) {
    const inicio = new Date().toISOString();
    const anexo = await copiaParaInbox(c.admin, c.conv.organizacao_id, `explicacao-${c.conv.id}-${Date.now()}.ogg`, g.bytes);
    const meta = {
      ...metaBase({ voz_dinamica: true }), iris_voz_dinamica: true, ...(anexo ? { anexo_path: anexo } : {}),
      mime: 'audio/ogg', nome: `iris-${c.id}.ogg`, tamanho: g.bytes.length, ptt: true, seconds: g.duracaoS,
    };
    try {
      const sent = await c.tx.sendWhatsAppAudio(c.destino, paraBase64(g.bytes), undefined, 'audio/ogg');
      const idExterno = sent?.key?.id ?? null;
      if (!idExterno) throw new Error('sem_id_retorno');
      await gravarMensagem(c.admin, c.conv as Parameters<typeof gravarMensagem>[1], idExterno, meta);
      return { res: 'audio', idExterno, texto, segundos: g.duracaoS };
    } catch (e) {
      const erro = String((e as Error)?.message ?? 'falha_envio').slice(0, 300);
      // pode ter saído (timeout / resposta sem id): NUNCA reenvia nem manda o texto por cima — o eco que aparecer é adotado
      if (ehEnvioIncerto(erro) || erro === 'sem_id_retorno') {
        const alvo: EnvioIncerto = { tipo: 'audio', conteudo: null, em: inicio, segundos: g.duracaoS, meta };
        const eco = await adotarEco(c.admin, c.conv.id, alvo, { esperarMs: c.esperaEcoMs ?? 8_000 });
        if (eco) return { res: 'audio', idExterno: eco.id_externo ?? '', texto, segundos: g.duracaoS };
        return { res: 'incerto', texto, alvo, erro };
      }
      // erro CERTO do transporte: nada saiu → cai no texto abaixo
    }
  }
  // FALLBACK: o mesmo texto, em balões curtos (voz indisponível: geração, crédito, arquivo ou envio com erro certo)
  const motivoVoz = g.ok ? 'envio_audio_falhou' : g.erro;
  const baloes = baloesDoTexto(texto);
  try {
    for (let i = 0; i < baloes.length; i++) {
      if (i > 0 && (c.pausaMs ?? 1500) > 0) await new Promise((r) => setTimeout(r, c.pausaMs ?? 1500));
      const sent = await c.tx.sendText(c.destino, baloes[i]);
      const idExterno = sent?.key?.id ?? null;
      if (!idExterno) throw new Error('sem_id_retorno');
      await c.admin.from('mensagens').insert({
        organizacao_id: c.conv.organizacao_id, conversa_id: c.conv.id, direcao: 'saida', tipo: 'texto', conteudo: baloes[i],
        autor_id: null, origem: 'bot', status: 'enviada', id_externo: idExterno, metadados: metaBase({ via: 'texto_fallback', balao: i + 1, motivo_voz: motivoVoz }),
      });
    }
    return { res: 'texto', texto, baloes: baloes.length, motivoVoz };
  } catch (e) {
    return { res: 'falhou', texto, erro: String((e as Error)?.message ?? 'falha_envio').slice(0, 300) };
  }
}
