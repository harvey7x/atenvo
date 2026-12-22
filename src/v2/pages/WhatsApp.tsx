import { AllanaCarregando } from '../components/MascoteAllana';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { WA_REAL, buscarNasAntigas, useListaInteira, useAllanaAssumido, useAllanaAssumir, mascararNumero, waRecarregarAudio, waValidarNumero, waVincularNumero, useWaAtividades, useMensagensAgendadas, useAgendarSequencia, useEditarAgendamento, useCancelarAgendamento, normalizeWaPhone } from '@/data/whatsapp';
import type { WaContact, WaMessage } from '@/data/whatsappDemo';
import { FIXAR_MINHA_LIGADO, useFixarParaMim, useMinhasFixadas } from '@/data/fixadasMinhas';
import { useStatusDefs, useEtiquetas, useOrgUsuarios, useAtendimentoActions } from '@/data/atendimento';
import { useScripts, useScriptCategorias, traduzErroEnvio, aguardarConfirmacaoEnvio, type Script, type ScriptCategoria, type VarCtx } from '@/data/scripts';
import { useScriptsResumoEtapas } from '../hooks/scriptsResumo';
import { useJanelaCanal, rotuloJanela } from '@/data/cloudApi';
import { useSlaAlertas } from '@/data/sla';
import { indexPorChave, tipoLabel, tempoRelativo } from '@/data/slaView';
import { useVacuoRepasses, repassesPorConversa, useRadarMeus, radarPorConversa, useConcluirLigacao, useVacuoConfig, type VacuoRepasse } from '@/data/vacuo';
import { RadarSelosCard, RadarSeloCabecalho, RadarProximo, useRadarEmSequencia, radarDicaLigar } from '../components/RadarSelos';
import { rt, rtTit, rtTxt, textoErroLigacao } from '../lib/radarTextos';
import { IcEraDe, IcLigar, IcEmDia } from '../components/RadarIcones';
import { useOportunidadesDoContato, useFunisDaOrg, chamarGarantirEntrada, useColunasFunil, useMoverOportunidade, classificarMovimento, MOTIVOS_NAO_ELEGIVEL, traduzErroKanban, bloqueioAdministrativo, bloqueioAssinar } from '@/data/kanban';
import { useAdmStatus } from '@/data/admFechados';
import { useChecklist } from '@/data/checklist';
import { useCobrancas } from '@/data/cobrancas';
import { corDaEtiqueta, podeGerenciarAtendimento, PALETA_CORES } from '@/types/atendimento';
import { textoBloqueio, analisarNome, conversaAtiva } from '@/lib/higieneConversa';
import { responsavelEfetivo } from '@/lib/conversaEtiquetas';
import { chaveDiaSP, construirItensConversa, type ItemConversa } from '@/lib/dataConversa';
import { canalValidoParaEnvio, itensParaRpc } from '@/lib/agendamentoMensagem';
import { initials } from '@/lib/avatar';
import { useVisibilidade } from '@/lib/visibilidade';
import { donosDaPrevia } from '../data/config/equipes';
import { temRecurso } from '../data/config/recursos';
import { isRevizaMode } from '@/lib/supabase';
import { BarraSelecao, BuscaNaConversa, DesempenhoChat, EncaminharMensagem, ProximasReunioes } from '../components/ConversaExtras';
import { baixarTexto, linkDaConversa, nomeArquivoConversa, textoDaConversa } from '../lib/exportarConversa';
import { TarefasDaConversa } from './tarefas/TarefasDaConversa';
import { useAuth } from '@/context/AuthContext';
import { useOrg } from '@/context/OrgContext';
import { MediaComposer } from '@/components/MediaComposer';
import { ScriptSequenceModal } from '@/components/ScriptSequenceModal';
import { FichaJudicialBox } from '@/components/FichaJudicialBox';
import { FichaJudicialModal } from '@/components/FichaJudicialModal';
import { fichaDemoDoContato } from '@/data/fichaJudicial';
import { useSendWaMessage, useAssinaturaMarca } from '@/data/whatsapp';
import { useIaEstadoConversa, useIaToggle, useIaRecomecar, type IaEstadoConversa, type IaPausa } from '@/data/whatsapp';
import { PROGRESSO_WA } from '@/data/whatsapp';
import { pctProgresso, useProgressoCarga } from '@/data/progressoCarga';
import { mensagemAssumir, useAlertasLeadQuente } from '@/data/alertasLeadQuente';
import { AlertaLeadQuenteModal } from '../components/AlertaLeadQuenteModal';
import { useIrisCarteira } from '../hooks/useEhIris';
import { useAcessoFila } from '../hooks/useAcessoFila';
import { useInboxWhatsApp, type AvisoInbox } from '../hooks/useInboxWhatsApp';
import { assinaturaAtendente } from '../hooks/inboxWhatsApp';
import { AudioRecorderV2 } from '../components/AudioRecorderV2';
import { VisualizadorImagem } from '../components/VisualizadorImagem';
import { MidiasPainel, MidiasResumo, VideoAberto } from '../components/MidiasContato';
import { textoDoMotivo, useRegistrarFechamento, type MotivoFechamento } from '@/data/fechamento';
import { opcoesDeFechamento, useMotivos } from '@/data/motivosFechamento';
import { rotuloBotao, useConfigVenda } from '@/data/vendaOrigem';
import { CamposDoCliente } from '../components/CamposDoCliente';
import { FinanceiroDoCliente } from '../components/FinanceiroDoCliente';
import { CofrePortao } from '../components/CofrePortao';
import { AplicarSequencia } from '../components/AplicarSequencia';
import '../pages/automacoes.css';
import { useCofreDaConversa } from '@/data/cofre';
import { DocumentosDaConversa, ResumoAtendimento, iaPropriaLigada } from '../components/IaPropria';
import { useIaDisponivel, useSugerirResposta } from '@/data/iaPropria';
import { midiasDaConversa, type AbaMidia, type ItemMidia } from '../lib/midiasConversa';
import { AgendarMensagemModalV2 } from './AgendarMensagemModalV2';
import { CLASSE_RAIZ_PORTAL } from '../components/portal';
import { BotaoMini, BotaoPrimario, BotaoSec, ConfirmDialogV2, EstadoErro, FotoCliente, ModalV2, Segmentado, Skeleton } from '../components';
import { IcNota } from '../components/NotaInterna';
import { useCriarNota, useNotasLocais, mesclarNotas, mencaoEmCurso, filtrarMembros, inserirMencao, juntarNomes, validarNota, EQUIPE_DEMO_NOTAS, NOTA_MAX, type Membro } from '@/data/notasInternas';
import { Bolha, Ic, IcBot, IcDoc } from '../components/BolhaWa';
import { corDaSituacao, nomeExibicao, situacaoDe, tierEspera } from '../lib/waUi';
import { IA_OPCOES, PERIODO_OPCOES, SITUACAO_OPCOES, etapasDaLista, passaFiltroInbox, type FiltrosInbox } from '../lib/filtroInbox';
import { seedWa } from './whatsappSeed';
import { formatarTelefone } from '../lib/telefone';
import { PaletaScripts, SCRIPTS_DEMO, CATEGORIAS_DEMO } from './scriptsPaleta';
import './whatsapp.css';
import './whatsappPro.css'; // atendimento renovado (dono 29/10) — só age com [data-inbox-pro] na raiz

/* ------------------------------------------------------------------
   WhatsApp v2 — inbox de atendimento (anatomia pg-wa: fila 296px ·
   conversa · contexto 266px). A máquina vive em useInboxWhatsApp
   (extração fiel da v1); aqui é só UI. Respostas rápidas = ponte dos
   Scripts (useScripts reais → ScriptSequenceModal, nunca envio cego).
   OPT-OUT inviolável: contato em relacionamento_bloqueio mostra o
   estado e bloqueia envio com motivo visível (precedente Contatos).
   REGRA DE OURO: mutações só no demo; no real esta página só é
   validada em leitura — enviar mensagem é falar com cliente real.
   ------------------------------------------------------------------ */

/* "Identificar senha / e-mail" (dono 29/10): sugere o trecho da mensagem do cliente; o atendente confere e
   edita antes de salvar. Trecho marcado com o mouse vence (vem pronto do balão); senão, heurística simples. */
