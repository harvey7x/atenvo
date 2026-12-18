/* ============================================================================
   A LEITURA AUTOMÁTICA DOS NÚMEROS DA ALLANA (dono 18/12: "algo… inteligente").
   Frases curtas calculadas dos próprios números do período (contas simples, nada é gerado): quem parou de responder,
   faltas e visitas sem presença marcada, ligações que passaram da hora, o dia com mais fechamentos, o custo por
   fechamento (só com base suficiente e período anterior comparável), o saldo acabando, ligações não atendidas, quem
   voltou depois de chamado e repasses por falha.
   Cada frase pode abrir a lista das pessoas (filtro) ou outra tela (ir). A ordem: o que pede ação primeiro.
   ============================================================================ */
import { comparecimento, diaCurto, fmt, pct, type ResultadosAllana } from './painelAllana';
import { brl, brlFino, diaDaSemana, type Filtro, type Previsao } from './allanaCustos';

export type TomLeitura = 'alerta' | 'ruim' | 'info' | 'bom';
export type IconeLeitura = 'carteira' | 'funil' | 'calendario' | 'trofeu' | 'moedas' | 'telefone' | 'repete' | 'alerta';
export interface Leitura { chave: string; tom: TomLeitura; icone: IconeLeitura; titulo: string; texto: string; filtro?: Filtro; ir?: string }

export interface EntradaLeitura {
  r: ResultadosAllana;
  /** gasto do período e do período anterior (extrato do saldo); null = sem dado. comparavel = os dois lados com dias
   *  inteiros e o anterior já com a Allana (senão não compara o custo por fechamento) */
  custo?: { atual: number | null; anterior: number | null; comparavel?: boolean };
  /** previsão do saldo (pelo gasto real); só entra o aviso de saldo acabando */
  previsao?: Previsao | null;
}

const PESO: Record<TomLeitura, number> = { alerta: 0, ruim: 1, info: 2, bom: 3 };

