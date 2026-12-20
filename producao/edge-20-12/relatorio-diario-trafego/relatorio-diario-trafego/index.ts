// relatorio-diario-trafego — relatórios e alertas de TRÁFEGO no grupo interno.
//
// v2 (24/08): relatório POR CAMPANHA (ANDRIUS + EMPRÉSTIMO), sem nenhum dado de
// atendente — só chegadas: leads NOVOS (contato criado no dia) e RETORNOS (contato
// antigo que voltou a falar, contado no canal de aquisição). Toda a agregação vive
// nas RPCs relatorio_trafego_campanhas / _semana / trafego_monitorar — SQL
// determinístico; aqui só formatação, gráfico (QuickChart) e envio (Evolution).
//
// Auth: x-relatorio-secret == webhook_config.relatorio_trafego. Deploy --no-verify-jwt.
//
// Ações (body):
//   {}                            → relatório DIÁRIO de ontem, envia pro grupo
//   {"dia":"2026-08-23"}          → refaz um dia específico
//   {"tipo":"semanal"}            → SEMANAL (semana encerra na sexta inteira; cron sáb 00:45);
//                                   {"sexta":"YYYY-MM-DD"} refaz uma semana
//   {"tipo":"monitor"}            → checa queda/parada de tráfego (cron de hora em hora,
//                                   08–22h BRT) e SÓ envia se a RPC apontar alerta
//   {"dry_run":true}              → devolve texto + URL do gráfico, NÃO envia
//                                   (no monitor: registra o alerta na tabela, mas não envia)
//   {"destino":"5551..."}         → override do destino SÓ nesta chamada (teste no privado)
//   {"acao":"status"}             → estado real do chip remetente na Evolution
//   {"acao":"listar_grupos"}      → grupos do chip remetente (achar o JID do grupo)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { enviadorDe } from '../evolution-send/transporte.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const EVO_BASE = (Deno.env.get('EVOLUTION_API_URL') ?? '').replace(/\/+$/, '');
const EVO_KEY = Deno.env.get('EVOLUTION_API_KEY') ?? '';

// Destino: JID de grupo (…@g.us) ou número. Vive em secret pra trocar sem redeploy.
const DESTINO = (Deno.env.get('RELATORIO_TRAFEGO_DESTINO') ?? '').trim();
// Remetente: por padrão o canal atual do número 555192823847 ("DISPARO"). Quando o
// número PESSOAL do dono conectar (papel='notificacao'), trocar o secret
// RELATORIO_TRAFEGO_CANAL pro id dele — nada mais muda.
const CANAL_ID = (Deno.env.get('RELATORIO_TRAFEGO_CANAL') ?? '4c1bd21e-d9d3-48b4-b48a-6b388f3dbb97').trim();
// Campanhas monitoradas (uuids por vírgula): ANDRIUS TRAFEGO + CAMPANHA DE EMPRÉSTIMO.
const ORIGENS = (Deno.env.get('RELATORIO_TRAFEGO_ORIGENS')
  ?? 'fc80ec9e-9f8f-4dca-a3f0-e1101d73e117,c3e8311c-d574-4283-9bbb-f4adcf050f02')
  .split(',').map((s) => s.trim()).filter(Boolean);

const DESVIO_ALERTA = 30; // % — abaixo disso não vira destaque

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-relatorio-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });

// ————— formatação —————

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const CORES = ['#0f766e', '#b45309', '#1d4ed8', '#9333ea'];

function dataLonga(iso: string): string {
  const [a, m, d] = iso.split('-');
  const dow = DIAS[new Date(`${iso}T12:00:00Z`).getUTCDay()] ?? '';
  return `${dow}, ${d}/${m}/${a}`;
}
function dataCurta(iso: string): string {
  const [, m, d] = iso.split('-');
  const dow = DIAS[new Date(`${iso}T12:00:00Z`).getUTCDay()] ?? '';
  return `${dow} ${d}/${m}`;
}
const num = (n: number) => n.toLocaleString('pt-BR');
const dec = (n: number) => Number(n).toFixed(1).replace('.', ',');
const hh = (h: number) => `${String(h).padStart(2, '0')}h`;