function sugerirDado(texto: string, campo: 'senha' | 'email'): string {
  const t = texto.trim();
  if (campo === 'email') return (t.match(/[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"'.,;:!?)]+/)?.[0] ?? t).toLowerCase();
  if (!/\s/.test(t)) return t;
  const aposSenha = t.match(/senha[^:\n]*?(?:\bé\b|\be\b|\beh\b|:|=)\s*["“']?([^\s"”']+)/i)?.[1];
  if (aposSenha) return aposSenha.replace(/[.,;!?]+$/, '');
  const tokens = t.split(/\s+/).map((x) => x.replace(/^[("“']+|[)"”'.,;!?]+$/g, ''));
  return tokens.filter((x) => /\d/.test(x) && /[a-zA-Z@#$%&*!]/.test(x)).sort((a, b) => b.length - a.length)[0] ?? t;
}

const FOCO_KEY = 'atenvo-wa-foco';
const ABA_KEY = 'atenvo-wa-aba';
const GRUPOS_KEY = 'atenvo-wa-grupos-fechados';
const ABA_PV_KEY = 'atenvo-pv-aba';
// Atendimento: SEM a aba "Fechados" — os clientes fechados (ganho) moram na tela própria
// Pós-venda (/pos-venda), que reaproveita este mesmo inbox em modo 'posvenda' (pedido do dono 19/11).
const TABS_ATEND = [
  ['todos', 'Todos'], ['meus', 'Meus'], ['naoatrib', 'Não atribuídos'],
  ['naolidas', 'Não lidas'], ['pendentes', 'Pendentes'], ['ia', 'IA'], ['iris', 'Iris'], ['perdidos', 'Perdidos'], ['arquivadas', 'Arquivadas'],
] as const;
const TABS_PV = [['fechados', 'Todos'], ['pvaguarda', 'Aguardando resposta']] as const;
// Remarketing (dono 28/11): as conversas do HENRIQUE saem do WhatsApp e moram na tela própria (/remarketing/conversas)
const TABS_RMK = [['rmk', 'Todos'], ['rmkaguarda', 'Aguardando resposta'], ['rmkhen', 'Henrique atendendo'], ['rmkatd', 'Com atendente']] as const;
type TabId = typeof TABS_ATEND[number][0] | typeof TABS_PV[number][0] | typeof TABS_RMK[number][0];
const ABA_RMK_KEY = 'atenvo-rmk-aba';
/** conversa do remarketing: o Henrique assumiu (ia_sessoes.dados.agente) e o cliente ainda não fechou nem foi perdido */
const ehRemarketing = (c: WaContact, variante: string) => c.iaAgente === 'henrique' && variante !== 'ganho' && variante !== 'perdido';
/* ⚠ do card: só o que o Radar NÃO cobre (dono 29/10: "deixa o Radar como o único aviso de cliente sem
   resposta"). "Sem resposta" é do Radar — selo próprio, por dono, no horário útil — e "parado / 2 dias sem
   fechamento" é assunto do Kanban; os dois saíram daqui. */
const FORA_DO_ALERTA = new Set<string>([
  'vacuo_aviso', 'vacuo_fechado', 'robo_ligar', 'vacuo_cutucada',
  'atendimento_sem_resposta', 'cliente_qualificado_aguardando_atendimento', 'lead_quente_aguardando',
  'parado_ha_muito_tempo', 'prazo_2_dias_em_risco', 'prazo_2_dias_estourado',
]);
// visibilidade (22/10): só o admin vê a carteira de todos — para os demais estas abas não existem
const ABAS_SO_ADMIN: readonly TabId[] = ['todos', 'naoatrib'];
// Situação/IA/Período + o PREDICADO dos filtros agora vivem em ../lib/filtroInbox —
// regra compartilhada com o chat mobile (18/09): mudar lá muda as duas telas juntas.

const IcWa = () => <Ic><path d="M21 11.5a8.4 8.4 0 01-9 8.4 8.9 8.9 0 01-3.8-.8L3 20l1-4.9a8.3 8.3 0 01-1-4A8.4 8.4 0 0112 3a8.4 8.4 0 019 8.5z" /></Ic>;

/* Partida a frio do inbox (dono 30/10: "coloca uma mensagem igual, tipo iniciando o WhatsApp,
   carregando mensagens"). Fica no lugar do "Selecione uma conversa" enquanto a lista chega;
   a barra é o progresso REAL (faixas de conversas já recebidas — ver useWaConversations). */
function IniciandoWhatsApp() {
  const p = useProgressoCarga(PROGRESSO_WA);
  const pct = pctProgresso(p);
  return (
    <div className="wa-carr" role="status" aria-live="polite" aria-busy data-carregando-proprio>
      <div className="wa-carr-caixa">
        <span className="wa-carr-ic" aria-hidden><AllanaCarregando /></span>
        <strong>Carregando as conversas</strong>
        <span className="wa-carr-txt">Buscando as conversas e as últimas mensagens. Só um instante.</span>
        <span className={'wa-carr-barra' + (pct === 0 ? ' indet' : '')}>
          <i style={pct > 0 ? { width: `${Math.max(pct, 6)}%` } : undefined} />
        </span>
        <span className="wa-carr-num num">
          {p && p.itens > 0 ? `${p.itens.toLocaleString('pt-BR')} conversas · ${pct}%` : 'Conectando ao WhatsApp…'}
        </span>
      </div>
    </div>
  );
}
const IcBusca = () => <Ic><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Ic>;
const IcMais = () => <Ic><path d="M12 5v14M5 12h14" /></Ic>;
const IcFunil = () => <Ic><path d="M3 5h18l-7 8v5l-4 2v-7z" /></Ic>;
// ícones das seções do painel de filtros (mesmo traço 1.8)
const IcEtq = () => <Ic><path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.4 1.4 0 0 1 0 2l-6.2 6.2a1.4 1.4 0 0 1-2 0z" /><circle cx="8" cy="8" r="1.4" /></Ic>;
const IcGente = () => <Ic><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c.9-3.6 3.6-5.5 7-5.5s6.1 1.9 7 5.5" /></Ic>;
const IcBandeira = () => <Ic><path d="M5 21V4" /><path d="M5 4h11l-2 4 2 4H5" /></Ic>;
const IcColunas = () => <Ic><rect x="3.5" y="4" width="5" height="16" rx="1.5" /><rect x="10.5" y="4" width="5" height="11" rx="1.5" /><rect x="17.5" y="4" width="3" height="7" rx="1.2" /></Ic>;
const IcFone = () => <Ic><rect x="7" y="2.8" width="10" height="18.4" rx="2.4" /><path d="M11 17.6h2" /></Ic>;
const IcElo = () => <Ic><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></Ic>;
const IcSino = () => <Ic><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></Ic>;
const IcDots = () => <Ic fill><circle cx="12" cy="5" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="12" cy="19" r="1.5" /></Ic>;
const IcPin = () => <Ic><path d="M9 3h6l-1 6 3.5 3v2h-11v-2l3.5-3z" /><path d="M12 14v7" /></Ic>;
const IcImg = () => <Ic><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="m5 18 5-5 3 3 3-3 3 3" /></Ic>;
const IcVideo = () => <Ic><rect x="3" y="6" width="13" height="12" rx="2.5" /><path d="m16 10 5-3v10l-5-3z" /></Ic>;
const IcClock = () => <Ic><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Ic>;
const IcSend = () => <Ic><path d="M4 12l16-8-6 16-2.5-6.5z" /></Ic>;
const IcRaio = () => <Ic><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></Ic>;
const IcContato = () => <Ic><circle cx="10" cy="8" r="3.2" /><path d="M4.5 19.5c.7-3 2.8-4.6 5.5-4.6s4.8 1.6 5.5 4.6" /><path d="M17.5 7.5h4.5" /><path d="M19.75 5.25v4.5" /></Ic>;
const IcCopy = () => <Ic><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></Ic>;
const IcFoco = () => <Ic><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" /></Ic>;
// crítica 12/11: os emojis (🔕 🗄️ 📌) do cromo viram ícones de traço; voltar/dados no celular
const IcSilencio = () => <Ic><path d="M9.5 20.5a2.5 2.5 0 0 0 5 0" /><path d="M17.5 13.5V11a5.5 5.5 0 0 0-8.6-4.5M6.5 9.6V16L5 18h12.5" /><path d="m3.5 3.5 17 17" /></Ic>;
const IcArquivo = () => <Ic><rect x="3.5" y="4.5" width="17" height="4.5" rx="1.2" /><path d="M5 9v9.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V9" /><path d="M10 13h4" /></Ic>;
const IcVoltar = () => <Ic><path d="m14.5 6-6 6 6 6" /></Ic>;
const IcOk = () => <Ic><path d="m5 12.5 4.5 4.5L19 7.5" /></Ic>;
const IcInfo = () => <Ic><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5" /><path d="M12 8h.01" /></Ic>;
// dono 27/11 ("tudo enquadrado, alinhado"): as ações do cabeçalho da conversa têm ícone — com a coluna
// apertada (painel de dados + barra lateral abertos) fica só ele, com o nome na dica (ver whatsappPro.css)
const IcTransferir = () => <Ic><path d="M4 7.5h13l-3-3" /><path d="M20 16.5H7l3 3" /></Ic>;
const IcFila = () => <Ic><path d="M4 6.5h16M4 12h9M4 17.5h6" /><path d="m16.5 14 3 3-3 3" /></Ic>;
const IcPainelDados = () => <Ic><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M14.5 4.5v15" /><path d="M16.5 9h2M16.5 12h2" /></Ic>;

/* telefone no formato único (crítica 12/11): "(51) •••••-4407"; fora do padrão brasileiro, a máscara de sempre */
const numeroMascarado = (n: string | null | undefined) => {
  const f = formatarTelefone(n, { mascarar: true });
  return f && f.includes('•') ? f : mascararNumero(n);
};
/* hora da última mensagem na lista (uma só marca de tempo por linha): hoje "14:38", ontem "Ontem",
   na semana o dia ("seg."), antes a data ("12/11") — fuso de São Paulo */
const FUSO = 'America/Sao_Paulo';
function horaDaLista(ms: number | null | undefined, agoraMs: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const dia = (x: Date) => x.toLocaleDateString('pt-BR', { timeZone: FUSO });
  const hoje = new Date(agoraMs);
  if (dia(d) === dia(hoje)) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: FUSO });
  if (dia(d) === dia(new Date(agoraMs - 86_400_000))) return 'Ontem';
  if (agoraMs - ms < 6 * 86_400_000) return d.toLocaleDateString('pt-BR', { weekday: 'short', timeZone: FUSO });
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: FUSO });
}

type Pop = { kind: 'filtro' | 'acoes' | 'status' | 'resp' | 'lista'; x: number; y: number; acima?: boolean } | null;

/* ==================================================================
   Chip de etiqueta-CRUD — Platina estilo B, UNIFICADO entre a lista de
   conversa e o header. Superfície neutra elevada + texto neutro; SÓ a
   bolinha carrega a cor da etiqueta (nada de cor de marca no fundo/texto).
   `size='sm'` para o item da lista (mais sóbrio), padrão para o header.
   `mais` = pílula de excedente "+N" (sem bolinha). Cor resolvida fora,
   pela via atual (corDaEtiqueta / useEtiquetas).
   ================================================================== */
function EtiquetaChip({ nome, cor, size, mais, title }: {
  nome: string; cor?: string; size?: 'sm' | 'md'; mais?: boolean; title?: string;
}) {
  return (
    <span className={'etqchip' + (size === 'sm' ? ' sm' : '') + (mais ? ' mais' : '')} title={title ?? ('Etiqueta: ' + nome)}>
      {!mais && cor && <i style={{ background: cor }} />}
      <span className="etqchip-nm">{nome}</span>
    </span>
  );
}

/* ==================================================================
   Seção do painel de filtros — cabeçalho fixo (título + quantos marcados
   + "limpar" só da seção) e grade de opções. `cols` = colunas da grade
   (opções longas usam 1–2; curtas 3). Visual só; a regra segue em
   filtroInbox.ts.
   ================================================================== */
function FiltroSecao({ titulo, ic, n, onLimpar, cols = 2, topo, children }: {
  titulo: string; ic: React.ReactNode; n: number; onLimpar: () => void; cols?: 1 | 2 | 3; topo?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <section className={'fp-sec' + (n > 0 ? ' ativa' : '')}>
      <div className="fp-h">
        <span className="fp-h-ic" aria-hidden>{ic}</span>
        <span className="fp-h-t">{titulo}</span>
        {n > 0 && <span className="fp-h-n num">{n}</span>}
        {n > 0 && <button type="button" className="fp-h-limpar" onClick={onLimpar}>Limpar</button>}
      </div>
      {topo}
      <div className={'fp-itens c' + cols}>{children}</div>
    </section>
  );
}

/* ==================================================================
   Seletor de etiquetas do chat — glass, viewport-aware (flip + scroll
   interno na lista; busca/criar e rodapé SEMPRE fixos, nunca cortam).
   Caminho de dados INALTERADO: onToggle usa alternarEtiqueta (cache
   text[] via definirEtiquetasConversa + espelho no contato); criar usa
   criarEtiqueta atual. Nada de junção/RPC aqui.
   ================================================================== */
type EtiquetaSel = { id: string; nome: string; cor: string; ativo: boolean };
function SeletorEtiquetas({
  anchor, etiquetas, aplicadas, podeGerenciar, onToggle, onCriarEAplicar, onGerenciar, onClose,
}: {
  anchor: DOMRect;
  etiquetas: EtiquetaSel[];
  aplicadas: string[];
  podeGerenciar: boolean;
  onToggle: (nome: string) => void;
  onCriarEAplicar: (nome: string, cor: string) => void;
  onGerenciar: () => void;
  onClose: () => void;
}) {
  const painelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [busca, setBusca] = useState('');
  const [hi, setHi] = useState(0);
  const ativas = useMemo(() => etiquetas.filter((e) => e.ativo), [etiquetas]);
  const q = busca.trim().toLocaleLowerCase('pt-BR');
  const filtradas = useMemo(
    () => (q ? ativas.filter((e) => e.nome.toLocaleLowerCase('pt-BR').includes(q)) : ativas),
    [ativas, q],
  );
  const temExato = !!q && ativas.some((e) => e.nome.trim().toLocaleLowerCase('pt-BR') === q);
  const podeCriar = podeGerenciar && !!busca.trim() && !temExato;
  const [cor, setCor] = useState(() => PALETA_CORES[ativas.length % PALETA_CORES.length]);

  // Posicionamento viewport-aware: abre pra baixo; se não couber, FLIPA pra cima.
  // maxHeight limitado ao espaço disponível → a LISTA rola por dentro, header/rodapé ficam.
  const [pos, setPos] = useState<React.CSSProperties>({ left: -9999, top: -9999, visibility: 'hidden' });
  useLayoutEffect(() => {
    const margem = 8, larg = 300, vw = window.innerWidth, vh = window.innerHeight;
    const left = Math.max(margem, Math.min(anchor.left, vw - larg - margem));
    const abaixo = vh - anchor.bottom - margem;
    const acima = anchor.top - margem;
    const flip = abaixo < 300 && acima > abaixo;
    const maxH = Math.min(460, Math.max(200, flip ? acima : abaixo));
    setPos(flip
      ? { left, bottom: vh - anchor.top + 6, maxHeight: maxH }
      : { left, top: anchor.bottom + 6, maxHeight: maxH });
  }, [anchor]);

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!painelRef.current?.contains(t) && !t.closest?.('.etq-add')) onClose();
    };
    const onResize = () => onClose();
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', onResize);
    };
  }, [onClose]);
  useEffect(() => { setHi(0); }, [q]);

  const criar = () => { const nm = busca.trim(); if (!nm) return; onCriarEAplicar(nm, cor); setBusca(''); };
  const onInputKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (filtradas.length > 0) onToggle(filtradas[Math.min(hi, filtradas.length - 1)].nome);
      else if (podeCriar) criar();
    } else if (e.key === 'ArrowDown') { e.preventDefault(); setHi((i) => Math.min(i + 1, filtradas.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((i) => Math.max(i - 1, 0)); }
  };

  return (
    <div ref={painelRef} className="wa-etqpop" style={pos} role="dialog" aria-label="Etiquetas da conversa">
      <div className="etqp-busca">
        <IcBusca />
        <input
          ref={inputRef} value={busca} maxLength={40} autoComplete="off"
          placeholder="Buscar ou criar etiqueta…" aria-label="Buscar ou criar etiqueta"
          onChange={(e) => setBusca(e.target.value)} onKeyDown={onInputKey}
        />
      </div>

      <div className="etqp-lista" role="listbox" aria-label="Etiquetas">
        {filtradas.length === 0 && !podeCriar && (
          <div className="etqp-vazio">{podeGerenciar ? 'Nenhuma etiqueta. Digite para criar.' : 'Nenhuma etiqueta. Peça a um gestor.'}</div>
        )}
        {filtradas.map((e, i) => {
          const on = aplicadas.includes(e.nome);
          return (
            <button
              key={e.id} type="button" role="option" aria-selected={on}
              className={'etqp-it' + (i === hi ? ' hi' : '')}
              onMouseEnter={() => setHi(i)} onClick={() => onToggle(e.nome)}
            >
              <span className="dot" style={{ background: e.cor }} />
              <span className="nm">{e.nome}</span>
              {on && <span className="ck">✓</span>}
            </button>
          );
        })}
      </div>

      {podeCriar && (
        <div className="etqp-criar">
          <button type="button" className="etqp-criar-btn" onClick={criar}>
            <span className="dot" style={{ background: cor }} />
            <span className="nm">＋ Criar e aplicar <b>«{busca.trim()}»</b></span>
          </button>
          <div className="etqp-cores" role="group" aria-label="Cor da nova etiqueta">
            {PALETA_CORES.map((c) => (
              <button
                key={c} type="button" aria-label={'Cor ' + c} title={c}
                className={'sw' + (c.toLowerCase() === cor.toLowerCase() ? ' sel' : '')}
                style={{ background: c }} onClick={() => setCor(c)}
              />
            ))}
          </div>
        </div>
      )}

      {podeGerenciar && (
        <button type="button" className="etqp-lk" onClick={onGerenciar}>Gerenciar etiquetas…</button>
      )}
    </div>
  );
}

/* Paleta de SCRIPTS do composer: módulo próprio em ./scriptsPaleta (busca, pílulas de
   categoria, lista agrupada e prévia da sequência já preenchida). Aqui só o render. */
const SEM_CATEGORIAS: ScriptCategoria[] = [];

/* Motivo (slug) pelo qual a IA pediu um humano → frase curta em PT. Fonte real:
   ia_conversa_estado.aguardando_humano (dados->>'aguardando_humano' da ia_sessoes) —
   slugs do ia-sdr + escalas do bot v1. Slug desconhecido sai legível (underscores → espaço),
   nunca some: o atendente precisa VER por que a IA parou. */
function motivoHumanoLabel(slug: string | null | undefined): string | null {
  if (!slug) return null;
  const M: Record<string, string> = {
    sem_acesso_govbr: 'cliente sem acesso ao gov.br',
    auxilio_extratos: 'cliente precisa de ajuda com os extratos',
    auxilio_senha: 'cliente precisa de ajuda com a senha',
    cpf_divergente: 'CPF do documento diverge do cadastro',
    foto_ilegivel: 'documento ilegível',
    foto_nao_carregou: 'a foto não carregou',
    doc_divergente: 'documento divergente',
    declarante_divergente: 'declarante divergente',
    comprovante_ilegivel: 'comprovante ilegível',
    comprovante_fora_janela: 'comprovante fora da janela',
    quer_falar_valores: 'cliente quer falar de valores',
    nao_entendeu: 'a IA não entendeu o cliente',
    transicao_falhou: 'a transição de fluxo falhou',
    erro_interno: 'erro interno da IA',
    retorno_caso_fechado: 'retorno de caso já fechado',
    retorno_pendente_prioridade: 'retorno pendente prioritário',
    audio_recebido_bot: 'cliente mandou áudio para o bot',
    cliente_qualificado_bot: 'cliente qualificado pelo bot',
    docs_completos_fechar: 'documentos completos — fechar com o cliente',
    analise_pronta_contatar_hoje: 'análise pronta — contatar hoje',
    falha_leitura_docs: 'não conseguiu ler os documentos',
    falha_tecnica: 'falha técnica da IA',
  };
  return M[slug] ?? slug.replace(/_/g, ' ');
}

/* Etapa do fluxo da IA (ia_sessoes.etapa) → rótulo humano. Valores REAIS em produção:
   qualificacao_inss/extratos/coleta_docs/triagem_govbr/retorno (+docs_pessoais no fluxo).
   Fallback prettify (underscores → espaço, caixa baixa): nenhum código cru na UI. */
function etapaIaLabel(slug: string | null | undefined): string | null {
  if (!slug) return null;
  const M: Record<string, string> = {
    qualificacao_inss: 'qualificando o benefício',
    triagem_govbr: 'triagem do acesso gov.br',
    extratos: 'coletando extratos',
    coleta_docs: 'coletando documentos',
    docs_pessoais: 'documentos pessoais',
    retorno: 'retomando contato',
  };
  return M[slug] ?? slug.replace(/_/g, ' ').toLowerCase();
}

type ItemFio = ItemConversa<WaMessage> | { tipo: 'handoff'; chave: string } | { tipo: 'pausa'; chave: string; pausa: IaPausa };
/** Põe um evento sintético no fio ANTES da primeira mensagem posterior ao instante dele; sem instante (ou sendo o
 *  último), no fim. Evento de VÉSPERA entra ACIMA do separador de dia da mensagem seguinte — senão "· 23:50"
 *  sob o rótulo "Hoje" leria como hora de hoje. (Antes só o handoff usava; 12/11 a pausa da Iris também.) */
function inserirNoFio(itens: ItemFio[], ev: ItemFio, emIso: string | null): ItemFio[] {
  const em = emIso ? Date.parse(emIso) : NaN;
  if (Number.isFinite(em)) {
    const idx = itens.findIndex((it) => {
      if (it.tipo !== 'msg') return false;
      const ts = it.msg.tsISO ? Date.parse(it.msg.tsISO) : NaN;
      return Number.isFinite(ts) && ts >= em;
    });
    if (idx >= 0) {
      const alvo = itens[idx];
      const antes = itens[idx - 1];
      const diaEv = chaveDiaSP(emIso);
      const pos = antes?.tipo === 'sep' && alvo.tipo === 'msg' && !!diaEv && diaEv !== chaveDiaSP(alvo.msg.tsISO ?? null) ? idx - 1 : idx;
      return [...itens.slice(0, pos), ev, ...itens.slice(pos)];
    }
  }
  return [...itens, ev];
}
const horaSP = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

/** o fio da conversa desenha as últimas JANELA_FIO mensagens; "Ver anteriores" soma PASSO_FIO */
const JANELA_FIO = 80;
const PASSO_FIO = 200;
/** abas cuja conta pode crescer com as conversas antigas (alcanceLista.ts) */
const COM_ANTIGAS = new Set<string>(['todos', 'meus', 'naoatrib', 'pendentes', 'ia']);

export default function WhatsAppV2({ modo = 'atendimento' }: { modo?: 'atendimento' | 'posvenda' | 'remarketing' } = {}) {
  const posVenda = modo === 'posvenda';
  const remarketing = modo === 'remarketing';
  /** tela própria (Pós-venda, Remarketing): lista só dela, mais recente primeiro, conversa aberta sempre da lista */
  const telaPropria = posVenda || remarketing;
  const TABS: readonly (readonly [TabId, string])[] = posVenda ? TABS_PV : remarketing ? TABS_RMK : TABS_ATEND;
  const abaKey = posVenda ? ABA_PV_KEY : remarketing ? ABA_RMK_KEY : ABA_KEY;
  const abaInicial: TabId = posVenda ? 'fechados' : remarketing ? 'rmk' : 'todos';
  const nav = useNavigate();
  /* "Abrir na fila" no cabeçalho: só para quem tem a Fila da Iris */
  const acessoFila = useAcessoFila();
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const { currentOrg } = useOrg();
  const vis = useVisibilidade();
  const [aviso, setAviso] = useState<AvisoInbox | null>(null);
  const avisoTimer = useRef(0);
  const aoAvisar = useCallback((a: AvisoInbox) => {
    setAviso(a);
    window.clearTimeout(avisoTimer.current);
    avisoTimer.current = window.setTimeout(() => setAviso(null), 4200);
  }, []);
  useEffect(() => () => window.clearTimeout(avisoTimer.current), []);

  const inbox = useInboxWhatsApp({ aoAvisar, seedDemo: useMemo(() => donosDaPrevia(seedWa()), []), bloqueadosDemo: useMemo(() => new Set(['wa-cleusa-ct']), []) });
  const { demo, contacts: contactsBase, current, currentId, relogioMs } = inbox;
  // fixar só para mim (26/11): a conversa sobe só na MINHA lista — entra como "fixada" na ordenação de sempre
  const minhasFixadas = useMinhasFixadas();
  const fixarParaMim = useFixarParaMim();
  const fixarMinhaLigado = FIXAR_MINHA_LIGADO();
  const contacts = useMemo(() => (minhasFixadas.size === 0 ? contactsBase
    : contactsBase.map((c) => (minhasFixadas.has(c.id) && !c.fixada ? { ...c, fixada: true, fixadaMinha: true } : c))), [contactsBase, minhasFixadas]);
  const alternarFixarMinha = (id: string, fixar: boolean) => {
    fixarParaMim.mutate({ conversaId: id, fixar }, { onError: (e) => aoAvisar({ tom: 'erro', texto: (e as Error).message || 'Não foi possível fixar.' }) });
  };
  // NOTA INTERNA (migration 99): a nota escrita nesta tela entra no fio na hora (na demonstração, fica só aqui)
  const notasLocais = useNotasLocais(current.id || null);
  const msgsFio = useMemo(() => mesclarNotas(current.msgs, notasLocais), [current.msgs, notasLocais]);
  // visibilidade (22/10): os satélites da conversa aberta (atividades, agendadas, IA) só para conversa
  // que está na lista do usuário — deep-link/sessão para conversa de outro não busca nada dela
  const idVisivel = vis.veTodos ? currentId : (current.id || '');
  const sendMut = useSendWaMessage();

  // LEAD QUENTE: fila de alertas de abandono do bot (Realtime). Um modal por vez,
  // mais antigo primeiro; assumir = claim atômico no banco -> abre a conversa e
  // envia a mensagem fixa pelo transporte do canal da conversa (evolution-send).
  const alertasLq = useAlertasLeadQuente();
  const alertaLq = demo ? null : alertasLq.fila[0] ?? null;
  const assumirLeadQuente = async () => {
    if (!alertaLq) return { ok: false as const, motivo: 'erro' as const };
    const r = await alertasLq.assumir(alertaLq.id);
    if (r.ok) {
      inbox.selecionarPorDeepLink(r.conversaId);
      const primeiro = (user?.name ?? '').trim().split(/\s+/)[0] ?? '';
      sendMut.mutate({ conversaId: r.conversaId, text: mensagemAssumir(primeiro) });
      void alertasLq.recarregar();
    }
    return r;
  };

  /* ---------- UI ---------- */
  /* DIGITAÇÃO LEVE (21/12): a caixa é "não controlada" — o texto mora nela e em draftRef. O estado `draft` só muda quando a
     tela precisa saber (vazio ⇄ com texto, sugestão da IA à vista, texto posto por código). Antes cada letra redesenhava a
     tela inteira (lista + mensagens). QUEM LÊ O TEXTO PARA ENVIAR USA draftRef.current, nunca `draft`. */
  const [draft, setDraftEstado] = useState('');
  const draftRef = useRef('');
  const setDraft = (v: string) => {
    draftRef.current = v; setDraftEstado(v);
    const ta = textareaRef.current;
    if (!ta || ta.dataset.modo !== 'mensagem') return;   // no modo nota a caixa é outra; ao voltar ela nasce com draftRef
    if (ta.value !== v) ta.value = v;
    ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
  };
  const digitou = (v: string) => {
    draftRef.current = v;
    if (sugestaoDe || (v.trim() === '') !== (draft.trim() === '')) setDraftEstado(v);
  };
  // nota interna (migration 99): modo do compositor, rascunho próprio, quem foi escolhido no @ e o @ em digitação
  const [modoNota, setModoNota] = useState(false);
  /* SUGERIR RESPOSTA (25/11, IA com a chave da própria empresa): a IA escreve um RASCUNHO; o atendente revisa e envia */
  const sugerirLigado = iaPropriaLigada();
  const iaDisp = useIaDisponivel(sugerirLigado);
  const sugerir = useSugerirResposta();
  const [sugestaoDe, setSugestaoDe] = useState<{ texto: string; antes: string } | null>(null);
  const [draftNota, setDraftNota] = useState('');
  const [notaEscolhidos, setNotaEscolhidos] = useState<Membro[]>([]);
  const [mencaoAtiva, setMencaoAtiva] = useState<{ inicio: number; termo: string } | null>(null);
  const [mencaoIdx, setMencaoIdx] = useState(0);
  const currentIdRef = useRef(currentId);
  currentIdRef.current = currentId;
  // lembra a última aba usada (quem trabalha pelo "Meus" reabre no "Meus")
  const [tab, setTab] = useState<TabId>(() => {
    try { const t = localStorage.getItem(abaKey); return TABS.some(([id]) => id === t) ? (t as TabId) : abaInicial; } catch { return abaInicial; }
  });
  // aba Iris: só Matheus/Murilo, e só depois da RPC responder (o servidor é a proteção real)
  const { eIris, mapa: irisMapa, carteiraIds: irisCarteira } = useIrisCarteira();
  const [irisFiltro, setIrisFiltro] = useState<'todos' | 'carteira' | 'meus' | 'fechados'>('todos');
  // 26/11 (igual ao sistema que a Reviza usava antes): modo privacidade, várias conversas de uma vez, buscar na conversa, desempenho
  const [privado, setPrivado] = useState<boolean>(() => { try { return localStorage.getItem('reviza-wa-privado') === '1'; } catch { return false; } });
  const alternarPrivado = () => setPrivado((v) => { const n = !v; try { localStorage.setItem('reviza-wa-privado', n ? '1' : '0'); } catch { /* aba privada */ } return n; });
  const [selecao, setSelecao] = useState<Set<string> | null>(null);
  const [selOcupado, setSelOcupado] = useState(false);
  const [buscaConv, setBuscaConv] = useState(false);
  const [desempenhoAberto, setDesempenhoAberto] = useState(false);
  const [encaminharMsg, setEncaminharMsg] = useState<WaMessage | null>(null);
  // aba 'iris' guardada mas sem permissão: cai em 'todos' (sem apagar a preferência)
  const tabEf: TabId = tab === 'iris' && !eIris ? 'todos' : tab;
  // persiste APENAS na escolha do usuário — a troca programática do deep-link não apaga a preferência
  const mudarAba = (t: TabId) => { setTab(t); try { localStorage.setItem(abaKey, t); } catch { /* privado */ } };
  // quem não vê todos nunca fica em "Todos"/"Não atribuídos" (aba salva de antes da regra → "Meus")
  // equipes (23/11): o gerente também tem "Todos" e "Não atribuídos", já recortados para a equipe dele
  const veMaisQueOSeu = vis.veTodos || vis.veEquipe;
  const abas = (veMaisQueOSeu || telaPropria ? TABS : TABS.filter(([id]) => !ABAS_SO_ADMIN.includes(id))).filter(([id]) => id !== 'iris' || eIris);
  useEffect(() => { if (!telaPropria && !veMaisQueOSeu && ABAS_SO_ADMIN.includes(tab)) setTab('meus'); }, [telaPropria, veMaisQueOSeu, tab]);
  // atalho ?aba=fechados (Central do Radar → "Abrir a aba Fechados"): troca a aba e limpa a URL.
  // Fechados abre no grupo "Aguardando resposta": aberto (só nesta sessão) e com a lista no topo.
  const abaParam = params.get('aba');
  useEffect(() => {
    if (!abaParam) return;
    // Fechados saiu do atendimento: links antigos (?aba=fechados) vão pra tela Pós-venda
    if (abaParam === 'fechados' && !posVenda) { nav('/pos-venda', { replace: true }); return; }
    if (abaParam === 'remarketing' && !remarketing) { nav('/remarketing/conversas', { replace: true }); return; }
    if (TABS.some(([id]) => id === abaParam)) setTab(abaParam as TabId);
    if (abaParam === 'fechados') {
      setGruposFechados((cur) => { if (!cur.has('__aguarda')) return cur; const s = new Set(cur); s.delete('__aguarda'); return s; });
      window.setTimeout(() => document.querySelector('.wa-lista')?.scrollTo({ top: 0 }), 60);
    }
    const p = new URLSearchParams(params); p.delete('aba'); setParams(p, { replace: true });
  }, [abaParam]); // eslint-disable-line react-hooks/exhaustive-deps
  // trilho segmentado: rola de lado com SETAS clicáveis + arrasto do mouse — quem
  // não tem trackpad/gesto lateral (notebook fraco, mouse simples) não consegue
  // rolar. A aba ativa sempre entra na vista (ex.: reabriu no "Arquivadas", ponta).
  const abasRef = useRef<HTMLDivElement>(null);
  const [setaEsq, setSetaEsq] = useState(false);
  const [setaDir, setSetaDir] = useState(false);
  const arrastoRef = useRef({ ativo: false, x0: 0, s0: 0, moveu: false });
  const atualizarSetas = useCallback(() => {
    const el = abasRef.current; if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setSetaEsq(el.scrollLeft > 1);
    setSetaDir(el.scrollLeft < max - 1);
  }, []);
  const rolarAbas = (dir: number) => {
    const el = abasRef.current; if (!el) return;
    // instantâneo de propósito: o smooth é cancelado quando a outra seta monta no
    // meio da animação (re-render), parando o scroll pela metade. auto é confiável.
    el.scrollBy({ left: dir * Math.max(130, el.clientWidth * 0.7), behavior: 'auto' });
  };
  const arrastoInicio = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = abasRef.current; if (!el || e.button !== 0) return;
    // NÃO capturar o ponteiro aqui: setPointerCapture no pointerdown faz o CLIQUE
    // não chegar no botão da aba (o clique é engolido, nada seleciona). Só vira
    // arrasto — e só aí captura — depois que o ponteiro anda além do limiar.
    arrastoRef.current = { ativo: true, x0: e.clientX, s0: el.scrollLeft, moveu: false };
  };
  const arrastoMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const a = arrastoRef.current; const el = abasRef.current; if (!a.ativo || !el) return;
    const dx = e.clientX - a.x0;
    if (!a.moveu && Math.abs(dx) < 6) return;
    if (!a.moveu) {
      a.moveu = true;
      el.classList.add('arrastando');
      try { el.setPointerCapture(e.pointerId); } catch { /* noop */ }
    }
    el.scrollLeft = a.s0 - dx;
  };
  const arrastoFim = (e: React.PointerEvent<HTMLDivElement>) => {
    const a = arrastoRef.current; const el = abasRef.current;
    if (!a.ativo) return;
    a.ativo = false;
    el?.classList.remove('arrastando');
    if (a.moveu) { try { el?.releasePointerCapture(e.pointerId); } catch { /* noop */ } }
  };
  useEffect(() => {
    abasRef.current?.querySelector<HTMLElement>('.wa-aba.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    atualizarSetas();
  }, [tabEf, atualizarSetas]);
  useEffect(() => {
    const el = abasRef.current; if (!el) return;
    const ro = new ResizeObserver(() => atualizarSetas());
    ro.observe(el);
    return () => ro.disconnect();
  }, [atualizarSetas]);
  // grupos recolhidos na fila (por respId; '' = Não atribuídos), lembrados entre sessões
  const [gruposFechados, setGruposFechados] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(GRUPOS_KEY) ?? '[]') as string[]); } catch { return new Set(); }
  });
  // persistência dentro da AÇÃO (não em effect): o expandir-tudo do deep-link fica só na sessão
  const alternarGrupo = (k: string) => setGruposFechados((cur) => {
    const s = new Set(cur);
    if (s.has(k)) s.delete(k); else s.add(k);
    try { localStorage.setItem(GRUPOS_KEY, JSON.stringify([...s])); } catch { /* privado */ }
    return s;
  });
  const [search, setSearch] = useState('');
  // FILTRO COMPLETO (client-side, aplicado em passaBase sobre a lista JÁ em memória).
  // Facetas combinam entre si com E; multi-seleção dentro de cada com OU. O grupo "Status"
  // (status_id) foi APOSENTADO — a Situação agora vem de situacaoDaConversa (o chip da lista).
  const [filtroCanais, setFiltroCanais] = useState<Set<string>>(new Set());        // conversas.canal_id (OU)
  const [filtroTransporte, setFiltroTransporte] = useState<Set<string>>(new Set()); // 'cloud_api' | 'evolution'
  const [filtroEtapas, setFiltroEtapas] = useState<Set<string>>(new Set());          // nome da coluna do Kanban (OU)
  const [filtroEtiquetas, setFiltroEtiquetas] = useState<Set<string>>(new Set());    // etiquetas (cache text[]) (OU)
  const [filtroAtendentes, setFiltroAtendentes] = useState<Set<string>>(new Set());  // respId; '' = Não atribuído (OU)
  const [filtroIA, setFiltroIA] = useState<Set<string>>(new Set());                  // 'ativa' | 'pausada' | 'humano'
  const [filtroSituacao, setFiltroSituacao] = useState<Set<string>>(new Set());      // variante de situacaoDaConversa (OU)
  const [filtroNaoLidas, setFiltroNaoLidas] = useState(false);
  const [filtroArquivadas, setFiltroArquivadas] = useState(false);
  const [filtroPeriodo, setFiltroPeriodo] = useState<string | null>(null);           // 'hoje' | '7d' | '30d'
  // alterna um valor num Set-state (imutável) — mantém o painel aberto (multi-seleção)
  const alternarSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, v: string) =>
    setter((cur) => { const n = new Set(cur); if (n.has(v)) n.delete(v); else n.add(v); return n; });
  const [buscaEtqFiltro, setBuscaEtqFiltro] = useState('');                        // só o painel: acha etiqueta na lista longa
  const limparFiltros = () => {
    setFiltroCanais(new Set()); setFiltroTransporte(new Set()); setFiltroEtapas(new Set());
    setFiltroEtiquetas(new Set()); setFiltroAtendentes(new Set()); setFiltroIA(new Set());
    setFiltroSituacao(new Set()); setFiltroNaoLidas(false); setFiltroArquivadas(false); setFiltroPeriodo(null);
  };
  const filtrosAtivos = filtroCanais.size > 0 || filtroTransporte.size > 0 || filtroEtapas.size > 0
    || filtroEtiquetas.size > 0 || filtroAtendentes.size > 0 || filtroIA.size > 0 || filtroSituacao.size > 0
    || filtroNaoLidas || filtroArquivadas || !!filtroPeriodo;
  const [pop, setPop] = useState<Pop>(null);
  const [etqPop, setEtqPop] = useState<DOMRect | null>(null); // seletor de etiquetas (portal próprio, viewport-aware)
  const [scrPop, setScrPop] = useState<DOMRect | null>(null); // seletor de scripts (mesmo tratamento glass)
  const scrBtnRef = useRef<HTMLButtonElement>(null);
  const [foco, setFoco] = useState(() => { try { return localStorage.getItem(FOCO_KEY) === '1'; } catch { return false; } });
  // ficha do contato aberta/recolhida: escolha LEMBRADA neste aparelho (crítica 12/11)
  const [ctxAberto, setCtxAberto] = useState(() => { try { return (localStorage.getItem('atenvo-wa-ctx') ?? sessionStorage.getItem('atenvo-wa-ctx')) !== '0'; } catch { return true; } });
  useEffect(() => { try { localStorage.setItem('atenvo-wa-ctx', ctxAberto ? '1' : '0'); } catch { /* privado */ } }, [ctxAberto]);
  /* CELULAR (≤760px): um painel por vez — a lista, a conversa ou a ficha. O CSS do sistema
     (reviza-sistema.css §16) mostra só o painel de data-cel-painel; no computador o atributo não age. */
  const [celPainel, setCelPainel] = useState<'lista' | 'conversa' | 'ficha'>('lista');
  const abrirFichaCel = () => { setCtxAberto(true); setCelPainel('ficha'); };
  // CELULAR (03/12): o compositor compacto — uma linha (+ · texto · áudio/enviar); o "+" abre as ferramentas
  // (mídia, scripts, agendar, contato, Mensagem/Nota, Responder por). No computador o botão nem aparece (CSS).
  const [celFerr, setCelFerr] = useState(false);
  // 03/12 no celular e 21/12 no computador (dono: "deixar ele bem levezinho"): o fio desenha só as ÚLTIMAS mensagens e um
  // botão "Ver anteriores" traz mais um tanto — uma conversa longa com mídia e áudio travava a rolagem.
  const [janelaFio, setJanelaFio] = useState(JANELA_FIO);
  useEffect(() => { setJanelaFio(JANELA_FIO); }, [current.id]);
  const ancoraFioRef = useRef<{ h: number; t: number } | null>(null);
  const verAnteriores = () => {
    const el = msgsRef.current;
    ancoraFioRef.current = el ? { h: el.scrollHeight, t: el.scrollTop } : null;
    setJanelaFio((n) => n + PASSO_FIO);
  };
  useLayoutEffect(() => {
    const a = ancoraFioRef.current; const el = msgsRef.current;
    if (!a || !el) return;
    el.scrollTop = el.scrollHeight - a.h + a.t;   // o ponto de leitura fica no lugar (iOS não tem scroll anchoring)
    ancoraFioRef.current = null;
  }, [janelaFio]);
  const [lightbox, setLightbox] = useState<{ url: string; nome?: string; mensagemId?: string; anexoPath?: string } | null>(null);
  /* "Mídia, documentos e links" (dono 25/11): null = painel de dados normal; uma aba = a tela de arquivos no lugar dele */
  const [midiasAba, setMidiasAba] = useState<AbaMidia | null>(null);
  const [videoAberto, setVideoAberto] = useState<{ url: string | null; nome?: string; mensagemId?: string } | null>(null);
  const [novaConversa, setNovaConversa] = useState(false);
  const [transferirAberto, setTransferirAberto] = useState(false);
  const [vincAberto, setVincAberto] = useState(false);
  const [fecharConfirm, setFecharConfirm] = useState(false);
  // MOTIVO AO FECHAR (25/11, recurso 'motivos-fechamento'): o motivo escolhido e o detalhe
  const [motivoFech, setMotivoFech] = useState<MotivoFechamento | null>(null);
  // a lista do "Fechar conversa": a de Configurações › Motivos de fechamento (migration 110) ou a fixa
  const motivosQ = useMotivos();
  const opcoesFech = opcoesDeFechamento(motivosQ.data);
  // o cofre de conversas (26/11, migration 113): a conversa trancada só mostra o conteúdo com a senha do cofre
  const cofre = useCofreDaConversa(temRecurso('cofre'));
  const noCofre = (id: string | undefined | null) => !!id && cofre.trancada(id) && !cofre.aberta(id);
  // Automações › Sequências (26/11, migration 116): aplicar um modelo na conversa
  const [seqAberta, setSeqAberta] = useState(false);
  const [motivoFechDet, setMotivoFechDet] = useState('');
  const registrarFechamento = useRegistrarFechamento();
  const [devolverConfirm, setDevolverConfirm] = useState(false);
  // "Responder por" (dono 29/10): trocar de número pede confirmação — o cliente passa a receber de outro celular
  const [trocaCanal, setTrocaCanal] = useState<{ id: string; alias: string } | null>(null);
  // "Identificar senha / e-mail": SENHA fica só na tela, por conversa (vai ao banco apenas quando a ficha é
  // salva — fichas_judiciais.senha_inss, como já era; nenhuma cópia nova). E-MAIL vai para o cadastro.
  const [senhasIdent, setSenhasIdent] = useState<Record<string, string>>({});
  const [identAlvo, setIdentAlvo] = useState<{ campo: 'senha' | 'email'; valor: string } | null>(null);
  const [salvandoIdent, setSalvandoIdent] = useState(false);
  const [cancelarAgId, setCancelarAgId] = useState<string | null>(null); // auditoria: era window.confirm nativo
  const [verErro, setVerErro] = useState<string | null>(null);
  const [removerAlvo, setRemoverAlvo] = useState<WaMessage | null>(null);
  const [imgModal, setImgModal] = useState(false);
  const [videoModal, setVideoModal] = useState(false);
  const [docModal, setDocModal] = useState(false);
  const [ctModal, setCtModal] = useState(false);
  const [agendarAberto, setAgendarAberto] = useState(false);
  const [agEditId, setAgEditId] = useState<string | null>(null);
  const [scriptSeq, setScriptSeq] = useState<Script | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState({ nome: '', email: '', observacoes: '', responsavelId: '' });
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const msgsRef = useRef<HTMLDivElement>(null);

  useEffect(() => { try { localStorage.setItem(FOCO_KEY, foco ? '1' : '0'); } catch { /* privado */ } }, [foco]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pop) { setPop(null); return; }
      setFoco(false);
    };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [pop]);
  useEffect(() => { setEditMode(false); setMidiasAba(null); setVideoAberto(null); }, [currentId]);
  const midias = useMemo(() => midiasDaConversa(current?.msgs), [current?.msgs]);
  // ?midias=fotos|documentos|audios|links abre a tela de arquivos direto (link da prévia e de outras telas)
  const midiasParam = params.get('midias');
  useEffect(() => {
    if (midiasParam && ['fotos', 'documentos', 'audios', 'links'].includes(midiasParam) && currentId) { setCtxAberto(true); setMidiasAba(midiasParam as AbaMidia); }
  }, [midiasParam, currentId]);
  const abrirFotoDoPainel = (it: ItemMidia, url: string | null) => {
    if (it.m.tipo === 'video') { setVideoAberto({ url, nome: it.m.nome, mensagemId: it.m.id }); return; }
    if (url) setLightbox({ url, nome: it.m.nome, mensagemId: it.m.id });
  };
  /* "Ver na conversa": rola SÓ o fio (nunca scrollIntoView — ele arrasta a página e some o topo) e acende a bolha */
  const irParaMensagem = (id: string) => {
    setVideoAberto(null);
    const box = msgsRef.current;
    const el = box?.querySelector<HTMLElement>(`[data-mid="${CSS.escape(id)}"]`);
    if (box && !el) {
      // a mensagem está antes da janela desenhada: abre até ela (com folga em volta) e tenta de novo
      const pos = msgsFio.findIndex((x) => x.id === id);
      if (pos >= 0 && msgsFio.length - pos > janelaFio) { setJanelaFio(msgsFio.length - pos + 20); window.setTimeout(() => irParaMensagem(id), 80); }
      return;
    }
    if (!box || !el) return;
    if (celPainel === 'ficha') setCelPainel('conversa');
    const topo = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    box.scrollTo({ top: Math.max(0, topo - box.clientHeight / 2 + el.offsetHeight / 2), behavior: 'smooth' });
    el.classList.remove('mdc-piscar'); void el.offsetWidth; el.classList.add('mdc-piscar');
    window.setTimeout(() => el.classList.remove('mdc-piscar'), 1800);
  };
  /* autoscroll do chat ao trocar/receber */
  useEffect(() => {
    const el = msgsRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [currentId, msgsFio.length]);

  useEffect(() => { setBuscaConv(false); }, [currentId]);
  /* várias conversas de uma vez (26/11): as mesmas ações do menu ⋯, uma conversa por vez */
  const acaoLote = async (tipo: 'lida' | 'naolida' | 'fixar' | 'arquivar') => {
    if (!selecao || !selecao.size) return;
    const ids = [...selecao];
    setSelOcupado(true);
    try {
      for (const id of ids) {
        if (tipo === 'lida') await inbox.marcarLida(true, id);
        else if (tipo === 'naolida') await inbox.marcarLida(false, id);
        else if (tipo === 'fixar') await inbox.fixar(true, id);
        else await inbox.arquivar(true, id, true);
      }
      const feito = tipo === 'lida' ? 'marcadas como lidas' : tipo === 'naolida' ? 'marcadas como não lidas' : tipo === 'fixar' ? 'fixadas no topo' : 'arquivadas';
      aoAvisar({ tom: 'ok', texto: `${ids.length} ${ids.length === 1 ? 'conversa' : 'conversas'} ${feito}.` });
      setSelecao(null);
    } finally { setSelOcupado(false); }
  };
  const exportarConversa = () => {
    const nome = nomeExibicao(current);
    baixarTexto(nomeArquivoConversa(nome), textoDaConversa({ nome, telefone: current.phone ? numeroMascarado(current.phone) : null }, msgsFio));
    aoAvisar({ tom: 'ok', texto: 'Conversa exportada (as notas internas ficam de fora).' });
  };
  const copiarLink = async () => {
    try { await navigator.clipboard.writeText(linkDaConversa(current.id)); aoAvisar({ tom: 'ok', texto: 'Link da conversa copiado.' }); }
    catch { aoAvisar({ tom: 'erro', texto: 'Não deu para copiar. Tente de novo.' }); }
  };

  /* ---------- dados satélites ---------- */
  const slaQ = useSlaAlertas({ esperar: WA_REAL && contacts.length === 0 });   // 14/12: depois que a lista pintou
  const slaPorConversa = useMemo(() => indexPorChave(slaQ.data?.itens ?? [], 'conversa_id'), [slaQ.data]);
  /* Radar de Atendimento: selos por conversa — aviso (negociação OU cliente fechado), pedido do
     gestor e ligar — + o "Era de X" do repasse. Aviso é PESSOAL: só o dono do cliente vê, nem o
     admin vê o do cliente alheio (dono 23/10); a visão de equipe é o /radar. */
  const vacuoQ = useVacuoRepasses();
  const repassePorConv = useMemo(() => repassesPorConversa(vacuoQ.data ?? []), [vacuoQ.data]);
  const radarMeus = useRadarMeus();
  // depende das LISTAS (estáveis entre renders), não do objeto que useRadarMeus remonta a cada render —
  // senão as contagens das abas recalculariam a cada tecla no composer
  const radarPorConv = useMemo(
    () => radarPorConversa(radarMeus),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [radarMeus.negociacao, radarMeus.fechado, radarMeus.ligar, radarMeus.cutucadas, radarMeus.pedidos],
  );
  const radarCfg = useVacuoConfig().data;
  const diaUtilRadar = ((radarCfg?.horaFim ?? 18) - (radarCfg?.horaInicio ?? 9)) * 60;
  // em sequência: a resposta da equipe encerra o aviso na hora (selo, barra, Central) e o
  // cabeçalho oferece por 10 s o próximo cliente da mesma família
  const radarSeq = useRadarEmSequencia({
    orgId: currentOrg.id, conversaId: current.id, msgs: current.msgs,
    filas: radarMeus, porConversa: radarPorConv, real: WA_REAL,
  });
  const concluirLigacao = useConcluirLigacao();
  const atividadesQ = useWaAtividades(WA_REAL ? idVisivel || null : null);
  const statusQ = useStatusDefs();
  const etiquetasQ = useEtiquetas();
  const usuariosQ = useOrgUsuarios();
  const assinaturaMarcaQ = useAssinaturaMarca();
  const acoes = useAtendimentoActions();
  const scriptsQ = useScripts('whatsapp');
  // demo: scripts de amostra com SEQUÊNCIA própria (scriptsPaleta/demoEtapas — demo é o contrato)
  const scripts = WA_REAL ? (scriptsQ.data ?? []) : SCRIPTS_DEMO;
  const scriptCategoriasReais = useScriptCategorias().data;
  const scriptCategorias = WA_REAL ? (scriptCategoriasReais ?? SEM_CATEGORIAS) : CATEGORIAS_DEMO;
  // resumo de etapas aquecido aqui (a paleta abre já com composição e textos para a busca)
  const scriptsResumo = useScriptsResumoEtapas().data;
  const bloqueados = inbox.bloqueados;
  const canalEhCloud = inbox.canalSel?.transporte === 'cloud_api';
  // Conversa PRESA neste canal (conversas.canal_preso_id): o cliente foi entregue a este número
  // e mensagem dele em OUTRO número não move mais o atendimento. Sem o selo o atendente não tem
  // como saber por que o oficial parou de assumir a conversa.
  const presoNoSel = WA_REAL && !!current.canalPresoId && current.canalPresoId === inbox.canalSel?.id;
  // canal oficial (Cloud API/Meta) × número conectado por QR (Evolution) — sinalização na fila,
  // no topo da conversa, no "Responder por:" e no filtro de números. Transporte DESCONHECIDO
  // (demo, canais ainda carregando, canal removido fora de realCanais) fica neutro: não se
  // afirma "não oficial" sobre canal que não foi consultado.
  const canalPorId = useMemo(() => new Map(inbox.realCanais.map((c) => [c.id, c])), [inbox.realCanais]);
  const transporteDe = (id: string | null | undefined) => (id ? canalPorId.get(id)?.transporte ?? null : null);
  const tituloCanal = (nome: string | null | undefined, transporte: string | null) =>
    transporte === 'cloud_api' ? `${nome ?? 'WhatsApp'} — OFICIAL (API do WhatsApp/Meta)`
    : transporte ? `${nome ?? 'WhatsApp'} — número conectado por QR (não oficial)`
    : nome ?? 'WhatsApp';
  const janelaQ = useJanelaCanal(WA_REAL && canalEhCloud ? inbox.canalSel?.id ?? null : null, WA_REAL ? current.contatoId ?? null : null, canalEhCloud);
  const agendadasQ = useMensagensAgendadas(WA_REAL ? idVisivel || null : null);
  const iaEstadoQ = useIaEstadoConversa(WA_REAL ? idVisivel || null : null);
  const iaEstado = iaEstadoQ.data;
  const iaToggle = useIaToggle();
  const iaRecomecar = useIaRecomecar();
  // (21/12, dono) "Assumir cliente": a Allana para de vez nesta conversa até alguém devolver
  const assumidoQ = useAllanaAssumido(WA_REAL ? idVisivel || null : null);
  const assumido = assumidoQ.data;
  const assumirMut = useAllanaAssumir();
  async function assumirCliente(devolver = false) {
    if (!currentId || assumirMut.isPending) return;
    if (devolver && !window.confirm('Devolver este cliente para a Allana?\n\nEla volta a poder responder pelas regras normais.')) return;
    try {
      await assumirMut.mutateAsync({ conversaId: currentId, devolver });
      aoAvisar({ tom: 'ok', texto: devolver ? 'Cliente devolvido para a Allana.' : 'Cliente assumido. A Allana não manda mais mensagem para ele.' });
    } catch (e) { aoAvisar({ tom: 'erro', texto: (e as Error).message || 'Não deu para assumir o cliente' }); }
  }
  const iaAtiva = !!iaEstado?.existe && iaEstado.status === 'ativa' && !iaEstado.desativado_manual;
  async function alternarIa() {
    if (!currentId || iaToggle.isPending) return;
    try {
      await iaToggle.mutateAsync({ conversaId: currentId, ativar: !iaAtiva });
      aoAvisar({ tom: 'ok', texto: iaAtiva ? 'IA desativada nesta conversa' : 'IA ativada nesta conversa' });
    } catch (e) { aoAvisar({ tom: 'erro', texto: (e as Error).message || 'Falha ao alternar a IA' }); }
  }
  // "Recomeçar atendimento": reativa a IA DO ZERO (reinicia pela pergunta do benefício). Diferente do
  // toggle (que só retoma). Usado quando a pessoa volta a chamar e o atendente quer reiniciar o fluxo.
  async function recomecarIa() {
    if (!currentId || iaRecomecar.isPending) return;
    if (!WA_REAL) { aoAvisar({ tom: 'ok', texto: 'Demonstração: a IA recomeçaria o atendimento do zero' }); return; }
    if (!window.confirm('Recomeçar o atendimento da IA do zero?\n\nEla reinicia pela pergunta do benefício do INSS e limpa o que já tinha coletado nesta conversa.')) return;
    try {
      await iaRecomecar.mutateAsync({ conversaId: currentId });
      aoAvisar({ tom: 'ok', texto: 'IA recomeçada — ela vai reabrir o atendimento em instantes.' });
    } catch (e) { aoAvisar({ tom: 'erro', texto: (e as Error).message || 'Falha ao recomeçar a IA' }); }
  }
  // ---- PEÇA 1: barra de estado da IA (o "modo IA" da conversa) ----
  // REAL usa o RPC ia_conversa_estado (fresco, refetch 20s); DEMO sintetiza do seed da lista.
  // Nada aqui muda semântica: só EXIBE o estado que o sistema já guarda e reusa ações existentes.
  const iaBar: IaEstadoConversa | undefined = WA_REAL
    ? iaEstado
    : (current.iaStatus ? { existe: true, status: current.iaStatus, etapa: current.iaEtapa ?? undefined, aguardando_humano: current.iaAguardando ?? null } : undefined);
  const iaBarAtiva = !!iaBar?.existe && iaBar.status === 'ativa' && !iaBar.desativado_manual;  // MESMA fórmula do botão do cabeçalho
  // aguardando_humano VIVO = sessão ainda 'ativa'/'handoff'. Depois que o humano assume e
  // responde, a sessão vira 'pausada' mas o backend NÃO limpa o flag (só a retomada de
  // motivos retomáveis ou o ia_conversa_toggle ao reativar limpam) — sem este corte a barra
  // ficaria âmbar "Aguardando humano" para sempre em conversa já atendida.
  const iaAguardaVivo = !!iaBar?.aguardando_humano && (iaBar.status === 'ativa' || iaBar.status === 'handoff');
  const iaBarMotivo = iaAguardaVivo || iaBar?.status === 'handoff' ? motivoHumanoLabel(iaBar?.aguardando_humano) : null;
  // prioridade do sinal: handoff (rubro) > aguardando humano (âmbar) > atendendo (verde) > pausada/concluída/encerrada (neutro)
  const iaBarSinal = !current.id || !iaBar?.existe ? null
    : iaBar.status === 'handoff' ? { cls: 'handoff', rotulo: 'IA pediu atendimento' }
    : iaAguardaVivo ? { cls: 'aguarda', rotulo: 'Aguardando humano' }
    : iaBarAtiva ? { cls: 'ok', rotulo: 'IA atendendo' }
    : iaBar.status === 'encerrada' ? { cls: 'neutro', rotulo: 'IA encerrada' }
    : iaBar.status === 'concluida' ? { cls: 'neutro', rotulo: 'IA concluída' }
    : { cls: 'neutro', rotulo: 'IA pausada' };
  const agendarSeqMut = useAgendarSequencia();
  const editarAgMut = useEditarAgendamento();
  const cancelarAgMut = useCancelarAgendamento();
  const cobrancasQ = useCobrancas();

  const optout = inbox.optout;
  const podeGerenciar = podeGerenciarAtendimento(currentOrg.role);
  const usuarios = usuariosQ.data ?? [];
  // Map memoizado em vez de usuarios.find() por linha da fila: o cabeçalho e cada card
  // resolvem o nome do responsável a cada render (inclusive a cada tecla no composer).
  const nomeMap = useMemo(() => new Map(usuarios.map((u) => [u.id, u.nome])), [usuarios]);
  const nomePorId = (id: string) => nomeMap.get(id);

  /* assinatura OBRIGATÓRIA (28/08): carimbo fixo da casa `*Nome – MARCA:*` — o backend
     (evolution-send) resolve e aplica por conta própria; aqui só ESPELHAMOS o carimbo para a
     bolha otimista, o preview do composer e o remetente do reply baterem com o que sai. */
  const assinaturaNome = assinaturaAtendente(user?.name, assinaturaMarcaQ.data);

  /* ---------- deep-link ?conversa= (v1 L363-375) ---------- */
  const conversaParam = params.get('conversa');
  useEffect(() => {
    if (!conversaParam) return;
    inbox.selecionarPorDeepLink(conversaParam);
    setCelPainel('conversa');
    // revela o alvo: sem faceta ativa escondendo o card. Fechado/perdido moram SÓ nas abas
    // próprias — cair no 'todos' deixaria o card invisível (contatos ainda não carregados
    // caem no 'todos' como antes; a conversa em si abre do mesmo jeito).
    const alvo = contacts.find((c) => c.id === conversaParam);
    const varianteAlvo = alvo ? situacaoDe(alvo).variante : null;
    // conversa da carteira da Iris mora SÓ na aba Iris (some das demais) — quem pode vê-la vai pra lá
    if (eIris && irisCarteira.has(conversaParam)) setIrisFiltro('todos');
    // Fechado mora na tela Pós-venda; conversa do Henrique, no Remarketing; qualquer outro, no atendimento — manda pro lado certo.
    const casa = !alvo || !varianteAlvo ? null : varianteAlvo === 'ganho' ? 'pos-venda' : ehRemarketing(alvo, varianteAlvo) ? 'remarketing/conversas' : 'whatsapp';
    const aqui = posVenda ? 'pos-venda' : remarketing ? 'remarketing/conversas' : 'whatsapp';
    if (casa && casa !== aqui) { nav(`/${casa}?conversa=` + encodeURIComponent(conversaParam), { replace: true }); return; }
    setTab(posVenda ? 'fechados' : remarketing ? 'rmk' : eIris && irisCarteira.has(conversaParam) ? 'iris' : varianteAlvo === 'perdido' ? 'perdidos' : vis.veTodos || vis.veEquipe ? 'todos' : 'meus');
    limparFiltros(); setSearch('');
    setGruposFechados(new Set()); // expande tudo: o card alvo pode estar num grupo recolhido
    const t = window.setTimeout(() => {
      // rolar SÓ o container da lista — nunca scrollIntoView(): ele rola todos os
      // ancestrais scrolláveis pra centralizar o card, inclusive o shell .app-v2.
      // O shell é overflow:hidden (sem barra), mas ainda aceita scroll PROGRAMÁTICO;
      // scrollIntoView o empurrava ~68px e o topbar sumia sem como voltar (tela "bugada"
      // ao abrir conversa pelo Kanban). Ver [[rota-fullbleed-altura]].
      const alvo = document.querySelector(`[data-cid="${CSS.escape(conversaParam)}"]`);
      const lista = alvo?.closest('.wa-lista');
      if (alvo && lista) {
        const ar = alvo.getBoundingClientRect(), lr = lista.getBoundingClientRect();
        const delta = (ar.top - lr.top) - (lista.clientHeight - ar.height) / 2;
        lista.scrollTo({ top: lista.scrollTop + delta, behavior: 'smooth' });
      }
      // guarda: se algum caminho já deixou o shell deslocado, devolve ao topo
      const shell = document.querySelector('.app-v2');
      if (shell && shell.scrollTop !== 0) shell.scrollTop = 0;
      // só limpa o parâmetro DEPOIS de rolar: apagá-lo muda conversaParam→null, o que
      // dispara o cleanup deste effect (clearTimeout). Se limpássemos antes, o timer
      // morreria antes dos 220ms e a rolagem nunca ocorreria (regressão vs v1).
      setParams((p) => { p.delete('conversa'); return p; }, { replace: true });
    }, 220);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversaParam]);

  /* ---------- fila: filtro/contadores/ordenação (v1 L287-334) ---------- */
  const buscaAtiva = search.trim().length > 0;
  const term = search.trim().toLowerCase();
  /* LISTA LEVE (21/12): a lista abre só com as conversas recentes. Estas telas, abas e filtros olham a carteira toda, então
     pedem as antigas sozinhos. "Pendentes" entra porque há cliente esperando resposta há mais de 30 dias. A busca vai ao
     banco (nome/telefone) e traz só as que casam. */
  const alcance = useListaInteira();
  const precisaAntigas = telaPropria || tabEf === 'arquivadas' || tabEf === 'perdidos' || tabEf === 'pendentes' || tabEf === 'iris'
    || filtroArquivadas || filtroEtapas.size > 0 || filtroEtiquetas.size > 0 || filtroSituacao.size > 0;
  const pedirAntigas = alcance.pedir;
  useEffect(() => { if (precisaAntigas) pedirAntigas(); }, [precisaAntigas, pedirAntigas]);
  const [buscaAntigas, setBuscaAntigas] = useState<'parada' | 'buscando' | 'cheia'>('parada');
  useEffect(() => {
    if (!WA_REAL || alcance.inteira || term.length < 3) { setBuscaAntigas('parada'); return; }
    let vale = true;
    setBuscaAntigas('buscando');
    const t = window.setTimeout(() => {
      buscarNasAntigas(currentOrg.id, term)
        .then((r) => { if (vale) setBuscaAntigas(r.cheio ? 'cheia' : 'parada'); })
        .catch(() => { if (vale) { setBuscaAntigas('parada'); pedirAntigas(); } });   // a busca falhou: traz todas, ninguém some
    }, 300);
    return () => { vale = false; window.clearTimeout(t); };
  }, [term, alcance.inteira, currentOrg.id, pedirAntigas]);
  // faixa de "última interação" (lastAtMs): hoje = desde a meia-noite local; 7d/30d = janela.
  // TODAS as facetas em passaFiltroInbox (../lib/filtroInbox — regra COMPARTILHADA com o
  // mobile; o corpo é o antigo passaBase, extraído verbatim). Client-side, sobre a lista
  // já carregada em memória. Multi dentro da faceta = OU; entre facetas = E.
  const filtros: FiltrosInbox = {
    canais: filtroCanais, transporte: filtroTransporte, etapas: filtroEtapas, etiquetas: filtroEtiquetas,
    atendentes: filtroAtendentes, ia: filtroIA, situacao: filtroSituacao,
    naoLidas: filtroNaoLidas, arquivadas: filtroArquivadas, periodo: filtroPeriodo,
  };
  const passaBase = (c: WaContact) => passaFiltroInbox(c, filtros, { term, relogioMs, transporteDe });
  // "aguarda resposta" = cliente falou e ninguém respondeu (não lida OU flag aguardando) —
  // mesma régua da aba Pendentes. Dirige o selo da aba Fechados e a seção do topo dela
  // (pedido do dono 15/10: fechado que mandava mensagem ficava invisível pro time).
  const aguardaResposta = (c: WaContact) => (c.unread ?? 0) > 0 || !!c.aguardando;
  // Fechados: a mesma régua OU um aviso/pedido do Radar ativo (o Radar só conta resposta HUMANA —
  // um retorno automático não tira o cliente da espera). Assim o número da aba nunca fica menor que
  // o da barra do Radar, que conta só quem já chegou ao 1º aviso (contagens diferentes de propósito).
  const aguardaFechado = (c: WaContact) => {
    if (aguardaResposta(c)) return true;
    const r = radarPorConv.get(c.id);
    return !!(r?.aviso || r?.pedido);
  };
  const passaTab = (c: WaContact, t: TabId) => {
    // 2ª camada da visibilidade (a lista já vem recortada): cliente de outro nunca entra
    const voLigar = vis.voLigar(c.id);   // a ligação marcada é desta pessoa, o cliente é de outra
    if (!voLigar && !vis.podeVer(c.respId, c.canalId)) return false;
    if (t === 'arquivadas') return !!c.arquivada;
    // cliente FECHADO (ganho) e PERDIDO (não elegível) vivem em abas próprias e saem
    // de TODAS as listas de atendimento, inclusive "Todos", pra não se misturar com
    // quem ainda está em atendimento (pedido do dono: fechados 11/09, perdidos 17/09).
    // Este corte vem ANTES do de arquivadas: o não elegível arquiva sozinho, mas se um
    // inbound o desarquivar, ele continua morando SÓ em "Perdidos", nunca no ativo.
    const variante = situacaoDe(c).variante;
    const fechado = variante === 'ganho';
    const perdido = variante === 'perdido';
    // Remarketing (28/11): a conversa do Henrique mora SÓ na tela Remarketing — some de TODAS as abas do WhatsApp
    const rmk = ehRemarketing(c, variante);
    if (remarketing) {
      if (!rmk) return false;
      return t === 'rmkaguarda' ? aguardaResposta(c)
        : t === 'rmkhen' ? !!c.iaAtiva
        : t === 'rmkatd' ? !c.iaAtiva
        : true;
    }
    if (rmk) return false;
    if (t === 'iris') {
      const l = irisMapa.get(c.id);
      if (!eIris || !l) return false;
      return irisFiltro === 'todos' ? true
        : irisFiltro === 'carteira' ? l.origem === 'carteira'
        : irisFiltro === 'fechados' ? fechado
        : l.origem === 'matheus' && !fechado;
    }
    if (t === 'fechados') return fechado;
    if (t === 'pvaguarda') return fechado && aguardaFechado(c);
    if (t === 'perdidos') return perdido;
    if (fechado || perdido) return false;
    // carteira da Iris mora SÓ na aba Iris
    if (irisCarteira.has(c.id) && ['todos', 'meus', 'naoatrib', 'naolidas', 'pendentes'].includes(t)) return false;
    // o toggle "Arquivadas" do painel revela arquivadas em qualquer aba (como a busca já faz)
    if (c.arquivada && !buscaAtiva && !filtroArquivadas) return false;
    return t === 'todos' ? true
      : t === 'meus' ? c.respId === user?.id || voLigar
      : t === 'naoatrib' ? !c.respId
      : t === 'naolidas' ? (c.unread ?? 0) > 0
      // IA (26/11): as conversas em que a IA está atendendo agora
      : t === 'ia' ? (!!c.iaAtiva || c.iaStatus === 'ativa' || c.iaStatus === 'handoff')
      : (c.unread ?? 0) > 0 || !!c.aguardando;
  };
  const tabCounts = useMemo(() => {
    const base = contacts.filter(passaBase);
    const n: Record<string, number> = {};
    for (const [t] of abas) n[t] = base.filter((c) => passaTab(c, t)).length;
    // Fechados: o selo da aba conta só quem AGUARDA RESPOSTA — o total da carteira nunca
    // mudava de cara e deixava passar fechado sem resposta (pedido do dono 15/10).
    n.fechadosAguarda = base.filter((c) => passaTab(c, 'fechados') && aguardaFechado(c)).length;
    return n;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts, filtroCanais, filtroTransporte, filtroEtapas, filtroEtiquetas, filtroAtendentes, filtroIA, filtroSituacao, filtroNaoLidas, filtroArquivadas, filtroPeriodo, canalPorId, term, relogioMs, user?.id, vis.veTodos, radarPorConv, irisMapa, irisCarteira, eIris, irisFiltro, abas]);
  // contadores podem aparecer/sumir e mudar a largura do trilho → revê as setas
  useEffect(() => { atualizarSetas(); }, [tabCounts, atualizarSetas]);
  const visiveis = useMemo(() => {
    const lista = contacts.filter((c) => passaBase(c) && passaTab(c, tabEf));
    // Pós-venda (dono 25/11): pino NÃO conta — a conversa com a mensagem mais recente vem primeiro.
    if (telaPropria) return lista.sort((a, b) => (b.lastAtMs ?? 0) - (a.lastAtMs ?? 0));
    return lista.sort((a, b) => (a.fixada === b.fixada ? (b.lastAtMs ?? 0) - (a.lastAtMs ?? 0) : a.fixada ? -1 : 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts, tabEf, filtroCanais, filtroTransporte, filtroEtapas, filtroEtiquetas, filtroAtendentes, filtroIA, filtroSituacao, filtroNaoLidas, filtroArquivadas, filtroPeriodo, canalPorId, term, relogioMs, user?.id, vis.veTodos, irisMapa, irisCarteira, eIris, irisFiltro, abas]);
  /* Pós-venda: a conversa aberta tem que ser UM DOS FECHADOS — nunca um cliente ativo que
     sobrou selecionado (padrão do inbox = 1ª conversa). Troca sem marcar como lida. */
  useEffect(() => {
    if (!telaPropria || conversaParam || visiveis.length === 0) return;
    if (visiveis.some((c) => c.id === currentId)) return;
    inbox.selecionarSemMarcar(visiveis[0]!.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [telaPropria, visiveis, currentId, conversaParam]);
  /* agrupamento por responsável — VOCÊ primeiro (seus clientes sempre visíveis no Todos),
     depois Não atribuídos, depois os demais atendentes em ordem alfabética */
  const grupos = useMemo(() => {
    // "Todos" é a visão geral: lista ÚNICA, sem dividir por atendente (pedido do dono)
    if (tabEf === 'todos' || tabEf === 'iris') return [['', visiveis]] as [string, WaContact[]][];
    // Fechados é fila de pós-venda, não carteira por atendente: "Aguardando resposta"
    // primeiro, depois "Em dia" por recência (ordem que visiveis já traz). Chaves
    // __aguarda/__emdia têm rótulo próprio no cabeçalho do grupo e convivem com o
    // recolhimento normal (gruposFechados).
    // Dono 25/11: no Pós-venda só vale a mensagem mais recente primeiro — sem pino e sem degrau do Radar.
    // (visiveis já vem nessa ordem; os dois grupos só dividem "aguardando" de "em dia".)
    if (tabEf === 'fechados' || tabEf === 'pvaguarda') {
      const aguarda = visiveis.filter(aguardaFechado);
      const emDia = visiveis.filter((c) => !aguardaFechado(c));
      const out: [string, WaContact[]][] = [];
      if (aguarda.length > 0) out.push(['__aguarda', aguarda]);
      if (emDia.length > 0) out.push(['__emdia', emDia]);
      return out;
    }
    const m = new Map<string, WaContact[]>();
    for (const c of visiveis) {
      // quem não vê todos: a carteira é toda dele (respId) — sem grupo de "outro" por dono da oportunidade
      const k = (vis.veTodos ? responsavelEfetivo(c) : c.respId) ?? '';
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    const uid = user?.id;
    // na aba "Não atribuídos" a fila sem dono continua PRIMEIRO (propósito da aba);
    // nas demais, Você abre a lista
    const rank = (k: string) =>
      tabEf === 'naoatrib' ? (k === '' ? 0 : 1)
      : uid && k === uid ? 0 : k === '' ? 1 : 2;
    return [...m.entries()].sort((a, b) =>
      rank(a[0]) - rank(b[0]) || (nomePorId(a[0]) ?? '').localeCompare(nomePorId(b[0]) ?? '', 'pt-BR'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visiveis, usuarios, user?.id, tabEf, vis.veTodos, radarPorConv]);
  // 28/11 (dono: "tá um pouco travado"): a lista desenha só o COMEÇO e cresce conforme rola — antes eram as 6.700 conversas
  // de uma vez (116 mil nós na tela e centenas de bolinhas pulsando). Começa em 80, soma 80 a cada chegada ao fim; a
  // conversa aberta sempre entra; trocar de aba ou buscar recomeça do topo.
  const PASSO_LISTA = 80;
  const [limiteLista, setLimiteLista] = useState(PASSO_LISTA);
  useEffect(() => { setLimiteLista(PASSO_LISTA); }, [tabEf, search]);
  const ordemIds = useMemo(() => grupos.flatMap(([, l]) => l.map((c) => c.id)), [grupos]);
  const posAtual = currentId ? ordemIds.indexOf(currentId) : -1;
  // 04/12: a conversa aberta "sempre entra", mas com teto — com a última conversa aberta lá no fim da lista (posição
  // 2.600) isto desenhava a lista INTEIRA (50 mil nós). Além de 400, ela abre no painel, mas o card fica para a busca.
  const limiteEf = posAtual >= limiteLista ? Math.min(posAtual + 20, Math.max(limiteLista, 400)) : limiteLista;
  const sentinelaRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelaRef.current; if (!el) return;
    // 04/12 (dono: "completamente lento"): em produção a lista chegava a desenhar as 7,4 mil conversas (135 mil nós) com a
    // rolagem no topo — o observador disparava sem a pessoa rolar. Agora só cresce quando a rolagem está DE FATO perto do
    // fim da lista (medido no container), no máximo um degrau a cada 300 ms.
    const raiz = el.closest('.wa-lista') as HTMLElement | null;
    let ultimo = 0;
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      if (raiz && raiz.scrollTop + raiz.clientHeight < raiz.scrollHeight - 900) return;
      const agora = Date.now(); if (agora - ultimo < 300) return; ultimo = agora;
      setLimiteLista((n) => n + PASSO_LISTA);
    }, { root: raiz, rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [limiteEf, ordemIds.length]);
  let orcamentoLista = limiteEf;
  /* "Próximo aguardando" (Radar): abre o próximo cliente sem tirar a pessoa da aba em que está quando
     ele já aparece nela; senão vai pelo mesmo atalho da Central (?conversa=, que escolhe a aba certa —
     cliente fechado cai em Fechados). */
  const abrirProximoRadar = (id: string) => {
    if (visiveis.some((c) => c.id === id)) {
      inbox.selectContact(id);
      setCelPainel('conversa');
      window.setTimeout(() => document.querySelector(`[data-cid="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' }), 60);
      return;
    }
    setParams((p) => { p.set('conversa', id); return p; });
  };

  /* ---------- envio / composer ---------- */
  const optoutTexto = 'Contato marcado como não incomodar — mensagens bloqueadas.';
  const composerBloqueado = inbox.canalIndisponivel || inbox.semDestino || inbox.canalRestrito || inbox.higieneBloqueia || optout;
  // Acesso rápido aos scripts: abrir o painel glass ancorado no botão; selecionar reusa
  // EXATAMENTE o caminho da tira antiga (setScriptSeq → ScriptSequenceModal), com a mesma
  // trava de opt-out. Nada de envio cego nem inserção no composer.
  // origem da abertura: o Esc da paleta devolve o foco a ela ("/" → caixa de mensagem; clique → botão)
  const scrOrigemRef = useRef<HTMLElement | null>(null);
  const abrirScripts = (origem: 'barra' | 'botao' = 'botao') => {
    const r = scrBtnRef.current?.getBoundingClientRect();
    if (!r) return;
    scrOrigemRef.current = origem === 'barra' ? textareaRef.current : scrBtnRef.current;
    setScrPop((p) => (p ? null : r));
  };
  // UM ctx de variáveis para a prévia da paleta E o compositor: o que a prévia mostra é o que o envio usa
  const scriptCtx = useMemo<VarCtx>(
    () => ({ cliente: current.name, atendente: user?.name || 'Atendente', emailAtendente: user?.email ?? '', empresa: currentOrg.name, telefone: current.phone }),
    [current.name, current.phone, user?.name, user?.email, currentOrg.name],
  );
  const selecionarScript = (s: Script) => {
    setScrPop(null);
    if (optout) { aoAvisar({ tom: 'erro', texto: optoutTexto }); return; }
    setScriptSeq(s);
  };
  const placeholder = optout ? 'Envio bloqueado: contato pediu para não ser incomodado'
    : inbox.semDestino ? 'Vincule um número para responder'
    : inbox.canalIndisponivel ? 'Envio bloqueado: número desconectado'
    : inbox.canalRestrito ? 'Envio bloqueado: número com restrição no WhatsApp'
    : (textoBloqueio(inbox.higiene) ?? 'Digite sua mensagem...');
  const enviar = () => {
    if (optout) { aoAvisar({ tom: 'erro', texto: optoutTexto }); return; }
    inbox.sendMsg(draftRef.current, assinaturaNome || null, () => setDraft(''));
  };
  // auto-altura da caixa (paridade v1 L531-536): roda também na limpeza programática do draft
  // (setDraft('') após enviar não dispara onChange), colapsando o campo em vez de deixá-lo esticado.
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
  }, [draft, draftNota, modoNota]);
  const sendDisabled = draft.trim() === '' || inbox.semDestino || optout || (WA_REAL && (!current.id || !inbox.canalConectado));
  const midiaDisabled = inbox.semDestino || inbox.canalRestrito || inbox.higieneBloqueia || optout || (WA_REAL && (!current.id || !inbox.canalConectado));
  const canaisAgendaveis = inbox.realCanais.filter((c) => canalValidoParaEnvio({ id: c.id, status_integracao: c.status, envio_restrito: c.envioRestrito, conflito_com: c.conflitoCom, ativo: true }).ok);
  const agendarDisabled = inbox.semDestino || inbox.higieneBloqueia || optout || (WA_REAL && (!current.id || canaisAgendaveis.length === 0));

  /* ---------- NOTA INTERNA com @ (25/11, migration 99) ----------
     O compositor troca entre "Mensagem" (vai para o cliente) e "Nota interna" (fica na conversa só para a equipe).
     Cada modo tem o seu rascunho: um texto da nota nunca vira mensagem por engano ao trocar de modo. A nota não
     depende do número do WhatsApp (não é enviada): número desconectado, "não incomodar" etc. não a bloqueiam. */
  const notasLigadas = temRecurso('notas');
  const notaAtiva = modoNota && notasLigadas && !!current.id;
  const criarNota = useCriarNota();
  // quem pode ser marcado: as pessoas ativas da empresa (na demonstração, a equipe de exemplo), sem a própria pessoa
  const membrosMencao = useMemo<Membro[]>(
    () => (WA_REAL ? usuarios : EQUIPE_DEMO_NOTAS).filter((u) => u.id !== user?.id).map((u) => ({ id: u.id, nome: u.nome })),
    [usuarios, user?.id],
  );
  const sugestoesMencao = useMemo(
    () => (notaAtiva && mencaoAtiva ? filtrarMembros(membrosMencao, mencaoAtiva.termo) : []),
    [notaAtiva, mencaoAtiva, membrosMencao],
  );
  const listaMencaoAberta = sugestoesMencao.length > 0;
  useEffect(() => { setSugestaoDe(null); setModoNota(false); setDraftNota(''); setNotaEscolhidos([]); setMencaoAtiva(null); }, [currentId]);
  const atualizarMencao = (ta: HTMLTextAreaElement) => {
    const m = mencaoEmCurso(ta.value, ta.selectionStart ?? ta.value.length);
    setMencaoAtiva((atual) => (atual?.inicio === m?.inicio && atual?.termo === m?.termo ? atual : m));
    setMencaoIdx(0);
  };
  const escolherMencao = (p: Membro) => {
    const ta = textareaRef.current;
    if (!ta || !mencaoAtiva) return;
    const r = inserirMencao(draftNota, mencaoAtiva.inicio, ta.selectionStart ?? draftNota.length, p.nome);
    setDraftNota(r.texto);
    setNotaEscolhidos((l) => (l.some((x) => x.id === p.id) ? l : [...l, p]));
    setMencaoAtiva(null);
    window.requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(r.cursor, r.cursor); });
  };
  const trocarModo = (m: 'mensagem' | 'nota') => {
    setModoNota(m === 'nota'); setMencaoAtiva(null);
    window.requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
  };
  const salvarNota = () => {
    if (!current.id || criarNota.isPending) return;
    const erro = validarNota(draftNota);
    if (erro) { aoAvisar({ tom: 'erro', texto: erro }); return; }
    const conversaId = current.id;
    criarNota.mutate(
      { conversaId, texto: draftNota, escolhidos: notaEscolhidos, autorNome: user?.name?.trim() || 'Você' },
      {
        onSuccess: (r) => {
          if (currentIdRef.current === conversaId) { setDraftNota(''); setNotaEscolhidos([]); setMencaoAtiva(null); }
          aoAvisar({ tom: 'ok', texto: r.marcados.length
            ? `Nota salva. ${juntarNomes(r.marcados.map((x) => x.nome))} ${r.marcados.length === 1 ? 'vai' : 'vão'} receber o aviso.`
            : 'Nota salva. Só a equipe vê.' });
        },
        onError: (e) => aoAvisar({ tom: 'erro', texto: (e as Error).message || 'Não foi possível salvar a nota.' }),
      },
    );
  };
  // notas da equipe nesta conversa (as automáticas do sistema ficam de fora da conta)
  const notasDaEquipe = useMemo(() => msgsFio.filter((m) => m.tipo === 'nota_interna' && !m.nota?.automatica), [msgsFio]);
  // itens do fio memoizados: construirItensConversa formata Intl.DateTimeFormat por mensagem;
  // sem memo isso refazia a cada tecla do composer / tick de 60s. Só depende das mensagens.
  const ocultasFio = Math.max(0, msgsFio.length - janelaFio);
  const itensConversa = useMemo(() => construirItensConversa(ocultasFio > 0 ? msgsFio.slice(ocultasFio) : msgsFio, (m) => m.tsISO ?? null), [msgsFio, ocultasFio]);
  // ---- PEÇA 3: HANDOFF como EVENTO no fio ----
  // "A IA pediu um humano" é o alerta operacional crítico — entra como DIVISOR no ponto
  // certo do fluxo: antes da primeira mensagem após precisa_humano_em; sem timestamp (ou
  // sendo o último evento), ao fim do fio. Item sintético só de exibição — nenhuma
  // semântica muda. Fica de pé enquanto o pedido está de pé: conversas.precisa_humano (que o
  // backend LIMPA quando o humano assume/responde) ou sessão em handoff/aguardando VIVO —
  // nunca pelo flag aguardando_humano sozinho, que sobrevive em sessão pausada (ver iaAguardaVivo).
  const handoffAtivo = !!current.id && (!!current.precisaHumano || iaBar?.status === 'handoff' || iaAguardaVivo);
  const handoffMotivo = motivoHumanoLabel(current.precisaHumanoMotivo) ?? iaBarMotivo;
  const handoffHora = current.precisaHumanoEm
    ? new Date(current.precisaHumanoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
    : null;
  // trava do envio (12/11): cada vez que alguém pausou ou religou a Iris fica marcado no fio, com o nome e a hora
  // (ficha ia_pausas — "fica registrado"). Na demo, a pausa feita na tela entra como "Você".
  const pausasFio = useMemo((): IaPausa[] => {
    if (WA_REAL) return iaEstado?.pausas ?? [];
    const em = inbox.pausasDemo[current.id];
    return em ? [{ acao: 'pausou', origem: 'trava_envio', em, nome: 'Você' }] : [];
  }, [iaEstado?.pausas, inbox.pausasDemo, current.id]);
  const itensFio = useMemo((): ItemFio[] => {
    let fio: ItemFio[] = itensConversa;
    if (handoffAtivo) fio = inserirNoFio(fio, { tipo: 'handoff', chave: 'handoff-' + current.id }, current.precisaHumanoEm ?? null);
    pausasFio.forEach((p, k) => { fio = inserirNoFio(fio, { tipo: 'pausa', chave: 'pausa-' + k + '-' + p.em, pausa: p }, p.em); });
    return fio;
  }, [itensConversa, handoffAtivo, current.id, current.precisaHumanoEm, pausasFio]);

  /* ações da bolha com identidade FIXA (a Bolha é memo): a função de fora nunca muda e chama sempre a versão do último
     render — as bolhas que não mudaram ficam como estão */
  const acoesAgora = {
    aoEncaminhar: (m: WaMessage) => setEncaminharMsg(m),
    aoReagir: (m: WaMessage, e: string) => { void inbox.reagir(m, e); },
    aoResponder: (m: WaMessage) => {
      inbox.setReplyTo({
        id: m.id ?? '', idExt: m.idExterno, fromMe: m.dir === 'out', tipo: m.tipo,
        texto: (m.text || (m.tipo === 'audio' ? 'Mensagem de voz' : m.tipo === 'imagem' ? 'Imagem' : m.tipo === 'video' ? 'Vídeo' : m.tipo === 'documento' ? 'Documento' : '')).slice(0, 300),
        remetente: m.dir === 'out' ? (assinaturaNome || 'Você') : (current.name || 'Cliente'),
      });
      textareaRef.current?.focus();
    },
    aoIdentificar: (m: WaMessage, campo: 'senha' | 'email', selecionado: string) => aoIdentificar(m, campo, selecionado),
    aoVerErro: (m: WaMessage) => setVerErro(traduzErroEnvio(m.erro ?? '')),
    aoRetry: (m: WaMessage) => { void inbox.retryMsg(m); },
    aoRemover: (m: WaMessage) => setRemoverAlvo(m),
    aoLightbox: (url: string, nome?: string, mensagemId?: string, anexoPath?: string) => setLightbox({ url, nome, mensagemId, anexoPath }),
    aoRecarregarAudio: async (m: WaMessage) => {
      if (!WA_REAL || !m.id) return;
      try { await waRecarregarAudio(currentOrg.id, m.id); await inbox.msgsQ.refetch(); }
      catch { aoAvisar({ tom: 'erro', texto: 'Não foi possível recarregar o áudio.' }); }
    },
  };
  const acoesRef = useRef(acoesAgora);
  acoesRef.current = acoesAgora;
  const acoesBolha = useMemo<typeof acoesAgora>(() => ({
    aoEncaminhar: (m) => acoesRef.current.aoEncaminhar(m),
    aoReagir: (m, e) => acoesRef.current.aoReagir(m, e),
    aoResponder: (m) => acoesRef.current.aoResponder(m),
    aoIdentificar: (m, campo, sel) => acoesRef.current.aoIdentificar(m, campo, sel),
    aoVerErro: (m) => acoesRef.current.aoVerErro(m),
    aoRetry: (m) => acoesRef.current.aoRetry(m),
    aoRemover: (m) => acoesRef.current.aoRemover(m),
    aoLightbox: (u, n, mid, ap) => acoesRef.current.aoLightbox(u, n, mid, ap),
    aoRecarregarAudio: (m) => acoesRef.current.aoRecarregarAudio(m),
  }), []);

  /* ---------- popovers em portal (regra 10) ---------- */
  const raizPop = useMemo(() => {
    // usa a CONSTANTE (sem efeito colateral): criarRaizPortalV2() anexaria um <div> ao body
    // que aqui só leríamos pelo className — deixando um nó órfão por montagem. A raiz real é
    // o div [data-wa-pop] criado/reutilizado abaixo, que já carrega a classe .v2 (regra 10).
    const className = CLASSE_RAIZ_PORTAL;
    let el = document.querySelector(`.${className.split(' ').join('.')}[data-wa-pop]`) as HTMLElement | null;
    if (!el) {
      el = document.createElement('div');
      el.className = className;
      el.setAttribute('data-wa-pop', '1');
      document.body.appendChild(el);
    }
    return el;
  }, []);
  useEffect(() => {
    if (!pop) return;
    const f = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('.wa-pop')) setPop(null); };
    const r = () => setPop(null);
    document.addEventListener('mousedown', f);
    window.addEventListener('resize', r);
    return () => { document.removeEventListener('mousedown', f); window.removeEventListener('resize', r); };
  }, [pop]);
  const abrirPop = (kind: Pop extends null ? never : Exclude<Pop, null>['kind'], e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (kind === 'resp') {
      const x = Math.max(12, Math.min(r.right - 280, window.innerWidth - 292));
      setPop((p) => (p?.kind === kind ? null : { kind, x, y: r.top - 6, acima: true }));
      return;
    }
    const x = Math.max(12, Math.min(r.left, window.innerWidth - (kind === 'filtro' ? 372 : 300)));  // filtro = 360px de largura
    setPop((p) => (p?.kind === kind ? null : { kind, x, y: r.bottom + 6 }));
  };

  /* ---------- edição de dados (painel) ---------- */
  const iniciarEdicao = () => {
    setEditForm({ nome: current.name, email: current.email, observacoes: current.notes, responsavelId: current.respId ?? '' });
    setEditMode(true);
    setCtxAberto(true);
  };
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const [salvandoEdicao, setSalvandoEdicao] = useState(false);
  const salvarEdicao = async () => {
    if (salvandoEdicao) return;
    if (editForm.email && !EMAIL_RE.test(editForm.email)) { aoAvisar({ tom: 'erro', texto: 'E-mail inválido.' }); return; }
    setSalvandoEdicao(true);
    inbox.aplicarEdicaoLocal({ name: editForm.nome, email: editForm.email, notes: editForm.observacoes, respId: editForm.responsavelId || null });
    try {
      if (WA_REAL && current.contatoId) {
        await acoes.atualizarContato(current.contatoId, {
          nome: editForm.nome, email: editForm.email || null, observacoes: editForm.observacoes || null,
          responsavel_id: editForm.responsavelId || null,
        });
      }
      aoAvisar({ tom: 'ok', texto: 'Dados do cliente salvos' });
      setEditMode(false);
    } catch (e) {
      aoAvisar({ tom: 'erro', texto: (e as Error)?.message || 'Falha ao salvar.' });
    } finally { setSalvandoEdicao(false); }
  };
  const aoIdentificar = (m: WaMessage, campo: 'senha' | 'email', marcado: string) => {
    const base = m.text || m.transcricao || '';
    setIdentAlvo({ campo, valor: marcado.trim() || sugerirDado(base, campo) });
  };
  const salvarIdent = async () => {
    if (!identAlvo || salvandoIdent) return;
    const valor = identAlvo.valor.trim();
    if (!valor) return;
    if (identAlvo.campo === 'senha') {
      setSenhasIdent((s) => ({ ...s, [current.id]: valor }));
      setIdentAlvo(null);
      aoAvisar({ tom: 'ok', texto: 'Senha identificada — já entra na ficha.' });
      return;
    }
    if (!EMAIL_RE.test(valor)) { aoAvisar({ tom: 'erro', texto: 'E-mail inválido.' }); return; }
    setSalvandoIdent(true);
    try {
      if (WA_REAL && current.contatoId) await acoes.atualizarContato(current.contatoId, { email: valor });
      inbox.aplicarEdicaoLocal({ email: valor });
      setIdentAlvo(null);
      aoAvisar({ tom: 'ok', texto: 'E-mail salvo no cadastro — já entra na ficha.' });
    } catch (e) {
      aoAvisar({ tom: 'erro', texto: (e as Error)?.message || 'Falha ao salvar o e-mail.' });
    } finally { setSalvandoIdent(false); }
  };
  const copiarTelefone = async () => {
    if (!current.phone) { aoAvisar({ tom: 'erro', texto: 'Este contato não tem telefone.' }); return; }
    const tel = current.phone.replace(/\D/g, '') || current.phone;
    try {
      await navigator.clipboard.writeText(tel);
      aoAvisar({ tom: 'ok', texto: 'Telefone copiado: ' + tel });
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = tel;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        aoAvisar({ tom: 'ok', texto: 'Telefone copiado: ' + tel });
      } catch { aoAvisar({ tom: 'erro', texto: 'Não foi possível copiar o telefone' }); }
    }
  };

  const statusAtivos = statusQ.data?.filter((s) => s.ativo) ?? [];
  // Etapas do Kanban presentes na fila atual (nome + cor), para filtrar a lista por etapa.
  const etapasFiltro = useMemo(() => etapasDaLista(contacts), [contacts]);
  // RESUMO ATIVO: um chip removível por valor de faceta aplicado (+ "Limpar tudo" no painel).
  const rotuloCanal = (id: string) => canalPorId.get(id)?.alias ?? 'Número removido';
  const rotuloSituacao = (v: string) => SITUACAO_OPCOES.find(([k]) => k === v)?.[1] ?? v;
  const rotuloIA = (v: string) => IA_OPCOES.find(([k]) => k === v)?.[1] ?? v;
  const resumoFiltros = useMemo(() => {
    const out: { key: string; label: string; remover: () => void }[] = [];
    for (const id of filtroCanais) out.push({ key: 'canal:' + id, label: rotuloCanal(id), remover: () => alternarSet(setFiltroCanais, id) });
    for (const t of filtroTransporte) out.push({ key: 'transp:' + t, label: t === 'cloud_api' ? 'Oficial' : 'QR', remover: () => alternarSet(setFiltroTransporte, t) });
    for (const e of filtroEtapas) out.push({ key: 'etapa:' + e, label: e, remover: () => alternarSet(setFiltroEtapas, e) });
    for (const et of filtroEtiquetas) out.push({ key: 'etq:' + et, label: et, remover: () => alternarSet(setFiltroEtiquetas, et) });
    for (const a of filtroAtendentes) out.push({ key: 'at:' + a, label: a === '' ? 'Não atribuído' : (nomePorId(a) ?? 'Atendente'), remover: () => alternarSet(setFiltroAtendentes, a) });
    for (const i of filtroIA) out.push({ key: 'ia:' + i, label: rotuloIA(i), remover: () => alternarSet(setFiltroIA, i) });
    for (const s of filtroSituacao) out.push({ key: 'sit:' + s, label: rotuloSituacao(s), remover: () => alternarSet(setFiltroSituacao, s) });
    if (filtroNaoLidas) out.push({ key: 'naolidas', label: 'Não lidas', remover: () => setFiltroNaoLidas(false) });
    if (filtroArquivadas) out.push({ key: 'arquivadas', label: 'Arquivadas', remover: () => setFiltroArquivadas(false) });
    if (filtroPeriodo) out.push({ key: 'periodo', label: PERIODO_OPCOES.find(([k]) => k === filtroPeriodo)?.[1] ?? filtroPeriodo, remover: () => setFiltroPeriodo(null) });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtroCanais, filtroTransporte, filtroEtapas, filtroEtiquetas, filtroAtendentes, filtroIA, filtroSituacao, filtroNaoLidas, filtroArquivadas, filtroPeriodo, canalPorId, nomeMap]);
  const statusFechada = statusQ.data?.find((s) => (s.slug ?? s.nome).toLowerCase() === 'fechada');
  const aplicarStatus = async (id: string) => {
    const st = statusAtivos.find((s) => s.id === id);
    inbox.setContacts((cur) => cur.map((c) => (c.id === current.id ? { ...c, statusId: id, status: st?.nome ?? c.status, statusCor: st?.cor ?? c.statusCor } : c)));
    if (!WA_REAL) return;
    try { await acoes.definirStatusConversa(current.id, id); } catch { aoAvisar({ tom: 'erro', texto: 'Falha ao alterar status' }); }
  };
  const alternarEtiqueta = async (nome: string) => {
    const aplicar = !current.tags.includes(nome);
    const novas = aplicar ? [...current.tags, nome] : current.tags.filter((t) => t !== nome);
    inbox.setContacts((cur) => cur.map((c) => (c.id === current.id ? { ...c, tags: novas } : c)));
    if (!WA_REAL) return;
    try {
      await acoes.definirEtiquetasConversa(current.id, novas);
      // ponte com o Kanban: espelha no CONTATO — o card do funil lê etiquetas do contato
      if (current.contatoId) await acoes.espelharEtiquetaContato(current.contatoId, nome, aplicar);
    } catch { aoAvisar({ tom: 'erro', texto: 'Falha ao salvar etiquetas' }); }
  };
  /** Cria (se não existir, com a cor escolhida da PALETA_CORES) e aplica na conversa.
      Nome já existente (case-insensitive) só aplica — não duplica o catálogo.
      Caminho de escrita INALTERADO: criarEtiqueta + alternarEtiqueta (cache text[]). */
  const criarEAplicarEtiqueta = async (nome: string, cor: string) => {
    const nm = nome.trim();
    if (!nm) return;
    const lista = etiquetasQ.data ?? [];
    const existente = lista.find((t) => t.nome.toLocaleLowerCase('pt-BR') === nm.toLocaleLowerCase('pt-BR'));
    try {
      if (!existente) await acoes.criarEtiqueta(nm, cor, null);
      const alvo = existente?.nome ?? nm;
      if (!current.tags.includes(alvo)) await alternarEtiqueta(alvo);
      aoAvisar({ tom: 'ok', texto: existente ? `Etiqueta "${alvo}" aplicada` : `Etiqueta "${alvo}" criada e aplicada` });
    } catch (e) {
      aoAvisar({ tom: 'erro', texto: 'Falha na etiqueta: ' + ((e as Error)?.message ?? '') });
    }
  };

  /* cobranças do contexto (agregação client-side — precedente Contatos) */
  const cobrancasCtx = useMemo(() => {
    const todas = cobrancasQ.data ?? [];
    return todas
      .filter((p) => p.contatoId && p.contatoId === current.contatoId)
      .slice(0, 2);
  }, [cobrancasQ.data, current.contatoId]);

  const alertasDe = (c: WaContact): string[] => {
    const out: string[] = [];
    // "sem resposta" (Radar) e "Kanban parado" ficam FORA do ⚠ — ver FORA_DO_ALERTA
    for (const a of slaPorConversa.get(c.id) ?? []) { if (FORA_DO_ALERTA.has(a.tipo)) continue; out.push(tipoLabel(a.tipo) + (a.detalhe ? ' — ' + a.detalhe : '')); }
    if (c.precisaHumano) out.push('Precisa de atendimento humano');
    if (analisarNome(c.name).fraco && conversaAtiva({ status: c.status, arquivada: c.arquivada })) out.push('Cadastro incompleto: preencha o nome do cliente');
    // opt-out NÃO entra no agregado ⚠ — já tem chip dedicado "Não incomodar" (evita sinal em dobro)
    return out;
  };

  /* aba sem conversas (crítica 12/11): o centro não segue mostrando a conversa de outra aba. A BUSCA não
     conta — procurar outro cliente no meio do atendimento não fecha a conversa aberta. */
  const carregandoLista = WA_REAL && inbox.live.isLoading && contacts.length === 0;
  const abaVazia = !foco && !buscaAtiva && visiveis.length === 0 && !carregandoLista && !(WA_REAL && inbox.live.isError && contacts.length === 0);
  const temConversa = !!current.id && !abaVazia;
  /* só as recentes na tela: o número da aba ganha um "+" (há antigas) e Arquivadas/Perdidos esperam a conta certa */
  const parcial = !alcance.inteira;

  /* ---------- render ---------- */
  return (
    <div className={'wa-pg' + (privado ? ' wa-privado' : '')} data-cel-painel={!temConversa ? 'lista' : foco && celPainel === 'lista' ? 'conversa' : celPainel}>
      <EncaminharMensagem m={encaminharMsg} mascarar={numeroMascarado} aoFechar={() => setEncaminharMsg(null)}
        conversas={contacts.filter((c) => c.id !== current.id && vis.podeVer(c.respId, c.canalId) && !c.arquivada)}
        aoEnviar={async (alvoId) => { const nome = await inbox.encaminhar(encaminharMsg!, alvoId); setEncaminharMsg(null); aoAvisar({ tom: 'ok', texto: `Encaminhada para ${nome}.` }); }} />
      <DesempenhoChat aberto={desempenhoAberto} aoFechar={() => setDesempenhoAberto(false)} aoAbrirResumo={() => { setDesempenhoAberto(false); nav('/dashboard?aba=resumo'); }} />
      {/* ===================== FILA ===================== */}
      {!foco && (
        <aside className="wa-fila">
          <div className="wa-ftopo">
            <div className="l1">
              <h3>{posVenda ? 'Carteira de clientes' : remarketing ? 'Remarketing' : 'Conversas'}</h3>
              <div className="bts">
                {remarketing && (
                  <button type="button" className="ib2" title="Painel do remarketing" aria-label="Painel do remarketing" onClick={() => nav('/remarketing')}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M4 20V10" /><path d="M10 20V4" /><path d="M16 20v-7" /><path d="M22 20H2" /></svg>
                  </button>
                )}
                <button type="button" className={'ib2' + (filtrosAtivos ? ' on' : '')} title={filtrosAtivos ? `Filtros ativos (${resumoFiltros.length})` : 'Filtros'} onClick={(e) => abrirPop('filtro', e)}>
                  <IcFunil />{filtrosAtivos && <span className="fbadge num">{resumoFiltros.length}</span>}
                </button>
                <button type="button" className="ib2" title="Nova conversa" aria-label="Nova conversa" onClick={() => setNovaConversa(true)}><IcMais /></button>
                <button type="button" className={'ib2' + (privado || selecao ? ' on' : '')} title="Mais opções da lista" aria-label="Mais opções da lista" onClick={(e) => abrirPop('lista', e)}><IcDots /></button>
              </div>
            </div>
            <div className="wa-busca">
              <IcBusca />
              <input className="inp" placeholder="Buscar conversas..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {privado && <div className="wa-priv-faixa" role="status"><span>Telefones e mensagens escondidos.</span><button type="button" onClick={alternarPrivado}>Mostrar</button></div>}
            {tabEf === 'iris' && (
              <div className="wa-iris-filtros" role="group" aria-label="Filtrar carteira da Iris">
                {([['todos', 'Todos'], ['carteira', 'Carteira Iris'], ['meus', 'Meus'], ['fechados', 'Fechados']] as const).map(([id, rot]) => (
                  <button key={id} type="button" className={'chip' + (irisFiltro === id ? ' on' : '')} aria-pressed={irisFiltro === id} onClick={() => setIrisFiltro(id)}>{rot}</button>
                ))}
              </div>
            )}
            <div className="wa-abas-wrap">
              {setaEsq && (
                <button type="button" className="wa-abas-seta esq" aria-label="Rolar abas para a esquerda" onClick={() => rolarAbas(-1)}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
                </button>
              )}
              <div
                className="wa-abas" role="tablist" ref={abasRef} onScroll={atualizarSetas}
                onPointerDown={arrastoInicio} onPointerMove={arrastoMove} onPointerUp={arrastoFim} onPointerCancel={arrastoFim}
              >
                {abas.map(([id, rot]) => (
                  <button
                    key={id} type="button" role="tab" aria-selected={tabEf === id}
                    className={'wa-aba' + (tabEf === id ? ' on' : '')}
                    title={id === 'pendentes' ? (isRevizaMode ? 'Mensagens não lidas e clientes esperando resposta.' : 'Pendentes inclui mensagens não lidas e clientes aguardando resposta.')
                      : id === 'ia' ? 'Conversas em que a IA está atendendo agora.'
                      : id === 'iris' ? 'Carteira da Iris: leads reatribuídos e seus clientes atendidos pela Iris.'
                      : id === 'pvaguarda' ? rtTxt('extra.inbox.aba_fechados', {}, 'Clientes fechados que aguardam resposta, inclusive os que ainda não chegaram ao 1º aviso do Radar.') : undefined}
                    onClick={() => { if (arrastoRef.current.moveu) { arrastoRef.current.moveu = false; return; } mudarAba(id); }}
                  >
                    {/* Fechados: selo vermelho SÓ com quem aguarda resposta — o total da carteira não alerta nada */}
                    {rot}{id === 'pvaguarda'
                      ? (tabCounts.pvaguarda ?? 0) > 0 && <span className="n num urg" title={`${tabCounts.pvaguarda} aguardando resposta`}>{tabCounts.pvaguarda}</span>
                      : (tabCounts[id] ?? 0) > 0 && !(parcial && (id === 'arquivadas' || id === 'perdidos')) && <span className="n num" title={parcial && COM_ANTIGAS.has(id) ? 'Conversas recentes. As antigas aparecem no fim da lista.' : undefined}>{tabCounts[id]}{parcial && COM_ANTIGAS.has(id) ? '+' : ''}</span>}
                  </button>
                ))}
              </div>
              {setaDir && (
                <button type="button" className="wa-abas-seta dir" aria-label="Rolar abas para a direita" onClick={() => rolarAbas(1)}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
                </button>
              )}
            </div>
            {resumoFiltros.length > 0 && (
              <div className="wa-fchips" role="list" aria-label="Filtros aplicados">
                {resumoFiltros.map((f) => (
                  <button key={f.key} type="button" role="listitem" className="wa-fchip" title={'Remover filtro: ' + f.label} onClick={f.remover}>
                    <span className="tt">{f.label}</span><span className="x" aria-hidden>×</span>
                  </button>
                ))}
                <button type="button" className="wa-fchip limpar" title="Remover todos os filtros" onClick={limparFiltros}>Limpar tudo</button>
              </div>
            )}
          </div>
          <div className="wa-lista">
            {WA_REAL && inbox.live.isError && contacts.length === 0 ? (
              /* contrato item 7: erro desenhado com "Tentar de novo" (auditoria) */
              <EstadoErro descricao="Erro ao carregar as conversas." aoTentarDeNovo={() => void inbox.live.refetch()} />
            ) : WA_REAL && inbox.live.isLoading && contacts.length === 0 ? (
              <div className="wa-skel" aria-busy aria-label="Carregando conversas">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div className="row" key={i}>
                    <Skeleton largura={33} altura={33} raio={99} />
                    <div style={{ flex: 1 }}><Skeleton largura="60%" /><div style={{ height: 5 }} /><Skeleton largura="85%" /></div>
                  </div>
                ))}
              </div>
            ) : visiveis.length === 0 ? (
              <div className="wa-vazio">{alcance.buscando || buscaAntigas === 'buscando' ? 'Procurando nas conversas antigas…' : buscaAtiva ? 'Nenhuma conversa encontrada.' : 'Nenhuma conversa nesta aba.'}</div>
            ) : (<>
              {grupos.map(([respId, lista]) => {
                // "Todos" é lista única (sem cabeçalho) — nunca recolhe
                // busca ativa ignora o recolhimento: resultado escondido confunde
                const fechado = tabEf !== 'todos' && tabEf !== 'iris' && gruposFechados.has(respId) && !buscaAtiva;
                // grupo fechado não pode esconder urgência: soma de não lidas + ponto do Radar (cliente seu com aviso)
                const naoLidasGrupo = fechado ? lista.reduce((s, c) => s + (c.unread ?? 0), 0) : 0;
                const radarGrupo = fechado && lista.some((c) => { const r = radarPorConv.get(c.id); return !!r?.aviso || !!r?.pedido; });
                return (
                <div key={respId || '(fila)'}>
                  {tabEf !== 'todos' && tabEf !== 'iris' && (
                  <button
                    type="button" className={'wa-grupo' + (fechado ? ' fech' : '') + (respId === '__aguarda' ? ' urg' : '')} aria-expanded={!fechado}
                    title={buscaAtiva ? 'Limpe a busca para recolher grupos' : fechado ? 'Mostrar as conversas deste grupo' : 'Recolher este grupo'}
                    onClick={() => { if (!buscaAtiva) alternarGrupo(respId); }}
                  >
                    <span className="seta" aria-hidden>▾</span>
                    <span className="rot">
                      {respId === '__aguarda' ? <>Aguardando resposta</>
                        : respId === '__emdia' ? <>Em dia</>
                        : respId ? <>Atendimento distribuído para <b>{respId === user?.id ? 'Você' : nomePorId(respId) ?? 'Atendente'}</b></> : 'Não atribuídos'}
                    </span>
                    <span className="num qt">{lista.length}</span>
                    {radarGrupo && <span className="galer" role="img" title={rtTxt('extra.inbox.grupo_radar', {}, 'Há clientes seus com aviso do Radar neste grupo.')} aria-label={rtTxt('extra.inbox.grupo_radar', {}, 'Há clientes seus com aviso do Radar neste grupo.')}><i className="galer-pt" /></span>}
                    {naoLidasGrupo > 0 && <span className="gnl num" title={`${naoLidasGrupo} não lidas neste grupo`}>{naoLidasGrupo > 99 ? '99+' : naoLidasGrupo}</span>}
                  </button>
                  )}
                  {!fechado && (() => { const fatia = lista.slice(0, Math.max(0, orcamentoLista)); orcamentoLista -= fatia.length; return fatia; })().map((c) => {
                    const wait = tierEspera(c.aguardando ? c.aguardandoDesde : null, relogioMs);
                    const alertas = alertasDe(c);
                    const finalizado = c.status === 'Resolvida' || c.status === 'Fechada';
                    const sit = situacaoDe(c);
                    const transporte = transporteDe(c.canalId);
                    const dica = [
                      `Atendente: ${c.respId ? nomePorId(c.respId) ?? 'Atendente' : 'Não atribuído'}`,
                      `Canal: ${tituloCanal(c.chip, transporte)}`,
                      finalizado ? 'Finalizado' : c.status || 'Em atendimento',
                      c.lastAtMs ? 'Última mensagem ' + tempoRelativo(new Date(c.lastAtMs).toISOString(), relogioMs) : c.time,
                      wait ? wait.label : '',
                      c.iaAtiva ? 'IA atendendo' : '',
                      ...alertas,
                      c.tags.length ? 'Etiquetas: ' + c.tags.join(', ') : '',
                    ].filter(Boolean).join(' · ');
                    return (
                      <button
                        key={c.id} type="button" data-cid={c.id}
                        className={'conv2 spot' + (wait ? ` t-${wait.tier}` : '') + (c.id === currentId ? ' ativa' : '') + (selecao ? ' selecionando' : '') + (selecao?.has(c.id) ? ' sel' : '')}
                        title={dica} aria-pressed={selecao ? selecao.has(c.id) : undefined}
                        onClick={() => {
                          if (selecao) { setSelecao((s0) => { const n = new Set(s0 ?? []); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; }); return; }
                          inbox.selectContact(c.id); setCelPainel('conversa');
                        }}
                      >
                        {selecao && <span className={'wa-sel-ck' + (selecao.has(c.id) ? ' on' : '')} aria-hidden>{selecao.has(c.id) && <IcOk />}</span>}
                        <span className="av2">{initials(nomeExibicao(c))}<FotoCliente nome={nomeExibicao(c)} id={c.contatoId ?? c.id} tam={33} /></span>
                        <span className="tx">
                          <span className="n">
                            {c.silenciada && <span className="fl" title="Silenciada" aria-label="Silenciada"><IcSilencio /></span>}
                            {c.arquivada && <span className="fl" title="Arquivada" aria-label="Arquivada"><IcArquivo /></span>}
                            <span className="nm-tx">{nomeExibicao(c)}</span>
                            {c.iaAtiva && <span className="ia-ic" title="A IA está atendendo esta conversa" aria-label="IA atendendo"><IcBot /></span>}
                            {tabEf === 'iris' && irisMapa.get(c.id)?.atendente_original_nome && <span className="cchip iris-era" title="Atendente original">Era: {irisMapa.get(c.id)?.atendente_original_nome}</span>}
                          </span>
                          <span className="p">{noCofre(c.id)
                            ? <span className="cofre-lista"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect width="18" height="11" x="3" y="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>Conversa trancada</span>
                            : (c.last || '—')}</span>
                          <span className="chips">
                            {(() => { const cor = corDaSituacao(c, sit.texto); return <span className={'cchip etapa sit-' + sit.variante} title="Situação no funil" style={cor ? ({ background: cor + '26', color: cor, ['--c']: cor } as React.CSSProperties) : undefined}>{sit.texto}</span>; })()}
                            {/* Radar: UM selo logo após a situação (pedido > último > 2º > 1º) + Ligar à parte; só do dono */}
                            <RadarSelosCard r={radarPorConv.get(c.id)} diaUtil={diaUtilRadar} />
                            {c.iaAtendendo && (() => {
                              // 28/11: quem atende pelo nome — Henrique (remarketing) e Helena (pós-venda) também falam pela Iris
                              const quem = c.iaAgente === 'henrique' ? 'Henrique' : c.iaAgente === 'helena' ? 'Helena' : c.iaIris ? 'Iris' : 'IA';
                              const pausar = quem === 'IA' ? 'a IA' : quem === 'Henrique' ? 'o Henrique' : `a ${quem}`;
                              return <span className="cchip iris" title={`${quem === 'Henrique' ? 'O Henrique' : quem === 'IA' ? 'A IA' : `A ${quem}`} está atendendo este cliente agora — para escrever, pause ${pausar} na conversa`}><span className="pulso" aria-hidden /><IcBot />{quem} atendendo</span>;
                            })()}
                            {(() => {
                              const rp = repassePorConv.get(c.id);
                              if (!rp) return null;
                              const dica = [rt('extra.selo.era_de', { de: rp.deNome, para: rp.paraNome }).texto, rp.desfecho === 'fechado' ? rtTit('extra.painel.desfecho_fechou', { para: rp.paraNome }, rp.paraNome + ' fechou') + '.' : ''].filter(Boolean).join('\n');
                              return <span className="cchip repasse" title={dica}><IcEraDe tamanho={9} />{rtTit('extra.selo.era_de', { de: rp.deNome }, 'Era de ' + rp.deNome)}</span>;
                            })()}
                            {alertas.length > 0 && <span className="cchip alerta" title={alertas.join(' · ')}>⚠{alertas.length > 1 ? ' ' + alertas.length : ''}</span>}
                            {c.contatoId && bloqueados.has(c.contatoId) && <span className="cchip alerta" style={{ color: 'var(--rubro)', borderColor: 'rgba(var(--rubro-rgb),.4)' }} title={optoutTexto}>Não incomodar</span>}
                            {/* "Finalizado" só quando a situação NÃO já é terminal (ganho/perdido/cancelado) — evita verde ao lado de PERDIDO (Adendo 3) */}
                            {finalizado && !['ganho', 'perdido', 'cancelado'].includes(sit.variante) && <span className="cchip fim">Finalizado</span>}
                            {c.tags.slice(0, 2).map((t) => <EtiquetaChip key={t} size="sm" nome={t} cor={corDaEtiqueta(t, etiquetasQ.data)} title={'Etiqueta: ' + t} />)}
                            {c.tags.length > 2 && <EtiquetaChip size="sm" mais nome={'+' + (c.tags.length - 2)} title={c.tags.slice(2).join(' · ')} />}
                          </span>
                        </span>
                        <span className="m">
                          <span className="h2 num">{c.lastAtMs ? horaDaLista(c.lastAtMs, relogioMs) : c.time}</span>
                          {(c.unread ?? 0) > 0 && <span className="nl num" title={`${c.unread} não lidas`}>{(c.unread ?? 0) > 99 ? '99+' : c.unread}</span>}
                        </span>
                        {!telaPropria && (
                        <span
                          role="button" tabIndex={-1}
                          className={'wa-pin' + (c.fixada ? ' on' : '') + (c.fixadaMinha ? ' minha' : '')}
                          title={c.fixadaMinha ? 'Fixada só para você · clique para desafixar' : c.fixada ? 'Desafixar conversa' : 'Fixar conversa no topo'}
                          aria-label={c.fixadaMinha ? 'Desafixar (fixada só para você)' : c.fixada ? 'Desafixar conversa' : 'Fixar conversa no topo'}
                          onClick={(e) => { e.stopPropagation(); if (c.fixadaMinha) alternarFixarMinha(c.id, false); else void inbox.fixar(!c.fixada, c.id); }}
                        ><IcPin /></span>
                        )}
                      </button>
                    );
                  })}
                </div>
                );
              })}
              {ordemIds.length > limiteEf && (
                <div ref={sentinelaRef} className="wa-lista-mais" aria-hidden>Mostrando {limiteEf} de {ordemIds.length}…</div>
              )}
              {ordemIds.length <= limiteEf && !alcance.inteira && ordemIds.length > 0 && (
                <div className="wa-antigas" role="status">
                  {alcance.buscando ? 'Buscando as conversas antigas…' : buscaAntigas === 'buscando' ? 'Procurando nas conversas antigas…' : (<>
                    {buscaAntigas === 'cheia' ? 'Há mais clientes com esse nome. Escreva mais um pouco ou veja todas.' : buscaAtiva ? 'Também procurei nas antigas pelo nome e telefone.' : 'Estas são as conversas dos últimos 30 dias.'}
                    <button type="button" onClick={pedirAntigas}>Ver as antigas</button>
                  </>)}
                </div>
              )}
            </>)}
          </div>
          {selecao && (
            <BarraSelecao n={selecao.size} ocupado={selOcupado}
              aoLida={() => void acaoLote('lida')} aoNaoLida={() => void acaoLote('naolida')} aoFixar={() => void acaoLote('fixar')} aoArquivar={() => void acaoLote('arquivar')}
              aoTodas={() => setSelecao(new Set(visiveis.map((c) => c.id)))} aoCancelar={() => setSelecao(null)} />
          )}
        </aside>
      )}

      {/* ===================== CONVERSA ===================== */}
      <section className="wa-conv">
        {aviso && (
          <div className={aviso.tom === 'erro' ? 'aviso-inline erro' : 'aviso-inline'} role="status">
            {aviso.texto}
            <button type="button" onClick={() => setAviso(null)} aria-label="Fechar aviso">×</button>
          </div>
        )}
        {!current.id && WA_REAL && inbox.live.isLoading && contacts.length === 0 ? (
          <IniciandoWhatsApp />
        ) : !temConversa ? (
          <div className="wa-conv-vazia">
            <IcWa />
            <div className="t">{abaVazia ? 'Nenhuma conversa nesta aba' : 'Selecione uma conversa'}</div>
            <div className="d">{abaVazia ? 'Escolha outra aba ou inicie um novo atendimento.' : 'Escolha uma conversa na lista ou inicie um novo atendimento.'}</div>
            <BotaoPrimario onClick={() => setNovaConversa(true)}>Nova conversa</BotaoPrimario>
          </div>
        ) : (
          <>
            <div className="wa-ctopo">
              <button type="button" className="ib2 wa-ftopo-solto" style={{ display: 'none' }} aria-hidden />
              <button type="button" className="ib2 wa-cel-volta" title="Voltar para a lista" aria-label="Voltar para a lista de conversas" onClick={() => setCelPainel('lista')}><IcVoltar /></button>
              <span className="av2 conv2-av">{initials(nomeExibicao(current))}<FotoCliente atualizar nome={nomeExibicao(current)} id={current.contatoId ?? current.id} tam={32} /></span>
              <div className="idw">
                <div className="nm">{nomeExibicao(current)}</div>
                <div className="sb num">
                  <span className="tel">{current.phone ? numeroMascarado(current.phone) : 'sem número'}</span>
                  <SituacaoChipTopo lead={current} demo={demo} />
                  {inbox.canalSel
                    ? <span className={'wa-hchip' + (canalEhCloud ? ' of' : '')} title={`Respondendo por ${inbox.canalSel.alias}${inbox.canalSel.numero ? ' · ' + numeroMascarado(inbox.canalSel.numero) : ''} · ${canalEhCloud ? 'oficial (API do WhatsApp/Meta)' : 'número conectado por QR Code'}${presoNoSel ? `\n\nAtendimento preso neste número: mensagem do cliente em outro número não traz a conversa de volta. Para soltar, responda por outro número aqui pelo painel.` : ''}`}>{canalEhCloud && <IcOk />}{inbox.canalSel.alias}{presoNoSel && <span className="preso" aria-label="Atendimento preso neste número"><IcPin /></span>}</span>
                    : current.chip && (() => { const t = transporteDe(current.canalId); return <span className={'wa-hchip' + (t === 'cloud_api' ? ' of' : '')} title={tituloCanal(current.chip, t)}>{t === 'cloud_api' && <IcOk />}{current.chip}</span>; })()}
                  {WA_REAL && canalEhCloud && janelaQ.data && (
                    <span className={'janela' + (janelaQ.data.aberta ? '' : ' fechada')} title={janelaQ.data.aberta ? 'Dentro das 24 horas: dá para responder com texto livre por este número.' : 'Passaram 24 horas desde a última mensagem do cliente PARA ESTE número. Só um modelo aprovado pela Meta pode sair daqui.'}>
                      {rotuloJanela(janelaQ.data)}
                    </span>
                  )}
                  <span className="wa-hchip" title="Atendente responsável">{current.respId ? nomePorId(current.respId) ?? 'Atendente' : 'Não atribuído'}</span>
                </div>
                {/* 3ª linha (dono 30/10: "não pode ficar cortado assim"): avisos da Central, Ligar,
                    repasse e etiquetas, sempre INTEIROS — só ocupa espaço quando há algum */}
                <div className="sb sb-selos">
                  {/* Radar: o mesmo selo do card com o tempo ("Último aviso · sem resposta há 5 h"); logo
                      depois da resposta que encerra o aviso, "Próximo aguardando" por 10 s */}
                  <RadarSeloCabecalho r={radarPorConv.get(current.id)} diaUtil={diaUtilRadar} />
                  <RadarProximo seq={radarSeq} diaUtil={diaUtilRadar} aoAbrir={abrirProximoRadar} />
                  {(() => {
                    const lg = radarPorConv.get(current.id)?.ligar;
                    if (!lg) return null;
                    return (
                      <button type="button" className="wa-hchip ligar" disabled={concluirLigacao.isPending}
                        title={radarDicaLigar(lg, diaUtilRadar)}
                        onClick={() => concluirLigacao.mutate(current.id, { onSuccess: () => aoAvisar({ tom: 'ok', texto: rtTxt('extra.central.ok_ligacao', {}, 'Ligação registrada na conversa.') }), onError: (e) => aoAvisar({ tom: 'erro', texto: textoErroLigacao(e) }) })}>
                        <IcLigar tamanho={10} />{rtTit('selo.ligar', {}, 'Ligar')} · {rt('central.botao.ja_liguei').botao_primario ?? 'Já liguei'}
                      </button>
                    );
                  })()}
                  {(() => {
                    const rp: VacuoRepasse | undefined = repassePorConv.get(current.id);
                    if (!rp) return null;
                    const eraDe = rtTit('extra.selo.era_de', { de: rp.deNome }, 'Era de ' + rp.deNome);
                    const dica = rt('extra.selo.era_de', { de: rp.deNome, para: rp.paraNome }).texto ?? '';
                    if (rp.desfecho === 'fechado') {
                      const fechou = rtTit('extra.painel.desfecho_fechou', { para: rp.paraNome }, rp.paraNome + ' fechou');
                      return <span className="wa-hchip repasse ok" title={[dica, fechou + '.'].filter(Boolean).join('\n')}><IcEmDia tamanho={10} />{fechou} · {eraDe}</span>;
                    }
                    return <span className="wa-hchip repasse" title={dica}><IcEraDe tamanho={10} />{eraDe}</span>;
                  })()}
                  {current.tags.slice(0, 3).map((t) => <EtiquetaChip key={t} nome={t} cor={corDaEtiqueta(t, etiquetasQ.data)} title={'Etiqueta: ' + t} />)}
                  {current.tags.length > 3 && <EtiquetaChip mais nome={'+' + (current.tags.length - 3)} title={current.tags.slice(3).join(' · ')} />}
                </div>
              </div>
              <div className="dir">
                <EtapaTopoSel lead={current} demo={demo} aoAvisar={aoAvisar} />
                {/* dono 27/11 ("quando essas coisas estão abertas a barra fica toda travada… tudo enquadrado, alinhado"):
                    cada ação tem ícone + rótulo. Com a coluna da conversa apertada (painel de dados e barra lateral
                    abertos) o rótulo some e fica o ícone com a dica; mais apertada ainda, Transferir/Arquivar/Abrir na
                    fila ficam só no menu ⋮ (que sempre os tem). Regras em whatsappPro.css ("cabeçalho ENQUADRADO"). */}
                {inbox.donoEfetivo
                  ? <BotaoMini className="wa-acao wa-transferir" title="Transferir atendimento" aria-label="Transferir atendimento" onClick={() => setTransferirAberto(true)}><IcTransferir /><span className="rot">Transferir</span></BotaoMini>
                  : <BotaoSec mini className="wa-acao wa-assumir" title="Assumir atendimento" disabled={inbox.atribuindo} onClick={inbox.assumir}>Assumir</BotaoSec>}
                <BotaoMini className="wa-acao wa-arquivar" title={current.arquivada ? 'Desarquivar conversa' : 'Arquivar conversa'} aria-label={current.arquivada ? 'Desarquivar conversa' : 'Arquivar conversa'} onClick={() => inbox.arquivar(!current.arquivada)}><IcArquivo /><span className="rot">{current.arquivada ? 'Desarquivar' : 'Arquivar'}</span></BotaoMini>
                {/* dono 12/11: "pode remover o IA ligada, eu preciso de um botão de abrir na fila, que vai abrir na ficha
                    do cliente" — o ligar/desligar a IA foi para o menu ⋮ */}
                {acessoFila === true && current.contatoId && (
                  <BotaoMini className="wa-acao wa-ver-planilha" title="Ver o cliente na Planilha de clientes" aria-label="Ver na planilha"
                    onClick={() => nav('/fila-iris?cliente=' + encodeURIComponent(current.contatoId!))}><IcFila /><span className="rot">Ver na planilha</span></BotaoMini>
                )}
                {!ctxAberto && <BotaoMini className="wa-dados-desk wa-acao wa-dados" title="Abrir painel de dados do contato" aria-label="Abrir painel de dados do contato" onClick={() => setCtxAberto(true)}><IcPainelDados /><span className="rot">Dados</span></BotaoMini>}
                <button type="button" className="ib2 wa-cel-so" title="Dados do contato" aria-label="Abrir os dados do contato" onClick={abrirFichaCel}><IcInfo /></button>
                <button type="button" className={'ib2' + (foco ? ' on' : '')} title="Modo de foco (Esc para sair)" onClick={() => setFoco((f) => !f)}><IcFoco /></button>
                <button type="button" className="ib2" title="Ações" aria-label="Ações da conversa" onClick={(e) => abrirPop('acoes', e)}><IcDots /></button>
              </div>
            </div>
            {buscaConv && <BuscaNaConversa msgs={msgsFio} aoIr={irParaMensagem} aoFechar={() => setBuscaConv(false)} />}

            {/* PEÇA 1 — BARRA DE ESTADO DA IA: faixa fixa sob o cabeçalho, visível sempre que há
                sessão de IA. Superfície SÓLIDA de propósito (faixa de estado, não overlay → sem
                glass; lite-safe por construção). Cor SÓ no semântico do estado.
                "Assumir" grava o responsável mas NÃO para o bot sozinho (ele só para quando o
                atendente manda mensagem ou desliga a IA no menu ⋮ da conversa). */}
            {/* (21/12, dono) ASSUMIR CLIENTE — "esse botão fica bem visto": a Allana para de vez; só volta se alguém devolver */}
            {WA_REAL && !!current.id && assumido && (
              assumido.assumido ? (
                <div className="wa-assumido sim" role="status">
                  <span className="dot" aria-hidden />
                  <b>Cliente com {assumido.por_nome || 'a equipe'}</b>
                  <span className="det">{assumido.em ? 'desde ' + new Date(assumido.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' · ' : ''}a Allana não manda mensagem</span>
                  <span className="acts"><BotaoMini disabled={assumirMut.isPending} onClick={() => void assumirCliente(true)}>Devolver para a Allana</BotaoMini></span>
                </div>
              ) : (
                <div className="wa-assumido" role="status">
                  <span className="det">{assumido.allana === 'ativa' ? 'A Allana está atendendo este cliente.' : 'A Allana pode entrar nesta conversa.'}</span>
                  <span className="acts"><BotaoPrimario mini disabled={assumirMut.isPending} title="A Allana para de vez: não responde, não retoma, não manda lembrete nem recado" onClick={() => void assumirCliente()}>{assumirMut.isPending ? 'Assumindo…' : 'Assumir cliente'}</BotaoPrimario></span>
                </div>
              )
            )}
            {iaBarSinal && (
              <div className={'wa-iabar ' + iaBarSinal.cls} role="status">
                <span className="glifo" aria-hidden><IcBot /></span>
                <span className="dot" aria-hidden />
                <b className="est">{iaBarSinal.rotulo}</b>
                {iaBar?.etapa && <span className="etp" title={'Etapa atual do fluxo da IA: ' + iaBar.etapa}>· {etapaIaLabel(iaBar.etapa)}</span>}
                {iaBarMotivo && <span className="mot" title="Por que a IA pediu um humano">· {iaBarMotivo}</span>}
                {/* dono 29/10: "Pausar IA" e "Recomeçar atendimento" saíram da faixa (ela só mostra o estado).
                    Desligar/ligar a IA e recomeçar ficam no menu ⋮ (o "IA ligada" saiu do cabeçalho em 12/11). */}
                {/* 21/12: o "Assumir" daqui saiu — o "Assumir cliente" da faixa de cima é o que para a Allana */}
              </div>
            )}

            {/* OPT-OUT inviolável — precedente Contatos */}
            {optout && (
              <div className="wa-banner bloq" role="alert">
                <b>Não incomodar ativo.</b> Nenhuma mensagem (bot, régua ou agendamento) é enviada a este contato.
              </div>
            )}
            {/* higiene 1 — dono */}
            {WA_REAL && !!current.id && inbox.higiene.dono !== 'livre' && (
              <div className={'wa-banner' + (inbox.higiene.dono === 'bloqueia' ? ' bloq' : '')} title={'Esta conversa ainda não tem responsável. Assuma o atendimento para responder e evitar perda de lead.' + (inbox.higiene.dono === 'bloqueia' ? '' : ' Em breve isto será obrigatório.')}>
                <span><b>Sem responsável</b>{inbox.higiene.dono === 'bloqueia' ? ' — obrigatório para responder' : ''}</span>
                <span className="acts"><BotaoMini disabled={inbox.atribuindo} onClick={inbox.assumir}>Assumir</BotaoMini></span>
              </div>
            )}
            {/* higiene 2 — nome */}
            {WA_REAL && !!current.id && inbox.higiene.dono === 'livre' && inbox.decNome.acao !== 'livre' && (
              <div className={'wa-banner' + (inbox.decNome.acao === 'bloqueia' ? ' bloq' : '')}>
                <span>
                  <b>{inbox.decNome.acao === 'bloqueia' ? 'Nome obrigatório' : 'Cadastro incompleto'}</b>
                  {inbox.decNome.analise?.motivo === 'comercio' ? ' · parece comércio' : ''}
                  {inbox.decNome.podeAdiar && inbox.decNome.adiamentosRestantes < 2 ? (inbox.decNome.adiamentosRestantes === 1 ? ' · resta 1 adiamento' : ` · restam ${inbox.decNome.adiamentosRestantes} adiamentos`) : ''}
                </span>
                <span className="acts">
                  <BotaoMini onClick={iniciarEdicao}>Editar nome</BotaoMini>
                  {inbox.decNome.podeAdiar && <BotaoMini disabled={inbox.adiando} onClick={inbox.adiarNome}>Lembrar depois</BotaoMini>}
                  {inbox.decNome.acao === 'bloqueia' && <BotaoMini disabled={inbox.adiando} title="Libera por 24h e fica registrado" onClick={inbox.nomeNaoInformado}>Cliente ainda não informou</BotaoMini>}
                </span>
              </div>
            )}

            {current && cofre.trancada(current.id) && cofre.aberta(current.id) && (
              <div className="cofre-aberta" role="status">Conversa do cofre aberta nesta aba até {new Date(cofre.ateQuando(current.id) ?? Date.now()).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.<button type="button" onClick={() => cofre.fechar(current.id)}>Fechar agora</button></div>
            )}
            <div className="wa-msgs" ref={msgsRef}>
              {ocultasFio > 0 && !(current && noCofre(current.id)) && (
                <button type="button" className="wa-vermais" onClick={verAnteriores}>Ver {Math.min(PASSO_FIO, ocultasFio)} mensagens anteriores</button>
              )}
              {current && noCofre(current.id) ? (
                <CofrePortao aoAbrir={(senha) => cofre.abrir(current.id, senha)}
                  aoTirar={async (senha) => { const r = await cofre.tirar(current.id, senha); if (r === 'ok') aoAvisar({ tom: 'ok', texto: 'Conversa tirada do cofre.' }); return r; }} />
              ) : itensFio.map((item, i) =>
                item.tipo === 'handoff' ? (
                  /* PEÇA 3 — o alerta é perceptível sem gritar: hairline + glifo + bolinha âmbar
                     (a única cor) + tinta levíssima, no ponto do handoff */
                  <div className="wa-handoff" key={item.chave} role="alert">
                    <span className="glifo" aria-hidden><IcBot /></span>
                    <span className="tt">
                      <span className="dot" aria-hidden />
                      <span className="tx">
                        <b>A IA pediu um humano</b>
                        {handoffMotivo && <> — {handoffMotivo}</>}
                        {handoffHora && <span className="hh num"> · {handoffHora}</span>}
                      </span>
                    </span>
                  </div>
                ) : item.tipo === 'pausa' ? (
                  <div className="wa-pausa-ia" key={item.chave}>
                    <span className="tt">
                      <span className="glifo" aria-hidden><IcBot /></span>
                      <span className="tx">
                        <b>{item.pausa.nome}</b> {item.pausa.acao === 'pausou'
                          ? (item.pausa.origem === 'trava_envio' ? 'pausou a Iris para responder' : 'pausou a Iris')
                          : 'religou a Iris'}
                        <span className="hh num"> · {horaSP(item.pausa.em)}</span>
                      </span>
                    </span>
                  </div>
                ) : item.tipo === 'sep' ? (
                  <div className="dia" key={'sep-' + i}>{item.label}</div>
                ) : (
                  <Bolha
                    key={item.msg.id ?? item.msg.cid ?? 'i' + i}
                    m={item.msg} demo={demo} nomeCliente={nomeExibicao(current)}
                    retryId={inbox.retryId} removendoId={inbox.removendoId} semDestino={inbox.semDestino} optout={optout}
                    {...acoesBolha}
                    aoReagir={inbox.semDestino ? undefined : acoesBolha.aoReagir}
                  />
                ),
              )}
            </div>

            <div className="wa-composer">
              {/* avisos do composer (cascata v1 + opt-out) */}
              {optout && (
                <div className="wa-aviso bloq" title={optoutTexto}><b>Não incomodar</b> — este contato pediu para não receber mensagens</div>
              )}
              {inbox.canalRestrito && !inbox.canalIndisponivel && inbox.canalSel && (
                <div className="wa-aviso bloq" title={`O número ${inbox.canalSel.alias} está com restrição no WhatsApp e está indisponível para envio. Selecione outro canal em "Responder por" para responder.`}>
                  <b>{inbox.canalSel.alias}</b> com restrição no WhatsApp — selecione outro canal
                </div>
              )}
              {!inbox.canalRestrito && WA_REAL && inbox.canalSel && inbox.canalSel.status === 'conectado' && (inbox.canalSel.entregaStatus === 'restrito' || inbox.canalSel.entregaStatus === 'instavel' || inbox.envioSaude !== 'ok') && (
                <div className="wa-aviso info" title={
                  inbox.canalSel.entregaStatus === 'restrito'
                    ? `Este canal (${inbox.canalSel.alias}) está conectado, mas falhou na entrega de mensagens recentes. Prefira outro canal em "Responder por" e evite reconectar repetidamente.`
                    : inbox.envioSaude === 'indisponivel'
                      ? `O envio por ${inbox.canalSel.alias} não está saindo agora. Você pode responder por outro número — o envio por outro número muda o remetente para o cliente.`
                      : `O envio pelo canal ${inbox.canalSel.alias} está instável agora (algumas mensagens estão falhando). Se falhar, selecione outro canal em "Responder por".`
                }>
                  {inbox.canalSel.entregaStatus === 'restrito' ? <><b>{inbox.canalSel.alias}</b> falhou na entrega recente</>
                    : inbox.envioSaude === 'indisponivel' ? <><b>{inbox.canalSel.alias}</b> recebe, mas não envia agora</>
                    : <>Envio instável por <b>{inbox.canalSel.alias}</b></>}
                </div>
              )}
              {!!current.numeroOculto && (
                <div className="wa-aviso info" title="O WhatsApp escondeu o telefone deste cliente. As mensagens chegam normalmente; para ligar, peça o número a ele.">
                  Número escondido pelo WhatsApp: pode responder normalmente
                  <button type="button" className="lnk" onClick={() => setVincAberto(true)}>Informar número</button>
                </div>
              )}
              {inbox.semDestino && (
                <div className="wa-aviso bloq" title="Esta conversa foi recebida por uma identidade protegida do WhatsApp e ainda não possui um número confirmado para resposta. O histórico permanece.">
                  Identidade protegida — sem número para resposta
                  <button type="button" className="lnk" onClick={() => setVincAberto(true)}>Vincular número</button>
                </div>
              )}

              {/* agendadas na conversa */}
              {(agendadasQ.data ?? []).filter((a) => ['agendada', 'processando', 'falhou', 'bloqueada'].includes(a.status)).map((a) => (
                <div className="ag-mini num" key={a.id}>
                  <IcClock />
                  <b>{a.status === 'agendada' ? 'Agendada' : a.status === 'processando' ? 'Enviando…' : a.status === 'bloqueada' ? 'Bloqueada' : 'Falhou'}</b>
                  para {new Date(a.executarEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}
                  · {({ texto: 'Texto', imagem: 'Imagem', audio: 'Áudio', video: 'Vídeo', documento: 'Documento' } as Record<string, string>)[a.tipo] ?? a.tipo}
                  {a.nomeArquivo ? ` · ${a.nomeArquivo}` : ''}{a.nomeCanal ? ` · via ${a.nomeCanal}` : ''}{a.criadoPor && nomePorId(a.criadoPor) ? ` · por ${nomePorId(a.criadoPor)}` : ''}
                  {(a.ultimoErro || a.motivoBloqueio) && <span className="err">{a.ultimoErro ?? a.motivoBloqueio}</span>}
                  {a.status === 'agendada' && (
                    <>
                      <button type="button" className="lnk" onClick={() => { setAgEditId(a.id); setAgendarAberto(true); }}>Editar</button>
                      <button type="button" className="lnk" onClick={() => setCancelarAgId(a.id)}>
                        Cancelar
                      </button>
                    </>
                  )}
                </div>
              ))}

              {inbox.replyTo && !notaAtiva && (
                <div className="reply-box">
                  <div>
                    <div className="rem">Respondendo a {inbox.replyTo.remetente}</div>
                    <div className="tt">{inbox.replyTo.texto || (inbox.replyTo.tipo === 'audio' ? 'Mensagem de voz' : inbox.replyTo.tipo === 'imagem' ? 'Imagem' : inbox.replyTo.tipo === 'video' ? 'Vídeo' : 'Documento')}</div>
                  </div>
                  <button type="button" className="x" aria-label="Cancelar resposta" onClick={() => inbox.setReplyTo(null)}>×</button>
                </div>
              )}

              {!inbox.iaTrava && (<>
              {/* NOTA INTERNA (migration 99): Mensagem vai para o cliente; Nota interna fica só para a equipe */}
              {notasLigadas && !!current.id && (
                <div className="wa-modo">
                  <Segmentado<'mensagem' | 'nota'>
                    rotulo="O que escrever" valor={notaAtiva ? 'nota' : 'mensagem'} aoMudar={trocarModo}
                    opcoes={[{ valor: 'mensagem', rotulo: 'Mensagem' }, { valor: 'nota', rotulo: 'Nota interna' }]}
                  />
                </div>
              )}
              {listaMencaoAberta && (() => {
                const idx = Math.min(mencaoIdx, sugestoesMencao.length - 1);
                return (
                  <div className="wa-mencoes" id="wa-mencoes" role="listbox" aria-label="Marcar alguém da equipe">
                    <div className="wa-mencoes-t">Marcar alguém da equipe</div>
                    {sugestoesMencao.map((p, i) => (
                      <button
                        key={p.id} type="button" role="option" aria-selected={i === idx} className={'wa-mencao' + (i === idx ? ' on' : '')}
                        onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setMencaoIdx(i)} onClick={() => escolherMencao(p)}
                      >
                        <span className="wa-mencao-av" aria-hidden>{initials(p.nome)}</span><span className="nm">{p.nome}</span>
                      </button>
                    ))}
                  </div>
                );
              })()}

              {sugestaoDe && !notaAtiva && draft === sugestaoDe.texto && (
                <div className="sug-aviso" role="status">
                  <span>Rascunho escrito pela IA: confira antes de enviar.</span>
                  <button type="button" className="lnk" onClick={() => { setDraft(sugestaoDe.antes); setSugestaoDe(null); textareaRef.current?.focus(); }}>Desfazer</button>
                </div>
              )}
              </>)}
              {inbox.iaTrava ? (
                /* trava do envio (dono, 12/11): com a Iris atendendo, o atendente não interrompe sem pausar.
                   O botão pausa a Iris nesta conversa e destrava a caixa; quem pausou fica registrado. */
                (() => {
                  // 28/11 (dono): a trava diz QUEM atende — o Henrique (remarketing), a Helena (pós-venda), a Iris ou a IA
                  const ag = current.iaAgente === 'henrique' ? { quem: 'o Henrique', Quem: 'O Henrique', dele: 'dele', ele: 'Ele' }
                    : current.iaAgente === 'helena' ? { quem: 'a Helena', Quem: 'A Helena', dele: 'dela', ele: 'Ela' }
                    : inbox.iaTravaIris ? { quem: 'a Iris', Quem: 'A Iris', dele: 'dela', ele: 'Ela' } : { quem: 'a IA', Quem: 'A IA', dele: 'dela', ele: 'Ela' };
                  return (
                <div className="wa-trava-ia" role="region" aria-label={`${ag.Quem} está atendendo`}>
                  <span className="glifo" aria-hidden><IcBot /></span>
                  <span className="dot" aria-hidden />
                  <div className="tx">
                    <b>{ag.Quem} está atendendo este cliente</b>
                    <span>{iaAguardaVivo ? `${ag.ele} pediu um atendente. ` : ''}Para escrever, pause o atendimento {ag.dele}. Fica registrado que você pausou.</span>
                  </div>
                  <button type="button" className="bt" disabled={inbox.pausandoIa} onClick={() => { void inbox.pausarIaParaResponder(); }}>
                    {inbox.pausandoIa ? 'Pausando…' : `Pausar ${ag.quem} e responder`}
                  </button>
                </div>
                  );
                })()
              ) : (
              <div className={'cmsg' + (notaAtiva ? ' cmsg-nota' : '') + (celFerr ? ' cel-ferr' : '')}>
                <button type="button" className={'wa-cel-mais' + (celFerr ? ' on' : '')} aria-label={celFerr ? 'Fechar as opções' : 'Mais opções: mídia, scripts, agendar, nota'}
                  aria-expanded={celFerr} onClick={() => setCelFerr((v) => !v)}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
                </button>
                <textarea
                  key={notaAtiva ? 'nota' : 'mensagem'} data-modo={notaAtiva ? 'nota' : 'mensagem'}
                  ref={textareaRef} rows={1}
                  {...(notaAtiva ? { value: draftNota } : { defaultValue: draftRef.current })}
                  placeholder={notaAtiva ? 'Nota só para a equipe. Use @ para marcar alguém.' : placeholder}
                  disabled={notaAtiva ? false : composerBloqueado}
                  maxLength={notaAtiva ? NOTA_MAX : undefined}
                  aria-label={notaAtiva ? 'Nota interna para a equipe' : undefined}
                  aria-autocomplete={notaAtiva ? 'list' : undefined}
                  aria-controls={listaMencaoAberta ? 'wa-mencoes' : undefined}
                  onChange={(e) => {
                    if (notaAtiva) { setDraftNota(e.target.value); atualizarMencao(e.target); } else digitou(e.target.value);
                    e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px';
                  }}
                  onSelect={notaAtiva ? (e) => atualizarMencao(e.currentTarget) : undefined}
                  onBlur={notaAtiva ? () => setMencaoAtiva(null) : undefined}
                  onKeyDown={(e) => {
                    if (notaAtiva) {
                      if (listaMencaoAberta) {
                        const n = sugestoesMencao.length;
                        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                          e.preventDefault();
                          setMencaoIdx((i) => (Math.min(i, n - 1) + (e.key === 'ArrowDown' ? 1 : -1) + n) % n);
                          return;
                        }
                        if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                          e.preventDefault(); escolherMencao(sugestoesMencao[Math.min(mencaoIdx, n - 1)]); return;
                        }
                        // Esc fecha só a lista (não sai do modo de foco da página)
                        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMencaoAtiva(null); return; }
                      }
                      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); salvarNota(); }
                      return;
                    }
                    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); return; }
                    // "/" com a mensagem vazia abre o painel de scripts (a via mais rápida do teclado)
                    if (e.key === '/' && draftRef.current === '' && scripts.length > 0 && !composerBloqueado) { e.preventDefault(); abrirScripts('barra'); }
                  }}
                />
                {notaAtiva ? (
                  <div className="tools nota-tools">
                    <span className="nota-dica"><IcNota />Só a equipe vê. O cliente não recebe.</span>
                  </div>
                ) : (
                <div className="tools">
                  <button type="button" className="tool" title="Enviar imagem" disabled={midiaDisabled} onClick={() => setImgModal(true)}><IcImg /></button>
                  <button type="button" className="tool" title="Enviar vídeo" disabled={midiaDisabled} onClick={() => setVideoModal(true)}><IcVideo /></button>
                  <AudioRecorderV2 disabled={midiaDisabled} onEnviar={inbox.enviarAudio} />
                  {/* Scripts encaixado aqui, no lugar do antigo "Arquivo": um botão abre o painel glass
                      (busca + favoritos + categorias). Clique reusa setScriptSeq → ScriptSequenceModal. */}
                  {scripts.length > 0 && (
                    <button
                      ref={scrBtnRef} type="button" className={'wa-scr-btn' + (scrPop ? ' on' : '')}
                      disabled={composerBloqueado} aria-haspopup="dialog" aria-expanded={!!scrPop}
                      title="Scripts — busca, favoritos e categorias (atalho: / com a mensagem vazia)"
                      onClick={() => abrirScripts('botao')}
                    >
                      <IcRaio /><span>Scripts</span><span className="ct">{scripts.length}</span>
                    </button>
                  )}
                  {sugerirLigado && iaDisp.data?.configurada && !notaAtiva && (
                    <button type="button" className={'tool wa-sug-btn' + (sugerir.isPending ? ' girando' : '')} disabled={composerBloqueado || sugerir.isPending}
                      aria-label={sugerir.isPending ? 'A IA está escrevendo a sugestão' : 'Sugerir resposta com IA'}
                      title="Sugerir resposta: a IA escreve um rascunho lendo a conversa e os scripts da empresa. Nada é enviado sozinho: confira e envie."
                      onClick={async () => {
                        const antes = draftRef.current;
                        try {
                          const texto = await sugerir.mutateAsync({ conversaId: current.id });
                          setDraft(texto); setSugestaoDe({ texto, antes });
                          requestAnimationFrame(() => { const t = textareaRef.current; if (t) { t.focus(); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 220) + 'px'; } });
                        } catch (e) { aoAvisar({ tom: 'erro', texto: (e as Error)?.message || 'A IA não conseguiu sugerir agora. Tente de novo.' }); }
                      }}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.4 2.4M15.3 15.3l2.4 2.4M6.3 17.7l2.4-2.4M15.3 8.7l2.4-2.4" /></svg>
                    </button>
                  )}
                  <button type="button" className="tool" title="Enviar documento" disabled={midiaDisabled} onClick={() => setDocModal(true)}><IcDoc /></button>
                  <button type="button" className="tool" title="Compartilhar contato" disabled={midiaDisabled} onClick={() => setCtModal(true)}><IcContato /></button>
                  <button type="button" className="tool" title="Agendar mensagem" disabled={agendarDisabled} onClick={() => { setAgEditId(null); setAgendarAberto(true); }}><IcClock /></button>
                </div>
                )}
                {/* Responder por (dono 29/10): compacto, no vão ao lado do relógio. Mostra o número atual;
                    trocar abre a lista e pede confirmação (o cliente passa a receber de outro celular). */}
                {!notaAtiva && (() => {
                  const sel = demo ? null : inbox.canalSel;
                  const nome = demo ? inbox.replyChip : inbox.realCanais.length === 0 ? 'Nenhum número conectado' : sel?.alias ?? 'Escolher número';
                  const cloud = sel?.transporte === 'cloud_api';
                  return (
                    <button
                      type="button" className={'wa-resp-sel' + (pop?.kind === 'resp' ? ' on' : '') + (sel && sel.status !== 'conectado' ? ' off' : '')}
                      aria-haspopup="menu" aria-expanded={pop?.kind === 'resp'}
                      title={sel ? tituloCanal(sel.alias, sel.transporte ?? null) + (sel.numero ? ' · ' + mascararNumero(sel.numero) : '') : 'Responder por: ' + nome}
                      onClick={(e) => abrirPop('resp', e)}
                    >
                      <span className="rs-tx"><span className="rs-rot">Responder por</span><span className="rs-nm">{nome}</span></span>
                      {sel && <span className={'oftag' + (cloud ? '' : ' qr')}>{cloud ? '✓ Oficial' : 'QR'}</span>}
                      <svg className="rs-seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 15l6-6 6 6" /></svg>
                    </button>
                  );
                })()}
                {notaAtiva ? (
                  <button
                    type="button" className={'env-b env-nota' + (draftNota.trim() ? ' pronto' : '')} title="Salvar a nota (Enter). Shift+Enter quebra a linha."
                    aria-label="Salvar nota interna" disabled={!draftNota.trim() || criarNota.isPending} onClick={salvarNota}
                  >
                    {criarNota.isPending ? 'Salvando…' : 'Salvar nota'}
                  </button>
                ) : (
                  <button type="button" className={'env-b' + (draft.trim() ? ' pronto' : '')} title="Enviar" aria-label="Enviar mensagem" disabled={sendDisabled} onClick={enviar}><IcSend /></button>
                )}
              </div>
              )}
            </div>
          </>
        )}
      </section>

      {/* ===================== CONTEXTO =====================
          O reabrir "Dados" agora é um botão irmão na fileira de ações do cabeçalho
          (.wa-ctopo .dir, condicionado a !ctxAberto) — não flutua mais solto sobre o header. */}
      {temConversa && (
        <aside className={'wa-ctx' + (ctxAberto ? '' : ' recolhido')} aria-hidden={!ctxAberto} {...(!ctxAberto ? ({ inert: '' } as Record<string, string>) : {})}>
         <div className="wa-ctx-inner">
          {midiasAba && !noCofre(current.id) ? (
            <MidiasPainel midias={midias} demo={demo} aba={midiasAba} aoTrocarAba={setMidiasAba} aoVoltar={() => setMidiasAba(null)}
              aoAbrirFoto={abrirFotoDoPainel} aoIrParaMensagem={irParaMensagem} />
          ) : (<>
          <div className="ctx-topo spot">
            <button type="button" className="ib2 wa-cel-volta ctx-volta" title="Voltar para a conversa" aria-label="Voltar para a conversa" onClick={() => setCelPainel('conversa')}><IcVoltar /></button>
            <div className="av2">{initials(nomeExibicao(current))}<FotoCliente atualizar nome={nomeExibicao(current)} id={current.contatoId ?? current.id} tam={44} /></div>
            <div className="n2">{nomeExibicao(current)}</div>
            <div className="t2 num">
              {current.phone ? numeroMascarado(current.phone) : 'sem número'}
              {current.phone && <button type="button" className="cp" title="Copiar telefone" onClick={copiarTelefone}><IcCopy /></button>}
            </div>
            <div className="bb">
              <BotaoMini className="wa-dados-desk" onClick={() => setCtxAberto(false)}>Recolher</BotaoMini>
              {editMode
                ? <BotaoPrimario mini disabled={salvandoEdicao} onClick={salvarEdicao}>{salvandoEdicao ? 'Salvando…' : 'Salvar'}</BotaoPrimario>
                : <BotaoPrimario mini onClick={iniciarEdicao}>Editar</BotaoPrimario>}
            </div>
            {editMode && <div style={{ marginTop: 6 }}><BotaoMini onClick={() => setEditMode(false)}>Cancelar</BotaoMini></div>}
          </div>

          {optout && (
            <div className="ctx-b spot">
              <div className="ctx-optout"><b>Não incomodar ativo.</b> Nenhuma mensagem (bot, régua ou agendamento) é enviada a este contato.</div>
            </div>
          )}

          {editMode && (
            <div className="ctx-b ctx-edit">
              <div className="campo"><label>Nome</label><input className="inp" value={editForm.nome} onChange={(e) => setEditForm((f) => ({ ...f, nome: e.target.value }))} /></div>
              <div className="campo"><label>E-mail</label><input className="inp" placeholder="email@exemplo.com" value={editForm.email} onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))} /></div>
              <div className="campo"><label>Responsável</label>
                <select className="inp" value={editForm.responsavelId} onChange={(e) => setEditForm((f) => ({ ...f, responsavelId: e.target.value }))}>
                  <option value="">Não atribuído</option>
                  {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
                </select>
              </div>
              <div className="campo"><label>Observações</label><textarea className="inp" rows={2} value={editForm.observacoes} onChange={(e) => setEditForm((f) => ({ ...f, observacoes: e.target.value }))} /></div>
            </div>
          )}

          {/* campos personalizados do cliente (26/11, migration 110): os de Configurações › Campos do cliente */}
          {temRecurso('campos') && <CamposDoCliente key={current.contatoId ?? current.id} contatoId={current.contatoId ?? null} />}
          {temRecurso('agenda') && <ProximasReunioes conversaId={current.id} cliente={nomeExibicao(current)} />}
          {!noCofre(current.id) && (<>
          <MidiasResumo midias={midias} demo={demo} aoAbrirAba={setMidiasAba} aoAbrirFoto={abrirFotoDoPainel}
            rodape={<DocumentosDaConversa conversaId={current.id} msgs={current.msgs} demo={demo} aoIrParaMensagem={irParaMensagem} />} />

          {/* IA com a chave da própria empresa (25/11): só na Reviza, com o recurso 'ia-propria' */}
          <ResumoAtendimento conversaId={current.id} msgs={current.msgs} demo={demo} />
          </>)}

          <div className="ctx-b spot">
            <div className="ctx-t">Status</div>
            <button type="button" className="ctx-status" onClick={(e) => abrirPop('status', e)}>
              <span className="dot" style={{ background: current.statusCor ?? 'var(--txt-3)' }} />
              {current.status || 'Definir status'}
            </button>
          </div>

          <KanbanCtx contatoId={current.contatoId ?? null} demo={demo} etapa={current.etapa} origem={current.origin} respNome={current.respId ? nomePorId(current.respId) : undefined} lead={current} aoAvisar={aoAvisar} senhaIdentificada={senhasIdent[current.id]} />

          <ChecklistDocsCtx contatoId={current.contatoId ?? null} demo={demo} />
          {/* Financeiro do cliente (26/11, migration 112): o que comprou e o que está em cobrança, e o "Novo lançamento" */}
          {temRecurso('financeiro') && <FinanceiroDoCliente key={'fin-' + (current.contatoId ?? current.id)} contatoId={current.contatoId ?? null} />}

          {cobrancasCtx.length > 0 && (
            <div className="ctx-b spot">
              <div className="ctx-t">Cobranças</div>
              {cobrancasCtx.map((cb) => (
                <div className="cx-l" key={cb.id}>
                  <span className="k num">
                    {cb.ciclosPagos}/{cb.ciclosTotais}
                    {cb.proximaCobranca ? ' · ' + cb.proximaCobranca.split('-').reverse().slice(0, 2).join('/') : ''}
                  </span>
                  {(() => {
                    const venc = /atras|venc/i.test(cb.status), pago = /quitad|conclu/i.test(cb.status);
                    return <span className={'st ' + (venc ? 's-er' : pago ? 's-ok' : 's-at')}><i />{venc ? 'Vencida' : pago ? 'Pago' : 'Pendente'}</span>;
                  })()}
                </div>
              ))}
            </div>
          )}

          <div className="ctx-b spot">
            <div className="ctx-t">Etiquetas</div>
            <div className="ctx-tags">
              {current.tags.map((t) => {
                const cor = corDaEtiqueta(t, etiquetasQ.data);
                return (
                  <span key={t} className="ctx-tag" style={{ background: cor + '22', color: cor, borderColor: cor + '55', ['--c']: cor } as React.CSSProperties}>
                    {t}
                    <button type="button" className="x" aria-label={'Remover etiqueta ' + t} onClick={() => alternarEtiqueta(t)}>×</button>
                  </span>
                );
              })}
              <button type="button" className="etq-add" aria-haspopup="dialog" aria-expanded={!!etqPop}
                onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setEtqPop((cur) => (cur ? null : r)); }}>
                ＋ {current.tags.length === 0 ? 'Adicionar etiqueta' : 'Etiqueta'}
              </button>
            </div>
          </div>

          <div className="ctx-b spot">
            <div className="ctx-t">Responsável</div>
            <div className="cx-l">
              <span className="k">{current.respId ? (current.respId === user?.id ? 'Você' : nomePorId(current.respId) ?? 'Atendente') : 'Sem responsável'}</span>
              <span className="v">
                {inbox.donoEfetivo
                  /* devolver: só o próprio dono — ou admin/gestor, e sempre com confirmação (um clique
                     solto aqui derrubava o responsável de outra pessoa em silêncio) */
                  ? ((inbox.donoEfetivo === user?.id || currentOrg.role !== 'atendente')
                    ? <button type="button" className="lk cx-lk" onClick={() => setDevolverConfirm(true)}>Devolver para a fila</button>
                    : null)
                  : <button type="button" className="lk cx-lk" onClick={inbox.assumir}>{inbox.atribuindo ? 'Assumindo…' : 'Assumir atendimento'}</button>}
              </span>
            </div>
          </div>

          {/* Tarefas da equipe (25/11): as abertas deste cliente e o "Criar tarefa" ligado a esta conversa */}
          {temRecurso('tarefas') && <TarefasDaConversa key={current.id} conversaId={current.id} contatoId={current.contatoId ?? null} clienteNome={nomeExibicao(current)} />}

          {((atividadesQ.data ?? []).length > 0 || (notasLigadas && notasDaEquipe.length > 0)) && (
            <div className="ctx-b spot">
              <div className="ctx-t">Atividade do atendimento</div>
              {/* notas internas da equipe nesta conversa (migration 99): quantas e um atalho para a última */}
              {notasLigadas && notasDaEquipe.length > 0 && (
                <div className="cx-l ativ-notas">
                  <span className="k"><IcNota />Notas da equipe</span>
                  <span className="v">
                    <button type="button" className="lk cx-lk" title="Mostrar a última nota interna na conversa"
                      onClick={() => { const ult = notasDaEquipe[notasDaEquipe.length - 1]; if (ult?.id) irParaMensagem(ult.id); }}>
                      <span className="num">{notasDaEquipe.length}</span> · ver a última
                    </button>
                  </span>
                </div>
              )}
              {(atividadesQ.data ?? []).length > 0 && (
              <ul className="ativ-tl">
                {(atividadesQ.data ?? []).map((a) => (
                  <li key={a.id}>
                    <b>{a.usuario ?? (a.motivo?.startsWith('Radar') ? 'Central de Avisos' : 'Alguém')}</b> {a.tipo === 'assumido' ? 'assumiu o atendimento' : a.tipo === 'transferido' ? 'transferiu o atendimento' : a.tipo === 'devolvido' ? 'devolveu para a fila' : a.tipo === 'fechado' ? 'fechou a conversa' : a.tipo}
                    {' · '}{new Date(a.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    {a.motivo && <div className="mot">Motivo: {a.motivo}</div>}
                  </li>
                ))}
              </ul>
              )}
            </div>
          )}

          {current.ultimoCanal?.alias && (
            <div className="ctx-b spot">
              <div className="ctx-t">Último canal utilizado</div>
              <div className="ctx-nota num">
                {current.ultimoCanal.alias}
                {current.ultimoCanal.numero ? ' · ' + mascararNumero(current.ultimoCanal.numero) : ''}
                {current.ultimoCanal.em ? ' · ' + new Date(current.ultimoCanal.em).toLocaleString('pt-BR') : ''}
              </div>
            </div>
          )}

          <div className="ctx-b spot">
            <div className="ctx-t">Nota interna</div>
            <div className="ctx-nota">{current.notes || 'Sem observações.'}</div>
          </div>
          <div className="ctx-b spot">
            <div className="ctx-t">Origem do lead</div>
            <div className="cx-l"><span className="k"><IcWa /></span><span className="v">{current.origin}</span></div>
            <div className="cx-l"><span className="k">Última interação</span><span className="v num">{current.lastInter || current.time}</span></div>
          </div>
          </>)}
         </div>
        </aside>
      )}

      {/* ===================== POPOVERS (portal) ===================== */}
      {pop && createPortal(
        <div className={'wa-pop' + (pop.kind === 'filtro' ? ' wa-filtro vidro-pro' : '')} style={pop.acima ? { left: pop.x, bottom: window.innerHeight - pop.y } : { left: pop.x, top: pop.y }} role={pop.kind === 'acoes' || pop.kind === 'lista' ? 'menu' : undefined}>
          {pop.kind === 'filtro' && (() => {
            const etqs = etiquetasQ.data ?? [];
            const termoEtq = buscaEtqFiltro.trim().toLowerCase();
            const etqsVis = termoEtq ? etqs.filter((e) => e.nome.toLowerCase().includes(termoEtq)) : etqs;
            const ck = <span className="ck" aria-hidden>✓</span>;
            return (
            <>
              <div className="fp-cab">
                <div className="fp-cab-t">
                  <span className="fp-tit">Filtros</span>
                  <span className="fp-sub"><b className="num">{visiveis.length}</b> {visiveis.length === 1 ? 'conversa' : 'conversas'}{filtrosAtivos && <> · <b className="num">{resumoFiltros.length}</b> {resumoFiltros.length === 1 ? 'filtro ativo' : 'filtros ativos'}</>}</span>
                </div>
                <button type="button" className="fp-x" aria-label="Fechar filtros" onClick={() => setPop(null)}>×</button>
              </div>
              <div className="fp-body">
                {/* 1. ETIQUETA (multi) — busca própria quando a lista é longa */}
                {etqs.length > 0 && (
                  <FiltroSecao
                    titulo="Etiqueta" ic={<IcEtq />} n={filtroEtiquetas.size} onLimpar={() => setFiltroEtiquetas(new Set())}
                    topo={etqs.length > 8 && (
                      <label className="fp-busca"><IcBusca /><input value={buscaEtqFiltro} onChange={(e) => setBuscaEtqFiltro(e.target.value)} placeholder="Buscar etiqueta…" spellCheck={false} autoComplete="off" /></label>
                    )}
                  >
                    {etqsVis.map((e) => (
                      <button key={e.nome} type="button" className={'fp-it' + (filtroEtiquetas.has(e.nome) ? ' sel' : '')} title={e.nome} onClick={() => alternarSet(setFiltroEtiquetas, e.nome)}>
                        <span className="dot" style={{ background: corDaEtiqueta(e.nome, etiquetasQ.data) ?? 'var(--txt-3)' }} /><span className="tt">{e.nome}</span>{filtroEtiquetas.has(e.nome) && ck}
                      </button>
                    ))}
                    {etqsVis.length === 0 && <span className="fp-nada">Nenhuma etiqueta com “{buscaEtqFiltro.trim()}”</span>}
                  </FiltroSecao>
                )}
                {/* 2. ATENDENTE (multi + Não atribuído) — só para quem vê a carteira de todos */}
                {vis.veTodos && (
                  <FiltroSecao titulo="Atendente" ic={<IcGente />} n={filtroAtendentes.size} onLimpar={() => setFiltroAtendentes(new Set())}>
                    <button type="button" className={'fp-it' + (filtroAtendentes.has('') ? ' sel' : '')} onClick={() => alternarSet(setFiltroAtendentes, '')}>
                      <span className="tt">Não atribuído</span>{filtroAtendentes.has('') && ck}
                    </button>
                    {usuarios.map((u) => (
                      <button key={u.id} type="button" className={'fp-it' + (filtroAtendentes.has(u.id) ? ' sel' : '')} title={u.nome} onClick={() => alternarSet(setFiltroAtendentes, u.id)}>
                        <span className="tt">{u.id === user?.id ? `${u.nome} (você)` : u.nome}</span>{filtroAtendentes.has(u.id) && ck}
                      </button>
                    ))}
                  </FiltroSecao>
                )}
                {/* 3. SITUAÇÃO (multi) — reusa situacaoDaConversa; substitui o antigo grupo "Status" (status_id) */}
                <FiltroSecao titulo="Situação" ic={<IcBandeira />} n={filtroSituacao.size} onLimpar={() => setFiltroSituacao(new Set())}>
                  {SITUACAO_OPCOES.map(([k, rot]) => (
                    <button key={k} type="button" className={'fp-it sit-' + k + (filtroSituacao.has(k) ? ' sel' : '')} onClick={() => alternarSet(setFiltroSituacao, k)}>
                      <span className="dot" /><span className="tt">{rot}</span>{filtroSituacao.has(k) && ck}
                    </button>
                  ))}
                </FiltroSecao>
                {/* 4. IA / BOT */}
                <FiltroSecao titulo="IA / bot" ic={<IcBot />} n={filtroIA.size} onLimpar={() => setFiltroIA(new Set())}>
                  {IA_OPCOES.map(([k, rot]) => (
                    <button key={k} type="button" className={'fp-it' + (filtroIA.has(k) ? ' sel' : '')} title={rot} onClick={() => alternarSet(setFiltroIA, k)}>
                      <span className="tt">{rot}</span>{filtroIA.has(k) && ck}
                    </button>
                  ))}
                </FiltroSecao>
                {/* 5. ETAPA DO KANBAN (multi) */}
                {etapasFiltro.length > 0 && (
                  <FiltroSecao titulo="Etapa do Kanban" ic={<IcColunas />} n={filtroEtapas.size} onLimpar={() => setFiltroEtapas(new Set())}>
                    {etapasFiltro.map((e) => (
                      <button key={e.nome} type="button" className={'fp-it' + (filtroEtapas.has(e.nome) ? ' sel' : '')} title={e.nome} onClick={() => alternarSet(setFiltroEtapas, e.nome)}>
                        <span className="dot" style={{ background: e.cor ?? 'var(--txt-3)' }} /><span className="tt">{e.nome}</span>{filtroEtapas.has(e.nome) && ck}
                      </button>
                    ))}
                  </FiltroSecao>
                )}
                {/* 6. CANAL / NÚMERO (multi) */}
                {inbox.realCanais.length > 0 && (
                  <FiltroSecao titulo="Número" ic={<IcFone />} n={filtroCanais.size} onLimpar={() => setFiltroCanais(new Set())}>
                    {inbox.realCanais.map((c) => (
                      <button key={c.id} type="button" className={'fp-it' + (filtroCanais.has(c.id) ? ' sel' : '')} title={tituloCanal(c.alias, c.transporte)} onClick={() => alternarSet(setFiltroCanais, c.id)}>
                        <span className="tt">{c.alias}</span><span className={'oftag' + (c.transporte === 'cloud_api' ? '' : ' qr')}>{c.transporte === 'cloud_api' ? '✓ Oficial' : 'QR'}</span>{filtroCanais.has(c.id) && ck}
                      </button>
                    ))}
                  </FiltroSecao>
                )}
                {/* 7. CONEXÃO */}
                <FiltroSecao titulo="Conexão" ic={<IcElo />} n={filtroTransporte.size} onLimpar={() => setFiltroTransporte(new Set())}>
                  <button type="button" className={'fp-it' + (filtroTransporte.has('cloud_api') ? ' sel' : '')} title="Canal oficial (API do WhatsApp/Meta)" onClick={() => alternarSet(setFiltroTransporte, 'cloud_api')}>
                    <span className="tt">Oficial (API)</span>{filtroTransporte.has('cloud_api') && ck}
                  </button>
                  <button type="button" className={'fp-it' + (filtroTransporte.has('evolution') ? ' sel' : '')} title="Números conectados por QR e canais já removidos" onClick={() => alternarSet(setFiltroTransporte, 'evolution')}>
                    <span className="tt">QR (não oficial)</span>{filtroTransporte.has('evolution') && ck}
                  </button>
                </FiltroSecao>
                {/* 8. NÃO LIDAS / ARQUIVADAS (toggles) */}
                <FiltroSecao titulo="Sinalização" ic={<IcSino />} n={(filtroNaoLidas ? 1 : 0) + (filtroArquivadas ? 1 : 0)} onLimpar={() => { setFiltroNaoLidas(false); setFiltroArquivadas(false); }}>
                  <button type="button" className={'fp-it' + (filtroNaoLidas ? ' sel' : '')} onClick={() => setFiltroNaoLidas((v) => !v)}>
                    <span className="tt">Só não lidas</span>{filtroNaoLidas && ck}
                  </button>
                  <button type="button" className={'fp-it' + (filtroArquivadas ? ' sel' : '')} onClick={() => setFiltroArquivadas((v) => !v)}>
                    <span className="tt">Só arquivadas</span>{filtroArquivadas && ck}
                  </button>
                </FiltroSecao>
                {/* 9. PERÍODO (última interação, single) — controle segmentado */}
                <FiltroSecao titulo="Última interação" ic={<IcClock />} n={filtroPeriodo ? 1 : 0} onLimpar={() => setFiltroPeriodo(null)} cols={3}>
                  {PERIODO_OPCOES.map(([k, rot]) => (
                    <button key={k} type="button" className={'fp-it' + (filtroPeriodo === k ? ' sel' : '')} onClick={() => setFiltroPeriodo((v) => (v === k ? null : k))}>
                      <span className="tt">{rot}</span>{filtroPeriodo === k && ck}
                    </button>
                  ))}
                </FiltroSecao>
              </div>
              <div className="fp-rod">
                <button type="button" className="fp-limpar" disabled={!filtrosAtivos} onClick={limparFiltros}>Limpar tudo</button>
                <button type="button" className="fp-ok" onClick={() => setPop(null)}>Ver {visiveis.length} {visiveis.length === 1 ? 'conversa' : 'conversas'}</button>
              </div>
            </>
            );
          })()}
          {pop.kind === 'acoes' && (
            <>
              <button type="button" className="it" onClick={() => { setPop(null); iniciarEdicao(); }}>Editar dados do cliente</button>
              {/* dono 27/11: com a coluna apertada, Transferir e Abrir na fila saem do cabeçalho — aqui ficam sempre */}
              {inbox.donoEfetivo && <button type="button" className="it" onClick={() => { setPop(null); setTransferirAberto(true); }}>Transferir atendimento</button>}
              {acessoFila === true && current.contatoId && (
                <button type="button" className="it" title="Ver o cliente na Planilha de clientes" onClick={() => { setPop(null); nav('/fila-iris?cliente=' + encodeURIComponent(current.contatoId!)); }}>Ver na planilha</button>
              )}
              {(current.unread ?? 0) > 0
                ? <button type="button" className="it" onClick={() => { setPop(null); inbox.marcarLida(true); }}>Marcar como lida</button>
                : <button type="button" className="it" onClick={() => { setPop(null); inbox.marcarLida(false); }}>Marcar como não lida</button>}
              {!posVenda && <button type="button" className="it" onClick={() => { setPop(null); void inbox.fixar(!current.fixada); }}>{current.fixada ? (fixarMinhaLigado ? 'Desafixar para todos' : 'Desafixar conversa') : (fixarMinhaLigado ? 'Fixar para todos' : 'Fixar conversa no topo')}</button>}
              {!posVenda && fixarMinhaLigado && !current.fixada && (
                <button type="button" className="it" onClick={() => { setPop(null); alternarFixarMinha(current.id, !minhasFixadas.has(current.id)); }}>{minhasFixadas.has(current.id) ? 'Desafixar só para mim' : 'Fixar só para mim'}</button>
              )}
              <button type="button" className="it" onClick={() => { setPop(null); inbox.arquivar(!current.arquivada); }}>{current.arquivada ? 'Desarquivar conversa' : 'Arquivar conversa'}</button>
              {current.phone && <button type="button" className="it" onClick={() => { setPop(null); copiarTelefone(); }}>Copiar telefone</button>}
              {current.id && (iaEstado?.existe || iaAtiva) && (
                <button type="button" className="it" disabled={iaToggle.isPending}
                  title={iaAtiva ? ('IA atendendo' + (iaEstado?.etapa ? ' (' + iaEstado.etapa + ')' : '') + ' — desliga e você assume') : (iaEstado?.aguardando_humano ? 'IA aguardando você assumir — reativa a IA' : 'Liga a IA nesta conversa')}
                  onClick={() => { setPop(null); void alternarIa(); }}>{iaAtiva ? 'Desligar a IA nesta conversa' : 'Ligar a IA nesta conversa'}</button>
              )}
              {temRecurso('automacoes') && (
                <button type="button" className="it" onClick={() => { setPop(null); setSeqAberta(true); }}>Aplicar uma sequência</button>
              )}
              {temRecurso('agenda') && (
                <button type="button" className="it" onClick={() => { setPop(null); nav(`/agenda?nova=1&conversa=${encodeURIComponent(current.id)}&cliente=${encodeURIComponent(nomeExibicao(current))}`); }}>Agendar reunião</button>
              )}
              {!noCofre(current.id) && <button type="button" className="it" onClick={() => { setPop(null); setBuscaConv(true); }}>Buscar na conversa</button>}
              <button type="button" className="it" onClick={() => { setPop(null); void copiarLink(); }}>Copiar link da conversa</button>
              {!noCofre(current.id) && <button type="button" className="it" onClick={() => { setPop(null); exportarConversa(); }}>Exportar conversa</button>}
              {cofre.ligado && !cofre.trancada(current.id) && (
                <button type="button" className="it" onClick={() => { setPop(null); void cofre.trancar(current.id).then(() => aoAvisar({ tom: 'ok', texto: 'Conversa trancada no cofre. Para ler, só com a senha do cofre.' })).catch((x) => aoAvisar({ tom: 'erro', texto: (x as Error).message })); }}>Trancar no cofre</button>
              )}
              {cofre.ligado && cofre.trancada(current.id) && cofre.aberta(current.id) && (
                <button type="button" className="it" onClick={() => { setPop(null); cofre.fechar(current.id); }}>Fechar o cofre desta conversa</button>
              )}
              {iaBarSinal && (
                <button type="button" className="it" disabled={iaRecomecar.isPending} title="Recomeçar o atendimento do ZERO — a IA reinicia pela pergunta do benefício e limpa o que já coletou. Use quando a pessoa voltar a chamar." onClick={() => { setPop(null); void recomecarIa(); }}>Recomeçar atendimento da IA</button>
              )}
              {statusFechada && current.status !== statusFechada.nome && (
                <button type="button" className="it" onClick={() => { setPop(null); setFecharConfirm(true); }}>Fechar conversa</button>
              )}
            </>
          )}
          {pop.kind === 'lista' && (
            <>
              <button type="button" className="it" onClick={() => { setPop(null); setSelecao(new Set()); }}>Selecionar conversas</button>
              {temRecurso('resumo-dia') && currentOrg.role === 'admin' && (
                <button type="button" className="it" onClick={() => { setPop(null); setDesempenhoAberto(true); }}>Desempenho do chat</button>
              )}
              <button type="button" className="it" onClick={() => { setPop(null); alternarPrivado(); }}>{privado ? 'Mostrar telefones e mensagens' : 'Ocultar telefones e mensagens'}</button>
            </>
          )}
          {pop.kind === 'resp' && (() => {
            const escolher = (id: string, alias: string) => {
              setPop(null);
              if (id === (demo ? inbox.replyChip : inbox.replyCanalId)) return;
              setTrocaCanal({ id, alias });
            };
            return (
              <>
                <div className="ph2">Responder por</div>
                {demo ? (
                  ['Chip 1', 'Chip 2', 'Chip 3'].map((chip) => (
                    <button key={chip} type="button" className="it" onClick={() => escolher(chip, chip)}>
                      {chip}{inbox.replyChip === chip && <span className="ck">✓</span>}
                    </button>
                  ))
                ) : inbox.realCanais.length === 0 ? (
                  <>
                    <div className="vazio">Nenhum número conectado.</div>
                    <button type="button" className="lk" onClick={() => { setPop(null); nav('/integracoes'); }}>Conectar número…</button>
                  </>
                ) : (
                  inbox.realCanais.map((c) => (
                    <button
                      key={c.id} type="button" className={'it rs-it' + (c.status !== 'conectado' ? ' off' : '')}
                      title={c.status !== 'conectado' ? `Indisponível (${c.status})` : tituloCanal(c.alias, c.transporte)}
                      onClick={() => escolher(c.id, c.alias)}
                    >
                      <span className="rs-it-nm">{c.alias}</span>
                      <span className={'oftag' + (c.transporte === 'cloud_api' ? '' : ' qr')}>{c.transporte === 'cloud_api' ? '✓ Oficial' : 'QR'}</span>
                      {c.status !== 'conectado' && <span className="rs-it-off">indisponível</span>}
                      {inbox.replyCanalId === c.id && <span className="ck">✓</span>}
                    </button>
                  ))
                )}
              </>
            );
          })()}
          {pop.kind === 'status' && (
            <>
              <div className="ph2">Status da conversa</div>
              {statusAtivos.length === 0 && <div className="vazio">Nenhum status ativo.</div>}
              {statusAtivos.map((s) => (
                <button key={s.id} type="button" className="it" onClick={() => { setPop(null); aplicarStatus(s.id); }}>
                  <span className="dot" style={{ background: s.cor }} />{s.nome} {current.statusId === s.id && <span className="ck">✓</span>}
                </button>
              ))}
              {podeGerenciar && <button type="button" className="lk" onClick={() => { setPop(null); nav('/configuracoes?tab=atendimento&section=status'); }}>Gerenciar status…</button>}
            </>
          )}
        </div>,
        raizPop,
      )}

      {etqPop && createPortal(
        <SeletorEtiquetas
          anchor={etqPop}
          etiquetas={etiquetasQ.data ?? []}
          aplicadas={current.tags}
          podeGerenciar={podeGerenciar}
          onToggle={(nome) => void alternarEtiqueta(nome)}
          onCriarEAplicar={(nome, cor) => void criarEAplicarEtiqueta(nome, cor)}
          onGerenciar={() => { setEtqPop(null); nav('/configuracoes?tab=atendimento&section=etiquetas'); }}
          onClose={() => setEtqPop(null)}
        />,
        raizPop,
      )}

      {scrPop && createPortal(
        <PaletaScripts
          anchor={scrPop}
          botaoRef={scrBtnRef}
          origemRef={scrOrigemRef}
          scripts={scripts}
          categorias={scriptCategorias}
          resumo={scriptsResumo}
          ctx={scriptCtx}
          canal={demo ? inbox.replyChip : inbox.canalSel?.alias ?? null}
          mensagens={current.msgs}
          onSelecionar={selecionarScript}
          onGerenciar={() => { setScrPop(null); nav('/scripts'); }}
          onClose={() => setScrPop(null)}
        />,
        raizPop,
      )}

      {/* ===================== MODAIS ===================== */}
      {novaConversa && (
        <NovaConversaModal
          canais={inbox.realCanais.filter((c) => c.status === 'conectado')}
          demo={demo}
          aoFechar={() => setNovaConversa(false)}
          aoIniciar={async (canalId, tel, nome) => {
            const ok = await inbox.iniciarNovaConversa(canalId, tel, nome);
            if (ok) { setNovaConversa(false); setCelPainel('conversa'); window.setTimeout(() => textareaRef.current?.focus(), 60); }
            return ok;
          }}
        />
      )}
      {alertaLq && (
        <AlertaLeadQuenteModal
          key={alertaLq.id}
          alerta={alertaLq}
          qtdFila={Math.max(0, alertasLq.fila.length - 1)}
          aoAssumir={assumirLeadQuente}
          aoDispensar={() => void alertasLq.dispensar(alertaLq.id)}
        />
      )}
      {transferirAberto && (
        <TransferirModal
          usuarios={usuarios} atualId={current.respId ?? null} meuId={user?.id ?? null}
          atualNome={current.respId ? nomePorId(current.respId) ?? null : null}
          busy={inbox.atribuindo}
          aoFechar={() => setTransferirAberto(false)}
          aoTransferir={async (destinoId, motivo) => {
            const ok = await inbox.transferir(destinoId, motivo);
            if (ok) setTransferirAberto(false);
          }}
        />
      )}
      {vincAberto && (
        <VincularModal
          telInicial={current.phone} conversaId={current.id} canalId={inbox.replyCanalId || current.canalId || ''}
          demo={demo}
          aoFechar={() => setVincAberto(false)}
          aoVinculado={async () => { setVincAberto(false); await inbox.live.refetch(); aoAvisar({ tom: 'ok', texto: 'Número vinculado e confirmado. Você já pode responder.' }); }}
        />
      )}
      <ModalV2
        aberto={identAlvo !== null} aoFechar={() => { if (!salvandoIdent) setIdentAlvo(null); }} fecharNoVeu={!salvandoIdent}
        titulo={identAlvo?.campo === 'senha' ? 'Identificar senha do INSS' : 'Identificar e-mail'} largura={400}
        rodape={<>
          <BotaoSec disabled={salvandoIdent} onClick={() => setIdentAlvo(null)}>Cancelar</BotaoSec>
          <BotaoPrimario disabled={salvandoIdent || !identAlvo?.valor.trim()} onClick={() => void salvarIdent()}>{salvandoIdent ? 'Salvando…' : 'Salvar'}</BotaoPrimario>
        </>}
      >
        <div className="wa-ident">
          <div className="campo">
            <label>{identAlvo?.campo === 'senha' ? 'Senha do Meu INSS' : 'E-mail do cliente'}</label>
            <input
              className="inp" autoFocus autoComplete="off" spellCheck={false} value={identAlvo?.valor ?? ''}
              onChange={(e) => setIdentAlvo((a) => (a ? { ...a, valor: e.target.value } : a))}
              onKeyDown={(e) => { if (e.key === 'Enter') void salvarIdent(); }}
            />
          </div>
          <p className="wa-ident-nota">
            {identAlvo?.campo === 'senha'
              ? 'Confira o trecho. A senha fica só nesta tela e entra no campo “Senha Meu INSS” quando você criar a ficha.'
              : 'Confira o trecho. O e-mail vai para o cadastro do cliente e já entra na ficha.'}
          </p>
        </div>
      </ModalV2>
      <ConfirmDialogV2
        aberto={trocaCanal !== null}
        titulo={trocaCanal ? `Responder por ${trocaCanal.alias}?` : ''}
        mensagem="Ao alterar isso, você estará respondendo por outro celular, e o cliente vai receber uma mensagem de um número novo."
        rotuloConfirmar="Confirmar"
        aoConfirmar={() => {
          const t = trocaCanal;
          setTrocaCanal(null);
          if (!t) return;
          if (demo) inbox.onReplyChip(t.id); else inbox.onReplyCanal(t.id);
        }}
        aoCancelar={() => setTrocaCanal(null)}
      />
      {temRecurso('motivos-fechamento') ? (
        <ModalV2 aberto={fecharConfirm} aoFechar={() => setFecharConfirm(false)} titulo="Fechar conversa" largura={460}
          rodape={<>
            <BotaoSec onClick={() => setFecharConfirm(false)}>Cancelar</BotaoSec>
            <BotaoPrimario disabled={!textoDoMotivo(motivoFech, motivoFechDet) || registrarFechamento.isPending}
              onClick={async () => {
                const motivo = textoDoMotivo(motivoFech, motivoFechDet); if (!motivo) return;
                setFecharConfirm(false);
                if (statusFechada) await aplicarStatus(statusFechada.id);
                try { await registrarFechamento.mutateAsync({ conversaId: current.id, motivo }); }
                catch { aoAvisar({ tom: 'erro', texto: 'A conversa foi fechada, mas o motivo não foi guardado.' }); }
                setMotivoFech(null); setMotivoFechDet('');
              }}>Fechar conversa</BotaoPrimario>
          </>}>
          <div className="fch-corpo" data-fechar-motivo>
            <p className="fch-sub">{statusFechada ? `A conversa fica como "${statusFechada.nome}". Dá para reabrir depois, mudando o status.` : 'A conversa sai da lista de abertas.'} Por que está fechando?</p>
            <div className="fch-opcoes" role="radiogroup" aria-label="Motivo do fechamento">
              {opcoesFech.map((m) => (
                <button key={m} type="button" role="radio" aria-checked={motivoFech === m} className={motivoFech === m ? 'on' : undefined} onClick={() => setMotivoFech(m)}>
                  <span className="bolinha" aria-hidden />{m}
                </button>
              ))}
            </div>
            <label className="fch-det">
              <span>{motivoFech === 'Outro motivo' ? 'Qual é o motivo?' : 'Detalhe (opcional)'}</span>
              <input className="inp" value={motivoFechDet} maxLength={240} placeholder={motivoFech === 'Outro motivo' ? 'Escreva o motivo' : 'Ex.: já fechou com outra empresa'}
                onChange={(e) => setMotivoFechDet(e.target.value)} />
            </label>
            <p className="fch-nota">O motivo fica na atividade do atendimento, no painel do cliente.</p>
          </div>
        </ModalV2>
      ) : (
      <ConfirmDialogV2
        aberto={fecharConfirm}
        titulo="Fechar conversa"
        mensagem={statusFechada ? `A conversa será marcada como "${statusFechada.nome}". Você pode reabri-la mudando o status depois.` : 'Fechar esta conversa?'}
        rotuloConfirmar="Fechar conversa"
        aoConfirmar={() => { setFecharConfirm(false); if (statusFechada) aplicarStatus(statusFechada.id); }}
        aoCancelar={() => setFecharConfirm(false)}
      />
      )}
      <ConfirmDialogV2
        aberto={devolverConfirm}
        titulo="Devolver para a fila"
        mensagem={inbox.donoEfetivo === user?.id
          ? 'Você deixará de ser o responsável e a conversa ficará na fila até alguém assumir de novo.'
          : `${nomePorId(inbox.donoEfetivo ?? '') ?? 'O atendente'} deixará de ser o responsável e a conversa ficará na fila até alguém assumir de novo.`}
        rotuloConfirmar="Devolver"
        aoConfirmar={() => { setDevolverConfirm(false); void inbox.devolver(); }}
        aoCancelar={() => setDevolverConfirm(false)}
      />
      <ConfirmDialogV2
        aberto={verErro !== null}
        titulo="Falha no envio"
        mensagem={verErro ?? ''}
        rotuloConfirmar="Entendi"
        aoConfirmar={() => setVerErro(null)}
        aoCancelar={() => setVerErro(null)}
      />
      <ConfirmDialogV2
        aberto={!!removerAlvo}
        titulo="Remover esta mensagem com falha?"
        mensagem="Ela não foi entregue ao cliente e será retirada da conversa."
        rotuloConfirmar="Remover"
        destrutivo
        carregando={!!inbox.removendoId}
        aoConfirmar={async () => { if (removerAlvo) { await inbox.removerFalha(removerAlvo); setRemoverAlvo(null); } }}
        aoCancelar={() => setRemoverAlvo(null)}
      />
      <ConfirmDialogV2
        aberto={!!cancelarAgId}
        titulo="Cancelar agendamento?"
        mensagem="A mensagem não será enviada."
        rotuloConfirmar="Cancelar agendamento"
        destrutivo
        carregando={cancelarAgMut.isPending}
        aoConfirmar={async () => {
          if (!cancelarAgId || !current) return;
          try { await cancelarAgMut.mutateAsync({ id: cancelarAgId, conversaId: current.id }); aoAvisar({ tom: 'ok', texto: 'Agendamento cancelado.' }); }
          catch (e) { aoAvisar({ tom: 'erro', texto: (e as Error)?.message || 'Falha ao cancelar.' }); }
          setCancelarAgId(null);
        }}
        aoCancelar={() => setCancelarAgId(null)}
      />
      <MediaComposer
        open={imgModal} tipo="imagem" previewCard
        onClose={() => setImgModal(false)}
        enviar={async (file, caption) => { await inbox.enviarImagem(file, caption); setImgModal(false); }}
      />
      <MediaComposer
        open={videoModal} tipo="video"
        onClose={() => setVideoModal(false)}
        enviar={async (file, caption) => { await inbox.enviarVideo(file, caption); setVideoModal(false); }}
      />
      <MediaComposer
        open={docModal} tipo="documento"
        onClose={() => setDocModal(false)}
        enviar={async (file, caption) => { await inbox.enviarDocumento(file, caption); setDocModal(false); }}
      />
      {ctModal && (
        <CompartilharContatoModal
          equipe={(usuariosQ.data ?? []).filter((u) => !!(u.telefone ?? '').replace(/\D+/g, '')).map((u) => ({ nome: u.nome, telefone: (u.telefone ?? '').replace(/\D+/g, '') }))}
          conversas={contacts
            .filter((c) => !!c.phone && c.id !== currentId)
            .map((c) => ({ nome: nomeExibicao(c), telefone: (c.phone ?? '').replace(/\D+/g, '') }))
            .filter((c, i, arr) => c.telefone.length >= 10 && arr.findIndex((x) => x.telefone === c.telefone) === i)}
          aoFechar={() => setCtModal(false)}
          aoEnviar={async (nome, telefone) => {
            try { await inbox.enviarContato(nome, telefone); setCtModal(false); if (!demo) aoAvisar({ tom: 'ok', texto: 'Contato compartilhado.' }); }
            catch (e) { aoAvisar({ tom: 'erro', texto: (e as Error)?.message || 'Falha ao compartilhar o contato.' }); }
          }}
        />
      )}
      {seqAberta && current && (
        <AplicarSequencia conversaId={current.id} cliente={nomeExibicao(current)} canalPadrao={inbox.replyCanalId || current.canalId || null}
          canais={canaisAgendaveis.map((c) => ({ id: c.id, alias: c.alias, numero: c.numero, status: c.status, envioRestrito: c.envioRestrito }))}
          aoFechar={() => setSeqAberta(false)} aoAvisar={aoAvisar} />
      )}
      {agendarAberto && (
        <AgendarMensagemModalV2
          aberto modo={agEditId ? 'editar' : 'criar'} demo={demo}
          canais={canaisAgendaveis.map((c) => ({ id: c.id, alias: c.alias, numero: c.numero, status: c.status, envioRestrito: c.envioRestrito, conflitoCom: c.conflitoCom }))}
          temTelefone={!!current.phone}
          ultimaInteracaoMs={current.lastAtMs ?? null}
          initial={agEditId ? (() => {
            const a = (agendadasQ.data ?? []).find((x) => x.id === agEditId);
            return a ? { canalId: a.canalId, texto: a.texto ?? '', executarEm: a.executarEm, tipo: a.tipo, nomeArquivo: a.nomeArquivo ?? undefined } : null;
          })() : { canalId: inbox.replyCanalId || current.canalId || undefined }}
          aoFechar={() => { setAgendarAberto(false); setAgEditId(null); }}
          aoSubmeter={async (v) => {
            if (optout) { aoAvisar({ tom: 'erro', texto: optoutTexto }); return; }   // opt-out: revalidar no submit (pode ter bloqueado com o modal aberto)
            if (demo) { aoAvisar({ tom: 'ok', texto: 'Mensagem agendada — será enviada automaticamente no horário.' }); setAgendarAberto(false); setAgEditId(null); return; }
            if (agEditId) {
              await editarAgMut.mutateAsync({ id: agEditId, conversaId: current.id, canalId: v.canalId, texto: v.texto ?? '', executarEm: v.executarISO });
              aoAvisar({ tom: 'ok', texto: 'Agendamento atualizado.' });
            } else {
              // BUG consertado 18/09: a RPC lê campos PLANOS — v.itens cru (midia ANINHADA)
              // agendava mídia sem arquivo (midia_path_invalido). Map na lib, testado.
              const itens = itensParaRpc(v.itens);
              await agendarSeqMut.mutateAsync({ conversaId: current.id, canalId: v.canalId, executarEm: v.executarISO, itens });
              aoAvisar({ tom: 'ok', texto: itens.length > 1 ? `${itens.length} mensagens agendadas — serão enviadas no horário.` : 'Mensagem agendada — será enviada automaticamente no horário.' });
            }
            // fechar no SUCESSO (o v1 fechava; aberto + lista stale convidava a agendar em dobro)
            setAgendarAberto(false); setAgEditId(null);
          }}
        />
      )}
      <ScriptSequenceModal segundoPlano
        open={!!scriptSeq} script={scriptSeq}
        canal="whatsapp" conversaId={current.id} incluirMidia
        /* teclado de ponta a ponta: fechou o compositor (Esc, Cancelar ou Enviar) → o
           foco volta à caixa de mensagem, sem o atendente precisar clicar de novo */
        onClose={() => { setScriptSeq(null); window.setTimeout(() => textareaRef.current?.focus({ preventScroll: true }), 0); }}
        ctx={scriptCtx}
        /* Travas + envio agora vivem no HOOK (scriptEnviar*): fonte única com o
           mobile — mesmos textos, mesma ordem, re-checadas a cada etapa. */
        enviarMidia={inbox.scriptEnviarMidia}
        enviarEtapa={inbox.scriptEnviarEtapa}
        confirmar={(id) => (demo ? Promise.resolve('enviada' as const) : aguardarConfirmacaoEnvio(id))}
      />
      {videoAberto && <VideoAberto url={videoAberto.url} nome={videoAberto.nome} aoFechar={() => setVideoAberto(null)}
        aoIrParaMensagem={videoAberto.mensagemId ? () => irParaMensagem(videoAberto.mensagemId!) : undefined} />}
      {lightbox && <VisualizadorImagem url={lightbox.url} nome={lightbox.nome} mensagemId={lightbox.mensagemId} anexoPath={lightbox.anexoPath} contatoId={current?.contatoId ?? null} aoFechar={() => setLightbox(null)} />}
    </div>
  );
}

/* ================================================================
   Cabeçalho: situação do funil no subtítulo — chip estático apenas
   quando NÃO há card aberto (com card, o botão-seletor de etapa ao
   lado de Transferir assume o lugar). Mesma query do EtapaTopoSel —
   react-query deduplica.
   ================================================================ */
function SituacaoChipTopo({ lead, demo }: { lead: WaContact; demo: boolean }) {
  const oppsQ = useOportunidadesDoContato(!demo ? (lead.contatoId ?? null) : null);
  // Com QUALQUER oportunidade (aberta OU fechada), o seletor de etapa do cabeçalho (EtapaTopoSel)
  // assume — inclusive para mover/reabrir um cliente fechado. O chip fica só p/ conversa sem opp.
  if (!demo && (oppsQ.isLoading || (oppsQ.data ?? []).length > 0)) return null;
  const sit = situacaoDe(lead); const cor = corDaSituacao(lead, sit.texto);
  // selo neutro com o ponto na cor da etapa (crítica 12/11: a etapa pintava o chip inteiro de dourado)
  return <span className={'wa-hchip etapa sit-' + sit.variante} title="Situação no funil" style={cor ? ({ ['--pt-cor']: cor } as React.CSSProperties) : undefined}><i className="pt" aria-hidden />{sit.texto}</span>;
}

/* ================================================================
   Cabeçalho: seletor de etapa do Kanban (movido do painel de dados)
   ao lado de Transferir/Arquivar — MESMO formato dos BotaoMini
   (.p-btn.btn-sec.btn-mini herda hover e os 2 temas), com dot na cor
   da coluna e o <select> nativo invisível por cima. Só aparece com
   oportunidade aberta; mesmos hooks do KanbanCtx (deduplicados).
   ================================================================ */
function EtapaTopoSel({ lead, demo, aoAvisar }: { lead: WaContact; demo: boolean; aoAvisar: (a: AvisoInbox) => void }) {
  const contatoId = lead.contatoId ?? null;
  const oppsQ = useOportunidadesDoContato(!demo ? contatoId : null);
  const abertaReal = demo ? null : (oppsQ.data ?? []).find((o) => o.aberta) ?? null;
  // Também permite MOVER/REABRIR um cliente já fechado: sem oportunidade aberta, opera sobre a
  // terminal (ganho/perdido/cancelado) mais recente. Mover uma terminal para uma etapa neutra é
  // a reabertura (pede motivo); o trigger opp_sync_fechamento reabre a oportunidade no banco.
  const alvo = abertaReal ?? (demo ? null : (oppsQ.data ?? [])
    .filter((o) => o.status === 'ganho' || o.status === 'perdido' || o.status === 'cancelado')
    .sort((a, b) => (b.atualizadoEm || '').localeCompare(a.atualizadoEm || ''))[0] ?? null);
  const colunasQ = useColunasFunil(alvo?.funilId ?? null);
  const mover = useMoverOportunidade();
  const [movBusy, setMovBusy] = useState(false);
  const [pendCol, setPendCol] = useState<string | null>(null);        // coluna alvo enquanto salva (feedback imediato)
  // o nome do botão de venda (Configurações › Botão de venda; padrão "Contrato fechado")
  const nomeVenda = rotuloBotao(useConfigVenda().data);
  const [motivoModal, setMotivoModal] = useState<null | { destinoId: string; tipo: 'perdido' | 'reabertura' | 'ganho' }>(null);
  const admSt = useAdmStatus().data;
  const admAtivo = admSt?.ativo ?? false;
  const admAssinar = admSt?.assinar ?? false;
  const [motivoNE, setMotivoNE] = useState(''); // motivo do descarte ("Não elegível" é a única coluna perdida)
  const [motivoTxt, setMotivoTxt] = useState('');
  useEffect(() => { setPendCol(null); setMotivoModal(null); }, [contatoId]); // troca de conversa não herda estado de mover
  const colunas = colunasQ.data ?? [];
  const colAtual = colunas.find((c) => c.id === alvo?.colunaId) ?? null;
  if (!alvo) return null;
  function aoTrocarColuna(destinoId: string) {
    if (!alvo || !destinoId || destinoId === alvo.colunaId) return;
    const destino = colunas.find((c) => c.id === destinoId);
    if (!destino) return;
    const origem = colunas.find((c) => c.id === alvo.colunaId);
    const trava = (admAtivo ? bloqueioAdministrativo(origem?.resultado ?? 'neutro', destino.resultado) : null)
      ?? (admAssinar ? bloqueioAssinar(origem?.nome, destino.nome) : null);
    if (trava) { aoAvisar({ tom: 'erro', texto: trava }); return; }
    const tipo = classificarMovimento(origem?.resultado ?? 'neutro', destino.resultado);
    if (tipo === 'perdido') { setMotivoNE(''); setMotivoTxt(''); setMotivoModal({ destinoId, tipo: 'perdido' }); return; }
    if (tipo === 'reabertura') { setMotivoTxt(''); setMotivoModal({ destinoId, tipo: 'reabertura' }); return; }
    if (tipo === 'ganho') { setMotivoModal({ destinoId, tipo: 'ganho' }); return; }   // 25/11: marcar Fechado pede confirmação
    void executarMover(destinoId, {});                                 // neutro: move direto
  }
  async function executarMover(destinoId: string, motivos: { motivoPerda?: string | null; motivoPerdaDesc?: string | null; motivoNaoElegivel?: string | null; motivoReabertura?: string | null }) {
    if (!alvo?.id || !alvo.atualizadoEm) return;
    setMovBusy(true); setPendCol(destinoId);
    try {
      await mover({ id: alvo.id, colunaId: destinoId, atualizadoEmEsperado: alvo.atualizadoEm, ...motivos });
      aoAvisar({ tom: 'ok', texto: `Movido para ${colunas.find((c) => c.id === destinoId)?.nome ?? 'nova etapa'}.` });
      setMotivoModal(null);
    } catch (e) {
      aoAvisar({ tom: 'erro', texto: traduzErroKanban((e as Error)?.message || '') });
      setPendCol(null);                                                 // reverte o select ao valor real
    } finally { setMovBusy(false); }
  }
  const nomeVisivel = (pendCol ? colunas.find((c) => c.id === pendCol)?.nome : null) ?? colAtual?.nome ?? alvo.colunaNome ?? '—';
  return (
    <>
      <span className={'p-btn btn-sec btn-mini wa-hetapa' + (movBusy ? ' off' : '')} title={`Etapa no funil: ${nomeVisivel} — clique para mover${alvo.aberta ? ' o card' : ' ou reabrir o cliente'}`}>
        <span className="dot" style={{ background: colAtual?.cor ?? lead.etapaCor ?? 'var(--txt-3)' }} />
        <span className="tx">{nomeVisivel}</span>
        <select aria-label="Mover etapa do card"
          disabled={movBusy || colunasQ.isLoading || colunas.length === 0}
          value={pendCol ?? alvo.colunaId ?? ''} onChange={(e) => aoTrocarColuna(e.target.value)}>
          {colunas.length === 0 && <option value={alvo.colunaId ?? ''}>{alvo.colunaNome || '—'}</option>}
          {colunas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </select>
      </span>
      {/* Reviza (26/11): o "Contrato fechado" que a equipe usava no sistema de antes — leva o card para a etapa de ganho */}
      {isRevizaMode && (() => {
        const ganho = colunas.find((c) => c.resultado === 'ganho');
        if (!ganho || colAtual?.resultado === 'ganho' || colAtual?.resultado === 'perdido') return null;
        return <BotaoMini className="wa-contrato" title={`${nomeVenda}: leva o card para ${ganho.nome}`} disabled={movBusy} onClick={() => aoTrocarColuna(ganho.id)}>{nomeVenda}</BotaoMini>;
      })()}
      <ModalV2
        aberto={!!motivoModal}
        aoFechar={() => { if (!movBusy) setMotivoModal(null); }}
        largura={400}
        titulo={motivoModal?.tipo === 'perdido' ? 'Motivo da perda' : motivoModal?.tipo === 'ganho' ? 'Marcar como fechado?' : 'Reabrir oportunidade'}
        rodape={
          <>
            <BotaoSec disabled={movBusy} onClick={() => setMotivoModal(null)}>Cancelar</BotaoSec>
            <BotaoPrimario
              disabled={movBusy || !motivoModal || (motivoModal.tipo === 'perdido' ? !motivoNE : motivoModal.tipo === 'reabertura' ? !motivoTxt.trim() : false)}
              onClick={() => {
                if (!motivoModal) return;
                if (motivoModal.tipo === 'perdido') void executarMover(motivoModal.destinoId, { motivoPerda: 'nao_elegivel', motivoNaoElegivel: motivoNE });
                else if (motivoModal.tipo === 'ganho') void executarMover(motivoModal.destinoId, {});
                else void executarMover(motivoModal.destinoId, { motivoReabertura: motivoTxt.trim() });
              }}>{movBusy ? 'Movendo…' : motivoModal?.tipo === 'ganho' ? 'Sim, fechou' : 'Confirmar'}</BotaoPrimario>
          </>
        }
      >
        {motivoModal?.tipo === 'ganho' ? (
          <div className="campo">
            <p style={{ margin: 0 }}>Confirma que <strong>{lead.name || 'este cliente'}</strong> fechou?</p>
            <p style={{ margin: '8px 0 0', color: 'var(--txt-3)', fontSize: 13 }}>O cliente vai para o Fechado e para o Pós-venda. Depois de fechado, só o administrativo consegue tirar.</p>
          </div>
        ) : motivoModal?.tipo === 'perdido' ? (
          <div className="campo"><label>Por que não é elegível? *</label>
            <select className="inp" value={motivoNE} onChange={(e) => setMotivoNE(e.target.value)}>
              <option value="">Selecione…</option>
              {MOTIVOS_NAO_ELEGIVEL.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        ) : (
          <div className="campo"><label>Motivo da reabertura</label>
            <textarea className="inp" rows={2} value={motivoTxt} onChange={(e) => setMotivoTxt(e.target.value)} placeholder="Por que está reabrindo esta oportunidade?" /></div>
        )}
      </ModalV2>
    </>
  );
}

/* ================================================================
   Contexto: bloco Funil/Kanban — "Abrir no Kanban" via deep-link
   /v2/kanban?oportunidade= (KanbanContatoBox v1 recriado; hooks reais
   reusados; ficha judicial reusada inteira no real).
   ================================================================ */
function KanbanCtx({ contatoId, demo, etapa, origem, respNome, lead, aoAvisar, senhaIdentificada }: {
  contatoId: string | null; demo: boolean; etapa?: string | null;
  origem: string; respNome?: string; lead: WaContact; aoAvisar: (a: AvisoInbox) => void; senhaIdentificada?: string;
}) {
  const nav = useNavigate();
  const oppsQ = useOportunidadesDoContato(!demo ? contatoId : null);
  const funisQ = useFunisDaOrg();
  const abertaReal = demo ? null : (oppsQ.data ?? []).find((o) => o.aberta) ?? null;
  const [addAberto, setAddAberto] = useState(false);
  const [funilSel, setFunilSel] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  const [fichaDemoAberta, setFichaDemoAberta] = useState(false); // demo: o modal real da ficha (sem salvar)
  if (!contatoId) return null;
  const oppDemo = demo && etapa
    ? { id: 'demo-opp', funilNome: 'Funil comercial', colunaId: null as string | null, colunaNome: etapa, colunaCor: lead.etapaCor ?? null, respId: lead.respId ?? null, respNome: respNome ?? '', tipoServico: 'analise_inicial', tipoBeneficio: 'aposentadoria', valor: null, atualizadoEm: '', status: lead.oppStatus === 'ganho' || lead.oppStatus === 'perdido' || lead.oppStatus === 'cancelado' ? lead.oppStatus : 'em_andamento' }
    : null;
  const aberta = demo ? (oppDemo?.status === 'em_andamento' ? oppDemo : null) : abertaReal;
  // Cliente FECHADO não some do painel: sem oportunidade aberta, a fechada mais
  // recente vira o contexto — é justamente no fecho que a ficha vai pra planilha.
  const fechada = demo
    ? (oppDemo && oppDemo.status !== 'em_andamento' ? oppDemo : null)
    : (abertaReal ? null
      : (oppsQ.data ?? []).filter((o) => o.status === 'ganho' || o.status === 'perdido' || o.status === 'cancelado')
        .sort((a, b) => (b.atualizadoEm || '').localeCompare(a.atualizadoEm || ''))[0] ?? null);
  const opp = aberta ?? fechada;
  const ehGanho = fechada?.status === 'ganho';   // cliente FECHADO (ganho): sinaliza forte e não deixa recriar
  // demo com ficha seed (ex.: Antônio, kct-5): renderiza a FichaJudicialBox real —
  // inclui o envio à planilha simulado — no lugar do cartão-placeholder.
  const fichaDemo = demo ? fichaDemoDoContato(contatoId) : null;
  return (
    <div className="ctx-b spot">
      <div className="ctx-t">Funil</div>
      {(!demo && oppsQ.isLoading) ? (
        <div className="ctx-nota">Carregando…</div>
      ) : opp ? (
        <>
          {(() => {
            // Selo de situação para QUALQUER etapa do funil: terminais têm cor semântica
            // (ganho=verde, perdido=vermelho, cancelado=neutro); etapas ativas usam a cor da
            // própria coluna do Kanban (Documentos, Remarketing, Lead qualificado, etc.).
            const st = opp.status;
            const etapaNome = (opp.colunaNome || '').trim();
            // ícones de traço (crítica 12/11: nada de caractere de texto como ícone)
            let fase: string, icon: React.ReactNode, titulo: string, sub: string;
            if (st === 'ganho')          { fase = 'var(--verde)'; icon = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>; titulo = 'Cliente fechado'; sub = 'Ganho · negócio concluído'; }
            else if (st === 'perdido')   { fase = 'var(--rubro)'; icon = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M7 7l10 10M17 7 7 17" /></svg>; titulo = 'Cliente perdido'; sub = 'Oportunidade encerrada'; }
            else if (st === 'cancelado') { fase = 'var(--txt-3)'; icon = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M7 12h10" /></svg>; titulo = 'Cancelado'; sub = 'Oportunidade cancelada'; }
            else                         { fase = opp.colunaCor || '#6366f1'; icon = <i className="ctx-fase-pt" />; titulo = etapaNome || 'Em andamento'; sub = 'Etapa atual no funil'; }
            return (
              <div className="ctx-fase" style={{ ['--fase']: fase } as React.CSSProperties}>
                <span className="ic" aria-hidden>{icon}</span>
                <span className="tx"><b>{titulo}</b><small>{sub}</small></span>
              </div>
            );
          })()}
          <div className="cx-l"><span className="k">Funil</span><span className="v">{opp.funilNome ?? '—'}</span></div>
          <div className="cx-l"><span className="k">Responsável</span><span className="v">{opp.respNome || 'Não atribuído'}</span></div>
          <div className="cx-l"><span className="k">Origem</span><span className="v">{origem}</span></div>
          <div style={{ marginTop: 7, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <BotaoMini onClick={() => nav(demo ? '/kanban' : `/kanban?oportunidade=${encodeURIComponent(opp.id)}`)}>Abrir no Kanban</BotaoMini>
            {/* Perdido/cancelado podem reentrar (recuperação). GANHO não: recriar só erraria no banco. */}
            {fechada && !ehGanho && <BotaoMini onClick={() => { setFunilSel(funisQ.data?.find((f) => f.padrao)?.id ?? funisQ.data?.[0]?.id ?? ''); setAddAberto(true); }}>Adicionar ao Kanban</BotaoMini>}
          </div>
          {demo && !fichaDemo ? (
            /* representação da ficha no demo — MESMAS classes fjb do componente real (aplica o override Platina) */
            <div className="fjb" style={{ marginTop: 12 }}>
              <div className="fjb-h">Ficha judicial</div>
              <div className="fjb-card">
                <span className="fjb-tag vazia">Nenhuma ficha</span>
                <div className="fjb-info">Importe a consulta do Promosys/iCred e gere a ficha judicial.</div>
                {senhaIdentificada && <div className="fjb-ident"><i className="fj-led" aria-hidden />Senha do INSS identificada no chat</div>}
                <div className="fjb-acts"><button type="button" className="fjb-btn primary" onClick={() => setFichaDemoAberta(true)}>Criar ficha</button></div>
              </div>
              {fichaDemoAberta && (
                <FichaJudicialModal
                  open onClose={() => setFichaDemoAberta(false)}
                  vinculos={{ organizacaoId: 'demo', contatoId, oportunidadeId: opp.id, conversaId: lead.id, canalId: lead.canalId ?? null }}
                  modo="novo" responsavelSugerido={{ id: opp.respId ?? lead.respId ?? undefined, nome: opp.respNome || respNome }}
                  contatoAtual={{ nome: lead.name, telefone: lead.phone, email: lead.email }} senhaIdentificada={senhaIdentificada}
                />
              )}
            </div>
          ) : (
            <div style={{ marginTop: 10 }}>
              {senhaIdentificada && <div className="fjb-ident"><i className="fj-led" aria-hidden />Senha do INSS identificada no chat — entra na ficha</div>}
              <FichaJudicialBox contatoId={contatoId} oportunidadeId={fichaDemo?.oportunidadeId ?? opp.id} conversaId={lead.id} canalId={lead.canalId ?? null} responsavelSugerido={{ id: opp.respId ?? lead.respId ?? undefined, nome: opp.respNome || respNome }} contatoAtual={{ nome: lead.name, telefone: lead.phone, email: lead.email }} senhaIdentificada={senhaIdentificada} />
            </div>
          )}
        </>
      ) : (
        <>
          <div className="ctx-nota">Sem oportunidade no Kanban.</div>
          <div style={{ marginTop: 7 }}><BotaoMini onClick={() => { setFunilSel(funisQ.data?.find((f) => f.padrao)?.id ?? funisQ.data?.[0]?.id ?? ''); setAddAberto(true); }}>Adicionar ao Kanban</BotaoMini></div>
        </>
      )}
      <ModalV2
        aberto={addAberto}
        aoFechar={() => { if (!addBusy) setAddAberto(false); }}
        largura={420}
        titulo="Adicionar ao Kanban"
        rodape={
          <>
            <BotaoSec disabled={addBusy} onClick={() => setAddAberto(false)}>Cancelar</BotaoSec>
            <BotaoPrimario disabled={addBusy || (!demo && !funilSel)} onClick={async () => {
              if (demo) { aoAvisar({ tom: 'ok', texto: 'Adicionado ao Kanban' }); setAddAberto(false); return; }
              setAddBusy(true);
              try {
                await chamarGarantirEntrada({ contatoId, funilId: funilSel, origem: 'WhatsApp', conversaId: lead.id, canalId: lead.canalId ?? undefined });
                aoAvisar({ tom: 'ok', texto: 'Adicionado ao Kanban' });
                setAddAberto(false);
              } catch (e) {
                const m = (e as Error)?.message || '';
                aoAvisar({ tom: 'erro', texto: m.includes('cliente_ja_fechado_ganho')
                  ? 'Este cliente já está FECHADO (ganho) — não dá para recriá-lo como lead novo. Reabra pelo Kanban se precisar.'
                  : (m || 'Falha ao adicionar.') });
              }
              finally { setAddBusy(false); }
            }}>{addBusy ? 'Adicionando…' : 'Adicionar'}</BotaoPrimario>
          </>
        }
      >
        <p style={{ fontSize: 12.5, color: 'var(--txt-2)', lineHeight: 1.55 }}>
          O contato entrará na <b>coluna de entrada</b> do funil, com origem <b>WhatsApp</b>, herdando conversa, canal e atendente.
        </p>
        {(funisQ.data ?? []).length === 0 && !demo ? (
          <div className="kb-err" role="alert" style={{ marginTop: 10 }}>Nenhum funil disponível.</div>
        ) : (funisQ.data ?? []).length > 1 && (
          <div className="campo" style={{ marginTop: 10 }}>
            <label>Funil</label>
            <select className="inp" value={funilSel} onChange={(e) => setFunilSel(e.target.value)}>
              {(funisQ.data ?? []).map((f) => <option key={f.id} value={f.id}>{f.nome}{f.padrao ? ' (padrão)' : ''}</option>)}
            </select>
          </div>
        )}
      </ModalV2>
    </div>
  );
}

/* ================================================================
   Contexto: checklist de documentos do card (oportunidade aberta).
   Resolve a opp pelo contato (mesma query do KanbanCtx — react-query
   deduplica). Só aparece quando há oportunidade aberta e fora do demo.
   feito_em/feito_por são carimbados por trigger; o front só grava `feito`.
   ================================================================ */
function ChecklistDocsCtx({ contatoId, demo }: { contatoId: string | null; demo: boolean }) {
  const oppsQ = useOportunidadesDoContato(!demo ? contatoId : null);
  const opp = demo ? null : (oppsQ.data ?? []).find((o) => o.aberta) ?? null;
  const chk = useChecklist(opp?.id ?? null);
  if (!contatoId || demo || !opp) return null;
  return (
    <div className="ctx-b spot">
      <div className="ctx-t">Documentos
        <span className="chk-cnt">{chk.loading ? '' : `${chk.obrFeitos}/${chk.obrTotal} · ${chk.pct}%`}</span>
      </div>
      <div className="chk-bar" role="progressbar" aria-valuenow={chk.pct} aria-valuemin={0} aria-valuemax={100}>
        <i className={chk.pct >= 100 ? 'cheio' : undefined} style={{ width: `${chk.pct}%` }} />
      </div>
      {chk.loading ? (
        <div className="ctx-nota">Carregando…</div>
      ) : (
        chk.secoes.map((s) => {
          const itens = chk.itens.filter((i) => i.secao === s.key);
          if (!itens.length) return null;
          return (
            <div className="chk-sec" key={s.key}>
              <div className="chk-sh">{s.titulo}</div>
              {itens.map((it) => (
                <label className={'chk-it' + (it.feito ? ' on' : '')} key={it.slug}>
                  <input type="checkbox" checked={it.feito}
                    onChange={(e) => chk.toggle(it.slug, e.target.checked)} />
                  <span className="chk-lb">{it.rotulo}</span>
                  {!it.obrigatorio && <span className="chk-opt">(opcional)</span>}
                </label>
              ))}
            </div>
          );
        })
      )}
    </div>
  );
}

/* ================================================================ */
function NovaConversaModal({ canais, demo, aoFechar, aoIniciar }: {
  canais: { id: string; alias: string; numero: string | null }[]; demo: boolean;
  aoFechar: () => void; aoIniciar: (canalId: string, tel: string, nome: string) => Promise<boolean>;
}) {
  const [canalId, setCanalId] = useState(canais[0]?.id ?? '');
  const [tel, setTel] = useState('');
  const [nome, setNome] = useState('');
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const iniciar = async () => {
    setErro(null);
    if (!demo) {
      if (!canalId) { setErro('Selecione um WhatsApp conectado.'); return; }
      if (!normalizeWaPhone(tel)) { setErro('Informe um telefone válido.'); return; }
    }
    setBusy(true);
    try { await aoIniciar(canalId, tel, nome); }
    catch (e) { setErro((e as Error)?.message || 'Falha ao iniciar.'); }
    finally { setBusy(false); }
  };
  return (
    <ModalV2
      aberto aoFechar={() => { if (!busy) aoFechar(); }} largura={420} titulo="Nova conversa"
      rodape={
        <>
          <BotaoSec disabled={busy} onClick={aoFechar}>Cancelar</BotaoSec>
          <BotaoPrimario disabled={busy || (!demo && canais.length === 0)} onClick={iniciar}>{busy ? 'Iniciando…' : 'Iniciar conversa'}</BotaoPrimario>
        </>
      }
    >
      {erro && <div className="aviso-inline erro" role="alert" style={{ marginBottom: 10 }}>{erro}</div>}
      <div className="form-grid">
        <div className="campo">
          <label>WhatsApp</label>
          {canais.length === 0 && !demo ? (
            <div className="ctx-nota">Nenhum WhatsApp conectado.</div>
          ) : (
            <select className="inp" value={canalId} onChange={(e) => setCanalId(e.target.value)}>
              {(demo ? [{ id: 'demo', alias: 'Chip 1', numero: '5551999990000' }] : canais).map((c) => (
                <option key={c.id} value={c.id}>{c.alias}{c.numero ? ' · ' + mascararNumero(c.numero) : ''}</option>
              ))}
            </select>
          )}
        </div>
        <div className="campo"><label>Telefone</label><input className="inp" placeholder="(11) 99999-8888" inputMode="tel" value={tel} onChange={(e) => setTel(e.target.value)} /></div>
        <div className="campo"><label>Nome (opcional)</label><input className="inp" placeholder="Nome do contato" value={nome} onChange={(e) => setNome(e.target.value)} /></div>
      </div>
    </ModalV2>
  );
}

function TransferirModal({ usuarios, atualId, atualNome, meuId, busy, aoFechar, aoTransferir }: {
  usuarios: { id: string; nome: string; papel?: string }[]; atualId: string | null; atualNome: string | null; meuId: string | null;
  busy: boolean; aoFechar: () => void; aoTransferir: (destinoId: string, motivo: string) => Promise<void>;
}) {
  const [busca, setBusca] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const filtrados = usuarios.filter((u) => u.nome.toLowerCase().includes(busca.trim().toLowerCase()));
  return (
    <ModalV2
      aberto aoFechar={() => { if (!busy) aoFechar(); }} largura={460} titulo="Transferir atendimento"
      rodape={
        <>
          <BotaoSec disabled={busy} onClick={aoFechar}>Cancelar</BotaoSec>
          <BotaoPrimario disabled={busy || !sel || !motivo.trim() || sel === atualId} onClick={() => sel && aoTransferir(sel, motivo)}>
            {busy ? 'Transferindo…' : 'Transferir'}
          </BotaoPrimario>
        </>
      }
    >
      <p style={{ fontSize: 12, color: 'var(--txt-2)', marginBottom: 10 }}>Responsável atual: <b style={{ color: 'var(--txt)' }}>{atualNome ?? 'Sem responsável'}</b></p>
      <div className="campo" style={{ marginBottom: 8 }}>
        <input className="inp" placeholder="Buscar atendente…" autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} />
      </div>
      <div className="wa-transf-lista" role="listbox" aria-label="Atendentes">
        {filtrados.length === 0 && <div className="ctx-nota">Nenhum atendente encontrado.</div>}
        {filtrados.map((u) => (
          <button
            key={u.id} type="button" role="option" aria-selected={sel === u.id} disabled={u.id === atualId}
            className={'wa-transf-item' + (sel === u.id ? ' on' : '')}
            style={{ display: 'flex', gap: 8, alignItems: 'center', textAlign: 'left', background: sel === u.id ? 'rgba(var(--tint),.08)' : 'none', border: '1px solid ' + (sel === u.id ? 'rgba(var(--tint),.25)' : 'transparent'), borderRadius: 8, padding: '6px 9px', color: 'var(--txt)', fontFamily: 'var(--fonte)', fontSize: 12.5, cursor: u.id === atualId ? 'default' : 'pointer', opacity: u.id === atualId ? .55 : 1 }}
            onClick={() => setSel(u.id)}
          >
            {u.nome}{u.id === meuId ? ' (você)' : ''}{u.id === atualId ? ' · atual' : ''}
            {u.papel && <small>{u.papel === 'gestor' ? 'Supervisor' : u.papel === 'admin' ? 'Administrador' : u.papel === 'atendente' ? 'Atendente' : u.papel}</small>}
          </button>
        ))}
      </div>
      <div className="campo">
        <label>Motivo da transferência</label>
        <input className="inp" maxLength={280} placeholder="Ex.: atendimento presencial, especialista, ausência…" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      </div>
    </ModalV2>
  );
}

function VincularModal({ telInicial, conversaId, canalId, demo, aoFechar, aoVinculado }: {
  telInicial: string; conversaId: string; canalId: string; demo: boolean;
  aoFechar: () => void; aoVinculado: () => Promise<void>;
}) {
  const [tel, setTel] = useState(telInicial ?? '');
  const [validado, setValidado] = useState<{ numero: string; mascarado: string; jid: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const validar = async () => {
    setErro(null);
    if (demo) { setErro('Disponível com o backend configurado.'); return; }
    setBusy(true);
    try {
      const r = await waValidarNumero(conversaId, canalId, tel);
      if (!r.exists) { setErro('Este número não tem WhatsApp ativo.'); return; }
      setValidado({ numero: r.numero, mascarado: r.numero_mascarado, jid: r.jid });
    } catch (e) { setErro((e as Error)?.message || 'Falha ao validar.'); }
    finally { setBusy(false); }
  };
  const vincular = async () => {
    if (!validado) return;
    setBusy(true);
    try { await waVincularNumero(conversaId, canalId, validado.numero, validado.jid); await aoVinculado(); }
    catch (e) { setErro((e as Error)?.message || 'Falha ao vincular.'); }
    finally { setBusy(false); }
  };
  return (
    <ModalV2
      aberto aoFechar={() => { if (!busy) aoFechar(); }} largura={440} titulo="Vincular número para responder"
      rodape={
        <>
          <BotaoSec disabled={busy} onClick={aoFechar}>Cancelar</BotaoSec>
          {validado
            ? <BotaoPrimario disabled={busy} onClick={vincular}>{busy ? 'Vinculando…' : 'Confirmar e vincular'}</BotaoPrimario>
            : <BotaoPrimario disabled={busy || !tel.trim()} onClick={validar}>{busy ? 'Validando…' : 'Validar no WhatsApp'}</BotaoPrimario>}
        </>
      }
    >
      <p style={{ fontSize: 12, color: 'var(--txt-2)', lineHeight: 1.55, marginBottom: 10 }}>
        Esta conversa chegou por uma identidade protegida (LID), sem número para resposta. Informe o número real do
        cliente — validamos no WhatsApp antes de salvar. O LID é preservado e nada é inventado.
      </p>
      {erro && <div className="aviso-inline erro" role="alert" style={{ marginBottom: 10 }}>{erro}</div>}
      <div className="campo">
        <label>Telefone (DDI + DDD)</label>
        <input className="inp" placeholder="55 11 99999-8888" value={tel} disabled={!!validado} onChange={(e) => setTel(e.target.value)} />
      </div>
      {!validado && telInicial && (
        <p style={{ fontSize: 11, color: 'var(--txt-3)', marginTop: 6 }}>Número cadastrado (não confirmado) — valide no WhatsApp para usar, ou informe outro.</p>
      )}
      {validado && (
        <p style={{ fontSize: 12, color: 'var(--verde)', marginTop: 8 }}>
          ✓ Número com WhatsApp ativo: <b>{validado.mascarado}</b>. Confirme para vincular a este contato.{' '}
          <button type="button" className="kb-link" onClick={() => setValidado(null)}>Corrigir número</button>
        </p>
      )}
    </ModalV2>
  );
}

/* Cartão PADRÃO do atendimento — é o único que a casa compartilha hoje. Mesmo nome/número
   que o bot do fluxo de crédito manda (bot-runner CARD_ATENDIMENTO_NOME / CARD_MURILLO):
   o cliente vê o MESMO contato, venha do bot ou do atendente. Mudar aqui e lá junto. */
/* REVIZA (11/11): sem cartão padrão — o do Atenvo era o "CAF Atendimento" (número da CAF) e não pode ir
   para cliente da ALFA. Quando a ALFA tiver o número de atendimento, ele entra aqui ({ nome, telefone }). */
const CONTATO_PADRAO: { nome: string; telefone: string } | null = null;

/* ================================================================
   Compartilhar contato (vCard) — picker do composer. O cartão PADRÃO
   fica fixo no topo e é o que o botão principal envia (1 clique, sem
   busca). Demais fontes: EQUIPE (usuarios.telefone, preenchido em
   Configurações › Perfil), CONVERSAS já carregadas no inbox, e número
   avulso digitado na hora. O envio é nativo nos dois transportes
   (Evolution sendContact / Cloud contacts).
   ================================================================ */
function CompartilharContatoModal({ equipe, conversas, aoFechar, aoEnviar }: {
  equipe: { nome: string; telefone: string }[];
  conversas: { nome: string; telefone: string }[];
  aoFechar: () => void;
  aoEnviar: (nome: string, telefone: string) => Promise<void>;
}) {
  const [busca, setBusca] = useState('');
  const [nomeAvulso, setNomeAvulso] = useState('');
  const [telAvulso, setTelAvulso] = useState('');
  const [busy, setBusy] = useState(false);
  const q = busca.trim().toLowerCase();
  const filtra = (l: { nome: string; telefone: string }[]) =>
    q ? l.filter((x) => x.nome.toLowerCase().includes(q) || (q.replace(/\D+/g, '') && x.telefone.includes(q.replace(/\D+/g, '')))) : l;
  // O padrão nunca é filtrado pela busca (é o atalho da casa) e some das outras listas p/ não duplicar.
  const semPadrao = (l: { nome: string; telefone: string }[]) => (CONTATO_PADRAO ? l.filter((x) => x.telefone !== CONTATO_PADRAO.telefone) : l);
  const eq = filtra(semPadrao(equipe));
  const cv = filtra(semPadrao(conversas)).slice(0, 30);
  const telAvulsoDig = telAvulso.replace(/\D+/g, '');
  const avulsoOk = nomeAvulso.trim().length > 1 && telAvulsoDig.length >= 10;
  const avulsoTocado = nomeAvulso.trim().length > 0 || telAvulsoDig.length > 0;
  const enviar = async (nome: string, telefone: string) => {
    if (busy) return;
    setBusy(true);
    try { await aoEnviar(nome, telefone); } finally { setBusy(false); }
  };
  return (
    <ModalV2
      aberto
      aoFechar={() => { if (!busy) aoFechar(); }}
      titulo="Compartilhar contato"
      largura={460}
      rodape={<>
        <BotaoSec mini disabled={busy} onClick={aoFechar}>Voltar</BotaoSec>
        {/* Botão principal = cartão PADRÃO enquanto ninguém digitar um contato avulso. Se o
            atendente começou a digitar, ele fica travado até o avulso estar completo — nunca
            envia o padrão "por engano" no lugar do que a pessoa estava escrevendo. */}
        <BotaoPrimario mini disabled={busy || (avulsoTocado && !avulsoOk) || (!CONTATO_PADRAO && !avulsoOk)}
          onClick={() => (avulsoOk ? enviar(nomeAvulso.trim(), telAvulsoDig) : CONTATO_PADRAO && enviar(CONTATO_PADRAO.nome, CONTATO_PADRAO.telefone))}>
          {busy ? 'Enviando…' : avulsoOk || !CONTATO_PADRAO ? 'Enviar contato' : `Enviar ${CONTATO_PADRAO.nome}`}
        </BotaoPrimario>
      </>}
    >
      <p className="p-modal-msg">O cliente recebe como cartão de contato nativo do WhatsApp, pronto para salvar.</p>
      {CONTATO_PADRAO && (<>
        <div className="ctp-sec">Padrão do atendimento</div>
        <div className="ctp-item ctp-padrao">
          <span className="ct-av" aria-hidden>{initials(CONTATO_PADRAO.nome)}</span>
          <span className="ct-inf">
            <span className="ct-nm">{CONTATO_PADRAO.nome}</span>
            <span className="ct-tel num">+{CONTATO_PADRAO.telefone}</span>
          </span>
          <BotaoMini disabled={busy} onClick={() => enviar(CONTATO_PADRAO.nome, CONTATO_PADRAO.telefone)}>Enviar</BotaoMini>
        </div>
      </>)}
      <input className="inp" placeholder="Buscar por nome ou número…" value={busca} onChange={(e) => setBusca(e.target.value)} />
      <div className="ctp-lista">
        {eq.length > 0 && <div className="ctp-sec">Equipe</div>}
        {eq.map((u) => (
          <div className="ctp-item" key={'e' + u.telefone}>
            <span className="ct-av" aria-hidden>{initials(u.nome)}</span>
            <span className="ct-inf"><span className="ct-nm">{u.nome}</span><span className="ct-tel num">+{u.telefone}</span></span>
            <BotaoMini disabled={busy} onClick={() => enviar(u.nome, u.telefone)}>Enviar</BotaoMini>
          </div>
        ))}
        {equipe.length === 0 && (
          <div className="ctp-vazio">Nenhum atendente com telefone cadastrado — cada um pode preencher o seu em Configurações › Perfil.</div>
        )}
        {cv.length > 0 && <div className="ctp-sec">Conversas</div>}
        {cv.map((c) => (
          <div className="ctp-item" key={'c' + c.telefone}>
            <span className="ct-av" aria-hidden>{initials(c.nome)}</span>
            <span className="ct-inf"><span className="ct-nm">{c.nome}</span><span className="ct-tel num">+{c.telefone}</span></span>
            <BotaoMini disabled={busy} onClick={() => enviar(c.nome, c.telefone)}>Enviar</BotaoMini>
          </div>
        ))}
      </div>
      <div className="ctp-sec">Ou digite um contato</div>
      <div className="ctp-avulso">
        <input className="inp" placeholder="Nome" value={nomeAvulso} maxLength={120} onChange={(e) => setNomeAvulso(e.target.value)} />
        <input className="inp num" placeholder="DDI + DDD + número (ex.: 5551999990000)" value={telAvulso} onChange={(e) => setTelAvulso(e.target.value)} />
      </div>
    </ModalV2>
  );
}
