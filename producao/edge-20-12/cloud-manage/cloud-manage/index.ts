// cloud-manage — painel da API OFICIAL (WhatsApp Cloud API). JWT + admin/supervisor.
//
// Por que NÃO é uma ação do evolution-manage: aquela função responde 503 logo na entrada quando
// EVOLUTION_API_URL/KEY não estão configuradas (index.ts:39). Pendurar a API oficial ali faria o
// painel do número oficial cair junto com a Evolution — exatamente o acoplamento que a conta
// oficial existe para evitar.
//
// AÇÕES
//   diagnostico     — o que falta no SERVIDOR para o canal oficial funcionar. Devolve BOOLEANOS,
//                     nunca valores: saber que META_WHATSAPP_TOKEN existe é útil; ver o token, não.
//   vincular        — cadastra o número oficial como canal (transporte='cloud_api').
//   verificar       — pergunta ao Graph quem é aquele phone_number_id e atualiza número/qualidade.
//   remover         — exclui o canal oficial (definitivo, como na decisão de 07/2026 para WhatsApp).
//   templates_sync  — importa os templates do WABA e o STATUS DE APROVAÇÃO real da Meta.
//
// INERTE ATÉ OS SECRETS EXISTIREM: sem META_WHATSAPP_TOKEN as ações que falam com o Graph
// devolvem um erro explicando o que falta — nenhuma delas inventa estado nem grava mentira.
import { corsHeaders, json } from './cors.ts';
import { adminClient, getUser, requireOrgAdmin } from './client.ts';
import { decidirSyncTemplate, type TemplateExistente } from './templates.ts';

const GRAPH_V = () => Deno.env.get('META_GRAPH_VERSION') || 'v21.0';
const TOKEN = () => Deno.env.get('META_WHATSAPP_TOKEN') ?? '';
const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');

const soDigitos = (v?: string | null) => (v ?? '').replace(/[^0-9]/g, '') || null;

// Número de ATENDIMENTO que recebe lead (555191781390 / phone_number_id abaixo). É INTOCÁVEL: a
// ação `registrar` recusa este phone_number_id para nunca re-registrar o número vivo. Blindagem
// EXPLÍCITA — além da checagem por dado (qualquer canal de atendimento) logo na ação.
const PNID_ATENDIMENTO = '1176570875544852';

