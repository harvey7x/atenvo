// avaliacao-diaria — AVALIAÇÃO DIÁRIA das campanhas no grupo de WhatsApp da equipe.
//
// Números: RPC public.avaliacao_diaria_dados(p_dia[, p_ate]) (SQL determinístico, mesma régua do
// Dashboard v5). Texto: montarTexto() (mensagem COMPLETA) ou montarAviso() (aviso CURTO), de
// ./texto.ts (puro). PDF: montarPdf() de ./pdf.ts (puro, pdf-lib). A mensagem e o PDF mostram SÓ
// o dia (sem comparação com o dia anterior).
//
// CONFIG (secrets da edge, TODOS lidos A CADA requisição — um `secrets set` vale na hora):
//   AVALIACAO_DIARIA_ATIVO     'nao' (padrão) | 'sim'  kill-switch do envio ao GRUPO (o teste passa)
//   AVALIACAO_DIARIA_DESTINO   JID do grupo (…@g.us)    outro formato é ignorado (envio ao grupo recusado)
//   AVALIACAO_DIARIA_CANAL     uuid do canal            padrão MURILLO CHIP (CANAL_PADRAO)
//   AVALIACAO_DIARIA_TESTE     número do chip           padrão 555191035329 (auto-envio de teste)
//   AVALIACAO_DIARIA_PDF       'sim' (padrão) | 'nao'   manda o PDF depois do texto
//   AVALIACAO_DIARIA_MENSAGEM  'completa' (padrão) | 'curta'
//                              o que vai ANTES do PDF: 'completa' = a mensagem longa de sempre;
//                              'curta' = só o AVISO_CURTO de ./texto.ts ("📊 Relatório do dia 30/10
//                              entregue ✅" / "Confira abaixo 👇"). Vazio/qualquer outro
//                              valor = 'completa': publicar a edge NÃO muda nada até o secret virar
//                              'curta'. Mesmo com 'curta', sai a COMPLETA (escolherMensagem) quando:
//                              o PDF não vai (AVALIACAO_DIARIA_PDF=nao ou falhou ao gerar — nunca
//                              anunciar um PDF que não vem); é o auto-teste (o próprio número nunca
//                              recebe PDF); ou o corte não é o padrão ("ate" diferente de 22:00);
//                              ou (só no ENVIO, escolherMensagemEnvio) o "so_pdf" não conseguiria
//                              ler depois o período pelo horário da linha — envio de "dia" nos 5
//                              primeiros min depois da meia-noite, ou "hoje" que virou a meia-noite.
//                              A linha de avaliacao_diaria_envios grava o texto que SAIU (o aviso
//                              ou a completa); a prévia devolve os dois (ver Body) e mostra a
//                              escolha pela config (escolherMensagem), sem a conferência de horário.
//
// QUANDO SAI: no próprio dia, às 22:10 BRT (cron 20261029230100: {"enviar":true,"hoje":true}),
// cobrindo HOJE de 00:00 até 22:00 (p_ate = '22:00'; o JSON traz "ate":"22:00" e a mensagem diz
// "Dados de hoje até 22h"). O envio sai 10 min DEPOIS do corte de propósito: a sincronização do
// administrativo (fechados) roda a cada 5 min, e um fechamento das 21:55–22:00 só chega ao banco
// alguns minutos depois. O corte dos DADOS continua 22:00 (CORTE_PADRAO), não 22:10: a trava de
// envio só exige hora ≥ corte, e o "hoje" usa o corte padrão como p_ate. Envio manual de um dia
// passado continua sendo o dia inteiro.
// p_ate exige a migration 20261029230000 aplicada (sem ela, só "hoje" falha; o resto segue).
// Estado do número (campanhas[].conectado/status_integracao, migration 20261029234500): o banco
// só manda quando a janela termina há menos de 1 h (o relatório das 22h gerado às 22:10); dia
// passado vem null e não gera alerta de "desconectado". Por isso um "so_pdf" pedido mais de 1 h
// depois do corte sai SEM o alerta de número desconectado que o texto das 22:10 pode ter tido.
//
// Envio pelo chip MURILLO CHIP via Evolution (enviadorDe de ../evolution-send/transporte.ts):
// primeiro o TEXTO (a mensagem completa ou o aviso curto, conforme AVALIACAO_DIARIA_MENSAGEM); se
// ele saiu, o PDF como documento no MESMO destino ("Relatorio-diario-CAF-AAAA-MM-DD.pdf").
//
// Auth: header x-avaliacao-secret == webhook_config.secret (chave 'avaliacao_diaria').
// Deploy SEMPRE com --no-verify-jwt (o cron chama sem Authorization).
//
// Body (POST, JSON):
//   {}                                  → PRÉVIA de ontem (dia inteiro): devolve {texto, dados, ...}; NÃO envia.
//                                         texto = o que o GRUPO receberia na config atual (aviso
//                                         curto ou completa); texto_completo = a mensagem longa
//                                         (montarTexto); mensagem = 'curta'|'completa' (a escolhida);
//                                         mensagem_config = o valor de AVALIACAO_DIARIA_MENSAGEM
//   {"dia":"2026-10-27"}                → prévia de um dia específico (qualquer dia, inteiro)
//   {"hoje":true}                       → prévia de HOJE de 00:00 até 22:00 (p_ate '22:00'), a
//                                         qualquer hora. ANTES do corte a prévia é PARCIAL: o corte
//                                         vira a hora atual (ex.: 15:07 → p_ate '15:07', o texto diz
//                                         "Dados de hoje até 15h07" e o dia anterior, usado só nos
//                                         alertas, é truncado na mesma hora — a "poucas entradas" não
//                                         dispara só porque o dia ainda não acabou); a resposta traz
//                                         parcial:true, ate_pedido e aviso_parcial
//   {"hoje":true,"ate":"18:30"}         → idem, com outro corte ('HH:MM', 00:01–23:59)
//   {"dia":"2026-10-28","ate":"22:00"}  → prévia de um dia com corte (o relatório das 22h daquele
//                                         dia); "pdf":true devolve o PDF desse período
//   {"enviar":true,"hoje":true}         → envia HOJE até o corte (o que o cron das 22:10 manda): só
//                                         quando a hora de Brasília já passou do corte; senão 400
//   {"enviar":true}                     → envia ontem (dia inteiro) ao destino configurado
//   {"enviar":true,"dia":"…"}           → só dia JÁ ENCERRADO (dia < hoje em Brasília), sempre o dia
//                                         INTEIRO; hoje sem "hoje":true, ou futuro → 400. "dia" e
//                                         "hoje" juntos → 400; "ate" sem "hoje":true → 400, exceto
//                                         com "dia" na prévia ou no "so_pdf"
//   {"enviar":true,"destino":"5551…"}   → envia SÓ se o destino for o grupo configurado ou o número
//                                         de teste do chip (auto-envio, com prefixo "Teste de
//                                         entrega Atenvo" — o webhook ignora, não vira conversa)
//   {"forcar":true}                     → reenvia mesmo com slot ocupado (enviando/enviado/incerto)
//   {"pdf":true}                        → na PRÉVIA, devolve também pdf_base64 + nome_arquivo
//   {"enviar":true,"so_pdf":true}       → SÓ o PDF, para um dia cujo TEXTO já saiu: exige a linha
//                                         'enviado' de (dia, destino) com pdf_enviado diferente de
//                                         true; NÃO chama sendText. PDF já enviado → 409 (reenviar
//                                         só com "forcar":true). Mesmas travas do envio normal
//                                         (dia encerrado ou "hoje" depois do corte, whitelist,
//                                         kill-switch, remetente); com "hoje":true vale a linha de
//                                         HOJE; o número de teste não recebe PDF (400);
//                                         AVALIACAO_DIARIA_PDF=nao → 409.
//                                         O PDF tem de ser do MESMO período do texto que saiu: se o
//                                         texto gravado na linha diz "Dados de hoje até 22h" e o PDF
//                                         pedido é de outro período (ex.: dia inteiro) → 409
//                                         (motivo periodo_diferente; passa só com "forcar":true).
//                                         Linha com o AVISO CURTO (não diz o período): o período sai
//                                         do criado_em da linha (periodoEnviado em ./texto.ts) —
//                                         criada no próprio dia às ≥ 22:00 → '22:00' (o cron; a
//                                         curta só sai com o corte padrão); criada num dia depois →
//                                         dia inteiro; nos 5 primeiros min depois da meia-noite, ou
//                                         qualquer coisa fora disso → 409 periodo_incerto (falha
//                                         fechada: só com "forcar":true). Sem coluna nova. O envio
//                                         evita gravar aviso curto nessa margem (escolherMensagemEnvio);
//                                         só uma corrida de milissegundos na virada ainda grava.
//                                         DEPOIS DA MEIA-NOITE o "hoje" já é o dia seguinte (e
//                                         00:xx < 22:00 → 400): o PDF do relatório das 22h de ONTEM
//                                         sai com {"enviar":true,"so_pdf":true,"dia":"…",
//                                         "ate":"22:00"} — o mesmo corte do texto
// Não existe ação de texto livre: a função só fala a avaliação.
//
// PDF (AVALIACAO_DIARIA_PDF, padrão 'sim', lido A CADA requisição; 'nao' desliga):
//   - é gerado ANTES do envio (puro, sem rede): se falhar, o texto sai SEM a linha "PDF abaixo"
//     (e, com AVALIACAO_DIARIA_MENSAGEM=curta, sai a COMPLETA no lugar do aviso);
//   - só é enviado DEPOIS que o texto saiu; falha no PDF NÃO derruba o envio: a linha fica
//     'enviado', pdf_enviado=false e erro='pdf: <motivo>'. Nada é postado no grupo sobre o erro.
//     Com o aviso curto já no grupo ("Confira abaixo"), a resposta traz aviso_curto_sem_pdf e o
//     corpo do "so_pdf" para mandar o PDF que faltou (reenviar_com, de reenvioPdf em ./texto.ts):
//     ele passa pela trava de período sem "forcar". Se o "so_pdf" não conseguir ler o período da
//     linha (reserva gravada na margem da meia-noite), o corpo já leva "forcar":true e a resposta
//     traz nota_reenvio ("forcar" também pula a trava de PDF já enviado: rodar UMA vez);
//   - AUTO-TESTE (próprio número): o PDF NÃO é enviado. O filtro do evolution-webhook
//     (/^\s*teste (autom[aá]tico|de entrega) atenvo\b/i) só olha o TEXTO da mensagem (textOf:
//     conversation/extendedTextMessage); a legenda de documento não passa por ele, e o contato +
//     conversa são criados antes do ramo fromMe — um documento ao próprio número viraria conversa
//     no inbox. No teste o texto sai sem a linha do PDF e a resposta traz pdf_base64 pra conferir.
//
// Travas:
//   - prévia é o padrão (sem "enviar":true nada sai);
//   - kill-switch AVALIACAO_DIARIA_ATIVO (padrão 'nao'), lido A CADA requisição: com 'nao' o envio
//     ao grupo vira status 'bloqueado' (o auto-envio de teste ao próprio número continua);
//   - destino: AVALIACAO_DIARIA_DESTINO só vale se for JID de GRUPO (…@g.us); número de teste =
//     AVALIACAO_DIARIA_TESTE (padrão 555191035329) E igual ao numero_conectado do chip;
//   - remetente validado: ativo, conectado, transporte evolution, sem envio_restrito, papel
//     diferente de 'notificacao' — SEM o bypass do relatório de tráfego;
//   - idempotência por RESERVA: grava 'enviando' ANTES de chamar a Evolution; o índice único
//     (dia, destino) where status in ('enviando','enviado','incerto') faz a 2ª execução
//     simultânea tomar 23505 → 409 sem enviar. Timeout/erro de rede/5xx → 'incerto' (segura o
//     slot; reenviar só com "forcar":true depois de conferir no WhatsApp). HTTP 4xx → 'falhou'
//     (libera o slot). Se a gravação final falhar, a linha fica 'enviando' e continua barrando;
//   - em erro NÃO posta nada no grupo: console.error + 500 + linha na tabela.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { enviadorDe } from '../evolution-send/transporte.ts';
import type { AvaliacaoDados } from './comum.ts';
import {
  type TipoMensagem, CORTE_PADRAO, dataHoraBRT, escolherMensagem, escolherMensagemEnvio, horaCheia, modoMensagem,
  montarAviso, montarTexto, periodoEnviado, problemasFormato, reenvioPdf, travaPeriodo,
} from './texto.ts';
import { montarPdf, nomeArquivoPdf } from './pdf.ts';
import { type ExtrasDia, montarPdfNovo } from './pdf2.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// Remetente padrão: MURILLO CHIP. Número de teste padrão: o próprio MURILLO (555191035329).
const CANAL_PADRAO = '44ed5b38-9020-4c72-8c6a-3146dd454a79';
const NUMERO_TESTE_PADRAO = '555191035329';
/** Prefixo do auto-envio de teste: casa com o filtro do evolution-webhook
 *  (/^\s*teste (autom[aá]tico|de entrega) atenvo\b/i → ignorado_motivo=health_check), então a
 *  mensagem NÃO vira contato/conversa/lead nem saída "humana" no inbox. Só no teste; o grupo
 *  recebe o texto puro. */