/** 'CAMPANHA DE EMPRÉSTIMO' → 'EMPRÉSTIMO'; 'ANDRIUS TRAFEGO' → 'ANDRIUS'. */
function apelido(nome: string): string {
  return nome.replace(/^CAMPANHA DE\s+/i, '').replace(/\s+TRAFEGO$/i, '').trim() || nome;
}

function desvio(atual: number, base: number | null): number | null {
  if (base === null || !Number.isFinite(base) || base <= 0) return null;
  return Math.round(((atual - base) / base) * 100);
}
function setaPct(d: number): string {
  return `${d > 0 ? '▲ +' : d < 0 ? '▼ ' : '＝ '}${d}%`;
}

// ————— tipos (espelham as RPCs) —————

type CampanhaDia = {
  canal_id: string; nome: string; novos: number; retornos: number; com_processo: number;
  media7_novos: number | null; dias_ativos_7d: number;
  horas: Array<{ hora: number; total: number }>;
};
type RelDia = { dia: string; organizacao_id: string; campanhas: CampanhaDia[]; totais: { novos: number; retornos: number; com_processo: number } };

type CampanhaSem = {
  canal_id: string; nome: string; novos: number; retornos: number; com_processo: number; anterior_novos: number;
  por_dia: Array<{ dia: string; novos: number }>;
};
type RelSem = { ini: string; fim: string; organizacao_id: string; campanhas: CampanhaSem[]; totais: { novos: number; retornos: number; com_processo: number } };

type Alerta = {
  canal_id: string; nome: string; tipo: 'parou' | 'queda';
  media3h?: number; ultima?: string | null; hoje?: number; media_dia?: number; pct?: number;
};

// ————— textos —————

/** 'ANDRIUS' → 'Andrius' (rótulo curto das linhas de detalhe). */
function titulo(s: string): string {
  const a = apelido(s);
  return a.charAt(0) + a.slice(1).toLocaleLowerCase('pt-BR');
}

/** Comparativo do dia, já no padrão do dono: flag na linha do número, detalhe na linha de BAIXO. */
function compDia(c: CampanhaDia): { flag: string; sub: string } {
  if (c.dias_ativos_7d >= 7 && c.media7_novos !== null) {
    const d = desvio(c.novos, c.media7_novos) ?? 0;
    const sinal = d > 0 ? '+' : '';
    return { flag: d <= -DESVIO_ALERTA ? ' ⚠️' : '', sub: `_(média 7d: ${dec(c.media7_novos)} · ${sinal}${d}%)_` };
  }
  return { flag: '', sub: '_(campanha recente)_' };
}

/** Título de seção no padrão do dono: `*👥 | LEADS NOVOS:*` seguido de linha em branco. */
const secao = (emoji: string, nome: string) => `*${emoji} | ${nome}:*`;

/** Bloco de seção: título + linha em branco + uma linha `▸` por campanha. */
function bloco(emoji: string, nome: string, linhas: string[]): string[] {
  return ['', secao(emoji, nome), '', ...linhas];
}

function montarTextoDia(r: RelDia): string {
  const L: string[] = [];
  L.push(`📊 *RESUMO DO DIA* · ${dataCurta(r.dia)}`);
  L.push(...bloco('👥', 'LEADS NOVOS',
    r.campanhas.flatMap((c) => {
      const { flag, sub } = compDia(c);
      return [`▸ ${apelido(c.nome)} — *${num(c.novos)}*${flag}`, sub];
    })));
  L.push(...bloco('🔃', 'RETORNOS',
    r.campanhas.map((c) => `▸ ${apelido(c.nome)} — *${num(c.retornos)}*`)));
  L.push(...bloco('⚖️', 'COM PROCESSO',
    r.campanhas.map((c) => `▸ ${apelido(c.nome)} — *${num(c.com_processo)}*`)));
  L.push(...bloco('📥', 'TOTAL DO DIA', [
    `▸ Leads novos — *${num(r.totais.novos)}*`,
    `▸ Retornos — *${num(r.totais.retornos)}*`,
    `▸ Com processo — *${num(r.totais.com_processo)}*`,
  ]));
  return L.join('\n');
}

const DIAS_LONGOS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