async function graph(path: string, timeoutMs = 20000): Promise<{ ok: boolean; status: number; body: Record<string, any> }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`https://graph.facebook.com/${GRAPH_V()}/${path}`, {
      headers: { Authorization: `Bearer ${TOKEN()}` }, signal: ctrl.signal,
    });
    const txt = await res.text();
    let body: Record<string, any> = {};
    try { body = txt ? JSON.parse(txt) : {}; } catch { body = { raw: txt.slice(0, 300) }; }
    return { ok: res.ok, status: res.status, body };
  } catch (e) {
    return { ok: false, status: 0, body: { error: { message: (e as Error)?.message ?? 'network' } } };
  } finally { clearTimeout(t); }
}
function erroGraph(b: Record<string, any>, status: number): string {
  const e = b?.error ?? {};
  const partes = [e.message, e.error_user_msg, e.error_data?.details].filter(Boolean);
  return (partes.length ? partes.join(' — ') : `HTTP ${status}`).toString().slice(0, 300);
}
// POST no Graph (o `graph` acima é GET-only). Usado só pela ação `registrar`. O payload vai como
// JSON; o token vive só no header Authorization — nunca no corpo, nunca logado.
async function graphPost(path: string, payload: Record<string, unknown>, timeoutMs = 20000): Promise<{ ok: boolean; status: number; body: Record<string, any> }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`https://graph.facebook.com/${GRAPH_V()}/${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal: ctrl.signal,
    });
    const txt = await res.text();
    let body: Record<string, any> = {};
    try { body = txt ? JSON.parse(txt) : {}; } catch { body = { raw: txt.slice(0, 300) }; }
    return { ok: res.ok, status: res.status, body };
  } catch (e) {
    return { ok: false, status: 0, body: { error: { message: (e as Error)?.message ?? 'network' } } };
  } finally { clearTimeout(t); }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const user = await getUser(req);
    if (!user) return json({ error: 'Não autenticado.' }, 401);
    const body = await req.json().catch(() => ({}));
    const action: string = body.action ?? '';
    const orgId: string = body.organizacao_id ?? '';
    if (!orgId) return json({ error: 'organizacao_id é obrigatório.' }, 400);

    const admin = adminClient();
    const guard = await requireOrgAdmin(admin, user.id, orgId);
    if (!guard.ok) return json({ error: guard.reason }, 403);

    // ---------------------------------------------------------------- diagnostico
    // O checklist que o dono precisa ver ANTES de mexer no painel da Meta. Só booleanos.
    if (action === 'diagnostico') {
      const { data: canais } = await admin.from('canais')
        .select('id, nome_interno, numero_conectado, cloud_phone_number_id, cloud_waba_id, status_integracao, papel, disparo_padrao')
        .eq('organizacao_id', orgId).eq('transporte', 'cloud_api').neq('status_integracao', 'removido')
        .order('criado_em', { ascending: true });
      // resolvido pela MESMA função que o worker usa — painel e envio não podem discordar sobre
      // qual número dispara.
      const { data: canalDisparo } = await admin.rpc('wa_canal_disparo', { p_org: orgId });
      const { count: templatesAprovados } = await admin.from('wa_templates')
        .select('id', { count: 'exact', head: true })
        .eq('organizacao_id', orgId).eq('ativo', true).eq('status', 'aprovado');
      return json({
        ok: true,
        // URL que precisa ser colada no painel da Meta (Webhooks > Callback URL).
        webhook_url: `${SUPABASE_URL}/functions/v1/cloud-webhook`,
        graph_version: GRAPH_V(),
        secrets: {
          META_WHATSAPP_TOKEN: !!Deno.env.get('META_WHATSAPP_TOKEN'),
          META_WA_APP_SECRET: !!Deno.env.get('META_WA_APP_SECRET'),
          META_WA_VERIFY_TOKEN: !!Deno.env.get('META_WA_VERIFY_TOKEN'),
        },
        cloud_api_ativo: (Deno.env.get('CLOUD_API_ATIVO') ?? 'sim').toLowerCase() === 'sim',
        bot_dispatch: (Deno.env.get('CLOUD_BOT_DISPATCH') ?? 'nao').toLowerCase() === 'sim',
        canais: canais ?? [],
        canal_disparo_id: (canalDisparo as string | null) ?? null,
        templates_aprovados: templatesAprovados ?? 0,
      });
    }

    // ---------------------------------------------------------------- vincular
    if (action === 'vincular') {
      const alias = String(body.alias ?? '').trim().slice(0, 80);
      const phoneNumberId = soDigitos(body.phone_number_id);
      const wabaId = soDigitos(body.waba_id);
      const papel = ['atendimento', 'disparo', 'ambos'].includes(String(body.papel ?? ''))
        ? String(body.papel) : 'atendimento';
      if (!alias) return json({ error: 'Dê um nome interno para este número (ex.: OFICIAL).' }, 400);
      if (!phoneNumberId) return json({ error: 'Informe o Phone number ID (só números), que fica no painel da Meta.' }, 400);

      // mesmo número já cadastrado? (o unique index barraria, mas com erro feio)
      const { data: jaExiste } = await admin.from('canais').select('id, nome_interno')
        .eq('cloud_phone_number_id', phoneNumberId).neq('status_integracao', 'removido').maybeSingle();
      if (jaExiste) return json({ error: `Este número já está cadastrado como "${jaExiste.nome_interno}".` }, 409);

      // Limite de WhatsApp: o trigger checa_limite_canais é o backstop real, mas ele levanta
      // check_violation. Checar aqui é só para a mensagem sair legível.
      const { data: lim } = await admin.from('organizacao_limites').select('limite_whatsapps').eq('organizacao_id', orgId).maybeSingle();
      const { count: usados } = await admin.from('canais')
        .select('id', { count: 'exact', head: true }).eq('organizacao_id', orgId).eq('tipo', 'whatsapp').eq('ativo', true);
      if ((usados ?? 0) >= ((lim?.limite_whatsapps as number) ?? 0)) {
        return json({ error: 'Limite de WhatsApp atingido para esta organização. Libere um número ou contrate um adicional.' }, 409);
      }

      // Confirma no Graph ANTES de gravar, quando dá: cadastrar um id errado significa um canal
      // que recebe webhook de ninguém e nunca envia. Sem token, grava mesmo assim como pendente.
      let numero: string | null = null;
      let verificado = false;
      let avisoVerificacao: string | null = null;
      if (TOKEN()) {
        const r = await graph(`${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`);
        if (r.ok) { numero = soDigitos(r.body?.display_phone_number); verificado = true; }
        else avisoVerificacao = erroGraph(r.body, r.status);
      } else {
        avisoVerificacao = 'Token da API oficial ainda não configurado no servidor (META_WHATSAPP_TOKEN).';
      }

      const { data: novo, error: e1 } = await admin.from('canais').insert({
        tipo: 'whatsapp', nome_interno: alias, organizacao_id: orgId,
        provider: 'meta_cloud', transporte: 'cloud_api',
        cloud_phone_number_id: phoneNumberId, cloud_waba_id: wabaId, papel,
        numero_conectado: numero,
        // sem sessão/QR: 'conectado' só quando a Meta confirmou quem é o número.
        status_integracao: verificado ? 'conectado' : 'sincronizando',
        ativo: true, conectado_em: verificado ? new Date().toISOString() : null,
      }).select('id, nome_interno, numero_conectado, status_integracao').single();
      if (e1 || !novo) {
        const m = e1?.message ?? '';
        if (/limite/i.test(m)) return json({ error: 'Limite de WhatsApp atingido para esta organização.' }, 409);
        return json({ error: 'Não foi possível cadastrar o número oficial.', detalhe: m.slice(0, 180) }, 500);
      }

      try {
        await admin.from('audit_log').insert({
          usuario_id: user.id, acao: 'cloud_vincular', entidade: 'canais', entidade_id: novo.id, organizacao_id: orgId,
          dados_depois: { alias, phone_number_id: phoneNumberId, waba_id: wabaId, papel, verificado },
        });
      } catch { /* audit best-effort */ }

      return json({ ok: true, canal: novo, verificado, aviso: avisoVerificacao });
    }

    // ---------------------------------------------------------------- verificar
    if (action === 'verificar') {
      const canalId: string = body.canal_id ?? '';
      if (!canalId) return json({ error: 'canal_id é obrigatório.' }, 400);
      const { data: canal } = await admin.from('canais')
        .select('id, cloud_phone_number_id, transporte').eq('id', canalId).eq('organizacao_id', orgId).maybeSingle();
      if (!canal || canal.transporte !== 'cloud_api') return json({ error: 'Canal da API oficial não encontrado.' }, 404);
      if (!TOKEN()) return json({ error: 'Token da API oficial ainda não configurado no servidor (META_WHATSAPP_TOKEN).' }, 503);

      const r = await graph(`${canal.cloud_phone_number_id}?fields=display_phone_number,verified_name,quality_rating,platform_type,throughput`);
      if (!r.ok) {
        await admin.from('canais').update({ status_integracao: 'erro' }).eq('id', canalId);
        return json({ error: erroGraph(r.body, r.status), code: 'graph_erro' }, 502);
      }
      const numero = soDigitos(r.body?.display_phone_number);
      await admin.from('canais').update({
        numero_conectado: numero, status_integracao: 'conectado',
        conectado_em: new Date().toISOString(), ultima_sincronizacao: new Date().toISOString(),
      }).eq('id', canalId);
      return json({
        ok: true, numero,
        nome_verificado: r.body?.verified_name ?? null,
        qualidade: r.body?.quality_rating ?? null,
        plataforma: r.body?.platform_type ?? null,
      });
    }

    // ---------------------------------------------------------------- registrar
    // Ativa um phone_number_id NOVO na Cloud API: POST /{pnid}/register com o PIN de verificação em
    // duas etapas (2FA). É o passo que tira o número de "Pendente" no WhatsApp Manager e o deixa apto
    // a enviar. Se o PIN estiver errado/faltando ou a 2FA divergir, a Meta RECUSA e nada muda no número.
    //
    // BLINDAGEM DUPLA — o número de atendimento (1390) que recebe lead é INTOCÁVEL:
    //   1) trava por constante: recusa o phone_number_id do atendimento (PNID_ATENDIMENTO);
    //   2) trava por dado: recusa qualquer pnid que já seja canal de atendimento ativo nesta org.
    // O PIN é CREDENCIAL: chega por parâmetro, é usado UMA vez e NUNCA é logado nem auditado.
    if (action === 'registrar') {
      const phoneNumberId = soDigitos(body.phone_number_id ?? '');
      const pin = String(body.pin ?? '').trim();
      if (!phoneNumberId) return json({ error: 'phone_number_id é obrigatório.' }, 400);
      // (1) trava dura: nunca re-registrar o número de atendimento vivo.
      if (phoneNumberId === PNID_ATENDIMENTO) {
        return json({ error: 'Recusado: esse é o número de ATENDIMENTO que recebe lead. O registro só vale para números novos.', code: 'pnid_protegido' }, 409);
      }
      // (2) trava por dado: nem o 1390 nem qualquer outro canal de atendimento pode ser re-registrado.
      const { data: jaAtende } = await admin.from('canais')
        .select('id, nome_interno').eq('cloud_phone_number_id', phoneNumberId)
        .in('papel', ['atendimento', 'ambos']).neq('status_integracao', 'removido').maybeSingle();
      if (jaAtende) {
        return json({ error: `Recusado: esse número já é o canal de atendimento "${jaAtende.nome_interno}".`, code: 'pnid_atendimento' }, 409);
      }
      // (3) PIN sempre 6 dígitos. Não julgamos "certo/errado" — quem decide é a Meta.
      if (!/^\d{6}$/.test(pin)) {
        return json({ error: 'O PIN de verificação em duas etapas precisa ter exatamente 6 dígitos.', code: 'pin_invalido' }, 400);
      }
      if (!TOKEN()) return json({ error: 'Token da API oficial ainda não configurado no servidor (META_WHATSAPP_TOKEN).' }, 503);

      const r = await graphPost(`${phoneNumberId}/register`, { messaging_product: 'whatsapp', pin });
      if (!r.ok) return json({ error: erroGraph(r.body, r.status), code: 'register_erro' }, 502);

      // AUDITORIA sem credencial: registra QUE registrou e qual pnid — jamais o PIN.
      try {
        await admin.from('audit_log').insert({
          usuario_id: user.id, acao: 'cloud_registrar', entidade: 'cloud_api', entidade_id: null, organizacao_id: orgId,
          dados_depois: { phone_number_id: phoneNumberId, registrado: true },
        });
      } catch { /* audit best-effort */ }

      return json({ ok: true, phone_number_id: phoneNumberId, resultado: r.body });
    }

    // ---------------------------------------------------------------- papel
    // Trocar o papel de um número é decisão de arquitetura (quem atende x quem dispara), então
    // fica auditada. `disparo_padrao` é o desempate quando há mais de um canal de disparo.
    if (action === 'papel') {
      const canalId: string = body.canal_id ?? '';
      const papel = String(body.papel ?? '');
      const padrao = body.disparo_padrao === true;
      if (!canalId) return json({ error: 'canal_id é obrigatório.' }, 400);
      if (!['atendimento', 'disparo', 'ambos'].includes(papel)) return json({ error: 'Papel inválido.' }, 400);
      const { data: canal } = await admin.from('canais')
        .select('id, nome_interno, papel, disparo_padrao').eq('id', canalId)
        .eq('organizacao_id', orgId).eq('transporte', 'cloud_api').maybeSingle();
      if (!canal) return json({ error: 'Canal da API oficial não encontrado.' }, 404);
      // só faz sentido ser padrão quem dispara
      const padraoFinal = padrao && (papel === 'disparo' || papel === 'ambos');
      if (padraoFinal) {
        // o índice único é parcial (um padrão ativo por org): limpar antes evita violar a constraint
        await admin.from('canais').update({ disparo_padrao: false })
          .eq('organizacao_id', orgId).eq('disparo_padrao', true).neq('id', canalId);
      }
      const { error: eUpd } = await admin.from('canais')
        .update({ papel, disparo_padrao: padraoFinal }).eq('id', canalId).eq('transporte', 'cloud_api');
      if (eUpd) return json({ error: 'Não foi possível salvar o papel.', detalhe: eUpd.message.slice(0, 180) }, 500);
      try {
        await admin.from('audit_log').insert({
          usuario_id: user.id, acao: 'cloud_papel', entidade: 'canais', entidade_id: canalId, organizacao_id: orgId,
          dados_antes: { papel: canal.papel, disparo_padrao: canal.disparo_padrao },
          dados_depois: { papel, disparo_padrao: padraoFinal },
        });
      } catch { /* audit best-effort */ }
      return json({ ok: true, papel, disparo_padrao: padraoFinal });
    }

    // ---------------------------------------------------------------- remover
    // NÃO é DELETE. A casa já decidiu isso no evolution-manage (`remove`/`ocultar`): apagar o canal
    // levaria junto a atribuição das conversas, a origem dos leads, os relatórios e as cobranças
    // que apontam para ele. Aqui o canal sai da lista e para de operar — o histórico fica inteiro.
    // O cloud-webhook ignora canal 'removido', então ele também deixa de ingerir.
    if (action === 'remover') {
      const canalId: string = body.canal_id ?? '';
      if (!canalId) return json({ error: 'canal_id é obrigatório.' }, 400);
      // .eq('transporte','cloud_api') não é decoração: garante que esta função NUNCA toque
      // um canal da Evolution, mesmo se receber um id errado.
      const { data: canal } = await admin.from('canais')
        .select('id, nome_interno, cloud_phone_number_id').eq('id', canalId)
        .eq('organizacao_id', orgId).eq('transporte', 'cloud_api').maybeSingle();
      if (!canal) return json({ error: 'Canal da API oficial não encontrado.' }, 404);
      const { error: eUpd } = await admin.from('canais')
        .update({ status_integracao: 'removido', ativo: false })
        .eq('id', canalId).eq('transporte', 'cloud_api');
      if (eUpd) return json({ error: 'Não foi possível remover o canal.', detalhe: eUpd.message.slice(0, 180) }, 500);
      try {
        await admin.from('audit_log').insert({
          usuario_id: user.id, acao: 'cloud_remover', entidade: 'canais', entidade_id: canalId, organizacao_id: orgId,
          dados_antes: { nome_interno: canal.nome_interno, phone_number_id: canal.cloud_phone_number_id },
          dados_depois: { status_integracao: 'removido', ativo: false },
        });
      } catch { /* audit best-effort */ }
      return json({ ok: true });
    }

    // ---------------------------------------------------------------- templates_sync
    // A aprovação é da Meta; digitar o status à mão vira mentira em 24h. Aqui importamos o
    // estado REAL do WABA e casamos por (nome, idioma) — a mesma chave do índice único.
    // Homônimo de OUTRO WABA nunca sobrescreve o registro do dono (decidirSyncTemplate).
    if (action === 'templates_sync') {
      if (!TOKEN()) return json({ error: 'Token da API oficial ainda não configurado no servidor (META_WHATSAPP_TOKEN).' }, 503);
      const { data: canais } = await admin.from('canais')
        .select('id, cloud_waba_id').eq('organizacao_id', orgId).eq('transporte', 'cloud_api')
        .not('cloud_waba_id', 'is', null).neq('status_integracao', 'removido');
      // ordem estável: quem adota um template órfão (waba_id nulo) não pode depender da
      // ordem em que o SELECT devolveu os canais.
      const wabas = [...new Set((canais ?? []).map((c) => String(c.cloud_waba_id)))].sort();
      if (!wabas.length) return json({ error: 'Nenhum canal oficial tem o WABA ID preenchido. Edite o canal e informe o ID da conta do WhatsApp Business.' }, 409);

      const STATUS_META: Record<string, string> = {
        APPROVED: 'aprovado', REJECTED: 'rejeitado', PENDING: 'pendente',
        PAUSED: 'pausado', DISABLED: 'desativado', PENDING_DELETION: 'desativado',
      };
      let importados = 0, atualizados = 0;
      const erros: string[] = [];
      const ignorados: string[] = [];

      for (const waba of wabas) {
        const canalDoWaba = (canais ?? []).find((c) => String(c.cloud_waba_id) === waba)?.id ?? null;
        const r = await graph(`${waba}/message_templates?fields=name,language,category,status,components,id&limit=200`);
        if (!r.ok) { erros.push(`${waba}: ${erroGraph(r.body, r.status)}`); continue; }
        for (const t of (r.body?.data ?? []) as Array<Record<string, any>>) {
          const nome = String(t.name ?? '').toLowerCase();
          const idioma = String(t.language ?? 'pt_BR');
          if (!/^[a-z0-9_]{1,512}$/.test(nome)) continue;                       // nome que o CHECK recusaria
          const corpoComp = (t.components ?? []).find((c: Record<string, any>) => String(c.type).toUpperCase() === 'BODY');
          const corpo = String(corpoComp?.text ?? '').trim();
          if (!corpo) continue;                                                  // template sem BODY não nos serve
          // variáveis: a Meta devolve os exemplos em example.body_text[0]
          const exemplos: string[] = corpoComp?.example?.body_text?.[0] ?? [];
          const qtd = [...corpo.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1]));
          const maxVar = qtd.length ? Math.max(...qtd) : 0;
          const variaveis = Array.from({ length: maxVar }, (_, i) => ({
            pos: i + 1, rotulo: i === 0 ? 'nome' : `var${i + 1}`, exemplo: exemplos[i] ?? '',
          }));
          const status = STATUS_META[String(t.status ?? '').toUpperCase()] ?? 'pendente';
          // o toque sai do NOME quando ele segue o padrão caf_retomada_01..05 — assim um template
          // criado direto no painel da Meta já chega com o passo certo, sem digitação.
          const mToque = nome.match(/_(\d{1,2})$/);
          const toqueDoNome = mToque ? Math.min(20, Math.max(1, Number(mToque[1]))) : null;

          const { data: existente } = await admin.from('wa_templates').select('id, waba_id')
            .eq('organizacao_id', orgId).eq('nome', nome).eq('idioma', idioma).eq('ativo', true).maybeSingle();
          const decisao = decidirSyncTemplate(existente as TemplateExistente, waba);
          if (decisao.acao === 'ignorar') {
            ignorados.push(`${nome} (${idioma}): ${decisao.motivo}`);
            continue;
          }
          if (decisao.acao === 'atualizar') {
            await admin.from('wa_templates').update({
              corpo, variaveis, categoria: String(t.category ?? 'MARKETING').toUpperCase(),
              status, status_motivo: null, meta_template_id: String(t.id ?? '') || null,
              waba_id: waba, canal_id: canalDoWaba, sincronizado_em: new Date().toISOString(),
              ...(toqueDoNome ? { toque: toqueDoNome } : {}),
            }).eq('id', decisao.id);
            atualizados++;
          } else {
            const { error: eIns } = await admin.from('wa_templates').insert({
              organizacao_id: orgId, canal_id: canalDoWaba, waba_id: waba, nome, idioma,
              categoria: String(t.category ?? 'MARKETING').toUpperCase(), corpo, variaveis,
              status, meta_template_id: String(t.id ?? '') || null, sincronizado_em: new Date().toISOString(),
              toque: toqueDoNome,
            });
            if (eIns) erros.push(`${nome}: ${eIns.message.slice(0, 90)}`); else importados++;
          }
        }
      }
      return json({ ok: true, importados, atualizados, ignorados, erros });
    }

    return json({ error: 'Ação inválida.' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message ?? 'Erro inesperado.' }, 500);
  }
});