const PREFIXO_TESTE = 'Teste de entrega Atenvo — prévia da avaliação diária\n\n';
/** JID de grupo do WhatsApp (novo: 1203…@g.us; antigo: 5551…-1234…@g.us). */
const JID_GRUPO = /^[0-9-]{10,40}@g\.us$/;

const TIMEOUT_ENVIO_MS = 25000;
const CHAVE_SECRET = 'avaliacao_diaria';
const TABELA = 'avaliacao_diaria_envios';
const TAG = '[avaliacao-diaria]';

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });

type Corpo = {
  dia?: unknown; hoje?: unknown; ate?: unknown; enviar?: unknown; destino?: unknown; forcar?: unknown; pdf?: unknown;
  so_pdf?: unknown; legenda_pdf?: unknown; [k: string]: unknown;
};

// CORTE_PADRAO ('22:00', corte dos DADOS do relatório do próprio dia) mora em ./comum.ts: a
// escolha da mensagem curta e a trava do "so_pdf" (./texto.ts) dependem dele.
/** Corte 'HH:MM' de 00:01 a 23:59 (o banco recusa '00:00' e segundos; '24:00' seria o dia inteiro). */
const HORA_CORTE = /^([01]\d|2[0-3]):[0-5]\d$/;

type Canal = {
  id: string; nome_interno: string; transporte: string | null; instancia_externa: string | null;
  cloud_phone_number_id: string | null; status_integracao: string; ativo: boolean; envio_restrito: boolean;
  papel: string | null; numero_conectado: string | null;
};

