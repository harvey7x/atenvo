import { AllanaCarregando } from '@/v2/components/MascoteAllana';
import { Suspense, type ReactNode } from 'react';
// lazy com auto-recarga: chunk que sumiu após deploy novo força 1 reload (recargaChunk.ts)
import { lazyComRecarga as lazy } from '@/lib/recargaChunk';
import { createBrowserRouter, createHashRouter, RouterProvider, Navigate, Outlet, useParams, type RouteObject } from 'react-router-dom';
import { lerCapsula } from '@/v2/lib/capsulaAlfa';
import { isRevizaMode } from '@/lib/supabase';
import { DESTINO_PADRAO_V2 } from '@/v2/destino';
import { temRecurso, type Recurso } from '@/v2/data/config/recursos';
// v1 — preservado APENAS em /v1/* como fallback técnico (sem link na interface). Nada é deletado.
// Guardas do v1 ficam estáticas: são minúsculas e só usam os contextos que já estão no entry.
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { RequireRole } from '@/components/RequireRole';
// CSS dos componentes v1 REUSADOS dentro do v2 (Modal, MediaComposer, AudioRecorder, ficha
// judicial, RelacionamentoContatoBox): ficam no CSS de ENTRADA, nesta ordem, de propósito.
// Os overrides do v2 (componentes.css, o reset `.v2 *` do base.css) vencem por VIR DEPOIS
// com a mesma especificidade; se este CSS fosse junto com o chunk lazy, entraria no <head>
// DEPOIS do CSS do v2 e o v1 voltaria a ganhar (padding/hover do tema claro). NÃO remover.
import '@/components/Modal.css';
import '@/components/MediaComposer.css';
import '@/components/AudioRecorder.css';
import '@/components/FichaJudicialModal.css';
import '@/components/RelacionamentoContatoBox.css';
import { Cobrancas } from '@/pages/Cobrancas';
// Páginas e shell do v1 SOB DEMANDA (perf 20/10): antes eram import estático e arrastavam o v1
// inteiro (JS ~845 kB + ~340 kB de CSS de página) para o bundle de entrada de TODA rota. Agora
// o v1 é UM chunk (src/pages/rotasV1.ts) que só baixa ao abrir /v1/*; o import() é cacheado,
// então as várias rotas abaixo compartilham o mesmo download. O lazy precisa de { default }.
// ATENÇÃO: CSS de página do v1 (src/pages/*.css) não vem mais no entry — classe dele usada
// no v2 tem que morar no CSS do próprio componente (ex.: .atv-lightbox → MediaComposer.css).
const v1 = () => import('@/pages/rotasV1');
const AppShell = lazy(() => v1().then((m) => ({ default: m.AppShell })));
const Login = lazy(() => v1().then((m) => ({ default: m.Login })));
const RedefinirSenha = lazy(() => v1().then((m) => ({ default: m.RedefinirSenha })));
const AlterarSenha = lazy(() => v1().then((m) => ({ default: m.AlterarSenha })));
const DefinirSenha = lazy(() => v1().then((m) => ({ default: m.DefinirSenha })));
const WhatsApp = lazy(() => v1().then((m) => ({ default: m.WhatsApp })));
const Facebook = lazy(() => v1().then((m) => ({ default: m.Facebook })));
const Kanban = lazy(() => v1().then((m) => ({ default: m.Kanban })));
// Presencial preservado no código (src/pages/Agendamentos.tsx), fora da navegação — a rota
// /agendamentos foi reaproveitada para a central de Agendamentos de Mensagens (Fase 2B).
const AgendamentosMensagens = lazy(() => v1().then((m) => ({ default: m.AgendamentosMensagens })));
const Relacionamento = lazy(() => v1().then((m) => ({ default: m.Relacionamento })));
const Scripts = lazy(() => v1().then((m) => ({ default: m.Scripts })));
const Integracoes = lazy(() => v1().then((m) => ({ default: m.Integracoes })));
const Relatorios = lazy(() => v1().then((m) => ({ default: m.Relatorios })));
const Configuracoes = lazy(() => v1().then((m) => ({ default: m.Configuracoes })));
const PlanoUso = lazy(() => v1().then((m) => ({ default: m.PlanoUso })));
const Maturacao = lazy(() => v1().then((m) => ({ default: m.Maturacao })));

