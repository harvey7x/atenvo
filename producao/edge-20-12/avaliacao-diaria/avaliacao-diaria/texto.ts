// avaliacao-diaria/texto.ts — monta a MENSAGEM de WhatsApp da AVALIAÇÃO DIÁRIA a partir do JSON
// de public.avaliacao_diaria_dados(p_dia). Módulo PURO: sem rede, sem Deno.serve, sem env.
// O mesmo código gera a prévia local (previa.ts), os testes e o envio da edge.
//
// Desenho "Painel limpo" (29/10): a mensagem é um RESUMO curto; o detalhe (%, taxas, funil do
// robô, não elegíveis por campanha, atrasadas, lacuna) vai no PDF anexado logo depois.
//
// NÃO ELEGÍVEL (pedido do dono, 29/10): nunca a sigla "NE" na mensagem nem no PDF — sempre "não
// elegível"/"não elegíveis" (cliente que não pode seguir com o processo). O bloco mostra também
// QUEM MARCOU (o robô e cada pessoa; soma = Total) e POR QUÊ (todos os motivos do dia).
//
// SÓ O DIA (decisão do dono, 29/10: "não vamos fazer essas comparações, eles estão se
// confundindo — deixa só referente ao dia"): nenhum número do dia anterior, nenhuma seta,
// nenhuma variação, nenhum nome de outro dia. O relatório das 22h (d.ate = '22:00') cobre o dia
// de 00:00 até o corte e ganha a linha "Dados de hoje até 22h" logo abaixo do título.
//
// Ordem fixa, um bloco por assunto, uma linha em branco entre blocos, sem divisor, itálico,
// legenda ou rodapé:
//   1. 📊 *AVALIAÇÃO DIÁRIA* · quarta, 28/10
//      Dados de hoje até 22h                (só quando há corte; dia inteiro = sem esta linha)
//   2. ⚠️ *ALERTAS* · 1 crítico, 2 de atenção  + um CARTÃO de 2 linhas por alerta
//      (🔴 crítico / 🟠 atenção)   — ou —   🟢 *SEM ALERTAS* · tudo em ordem
//   3. 📥 *ENTRADAS*                         (3 campanhas + Total + "🏆 Melhor: *X*"; entre o Total e o
//      Melhor, "Já estavam no sistema: *N*" quando alguém que já tinha entrado antes voltou pelo
//      anúncio — conta nas entradas, como no Gerenciador de Anúncios; o tráfego de antes vai no PDF)
//   4. 🚫 *NÃO ELEGÍVEIS*                    (3 campanhas + Total) e, com Total > 0, mais 2 blocos:
//      *Quem marcou*  ("🤖 Robô: *40*" sempre 1º, depois cada pessoa com n > 0, n desc → nome)
//      *Por quê*      (todos os motivos com n > 0 somando as campanhas, n desc → ordem fixa)
//   5. 👥 *EQUIPE* · fechados no dia: *11*   (tabela monoespaçada Nome/Recebeu/Fechou, todo mundo aparece)
//   6. 🤖 *ROBÔ*  + "Começaram o fluxo: *159*" + "Terminaram o fluxo: *90*"
//   7. 📎 Relatório completo no PDF abaixo.
//
// O número do dia vai em negrito; nunca "ontem", nunca "vs.". A mensagem não tem nenhuma %:
// % e taxas ficam no PDF.
//
// Alertas: fonte única = listarAlertas(d) do comum.ts (o PDF usa a mesma), que já vem com os
// críticos primeiro. Aqui só se escreve o texto de cada tipo × nível. Nunca se esconde nem se
// junta alerta: um cartão por alerta.
//
// Largura: TODA linha de texto ≤ 37 colunas (emoji = 2), sem exceção ("Sem empréstimo nas 5
// financeiras: *999*" dá 37; rótulo maior é cortado com "…" e o número fica inteiro). A tabela da
// EQUIPE é o único bloco monoespaçado, com 22 colunas (limite 28).
//
// Copy do dono é LITERAL: qualquer mudança de texto aqui passa por prévia + aprovação antes de
// ir pro grupo. Privacidade: só contagens, nomes da EQUIPE e motivos; nada de nome/telefone/CPF
// de cliente (o JSON nem traz isso).
//
// MENSAGEM CURTA (pedido do dono, 29/10, para o envio de 30/10: "o PDF já leva tudo"): com
// AVALIACAO_DIARIA_MENSAGEM=curta o grupo recebe só o AVISO_CURTO (montarAviso) e o PDF logo
// depois. A escolha entre curta e completa é escolherMensagem() (prévia) e escolherMensagemEnvio()
// (envio: só manda a curta se o "so_pdf" conseguir ler depois o período pelo horário da linha);
// a leitura do período de um envio já gravado é periodoEnviado() e a trava do "so_pdf" é
// travaPeriodo(); o corpo para mandar o PDF que faltou depois do aviso é reenvioPdf(). Todas
// puras e testadas. montarTexto() não muda.

