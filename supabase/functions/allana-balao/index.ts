// allana-balao — as PERGUNTAS da equipe no ícone da Allana (16/12, parte 2). Só leitura.
//   POST {org, mensagem, tela?}  → {texto, botoes, restam}     POST {org, acao: 'nova'} → {ok}
//   POST {org, acao: 'falar_aviso', id, auto?}  → {url} | {ja_falado} | {sem_voz}   (a voz dela ao passar um cliente)
// Quem pensa é a Allana (POST /integracao/assistente, cobrado do saldo dela); quem consulta os dados e decide o que a pessoa
// pode ver é ESTE servidor, pelas RPCs assistente_* com o usuário logado. O modelo nunca escolhe quem é a pessoa.
// Desligada por padrão: allana_ponte_config.perguntas_ativas (ou a pessoa em perguntas_liberados).
// Teste sem senha: x-ponte-segredo + {ator}. Publicar com --no-verify-jwt (a conferência do login é aqui dentro).
import { adminClient, getUser } from '../assistente/client.ts';
import { corsHeaders, json } from '../assistente/cors.ts';
import { type Contexto, ehUuid, executarFerramenta, higienizarResultado } from '../assistente/logica.ts';
import { type Any, MAX_PERGUNTA, MAX_RODADAS, SESSAO_MIN, botoes, cortarHistorico, falaDoAviso, ferramentasDe, historicoInteiro, NOMES_ACOES, regras } from './logica.ts';

const ALLANA_URL = (Deno.env.get('ALLANA_URL') ?? '').replace(/\/+$/, '');
const ALLANA_CHAVE = Deno.env.get('ALLANA_CHAVE') ?? '';
const db = adminClient();
const enc = new TextEncoder();
const igual = (a: string, b: string) => {
  const x = enc.encode(a), y = enc.encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
};
const rpc = async (nome: string, params: Record<string, unknown>) => {
  const { data, error } = await db.rpc(nome, params);
  if (error) throw error;
  return data as unknown;
};

async function quem(req: Request, b: Any): Promise<string | null> {
  const seg = req.headers.get('x-ponte-segredo');
  if (seg) {
    const { data } = await db.from('webhook_config').select('secret').eq('chave', 'allana_ponte').maybeSingle();
    return data?.secret && igual(seg, String(data.secret)) && ehUuid(b?.ator) ? b.ator : null;
  }
  return (await getUser(req))?.id ?? null;
}