// ===== Redesign Platina (design-ref/CONTRATO.md): AGORA as rotas OFICIAIS. Tudo sob demanda. =====
const CobrancasV2 = lazy(() => import('@/v2/pages/Cobrancas'));
const AppShellV2 = lazy(() => import('@/v2/shell/AppShellV2'));
const LoginV2 = lazy(() => import('@/v2/pages/Login'));
const ProgressMetricCardDemo = lazy(() => import('@/components/progress-metric-card-demo'));
const NaoEncontradaV2 = lazy(() => import('@/v2/pages/NaoEncontrada'));
const RequireAuthV2 = lazy(() => import('@/v2/guards/RequireAuthV2'));
const RequireRoleV2 = lazy(() => import('@/v2/guards/RequireRoleV2'));
const SoAdminV1 = lazy(() => import('@/v2/guards/SoAdminV1'));
const PlanoUsoV2 = lazy(() => import('@/v2/pages/PlanoUso'));
const FerramentasV2 = lazy(() => import('@/v2/pages/Ferramentas'));
const AgendamentosV2 = lazy(() => import('@/v2/pages/Agendamentos'));
const ScriptsV2 = lazy(() => import('@/v2/pages/Scripts'));
const SimuladorV2 = lazy(() => import('@/v2/pages/Simulador'));
const DashboardV2 = lazy(() => import('@/v2/pages/Dashboard'));
const ConfiguracoesV2 = lazy(() => import('@/v2/pages/Configuracoes'));
const ConfigAmbienteV2 = lazy(() => import('@/v2/pages/config/ConfigAmbiente'));
const IaV2 = lazy(() => import('@/v2/pages/Ia'));
const RecuperacaoV2 = lazy(() => import('@/v2/pages/Recuperacao'));
const PendenciasV2 = lazy(() => import('@/v2/pages/Pendencias'));
// Fila da Iris (etapa 1, 11/11): SÓ o visual com dados fictícios — a página só abre no modo demonstração
const FilaIrisV2 = lazy(() => import('@/v2/pages/FilaIris'));
const PortabilidadesV2 = lazy(() => import('@/v2/pages/Portabilidades'));
const PresenciaisV2 = lazy(() => import('@/v2/pages/Presenciais'));
const ChatEquipeV2 = lazy(() => import('@/v2/pages/ChatEquipe'));
const NovidadesV2 = lazy(() => import('@/v2/pages/Novidades'));
const InicioV2 = lazy(() => import('@/v2/pages/Inicio'));
const AreaAllanaV2 = lazy(() => import('@/v2/pages/AreaAllana'));
const TarefasV2 = lazy(() => import('@/v2/pages/Tarefas'));
const AgendaV2 = lazy(() => import('@/v2/pages/Agenda').then((m) => ({ default: () => <m.default /> })));
const LigacoesV2 = lazy(() => import('@/v2/pages/Ligacoes'));
const CorrecoesV2 = lazy(() => import('@/v2/pages/Correcoes'));
const AutomacoesV2 = lazy(() => import('@/v2/pages/Automacoes'));
const FluxosV2 = lazy(() => import('@/v2/pages/Fluxos'));
const ContatosV2 = lazy(() => import('@/v2/pages/Contatos'));
const FormularioPublico = lazy(() => import('@/v2/pages/publico/FormularioPublico'));
const DisparoV2 = lazy(() => import('@/v2/pages/Disparo'));
const RelatoriosV2 = lazy(() => import('@/v2/pages/Relatorios'));
const IntegracoesV2 = lazy(() => import('@/v2/pages/Integracoes'));
const KanbanV2 = lazy(() => import('@/v2/pages/Kanban'));
const PosVendaV2 = lazy(() => import('@/v2/pages/PosVenda'));
const RemarketingHenriqueV2 = lazy(() => import('@/v2/pages/RemarketingHenrique'));
const SupervisaoV2 = lazy(() => import('@/v2/pages/Supervisao'));
const GateWhatsApp = lazy(() => import('@/v2/mobile/GateWhatsApp'));
const ManutencaoV2 = lazy(() => import('@/v2/pages/Manutencao'));
const VitrineV2 = lazy(() => import('@/v2/pages/Vitrine'));
const RedefinirSenhaV2 = lazy(() => import('@/v2/pages/RedefinirSenha'));
const CoexistenciaV2 = lazy(() => import('@/v2/pages/Coexistencia'));
const DefinirSenhaV2 = lazy(() => import('@/v2/pages/DefinirSenha'));
const AlterarSenhaV2 = lazy(() => import('@/v2/pages/AlterarSenha'));