import {
  type Alerta, type AvaliacaoDados, type CampanhaAval, type PessoaAval,
  CORTE_PADRAO, LARGURA_MONO, LARGURA_TEXTO,
  dataHoraBRT, ddmm, desde, diaSemana, horaCheia, horaCurta, limpar, listarAlertas, menosDias, minutos, motivosDoDia,
  n0, num, ordenarCampanhas, ordenarEquipe, plural, quemMarcou, rotulo, somaReinjetadas, somaRetornos,
} from './comum.ts';
export * from './comum.ts';

// ————— vocabulário —————

/** O número do dia, em negrito: "*107*". */
export const valor = (n: number): string => `*${num(n)}*`;

export const EMOJI_NIVEL: Record<Alerta['nivel'], string> = { critico: '🔴', atencao: '🟠' };

// ————— 1. título —————

/** Começo da 1ª linha da mensagem completa (o desenho antigo, de 2 linhas de título, também). */
export const TITULO_RELATORIO = '📊 *AVALIAÇÃO DIÁRIA*';

/** "📊 *AVALIAÇÃO DIÁRIA* · terça, 27/10" — o dia fica fora do negrito pra não quebrar no celular. */
export function titulo(d: AvaliacaoDados): string {
  return `${TITULO_RELATORIO} · ${diaSemana(d.dia)}, ${ddmm(d.dia)}`;
}

/** "Dados de hoje até 22h" (22:30 → "22h30"; 09:00 → "9h") quando o relatório tem corte; senão null. */
export function linhaAte(d: Pick<AvaliacaoDados, 'ate'>): string | null {
  const h = horaCurta(d.ate);
  return h ? `Dados de hoje até ${h}` : null;
}

/** Bloco do título: o título e, com corte, a linha "Dados de hoje até 22h" logo abaixo. */
function blocoTitulo(d: AvaliacaoDados): string[] {
  const ate = linhaAte(d);
  return ate ? [titulo(d), ate] : [titulo(d)];
}

// ————— 2. alertas —————

/** "⚠️ *ALERTAS* · 1 crítico, 2 de atenção" (ALERTA no singular quando o total é 1). */
export function cabecalhoAlertas(alertas: Alerta[]): string {
  const c = alertas.filter((a) => a.nivel === 'critico').length;
  const a = alertas.length - c;
  const partes: string[] = [];
  if (c > 0) partes.push(`${num(c)} ${plural(c, 'crítico', 'críticos')}`);
  if (a > 0) partes.push(`${num(a)} de atenção`);
  return `⚠️ *${plural(alertas.length, 'ALERTA', 'ALERTAS')}* · ${partes.join(', ')}`;
}

/** Linha 2 do cartão: o fato + a ação, numa frase curta (≤ 37 colunas). */
export function fatoAlerta(a: Alerta): string {
  switch (a.tipo) {
    case 'desconectado':
      return 'Número desconectado. Reconectar já.';
    case 'zerada': {
      const n = Math.max(2, n0(a.dias_sem_entrada ?? 2));
      return `${num(n)} dias sem entradas. Ver o número.`;
    }
    case 'queda': {
      // só o número do dia (a detecção usa o dia anterior, que não aparece). Trava de largura:
      // "Nenhuma entrada no dia. Ver o anúncio." (38) e 3 dígitos passam de 37 → sai o "no dia".
      const e = n0(a.entradas);
      const quanto = e <= 0 ? 'Nenhuma entrada' : `Só ${num(e)} ${plural(e, 'entrada', 'entradas')}`;
      const longo = `${quanto} no dia. Ver o anúncio.`;
      return larguraVisivel(longo) <= LARGURA_TEXTO ? longo : `${quanto}. Ver o anúncio.`;
    }
    case 'atrasadas': {
      const e = n0(a.entradas);
      const r = e > 0 ? Math.min(n0(a.reinjetadas), e) : n0(a.reinjetadas);
      // clientes NOVOS que escreveram enquanto o número estava fora do ar e só entraram depois
      // (reinjeção IMPWEB ou importação à mão). 2 linhas, cada uma ≤ 37 colunas.
      if (e <= 0) return `${num(r)} ${plural(r, 'cliente', 'clientes')} do número fora do ar.`;
      if (e === 1) return 'O único cliente escreveu com o número\nfora do ar e só entrou depois.';
      if (r === e) return `As ${num(e)} escreveram com o número\nfora do ar e só entraram depois.`;
      if (r === 1) return `1 das ${num(e)} escreveu com o número\nfora do ar e só entrou depois.`;
      return `${num(r)} das ${num(e)} escreveram com o número\nfora do ar e só entraram depois.`;
    }
    case 'lacuna':
      return `Sem mensagens ${desde(a.de ?? '')} às ${a.ate ?? ''}.`;
  }
}