type Status = 'previa' | 'bloqueado' | 'enviando' | 'enviado' | 'incerto' | 'falhou' | 'substituido';

type Registro = {
  dia: string; destino: string | null; canal_id: string; status: Status;
  texto?: string | null; id_mensagem?: string | null; erro?: string | null;
};

type Config = {
  canalId: string;
  destino: string | null;      // JID de grupo válido, ou null
  destinoInvalido: boolean;    // havia valor, mas não é JID de grupo
  ativo: boolean;
  numeroTeste: string;
  pdf: boolean;                // AVALIACAO_DIARIA_PDF (padrão 'sim'): manda o PDF depois do texto
  mensagem: TipoMensagem;      // AVALIACAO_DIARIA_MENSAGEM (padrão 'completa'): 'curta' = só o aviso antes do PDF
};

// ————— helpers —————

const soDigitos = (s: string) => s.replace(/\D/g, '');

/** Config lida A CADA requisição: um `secrets set AVALIACAO_DIARIA_ATIVO=nao` de emergência vale
 *  na hora, sem depender de o worker quente ser reciclado. */
function lerConfig(): Config {
  const canalId = (Deno.env.get('AVALIACAO_DIARIA_CANAL') ?? '').trim() || CANAL_PADRAO;
  const destinoBruto = (Deno.env.get('AVALIACAO_DIARIA_DESTINO') ?? '').trim();
  const destinoOk = JID_GRUPO.test(destinoBruto);
  return {
    canalId,
    destino: destinoOk ? destinoBruto : null,
    destinoInvalido: destinoBruto.length > 0 && !destinoOk,
    ativo: (Deno.env.get('AVALIACAO_DIARIA_ATIVO') ?? 'nao').trim().toLowerCase() === 'sim',
    numeroTeste: soDigitos(Deno.env.get('AVALIACAO_DIARIA_TESTE') ?? '') || NUMERO_TESTE_PADRAO,
    pdf: (Deno.env.get('AVALIACAO_DIARIA_PDF') ?? 'sim').trim().toLowerCase() !== 'nao',
    mensagem: modoMensagem(Deno.env.get('AVALIACAO_DIARIA_MENSAGEM')),
  };
}

/**
 * Formato do PDF (AVALIACAO_DIARIA_PDF_FORMATO, lido a cada requisição): 'novo' = o relatório com gráficos
 * (./pdf2.ts, 7 páginas — pedido do dono em 16/11); qualquer outro valor = o PDF de sempre (./pdf.ts).
 * Padrão 'antigo': publicar o código não muda nada até o dono confirmar e o secret ser trocado.
 */
const formatoPdf = (): 'novo' | 'antigo' => ((Deno.env.get('AVALIACAO_DIARIA_PDF_FORMATO') ?? '').trim().toLowerCase() === 'novo' ? 'novo' : 'antigo');

/**
 * PDF do dia. No formato novo busca os dados extras (RPC avaliacao_diaria_extras, mesma janela dos dados
 * principais). Se algo falhar (RPC, desenho, página que não coube), cai no PDF de sempre e deixa o motivo
 * no log: o grupo nunca fica sem relatório por causa do formato novo.
 */
async function gerarPdfDoDia(admin: any, dados: AvaliacaoDados): Promise<Uint8Array> {
  if (formatoPdf() === 'novo') {
    try {
      const { data, error } = await admin.rpc('avaliacao_diaria_extras', dados.ate ? { p_dia: dados.dia, p_ate: dados.ate } : { p_dia: dados.dia });
      if (error) throw new Error(`RPC avaliacao_diaria_extras: ${error.message}`);
      if (!data) throw new Error('RPC avaliacao_diaria_extras devolveu vazio');
      return await montarPdfNovo(dados, data as ExtrasDia);
    } catch (e) {
      console.error(TAG, 'PDF no formato novo falhou; usando o formato de sempre:', (e as Error)?.message ?? e);
    }
  }
  return await montarPdf(dados);
}

/** Uint8Array → base64 (em blocos: String.fromCharCode(...grande) estoura a pilha). */
function paraBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Comparação em tempo constante (o secret não vaza por tempo de resposta). */
function iguais(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  if (ea.length !== eb.length || ea.length === 0) return false;
  let r = 0;
  for (let i = 0; i < ea.length; i++) r |= ea[i] ^ eb[i];
  return r === 0;
}

/** Agora no fuso de Brasília: dia 'AAAA-MM-DD' e hora 'HH:MM' (00–23), do MESMO instante. */
function agoraBRT(): { dia: string; hora: string } {
  return dataHoraBRT(new Date());
}

/** Hoje no fuso de Brasília, 'AAAA-MM-DD'. */
function hojeBRT(): string {
  return agoraBRT().dia;
}