/** A voz do aviso. `auto`: só a primeira aba que pedir toca. O áudio gerado fica guardado ("Ouvir" não gasta de novo). */
async function falarAviso(org: string, ator: string, nome: string, id: string, auto: boolean): Promise<Any> {
  if (!ehUuid(id)) return { sem_voz: 'pedido' };
  const { data: a } = await db.from('allana_avisos').select('id, tipo, resumo, fala, audio_url, audio_de, falado_em, conversas!inner(atendente_id, contatos(nome))')
    .eq('id', id).eq('organizacao_id', org).maybeSingle() as { data: Any };
  if (!a || a.conversas?.atendente_id !== ator) return { sem_voz: 'nao_e_seu' };
  const { data: cfg } = await db.from('allana_ponte_config').select('avisos_voz, avisos_voz_limite_dia, saldo, perguntas_saldo_min').eq('id', 1).maybeSingle();
  if (!cfg?.avisos_voz) return { sem_voz: 'desligada' };
  if (auto) {
    const { data: meu } = await db.from('allana_avisos').update({ falado_em: new Date().toISOString() }).eq('id', id).is('falado_em', null).select('id');
    if (!meu?.length) return { ja_falado: true };
  }
  if (a.audio_url && a.audio_de === ator) return { url: a.audio_url };
  // saldo no fim: o que resta é para atender os clientes (o aviso escrito continua)
  if (cfg.saldo != null && Number(cfg.saldo) < Number(cfg.perguntas_saldo_min)) return { sem_voz: 'saldo' };
  const { count } = await db.from('allana_avisos').select('id', { count: 'exact', head: true }).not('audio_url', 'is', null).gte('criado_em', new Date(Date.now() - 86_400_000).toISOString());
  if ((count ?? 0) >= cfg.avisos_voz_limite_dia) return { sem_voz: 'limite' };
  const r = await fetch(`${ALLANA_URL}/voz`, {
    method: 'POST', headers: { authorization: `Bearer ${ALLANA_CHAVE}`, 'content-type': 'application/json' },
    body: JSON.stringify({ texto: a.fala || falaDoAviso({ atendente: nome, cliente: a.conversas?.contatos?.nome ?? '', tipo: a.tipo, resumo: a.resumo }) }), signal: AbortSignal.timeout(45_000),
  }).catch(() => null);
  const d: Any = await r?.json().catch(() => null);
  if (!d?.url) { console.error('allana-balao voz', r?.status, String(d?.erro ?? d?.motivo ?? '').slice(0, 120)); return { sem_voz: 'falhou' }; }
  await db.from('allana_avisos').update({ audio_url: d.url, audio_de: ator }).eq('id', id);
  return { url: d.url };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ erro: 'metodo' }, 405);
  const t0 = Date.now();
  try {
    const b: Any = await req.json().catch(() => ({}));
    const ator = await quem(req, b);
    if (!ator) return json({ erro: 'Sua sessão expirou. Entre de novo.' }, 401);
    const org = b?.org;
    if (!ehUuid(org)) return json({ erro: 'Pedido inválido.' }, 400);
    let ctx: Contexto;
    try { ctx = await rpc('assistente_contexto', { p_org: org, p_ator: ator }) as Contexto; } catch { return json({ erro: 'Sem acesso.' }, 403); }

    if (b.acao === 'nova') {
      await db.from('allana_balao_sessoes').delete().eq('usuario_id', ator);
      return json({ ok: true });
    }
    if (b.acao === 'falar_aviso') return json(await falarAviso(org, ator, ctx.ator.nome, String(b.id ?? ''), b.auto === true));
    const { data: cfg } = await db.from('allana_ponte_config').select('perguntas_ativas, perguntas_liberados, perguntas_limite_dia, perguntas_saldo_min, saldo, acoes_liberados').eq('id', 1).maybeSingle();
    if (!cfg || !(cfg.perguntas_ativas || (cfg.perguntas_liberados ?? []).includes(ator))) return json({ erro: 'As perguntas ainda não estão ligadas.' }, 403);
    const pergunta = String(b.mensagem ?? '').trim().slice(0, MAX_PERGUNTA);
    if (!pergunta) return json({ erro: 'Escreva a pergunta.' }, 400);
    // o saldo é o mesmo que atende os clientes: perto do fim, fica só para eles
    if (cfg.saldo != null && Number(cfg.saldo) < Number(cfg.perguntas_saldo_min)) {
      return json({ texto: 'O saldo está no fim e eu estou guardando o que resta para atender os clientes. Assim que recarregar, volto a responder aqui.', botoes: [] });
    }
    const usadas = await rpc('assistente_registrar_uso', { p_org: org, p_usuario: ator, p_limite: cfg.perguntas_limite_dia }) as number;
    if (usadas === -1) return json({ texto: `Você já fez as ${cfg.perguntas_limite_dia} perguntas de hoje. Amanhã eu respondo de novo.`, botoes: [], restam: 0 });

    const { data: s } = await db.from('allana_balao_sessoes').select('historico, atualizado_em').eq('usuario_id', ator).maybeSingle();
    const recente = s && Date.now() - Date.parse(s.atualizado_em) < SESSAO_MIN * 60_000 && historicoInteiro(s.historico ?? []);
    let historico: Any[] = recente ? cortarHistorico(s!.historico) : [];

    // (22/12) ações (por enquanto: avisar quando o cliente responder) só para quem o dono liberou
    const acoes = (cfg.acoes_liberados ?? []).includes(ator);
    const pedido = {
      sistema: 'Atenvo', tela: String(b.tela ?? '').slice(0, 120), instrucoes: regras(ctx, acoes), ferramentas: ferramentasDe(ctx.ator.admin, acoes),
      ...(b.voz === true ? { voz: true } : {}),
      usuario: { nome: ctx.ator.nome, papel: ctx.ator.admin ? 'administrador' : 'atendente' },
    };
    // (22/12) respostas preparadas pela Allana: a tela mostra o cartão e só envia no toque da pessoa (pelo envio normal da tela)
    const confirmar: { conversa_id: string; cliente: string; mensagem: string }[] = [];
    const consultar = async (nome: string, args: Any): Promise<{ resultado: unknown; erro?: string }> => {
      try {
        if (nome === 'meu_dia') return { resultado: higienizarResultado(await rpc('allana_dia_para', { p_org: org, p_ator: ator })) };
        if (NOMES_ACOES.includes(nome)) {
          if (!acoes) return { resultado: { erro: 'isso ainda não está liberado para esta pessoa' } };
          if (nome === 'avisos_combinados') return { resultado: await rpc('allana_vigiar_listar', { p_org: org, p_ator: ator }) };
          if (nome === 'responder_cliente') {
            if (!ehUuid(args?.conversa_id)) return { resultado: { erro: 'use o conversa_id de buscar_cliente' } };
            const msg = String(args?.mensagem ?? '').trim().slice(0, 600);
            if (!msg) return { resultado: { erro: 'escreva a mensagem' } };
            const { data: cv } = await db.from('conversas').select('id, organizacao_id, contatos(nome)').eq('id', args.conversa_id).maybeSingle();
            if (!cv || cv.organizacao_id !== org) return { resultado: { erro: 'conversa não encontrada' } };
            const cliente = String((cv as Any).contatos?.nome ?? '').trim() || 'Cliente';
            confirmar.splice(0, confirmar.length, ...confirmar.filter((x) => x.conversa_id !== cv.id), { conversa_id: cv.id, cliente, mensagem: msg });
            return { resultado: { preparada: true, cliente, aviso: 'ainda NÃO foi enviada: a pessoa confere o cartão e toca em Enviar' } };
          }
          if (!ehUuid(args?.conversa_id)) return { resultado: { erro: 'use o conversa_id de buscar_cliente' } };
          return { resultado: await rpc(nome === 'avisar_quando_responder' ? 'allana_vigiar_criar' : 'allana_vigiar_cancelar', { p_org: org, p_ator: ator, p_conversa: args.conversa_id }) };
        }
        if (nome === 'ler_conversa') {
          if (!ehUuid(args?.conversa_id)) return { resultado: { erro: 'use o conversa_id de buscar_cliente' } };
          const c = await rpc('assistente_conversa', { p_org: org, p_ator: ator, p_conversa: args.conversa_id }) as Any;
          return { resultado: c?.erro ? c : { conversa_id: args.conversa_id, ...c } };
        }
        return await executarFerramenta(nome, args, ctx, org, rpc);
      } catch (e) {
        console.error('allana-balao consulta', nome, String((e as Error)?.message ?? e).slice(0, 200));
        return { resultado: { erro: 'a consulta falhou' }, erro: 'falha_consulta' };
      }
    };

    const vistos: unknown[] = [];
    const registros: Any[] = [];
    let texto = '';
    let falha: string | null = null;
    let corpo: Any = { mensagem: pergunta };
    for (let volta = 0; volta <= MAX_RODADAS; volta++) {
      const r = await fetch(`${ALLANA_URL}/assistente`, {
        method: 'POST', headers: { authorization: `Bearer ${ALLANA_CHAVE}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ...pedido, historico, ...corpo }), signal: AbortSignal.timeout(90_000),
      });
      const d: Any = await r.json().catch(() => ({}));
      if (!r.ok) { falha = String(d?.estado ?? d?.motivo ?? d?.erro ?? `http ${r.status}`).slice(0, 200); texto = d?.estado === 'sem-saldo' ? 'O saldo da Allana acabou. Avise o administrador para recarregar.' : 'Não consegui pensar agora. Tente de novo em instantes.'; break; }
      historico = d.historico ?? [];
      texto = d.texto || texto;
      const chamadas: Any[] = d.chamadas ?? [];
      if (!chamadas.length) break;
      if (volta === MAX_RODADAS) { falha = 'muitas_consultas'; texto = texto || 'Essa pergunta precisou de consultas demais. Tente perguntar uma parte de cada vez.'; break; }
      const resultados = await Promise.all(chamadas.slice(0, 6).map(async (c) => {
        const t1 = Date.now();
        const x = await consultar(String(c.nome), c.args ?? {});
        vistos.push(x.resultado);
        registros.push({ nome: c.nome, ms: Date.now() - t1, ...(x.erro ? { erro: x.erro } : {}) });
        return { id: c.id, resultado: x.resultado };
      }));
      for (const c of chamadas.slice(6)) resultados.push({ id: c.id, resultado: { erro: 'consultas demais de uma vez' } });
      corpo = { resultados };
    }

    if (falha) await db.from('allana_balao_sessoes').delete().eq('usuario_id', ator);
    else {
      const { error } = await db.from('allana_balao_sessoes').upsert({ usuario_id: ator, organizacao_id: org, historico: cortarHistorico(historico), atualizado_em: new Date().toISOString() });
      if (error) console.error('allana-balao sessao', error.message);
    }
    await db.from('assistente_log').insert({ organizacao_id: org, usuario_id: ator, pergunta, resposta: texto, ferramentas: registros, erro: falha, ms: Date.now() - t0 });
    return json({ texto: texto || (confirmar.length ? 'Confira a mensagem e toque em Enviar.' : 'Não achei nada sobre isso.'), botoes: botoes(vistos, texto), restam: Math.max(0, cfg.perguntas_limite_dia - usadas), ...(confirmar.length ? { confirmar } : {}) });
  } catch (e) {
    console.error('allana-balao', String((e as Error)?.message ?? e).slice(0, 300));
    return json({ erro: 'Não consegui pensar agora. Tente de novo em instantes.' }, 500);
  }
});