/** Cartão de 2 linhas: "🔴 *Juros abusivos · Andrius*" / "Só 2 entradas no dia. Ver o anúncio." */
export function cartaoAlerta(a: Alerta): string[] {
  const nome = a.tipo === 'lacuna' ? 'Sistema' : limpar(a.campanha ?? '') || 'Campanha';
  return [`${EMOJI_NIVEL[a.nivel] ?? '🟠'} *${nome}*`, fatoAlerta(a)];
}

/** Blocos dos alertas: cabeçalho + um bloco por cartão; sem alerta, a linha 🟢. */
export function blocosAlertas(alertas: Alerta[]): string[][] {
  if (!alertas.length) return [['🟢 *SEM ALERTAS* · tudo em ordem']];
  return [[cabecalhoAlertas(alertas)], ...alertas.map(cartaoAlerta)];
}

// ————— 3. entradas —————

/** Campanha do melhor tráfego (undefined se não houver ou se a chave não existir). */
const melhorCampanha = (d: AvaliacaoDados, cs: CampanhaAval[]): CampanhaAval | undefined =>
  d.melhor_trafego ? cs.find((c) => c.chave === d.melhor_trafego) : undefined;

/**
 * Sempre "🏆 Melhor: *X*" (nunca troca de rótulo de um dia pro outro); sem campanha, "🏆 Melhor:
 * nenhum". Trava de largura: rótulo que não cabe em 37 colunas fica só com o nome depois do
 * último "·" e, se ainda não couber, é cortado com "…".
 */
export function linhaMelhor(d: AvaliacaoDados, cs: CampanhaAval[] = ordenarCampanhas(d.campanhas)): string {
  const m = melhorCampanha(d, cs);
  if (!m) return '🏆 Melhor: nenhum';
  const linha = (r: string) => `🏆 Melhor: *${r}*`;
  const r = rotulo(m);
  if (larguraVisivel(linha(r)) <= LARGURA_TEXTO) return linha(r);
  const curto = r.split('·').map((p) => p.trim()).filter(Boolean).at(-1) ?? r;
  if (larguraVisivel(linha(curto)) <= LARGURA_TEXTO) return linha(curto);
  const ch = [...curto];
  while (ch.length > 1 && larguraVisivel(linha(`${ch.join('').trimEnd()}…`)) > LARGURA_TEXTO) ch.pop();
  return linha(`${ch.join('').trimEnd()}…`);
}

function secaoEntradas(d: AvaliacaoDados, cs: CampanhaAval[]): string[] {
  const t = d.totais;
  const ent = n0(t?.entradas);
  const r = somaReinjetadas(cs);
  const sem = r <= 0 ? '' : r === 1 ? ` (${num(ent - 1)} sem esse 1)` : ` (${num(ent - r)} sem esses ${num(r)})`;
  const ja = somaRetornos(cs);
  return [
    '📥 *ENTRADAS*',
    ...cs.map((c) => `${rotulo(c)}: ${valor(n0(c.entradas))}`),
    `Total: ${valor(ent)}${sem}`,
    ...(ja > 0 ? [`Já estavam no sistema: ${valor(ja)}`] : []),
    linhaMelhor(d, cs),
  ];
}

// ————— 4. não elegíveis —————

/**
 * Linha "Rótulo: *N*" (com prefixo opcional, ex. "🤖 ") que nunca passa de 37 colunas: rótulo
 * longo é cortado com "…" (o número sempre aparece inteiro).
 */
