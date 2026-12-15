import { ResumoDiaAba } from './dashboardV5/ResumoDiaAba';
import { FinanceiroAba } from './dashboardV5/FinanceiroAba';
import { CrmAba } from './dashboardV5/CrmAba';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { DASH_V5_MAX_DIAS, DASH_V5_REAL, MSG_ABA_NAO_LIGADA, periodoDash, useDashV5, type PresetDash } from '@/data/dashboardV5';
import { useDashAtendentesAba, useDashCampanhas } from '@/data/dashboardV5.abas';
import { useOrg } from '@/context/OrgContext';
import { useDashAnuncios } from '@/data/anuncios';
import { useDashAoVivo } from '@/data/aoVivo';
import { temRecurso } from '../data/config/recursos';
import { janelaMapaV5, periodoAnteriorV5, rotuloComparacaoV5 } from '@/data/dashboardV5.periodo';
import { addDias, spHoje } from '@/data/relatorios';
import { CardVidro, EstadoErro, Segmentado } from '../components';
import { Cabecalho, rotuloPeriodoV5 } from './dashboardV5/Cabecalho';
import { KpisSkeleton } from './dashboardV5/Kpis';
import { KpisCartoes } from './dashboardV5/KpisCartoes';
import { PorNumeroSkeleton } from './dashboardV5/PorNumero';
import { AllanaAba, NumerosCartoes, RankingAtendentes, Tendencia } from './dashboardV5/Painel2';
import { Motivos, MotivosSkeleton } from './dashboardV5/Motivos';
import { Mapa, MapaSkeleton } from './dashboardV5/Mapa';
import { Robo, RoboSkeleton } from './dashboardV5/Robo';
import { Anuncio, AnuncioSkeleton } from './dashboardV5/Anuncio';
import { Campanhas, CampanhasSkeleton } from './dashboardV5/Campanhas';
import { AtendentesAba, AtendentesAbaSkeleton } from './dashboardV5/AtendentesAba';
import { AnunciosAba, AnunciosAbaSkeleton } from './dashboardV5/AnunciosAba';
import { AoVivoAba, AoVivoAbaSkeleton } from './dashboardV5/AoVivoAba';
import { TempoResposta } from './dashboardV5/TempoResposta';
import { Destaque } from './dashboardV5/Destaque';
import './dashboardV5/dashboardV5.css';
import { AllanaCarregando } from '../components/MascoteAllana';

/* ------------------------------------------------------------------
   Dashboard v5 em ABAS (12/11) — pedido do dono: "dividir em telas":
   Visão geral (os seis itens de 21/10, como sempre) · Campanhas (melhor do
   dia/semana/mês, ondas, retornos, parente) · Atendentes (os dois relógios,
   campanha × atendente, carteira) · Iris (funil, documentos, tempo e o VIGIA,
   que muda de casa para cá). 27/11: entram as abas do Reviza (Ao vivo, Anúncios,
   Resumo do dia, Financeiro e CRM). O período é GLOBAL, acima da linha de abas.
   Uma RPC por aba + período; cada aba só busca quando aberta. Demo é o
   contrato: em `vite --mode demo` os mesmos hooks devolvem as fixtures.
   ------------------------------------------------------------------ */

const ABAS = [
  { valor: 'geral', rotulo: 'Visão geral' },
  { valor: 'aovivo', rotulo: 'Ao vivo' }, // 25/11: as conversas abertas AGORA, uma coluna por atendente, equipe ou etiqueta (só com o recurso 'ao-vivo')
  { valor: 'campanhas', rotulo: 'Campanhas' },
  { valor: 'anuncios', rotulo: 'Anúncios' }, // 25/11: os anúncios do Facebook — investido, custo por lead, qual campanha roda melhor (só com o recurso 'anuncios')
  { valor: 'atendentes', rotulo: 'Atendentes' },
  { valor: 'allana', rotulo: 'Allana' }, // 15/12 (dono): a Iris saiu; a aba é da Allana (em preparação até ela ser ligada)
  { valor: 'resumo', rotulo: 'Resumo do dia' }, // 25/11: o dia da equipe numa tela só + o aviso no sino (só com o recurso 'resumo-dia')
  { valor: 'financeiro', rotulo: 'Financeiro' }, // 26/11: receita, cobranças, por responsável e por produto (só com o recurso 'financeiro')
  { valor: 'crm', rotulo: 'CRM' }, // 26/11: estados, funil por etapa, etiquetas, próximas reuniões e tarefas (só com o recurso 'crm-extra')
] as const;
type AbaDash = typeof ABAS[number]['valor'];
/** as abas desta instalação: Anúncios e Ao vivo só com o recurso ligado (a parte do servidor existe) */
const abasVisiveis = () => ABAS.filter((a) => (a.valor !== 'anuncios' || temRecurso('anuncios')) && (a.valor !== 'aovivo' || temRecurso('ao-vivo')) && (a.valor !== 'resumo' || temRecurso('resumo-dia')) && (a.valor !== 'financeiro' || temRecurso('financeiro')) && (a.valor !== 'crm' || temRecurso('crm-extra')));
/* 15/12 (dono: "vai ser liberado para toda a equipe ver"): a equipe vê Visão geral, Campanhas, Atendentes, Allana e
   Resumo do dia; Ao vivo, Anúncios, Financeiro e CRM seguem só do administrador (o servidor também trava as três primeiras) */
