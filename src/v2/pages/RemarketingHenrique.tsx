/* ============================================================================
   Remarketing — o painel do HENRIQUE (dono 28/11): "uma tela do Henrique… a aba
   de remarketing… saber como estão sendo atendidos os clientes… um dashboard
   mostrando como está o remarketing, se está dando certo. E a gente precisa ver
   as conversas". As conversas moram em /remarketing/conversas (o mesmo inbox do
   WhatsApp, em modo 'remarketing'), fora da tela do WhatsApp.
   Só leitura: henrique_painel (src/data/henriquePainel.ts). Gráficos em BARRAS,
   como os cartões do Painel; colunas das tabelas centralizadas, a 1ª à esquerda.
   ============================================================================ */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BotaoPrimario, CardVidro, EstadoErro, Segmentado, Skeleton } from '../components';
import { CartaoMetrica, CartaoMetricaFixo, GradeMetricas, TituloBloco, diaDoBalao, type SeriesPoint } from '../components/CartaoMetrica';
import { tempoRelativo } from '../lib/tempo';
import { useHenriquePainel, type HenriquePainel, type SituacaoRmk } from '@/data/henriquePainel';
import './remarketingHenrique.css';

type Janela = '7' | '14' | '30';
const fmt = (n: number) => n.toLocaleString('pt-BR');
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
const palavra = (um: string, varios: string) => (v: number) => `${fmt(v)} ${v === 1 ? um : varios}`;
const DIAS_SEMANA = ['', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];

const SITUACAO: Record<SituacaoRmk, { rotulo: string; tom: 'neutro' | 'azul' | 'verde' | 'rubro' | 'ambar' }> = {
  aguardando: { rotulo: 'Ainda não respondeu', tom: 'neutro' },
  respondeu: { rotulo: 'Respondeu', tom: 'azul' },
  aceitou: { rotulo: 'Aceitou a proposta', tom: 'azul' },
  documentos: { rotulo: 'Documentos completos', tom: 'verde' },
  atendente: { rotulo: 'Com o atendente', tom: 'ambar' },
  fechado: { rotulo: 'Fechou', tom: 'verde' },
  recusou: { rotulo: 'Recusou / pediu para parar', tom: 'rubro' },
};

function diasDaSemana(d: number[]): string {
  const s = [...d].sort();
  if (s.join() === '1,2,3,4,5') return 'segunda a sexta';
  if (s.join() === '1,2,3,4,5,6') return 'segunda a sábado';
  return s.map((x) => DIAS_SEMANA[x] ?? '').filter(Boolean).join(', ');
}

/* ---- a faixa do estado: ligado?, número, horário, hoje × teto, fila ---- */
function Estado({ p }: { p: HenriquePainel }) {
  const c = p.config;
  return (
    <CardVidro sobe className="rh-estado">
      <div className="rh-estado-pr">
        <span className={'rh-pilula ' + (c.ligado ? 'on' : 'off')}><i aria-hidden />{c.ligado ? 'Henrique ligado' : 'Henrique desligado'}</span>
        <p className="rh-estado-tx">
          {c.ligado
            ? <>Chama quem parou de responder à Iris há mais de <b>{c.silencioH} h</b>, pelo número <b>{c.canal ?? '—'}</b>, de {diasDaSemana(c.diasSemana)}, das {c.horaIni}h às {c.horaFim}h.</>
            : <>Ele ainda não está chamando ninguém. Quando for ligado, vai chamar quem parou de responder à Iris há mais de <b>{c.silencioH || 36} h</b>, pelo número <b>{c.canal ?? '—'}</b>, de {diasDaSemana(c.diasSemana)}, das {c.horaIni}h às {c.horaFim}h.</>}
        </p>
      </div>
      <dl className="rh-estado-num">
        <div><dt>Hoje</dt><dd className="num">{fmt(p.hoje)}<small> de {fmt(c.tetoDia)}</small></dd></div>
        <div><dt>Na fila</dt><dd className="num">{p.fila == null ? '—' : fmt(p.fila)}</dd></div>
        <div><dt>Número</dt><dd className={'rh-saude ' + (c.canalSaudavel ? 'ok' : 'ruim')}><i aria-hidden />{c.canalSaudavel ? 'Saudável' : c.canalStatus === 'conectado' ? 'Com falhas' : 'Desconectado'}</dd></div>
      </dl>
    </CardVidro>
  );
}