export function linhaContagem(rotuloLinha: string, n: number, prefixo = ''): string {
  const linha = (r: string) => `${prefixo}${r}: ${valor(n)}`;
  const r = limpar(rotuloLinha);
  if (larguraVisivel(linha(r)) <= LARGURA_TEXTO) return linha(r);
  const ch = [...r];
  while (ch.length > 1 && larguraVisivel(linha(`${ch.join('').trimEnd()}…`)) > LARGURA_TEXTO) ch.pop();
  return linha(`${ch.join('').trimEnd()}…`);
}

/**
 * "*Quem marcou*": o robô SEMPRE primeiro (mesmo com 0), depois cada pessoa com n > 0 por n
 * (desc) e nome. Fonte: nao_elegiveis_quem (soma = Total do bloco).
 */
export function blocoQuemMarcou(d: AvaliacaoDados): string[] {
  const q = quemMarcou(d);
  return ['*Quem marcou*', linhaContagem('Robô', q.robo, '🤖 '), ...q.pessoas.map((p) => linhaContagem(p.nome, p.n))];
}

/** "*Por quê*": todos os motivos com n > 0 somando as campanhas (ordem e rótulos: motivosDoDia). */
export function blocoPorQue(d: AvaliacaoDados): string[] {
  return ['*Por quê*', ...motivosDoDia(d).map((m) => linhaContagem(m.rotulo, m.n))];
}

/**
 * NÃO ELEGÍVEIS: uma linha por campanha + Total; com Total > 0, mais dois blocos: quem marcou
 * (robô e pessoas) e por quê (todos os motivos). Total 0 → só as campanhas e o Total.
 */
function blocosNaoElegiveis(d: AvaliacaoDados, cs: CampanhaAval[]): string[][] {
  const total = n0(d.totais?.ne);
  const principal = [
    '🚫 *NÃO ELEGÍVEIS*',
    ...cs.map((c) => `${rotulo(c)}: ${valor(n0(c.ne))}`),
    `Total: ${valor(total)}`,
  ];
  if (total <= 0) return [principal];
  const porQue = blocoPorQue(d);
  return porQue.length > 1 ? [principal, blocoQuemMarcou(d), porQue] : [principal, blocoQuemMarcou(d)];
}

// ————— 5. equipe —————

/**
 * Tabela monoespaçada da equipe: Nome (8, esquerda; corta em 7) | Recebeu (7) | 1 espaço |
 * Fechou (6) = 22 colunas (limite 28). Os ``` ficam colados no texto (abre na linha do
 * cabeçalho, fecha no último número) pra não virar linha vazia. Quem marcou não elegível está
 * no bloco NÃO ELEGÍVEIS ("Quem marcou").
 */
export function tabelaEquipe(ps: PessoaAval[]): string {
  const linhas = ps.map((p) => [[...limpar(p.nome)].slice(0, 7).join('').trimEnd(), num(p.distribuidos), num(p.fechados)]);
  const fmt = (l: string[]) => l[0].padEnd(8) + l[1].padStart(7) + ' ' + l[2].padStart(6);
  return '```' + [['Nome', 'Recebeu', 'Fechou'], ...linhas].map(fmt).join('\n') + '```';
}

function secaoEquipe(d: AvaliacaoDados): string[] {
  const t = d.totais;
  const eq = ordenarEquipe(d.equipe);
  return [
    `👥 *EQUIPE* · fechados no dia: ${valor(n0(t?.fechados))}`,
    eq.length ? tabelaEquipe(eq) : 'Nenhuma pessoa ativa na equipe.',
  ];
}

// ————— 6. robô —————

/** "🤖 *ROBÔ*" + "Começaram o fluxo: *159*" + "Terminaram o fluxo: *90*" (o resto do funil vai no PDF). */
function secaoRobo(d: AvaliacaoDados): string[] {
  const t = d.totais;
  return [
    '🤖 *ROBÔ*',
    `Começaram o fluxo: ${valor(n0(t?.robo_entraram))}`,
    `Terminaram o fluxo: ${valor(n0(t?.robo_terminaram))}`,
  ];
}

// ————— mensagem completa —————

export const LINHA_PDF = '📎 Relatório completo no PDF abaixo.';

export interface OpcoesTexto {
  /** false quando o PDF não vai junto (ex.: falhou ao gerar): a última linha sai. Padrão: true. */
  comPdf?: boolean;
}