const SO_ADMIN = new Set<string>(['aovivo', 'anuncios', 'financeiro', 'crm']);
const abasDe = (admin: boolean) => abasVisiveis().filter((a) => admin || !SO_ADMIN.has(a.valor));
const ehAba = (v: string | null, admin = true): v is AbaDash => abasDe(admin).some((a) => a.valor === v);

/** teto do personalizado em diferença de datas (fim − início): 44 = 45 dias, o teto da RPC */
const MAX_DIF = DASH_V5_MAX_DIAS - 1;
const difDias = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/** "Hoje" de São Paulo que VIRA à meia-noite com a página aberta (o escritório deixa o
 *  dashboard ligado): um timer re-renderiza na virada, e o período é recalculado. */
function useHojeSP(): string {
  const hoje = spHoje();
  const [, setTique] = useState(0);
  useEffect(() => {
    const ms = Date.parse(`${addDias(hoje, 1)}T00:00:00-03:00`) - Date.now() + 1_000;
    const t = window.setTimeout(() => setTique((x) => x + 1), Math.max(1_000, Math.min(ms, 2_147_000_000)));
    return () => window.clearTimeout(t);
  }, [hoje]);
  return hoje;
}

/* Primeira abertura (sem foto guardada neste navegador) — dono 30/10: "coloca aquela tela de
   carregando que a gente colocou no WhatsApp e no Kanban". Fica por cima dos esqueletos. É uma
   chamada só ao banco, então a barra é de espera (sem porcentagem inventada). */
function CarregandoDash() {
  return (
    <div className="d5-carr" role="status" aria-live="polite" data-carregando-proprio>
      <div className="d5-carr-caixa">
        <span className="d5-carr-ic" aria-hidden><AllanaCarregando /></span>
        <strong>Carregando o Dashboard</strong>
        <span className="d5-carr-txt">Calculando as entradas, os fechados e o desempenho da equipe. Só um instante.</span>
        <span className="d5-carr-barra"><i /></span>
      </div>
    </div>
  );
}

/** Erro da aba quando não há nem dado velho; com dado velho, só o aviso em cima. */
function ErroAba({ q }: { q: { isError: boolean; error: unknown; refetch: () => unknown; data: unknown } }) {
  if (!q.isError) return null;
  // a rotina não existe neste servidor: é um aviso calmo, não um erro para tentar de novo
  if ((q.error as Error)?.message === MSG_ABA_NAO_LIGADA) return <p className="d5-aviso" role="status">{MSG_ABA_NAO_LIGADA}</p>;
  if (q.data) {
    return (
      <p className="d5-aviso" role="status">
        {(q.error as Error)?.message || 'Não foi possível atualizar agora.'} Os números abaixo são da última leitura.
      </p>
    );
  }
  return (
    <CardVidro className="d5-sec d5-erro">
      <EstadoErro
        titulo="Não foi possível carregar esta aba"
        descricao={(q.error as Error)?.message || 'Verifique a conexão e tente de novo.'}
        aoTentarDeNovo={() => void q.refetch()}
      />
    </CardVidro>
  );
}

