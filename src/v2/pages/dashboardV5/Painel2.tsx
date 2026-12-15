import { useMemo, useState } from 'react';
import type { CanalV5 } from '@/data/dashboardV5.tipos';
import type { AtendenteAbaV5 } from '@/data/dashboardV5.abas.tipos';
import { useDashAtendentesAba, useDashCampanhas } from '@/data/dashboardV5.abas';
import { periodoDash, type PresetDash } from '@/data/dashboardV5';
import { addDias, spHoje } from '@/data/relatorios';
import { fmtInt, fmtPct, fmtTelefone, pctDe } from '@/data/dashboardV5.formato';
import { Segmentado, Skeleton } from '../../components';
import { Avatar, Secao, TempoFechar, Vazio } from './comum';
import './painel2.css';

/* ------------------------------------------------------------------
   DASHBOARD — a "geralzona" do dono (15/12): "quero um top 3, um ranking dos atendentes (hoje, 3 dias…),
   a linha de tendência bem melhor, entradas por número mais atraente e completo, e a aba da Allana no lugar
   da Iris; vai ser liberado para toda a equipe ver". Tudo em BARRAS (regra do dono: gráficos sempre em barras).
   Cada bloco tem o seu próprio seletor de período e a sua consulta (as mesmas RPCs das abas, que a equipe
   já pode ler — is_member), então não depende do período do topo.
   ------------------------------------------------------------------ */

const fmtDiaCurto = (dia: string) => {
  const [, m, d] = dia.split('-');
  return `${d}/${m}`;
};
const DOW = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const dowDe = (dia: string) => DOW[new Date(`${dia}T12:00:00Z`).getUTCDay()];

/* =============================== RANKING ================================= */

type PresetRank = 'hoje' | '3d' | '7d' | 'mes_caf';
const OPCOES_RANK: { valor: PresetRank; rotulo: string }[] = [
  { valor: 'hoje', rotulo: 'Hoje' }, { valor: '3d', rotulo: '3 dias' }, { valor: '7d', rotulo: '7 dias' }, { valor: 'mes_caf', rotulo: 'Nosso mês' },
];
const conv = (a: AtendenteAbaV5) => pctDe(a.ganhos, a.recebidos);
/** quem fechou mais; empate → quem converteu mais; depois quem recebeu mais */
function ordenarRanking(l: AtendenteAbaV5[]) {
  return [...l].filter((a) => a.recebidos > 0 || a.ganhos > 0).sort((a, b) =>
    b.ganhos - a.ganhos || (conv(b) ?? 0) - (conv(a) ?? 0) || b.recebidos - a.recebidos || a.nome.localeCompare(b.nome));
}

function Seta({ atual, ant }: { atual: number; ant: number }) {
  if (atual === ant) return <span className="p2-seta igual" title="igual ao período anterior">=</span>;
  const sobe = atual > ant;
  return <span className={'p2-seta ' + (sobe ? 'sobe' : 'desce')} title={`${sobe ? '+' : ''}${atual - ant} vs o período anterior`}>{sobe ? '▲' : '▼'} {Math.abs(atual - ant)}</span>;
}