// Instância Reviza: só existe /cobrancas/* — qualquer rota de Atendimento (v1, mobile) redireciona.
function RevizaGate({ children }: { children: ReactNode }) {
  return isRevizaMode ? <Navigate to="/cobrancas/painel" replace /> : <>{children}</>;
}
function Lz({ children }: { children: ReactNode }) {
  // 14/12 (dono): a tela abrindo mostra o símbolo da Allana carregando, não um branco
  return <Suspense fallback={<div className="alc-tela" role="status" aria-live="polite"><div><AllanaCarregando /><span>Carregando a tela…</span></div></div>}>{children}</Suspense>;
}
// tela que depende de uma peça do servidor (config/recursos.ts): sem ela nesta instalação, volta ao WhatsApp
function ComRecurso({ r, children }: { r: Recurso; children: ReactNode }) {
  return temRecurso(r) ? <>{children}</> : <Navigate to="/whatsapp" replace />;
}

// Compat: o deep-link do chat de celular antigo (/m/<conversa>) abre a mesma conversa no Atendimento.
function RedirDeM() {
  const { conversaId } = useParams();
  return <Navigate to={conversaId ? `/whatsapp?conversa=${encodeURIComponent(conversaId)}` : '/whatsapp'} replace />;
}

// Compat: bookmarks do preview antigo (/v2/<x>) caem na rota oficial equivalente (/<x>).
function RedirDeV2() {
  const { '*': resto } = useParams();
  return <Navigate to={'/' + (resto ?? '')} replace />;
}