export default function DashboardV2() {
  const hoje = useHojeSP();
  const [preset, setPresetRaw] = useState<PresetDash>('hoje');
  const [ini, setIniRaw] = useState(() => addDias(spHoje(), -6));
  const [fim, setFimRaw] = useState(() => spHoje());
  const [mesCaf, setMesCaf] = useState(0); // 0 = mês comercial corrente; -1 = anterior…
  const [dia, setDia] = useState(() => spHoje()); // preset 'dia': o dia escolhido (chips dos últimos 7 dias ou a data)
  const setPreset = (v: PresetDash) => { setPresetRaw(v); if (v !== 'mes_caf') setMesCaf(0); };
  // personalizado: mantém o intervalo dentro do teto puxando a outra ponta
  const setIni = (v: string) => { setIniRaw(v); if (difDias(v, fim) > MAX_DIF) setFimRaw(addDias(v, MAX_DIF)); };
  const setFim = (v: string) => { setFimRaw(v); if (difDias(ini, v) > MAX_DIF) setIniRaw(addDias(v, -MAX_DIF)); };

  // aba na URL (?aba=campanhas): sobrevive ao F5 e vira link compartilhável
  const [params, setParams] = useSearchParams();
  const { currentOrg } = useOrg();
  const admin = !currentOrg || currentOrg.role === 'admin';
  const aba: AbaDash = ehAba(params.get('aba'), admin) ? (params.get('aba') as AbaDash) : 'geral';
  const setAba = (v: AbaDash) => {
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (v === 'geral') n.delete('aba'); else n.set('aba', v);
      return n;
    }, { replace: true });
  };

  // `hoje` entra nas dependências: depois da meia-noite "Hoje" passa a ser o dia novo
  const periodo = useMemo(() => periodoDash(preset, ini, fim, mesCaf, dia), [preset, ini, fim, mesCaf, dia, hoje]); // eslint-disable-line react-hooks/exhaustive-deps
  const qc = useQueryClient();
  const q = useDashV5(periodo);
  const qCamp = useDashCampanhas(periodo, aba === 'campanhas');
  const qAt = useDashAtendentesAba(periodo, aba === 'atendentes');
  const qAn = useDashAnuncios(periodo, aba === 'anuncios');
  const qAo = useDashAoVivo(aba === 'aovivo');
  const d = q.data;
  const carregando = !d;

  // esmaecer na troca de período: o da aba aberta
  const qAtivo = aba === 'geral' ? q : aba === 'campanhas' ? qCamp : aba === 'anuncios' ? qAn : aba === 'aovivo' ? qAo : qAt;
  const trocando = qAtivo.isPlaceholderData && qAtivo.isFetching;

  // o trecho do anterior que a busca comparou: sai do MESMO instante com que o hook cortou
  // a janela (buscaEm), então o rótulo nomeia o minuto que foi de fato para a RPC
  const buscaEm = d?.buscaEm ?? null;
  const comparacao = useMemo(
    () => rotuloComparacaoV5(periodoAnteriorV5(periodo, buscaEm ? new Date(buscaEm) : new Date()), periodo, hoje),
    [periodo, buscaEm, hoje],
  );
  const janelaMapa = useMemo(() => janelaMapaV5(periodo, hoje), [periodo, hoje]);

  const atualizar = () => {
    void qAtivo.refetch();
    if (aba === 'geral') { void qc.invalidateQueries({ queryKey: ['dash-v5-atendentes'] }); void qc.invalidateQueries({ queryKey: ['dash-v5-campanhas'] }); }
  };

  return (
    <div className="d5-pg" aria-busy={trocando || undefined}>
      <Cabecalho
        preset={preset} setPreset={setPreset} periodo={periodo}
        rotulo={aba === 'aovivo' ? 'Agora, ao vivo: atualiza sozinho a cada 30 segundos' : aba === 'resumo' ? 'Um dia só: escolha o dia logo abaixo' : aba === 'financeiro' ? 'O período e o responsável ficam logo abaixo' : rotuloPeriodoV5(preset, periodo, hoje)}
        semPeriodo={aba === 'aovivo' || aba === 'resumo' || aba === 'financeiro'}
        ini={ini} fim={fim} setIni={setIni} setFim={setFim} hoje={hoje}
        mesCaf={mesCaf} setMesCaf={setMesCaf} dia={dia} setDia={setDia}
        geradoEm={(qAtivo.data as { geradoEm?: string } | undefined)?.geradoEm ?? d?.geradoEm ?? null}
        atualizando={qAtivo.isFetching}
        aoAtualizar={atualizar}
        demo={!DASH_V5_REAL}
      />

      <nav className="d5-abas" aria-label="Seções do dashboard">
        <Segmentado<AbaDash>
          opcoes={abasDe(admin).map((a) => ({ valor: a.valor, rotulo: a.rotulo }))}
          valor={aba} aoMudar={setAba} rotulo="Seção do dashboard" />
      </nav>

      {aba === 'geral' && (
        q.isError && !d ? (
          <CardVidro className="d5-sec d5-erro">
            <EstadoErro
              titulo="Não foi possível carregar o dashboard"
              descricao={(q.error as Error)?.message || 'Verifique a conexão e tente de novo.'}
              aoTentarDeNovo={() => void q.refetch()}
            />
          </CardVidro>
        ) : (
          <>
            {q.isError && d && (
              <p className="d5-aviso" role="status">
                {(q.error as Error)?.message || 'Não foi possível atualizar agora.'} Os números abaixo são da última leitura.
              </p>
            )}

            {/* os 4 números do topo como cards de métrica com gráfico (dono 14/11), no período do topo;
                os de antes (Kpis) ficam só para o esqueleto da primeira carga */}
            {/* 14/12: o topo no desenho da Allana (frase, número grande, barras e o que chama atenção) */}
            {!carregando && <Destaque d={d} hoje={hoje} rotuloPeriodo={rotuloPeriodoV5(preset, periodo, hoje)} umDia={preset === 'hoje'} />}
            {carregando ? <KpisSkeleton /> : <KpisCartoes k={d.kpis} ant={d.kpisAnterior} comparacao={comparacao} periodo={periodo} hoje={hoje} rotuloPeriodo={rotuloPeriodoV5(preset, periodo, hoje)} />}

            {/* 15/12 (dono: "um top 3, um ranking dos atendentes… a tendência bem melhor… entradas por número mais
                atraente e completo"): cada bloco com o seu próprio período */}
            <RankingAtendentes />
            <div className="p2-linha">
              <Tendencia />
              {carregando ? <MotivosSkeleton /> : <Motivos ne={d.ne} />}
            </div>
            {carregando ? <PorNumeroSkeleton /> : <NumerosCartoes canais={d.canais} />}

            {carregando ? <AnuncioSkeleton /> : <Anuncio canais={d.canais} />}

            {carregando ? <RoboSkeleton /> : d.robo && <Robo robo={d.robo} />}

            {carregando ? <MapaSkeleton /> : <Mapa mapa={d.mapa} janela={janelaMapa} hoje={hoje} geradoEm={d.geradoEm} />}

            {carregando && <CarregandoDash />}
          </>
        )
      )}

      {aba === 'campanhas' && (
        <>
          <ErroAba q={qCamp} />
          {qCamp.data
            ? <Campanhas d={qCamp.data} periodo={periodo} hoje={hoje} />
            : !qCamp.isError && <CampanhasSkeleton />}
        </>
      )}

      {aba === 'aovivo' && (
        <>
          <ErroAba q={qAo} />
          {qAo.data
            ? <AoVivoAba d={qAo.data} />
            : !qAo.isError && <AoVivoAbaSkeleton />}
        </>
      )}

      {aba === 'resumo' && <ResumoDiaAba hoje={hoje} />}
      {aba === 'financeiro' && <FinanceiroAba />}
      {aba === 'crm' && <CrmAba />}

      {aba === 'anuncios' && (
        <>
          <ErroAba q={qAn} />
          {qAn.data
            ? <AnunciosAba d={qAn.data} periodo={periodo} hoje={hoje} comparacao={comparacao} />
            : !qAn.isError && <AnunciosAbaSkeleton />}
        </>
      )}

      {aba === 'atendentes' && (
        <>
          {/* 25/11: tempo de resposta da equipe com meta — consulta própria, aparece mesmo se o resto da aba não estiver ligado */}
          {admin && temRecurso('tempo-resposta') && <TempoResposta periodo={periodo} hoje={hoje} comparacao={comparacao} />}
          <ErroAba q={qAt} />
          {qAt.data
            ? <AtendentesAba d={qAt.data} periodo={periodo} hoje={hoje} />
            : !qAt.isError && <AtendentesAbaSkeleton />}
        </>
      )}

      {aba === 'allana' && <AllanaAba />}
    </div>
  );
}