/* ---- o funil em barras deitadas: cada etapa contra os assumidos ---- */
function Funil({ p }: { p: HenriquePainel }) {
  const f = p.funil;
  const linhas: [string, number, string][] = [
    ['Chamados pelo Henrique', f.assumidos, ''],
    ['Responderam', f.responderam, 'voltaram a conversar'],
    ['Aceitaram a proposta', f.aceitaram, 'portabilidade e revisão'],
    ['Documentos completos', f.documentos, 'identidade, comprovante e e-mail'],
    ['Com o atendente', f.comAtendente, 'passaram para a equipe e ainda não fecharam'],
    ['Fecharam', f.fechados, 'viraram cliente'],
  ];
  const topo = Math.max(1, f.assumidos);
  return (
    <CardVidro sobe atraso={0.12} className="rh-sec">
      <div className="rh-funil" role="table" aria-label="Funil do remarketing">
        {linhas.map(([rot, v, sub], i) => (
          <div key={rot} className="rh-funil-l" role="row">
            <div className="rh-funil-rot" role="rowheader"><span>{rot}</span>{sub && <small>{sub}</small>}</div>
            <div className="rh-funil-barra" role="cell" aria-label={`${fmt(v)}`}>
              <i className={i === linhas.length - 1 ? 'fim' : ''} style={{ width: `${Math.max(v > 0 ? 2 : 0, (v / topo) * 100)}%` }} />
            </div>
            <div className="rh-funil-n num" role="cell">{fmt(v)}</div>
            <div className="rh-funil-p num" role="cell">{i === 0 ? '' : `${pct(v, f.assumidos)}%`}</div>
          </div>
        ))}
      </div>
      <p className="rh-nota">
        {f.recusaram > 0
          ? <><b>{fmt(f.recusaram)}</b> {f.recusaram === 1 ? 'cliente recusou ou pediu para parar' : 'clientes recusaram ou pediram para parar'}. Com 3 reclamações no mesmo dia o Henrique para sozinho até o dia seguinte.</>
          : 'Ninguém recusou nem pediu para parar. Com 3 reclamações no mesmo dia o Henrique para sozinho até o dia seguinte.'}
      </p>
    </CardVidro>
  );
}