export function lerNumeros({ r, custo, previsao }: EntradaLeitura, max = 6): Leitura[] {
  const t = r.totais;
  const ta = r.totaisAnterior;
  const f = r.funil;
  const out: Leitura[] = [];

  // 1. o saldo acabando (pela previsão realista)
  if (previsao && !previsao.semBase && !previsao.saldoDesconhecido && previsao.acabaEm) {
    const { dia, emDias } = previsao.acabaEm;
    const falta = previsao.fimDoMes.falta ?? 0;
    const recarga = falta > 0 ? ` Para chegar a ${diaCurto(previsao.fimDoMes.dia)}, faltam ${brl(falta)}.` : '';
    if (emDias === 0) out.push({ chave: 'saldo', tom: 'alerta', icone: 'carteira', titulo: 'O saldo não cobre o resto de hoje', texto: `No ritmo real, a Allana para de atender ainda hoje.${recarga}`, ir: '/allana/previsao' });
    else if (emDias <= 3) out.push({ chave: 'saldo', tom: 'alerta', icone: 'carteira', titulo: `O saldo acaba em ${emDias} ${emDias === 1 ? 'dia' : 'dias'}`, texto: `No ritmo real, acaba ${diaDaSemana(dia)} (${diaCurto(dia)}).${recarga}`, ir: '/allana/previsao' });
    else if (emDias <= 7) out.push({ chave: 'saldo', tom: 'info', icone: 'carteira', titulo: `O saldo dura até ${diaCurto(dia)}`, texto: `${emDias} dias no ritmo real.${recarga}`, ir: '/allana/previsao' });
  }

  // 2. quem parou de responder antes de terminar (a perda de verdade). Não elegível é a triagem funcionando e quem
  //    ainda está conversando (mensagem nas últimas 24 h) não é perda: os dois ficam fora.
  if (f.responderam >= 5 && f.pararam >= 5) {
    const p = pct(f.pararam, f.responderam) ?? 0;
    out.push({
      chave: 'funil', tom: p >= 30 ? 'ruim' : 'info', icone: 'funil',
      titulo: `${fmt(f.pararam)} clientes pararam de responder antes de terminar o atendimento`,
      texto: `De ${fmt(f.responderam)} que responderam: ${fmt(f.qualificados)} qualificados, ${fmt(f.naoElegiveis)} não elegíveis, ${fmt(f.conversando)} ainda conversando.`,
      filtro: 'pararam',
    });
  }

  // 3. comparecimento às visitas
  const comPresenca = t.veio + t.faltou;
  const comp = comparecimento(t);
  if (comPresenca > 0 && comp != null) {
    if (t.faltou > 0) {
      out.push({
        chave: 'comparecimento', tom: comp < 50 ? 'ruim' : comp < 70 ? 'info' : 'bom', icone: 'calendario',
        titulo: `Faltaram ${fmt(t.faltou)} de ${fmt(comPresenca)} visitas`,
        texto: comp < 50 ? `Comparecimento de ${comp}%, abaixo de 50%. Confirmar mais perto da hora e remarcar quem faltou ajuda.` : `Comparecimento de ${comp}%.`,
        filtro: 'faltaram',
      });
    } else out.push({ chave: 'comparecimento', tom: 'bom', icone: 'calendario', titulo: `Todas as ${fmt(t.veio)} visitas com presença marcada vieram`, texto: 'Comparecimento de 100% no período.', filtro: 'vieram' });
  }
  if (t.visita_sem_registro > 0) {
    out.push({
      chave: 'sem-presenca', tom: 'alerta', icone: 'calendario',
      titulo: `${fmt(t.visita_sem_registro)} ${t.visita_sem_registro === 1 ? 'visita já passou' : 'visitas já passaram'} sem presença marcada`,
      texto: 'Marque em Presenciais se o cliente veio ou faltou; sem isso o comparecimento fica incompleto.', ir: '/presenciais',
    });
  }
  if (t.ligacao_atrasada > 0) {
    out.push({
      chave: 'ligacao-atrasada', tom: 'alerta', icone: 'telefone',
      titulo: `${fmt(t.ligacao_atrasada)} ${t.ligacao_atrasada === 1 ? 'ligação passou' : 'ligações passaram'} da hora sem resultado`,
      texto: 'A hora combinada com o cliente passou há mais de 30 minutos e ninguém marcou se ligou. Marque na tela Ligações.', ir: '/agenda',
    });
  }

  // 4. o dia com mais fechamentos
  if (r.periodo.dias > 1) {
    const total = r.porDia.reduce((s, d) => s + d.fechados, 0);
    const melhor = r.porDia.reduce<(typeof r.porDia)[number] | null>((m, d) => (d.fechados > (m?.fechados ?? 0) ? d : m), null);
    if (melhor && total > 0) {
      out.push({
        chave: 'melhor-dia', tom: 'bom', icone: 'trofeu',
        titulo: `Dia com mais fechamentos: ${diaDaSemana(melhor.dia)}, ${diaCurto(melhor.dia)}`,
        texto: `${fmt(melhor.fechados)} de ${fmt(total)} ${total === 1 ? 'fechamento' : 'fechamentos'} do período.`, filtro: 'fechou',
      });
    }
  }

  // 5. custo por fechamento: subiu ou caiu
  //    a variação só com base de verdade (5 fechamentos ou mais nos dois períodos) e com o anterior comparável
  if (custo?.atual != null && custo.atual > 0) {
    const agora = t.fechou > 0 ? custo.atual / t.fechou : null;
    const comparar = !!custo.comparavel && r.anterior.completo && t.fechou >= 5 && ta.fechou >= 5;
    const antes = comparar && custo.anterior != null && custo.anterior > 0 ? custo.anterior / ta.fechou : null;
    if (agora != null && antes != null) {
      const v = Math.round(((agora - antes) / antes) * 100);
      out.push({
        chave: 'custo-fechamento', tom: v <= 0 ? 'bom' : 'ruim', icone: 'moedas',
        titulo: v === 0 ? `Cada fechamento custou ${brlFino(agora)}, igual ao período anterior` : `Custo por fechamento ${v < 0 ? 'caiu' : 'subiu'} ${Math.abs(v)}%`,
        texto: `${brlFino(agora)} por fechamento agora; antes, ${brlFino(antes)}.`, filtro: 'fechou',
      });
    } else if (agora != null) {
      out.push({ chave: 'custo-fechamento', tom: 'info', icone: 'moedas', titulo: `Cada fechamento custou ${brlFino(agora)}`, texto: `${brl(custo.atual)} gastos para ${fmt(t.fechou)} ${t.fechou === 1 ? 'fechamento' : 'fechamentos'}.`, filtro: 'fechou' });
    } else if (r.periodo.dias > 1) {
      out.push({ chave: 'custo-fechamento', tom: 'info', icone: 'moedas', titulo: 'Nenhum fechamento no período ainda', texto: `${brl(custo.atual)} gastos com ${fmt(t.falou)} clientes atendidos.`, filtro: 'qualificados' });
    }
  }

  // 6. ligações não atendidas
  const comResultado = t.ligacao_feita + t.ligacao_nao_atendeu;
  const atendeu = pct(t.ligacao_feita, comResultado);
  if (comResultado >= 5 && atendeu != null && atendeu < 50) {
    out.push({ chave: 'ligacoes', tom: 'ruim', icone: 'telefone', titulo: `${100 - atendeu}% das ligações não foram atendidas`, texto: `${fmt(t.ligacao_nao_atendeu)} de ${fmt(comResultado)} ligações com resultado.`, filtro: 'ligacao' });
  }

  // 7. quem respondeu depois de chamado (a taxa só com quem já teve as 24 h para responder)
  if (t.chamados > 0 && t.chamados_responderam > 0) {
    const p = pct(t.chamados_fim24_resp, t.chamados_fim24);
    out.push({
      chave: 'recuperados', tom: p != null && p >= 30 ? 'bom' : 'info', icone: 'repete',
      titulo: `${fmt(t.chamados_responderam)} ${t.chamados_responderam === 1 ? 'cliente respondeu' : 'clientes responderam'} depois de chamados de novo`,
      texto: `${p == null ? 'Ainda ninguém completou as 24 h para responder' : `${p}% dos ${fmt(t.chamados_fim24)} chamados há mais de 24 h responderam`}; ${fmt(t.chamados_avancaram)} avançaram (repassados, visita ou ligação).`,
      filtro: 'recuperados',
    });
  }

  // 8. repasses por falha
  if (t.repasse_falha > 0) {
    out.push({ chave: 'falha', tom: 'ruim', icone: 'alerta', titulo: `${fmt(t.repasse_falha)} ${t.repasse_falha === 1 ? 'cliente foi repassado' : 'clientes foram repassados'} porque ela não conseguiu responder`, texto: 'Vale abrir essas conversas e ver o que travou.', filtro: 'falha' });
  }

  return out.map((x, i) => ({ x, i })).sort((a, b) => PESO[a.x.tom] - PESO[b.x.tom] || a.i - b.i).slice(0, max).map(({ x }) => x);
}

/** a frase de cima da Visão geral: o resumo do período em palavras */
export function frasePrincipal(r: ResultadosAllana, custoAtual: number | null): { forte: string; fraca: string } {
  const t = r.totais;
  const forte = `${fmt(t.falou)} ${t.falou === 1 ? 'cliente atendido' : 'clientes atendidos'}, ${fmt(t.fechou)} ${t.fechou === 1 ? 'fechou' : 'fecharam'}.`;
  const partes: string[] = [];
  if (t.visita_marcada > 0) partes.push(`${fmt(t.visita_marcada)} ${t.visita_marcada === 1 ? 'visita marcada' : 'visitas marcadas'}`);
  if (custoAtual != null && t.fechou > 0) partes.push(`${brlFino(custoAtual / t.fechou)} por fechamento`);
  else if (custoAtual != null) partes.push(`${brl(custoAtual)} gastos`);
  return { forte, fraca: partes.length ? partes.join(' · ') + '.' : '' };
}