function montarTextoSemana(r: RelSem): string {
  const L: string[] = [];
  L.push(`📈 *RESUMO DA SEMANA* · ${dataCurta(r.ini)} → ${dataCurta(r.fim)}`);

  L.push(...bloco('👥', 'LEADS NOVOS', r.campanhas.flatMap((c) => {
    const sub = c.anterior_novos > 0
      ? `_(${setaPct(desvio(c.novos, c.anterior_novos) ?? 0)} · semana anterior: ${num(c.anterior_novos)})_`
      : '_(1ª semana)_';
    return [`▸ ${apelido(c.nome)} — *${num(c.novos)}*`, sub];
  })));

  // Tabela dia a dia em monoespaçado — colunas de verdade, uma por campanha.
  const dias = r.campanhas[0]?.por_dia ?? [];
  if (dias.length) {
    L.push(...bloco('📅', 'NOVOS POR DIA', [`_(${r.campanhas.map((c) => titulo(c.nome)).join(' · ')})_`]));
    const linhas = dias.map((d, di) => {
      const vals = r.campanhas.map((c) => String(c.por_dia[di]?.novos ?? 0).padStart(3)).join(' ·');
      return `${dataCurta(d.dia).slice(0, 3)} ${vals}`;
    });
    L.push('```\n' + linhas.join('\n') + '\n```');

    // melhor dia (soma das campanhas)
    let melhor = 0, melhorTotal = -1;
    dias.forEach((_, di) => {
      const t = r.campanhas.reduce((s, c) => s + (c.por_dia[di]?.novos ?? 0), 0);
      if (t > melhorTotal) { melhorTotal = t; melhor = di; }
    });
    if (melhorTotal > 0) {
      const dowLongo = DIAS_LONGOS[new Date(`${dias[melhor].dia}T12:00:00Z`).getUTCDay()];
      const partes = r.campanhas.map((c) => num(c.por_dia[melhor]?.novos ?? 0)).join(' · ');
      L.push(`▸ Melhor dia — *${dowLongo}, ${num(melhorTotal)}* (${partes})`);
    }
  }

  L.push(...bloco('🔃', 'RETORNOS',
    r.campanhas.map((c) => `▸ ${apelido(c.nome)} — *${num(c.retornos)}*`)));
  L.push(...bloco('⚖️', 'COM PROCESSO',
    r.campanhas.map((c) => `▸ ${apelido(c.nome)} — *${num(c.com_processo)}*`)));
  L.push(...bloco('📥', 'TOTAL DA SEMANA', [
    `▸ Leads novos — *${num(r.totais.novos)}*`,
    `▸ Retornos — *${num(r.totais.retornos)}*`,
    `▸ Com processo — *${num(r.totais.com_processo)}*`,
  ]));
  return L.join('\n');
}