const routes: RouteObject[] = [
  // ============ ROTAS OFICIAIS = Platina (o corte) ============
  { path: '/login', element: <Lz><LoginV2 /></Lz> },
  // demonstração do card de métrica (dono 14/11), página inteira e só fora da produção (dev e prévia)
  ...(import.meta.env.DEV || import.meta.env.VITE_PREVIA === 'true'
    ? [{ path: '/progress-metric-card', element: <Lz><ProgressMetricCardDemo /></Lz> }]
    : []),
  { path: '/redefinir-senha', element: <Lz><RedefinirSenhaV2 /></Lz> },
  // formulário de captação (26/11): a página que o CLIENTE abre, sem login (Automações › Formulários)
  { path: '/f/:slug', element: <Lz><FormularioPublico /></Lz> },
  { path: '/definir-senha', element: <Lz><DefinirSenhaV2 /></Lz> },
  {
    element: <Lz><RequireAuthV2 /></Lz>,
    children: [
      // troca de senha obrigatória: fora do shell (sem navegação); o guard força vir para cá.
      { path: 'alterar-senha', element: <Lz><AlterarSenhaV2 /></Lz> },
      // CELULAR (dono 03/12: "exatamente as mesmas funcionalidades do notebook"): o chat simplificado de /m
      // SAIU da navegação — o celular usa o sistema inteiro (a casca com a barra de abas embaixo e o
      // Atendimento completo em modo "um painel por vez"). Os endereços antigos (/m e /m/<conversa>, a tela
      // inicial do app instalado) caem no WhatsApp. Os arquivos de src/v2/mobile seguem no repositório.
      { path: 'm', element: <Navigate to="/whatsapp" replace /> },
      { path: 'm/:conversaId', element: <RedirDeM /> },
      {
        element: <Lz><AppShellV2 /></Lz>,
        children: [
          // Home: entra pelo WhatsApp (entrada do v1) — decisão de escopo do dono.
          // Reviza: entra pela Cobrança (o coração dela); quem é só do Atendimento o shell leva ao WhatsApp.
          // formato cápsula (14/12): entra pelo Início, como na referência
          { index: true, element: <Navigate to={isRevizaMode ? (lerCapsula() ? '/inicio' : DESTINO_PADRAO_V2) : '/whatsapp'} replace /> },
          // Início (formato cápsula, 14/12): atalhos do dia, a Allana e o que mudou
          { path: 'inicio', element: <Lz><InicioV2 /></Lz> },
          // ÁREA DA ALLANA (18/12, como na Reviza): a Visão geral do Atenvo + as telas dela num quadro (recurso 'allana'; administrador e supervisor, que só vê as telas do Atenvo)
          { path: 'allana/*', element: <ComRecurso r="allana"><Lz><RequireRoleV2 role={['admin', 'gestor']}><AreaAllanaV2 /></RequireRoleV2></Lz></ComRecurso> },
          // Visibilidade (22/10, pedido do dono): só o admin vê a carteira de todos — as telas de
          // GESTÃO (visão da equipe inteira) ficam só para ele: Dashboard, Relatórios, Recuperação,
          // Disparo e Cobranças. As de trabalho (inbox, Kanban, Contatos…) mostram só os clientes de cada um.
          { path: 'dashboard', element: <Lz><DashboardV2 /></Lz> }, // 15/12 (dono): liberado para toda a equipe
          { path: 'whatsapp', element: <Lz><GateWhatsApp /></Lz> },
          { path: 'facebook', element: <Lz><ManutencaoV2 area="Facebook" /></Lz> },
          { path: 'relacionamento', element: <Lz><ManutencaoV2 area="Relacionamento" /></Lz> },
          { path: 'kanban', element: <Lz><KanbanV2 /></Lz> },
          // Pós-venda VOLTOU (dono 19/11) como atendimento separado só dos clientes fechados:
          // é o mesmo inbox do WhatsApp em modo 'posvenda'. O painel antigo (KPIs + carteira)
          // segue vivo por URL, fora do menu.
          { path: 'pos-venda', element: <Lz><GateWhatsApp modo="posvenda" /></Lz> },
          { path: 'pos-venda/painel', element: <Lz><PosVendaV2 /></Lz> },
          // Remarketing do HENRIQUE (dono 28/11): o painel + as conversas dele (o mesmo inbox em modo 'remarketing',
          // fora do WhatsApp). A página antiga Remarketing.tsx (Central de Operações) segue fora do menu/rota.
          { path: 'remarketing', element: <Lz><RemarketingHenriqueV2 /></Lz> },
          { path: 'remarketing/conversas', element: <Lz><GateWhatsApp modo="remarketing" /></Lz> },
          { path: 'agendamentos', element: <Lz><AgendamentosV2 /></Lz> },
          // Presenciais (dono 29/10): calendário dos atendimentos presenciais + aviso no grupo
          { path: 'presenciais', element: <Lz><PresenciaisV2 /></Lz> },
          // Chat da equipe (dono 25/11): conversa entre colegas; sem o recurso 'chat-equipe' a tela volta ao WhatsApp
          { path: 'chat-equipe', element: <Lz><ChatEquipeV2 /></Lz> },
          // O que mudou (25/11): as novidades do sistema, cada uma com o botão que leva até ela
          { path: 'novidades', element: <Lz><NovidadesV2 /></Lz> },
          // Correções (dono 17/12): a equipe registra o erro do sistema ou da Allana (só no Atenvo)
          { path: 'correcoes', element: isRevizaMode ? <Navigate to="/whatsapp" replace /> : <Lz><CorrecoesV2 /></Lz> },
          // Tarefas da equipe (25/11): lista e quadro, prazo, prioridade, responsável e subtarefas (recurso 'tarefas')
          { path: 'tarefas', element: <ComRecurso r="tarefas"><Lz><TarefasV2 /></Lz></ComRecurso> },
          // Agenda (26/11, igual ao sistema que a Reviza usava antes): dia, semana, mês e lista (recurso 'agenda')
          // 16/12 (dono): no Atenvo a Agenda virou a tela Ligações (a fila do dia, o calendário e o controle); o endereço é o mesmo
          { path: 'agenda', element: <ComRecurso r="agenda"><Lz>{isRevizaMode ? <AgendaV2 /> : <LigacoesV2 />}</Lz></ComRecurso> },
          // Atendimento › Automações (26/11): Sequências e Automação por palavras
          { path: 'automacoes/:secao?', element: <ComRecurso r="automacoes"><Lz><AutomacoesV2 /></Lz></ComRecurso> },
          { path: 'recuperacao', element: <Lz><RequireRoleV2 role="admin"><RecuperacaoV2 /></RequireRoleV2></Lz> },
          { path: 'pendencias', element: <Lz><PendenciasV2 /></Lz> },
          { path: 'fila-iris', element: <Lz><FilaIrisV2 /></Lz> },
          { path: 'portabilidades', element: <Lz><PortabilidadesV2 /></Lz> },
          // Manual de vendas SAIU do sistema (dono 29/10: "não precisa mais ter") — link antigo cai no WhatsApp
          { path: 'manual', element: <Navigate to="/whatsapp" replace /> },
          { path: 'disparo', element: <Lz><RequireRoleV2 role="admin"><DisparoV2 /></RequireRoleV2></Lz> },
          { path: 'contatos', element: <Lz><ContatosV2 /></Lz> },
          { path: 'scripts', element: <Lz><ScriptsV2 /></Lz> },
          { path: 'simulador', element: <Lz><SimuladorV2 /></Lz> },
          // Cobranças saiu do sistema (dono 22/10) — links antigos caem no inbox (o Dashboard
          // é só do admin desde a visibilidade de 22/10; o inbox todo mundo vê)
          { path: 'cobrancas', element: <Navigate to="/cobrancas/painel" replace /> },
          { path: 'cobrancas/:secao', element: <Lz><CobrancasV2 /></Lz> },
          { path: 'ferramentas', element: <Navigate to="/ferramentas/unificador" replace /> },
          { path: 'ferramentas/:tool', element: <Lz><FerramentasV2 /></Lz> },
          { path: 'relatorios', element: <Lz><RequireRoleV2 role="admin"><RelatoriosV2 /></RequireRoleV2></Lz> },
          { path: 'integracoes', element: <Lz><IntegracoesV2 /></Lz> },
          // Maturação DESCONTINUADA (Evolution restrito pela Meta): rota → placeholder "descontinuada".
          // Página Maturacao.tsx preservada (não deletada), só fora do menu/rota — reversível.
          { path: 'maturacao', element: <Lz><ManutencaoV2 area="Maturação" descontinuada /></Lz> },
          // Central de Avisos (ex-Radar de Atendimento) SAIU do sistema (dono 19/11): link antigo cai no WhatsApp.
          // Página Guardiao.tsx preservada (não deletada), só fora do menu/rota — reversível.
          { path: 'radar', element: <Navigate to="/whatsapp" replace /> },
          // Painel da Equipe (Gestão, 29/10): um celular por atendente, somente leitura (só admin).
          // Nome interno dos arquivos segue "supervisao" (Supervisao.tsx, data/supervisao.ts).
          { path: 'equipe', element: <Lz><RequireRoleV2 role="admin"><SupervisaoV2 /></RequireRoleV2></Lz> },
          { path: 'ia', element: <Lz><RequireRoleV2 role="admin"><IaV2 /></RequireRoleV2></Lz> },
          { path: 'fluxos', element: <Lz><RequireRoleV2 role="admin"><FluxosV2 /></RequireRoleV2></Lz> },
          { path: 'configuracoes', element: <Lz><ConfiguracoesV2 /></Lz> },
          // AMBIENTE CONFIGURAÇÕES da Reviza (22/11): /config/<seção> — WhatsApp, Usuários e acessos, Registros, Minha conta
          { path: 'config', element: <Lz><ConfigAmbienteV2 /></Lz> },
          { path: 'config/:secao', element: <Lz><ConfigAmbienteV2 /></Lz> },
          { path: 'config/:secao/:servico', element: <Lz><ConfigAmbienteV2 /></Lz> },
          { path: 'plano-uso', element: <Lz><RequireRoleV2 role="admin"><PlanoUsoV2 /></RequireRoleV2></Lz> },
          // Coexistência (Embedded Signup da Meta): rota escondida, sem link no menu.
          { path: 'coexistencia', element: <Lz><RequireRoleV2 role="admin"><CoexistenciaV2 /></RequireRoleV2></Lz> },
        ],
      },
    ],
  },

  // ============ v1 preservado em /v1/* (fallback técnico, sem link; nada deletado) ============
  {
    path: '/v1',
    element: <RevizaGate><Outlet /></RevizaGate>,
    children: [
      { path: 'login', element: <Lz><Login /></Lz> },
      { path: 'redefinir-senha', element: <Lz><RedefinirSenha /></Lz> },
      { path: 'definir-senha', element: <Lz><DefinirSenha /></Lz> },
      {
        element: <ProtectedRoute />,
        children: [
          { path: 'alterar-senha', element: <Lz><AlterarSenha /></Lz> },
          {
            // visibilidade (22/10): o v1 não tem o recorte por responsável — só o admin entra
            element: <Lz><SoAdminV1><AppShell /></SoAdminV1></Lz>,
            children: [
              { index: true, element: <Navigate to="/v1/whatsapp" replace /> },
              { path: 'whatsapp', handle: { title: 'WhatsApp', subtitle: 'Caixa de atendimento do WhatsApp.', fullBleed: true }, element: <Lz><WhatsApp /></Lz> },
              { path: 'facebook', handle: { title: 'Facebook', subtitle: 'Caixa de atendimento do Messenger e Facebook.', fullBleed: true }, element: <Lz><Facebook /></Lz> },
              { path: 'kanban', handle: { title: 'Kanban', subtitle: 'Funil comercial em colunas.', fullBleed: true }, element: <Lz><Kanban /></Lz> },
              { path: 'agendamentos', handle: { title: 'Agendamentos de Mensagens', subtitle: 'Acompanhe mensagens programadas, enviadas, falhas e canceladas.', fullBleed: true }, element: <Lz><AgendamentosMensagens /></Lz> },
              { path: 'relacionamento', handle: { title: 'Relacionamento', subtitle: 'Réguas leves de relacionamento e nutrição — ativadas manualmente por cliente.', fullBleed: true }, element: <Lz><Relacionamento /></Lz> },
              { path: 'scripts', handle: { title: 'Scripts', subtitle: 'Biblioteca de scripts e mídias.', fullBleed: true }, element: <Lz><Scripts /></Lz> },
              { path: 'cobrancas', handle: { title: 'Cobranças', subtitle: 'Cobranças que sua organização faz aos próprios clientes.', fullBleed: true }, element: <Cobrancas /> },
              { path: 'integracoes', handle: { title: 'Integrações', subtitle: 'Conecte, configure e monitore os serviços externos utilizados pela sua operação.', fullBleed: true }, element: <Lz><Integracoes /></Lz> },
              { path: 'relatorios', handle: { title: 'Relatórios', subtitle: 'Desempenho do atendimento e das cobranças.', fullBleed: true }, element: <Lz><Relatorios /></Lz> },
              { path: 'configuracoes', handle: { title: 'Configurações', subtitle: 'Conta, equipe, notificações e canais já conectados.', fullBleed: true }, element: <Lz><Configuracoes /></Lz> },
              { path: 'maturacao', handle: { title: 'Maturação de Números', subtitle: 'Aquecimento de chips de WhatsApp — isolado do atendimento.' }, element: <Lz><RequireRole role="admin"><Maturacao /></RequireRole></Lz> },
              { path: 'plano-uso', handle: { title: 'Plano e uso', subtitle: 'Assinatura, consumo e contratação de adicionais da sua organização.' }, element: <Lz><RequireRole role="admin"><PlanoUso /></RequireRole></Lz> },
            ],
          },
        ],
      },
    ],
  },

  // Vitrine dos componentes (aprovação da tradução dark/light) — standalone, sem shell
  { path: '/v2/vitrine', element: <Lz><VitrineV2 /></Lz> },

  // compat de bookmarks do preview antigo
  { path: '/v2/*', element: <RedirDeV2 /> },

  // 404 — o mundo Platina é o oficial
  { path: '*', element: <Lz><NaoEncontradaV2 /></Lz> },
];

// Hash router quando aberto como arquivo local (file://); browser router quando hospedado.
const useHash = typeof window !== 'undefined' && window.location.protocol === 'file:';
const router = (useHash ? createHashRouter : createBrowserRouter)(routes);

export default function App() {
  return <RouterProvider router={router} />;
}