/** Ontem em Brasília — só para registrar falha antes da RPC (a RPC calcula o seu). */
function ontemBRT(): string {
  const d = new Date(`${hojeBRT()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** 'AAAA-MM-DD' que existe no calendário (recusa 2026-02-31). */
function dataValida(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Whitelist de destino: o JID de grupo configurado OU o número de teste — que precisa ser
 * AVALIACAO_DIARIA_TESTE (secret) E o numero_conectado do chip (o campo do banco é editável pela
 * UI; sozinho não basta). Qualquer outro → null (a função não vira um enviador aberto).
 */
function resolverDestino(bruto: string, cfg: Config, numeroChip: string | null):
  { destino: string; teste: boolean } | null {
  const d = bruto.trim();
  if (!d) return null;
  if (/^\+?\d{10,15}(@s\.whatsapp\.net)?$/.test(d)) {
    const alvo = soDigitos(d.replace(/@.*$/, ''));
    const chip = soDigitos(numeroChip ?? '');
    return alvo === cfg.numeroTeste && alvo === chip ? { destino: alvo, teste: true } : null;
  }
  if (cfg.destino && d === cfg.destino) return { destino: cfg.destino, teste: false };
  return null;
}

/** Motivo pelo qual o canal NÃO pode enviar (null = pode). Sem bypass de envio_restrito. */
function motivoCanalInvalido(c: Canal | null, canalId: string): string | null {
  if (!c) return `canal remetente ${canalId} não encontrado`;
  if (c.id !== canalId) return 'canal remetente diferente do configurado';
  if (!c.ativo) return `canal ${c.nome_interno} está inativo`;
  if (c.status_integracao !== 'conectado') return `canal ${c.nome_interno} não está conectado (${c.status_integracao})`;
  if (c.transporte !== 'evolution') return `canal ${c.nome_interno} não é Evolution (${c.transporte ?? 'nulo'})`;
  if (c.envio_restrito) return `canal ${c.nome_interno} está com envio restrito`;
  if (c.papel === 'notificacao') return `canal ${c.nome_interno} é de notificação`;
  if (!c.instancia_externa) return `canal ${c.nome_interno} sem instância`;
  if (!(Deno.env.get('EVOLUTION_API_URL') ?? '').trim() || !(Deno.env.get('EVOLUTION_API_KEY') ?? '').trim()) {
    return 'Evolution não configurada (EVOLUTION_API_URL/EVOLUTION_API_KEY)';
  }
  return null;
}

/** A Evolution não tem timeout próprio (evolution.ts não aceita signal): corrida com relógio.
 *  O fetch NÃO é abortado — por isso timeout vira 'incerto', nunca 'falhou'. */
async function comTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const relogio = new Promise<never>((_, rej) => {
    t = setTimeout(() => rej(new Error(`tempo esgotado (${ms / 1000}s) — a mensagem PODE ter saído`)), ms);
  });
  try {
    return await Promise.race([p, relogio]);
  } finally {
    clearTimeout(t);
  }
}

/** Só um HTTP 4xx explícito da Evolution prova que NADA saiu (evolution.ts lança "HTTP <status>: …").
 *  Timeout, erro de rede e 5xx podem ter enviado → 'incerto'. */
const falhaDefinitiva = (erro: string): boolean => /^HTTP 4\d\d\b/.test(erro);

// O generic default do createClient não unifica com o instanciado — por isso `any` aqui.
// deno-lint-ignore no-explicit-any
async function lerCanal(admin: any, canalId: string): Promise<Canal | null> {
  const { data, error } = await admin.from('canais')
    .select('id, nome_interno, transporte, instancia_externa, cloud_phone_number_id, status_integracao, ativo, envio_restrito, papel, numero_conectado')
    .eq('id', canalId).maybeSingle();
  if (error) throw new Error(`leitura do canal: ${error.message}`);
  return (data as Canal | null) ?? null;
}

/**
 * Resultado do PDF na linha do envio (que continua 'enviado'). As colunas pdf_* vêm da migration
 * 20261028200000; se faltarem (tabela de uma versão anterior), ao menos o motivo fica em `erro`.
 */
// deno-lint-ignore no-explicit-any
async function registrarPdf(admin: any, id: string, enviado: boolean, idMensagem: string | null, erro: string | null): Promise<boolean> {
  const campos: Record<string, unknown> = { pdf_enviado: enviado, pdf_id_mensagem: idMensagem };
  if (erro) campos.erro = erro.slice(0, 1000);
  const { error } = await admin.from(TABELA).update(campos).eq('id', id);
  if (!error) return true;
  console.error(TAG, 'falha ao registrar o PDF:', error.message);
  if (erro) {
    const { error: e2 } = await admin.from(TABELA).update({ erro: erro.slice(0, 1000) }).eq('id', id);
    if (e2) console.error(TAG, 'falha ao registrar o erro do PDF:', e2.message);
  }
  return false;
}

// deno-lint-ignore no-explicit-any
async function registrar(admin: any, r: Registro): Promise<boolean> {
  const { error } = await admin.from(TABELA).insert({
    dia: r.dia, destino: r.destino, canal_id: r.canal_id, status: r.status,
    texto: r.texto ?? null, id_mensagem: r.id_mensagem ?? null, erro: r.erro ? r.erro.slice(0, 1000) : null,
  });
  if (error) {
    console.error(TAG, 'falha ao registrar', r.status, error.message);
    return false;
  }
  return true;
}

/**
 * SÓ O PDF ({"enviar":true,"so_pdf":true}): manda o PDF de um dia cujo TEXTO já saiu ao destino.
 * Exige a linha 'enviado' de (dia, destino) — no máximo uma, pelo índice único — com pdf_enviado
 * diferente de true (ou "forcar":true). NÃO chama sendText. Não grava linha nova: o resultado vai
 * nas colunas pdf_* da linha do texto, pelo mesmo registrarPdf do envio normal.
 * O PDF tem de cobrir o MESMO período do texto que saiu (ateDados = corte do PDF, null = dia
 * inteiro, contra o corte anunciado no texto gravado na linha): período diferente → 409, salvo
 * "forcar":true. Ex.: depois da meia-noite, o PDF do relatório das 22h de ontem pedido sem "ate"
 * sairia do dia inteiro, com números que não batem com o "até 22h" do texto.
 * Trava contra duas chamadas juntas: antes de enviar, marca pdf_enviado=true SÓ se ele ainda
 * estiver como foi lido (compare-and-set); a 2ª chamada não acha a linha e toma 409. Se a
 * função morrer no meio, a linha fica pdf_enviado=true sem pdf_id_mensagem (falha fechada:
 * conferir no WhatsApp e reenviar com "forcar":true).
 */
async function enviarSoPdf(
  // deno-lint-ignore no-explicit-any
  admin: any, canal: Canal, cfg: Config, dia: string, destino: string,
  pdf: Uint8Array | null, erroPdf: string | null, nomePdf: string, forcar: boolean, ateDados: string | null,
  legenda?: string,
): Promise<Response> {
  if (!cfg.pdf) return json({ error: 'so_pdf: PDF desligado (AVALIACAO_DIARIA_PDF=nao)', dia }, 409);
  if (!pdf) {
    const erro = `so_pdf: PDF falhou ao gerar — ${erroPdf ?? 'sem bytes'}`;
    console.error(TAG, erro);
    return json({ error: erro, dia }, 500);
  }
  const { data: linha, error: erroLinha } = await admin.from(TABELA)
    .select('id, status, id_mensagem, texto, pdf_enviado, pdf_id_mensagem, criado_em')
    .eq('dia', dia).eq('destino', destino).eq('status', 'enviado')
    .maybeSingle();
  if (erroLinha) {
    const erro = `so_pdf: não deu para conferir o envio do texto: ${erroLinha.message}`;
    console.error(TAG, erro);
    return json({ error: erro, dia }, 500);
  }
  if (!linha) {
    return json({
      error: 'so_pdf: não há texto enviado (status enviado) para este dia e destino — o PDF só vai depois do texto',
      motivo: 'sem_texto_enviado', dia, destino,
    }, 409);
  }
  const { texto: textoEnviado, ...resumoLinha } = linha;
  if (linha.pdf_enviado === true && !forcar) {
    return json({
      error: `so_pdf: o PDF deste dia já foi enviado (linha ${linha.id}); reenviar só com "forcar":true`,
      motivo: 'pdf_ja_enviado', dia, destino, linha: resumoLinha,
    }, 409);
  }
  // mesmo período da mensagem que saiu: o "até 22h" da completa, ou — no aviso curto, que não diz
  // o período — o deduzido do horário da linha (periodoEnviado em ./texto.ts) contra o corte deste PDF
  const enviado = periodoEnviado(textoEnviado, linha.criado_em, dia);
  const trava = forcar ? null : travaPeriodo(enviado, ateDados);
  const periodo = (a: string | null) => (a ? `até ${a}` : 'do dia inteiro');
  if (trava === 'periodo_diferente' && enviado.conhecido) {
    const ateEnviado = enviado.ate;
    return json({
      error: `so_pdf: o texto enviado é ${periodo(ateEnviado)}, mas este PDF seria ${periodo(ateDados)}; ` +
        (ateEnviado ? `peça com "ate":"${ateEnviado}"` : 'peça sem "ate"') + ' (ou "forcar":true)',
      motivo: 'periodo_diferente', dia, destino, ate_texto: ateEnviado, ate_pdf: ateDados, fonte_periodo: enviado.fonte,
    }, 409);
  }
  // aviso curto sem como saber o período: falha fechada (conferir no grupo e mandar com "forcar":true)
  if (trava === 'periodo_incerto' && !enviado.conhecido) {
    return json({
      error: `so_pdf: não dá para saber o período da mensagem enviada (${enviado.detalhe}); ` +
        `este PDF seria ${periodo(ateDados)} — conferir e reenviar com "forcar":true`,
      motivo: 'periodo_incerto', dia, destino, ate_pdf: ateDados,
    }, 409);
  }
  // compare-and-set: só reserva se pdf_enviado ainda for o valor lido
  let reserva = admin.from(TABELA).update({ pdf_enviado: true }).eq('id', linha.id).eq('status', 'enviado');
  reserva = linha.pdf_enviado == null ? reserva.is('pdf_enviado', null) : reserva.eq('pdf_enviado', linha.pdf_enviado);
  const { data: reservada, error: erroReserva } = await reserva.select('id');
  if (erroReserva) {
    const erro = `so_pdf: não deu para reservar o envio do PDF: ${erroReserva.message}`;
    console.error(TAG, erro);
    return json({ error: erro, dia }, 500);
  }
  if (!Array.isArray(reservada) || reservada.length !== 1) {
    return json({ error: 'so_pdf: outra execução mexeu nesta linha ao mesmo tempo; conferir antes de tentar de novo', dia }, 409);
  }

  try {
    const sentPdf = await comTimeout(
      enviadorDe(canal).sendMedia(destino, 'document', 'application/pdf', paraBase64(pdf), nomePdf, legenda),
      TIMEOUT_ENVIO_MS,
    );
    const idPdf = sentPdf?.key?.id ?? null;
    const ok = await registrarPdf(admin, linha.id, true, idPdf, null);
    return json({
      ok: true, so_pdf: true, enviado: true, dia, destino, linha: linha.id, reenvio: linha.pdf_enviado === true,
      pdf: { enviado: true, id_mensagem: idPdf, nome_arquivo: nomePdf, registrado: ok },
    });
  } catch (e) {
    const erro = `pdf: ${(e as Error)?.message ?? 'erro desconhecido'}`;
    console.error(TAG, 'so_pdf: o PDF falhou:', erro);
    await registrarPdf(admin, linha.id, false, null, erro);
    return json({ error: erro, so_pdf: true, dia, destino, linha: linha.id, pdf: { enviado: false, erro } }, 500);
  }
}

// ————— handler —————

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'use POST' }, 405);

  const cfg = lerConfig();
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  // auth por secret próprio (cron sem JWT)
  const secretHeader = req.headers.get('x-avaliacao-secret') ?? '';
  const { data: wc, error: erroWc } = await admin.from('webhook_config').select('secret').eq('chave', CHAVE_SECRET).maybeSingle();
  if (erroWc) console.error(TAG, 'leitura do webhook_config falhou:', erroWc.message);
  else if (!wc?.secret) console.error(TAG, `webhook_config sem a chave '${CHAVE_SECRET}' (migration 20261028200000 aplicada?)`);
  if (!wc?.secret || !iguais(secretHeader, String(wc.secret))) return json({ error: 'unauthorized' }, 401);

  const lido = await req.json().catch(() => ({}));
  const body: Corpo = lido && typeof lido === 'object' && !Array.isArray(lido) ? lido as Corpo : {};
  if ('texto' in body || 'acao' in body) return json({ error: 'texto livre e ações não são aceitos nesta função' }, 400);
  if (body.dia != null && (typeof body.dia !== 'string' || !dataValida(body.dia))) {
    return json({ error: 'dia deve ser uma data AAAA-MM-DD' }, 400);
  }
  if (body.destino != null && typeof body.destino !== 'string') return json({ error: 'destino deve ser texto' }, 400);
  // legenda do documento PDF (aviso pontual, ex.: reenvio de um dia atrasado); o texto da avaliação não muda
  if (body.legenda_pdf != null && (typeof body.legenda_pdf !== 'string' || !body.legenda_pdf.trim() || body.legenda_pdf.length > 500)) {
    return json({ error: 'legenda_pdf deve ser texto de 1 a 500 caracteres' }, 400);
  }
  const legendaPdf = typeof body.legenda_pdf === 'string' ? body.legenda_pdf.trim() : undefined;
  // "hoje":true → relatório do PRÓPRIO dia até o corte ("ate", padrão 22:00)
  if (body.hoje != null && typeof body.hoje !== 'boolean') return json({ error: 'hoje deve ser true ou false' }, 400);
  const hoje = body.hoje === true;
  if (hoje && body.dia != null) return json({ error: 'use "dia" OU "hoje":true, não os dois' }, 400);
  const enviar = body.enviar === true;
  const forcar = body.forcar === true;
  const querPdf = body.pdf === true;
  const soPdf = body.so_pdf === true;
  if (soPdf && !enviar) return json({ error: '"so_pdf":true só vale junto com "enviar":true' }, 400);
  // "ate" vale com "hoje":true; com "dia", só na PRÉVIA ou no so_pdf (refazer o PDF do relatório
  // das 22h com o MESMO corte do texto que saiu). Envio normal de "dia" é sempre o dia inteiro.
  if (body.ate != null && !hoje && (body.dia == null || (enviar && !soPdf))) {
    return json({
      error: '"ate" só vale com "hoje":true, ou com "dia" na prévia ou no "so_pdf" (envio de "dia" é sempre o dia inteiro)',
    }, 400);
  }
  if (body.ate != null && (typeof body.ate !== 'string' || !HORA_CORTE.test(body.ate) || body.ate === '00:00')) {
    return json({ error: 'ate deve ser um horário HH:MM entre 00:01 e 23:59 (ex.: "22:00")' }, 400);
  }
  const agora = agoraBRT();
  const ate: string | null = (body.ate as string | undefined) ?? (hoje ? CORTE_PADRAO : null);
  const diaPedido = hoje ? agora.dia : (body.dia as string | undefined) ?? null;

  // Envio de HOJE só pelo caminho "hoje":true e só depois do corte (a janela 00:00–corte já
  // fechou). Sem "hoje", só dia JÁ ENCERRADO: hoje (parcial) ou futuro (zeros) iria pro grupo
  // como relatório "válido" e o slot (dia, grupo) bloquearia o envio certo.
  if (enviar && hoje && ate && agora.hora < ate) {
    return json({
      error: `o relatório de hoje só pode ser enviado a partir das ${ate} (agora são ${agora.hora} em Brasília)`,
    }, 400);
  }
  if (enviar && !hoje && diaPedido && diaPedido >= agora.dia) {
    return json({
      error: `só dias já encerrados podem ser enviados (dia < hoje em Brasília, ${agora.dia}); ` +
        'o relatório de hoje sai com "hoje":true depois do corte',
    }, 400);
  }

  // PRÉVIA de hoje ANTES do corte: o corte efetivo vira AGORA. Com o corte no futuro, os números
  // do dia iriam só até agora, mas o texto diria "até 22h" — e o dia anterior (só para os
  // alertas), contado até 22:00, faria a "poucas entradas" disparar à toa. Envio nunca chega
  // aqui antes do corte (400 acima).
  const parcial = !enviar && ate != null && diaPedido === agora.dia && agora.hora < ate;
  const ateRpc = parcial ? (agora.hora > '00:00' ? agora.hora : '00:01') : ate;

  // 1) números + PDF + texto (sem rede externa)
  let dados: AvaliacaoDados;
  let textoCompleto: string;  // a mensagem longa (montarTexto), com a linha do PDF quando o PDF vai junto
  let textoSemPdf: string;    // auto-teste e PDF desligado/falho: sem a linha "PDF abaixo"
  let aviso: string;          // a mensagem curta (montarAviso)
  let mensagem: TipoMensagem; // o que o GRUPO recebe nesta config (escolherMensagem)
  let texto: string;          // o texto do GRUPO: aviso (curta) ou textoCompleto (completa)
  let ateMensagem: string | null; // corte do relatório que o envio de verdade usaria
  let pdf: Uint8Array | null = null;
  let erroPdf: string | null = null;
  try {
    // p_ate só com corte (a assinatura com p_ate vem da migration 20261029230000)
    const { data, error } = await admin.rpc('avaliacao_diaria_dados', ateRpc ? { p_dia: diaPedido, p_ate: ateRpc } : { p_dia: diaPedido });
    if (error) throw new Error(`RPC avaliacao_diaria_dados: ${error.message}`);
    if (!data) throw new Error('RPC avaliacao_diaria_dados devolveu vazio');
    dados = data as AvaliacaoDados;
    // PDF antes do texto: se não gerar, o texto não promete "PDF abaixo". Falha aqui não derruba nada.
    if (cfg.pdf || querPdf) {
      try {
        pdf = await gerarPdfDoDia(admin, dados);
      } catch (e) {
        erroPdf = (e as Error)?.message ?? 'erro desconhecido';
        console.error(TAG, 'PDF falhou ao gerar:', erroPdf);
      }
    }
    textoCompleto = montarTexto(dados, { comPdf: cfg.pdf && !!pdf });
    textoSemPdf = cfg.pdf && pdf ? montarTexto(dados, { comPdf: false }) : textoCompleto;
    aviso = montarAviso(dados);
    // na prévia parcial (antes do corte) vale o corte PEDIDO, o que o envio de verdade usará
    ateMensagem = parcial ? ate : (dados.ate ?? null);
    // curta só com o PDF indo junto e corte padrão/dia inteiro; senão a completa (ver escolherMensagem)
    mensagem = escolherMensagem({ modo: cfg.mensagem, pdfOk: cfg.pdf && !!pdf, teste: false, ate: ateMensagem });
    texto = mensagem === 'curta' ? aviso : textoCompleto;
    const prob = [...new Set([texto, textoCompleto, textoSemPdf])].flatMap((t) => problemasFormato(t));
    if (prob.length) throw new Error(`formato WhatsApp inválido: ${prob[0]}`);
  } catch (e) {
    const erro = (e as Error)?.message ?? 'erro desconhecido';
    console.error(TAG, 'FALHOU ao gerar:', erro);
    if (enviar) {
      await registrar(admin, {
        dia: diaPedido ?? ontemBRT(), destino: cfg.destino, canal_id: cfg.canalId, status: 'falhou', erro: soPdf ? `so_pdf: ${erro}` : erro,
      });
    }
    return json({ error: erro }, 500);
  }

  let canal: Canal | null;
  try {
    canal = await lerCanal(admin, cfg.canalId);
  } catch (e) {
    const erro = (e as Error)?.message ?? 'erro';
    console.error(TAG, erro);
    if (enviar) {
      await registrar(admin, {
        dia: dados.dia, destino: cfg.destino, canal_id: cfg.canalId, status: 'falhou',
        ...(soPdf ? { erro: `so_pdf: ${erro}` } : { texto, erro }),
      });
    }
    return json({ error: erro }, 500);
  }

  const avisoDestino = cfg.destinoInvalido
    ? 'AVALIACAO_DIARIA_DESTINO não é um JID de grupo (…@g.us) — ignorado; envio ao grupo fica recusado'
    : null;
  if (avisoDestino) console.error(TAG, avisoDestino);

  const nomePdf = nomeArquivoPdf(dados);
  const resumoPdf = { ativo: cfg.pdf, gerado: !!pdf, nome_arquivo: nomePdf, bytes: pdf?.length ?? null, ...(erroPdf ? { erro: erroPdf } : {}) };

  // 2) PRÉVIA (padrão): devolve o texto (e o PDF com "pdf":true) e registra; não chama a Evolution.
  //    texto = o que o GRUPO receberia nesta config (aviso curto ou completa); texto_completo = a
  //    mensagem longa; mensagem = qual das duas ('curta'|'completa'); mensagem_config = o secret.
  if (!enviar) {
    const registrado = await registrar(admin, { dia: dados.dia, destino: cfg.destino, canal_id: cfg.canalId, status: 'previa', texto });
    return json({
      ok: true, previa: true, dia: dados.dia, ate: dados.ate ?? null, texto, texto_completo: textoCompleto,
      mensagem, mensagem_config: cfg.mensagem, dados,
      ...(parcial
        ? {
          parcial: true, ate_pedido: ate,
          aviso_parcial: `prévia parcial: dados de hoje só até agora (${ateRpc}); ` +
            `o relatório até ${ate} terá números maiores`,
        }
        : {}),
      destino_configurado: cfg.destino,
      ...(avisoDestino ? { aviso: avisoDestino } : {}),
      canal: canal ? { nome: canal.nome_interno, status: canal.status_integracao } : null,
      envio_ativo: cfg.ativo, registrado, pdf: resumoPdf,
      ...(querPdf && pdf ? { pdf_base64: paraBase64(pdf), nome_arquivo: nomePdf } : {}),
    });
  }

  // 3) ENVIO — ordem: destino → kill-switch → remetente → reserva do slot → Evolution
  //    (so_pdf: destino → kill-switch → remetente → linha 'enviado' do texto → PDF; ver enviarSoPdf)
  const bruto = (typeof body.destino === 'string' ? body.destino.trim() : '') || (cfg.destino ?? '');
  if (!bruto) return json({ error: avisoDestino ?? 'destino não configurado (AVALIACAO_DIARIA_DESTINO)' }, 400);
  const alvo = resolverDestino(bruto, cfg, canal?.numero_conectado ?? null);
  if (!alvo) return json({ error: 'destino não permitido: só o grupo configurado ou o número de teste do chip' }, 400);

  // texto DESTE envio (é o que a linha grava): grupo → o da config (curta/completa); auto-teste →
  // SEMPRE a completa sem a linha do PDF (o PDF não vai ao próprio número — ver cabeçalho), nunca o aviso.
  // A curta só sai se o "so_pdf" puder ler depois o período pelo horário da linha (escolherMensagemEnvio).
  const mensagemEnvio = escolherMensagemEnvio({
    modo: cfg.mensagem, pdfOk: cfg.pdf && !!pdf, teste: alvo.teste, ate: ateMensagem, dia: dados.dia, agora: new Date(),
  });
  const textoEnvio = alvo.teste ? PREFIXO_TESTE + textoSemPdf : mensagemEnvio === 'curta' ? aviso : textoCompleto;

  // SÓ O PDF: o número de teste nunca recebe PDF (o webhook só ignora TEXTO de teste)
  if (soPdf && alvo.teste) {
    return json({ error: 'so_pdf: o número de teste não recebe PDF (o webhook só ignora TEXTO de teste)' }, 400);
  }

  // kill-switch: ao grupo só com AVALIACAO_DIARIA_ATIVO=sim (teste no próprio número passa)
  if (!alvo.teste && !cfg.ativo) {
    if (soPdf) {
      const registrado = await registrar(admin, {
        dia: dados.dia, destino: alvo.destino, canal_id: cfg.canalId, status: 'bloqueado',
        erro: 'so_pdf: AVALIACAO_DIARIA_ATIVO diferente de sim (kill-switch)',
      });
      return json({ ok: false, bloqueado: true, so_pdf: true, motivo: 'AVALIACAO_DIARIA_ATIVO=nao', dia: dados.dia, registrado });
    }
    const registrado = await registrar(admin, {
      dia: dados.dia, destino: alvo.destino, canal_id: cfg.canalId, status: 'bloqueado', texto: textoEnvio,
      erro: 'AVALIACAO_DIARIA_ATIVO diferente de sim (kill-switch)',
    });
    return json({ ok: false, bloqueado: true, motivo: 'AVALIACAO_DIARIA_ATIVO=nao', dia: dados.dia, mensagem: mensagemEnvio, registrado });
  }

  // remetente
  const invalido = motivoCanalInvalido(canal, cfg.canalId);
  if (invalido) {
    console.error(TAG, 'remetente inválido:', invalido);
    await registrar(admin, {
      dia: dados.dia, destino: alvo.destino, canal_id: cfg.canalId, status: 'falhou',
      ...(soPdf ? { erro: `so_pdf: ${invalido}` } : { texto: textoEnvio, erro: invalido }),
    });
    return json({ error: invalido }, 500);
  }

  if (soPdf) {
    return await enviarSoPdf(
      admin, canal!, cfg, dados.dia, alvo.destino, pdf, erroPdf, nomePdf, forcar, horaCheia(dados.ate), legendaPdf,
    );
  }

  // slot já ocupado? (no máximo 1 linha: índice único parcial)
  const { data: ja, error: erroJa } = await admin.from(TABELA)
    .select('id, status, id_mensagem, erro, criado_em')
    .eq('dia', dados.dia).eq('destino', alvo.destino).in('status', ['enviando', 'enviado', 'incerto'])
    .maybeSingle();
  if (erroJa) {
    const erro = `não deu para conferir envio anterior: ${erroJa.message}`;
    console.error(TAG, erro);
    await registrar(admin, { dia: dados.dia, destino: alvo.destino, canal_id: cfg.canalId, status: 'falhou', texto: textoEnvio, erro });
    return json({ error: erro }, 500);
  }
  if (ja && !forcar) {
    const erro = `já ${ja.status} para este dia e destino (linha ${ja.id}); reenviar só com "forcar":true`;
    await registrar(admin, { dia: dados.dia, destino: alvo.destino, canal_id: cfg.canalId, status: 'bloqueado', texto: textoEnvio, erro });
    return json({ error: erro, ja_enviado: ja, dia: dados.dia }, 409);
  }
  if (ja && forcar) {
    // libera SÓ a linha lida aqui (e só se ela não mudou): dois "forcar" simultâneos não se
    // atropelam — o segundo toma 23505 na reserva abaixo.
    const nota = `substituído por reenvio forçado em ${new Date().toISOString()}`;
    const { error } = await admin.from(TABELA)
      .update({ status: 'substituido', erro: [ja.erro, nota].filter(Boolean).join(' | ').slice(0, 1000) })
      .eq('id', ja.id).eq('status', ja.status);
    if (error) {
      const erro = `não deu para liberar o envio anterior: ${error.message}`;
      console.error(TAG, erro);
      return json({ error: erro }, 500);
    }
  }

  // RESERVA antes de enviar: é o índice único que impede a 2ª MENSAGEM, não só a 2ª linha.
  const { data: reserva, error: erroReserva } = await admin.from(TABELA)
    .insert({ dia: dados.dia, destino: alvo.destino, canal_id: cfg.canalId, status: 'enviando', texto: textoEnvio })
    .select('id, criado_em').single();
  if (erroReserva || !reserva?.id) {
    if (erroReserva?.code === '23505') {
      await registrar(admin, {
        dia: dados.dia, destino: alvo.destino, canal_id: cfg.canalId, status: 'bloqueado', texto: textoEnvio,
        erro: 'outra execução reservou este dia e destino ao mesmo tempo',
      });
      return json({ error: 'outra execução já está enviando este dia a este destino', dia: dados.dia }, 409);
    }
    const erro = `não deu para reservar o envio: ${erroReserva?.message ?? 'sem id'}`;
    console.error(TAG, erro);
    return json({ error: erro }, 500);
  }
  const reservaId = reserva.id as string;

  let idMensagem: string | null;
  let registrado: boolean;
  try {
    const sent = await comTimeout(enviadorDe(canal!).sendText(alvo.destino, textoEnvio), TIMEOUT_ENVIO_MS);
    idMensagem = sent?.key?.id ?? null;
    const { error } = await admin.from(TABELA).update({ status: 'enviado', id_mensagem: idMensagem }).eq('id', reservaId);
    // se falhar, a linha fica 'enviando' e continua segurando o slot (falha fechada)
    if (error) console.error(TAG, 'enviado, mas falhou ao registrar (linha segue enviando):', error.message);
    registrado = !error;
  } catch (e) {
    const erro = (e as Error)?.message ?? 'erro desconhecido';
    const status: Status = falhaDefinitiva(erro) ? 'falhou' : 'incerto';
    console.error(TAG, `FALHOU no envio (${status}):`, erro);
    const { error } = await admin.from(TABELA).update({ status, erro: erro.slice(0, 1000) }).eq('id', reservaId);
    if (error) console.error(TAG, 'falha ao registrar erro do envio (linha segue enviando):', error.message);
    return json({
      error: erro, status_envio: status, dia: dados.dia,
      ...(status === 'incerto'
        ? { aviso: 'a mensagem PODE ter saído: conferir no WhatsApp e só então reenviar com "forcar":true' }
        : {}),
    }, 500);
  }

  // 4) PDF — só depois que o texto saiu. Falha aqui NÃO derruba o envio (a linha segue 'enviado').
  let resultadoPdf: Record<string, unknown>;
  if (alvo.teste) {
    resultadoPdf = { enviado: false, motivo: 'auto-teste: PDF não vai ao próprio número (o webhook só ignora TEXTO de teste)' };
  } else if (!cfg.pdf) {
    resultadoPdf = { enviado: false, motivo: 'AVALIACAO_DIARIA_PDF=nao' };
  } else if (!pdf) {
    const erro = `pdf: falhou ao gerar — ${erroPdf ?? 'sem bytes'}`;
    await registrarPdf(admin, reservaId, false, null, erro);
    resultadoPdf = { enviado: false, erro };
  } else {
    try {
      const sentPdf = await comTimeout(
        enviadorDe(canal!).sendMedia(alvo.destino, 'document', 'application/pdf', paraBase64(pdf), nomePdf, legendaPdf),
        TIMEOUT_ENVIO_MS,
      );
      const idPdf = sentPdf?.key?.id ?? null;
      const ok = await registrarPdf(admin, reservaId, true, idPdf, null);
      resultadoPdf = { enviado: true, id_mensagem: idPdf, nome_arquivo: nomePdf, registrado: ok };
    } catch (e) {
      const erro = `pdf: ${(e as Error)?.message ?? 'erro desconhecido'}`;
      console.error(TAG, 'texto entregue, mas o PDF falhou:', erro);
      await registrarPdf(admin, reservaId, false, null, erro);
      resultadoPdf = { enviado: false, erro };
      if (mensagemEnvio === 'curta') {
        // o aviso curto já disse "Confira abaixo": o PDF tem de ir pelo "so_pdf", com o MESMO corte
        // ("hoje" só até a meia-noite; depois dela, "dia" + "ate"). Se o "so_pdf" não conseguir ler o
        // período desta linha (criado_em da reserva na margem da meia-noite), o corpo leva
        // "forcar":true + nota (reenvioPdf em ./texto.ts) — senão daria 409 periodo_incerto.
        const reenvio = reenvioPdf({ dia: dados.dia, ate: dados.ate, hoje, texto: textoEnvio, criadoEm: reserva.criado_em });
        console.error(TAG, 'o aviso curto saiu SEM o PDF; reenviar o PDF com', JSON.stringify(reenvio));
        resultadoPdf = {
          ...resultadoPdf, aviso_curto_sem_pdf: true, reenviar_com: reenvio.reenviar_com,
          ...(reenvio.nota ? { nota_reenvio: reenvio.nota } : {}),
        };
      }
    }
  }

  return json({
    ok: true, enviado: true, dia: dados.dia, ate: dados.ate ?? null, destino: alvo.destino, teste: alvo.teste, reenvio: !!ja,
    mensagem: mensagemEnvio, id_mensagem: idMensagem, registrado, pdf: resultadoPdf,
    // no auto-teste o PDF volta na resposta pra conferência (não foi enviado)
    ...(alvo.teste && pdf ? { pdf_base64: paraBase64(pdf), nome_arquivo: nomePdf } : {}),
  });
});