/** 'seg 24/08, 15:00' no fuso de SP — carimbo dos alertas. */
function agoraSP(): string {
  const p = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit',
    hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date());
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${g('weekday').replace('.', '')} ${g('day')}/${g('month')}, ${g('hour')}:${g('minute')}`;
}

function montarTextoAlertas(alertas: Alerta[]): string {
  const blocos: string[] = [];
  const carimbo = agoraSP();
  for (const a of alertas) {
    const nome = apelido(a.nome);
    if (a.tipo === 'parou') {
      blocos.push([
        '🚨 *ALERTA — CAMPANHA PAROU* · ' + carimbo,
        ...bloco('🎯', 'CAMPANHA', [`▸ *${nome}*`]),
        ...bloco('⏱️', 'SITUAÇÃO', [
          '▸ Sem lead novo há *3h*',
          ...(a.ultima ? [`▸ Último lead — *${a.ultima}*`] : []),
          `▸ Média neste horário — *${dec(a.media3h ?? 0)}* leads`,
        ]),
        ...bloco('✅', 'AÇÃO', ['▸ Conferir anúncio, verba e chip']),
      ].join('\n'));
    } else {
      blocos.push([
        '📉 *ALERTA — QUEDA DE RITMO* · ' + carimbo,
        ...bloco('🎯', 'CAMPANHA', [`▸ *${nome}*`]),
        ...bloco('⏱️', 'SITUAÇÃO', [
          `▸ *${num(a.hoje ?? 0)}* leads hoje até agora`,
          `▸ Média até essa hora — *${dec(a.media_dia ?? 0)}* _(▼ -${a.pct}%)_`,
        ]),
        ...bloco('✅', 'AÇÃO', ['▸ Conferir anúncio, verba e chip']),
      ].join('\n'));
    }
  }
  return blocos.join('\n\n———\n\n');
}

// ————— gráficos (QuickChart, barras agrupadas por campanha) —————

function urlGraficoDia(r: RelDia): string {
  const config = {
    type: 'bar',
    data: {
      labels: Array.from({ length: 24 }, (_, h) => hh(h)),
      datasets: r.campanhas.map((c, i) => ({
        label: apelido(c.nome),
        data: c.horas.map((h) => h.total),
        backgroundColor: CORES[i % CORES.length],
      })),
    },
    options: {
      title: { display: true, text: `Leads novos por hora — ${dataLonga(r.dia)}` },
      legend: { display: true, position: 'bottom' },
      scales: {
        yAxes: [{ ticks: { beginAtZero: true, precision: 0 } }],
        xAxes: [{ ticks: { autoSkip: false, maxRotation: 0, fontSize: 9 } }],
      },
    },
  };
  return `https://quickchart.io/chart?w=760&h=380&bkg=white&f=png&c=${encodeURIComponent(JSON.stringify(config))}`;
}

function urlGraficoSemana(r: RelSem): string {
  const dias = r.campanhas[0]?.por_dia ?? [];
  const config = {
    type: 'bar',
    data: {
      labels: dias.map((d) => dataCurta(d.dia)),
      datasets: r.campanhas.map((c, i) => ({
        label: apelido(c.nome),
        data: c.por_dia.map((d) => d.novos),
        backgroundColor: CORES[i % CORES.length],
      })),
    },
    options: {
      title: { display: true, text: `Leads novos por dia — ${dataCurta(r.ini)} a ${dataCurta(r.fim)}` },
      legend: { display: true, position: 'bottom' },
      scales: {
        yAxes: [{ ticks: { beginAtZero: true, precision: 0 } }],
        xAxes: [{ ticks: { autoSkip: false, maxRotation: 0, fontSize: 10 } }],
      },
    },
  };
  return `https://quickchart.io/chart?w=760&h=380&bkg=white&f=png&c=${encodeURIComponent(JSON.stringify(config))}`;
}

// ————— envio —————

function bytesParaB64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

type Canal = {
  id: string; nome_interno: string; transporte: string | null; instancia_externa: string | null;
  cloud_phone_number_id: string | null; status_integracao: string; ativo: boolean; envio_restrito: boolean;
  papel: string | null;
};