/** Texto final da avaliação, pronto pro WhatsApp. Função pura. */
export function montarTexto(d: AvaliacaoDados, opcoes: OpcoesTexto = {}): string {
  const cs = ordenarCampanhas(d.campanhas);
  const blocos: string[][] = [
    blocoTitulo(d),
    ...blocosAlertas(listarAlertas(d)),
    secaoEntradas(d, cs),
    ...blocosNaoElegiveis(d, cs),
    secaoEquipe(d),
    secaoRobo(d),
  ];
  if (opcoes.comPdf !== false) blocos.push([LINHA_PDF]);
  return blocos.map((b) => b.join('\n')).join('\n\n');
}

// ————— mensagem curta (o PDF leva tudo) —————

/**
 * O AVISO que vai antes do PDF quando AVALIACAO_DIARIA_MENSAGEM=curta. {dd/mm} = dia do relatório
 * (ex.: 30/10). TEXTO AINDA SEM APROVAÇÃO DO DONO (copy literal): trocar só aqui; os testes de
 * texto exato acompanham. Nada de * ou _ (problemasFormato confere antes do envio).
 */
export const AVISO_CURTO = '📊 Relatório do dia {dd/mm} entregue ✅\nConfira abaixo 👇';

/** O aviso curto do dia: AVISO_CURTO com {dd/mm} trocado. Função pura. */
export function montarAviso(d: Pick<AvaliacaoDados, 'dia'>): string {
  return AVISO_CURTO.replaceAll('{dd/mm}', ddmm(d.dia));
}

/** 'curta' = AVISO_CURTO + PDF; 'completa' = a mensagem longa (montarTexto) + PDF. */
export type TipoMensagem = 'curta' | 'completa';

/** AVALIACAO_DIARIA_MENSAGEM → modo. Só 'curta' (sem caixa/espaço) liga; vazio/qualquer outro = 'completa'. */
export function modoMensagem(bruto: string | null | undefined): TipoMensagem {
  return (bruto ?? '').trim().toLowerCase() === 'curta' ? 'curta' : 'completa';
}

export interface EscolhaMensagem {
  /** O modo configurado (AVALIACAO_DIARIA_MENSAGEM). */
  modo: TipoMensagem;
  /** O PDF VAI depois do texto: AVALIACAO_DIARIA_PDF diferente de 'nao' E o PDF foi gerado. */
  pdfOk: boolean;
  /** Auto-envio de teste ao número do próprio chip (que nunca recebe o PDF). */
  teste: boolean;
  /** Corte do relatório ('HH:MM'; null = dia inteiro). */
  ate: string | null | undefined;
}

/**
 * Qual mensagem sai. A curta SÓ quando tudo abaixo vale; senão, a completa (o comportamento de
 * antes):
 *  - não é o auto-teste (o próprio número nunca recebe o PDF: o aviso anunciaria algo que não vem);
 *  - o modo configurado é 'curta';
 *  - o PDF vai junto (pdfOk) — nunca anunciar um PDF que não vem;
 *  - o período é o dia inteiro (ate null) ou o corte padrão (CORTE_PADRAO, o relatório das 22h).
 *    Com outro corte (ex.: "ate":"18:30" à mão), o aviso não diz o período e a linha gravada não
 *    deixaria o "so_pdf" saber qual foi: sai a completa, que diz "Dados de hoje até 18h30".
 */
export function escolherMensagem(e: EscolhaMensagem): TipoMensagem {
  if (e.teste || e.modo !== 'curta' || !e.pdfOk) return 'completa';
  if (e.ate != null && horaCheia(e.ate) !== CORTE_PADRAO) return 'completa';
  return 'curta';
}

export interface EscolhaMensagemEnvio extends EscolhaMensagem {
  /** Dia do relatório ('AAAA-MM-DD'). */
  dia: string;
  /** Instante do envio (o criado_em da linha sai segundos depois deste). */
  agora: Date | string;
}

/**
 * A escolha do ENVIO de verdade (a prévia usa só escolherMensagem): escolherMensagem E, para a
 * curta, a garantia de que o "so_pdf" vai conseguir ler depois, pelo horário da linha
 * (periodoPeloHorario), o MESMO período deste envio. Se não der, sai a completa, que diz o período
 * no texto. Na prática: um envio de "dia" (dia inteiro) nos MARGEM_MEIA_NOITE_MIN primeiros minutos
 * depois da meia-noite, ou um "hoje" que já virou a meia-noite, sai com a completa — o aviso
 * curto gravado ali ficaria 'incerto' e o PDF que faltasse só sairia com "forcar":true.
 */
