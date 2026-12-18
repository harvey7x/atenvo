/* ============================================================================
   A LEITURA AUTOMÁTICA DOS NÚMEROS DA ALLANA (dono 18/12: "algo… inteligente").
   Frases curtas calculadas dos próprios números do período — SEM IA e sem gastar nada: onde está a maior perda do
   funil, quantos faltaram à visita, o dia com mais fechamentos, se o custo por fechamento subiu ou caiu, se o saldo
   está acabando, ligações não atendidas, quem voltou depois de chamado e repasses por falha.
   Cada frase pode abrir a lista das pessoas (filtro) ou outra tela (ir). A ordem: o que pede ação primeiro.
   ============================================================================ */
import { comparecimento, diaCurto, fmt, pct, type ResultadosAllana } from './painelAllana';
import { brl, brlFino, diaDaSemana, type Filtro, type Previsao } from './allanaCustos';

export type TomLeitura = 'alerta' | 'ruim' | 'info' | 'bom';
export type IconeLeitura = 'carteira' | 'funil' | 'calendario' | 'trofeu' | 'moedas' | 'telefone' | 'repete' | 'alerta';
export interface Leitura { chave: string; tom: TomLeitura; icone: IconeLeitura; titulo: string; texto: string; filtro?: Filtro; ir?: string }

export interface EntradaLeitura {
  r: ResultadosAllana;
  /** gasto do período e do período anterior (extrato do saldo); null = sem dado */
  custo?: { atual: number | null; anterior: number | null };
  /** previsão do saldo (pelo gasto real); só entra o aviso de saldo acabando */
  previsao?: Previsao | null;
}

const PESO: Record<TomLeitura, number> = { alerta: 0, ruim: 1, info: 2, bom: 3 };
const minusc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function lerNumeros({ r, custo, previsao }: EntradaLeitura, max = 6): Leitura[] {
  const t = r.totais;
  const ta = r.totaisAnterior;
  const f = r.funil;
  const out: Leitura[] = [];

  // 1. o saldo acabando (pela previsão realista)
  if (previsao && !previsao.semBase && previsao.acabaEm) {
    const { dia, emDias } = previsao.acabaEm;
    const falta = previsao.fimDoMes.falta;
    const recarga = falta > 0 ? ` Para chegar a ${diaCurto(previsao.fimDoMes.dia)}, faltam ${brl(falta)}.` : '';
    if (emDias === 0) out.push({ chave: 'saldo', tom: 'alerta', icone: 'carteira', titulo: 'O saldo não cobre o resto de hoje', texto: `No ritmo real, a Allana para de atender ainda hoje.${recarga}`, ir: '/allana/previsao' });
    else if (emDias <= 3) out.push({ chave: 'saldo', tom: 'alerta', icone: 'carteira', titulo: `O saldo acaba em ${emDias} ${emDias === 1 ? 'dia' : 'dias'}`, texto: `No ritmo real, acaba ${diaDaSemana(dia)} (${diaCurto(dia)}).${recarga}`, ir: '/allana/previsao' });
    else if (emDias <= 7) out.push({ chave: 'saldo', tom: 'info', icone: 'carteira', titulo: `O saldo dura até ${diaCurto(dia)}`, texto: `${emDias} dias no ritmo real.${recarga}`, ir: '/allana/previsao' });
  }

  // 2. a maior perda do funil (só onde a base tem gente suficiente para não enganar). Visita → vieram fica de fora:
  //    visita marcada para depois ainda não aconteceu; o comparecimento (vieram ÷ com presença marcada) vem no item 3.
  const trechos: { de: string; para: string; base: number; n: number; filtro: Filtro }[] = [
    { de: 'Atendidos', para: 'Responderam', base: f.atendidos, n: f.responderam, filtro: 'atendidos' },
    { de: 'Responderam', para: 'Qualificados', base: f.responderam, n: f.qualificados, filtro: 'responderam' },
  ];
  const perdas = trechos.filter((x) => x.base >= 5).map((x) => ({ ...x, perda: Math.round((1 - Math.min(x.n, x.base) / x.base) * 100) }));
  const pior = perdas.sort((a, b) => b.perda - a.perda)[0];
  if (pior && pior.perda > 0) {
    out.push({
      chave: 'funil', tom: pior.perda >= 60 ? 'ruim' : 'info', icone: 'funil',
      titulo: `Maior perda: entre ${minusc(pior.de)} e ${minusc(pior.para)} (${pior.perda}%)`,
      texto: `${fmt(pior.base - Math.min(pior.n, pior.base))} de ${fmt(pior.base)} clientes não passaram desse ponto.`, filtro: pior.filtro,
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
      texto: 'Marque na Agenda se o cliente veio ou faltou; sem isso o comparecimento fica incompleto.', filtro: 'visita',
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
  if (custo?.atual != null && custo.atual > 0) {
    const agora = t.fechou > 0 ? custo.atual / t.fechou : null;
    const antes = custo.anterior != null && custo.anterior > 0 && ta.fechou > 0 ? custo.anterior / ta.fechou : null;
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

  // 7. quem voltou depois de chamado
  if (t.chamados > 0 && t.chamados_responderam > 0) {
    const p = pct(t.chamados_responderam, t.chamados) ?? 0;
    out.push({
      chave: 'recuperados', tom: p >= 30 ? 'bom' : 'info', icone: 'repete',
      titulo: `Chamar de novo trouxe ${fmt(t.chamados_responderam)} ${t.chamados_responderam === 1 ? 'cliente' : 'clientes'} de volta`,
      texto: `${p}% dos ${fmt(t.chamados)} chamados responderam; ${fmt(t.chamados_avancaram)} avançaram.`, filtro: 'recuperados',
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