// deno-lint-ignore no-explicit-any — o generic default do createClient não unifica com o instanciado
async function canalRemetente(admin: any): Promise<Canal> {
  const { data } = await admin.from('canais')
    .select('id, nome_interno, transporte, instancia_externa, cloud_phone_number_id, status_integracao, ativo, envio_restrito, papel')
    .eq('id', CANAL_ID).maybeSingle();
  const canal = data as Canal | null;
  if (!canal) throw new Error(`canal remetente ${CANAL_ID} não encontrado`);
  if (!canal.ativo) throw new Error(`canal ${canal.nome_interno} está inativo`);
  // O canal notificador vive com envio_restrito=true DE PROPÓSITO: a flag bloqueia envio
  // HUMANO (app + evolution-send recusam), mas os relatórios/alertas daqui continuam.
  if (canal.envio_restrito && canal.papel !== 'notificacao') {
    throw new Error(`canal ${canal.nome_interno} está com envio restrito`);
  }
  if (canal.status_integracao !== 'conectado') throw new Error(`canal ${canal.nome_interno} não está conectado (${canal.status_integracao})`);
  return canal;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  const secretHeader = req.headers.get('x-relatorio-secret') ?? '';
  const { data: wc } = await admin.from('webhook_config').select('secret').eq('chave', 'relatorio_trafego').maybeSingle();
  if (!wc?.secret || secretHeader !== wc.secret) return json({ error: 'unauthorized' }, 401);

  const body = await req.json().catch(() => ({})) as {
    acao?: string; tipo?: string; dia?: string; sexta?: string; dry_run?: boolean; destino?: string;
    texto?: string; grafico?: string; legenda?: string;
  };

  // Envio PONTUAL autorizado (análises sob demanda): {"acao":"enviar","destino","texto","grafico"?}.
  // Mesmo secret dos crons — quem tem o secret já envia relatório; isto só tira o texto do hardcode.
  if (body.acao === 'enviar') {
    try {
      const destinoEnvio = (body.destino ?? '').trim() || DESTINO;
      const texto = (body.texto ?? '').toString();
      if (!destinoEnvio || !texto) return json({ error: 'destino e texto são obrigatórios' }, 400);
      const canal = await canalRemetente(admin);
      const tx = enviadorDe(canal);
      const msg = await tx.sendText(destinoEnvio, texto);
      let idImg: string | null = null;
      let erroImg: string | null = null;
      if (body.grafico) {
        try {
          const png = await fetch(String(body.grafico));
          if (!png.ok) throw new Error(`QuickChart HTTP ${png.status}`);
          const b64 = bytesParaB64(new Uint8Array(await png.arrayBuffer()));
          const sent = await tx.sendMedia(destinoEnvio, 'image', 'image/png', b64, 'grafico.png', String(body.legenda ?? ''));
          idImg = sent?.key?.id ?? null;
        } catch (e) { erroImg = (e as Error)?.message ?? 'erro'; }
      }
      return json({ ok: true, id_texto: msg?.key?.id ?? null, id_imagem: idImg, erro_imagem: erroImg });
    } catch (e) { return json({ error: (e as Error)?.message ?? 'erro' }, 500); }
  }

  if (body.acao === 'status') {
    const { data: c } = await admin.from('canais')
      .select('nome_interno, numero_conectado, instancia_externa, status_integracao, ativo, envio_restrito, papel')
      .eq('id', CANAL_ID).maybeSingle();
    if (!c) return json({ error: 'canal não encontrado' }, 404);
    let evolution: unknown = null;
    try {
      const res = await fetch(`${EVO_BASE}/instance/connectionState/${c.instancia_externa}`, { headers: { apikey: EVO_KEY } });
      evolution = await res.json();
    } catch (e) { evolution = { error: (e as Error)?.message ?? 'erro' }; }
    return json({ ok: true, canal: c, evolution });
  }

  if (body.acao === 'listar_grupos') {
    try {
      const canal = await canalRemetente(admin);
      if (!EVO_BASE || !EVO_KEY) return json({ error: 'Evolution não configurada' }, 503);
      const res = await fetch(
        `${EVO_BASE}/group/fetchAllGroups/${canal.instancia_externa}?getParticipants=false`,
        { headers: { apikey: EVO_KEY } },
      );
      const txt = await res.text();
      if (!res.ok) return json({ error: `Evolution HTTP ${res.status}`, detalhe: txt.slice(0, 400) }, 502);
      const grupos = JSON.parse(txt) as Array<{ id?: string; subject?: string; size?: number }>;
      return json({ ok: true, canal: canal.nome_interno, grupos: (grupos ?? []).map((g) => ({ jid: g.id, nome: g.subject, participantes: g.size })) });
    } catch (e) { return json({ error: (e as Error)?.message ?? 'erro' }, 500); }
  }

  const dryRun = body.dry_run === true;
  const destino = (body.destino ?? '').trim() || DESTINO;
  let canal: Canal | null = null;

  try {
    if (!destino && !dryRun) throw new Error('RELATORIO_TRAFEGO_DESTINO não configurado');
    if (!ORIGENS.length) throw new Error('RELATORIO_TRAFEGO_ORIGENS vazio');

    // ————— monitor: só fala quando a RPC aponta problema —————
    if (body.tipo === 'monitor') {
      const { data: alertas, error: erroMon } = await admin.rpc('trafego_monitorar', { p_canais: ORIGENS, p_cooldown_horas: 6 });
      if (erroMon) throw new Error(`RPC trafego_monitorar: ${erroMon.message}`);
      const lista = (alertas ?? []) as Alerta[];
      if (!lista.length) return json({ ok: true, tipo: 'monitor', alertas: 0 });
      const texto = montarTextoAlertas(lista);
      if (dryRun) return json({ ok: true, dry_run: true, tipo: 'monitor', alertas: lista.length, texto });
      canal = await canalRemetente(admin);
      const sent = await enviadorDe(canal).sendText(destino, texto);
      return json({ ok: true, tipo: 'monitor', alertas: lista.length, id_texto: sent?.key?.id ?? null });
    }

    // ————— relatórios —————
    const semanal = body.tipo === 'semanal';
    const rpc = semanal ? 'relatorio_trafego_campanhas_semana' : 'relatorio_trafego_campanhas';
    const { data: dados, error: erroRpc } = await admin.rpc(
      rpc,
      semanal
        ? { p_sexta: body.sexta ?? null, p_org: null, p_canais: ORIGENS }
        : { p_dia: body.dia ?? null, p_org: null, p_canais: ORIGENS },
    );
    if (erroRpc) throw new Error(`RPC ${rpc}: ${erroRpc.message}`);
    if (!dados) throw new Error(`RPC ${rpc} devolveu vazio`);

    let texto: string, grafico: string, periodo: string, nomePng: string, legenda: string;
    if (semanal) {
      const r = dados as RelSem;
      texto = montarTextoSemana(r);
      grafico = urlGraficoSemana(r);
      periodo = `${r.ini} a ${r.fim}`;
      nomePng = `trafego-semana-${r.fim}.png`;
      legenda = `Leads por dia — ${dataCurta(r.ini)} a ${dataCurta(r.fim)}`;
    } else {
      const r = dados as RelDia;
      texto = montarTextoDia(r);
      grafico = urlGraficoDia(r);
      periodo = r.dia;
      nomePng = `trafego-${r.dia}.png`;
      legenda = `Leads por hora — ${dataLonga(r.dia)}`;
    }

    if (dryRun) return json({ ok: true, dry_run: true, tipo: semanal ? 'semanal' : 'diario', periodo, texto, grafico, dados });

    canal = await canalRemetente(admin);
    const tx = enviadorDe(canal);

    // 1º o texto — se a imagem falhar, os números já chegaram.
    const msgTexto = await tx.sendText(destino, texto);

    // 2º o gráfico; baixa-se o PNG aqui pra falha do QuickChart aparecer NESTE log.
    let msgImagem: string | null = null;
    let erroImagem: string | null = null;
    try {
      const png = await fetch(grafico);
      if (!png.ok) throw new Error(`QuickChart HTTP ${png.status}`);
      const b64 = bytesParaB64(new Uint8Array(await png.arrayBuffer()));
      const sent = await tx.sendMedia(destino, 'image', 'image/png', b64, nomePng, legenda);
      msgImagem = sent?.key?.id ?? null;
    } catch (e) {
      erroImagem = (e as Error)?.message ?? 'erro';
      console.error('[relatorio-diario-trafego] falha no gráfico:', erroImagem, grafico);
    }

    return json({
      ok: true, tipo: semanal ? 'semanal' : 'diario', periodo, canal: canal.nome_interno, destino,
      id_texto: msgTexto?.key?.id ?? null, id_imagem: msgImagem, erro_imagem: erroImagem,
    });
  } catch (e) {
    const erro = (e as Error)?.message ?? 'erro desconhecido';
    console.error('[relatorio-diario-trafego] FALHOU:', erro, (e as Error)?.stack ?? '');

    // Sempre tentar deixar sinal no grupo: silêncio é indistinguível de "dia sem movimento".
    let avisou = false;
    try {
      if (destino) {
        const c = canal ?? await canalRemetente(admin);
        await enviadorDe(c).sendText(destino, `⚠️ Falha ao gerar relatório/alerta de tráfego — verificar logs.\n\nMotivo: ${erro.slice(0, 300)}`);
        avisou = true;
      }
    } catch (e2) {
      console.error('[relatorio-diario-trafego] falha também no aviso:', (e2 as Error)?.message);
    }
    return json({ error: erro, avisou }, 500);
  }
});