export function escolherMensagemEnvio(e: EscolhaMensagemEnvio): TipoMensagem {
  if (escolherMensagem(e) !== 'curta') return 'completa';
  const lido = periodoPeloHorario(e.agora, e.dia);
  return lido.conhecido && lido.ate === (e.ate == null ? null : horaCheia(e.ate)) ? 'curta' : 'completa';
}

// ————— período de um envio gravado (trava do "so_pdf") —————

/**
 * Corte que a mensagem COMPLETA anunciou, na 2ª linha ("Dados de hoje até 22h" → '22:00';
 * "… até 9h05" → '09:05'); null = sem essa linha. Mesmo formato de linhaAte().
 */
export function ateDoTexto(texto: string): string | null {
  const r = /^Dados de hoje até (\d{1,2})h(\d{2})?$/.exec(texto.split('\n')[1] ?? '');
  return r ? `${r[1].padStart(2, '0')}:${r[2] ?? '00'}` : null;
}

/** Minutos depois da meia-noite em que uma linha curta de D criada em D+1 fica ambígua. */
export const MARGEM_MEIA_NOITE_MIN = 5;

export type PeriodoEnviado =
  /** Período conhecido: 'HH:MM' (corte) ou null (dia inteiro); fonte = de onde saiu. */
  | { conhecido: true; ate: string | null; fonte: 'texto' | 'horario' }
  /** Linha sem texto (antiga): não dá pra conferir — passa, como sempre passou. */
  | { conhecido: false; motivo: 'sem_texto'; detalhe: string }
  /** Não dá pra saber com certeza: o "so_pdf" só sai com "forcar":true (falha fechada). */
  | { conhecido: false; motivo: 'incerto'; detalhe: string };

/**
 * Período (corte) de um envio JÁ FEITO, a partir da linha 'enviado' de avaliacao_diaria_envios
 * (texto e criado_em) e do dia do relatório. É a trava do "so_pdf": o PDF tem de ser do MESMO
 * período da mensagem que saiu.
 *  1. mensagem COMPLETA com "Dados de hoje até Xh" na 2ª linha → esse corte (como antes);
 *  2. mensagem COMPLETA sem essa linha (começa com TITULO_RELATORIO) → dia inteiro (como antes);
 *  3. qualquer outro texto = o AVISO CURTO (qualquer redação — trocar AVISO_CURTO não estraga as
 *     linhas antigas), que não diz o período. Ele é deduzido do horário da linha (criado_em, a
 *     reserva gravada segundos antes do envio), pelas regras do envio na edge:
 *       - o dia D só é enviado NO PRÓPRIO DIA pelo caminho "hoje":true, que só sai depois do
 *         corte; e a curta só sai com o corte CORTE_PADRAO (escolherMensagem). Linha criada em D
 *         às ≥ 22:00 → '22:00'. Em D antes das 22:00 não deveria existir → incerto;
 *       - criada num dia DEPOIS de D → envio de "dia" encerrado, que é sempre o dia inteiro → null.
 *         Exceção: nos primeiros MARGEM_MEIA_NOITE_MIN minutos de D+1 → incerto (um envio "hoje"
 *         que começou às 23:59 pode ter gravado a linha depois da meia-noite);
 *       - criada ANTES de D, ou criado_em ilegível → incerto.
 *    Nada disso olha o PDF nem precisa de coluna nova. Limite: depende de CORTE_PADRAO não ter
 *    mudado desde o envio (ver comum.ts).
 */
export function periodoEnviado(texto: unknown, criadoEm: unknown, dia: string): PeriodoEnviado {
  if (typeof texto !== 'string' || !texto) {
    return { conhecido: false, motivo: 'sem_texto', detalhe: 'a linha do envio não guardou o texto' };
  }
  const ate = ateDoTexto(texto);
  if (ate) return { conhecido: true, ate, fonte: 'texto' };
  if (texto.startsWith(TITULO_RELATORIO)) return { conhecido: true, ate: null, fonte: 'texto' };
  return periodoPeloHorario(criadoEm, dia);
}

/**
 * Período de um AVISO CURTO do dia `dia` gravado no instante `criadoEm` (regras no item 3 de
 * periodoEnviado). Também é o que escolherMensagemEnvio confere ANTES de mandar a curta.
 */