/* ---- os últimos chamados: quem é, quando, em que pé está; clique abre a conversa ---- */
function Ultimos({ p, agora, abrir }: { p: HenriquePainel; agora: number; abrir: (id: string) => void }) {
  if (p.ultimos.length === 0) {
    return <CardVidro sobe atraso={0.16} className="rh-sec"><div className="rh-vazio">Quando o Henrique chamar o primeiro cliente, ele aparece aqui.</div></CardVidro>;
  }
  return (
    <CardVidro sobe atraso={0.16} className="rh-sec rh-tab-card">
      <table className="rh-tab">
        <thead>
          <tr><th className="rh-c-cli">Cliente</th><th>Chamado</th><th>Respondeu</th><th>Última mensagem</th><th>Situação</th><th aria-label="Abrir" /></tr>
        </thead>
        <tbody>
          {p.ultimos.map((u) => {
            const s = SITUACAO[u.situacao] ?? SITUACAO.aguardando;
            return (
              <tr key={u.conversaId} onClick={() => abrir(u.conversaId)}>
                <td className="rh-c-cli"><span className="rh-av" aria-hidden>{u.nome.split(/\s+/).slice(0, 2).map((x) => x[0]?.toUpperCase()).join('')}</span>{u.nome}</td>
                <td>{tempoRelativo(u.assumidoEm, agora)}</td>
                <td>{u.respondeuEm ? tempoRelativo(u.respondeuEm, agora) : <span className="rh-mudo">—</span>}</td>
                <td>{u.ultimaEm ? tempoRelativo(u.ultimaEm, agora) : <span className="rh-mudo">—</span>}</td>
                <td><span className={'rh-sit ' + s.tom}>{s.rotulo}</span></td>
                <td><button type="button" className="rh-abrir" onClick={(e) => { e.stopPropagation(); abrir(u.conversaId); }}>Abrir conversa</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </CardVidro>
  );
}

export default function RemarketingHenrique() {
  const nav = useNavigate();
  const [janela, setJanela] = useState<Janela>(() => { try { const v = localStorage.getItem('atenvo-rmk-janela'); return v === '7' || v === '30' ? v : '14'; } catch { return '14'; } });
  const mudarJanela = (v: Janela) => { setJanela(v); try { localStorage.setItem('atenvo-rmk-janela', v); } catch { /* aba privada */ } };
  const q = useHenriquePainel(Number(janela));
  const p = q.data;
  const agora = p ? new Date(p.geradoEm).getTime() : Date.now();
  const hoje = new Date(agora).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const serie = (k: 'assumidos' | 'responderam' | 'fechados'): SeriesPoint[] => (p?.serie ?? []).map((d) => ({ date: d.dia, value: d[k] }));
  const sAss = useMemo(() => serie('assumidos'), [p]); // eslint-disable-line react-hooks/exhaustive-deps
  const sResp = useMemo(() => serie('responderam'), [p]); // eslint-disable-line react-hooks/exhaustive-deps
  const sFech = useMemo(() => serie('fechados'), [p]); // eslint-disable-line react-hooks/exhaustive-deps
  const abrir = (id: string) => nav('/remarketing/conversas?conversa=' + encodeURIComponent(id));
  const comuns = { formatarData: (d: string) => diaDoBalao(d, hoje), variacao: false as const, tom: 'neutro' as const };
  const rotJanela = `últimos ${janela} dias`;

  return (
    <div className="rh-pagina" data-remarketing>
      <div className="ph sobe rh-ph">
        <div>
          <h2>Remarketing</h2>
          <p className="rh-sub">O Henrique chama de novo quem parou de responder à Iris e leva até o atendente, como a Iris faz.</p>
        </div>
        <div className="acoes">
          <Segmentado<Janela> rotulo="Período" valor={janela} aoMudar={mudarJanela}
            opcoes={[{ valor: '7', rotulo: '7 dias' }, { valor: '14', rotulo: '14 dias' }, { valor: '30', rotulo: '30 dias' }]} />
          <BotaoPrimario onClick={() => nav('/remarketing/conversas')}>Ver as conversas</BotaoPrimario>
        </div>
      </div>

      {q.isError && !p && (
        <CardVidro sobe className="rh-sec"><EstadoErro descricao="Não foi possível carregar o painel do remarketing." aoTentarDeNovo={() => void q.refetch()} /></CardVidro>
      )}
      {!p && !q.isError && (
        <div className="rh-carregando" aria-busy><Skeleton altura={92} raio={14} /><Skeleton altura={180} raio={14} /><Skeleton altura={260} raio={14} /></div>
      )}

      {p && (
        <>
          <Estado p={p} />

          <div className="rvm-bloco rh-cards">
            <GradeMetricas rotulo="Resumo do remarketing">
              <CartaoMetrica icone="envia" titulo="Chamados pelo Henrique" data={sAss} total={fmt(p.funil.assumidos)}
                formatar={palavra('chamado', 'chamados')} {...comuns} numSub={`${rotJanela} · hoje ${fmt(p.hoje)}`} rodape="Dia a dia" />
              <CartaoMetrica icone="balao" titulo="Responderam" data={sResp} total={fmt(p.funil.responderam)}
                formatar={palavra('resposta', 'respostas')} {...comuns} numSub={`${pct(p.funil.responderam, p.funil.assumidos)}% dos chamados`} rodape="Dia a dia, pela 1ª resposta" />
              <CartaoMetrica icone="trofeu" titulo="Fecharam" data={sFech} total={fmt(p.funil.fechados)}
                formatar={palavra('fechado', 'fechados')} {...comuns} numSub={`${pct(p.funil.fechados, p.funil.assumidos)}% dos chamados`} rodape="Dia a dia, pelo fechamento" />
              <CartaoMetricaFixo icone="porcento" titulo="Está dando certo?"
                valor={p.funil.assumidos ? `${pct(p.funil.responderam, p.funil.assumidos)}%` : '—'}
                detalhe={p.funil.assumidos
                  ? <span>voltaram a conversar · <b>{pct(p.funil.aceitaram, p.funil.assumidos)}%</b> aceitaram</span>
                  : 'ainda sem clientes chamados'}
                rodape={rotJanela} />
            </GradeMetricas>
          </div>

          <TituloBloco titulo="Do chamado ao fechamento" sub={`Os clientes que o Henrique chamou nos ${rotJanela} e até onde cada um chegou.`} />
          <Funil p={p} />

          <TituloBloco titulo="Últimos clientes chamados" sub="Clique para abrir a conversa." />
          <Ultimos p={p} agora={agora} abrir={abrir} />
        </>
      )}
    </div>
  );
}