export function RankingAtendentes() {
  const [preset, setPreset] = useState<PresetRank>('hoje');
  const hoje = spHoje();
  const periodo = useMemo(() => periodoDash(preset as PresetDash), [preset, hoje]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useDashAtendentesAba(periodo, true);
  const lista = useMemo(() => ordenarRanking(q.data?.atendentes ?? []), [q.data]);
  const top = lista.slice(0, 3);
  const maxGan = Math.max(1, ...lista.map((a) => a.ganhos));
  const maxRec = Math.max(1, ...lista.map((a) => a.recebidos));
  // pódio na ordem 2 · 1 · 3 (o primeiro no meio, mais alto)
  const podio = top.length === 3 ? [top[1], top[0], top[2]] : top;
  const lugarDe = (a: AtendenteAbaV5) => top.indexOf(a) + 1;

  return (
    <Secao className="p2-rank" titulo="Ranking dos atendentes"
      sub="Quem mais fechou no período. Empate: quem converteu mais."
      ajuda="Fechados: clientes marcados como fechados pelo atendente no período. Recebidos: clientes que chegaram para ele. Conversão: fechados ÷ recebidos."
      acao={<Segmentado opcoes={OPCOES_RANK} valor={preset} aoMudar={(v) => setPreset(v as PresetRank)} rotulo="Período do ranking" />}>
      {q.isLoading ? (
        <div className="p2-podio">{[0, 1, 2].map((i) => <Skeleton key={i} altura={200} raio={18} />)}</div>
      ) : q.isError ? (
        <Vazio texto="Não deu para carregar o ranking agora." detalhe="Tente de novo em instantes." />
      ) : lista.length === 0 ? (
        <Vazio texto="Ninguém recebeu ou fechou clientes neste período ainda." />
      ) : (
        <>
          <div className={`p2-podio n${podio.length}`} role="list" aria-label="Os 3 primeiros">
            {podio.map((a) => {
              const lugar = lugarDe(a);
              return (
                <div key={a.usuarioId} role="listitem" className={`p2-degrau l${lugar}`}>
                  <span className="p2-medalha" aria-label={`${lugar}º lugar`}>{lugar}º</span>
                  <Avatar nome={a.nome} />
                  <strong className="p2-nome" title={a.nome}>{a.nome}</strong>
                  <span className="p2-ganhos num">{fmtInt(a.ganhos)}<small>{a.ganhos === 1 ? 'fechado' : 'fechados'}</small></span>
                  <span className="p2-linha-mini">
                    <span>{fmtInt(a.recebidos)} recebidos</span>
                    <span>{fmtPct(conv(a))} conversão</span>
                  </span>
                  <Seta atual={a.ganhos} ant={a.ganhosAnt} />
                  <span className="p2-base" aria-hidden />
                </div>
              );
            })}
          </div>

          <div className="p2-tab-rank" role="table" aria-label="Ranking completo">
            <div className="p2-tr cab" role="row">
              <span role="columnheader">#</span><span role="columnheader">Atendente</span>
              <span role="columnheader">Fechados</span><span role="columnheader">Recebidos</span>
              <span role="columnheader">Conversão</span><span role="columnheader">Tempo p/ fechar</span>
            </div>
            {lista.map((a, i) => (
              <div key={a.usuarioId} className={'p2-tr' + (i < 3 ? ' top' : '')} role="row">
                <span className="p2-pos num" role="cell">{i + 1}</span>
                <span className="p2-quem" role="cell"><Avatar nome={a.nome} /><b title={a.nome}>{a.nome}</b></span>
                <span className="p2-barcel" role="cell">
                  <span className="p2-bar"><i style={{ width: `${(a.ganhos / maxGan) * 100}%` }} /></span>
                  <b className="num">{fmtInt(a.ganhos)}</b>
                </span>
                <span className="p2-barcel" role="cell">
                  <span className="p2-bar fraca"><i style={{ width: `${(a.recebidos / maxRec) * 100}%` }} /></span>
                  <span className="num">{fmtInt(a.recebidos)}</span>
                </span>
                <span className="num" role="cell">{fmtPct(conv(a))}</span>
                <span role="cell"><TempoFechar med={a.fechMedianaH} media={a.fechMediaH} n={a.fechN} /></span>
              </div>
            ))}
          </div>
        </>
      )}
    </Secao>
  );
}

/* ============================== TENDÊNCIA ================================ */

type JanelaTend = 7 | 14 | 30;
export function Tendencia() {
  const [dias, setDias] = useState<JanelaTend>(14);
  const hoje = spHoje();
  const periodo = useMemo(() => periodoDash('custom', addDias(hoje, -(dias - 1)), hoje), [dias, hoje]);
  const q = useDashCampanhas(periodo, true);
  const serie = useMemo(() => {
    const m = new Map<string, { entradas: number; ganhos: number; ne: number }>();
    for (let i = dias - 1; i >= 0; i--) m.set(addDias(hoje, -i), { entradas: 0, ganhos: 0, ne: 0 });
    for (const s of q.data?.serie ?? []) {
      const v = m.get(s.dia);
      if (v) { v.entradas += s.entradas; v.ganhos += s.ganhos; v.ne += s.ne; }
    }
    return [...m.entries()].map(([dia, v]) => ({ dia, ...v }));
  }, [q.data, dias, hoje]);
  const max = Math.max(1, ...serie.map((s) => s.entradas));
  const tot = serie.reduce((a, s) => ({ e: a.e + s.entradas, g: a.g + s.ganhos, n: a.n + s.ne }), { e: 0, g: 0, n: 0 });
  // metade recente × metade anterior: a tendência numa frase
  const meio = Math.floor(serie.length / 2);
  const somaG = (l: typeof serie) => l.reduce((a, s) => a + s.ganhos, 0);
  const somaE = (l: typeof serie) => l.reduce((a, s) => a + s.entradas, 0);
  const gAnt = somaG(serie.slice(0, meio)); const gRec = somaG(serie.slice(serie.length - meio));
  const eAnt = somaE(serie.slice(0, meio)); const eRec = somaE(serie.slice(serie.length - meio));
  const frase = (rec: number, ant: number, nome: string) => rec === ant ? `${nome} estáveis` : rec > ant ? `${nome} subindo` : `${nome} caindo`;
  const melhor = serie.reduce((b, s) => (s.ganhos > b.ganhos ? s : b), serie[0] ?? { dia: hoje, entradas: 0, ganhos: 0, ne: 0 });

  return (
    <Secao className="p2-tend" titulo="Tendência"
      sub="Entradas e fechados, dia a dia."
      ajuda="Barra clara: clientes que entraram no dia. Barra cheia: clientes fechados no dia. A frase compara a metade mais recente do período com a metade anterior."
      acao={<Segmentado opcoes={[{ valor: '7', rotulo: '7 dias' }, { valor: '14', rotulo: '14 dias' }, { valor: '30', rotulo: '30 dias' }]}
        valor={String(dias)} aoMudar={(v) => setDias(Number(v) as JanelaTend)} rotulo="Janela da tendência" />}>
      {q.isLoading ? <Skeleton altura={260} raio={14} /> : q.isError ? <Vazio texto="Não deu para carregar a tendência agora." /> : (
        <>
          <div className="p2-tend-resumo">
            <div><span>Entraram</span><b className="num">{fmtInt(tot.e)}</b><em className={eRec >= eAnt ? 'sobe' : 'desce'}>{frase(eRec, eAnt, 'Entradas')}</em></div>
            <div><span>Fecharam</span><b className="num">{fmtInt(tot.g)}</b><em className={gRec >= gAnt ? 'sobe' : 'desce'}>{frase(gRec, gAnt, 'Fechamentos')}</em></div>
            <div><span>Conversão</span><b className="num">{fmtPct(pctDe(tot.g, tot.e))}</b><em>no período</em></div>
            <div><span>Melhor dia</span><b className="num">{melhor.ganhos ? fmtDiaCurto(melhor.dia) : '—'}</b><em>{melhor.ganhos ? `${fmtInt(melhor.ganhos)} fechados` : 'sem fechados ainda'}</em></div>
          </div>
          <div className={'p2-tend-graf d' + dias} role="img"
            aria-label={`Entradas e fechados nos últimos ${dias} dias: ${fmtInt(tot.e)} entradas e ${fmtInt(tot.g)} fechados`}>
            {serie.map((s) => (
              <div key={s.dia} className={'p2-col' + (s.dia === hoje ? ' hoje' : '')}
                title={`${dowDe(s.dia)} ${fmtDiaCurto(s.dia)} — ${s.entradas} entradas, ${s.ganhos} fechados, ${s.ne} não elegíveis`}>
                <span className="p2-col-n num">{s.ganhos > 0 ? s.ganhos : ''}</span>
                <span className="p2-col-barras">
                  <i className="ent" style={{ height: `${(s.entradas / max) * 100}%` }} />
                  <i className="gan" style={{ height: `${(s.ganhos / max) * 100}%` }} />
                </span>
                <span className="p2-col-dia">{dias <= 14 ? <>{dowDe(s.dia)}<br /></> : null}{fmtDiaCurto(s.dia)}</span>
              </div>
            ))}
          </div>
          <div className="p2-legenda"><span><i className="ent" />Entradas</span><span><i className="gan" />Fechados</span></div>
        </>
      )}
    </Secao>
  );
}

/* ========================= ENTRADAS POR NÚMERO =========================== */

export function NumerosCartoes({ canais }: { canais: CanalV5[] }) {
  const tot = canais.reduce((a, c) => ({ e: a.e + c.entradas, g: a.g + c.ganhos, n: a.n + c.ne }), { e: 0, g: 0, n: 0 });
  const ordem = [...canais].sort((a, b) => b.entradas - a.entradas || b.ganhos - a.ganhos);
  const max = Math.max(1, ...ordem.map((c) => c.entradas));
  return (
    <Secao className="p2-nums" titulo="Entradas por número"
      sub={`${fmtInt(tot.e)} entradas · ${fmtInt(tot.g)} fechados · ${fmtInt(tot.n)} não elegíveis no período`}
      ajuda="Cada número conectado (mesmo sem entrada). Entradas: tudo que entrou, cada dia, como no Gerenciador de Anúncios. A barra mostra a parte do número no total; fechados e não elegíveis contam pelo dia da marcação.">
      <div className="p2-nums-grade">
        {ordem.map((c, i) => {
          const part = pctDe(c.entradas, tot.e);
          const cv = pctDe(c.ganhos, c.entradas);
          return (
            <article key={c.canalId ?? 'antigos'} className={'p2-num' + (c.entradas === 0 ? ' parado' : '') + (i === 0 && c.entradas > 0 ? ' lider' : '')}>
              <header>
                <span className={'p2-ponto ' + c.situacao} aria-hidden />
                <div className="p2-num-id">
                  <b title={c.nome}>{c.nome}</b>
                  <span>{c.numero ? fmtTelefone(c.numero) : 'números que já saíram'}</span>
                </div>
                {i === 0 && c.entradas > 0 && <span className="p2-selo">mais entradas</span>}
              </header>
              <div className="p2-num-grande">
                <b className="num">{fmtInt(c.entradas)}</b>
                <span>{c.entradas === 1 ? 'entrada' : 'entradas'}{part != null && c.entradas > 0 ? ` · ${fmtPct(part)} do total` : ''}</span>
              </div>
              <span className="p2-bar grossa"><i style={{ width: `${(c.entradas / max) * 100}%` }} /></span>
              <dl className="p2-num-dl">
                <div><dt>Fechados</dt><dd className="num">{fmtInt(c.ganhos)}</dd></div>
                <div><dt>Conversão</dt><dd className="num">{c.entradas ? fmtPct(cv) : '—'}</dd></div>
                <div><dt>Não eleg.</dt><dd className="num">{fmtInt(c.ne)}</dd></div>
                <div><dt>P/ fechar</dt><dd><TempoFechar med={c.fechMedianaH} media={c.fechMediaH} n={c.fechN} /></dd></div>
              </dl>
            </article>
          );
        })}
      </div>
    </Secao>
  );
}

/* ================================ ALLANA ================================== */

const ALLANA_METRICAS = [
  { t: 'Clientes atendidos', d: 'Quantos clientes a Allana atendeu no período' },
  { t: 'Respondidos na hora', d: 'Quantos tiveram resposta em menos de 1 minuto' },
  { t: 'Passados para a equipe', d: 'Quantos ela entregou para um atendente, e por quê' },
  { t: 'Documentos recebidos', d: 'Quem mandou a documentação completa pela Allana' },
  { t: 'Fechados com a Allana', d: 'Clientes que ela atendeu e que a equipe fechou' },
  { t: 'Tempo médio de resposta', d: 'Quanto ela leva para responder, em segundos' },
];
export function AllanaAba() {
  return (
    <>
      <Secao className="p2-allana" titulo="Allana, a atendente virtual"
        sub="Os números da Allana aparecem aqui assim que ela for ligada nos números do WhatsApp.">
        <div className="p2-allana-cab">
          <span className="p2-allana-sinal" aria-hidden />
          <div>
            <b>Em preparação</b>
            <span>A Allana ainda não está atendendo. Esta aba já está montada para receber os números dela.</span>
          </div>
        </div>
        <div className="p2-allana-grade">
          {ALLANA_METRICAS.map((m) => (
            <div key={m.t} className="p2-allana-card">
              <span>{m.t}</span>
              <b className="num">—</b>
              <em>{m.d}</em>
              <span className="p2-allana-barras" aria-hidden>{[38, 62, 45, 80, 55, 92, 70].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</span>
            </div>
          ))}
        </div>
      </Secao>
    </>
  );
}