export function periodoPeloHorario(criadoEm: unknown, dia: string): PeriodoEnviado {
  const incerto = (detalhe: string): PeriodoEnviado => ({ conhecido: false, motivo: 'incerto', detalhe });
  const instante = typeof criadoEm === 'string' || criadoEm instanceof Date ? new Date(criadoEm) : null;
  if (!instante || Number.isNaN(instante.getTime())) {
    return incerto('mensagem curta sem horário de envio legível (criado_em)');
  }
  const c = dataHoraBRT(instante);
  const quando = `${c.dia} ${c.hora}`;
  if (c.dia === dia) {
    return c.hora >= CORTE_PADRAO
      ? { conhecido: true, ate: CORTE_PADRAO, fonte: 'horario' }
      : incerto(`mensagem curta do dia ${dia} gravada às ${c.hora}, antes do corte ${CORTE_PADRAO}`);
  }
  if (c.dia > dia) {
    if (c.dia === menosDias(dia, -1) && minutos(c.hora) < MARGEM_MEIA_NOITE_MIN) {
      return incerto(`mensagem curta do dia ${dia} gravada logo depois da meia-noite (${quando})`);
    }
    return { conhecido: true, ate: null, fonte: 'horario' };
  }
  return incerto(`mensagem curta do dia ${dia} gravada antes do próprio dia (${quando})`);
}

/** Motivo do 409 da trava de período do "so_pdf" (sem "forcar"); null = passa. */
export type TravaPeriodo = 'periodo_diferente' | 'periodo_incerto' | null;

/**
 * A trava de período do "so_pdf" (enviarSoPdf, antes do "forcar"): o PDF pedido (ateDados = corte,
 * null = dia inteiro) contra o período do texto que saiu (periodoEnviado). Linha sem texto passa.
 */
export function travaPeriodo(enviado: PeriodoEnviado, ateDados: string | null): TravaPeriodo {
  if (enviado.conhecido) return enviado.ate === ateDados ? null : 'periodo_diferente';
  return enviado.motivo === 'incerto' ? 'periodo_incerto' : null;
}

/** O que a resposta do envio traz quando o AVISO CURTO saiu e o PDF falhou. */
export interface ReenvioPdf {
  /** Corpo do "so_pdf" que manda o PDF que faltou ("hoje": um até a meia-noite, outro depois). */
  reenviar_com: Record<string, unknown>;
  /** Só quando o corpo leva "forcar":true: por quê, e o cuidado de rodar uma vez. */
  nota?: string;
}

/**
 * Corpo do "so_pdf" para o PDF que faltou depois do AVISO CURTO, com o MESMO corte do envio
 * ("hoje" só até a meia-noite; depois dela, "dia" + "ate"). Ele passa pela trava de período
 * (travaPeriodo) sem "forcar" quando o "so_pdf" consegue ler o período da linha (texto + criado_em
 * da reserva) e ele é o deste envio. Se não consegue (linha gravada na margem da meia-noite, ou
 * criado_em ilegível), a trava daria 409 periodo_incerto: aqui o período é CONHECIDO (é o do envio
 * que acabou de sair), então o corpo leva "forcar":true — que também pula a trava de "PDF já
 * enviado"; por isso a nota manda rodar uma vez só, depois de conferir o grupo.
 */
export function reenvioPdf(r: {
  dia: string; ate: string | null | undefined; hoje: boolean; texto: string; criadoEm: unknown;
}): ReenvioPdf {
  const ate = horaCheia(r.ate);
  const lido = periodoEnviado(r.texto, r.criadoEm, r.dia);
  const passa = lido.conhecido && lido.ate === ate;
  const extra = passa ? {} : { forcar: true };
  const porDia = { enviar: true, so_pdf: true, dia: r.dia, ...(ate ? { ate } : {}), ...extra };
  const reenviar_com = r.hoje
    ? { ate_meia_noite: { enviar: true, so_pdf: true, hoje: true, ...extra }, depois_da_meia_noite: porDia }
    : porDia;
  if (passa) return { reenviar_com };
  const motivo = lido.conhecido ? `o horário da linha indica ${lido.ate ?? 'o dia inteiro'}` : lido.detalhe;
  return {
    reenviar_com,
    nota: `o "so_pdf" não deduz o período desta linha (${motivo}) e daria 409; o período deste envio é ` +
      `${ate ? `até ${ate}` : 'o dia inteiro'}, por isso o corpo leva "forcar":true — que também pula a ` +
      'trava de PDF já enviado: conferir no grupo que o PDF não chegou e rodar UMA vez',
  };
}

// ————— conferência de formato (usada nos testes e antes do envio) —————

interface LinhaPartes { linha: string; normal: string; mono: string; temMono: boolean }

/** Separa cada linha no que está fora e dentro dos blocos ```…``` (que podem ocupar várias linhas). */
function partesPorLinha(texto: string): LinhaPartes[] {
  let dentro = false;
  return texto.split('\n').map((linha) => {
    const pedacos = linha.split('```');
    let normal = '', mono = '';
    const temMono = dentro || pedacos.length > 1;
    pedacos.forEach((p, k) => {
      if (k > 0) dentro = !dentro;
      if (dentro) mono += p;
      else normal += p;
    });
    return { linha, normal, mono, temMono };
  });
}

/** Colunas visíveis: sem os marcadores do WhatsApp (fora do mono); emoji conta 2. */
export function larguraVisivel(linha: string, mono = false): number {
  const s = mono ? linha.replace(/```/g, '') : linha.replace(/```/g, '').replace(/[*_~]/g, '');
  let w = 0;
  for (const ch of s.replace(/️/g, '')) w += /\p{Extended_Pictographic}/u.test(ch) ? 2 : 1;
  return w;
}

/**
 * Problemas de formatação do WhatsApp. Lista vazia = ok.
 * - ``` sem par, ou ``` sozinho na linha (vira linha vazia no balão);
 * - dentro do bloco ```: nenhum marcador (* _ ~) e no máximo 28 colunas por linha;
 * - fora do bloco: marcador `*`/`_` sem par na linha, vazio, ou com espaço logo depois da
 *   abertura / logo antes do fechamento (o WhatsApp não aplica o estilo e o símbolo aparece cru).
 */
export function problemasFormato(texto: string): string[] {
  const erros: string[] = [];
  const cercas = texto.match(/```/g)?.length ?? 0;
  if (cercas % 2 !== 0) erros.push("'```' sem par");
  partesPorLinha(texto).forEach(({ linha, normal, mono, temMono }, i) => {
    const n = i + 1;
    if (linha.trim() === '```') erros.push(`linha ${n}: '\`\`\`' sozinho na linha (vira linha vazia)`);
    if (temMono) {
      if (/[*_~]/.test(mono)) erros.push(`linha ${n}: formatação dentro do bloco monoespaçado — ${linha}`);
      const w = larguraVisivel(mono, true);
      if (w > LARGURA_MONO) erros.push(`linha ${n}: bloco monoespaçado com ${w} colunas (> ${LARGURA_MONO}) — ${linha}`);
    }
    for (const m of ['*', '_']) {
      const pos: number[] = [];
      for (let j = 0; j < normal.length; j++) if (normal[j] === m) pos.push(j);
      if (pos.length % 2 !== 0) {
        erros.push(`linha ${n}: '${m}' sem par — ${linha}`);
        continue;
      }
      for (let k = 0; k < pos.length; k += 2) {
        const ab = pos[k], fe = pos[k + 1];
        if (fe === ab + 1) erros.push(`linha ${n}: '${m}${m}' vazio — ${linha}`);
        if (/\s/.test(normal[ab + 1] ?? '')) erros.push(`linha ${n}: espaço depois de '${m}' — ${linha}`);
        if (/\s/.test(normal[fe - 1] ?? '')) erros.push(`linha ${n}: espaço antes de '${m}' — ${linha}`);
      }
    }
  });
  return erros;
}

// ————— largura (celular) —————

export interface LinhaLarga { linha: number; texto: string; largura: number; mono: boolean }

/**
 * Linhas que passam da largura: do bloco monoespaçado (> limiteMono) e de texto normal
 * (> limiteTexto). Sem exceções: no desenho atual nenhuma linha deveria quebrar.
 */
export function linhasLargas(texto: string, limiteTexto = LARGURA_TEXTO, limiteMono = LARGURA_MONO): LinhaLarga[] {
  const out: LinhaLarga[] = [];
  partesPorLinha(texto).forEach(({ linha, temMono }, i) => {
    const largura = larguraVisivel(linha, temMono);
    if (largura > (temMono ? limiteMono : limiteTexto)) out.push({ linha: i + 1, texto: linha, largura, mono: temMono });
  });
  return out;
}
