import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useOrg } from '@/context/OrgContext';
import { useAuth } from '@/context/AuthContext';
import { WA_REAL, useWaCanais } from '@/data/whatsapp';
import { useFbStatus } from '@/data/facebook';
import { useStatusDefs, useEtiquetas, useAtendimentoActions } from '@/data/atendimento';
import {
  CFG_REAL, useMeuPerfil, useSalvarPerfil, salvarAvatar, subirAvatar, urlAvatar,
  useOrgFull, useSalvarOrg, useEquipe, useEquipeActions, useContatosBuscaCfg,
  type ConviteResultado, type ConvidarInput, type EquipeData, type MeuPerfil, type OrgFull,
  usePreferencias, useSalvarPreferencias, type Prefs, PREFS_PADRAO,
  useConfigAtendimento, useSalvarConfigAtendimento, type ConfigAtendimento, ATEND_PADRAO,
  traduzCfg,
} from '@/data/configuracoes';
import { DEMO_MODE } from '@/lib/demo';
import { isRevizaMode } from '@/lib/supabase';
import { AbaUsuarios } from './RevizaUsuarios';
import { usePapel } from '../data/cobranca/sessao';
import { PALETA_CORES, podeGerenciarAtendimento, type StatusDef } from '@/types/atendimento';
import { resetDemonstracao, solicitarTrocaEmail } from '../services/conta';
import { criarRaizPortalV2 } from '../components/portal';
import { tempoCelula } from '../lib/tempo';
import { formatarTelefone } from '../lib/telefone';
import { assinarModoPerf, lerModoPerf, salvarModoPerf, type ModoPerf } from '../lib/perf';
import {
  BadgeStatus, BotaoMini, BotaoPrimario, BotaoSec, CardVidro, ConfirmDialogV2, DrawerV2,
  EstadoErro, Input, LinhaToggle, ModalV2, Segmentado, Skeleton, type TomStatus,
} from '../components';
import './configuracoes.css';
import './usuarios-allana.css';
import { AcoesNoTopo, MenuMais, type ItemMenu } from './comunicacao/MenuMais';

/* ------------------------------------------------------------------
   Configurações v2 — anatomia cfg do mockup (pg-config: nav interna
   à esquerda + painel de vidro), abas REAIS do v1 (decisão registrada):
   Conta / Equipe / Canais / Atendimento / Notificações / Preferências.
   Funcional de src/pages/Configuracoes.tsx (somente leitura); chamadas
   que eram inline lá viraram src/v2/services/conta.ts. Tema NÃO é
   exposto (Platina é tema único — precedente do login); a preferência
   salva fica intacta até o corte.
   ------------------------------------------------------------------ */

const TABS = [
  { id: 'conta', label: 'Conta' }, { id: 'equipe', label: 'Equipe' }, { id: 'canais', label: 'Canais e integrações' },
  { id: 'atendimento', label: 'Atendimento' }, { id: 'notif', label: 'Notificações' }, { id: 'prefs', label: 'Preferências' },
];
/* REVIZA (dono 11/11: "em configurações, criar usuários que nem na Reviza — criar, excluir, mudar de senha"):
   a aba Equipe do Atenvo (convites por e-mail) dá lugar aos Usuários da Reviza — a MESMA tela de
   Cobranças → Usuários, com os ambientes de cada pessoa. Só o administrador vê. */
const TABS_REVIZA = TABS.flatMap((t) => (t.id === 'equipe' ? [{ id: 'usuarios', label: 'Usuários' }] : [t]));
const TAB_IDS = [...TABS.map((t) => t.id), 'usuarios'];
const PAPEL_LABEL: Record<string, string> = { admin: 'Administrador', supervisor: 'Supervisor', atendente: 'Atendente' };
const STATUS_LABEL: Record<string, string> = { ativo: 'Ativo', inativo: 'Inativo', convidado: 'Convite pendente', pendente: 'Convite pendente', expirado: 'Convite expirado' };
const WA_ST: Record<string, { t: string; tom: TomStatus }> = {
  conectado: { t: 'Conectado', tom: 'ok' }, sincronizando: { t: 'Sincronizando', tom: 'atencao' },
  desconectado: { t: 'Desconectado', tom: 'neutro' }, atencao: { t: 'Atenção', tom: 'atencao' }, erro: { t: 'Erro', tom: 'erro' },
};
const TIPO_ORIGEM: Record<string, string> = { trafego: 'Tráfego', ura: 'URA', organico: 'Orgânico', indicacao: 'Indicação', campanha: 'Campanha', parceiro: 'Parceiro', outro: 'Outro' };
const DIAS_SEMANA = [{ i: 0, l: 'Dom' }, { i: 1, l: 'Seg' }, { i: 2, l: 'Ter' }, { i: 3, l: 'Qua' }, { i: 4, l: 'Qui' }, { i: 5, l: 'Sex' }, { i: 6, l: 'Sáb' }];

/* cada aviso pertence a um ambiente (crítica 12/11: opções da Cobrança apareciam dentro do Atendimento) —
   a tela agrupa por ambiente e mostra só os grupos a que a pessoa tem acesso */
type AmbNotif = 'atendimento' | 'cobrancas' | 'geral';
const NOTIF_EMAIL: { k: string; t: string; d: string; amb: AmbNotif; soAtenvo?: boolean }[] = [
  { k: 'novos_leads', t: 'Novos contatos e leads', d: 'Receba um e-mail quando um novo contato entrar.', amb: 'atendimento' },
  { k: 'sem_resposta', t: 'Mensagens não respondidas', d: 'Resumo de mensagens de clientes sem resposta.', amb: 'atendimento' },
  { k: 'cobrancas_vencendo', t: 'Cobranças vencendo', d: 'Avisos de parcelas próximas do vencimento.', amb: 'cobrancas' },
  { k: 'resumo_diario', t: 'Resumo diário', d: 'Um panorama do dia enviado de manhã.', amb: 'geral' },
  { k: 'convite_aceito', t: 'Convite aceito', d: 'Aviso quando alguém aceitar um convite.', amb: 'geral', soAtenvo: true },
];
const NOTIF_APP: { k: string; t: string; d: string; amb: AmbNotif; soAtenvo?: boolean }[] = [
  { k: 'push', t: 'Notificações push', d: 'Alertas em tempo real na plataforma.', amb: 'geral' },
  { k: 'som', t: 'Som de notificação', d: 'Toque sonoro ao receber atendimento.', amb: 'geral' },
  { k: 'aguardando', t: 'Cliente aguardando atendimento', d: 'Destaque quando alguém espera resposta.', amb: 'atendimento' },
  { k: 'novos_membros', t: 'Novos membros na equipe', d: 'Aviso quando alguém entrar na equipe.', amb: 'geral' },
  { k: 'cobrancas', t: 'Cobranças', d: 'Alertas de cobranças e pagamentos.', amb: 'cobrancas' },
  { k: 'mencoes', t: 'Menções e atribuições', d: 'Quando você for atribuído a um atendimento.', amb: 'atendimento' },
];
const ROTULO_AMB_NOTIF: Record<AmbNotif, string> = { atendimento: 'Atendimento', cobrancas: 'Cobranças', geral: 'Geral' };

/* avatar com iniciais (sem cores por nome do v1: platina neutro; foto quando houver) */
function iniciais(n: string) { const p = (n || '').trim().split(/\s+/); return ((p[0]?.[0] || '') + (p[1]?.[0] || '')).toUpperCase() || '?'; }
const Av = ({ n, src }: { n: string; src?: string | null }) => (
  <span className={src ? 'cfa-av foto' : 'cfa-av'} style={src ? { backgroundImage: `url(${src})` } : undefined} aria-hidden>{iniciais(n)}</span>
);

/* ícones na família de traço do shell */
const Ic = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
);
const IcUp = () => <Ic><path d="m6 15 6-6 6 6" /></Ic>;
const IcDown = () => <Ic><path d="m6 9 6 6 6-6" /></Ic>;
const IcLixo = () => <Ic><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></Ic>;
const IcEstrela = () => <Ic><path d="m12 3 2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 17.9 6.1 20l1.3-6.2-4.7-4.3 6.3-.7z" /></Ic>;
const IcWa = () => <Ic><path d="M21 11.5a8.4 8.4 0 01-9 8.4 8.9 8.9 0 01-3.8-.8L3 20l1-4.9a8.3 8.3 0 01-1-4A8.4 8.4 0 0112 3a8.4 8.4 0 019 8.5z" /></Ic>;
const IcFb = () => <Ic><path d="M12 3a8.5 8.5 0 00-6.4 14.1L5 20l3-.8A8.5 8.5 0 1012 3z" /><path d="M7.6 13.6l3.1-3.3 2.2 2.1 3.5-3.6" /></Ic>;

type Aviso = { tom: 'ok' | 'erro'; texto: string } | null;

/* ---------- modo demonstração: seed em memória (CFG_REAL=false) ---------- */
interface SeedCfg {
  perfil: MeuPerfil; avatarDataUrl: string | null; org: OrgFull; equipe: EquipeData;
  prefs: Prefs; cfgAt: ConfigAtendimento;
  canais: { id: string; alias: string; numero: string | null; status: string; origemTipo: string | null; gestorNome: string | null }[];
  fb: { id: string; pagina_id: string; pagina_nome: string | null; estado: string }[];
  contatos: { id: string; nome: string; telefone: string | null }[];
}
/** Reviza: papel de verdade (profiles.papel) → rótulo da tela — o currentOrg.role só sabe admin/gestor/atendente */
const ROTULO_PAPEL_REVIZA: Record<string, string> = { admin: 'Administrador', gestor: 'Gestor', comercial: 'Comercial', financeiro: 'Financeiro', cadastro: 'Cadastro', atendente: 'Atendente' };
/** Reviza: o login é o "usuário" (a conta é usuario@reviza.local — o domínio não aparece) */
const loginReviza = (email: string | null | undefined) => String(email ?? '').replace(/@reviza\.local$/i, '');
/** Reviza: os dados de exemplo com a empresa (ALFA GROUP) e a pessoa logada (nome, papel e usuário dela) */
function seedReviza(b: SeedCfg, nome: string | null, papel: string | null, email: string | null): SeedCfg {
  const quem = nome?.trim() || 'Administrador';
  const login = loginReviza(email) || quem.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/\s+/)[0] || 'admin';
  return {
    ...b,
    perfil: { ...b.perfil, nome: quem, email: login, cargo: (papel && ROTULO_PAPEL_REVIZA[papel]) || '' },
    org: { ...b.org, nome: 'ALFA GROUP', nomeFantasia: 'ALFA GROUP', email: 'contato@alfagroup.com.br' },
    canais: b.canais.map((c) => ({ ...c, gestorNome: c.gestorNome ? quem : null })),
    fb: b.fb.map((f) => ({ ...f, pagina_nome: 'ALFA GROUP' })),
  };
}
function seedCfg(): SeedCfg {
  const dia = 86_400_000; const agora = Date.now();
  const iso = (t: number) => new Date(t).toISOString();
  return {
    perfil: { id: 'u-demo', nome: 'Henrique Prado', email: 'henrique@empresademo.com.br', telefone: '(51) 99999-0000', cargo: 'Gestor de atendimento', avatarUrl: null },
    avatarDataUrl: null,
    org: { id: 'org_demo', nome: 'Empresa Demonstração Ltda', nomeFantasia: 'Empresa Demonstração', documento: '12.345.678/0001-90', telefone: '(51) 3333-4444', email: 'contato@empresademo.com.br', timezone: 'America/Sao_Paulo', moeda: 'BRL', logoUrl: null },
    equipe: {
      membros: [
        { usuario_id: 'u-demo', nome: 'Henrique Prado', email: 'henrique@empresademo.com.br', papel: 'admin', status: 'ativo', criado_em: iso(agora - 320 * dia), ultimo_acesso: iso(agora - 3_600_000) },
        { usuario_id: 'u-2', nome: 'Juliana Costa', email: 'juliana@empresademo.com.br', papel: 'supervisor', status: 'ativo', criado_em: iso(agora - 200 * dia), ultimo_acesso: iso(agora - 26 * 3_600_000) },
        { usuario_id: 'u-3', nome: 'Rafael Nunes', email: 'rafael@empresademo.com.br', papel: 'atendente', status: 'ativo', criado_em: iso(agora - 90 * dia), ultimo_acesso: iso(agora - 4 * dia) },
        { usuario_id: 'u-4', nome: 'Marcos Lima', email: 'marcos@empresademo.com.br', papel: 'atendente', status: 'inativo', criado_em: iso(agora - 150 * dia), ultimo_acesso: iso(agora - 60 * dia) },
      ],
      convites: [
        { id: 'cv-1', email: 'ana.souza@gmail.com', nome: 'Ana Souza', papel: 'atendente', status: 'pendente', expira_em: iso(agora + 5 * dia), criado_em: iso(agora - 2 * dia), convidado_por: 'u-demo' },
        { id: 'cv-2', email: 'pedro.silva@gmail.com', nome: null, papel: 'supervisor', status: 'expirado', expira_em: iso(agora - dia), criado_em: iso(agora - 9 * dia), convidado_por: 'u-demo' },
      ],
      vagas: { limite: 6, ativos: 3, pendentes: 1 },
    },
    prefs: { ...PREFS_PADRAO, notif_email: { novos_leads: true, cobrancas_vencendo: true }, notif_app: { push: true, som: true, aguardando: true, mencoes: true } },
    cfgAt: { ...ATEND_PADRAO, horario_inicio: '08:30', mensagem_fora_horario: 'Olá! Nosso atendimento é de segunda a sexta, das 8h30 às 18h. Retornaremos assim que possível.' },
    canais: [
      { id: 'ch-1', alias: 'Atendimento Principal', numero: '+55 51 98888-0001', status: 'conectado', origemTipo: 'trafego', gestorNome: 'Henrique Prado' },
      { id: 'ch-2', alias: 'Número de campanha', numero: '+55 51 97777-0002', status: 'desconectado', origemTipo: 'campanha', gestorNome: null },
    ],
    fb: [{ id: 'fb-1', pagina_id: 'pg-demo', pagina_nome: 'Empresa Demonstração', estado: 'conectado' }],
    contatos: [
      { id: 'c1', nome: 'Ana Souza', telefone: '+55 51 98111-2233' },
      { id: 'c2', nome: 'Antônio Pereira', telefone: '+55 51 98444-5566' },
      { id: 'c3', nome: 'Mariana Alves', telefone: null },
    ],
  };
}

/* AMBIENTE CONFIGURAÇÕES da Reviza (22/11): cada seção desta tela virou um item do menu do ambiente
   (/config/conta, /config/atendimento, /config/notificacoes, /config/preferencias). `abaFixa` mostra
   UMA seção, com o título dela e sem a lista de abas; o endereço antigo (/configuracoes) leva para lá. */
const ABA_PARA_CONFIG: Record<string, string> = { conta: 'conta', usuarios: 'usuarios', canais: 'whatsapp', atendimento: 'atendimento', notif: 'notificacoes', prefs: 'preferencias' };
const TITULO_ABA_FIXA: Record<string, string> = { equipe: 'Usuários e acessos', conta: 'Conta', atendimento: 'Regras do atendimento', notif: 'Notificações', prefs: 'Preferências' };

const SUB_ABA_FIXA: Record<string, string> = {
  equipe: 'Quem entra no sistema, com qual perfil, e os convites em aberto.',
  conta: 'Seus dados, a foto e o e-mail de acesso.',
  atendimento: 'Horários, distribuição e as regras de cada conversa.',
  notif: 'O que avisa você, por e-mail e no sistema.',
  prefs: 'Tema, desempenho e o jeito do sistema neste aparelho.',
};

export default function ConfiguracoesV2({ abaFixa }: { abaFixa?: string } = {}) {
  const { currentOrg } = useOrg();
  const { user } = useAuth();
  const navigate = useNavigate();
  const demo = !CFG_REAL;
  const podeGerenciar = podeGerenciarAtendimento(currentOrg.role); // admin/gestor(supervisor)
  const podeAdmin = currentOrg.role === 'admin';

  // deep-link ?tab= (sincroniza quando o param muda) e ?section= — paridade v1
  const [searchParams] = useSearchParams();
  const sectionParam = searchParams.get('section');
  const initialTab = searchParams.get('tab');
  // Reviza: o administrador abre direto nos Usuários (é o que esta tela ganhou); quem não é admin não tem a aba
  const abas = isRevizaMode ? TABS_REVIZA.filter((t) => t.id !== 'usuarios' || podeAdmin) : TABS;
  const abaPadrao = isRevizaMode && podeAdmin ? 'usuarios' : 'conta';
  const [tab, setTab] = useState(abaFixa ?? (initialTab && abas.some((t) => t.id === initialTab) ? initialTab : abaPadrao));
  useEffect(() => { if (initialTab && TAB_IDS.includes(initialTab) && abas.some((t) => t.id === initialTab)) setTab(initialTab); }, [initialTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const [aviso, setAviso] = useState<Aviso>(null);
  // o retorno FLUTUA (movimento.css .cfg-aviso) em vez de empurrar a página: sucesso sai
  // sozinho como o toast das pendências; erro fica até o ×
  useEffect(() => {
    if (!aviso || aviso.tom === 'erro') return;
    const t = setTimeout(() => setAviso(null), 4200);
    return () => clearTimeout(t);
  }, [aviso]);
  // Reviza: o shell só monta a página com o perfil já carregado — papel e nome de verdade no exemplo
  const sessaoR = usePapel().data;
  const [seed, setSeed] = useState<SeedCfg | null>(() => (demo ? (isRevizaMode ? seedReviza(seedCfg(), sessaoR?.nome ?? user?.name ?? null, sessaoR?.papel ?? null, user?.email ?? null) : seedCfg()) : null));

  // cascata de entrada roda UMA vez (carga da página); trocas de aba não re-animam
  const primeiraCarga = useRef(true);
  useEffect(() => { primeiraCarga.current = false; }, []);
  const anima = primeiraCarga.current;
  const abaInicial = useRef(tab).current;

  // troca de aba volta o palco ao topo (o scroll do shell persiste entre painéis)
  const raizRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (primeiraCarga.current) return;
    for (let el = raizRef.current?.parentElement; el; el = el.parentElement) {
      if (el.scrollTop > 0) el.scrollTo({ top: 0 });
    }
  }, [tab]);

  // Reviza: o endereço antigo abre a seção correspondente do ambiente Configurações
  if (isRevizaMode && !abaFixa) return <Navigate to={`/config/${ABA_PARA_CONFIG[initialTab ?? ''] ?? ''}`} replace />;

  return (
    <>
      {abaFixa ? (
        /* 14/12: o cabeçalho no desenho da Allana, igual ao das telas da Reviza */
        <div className="ph sobe cob-cab">
          <div>
            <span className="cob-olho"><i aria-hidden />Configurações</span>
            <h2>{TITULO_ABA_FIXA[abaFixa] ?? 'Configurações'}</h2>
            {SUB_ABA_FIXA[abaFixa] && <p className="cob-sub">{SUB_ABA_FIXA[abaFixa]}</p>}
          </div>
        </div>
      ) : (
        <div className="ph sobe">
          <div><h2>Configurações</h2></div>
        </div>
      )}

      {aviso && (
        <div key={aviso.tom + aviso.texto} className={aviso.tom === 'erro' ? 'aviso-inline cfg-aviso erro' : 'aviso-inline cfg-aviso'} role="status">
          {aviso.texto}
          <button type="button" onClick={() => setAviso(null)} aria-label="Fechar aviso">×</button>
        </div>
      )}

      {DEMO_MODE && podeAdmin && abaFixa !== 'equipe' && <DemoResetCard demo={demo} aoAvisar={setAviso} />}

      <div className={abaFixa ? 'cfg cfg-so' : 'cfg'} ref={raizRef}>
        {!abaFixa && <CardVidro sobe className="cfg-nav" atraso={0.08} role="tablist" aria-label="Seções de configurações">
          {abas.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'it on' : 'it'} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </CardVidro>}

        {/* paridade v1: as 6 seções ficam SEMPRE montadas e alternam por CSS —
            edições não salvas, filtros e menus sobrevivem à troca de aba */}
        <div>
          <section className={tab === 'conta' ? 'cfg-aba on' : 'cfg-aba'}>
            <PainelConta anima={anima && abaInicial === 'conta'} demo={demo} seed={seed} setSeed={setSeed} aoAvisar={setAviso} podeGerenciar={podeGerenciar} />
          </section>
          {isRevizaMode && podeAdmin && (
            <section className={tab === 'usuarios' ? 'cfg-aba on' : 'cfg-aba'}>
              <AbaUsuarios demo={false} gestor={podeAdmin} />
            </section>
          )}
          {!isRevizaMode && <section className={tab === 'equipe' ? 'cfg-aba on' : 'cfg-aba'}>
            <PainelEquipe anima={anima && abaInicial === 'equipe'} demo={demo} seed={seed} setSeed={setSeed} aoAvisar={setAviso} podeAdmin={podeAdmin} podeGerenciar={podeGerenciar} meuId={demo ? 'u-demo' : user?.id} />
          </section>}
          <section className={tab === 'canais' ? 'cfg-aba on' : 'cfg-aba'}>
            <PainelCanais anima={anima && abaInicial === 'canais'} demo={demo} seed={seed} podeGerenciar={podeGerenciar} onNav={navigate} />
          </section>
          <section className={tab === 'atendimento' ? 'cfg-aba on' : 'cfg-aba'}>
            <PainelConfigAtendimento anima={anima && abaInicial === 'atendimento'} demo={demo} seed={seed} setSeed={setSeed} aoAvisar={setAviso} podeGerenciar={podeAdmin} />
            <PainelStatusEtiquetas anima={anima && abaInicial === 'atendimento'} canManage={podeGerenciar} section={tab === 'atendimento' ? sectionParam : null} aoAvisar={setAviso} />
          </section>
          <section className={tab === 'notif' ? 'cfg-aba on' : 'cfg-aba'}>
            <PainelNotif anima={anima && abaInicial === 'notif'} demo={demo} seed={seed} setSeed={setSeed} aoAvisar={setAviso} />
          </section>
          <section className={tab === 'prefs' ? 'cfg-aba on' : 'cfg-aba'}>
            <PainelPrefs anima={anima && abaInicial === 'prefs'} demo={demo} seed={seed} setSeed={setSeed} aoAvisar={setAviso} />
          </section>
        </div>
      </div>
    </>
  );
}

/* ===================== Demonstração (reset) ===================== */
function DemoResetCard({ demo, aoAvisar }: { demo: boolean; aoAvisar: (a: Aviso) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ultimo, setUltimo] = useState<string | null>(null);
  async function reset() {
    setBusy(true);
    try {
      if (demo) await new Promise((r) => setTimeout(r, 400));
      else await resetDemonstracao();
      setUltimo(new Date().toLocaleString('pt-BR'));
      aoAvisar({ tom: 'ok', texto: 'Dados da demonstração restaurados.' });
      setOpen(false);
    } catch (e) { aoAvisar({ tom: 'erro', texto: (e as Error).message || 'Falha ao restaurar.' }); }
    finally { setBusy(false); }
  }
  return (
    <CardVidro sobe style={{ padding: '14px 18px', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
      <div style={{ flex: 1, minWidth: 260 }}>
        <div className="cfg-sec" style={{ marginBottom: 4 }}>Ambiente de demonstração</div>
        <p style={{ fontSize: 11.5, color: 'var(--txt-2)', lineHeight: 1.55 }}>
          Restaura a massa fictícia original (contatos, conversas, Kanban, cobranças). Afeta apenas a demo.{ultimo ? ' Último reset: ' + ultimo : ''}
        </p>
      </div>
      <button type="button" className="p-btn btn-perigo" onClick={() => setOpen(true)}>Restaurar dados da demonstração</button>
      <ConfirmDialogV2
        aberto={open}
        titulo="Restaurar dados da demonstração?"
        mensagem="Toda a massa fictícia atual será apagada e recriada do zero. Esta ação afeta apenas o ambiente de demonstração, nunca a produção."
        destrutivo
        carregando={busy}
        rotuloConfirmar="Restaurar"
        aoConfirmar={reset}
        aoCancelar={() => { if (!busy) setOpen(false); }}
      />
    </CardVidro>
  );
}

/* ===================== Conta (Perfil + Empresa) ===================== */
function PainelConta({ anima, demo, seed, setSeed, aoAvisar, podeGerenciar }: {
  anima: boolean; demo: boolean; seed: SeedCfg | null; setSeed: Dispatch<SetStateAction<SeedCfg | null>>;
  aoAvisar: (a: Aviso) => void; podeGerenciar: boolean;
}) {
  const { currentOrg } = useOrg();
  const { user, refreshProfile } = useAuth();
  const perfilQ = useMeuPerfil();
  const salvar = useSalvarPerfil();
  const orgQ = useOrgFull();
  const salvarOrg = useSalvarOrg();

  const perfil = demo ? seed?.perfil ?? null : perfilQ.data ?? null;
  const orgDado = demo ? seed?.org ?? null : orgQ.data ?? null;
  // Reviza: não há e-mail — a conta é o USUÁRIO (login), que só o administrador troca (Usuários)
  const papelR = usePapel().data?.papel ?? null;
  const rotuloPapel = isRevizaMode ? ((papelR && ROTULO_PAPEL_REVIZA[papelR]) || '—') : (PAPEL_LABEL[currentOrg.role === 'gestor' ? 'supervisor' : currentOrg.role] || currentOrg.role);
  const email = demo ? seed?.perfil.email : isRevizaMode ? loginReviza(user?.email) : user?.email;

  const [form, setForm] = useState({ nome: '', telefone: '', cargo: '' });
  const [avatarSrc, setAvatarSrc] = useState<string | null>(null);
  const [busyFoto, setBusyFoto] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [org, setOrg] = useState({ nome: '', nomeFantasia: '', documento: '', telefone: '', email: '', timezone: 'America/Sao_Paulo', moeda: 'BRL' });
  const [orgBusy, setOrgBusy] = useState(false);
  const [emailModal, setEmailModal] = useState(false);

  useEffect(() => { if (perfil) setForm({ nome: perfil.nome, telefone: perfil.telefone, cargo: perfil.cargo }); }, [perfil]);
  useEffect(() => {
    if (demo) { setAvatarSrc(seed?.avatarDataUrl ?? null); return; }
    let alive = true;
    urlAvatar(perfilQ.data?.avatarUrl ?? null).then((u) => { if (alive) setAvatarSrc(u); });
    return () => { alive = false; };
  }, [demo, seed?.avatarDataUrl, perfilQ.data?.avatarUrl]);
  useEffect(() => { if (orgDado) setOrg({ nome: orgDado.nome, nomeFantasia: orgDado.nomeFantasia, documento: orgDado.documento, telefone: orgDado.telefone, email: orgDado.email, timezone: orgDado.timezone, moeda: orgDado.moeda }); }, [orgDado]);

  async function salvarPerfil() {
    try {
      if (demo) { setSeed((s) => s && ({ ...s, perfil: { ...s.perfil, nome: form.nome, telefone: form.telefone, cargo: form.cargo } })); }
      else { await salvar.mutateAsync({ nome: form.nome, telefone: form.telefone, cargo: form.cargo }); await refreshProfile(); }
      aoAvisar({ tom: 'ok', texto: 'Perfil salvo' });
    } catch (e) { aoAvisar({ tom: 'erro', texto: traduzCfg((e as Error).message) }); }
  }
  async function trocarFoto(file: File) {
    if (!perfil) return; setBusyFoto(true);
    try {
      if (demo) {
        const url = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(file); });
        setSeed((s) => s && ({ ...s, avatarDataUrl: url }));
      } else {
        const path = await subirAvatar(currentOrg.id, perfil.id, file);
        await salvarAvatar(path);
        setAvatarSrc(await urlAvatar(path));
        perfilQ.refetch();
      }
      aoAvisar({ tom: 'ok', texto: 'Foto atualizada' });
    } catch (e) { aoAvisar({ tom: 'erro', texto: traduzCfg((e as Error).message) }); }
    finally { setBusyFoto(false); }
  }
  async function removerFoto() {
    if (!perfil) return; setBusyFoto(true);
    try {
      if (demo) setSeed((s) => s && ({ ...s, avatarDataUrl: null }));
      else { await salvarAvatar(null); setAvatarSrc(null); perfilQ.refetch(); }
      aoAvisar({ tom: 'ok', texto: 'Foto removida' });
    } catch (e) { aoAvisar({ tom: 'erro', texto: traduzCfg((e as Error).message) }); }
    finally { setBusyFoto(false); }
  }
  async function salvarEmpresa() {
    if (org.documento && org.documento.replace(/\D/g, '').length !== 14) { aoAvisar({ tom: 'erro', texto: 'CNPJ deve ter 14 dígitos.' }); return; }
    setOrgBusy(true);
    try {
      if (demo) setSeed((s) => s && ({ ...s, org: { ...s.org, ...org } }));
      else await salvarOrg.mutateAsync(org);
      aoAvisar({ tom: 'ok', texto: 'Dados da empresa salvos' });
    } catch (e) { aoAvisar({ tom: 'erro', texto: traduzCfg((e as Error).message) }); }
    finally { setOrgBusy(false); }
  }

  const carregando = demo ? !seed : perfilQ.isLoading;
  const erro = !demo && perfilQ.isError;

  return (
    <CardVidro spot sobe={anima} className="cfg-painel" atraso={0.15}>
      <div className="cfg-sec">Perfil</div>
      <p style={{ fontSize: 11.5, color: 'var(--txt-2)', marginTop: -8, marginBottom: 13 }}>Suas informações pessoais exibidas na plataforma.</p>
      {erro ? (
        <EstadoErro descricao="Erro ao carregar perfil." aoTentarDeNovo={() => perfilQ.refetch()} />
      ) : carregando ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-hidden>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}><Skeleton largura={46} altura={46} raio={99} /><Skeleton largura="34%" /></div>
          <Skeleton altura={36} raio={9} /><Skeleton altura={36} raio={9} largura="70%" />
        </div>
      ) : (
        <>
          <div className="cfa-perfil">
            <Av n={form.nome || 'U'} src={avatarSrc} />
            <div className="pi">
              <div className="nm">{form.nome || '—'}</div>
              <div className="rl">{rotuloPapel} · {email}</div>
            </div>
            <div className="pa">
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) trocarFoto(f); e.currentTarget.value = ''; }} />
              <BotaoMini disabled={busyFoto} onClick={() => fileRef.current?.click()}>{busyFoto ? 'Enviando…' : 'Alterar foto'}</BotaoMini>
              {avatarSrc && <button type="button" className="p-btn btn-perigo btn-mini" disabled={busyFoto} onClick={removerFoto}>Remover</button>}
            </div>
          </div>
          <div className="form-2col">
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-nome">Nome completo</label>
              <Input id="cfa-nome" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-cargo">Cargo</label>
              <Input id="cfa-cargo" value={form.cargo} onChange={(e) => setForm({ ...form, cargo: e.target.value })} placeholder="Ex.: Atendente, Gestor" />
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-email">{isRevizaMode ? 'Usuário' : 'E-mail'}</label>
              <div className="cfa-email">
                <Input id="cfa-email" type={isRevizaMode ? 'text' : 'email'} value={email || ''} readOnly title={isRevizaMode ? 'O usuário de entrada é trocado pelo administrador, em Usuários' : undefined} />
                {!isRevizaMode && <BotaoSec onClick={() => setEmailModal(true)}>Alterar</BotaoSec>}
              </div>
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-tel">Telefone</label>
              <Input id="cfa-tel" value={form.telefone} onChange={(e) => setForm({ ...form, telefone: e.target.value })} placeholder="(00) 00000-0000" />
            </div>
          </div>
          <div className="cfa-rodape">
            <BotaoSec disabled={!perfil} onClick={() => perfil && setForm({ nome: perfil.nome, telefone: perfil.telefone, cargo: perfil.cargo })}>Cancelar</BotaoSec>
            <BotaoPrimario disabled={salvar.isPending || !perfil} onClick={salvarPerfil}>{salvar.isPending ? 'Salvando…' : 'Salvar alterações'}</BotaoPrimario>
          </div>
        </>
      )}

      <div className="cfg-div" />
      <div className="cfg-sec">Empresa</div>
      <p style={{ fontSize: 11.5, color: 'var(--txt-2)', marginTop: -8, marginBottom: 13 }}>
        Dados da organização usados em documentos e relatórios.{!podeGerenciar ? ' Somente administradores e supervisores podem editar.' : ''}
      </p>
      {(demo ? !seed : orgQ.isLoading) ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-hidden><Skeleton altura={36} raio={9} /><Skeleton altura={36} raio={9} largura="62%" /></div>
      ) : (
        <>
          <div className="form-2col">
            <div className="campo" style={{ marginBottom: 0, gridColumn: '1 / -1' }}>
              <label htmlFor="cfa-onome">Nome da empresa</label>
              <Input id="cfa-onome" value={org.nome} disabled={!podeGerenciar} onChange={(e) => setOrg({ ...org, nome: e.target.value })} />
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-fant">Nome fantasia</label>
              <Input id="cfa-fant" value={org.nomeFantasia} disabled={!podeGerenciar} onChange={(e) => setOrg({ ...org, nomeFantasia: e.target.value })} />
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-cnpj">CNPJ</label>
              <Input id="cfa-cnpj" value={org.documento} disabled={!podeGerenciar} onChange={(e) => setOrg({ ...org, documento: e.target.value })} placeholder="00.000.000/0000-00" />
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-otel">Telefone</label>
              <Input id="cfa-otel" value={org.telefone} disabled={!podeGerenciar} onChange={(e) => setOrg({ ...org, telefone: e.target.value })} />
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-oemail">E-mail</label>
              <Input id="cfa-oemail" type="email" value={org.email} disabled={!podeGerenciar} onChange={(e) => setOrg({ ...org, email: e.target.value })} />
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-fuso">Fuso horário</label>
              <select id="cfa-fuso" className="inp" value={org.timezone} disabled={!podeGerenciar} onChange={(e) => setOrg({ ...org, timezone: e.target.value })}>
                <option value="America/Sao_Paulo">(GMT-03:00) São Paulo</option>
                <option value="America/Manaus">(GMT-04:00) Manaus</option>
                <option value="America/Noronha">(GMT-02:00) Fernando de Noronha</option>
              </select>
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-idioma">Idioma padrão</label>
              <select id="cfa-idioma" className="inp" value="pt-BR" disabled><option value="pt-BR">Português (Brasil)</option></select>
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-moeda">Moeda</label>
              <select id="cfa-moeda" className="inp" value={org.moeda} disabled={!podeGerenciar} onChange={(e) => setOrg({ ...org, moeda: e.target.value })}>
                <option value="BRL">Real (R$)</option><option value="USD">Dólar (US$)</option>
              </select>
            </div>
          </div>
          {podeGerenciar && (
            <div className="cfa-rodape">
              {/* BotaoSec de propósito (auditoria/CONTRATO: máx 1 primário por tela — o do Perfil acima) */}
              <BotaoSec disabled={orgBusy || !orgDado} onClick={salvarEmpresa}>{orgBusy ? 'Salvando…' : 'Salvar alterações'}</BotaoSec>
            </div>
          )}
        </>
      )}

      {emailModal && (
        <ModalEmail
          atual={email || ''}
          demo={demo}
          aoFechar={() => setEmailModal(false)}
          aoAvisar={aoAvisar}
        />
      )}
    </CardVidro>
  );
}

/* troca de e-mail — substitui o window.prompt do v1 pelos mesmos textos */
function ModalEmail({ atual, demo, aoFechar, aoAvisar }: { atual: string; demo: boolean; aoFechar: () => void; aoAvisar: (a: Aviso) => void }) {
  const [novo, setNovo] = useState(atual);
  const [busy, setBusy] = useState(false);
  async function enviar() {
    if (!novo || novo === atual) { aoFechar(); return; }
    setBusy(true);
    try {
      if (demo) await new Promise((r) => setTimeout(r, 300));
      else await solicitarTrocaEmail(novo);
      aoAvisar({ tom: 'ok', texto: 'Enviamos um link de confirmação para o novo e-mail.' });
      aoFechar();
    } catch (e) { aoAvisar({ tom: 'erro', texto: (e as Error).message }); setBusy(false); }
  }
  return (
    <ModalV2
      aberto
      aoFechar={() => { if (!busy) aoFechar(); }}
      fecharNoVeu={!busy}
      largura={420}
      titulo="Alterar e-mail"
      rodape={<>
        <BotaoSec disabled={busy} onClick={aoFechar}>Cancelar</BotaoSec>
        <BotaoPrimario disabled={busy} onClick={enviar}>{busy ? 'Enviando…' : 'Enviar link'}</BotaoPrimario>
      </>}
    >
      <div className="campo" style={{ marginBottom: 0 }}>
        <label htmlFor="cfa-novo-email">Novo e-mail (você receberá um link de confirmação):</label>
        <Input id="cfa-novo-email" type="email" value={novo} onChange={(e) => setNovo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void enviar(); }} />
      </div>
    </ModalV2>
  );
}

/* ===================== Equipe ===================== */
type LinhaEquipe = { kind: 'membro' | 'convite'; id: string; nome: string; email: string; papel: string; status: string; ultimo: string | null; data: string };

function CelulaTempo({ iso }: { iso: string }) {
  const t = tempoCelula(iso, Date.now());
  return (
    <span className="num" style={{ whiteSpace: 'nowrap' }}>
      {t.principal}
      <span style={{ display: 'block', fontSize: 10, color: 'var(--txt-3)' }}>{t.apoio}</span>
    </span>
  );
}

function PainelEquipe({ anima, demo, seed, setSeed, aoAvisar, podeAdmin, podeGerenciar, meuId }: {
  anima: boolean; demo: boolean; seed: SeedCfg | null; setSeed: Dispatch<SetStateAction<SeedCfg | null>>;
  aoAvisar: (a: Aviso) => void; podeAdmin: boolean; podeGerenciar: boolean; meuId?: string;
}) {
  const equipeQ = useEquipe();
  const acoesReais = useEquipeActions();
  const [menu, setMenu] = useState<string | null>(null);
  const [convite, setConvite] = useState(false);
  const [filtro, setFiltro] = useState<'todos' | 'ativos' | 'pendentes' | 'inativos'>('todos');
  const [fPapel, setFPapel] = useState('');
  const eq = demo ? seed?.equipe : equipeQ.data;
  const vagas = eq?.vagas;

  /* ações unificadas — no demo mutam o seed; convite REAL dispara e-mail, então
     a regra de ouro vale em dobro: no :5175 nenhum convite nem em teste */
  const acoes = {
    async alterarPapel(id: string, papel: string) {
      if (demo) { setSeed((s) => s && ({ ...s, equipe: { ...s.equipe, membros: s.equipe.membros.map((m) => m.usuario_id === id ? { ...m, papel } : m) } })); return; }
      await acoesReais.alterarPapel(id, papel);
    },
    async definirStatus(id: string, status: string) {
      if (demo) { setSeed((s) => s && ({ ...s, equipe: { ...s.equipe, membros: s.equipe.membros.map((m) => m.usuario_id === id ? { ...m, status } : m) } })); return; }
      await acoesReais.definirStatus(id, status);
    },
    async convidar(p: ConvidarInput): Promise<ConviteResultado> {
      if (demo) {
        const id = `cv-${Date.now()}`;
        setSeed((s) => s && ({
          ...s,
          equipe: {
            ...s.equipe,
            convites: [...s.equipe.convites, { id, email: p.email, nome: p.nome || null, papel: p.papel, status: 'pendente', expira_em: new Date(Date.now() + 7 * 86_400_000).toISOString(), criado_em: new Date().toISOString(), convidado_por: 'u-demo' }],
            vagas: { ...s.equipe.vagas, pendentes: s.equipe.vagas.pendentes + 1 },
          },
        }));
        return p.enviar_whatsapp
          ? { ok: true, estado: 'enviado_whatsapp', convite_id: id }
          : { ok: true, estado: 'link_gerado', convite_id: id, inviteLink: `https://demo.atenvo.app/definir-senha?convite=${id}` };
      }
      return acoesReais.convidar(p);
    },
    async reenviar(id: string): Promise<ConviteResultado> {
      if (demo) return { ok: true, estado: 'link_gerado', convite_id: id, inviteLink: `https://demo.atenvo.app/definir-senha?convite=${id}` };
      return acoesReais.reenviar(id);
    },
    async cancelar(id: string): Promise<ConviteResultado> {
      if (demo) {
        setSeed((s) => s && ({ ...s, equipe: { ...s.equipe, convites: s.equipe.convites.filter((c) => c.id !== id), vagas: { ...s.equipe.vagas, pendentes: Math.max(0, s.equipe.vagas.pendentes - 1) } } }));
        return { ok: true };
      }
      return acoesReais.cancelar(id);
    },
  };

  const linhas: LinhaEquipe[] = useMemo(() => {
    const ms = (eq?.membros ?? []).map((m) => ({ kind: 'membro' as const, id: m.usuario_id, nome: m.nome, email: m.email, papel: m.papel, status: m.status, ultimo: m.ultimo_acesso, data: m.criado_em }));
    const cs = (eq?.convites ?? []).map((c) => ({ kind: 'convite' as const, id: c.id, nome: c.nome || c.email, email: c.email, papel: c.papel, status: c.status, ultimo: null, data: c.criado_em }));
    return [...ms, ...cs];
  }, [eq]);
  const filtradas = linhas.filter((l) => {
    if (fPapel && l.papel !== fPapel) return false;
    if (filtro === 'ativos') return l.status === 'ativo';
    if (filtro === 'inativos') return l.status === 'inativo';
    if (filtro === 'pendentes') return l.status === 'pendente' || l.status === 'expirado';
    return true;
  });

  async function run(p: Promise<unknown>, ok: string) { try { await p; aoAvisar({ tom: 'ok', texto: ok }); } catch (e) { aoAvisar({ tom: 'erro', texto: traduzCfg((e as Error).message) }); } }
  async function acaoConvite(fn: Promise<ConviteResultado>, okMsg: string, copiar?: boolean) {
    try {
      const r = await fn;
      if (r.error) { aoAvisar({ tom: 'erro', texto: traduzCfg(r.code || r.error) }); return; }
      if (copiar) {
        if (r.inviteLink) { try { await navigator.clipboard.writeText(r.inviteLink); aoAvisar({ tom: 'ok', texto: 'Link do convite copiado. Compartilhe só com o convidado.' }); } catch { aoAvisar({ tom: 'ok', texto: r.inviteLink }); } }
        else { aoAvisar({ tom: 'erro', texto: 'Copiar link só está disponível no modo de link manual.' }); }
        return;
      }
      aoAvisar({ tom: 'ok', texto: r.estado === 'envio_solicitado' ? 'Convite reenviado. A entrega do e-mail ainda não foi confirmada.' : okMsg });
    } catch (e) { aoAvisar({ tom: 'erro', texto: traduzCfg((e as Error).message) }); }
  }

  /* 14/12 (dono: "faz a mesma coisa com o sistema do Atenvo… exatamente como tá no da Reviza"): a Equipe no desenho
     dos Acessos da Reviza — números no topo, filtro por perfil, busca, a ficha da pessoa na lateral e o convite em
     passos. As MESMAS ações de antes (alterar perfil, desativar/reativar, convidar, reenviar, copiar link, cancelar). */
  const [busca, setBusca] = useState('');
  const [ficha, setFicha] = useState<LinhaEquipe | null>(null);
  void menu; void setMenu;
  const bq = busca.trim().toLowerCase();
  const lista = filtradas
    .filter((l) => !bq || l.nome.toLowerCase().includes(bq) || l.email.toLowerCase().includes(bq))
    .sort((a, b) => ORDEM_STATUS(a.status) - ORDEM_STATUS(b.status) || PAPEIS_EQ.indexOf(a.papel as PapelEq) - PAPEIS_EQ.indexOf(b.papel as PapelEq) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const nAtivos = linhas.filter((l) => l.kind === 'membro' && l.status === 'ativo').length;
  const nConv = linhas.filter((l) => l.kind === 'convite').length;
  const nAdmin = linhas.filter((l) => l.kind === 'membro' && l.status === 'ativo' && l.papel === 'admin').length;
  const nInativos = linhas.filter((l) => l.status === 'inativo').length;
  const nMembros = linhas.filter((l) => l.kind === 'membro').length;
  const carregando = demo ? !seed : equipeQ.isLoading;
  const gerencia = (l: LinhaEquipe) => (l.kind === 'convite' ? podeGerenciar && (podeAdmin || l.papel === 'atendente') : podeAdmin && l.id !== meuId);
  const itensMenu = (l: LinhaEquipe): ItemMenu[] => l.kind === 'membro' ? [
    { rotulo: 'Abrir ficha', onClick: () => setFicha(l) },
    'sep',
    l.status === 'ativo'
      ? { rotulo: 'Desativar acesso', onClick: () => run(acoes.definirStatus(l.id, 'inativo'), 'Usuário desativado'), desabilitado: !gerencia(l), dica: gerencia(l) ? 'Tira o acesso; dá para reativar depois' : 'Só o administrador (e nunca a si mesmo)' }
      : { rotulo: 'Reativar acesso', onClick: () => run(acoes.definirStatus(l.id, 'ativo'), 'Usuário reativado'), desabilitado: !gerencia(l) },
  ] : [
    { rotulo: 'Reenviar convite', onClick: () => acaoConvite(acoes.reenviar(l.id), 'Novo link gerado. Links anteriores podem abrir sessão, mas só um convite pendente e válido ativa o acesso.'), desabilitado: !gerencia(l) },
    { rotulo: 'Copiar link', onClick: () => acaoConvite(acoes.reenviar(l.id), '', true), desabilitado: !gerencia(l) },
    'sep',
    { rotulo: 'Cancelar convite', perigo: true, onClick: () => acaoConvite(acoes.cancelar(l.id), 'Convite cancelado.'), desabilitado: !gerencia(l) },
  ];
  const situacao = (l: LinhaEquipe) => (l.status === 'ativo' ? 'ok' : l.status === 'inativo' ? 'off' : l.status === 'expirado' ? 'erro' : 'pend');

  return (
    <div className="pn us-pg">
      {podeGerenciar && <AcoesNoTopo><BotaoPrimario onClick={() => setConvite(true)}>＋ Convidar pessoa</BotaoPrimario></AcoesNoTopo>}

      <div className="us-kpis sobe">
        {([
          ['todos', 'Pessoas', nMembros, vagas?.limite != null ? `${vagas.ativos + vagas.pendentes} de ${vagas.limite} vagas do plano` : 'na equipe'],
          ['ativos', 'Com acesso', nAtivos, 'entram no sistema'],
          ['pendentes', 'Convites', nConv, 'esperando aceitar'],
          [null, 'Administradores', nAdmin, 'veem e fazem tudo'],
          ['inativos', 'Desativadas', nInativos, 'sem acesso agora'],
        ] as const).map(([f, rot, n, sub]) => f ? (
          <button key={rot} type="button" className={filtro === f ? 'us-kpi on' : 'us-kpi'} onClick={() => setFiltro(f)} aria-pressed={filtro === f}>
            <span>{rot}</span><b className="num">{n}</b><small>{sub}</small>
          </button>
        ) : (
          <div key={rot} className="us-kpi"><span>{rot}</span><b className="num">{n}</b><small>{sub}</small></div>
        ))}
      </div>

      <CardVidro spot sobe={anima} className="pn-card us-lista" atraso={0.05}>
        <div className="us-barra">
          <div className="us-chips" role="group" aria-label="Filtrar por perfil">
            <button type="button" className={!fPapel ? 'on' : undefined} onClick={() => setFPapel('')}>Todos os perfis</button>
            {PAPEIS_EQ.filter((p) => linhas.some((l) => l.papel === p)).map((p) => (
              <button key={p} type="button" className={fPapel === p ? 'on' : undefined} style={{ ['--c' as string]: COR_PAPEL_EQ[p] }} onClick={() => setFPapel(fPapel === p ? '' : p)}>
                <i aria-hidden />{PAPEL_LABEL[p]}<span className="num">{linhas.filter((l) => l.papel === p).length}</span>
              </button>
            ))}
          </div>
          <label className="us-busca">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input type="search" placeholder="Buscar nome ou e-mail…" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar na equipe" />
          </label>
        </div>
        {carregando ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16 }} aria-hidden>
            {[0, 1, 2].map((i) => (
              <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <Skeleton largura={36} altura={36} raio={99} /><Skeleton largura="30%" /><Skeleton largura="14%" raio={99} /><Skeleton largura="12%" raio={99} />
              </div>
            ))}
          </div>
        ) : lista.length === 0 ? <p className="pn-vazio" style={{ padding: 18, color: 'var(--txt-3)', fontSize: 13 }}>Ninguém com esse filtro.</p> : (
          <div className="pn-mapa-rolo">
            <table className="us-tab">
              <thead>
                <tr>
                  <th scope="col">Pessoa</th>
                  <th scope="col">Perfil</th>
                  <th scope="col">Situação</th>
                  <th scope="col">Último acesso</th>
                  <th scope="col">Desde</th>
                  <th scope="col"><span className="pn-vh" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {lista.map((l, k) => (
                  <tr key={l.kind + l.id} className={l.status === 'inativo' ? 'inativo' : undefined} style={{ animationDelay: `${Math.min(k, 10) * 0.025}s` }}
                    onClick={(e) => { if (!(e.target as HTMLElement).closest('button, a')) setFicha(l); }}>
                    <td>
                      <span className="us-pessoa">
                        <AvEq nome={l.nome} papel={l.papel} />
                        <span><b>{l.nome}{l.id === meuId && <em className="us-voce">você</em>}</b><small>{l.email}</small></span>
                      </span>
                    </td>
                    <td><SeloPapelEq papel={l.papel} /></td>
                    <td><span className={`us-sit ${situacao(l)}`}><i aria-hidden />{STATUS_LABEL[l.status] || l.status}</span></td>
                    <td>{l.kind === 'membro' ? (l.ultimo ? <CelulaTempo iso={l.ultimo} /> : <span style={{ color: 'var(--txt-3)' }}>Nunca entrou</span>) : <span style={{ color: 'var(--txt-3)' }}>—</span>}</td>
                    <td><CelulaTempo iso={l.data} /></td>
                    <td className="us-acoes-td">
                      <span className="us-acoes">
                        <BotaoSec mini onClick={() => setFicha(l)}>Abrir ficha</BotaoSec>
                        {podeGerenciar && <MenuMais rotulo={`Mais ações para ${l.nome}`} itens={itensMenu(l)} />}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="us-rodape">{nMembros} {nMembros === 1 ? 'pessoa' : 'pessoas'}{nConv > 0 ? ` · ${nConv} ${nConv === 1 ? 'convite' : 'convites'} em aberto` : ''}{!podeGerenciar ? ' · Somente administradores/supervisores gerenciam.' : ''}</div>
      </CardVidro>

      <div className="us-papeis-ref sobe" style={{ animationDelay: '.1s' }}>
        <div className="us-papeis-ref-cab"><h3>O que cada perfil pode fazer</h3><p>Clique num perfil para ver só as pessoas dele.</p></div>
        <div className="us-papeis-ref-grade">
          {PAPEIS_EQ.map((p) => (
            <button key={p} type="button" className="us-papel-card" style={{ ['--c' as string]: COR_PAPEL_EQ[p] }} onClick={() => setFPapel(fPapel === p ? '' : p)} aria-pressed={fPapel === p}>
              <span className="us-papel-card-t"><SeloPapelEq papel={p} /><b className="num">{linhas.filter((l) => l.kind === 'membro' && l.papel === p && l.status === 'ativo').length}</b></span>
              <span className="us-papel-card-d">{DESC_PAPEL_EQ[p]}</span>
            </button>
          ))}
        </div>
      </div>

      {ficha && (
        <FichaEquipe l={ficha} souEu={ficha.id === meuId} gerencia={gerencia(ficha)} podeAdmin={podeAdmin}
          aoFechar={() => setFicha(null)}
          aoPapel={async (p) => { await run(acoes.alterarPapel(ficha.id, p), 'Perfil atualizado'); setFicha(null); }}
          aoStatus={async (s) => { await run(acoes.definirStatus(ficha.id, s), s === 'ativo' ? 'Usuário reativado' : 'Usuário desativado'); setFicha(null); }}
          aoReenviar={() => { void acaoConvite(acoes.reenviar(ficha.id), 'Novo link gerado. Links anteriores podem abrir sessão, mas só um convite pendente e válido ativa o acesso.'); setFicha(null); }}
          aoCopiar={() => void acaoConvite(acoes.reenviar(ficha.id), '', true)}
          aoCancelar={() => { void acaoConvite(acoes.cancelar(ficha.id), 'Convite cancelado.'); setFicha(null); }} />
      )}

      {convite && (
        <ConviteModalV2
          demo={demo}
          seed={seed}
          podeAdmin={podeAdmin}
          aoFechar={() => setConvite(false)}
          aoConvidar={acoes.convidar}
          aoReenviar={acoes.reenviar}
          aoAvisar={aoAvisar}
        />
      )}
    </div>
  );
}

/* ---- perfis da equipe (cores iguais às dos Acessos da Reviza) ---- */
type PapelEq = 'admin' | 'supervisor' | 'atendente';
const PAPEIS_EQ: PapelEq[] = ['admin', 'supervisor', 'atendente'];
const COR_PAPEL_EQ: Record<string, string> = { admin: '#7C5CFF', supervisor: '#2F80ED', atendente: '#E0568A' };
const DESC_PAPEL_EQ: Record<string, string> = {
  admin: 'Vê e faz tudo: conversas, Kanban, Dashboard, a equipe e todas as Configurações.',
  supervisor: 'Acompanha a equipe: vê todas as conversas, distribui clientes e convida atendentes.',
  atendente: 'Atende os clientes nas conversas e no Kanban. Vê o que é dele e da fila.',
};
const ORDEM_STATUS = (s: string) => (s === 'ativo' ? 0 : s === 'pendente' || s === 'convidado' ? 1 : s === 'expirado' ? 2 : 3);
function SeloPapelEq({ papel }: { papel: string }) {
  return <span className="us-papel" style={{ ['--c' as string]: COR_PAPEL_EQ[papel] ?? '#888' }}><i aria-hidden />{PAPEL_LABEL[papel] || papel}</span>;
}
function AvEq({ nome, papel, grande }: { nome: string; papel: string; grande?: boolean }) {
  return <span className={grande ? 'us-av grande' : 'us-av'} style={{ ['--c' as string]: COR_PAPEL_EQ[papel] ?? '#888' }} aria-hidden>{iniciais(nome)}</span>;
}
function EscolhaPapelEq({ valor, aoMudar, papeis = PAPEIS_EQ }: { valor: string; aoMudar: (p: PapelEq) => void; papeis?: PapelEq[] }) {
  return (
    <div className="us-papeis-esc" role="radiogroup" aria-label="Perfil">
      {papeis.map((p) => (
        <button key={p} type="button" role="radio" aria-checked={valor === p} className={valor === p ? 'on' : undefined} style={{ ['--c' as string]: COR_PAPEL_EQ[p] }} onClick={() => aoMudar(p)}>
          <span className="us-papeis-esc-t"><i aria-hidden />{PAPEL_LABEL[p]}</span>
          <span className="us-papeis-esc-d">{DESC_PAPEL_EQ[p]}</span>
        </button>
      ))}
    </div>
  );
}

/* ---- a FICHA da pessoa (gaveta à direita) ---- */
function FichaEquipe({ l, souEu, gerencia, podeAdmin, aoFechar, aoPapel, aoStatus, aoReenviar, aoCopiar, aoCancelar }: {
  l: LinhaEquipe; souEu: boolean; gerencia: boolean; podeAdmin: boolean; aoFechar: () => void;
  aoPapel: (p: PapelEq) => Promise<void>; aoStatus: (s: 'ativo' | 'inativo') => Promise<void>;
  aoReenviar: () => void; aoCopiar: () => void; aoCancelar: () => void;
}) {
  const [aba, setAba] = useState<'acesso' | 'seguranca'>('acesso');
  const [papel, setPapel] = useState(l.papel);
  const [busy, setBusy] = useState(false);
  const mudou = papel !== l.papel;
  const convite = l.kind === 'convite';
  const sit = l.status === 'ativo' ? 'ok' : l.status === 'inativo' ? 'off' : l.status === 'expirado' ? 'erro' : 'pend';
  return (
    <DrawerV2 aberto aoFechar={aoFechar} largura={640} className="us-gaveta">
      <header className="us-g-cab">
        <AvEq nome={l.nome} papel={papel} grande />
        <div className="us-g-quem">
          <b>{l.nome}{souEu && <em className="us-voce">você</em>}</b>
          <small>{l.email} · {convite ? 'convidado' : 'desde'} {new Date(l.data).toLocaleDateString('pt-BR')}</small>
          <span className="us-g-selos"><SeloPapelEq papel={l.papel} /><span className={`us-sit ${sit}`}><i aria-hidden />{STATUS_LABEL[l.status] || l.status}</span></span>
        </div>
        <button type="button" className="us-g-x" onClick={aoFechar} aria-label="Fechar">×</button>
      </header>
      <nav className="us-g-abas" role="tablist">
        <button type="button" role="tab" aria-selected={aba === 'acesso'} className={aba === 'acesso' ? 'on' : undefined} onClick={() => setAba('acesso')}>Acesso</button>
        <button type="button" role="tab" aria-selected={aba === 'seguranca'} className={aba === 'seguranca' ? 'on' : undefined} onClick={() => setAba('seguranca')}>{convite ? 'Convite' : 'Segurança'}</button>
      </nav>
      <div className="us-g-corpo">
        {aba === 'acesso' && (
          <section className="us-g-sec">
            <h4>Perfil</h4>
            <p className="us-nota">O perfil define o que a pessoa vê e pode fazer no sistema.</p>
            {convite ? <><p className="us-nota">O convite foi feito como <b>{PAPEL_LABEL[l.papel] || l.papel}</b>. Para outro perfil, cancele e convide de novo.</p><EscolhaPapelEq valor={l.papel} aoMudar={() => undefined} papeis={[l.papel as PapelEq]} /></>
              : souEu ? <><p className="us-nota">Você não pode mudar o seu próprio perfil.</p><EscolhaPapelEq valor={l.papel} aoMudar={() => undefined} papeis={[l.papel as PapelEq]} /></>
              : !gerencia ? <><p className="us-nota">Só o administrador muda o perfil das pessoas.</p><EscolhaPapelEq valor={l.papel} aoMudar={() => undefined} papeis={[l.papel as PapelEq]} /></>
              : <EscolhaPapelEq valor={papel} aoMudar={setPapel} />}
            {mudou && <p className="us-alerta">Ao salvar, o acesso muda na hora: {l.nome} passa de {PAPEL_LABEL[l.papel]} para {PAPEL_LABEL[papel]}.</p>}
            {!podeAdmin && <p className="us-nota">Supervisores convidam atendentes; o resto é com o administrador.</p>}
          </section>
        )}
        {aba === 'seguranca' && (
          <section className="us-g-sec">
            <h4>{convite ? 'Convite' : 'Segurança e acesso'}</h4>
            <div className="us-seg">
              {convite ? (<>
                <div className="us-seg-it"><div><b>Reenviar convite</b><small>Gera um link novo; só o último convite válido ativa o acesso.</small></div><BotaoSec mini disabled={!gerencia} onClick={aoReenviar}>Reenviar</BotaoSec></div>
                <div className="us-seg-it"><div><b>Copiar link</b><small>Para mandar você mesmo. Compartilhe só com a pessoa convidada.</small></div><BotaoSec mini disabled={!gerencia} onClick={aoCopiar}>Copiar</BotaoSec></div>
                <div className="us-seg-it perigo"><div><b>Cancelar convite</b><small>O link deixa de funcionar e a vaga do plano volta.</small></div><button type="button" className="p-btn btn-perigo btn-mini" disabled={!gerencia} onClick={aoCancelar}>Cancelar</button></div>
              </>) : (<>
                <div className="us-seg-it"><div><b>Senha</b><small>A pessoa troca a própria senha em "Esqueci minha senha", na tela de entrada.</small></div></div>
                <div className="us-seg-it"><div><b>Último acesso</b><small>{l.ultimo ? new Date(l.ultimo).toLocaleString('pt-BR') : 'Ainda não entrou no sistema.'}</small></div></div>
                <div className={l.status === 'ativo' ? 'us-seg-it perigo' : 'us-seg-it'}>
                  <div><b>{l.status === 'ativo' ? 'Desativar acesso' : 'Reativar acesso'}</b><small>{souEu ? 'Você não pode desativar a si mesmo.' : !gerencia ? 'Só o administrador.' : l.status === 'ativo' ? 'Tira o acesso agora. Dá para reativar depois, sem perder nada.' : 'Devolve o acesso com o mesmo perfil.'}</small></div>
                  <BotaoSec mini disabled={!gerencia || busy} onClick={async () => { setBusy(true); await aoStatus(l.status === 'ativo' ? 'inativo' : 'ativo'); setBusy(false); }}>{l.status === 'ativo' ? 'Desativar' : 'Reativar'}</BotaoSec>
                </div>
              </>)}
            </div>
          </section>
        )}
      </div>
      {aba === 'acesso' && !convite && gerencia && (
        <footer className={mudou ? 'us-g-pe sujo' : 'us-g-pe'}>
          <span>{mudou ? 'Mudanças ainda não salvas' : 'Nada mudou'}</span>
          {mudou && <BotaoSec onClick={() => setPapel(l.papel)} disabled={busy}>Desfazer</BotaoSec>}
          <BotaoPrimario disabled={!mudou || busy} onClick={async () => { setBusy(true); await aoPapel(papel as PapelEq); setBusy(false); }}>{busy ? 'Salvando…' : 'Salvar e trocar o perfil'}</BotaoPrimario>
        </footer>
      )}
    </DrawerV2>
  );
}

/* ---- CONVITE em passos (gaveta à direita), com a mesma lógica do convite de antes ---- */
function ConviteModalV2({ demo, seed, podeAdmin, aoFechar, aoConvidar, aoReenviar, aoAvisar }: {
  demo: boolean; seed: SeedCfg | null; podeAdmin: boolean; aoFechar: () => void;
  aoConvidar: (p: ConvidarInput) => Promise<ConviteResultado>; aoReenviar: (id: string) => Promise<ConviteResultado>;
  aoAvisar: (a: Aviso) => void;
}) {
  const canaisQ = useWaCanais();
  const canais = demo
    ? (seed?.canais ?? []).filter((c) => c.status === 'conectado')
    : (canaisQ.data ?? []).filter((c) => c.status === 'conectado');
  const temCanal = canais.length > 0;
  const [email, setEmail] = useState(''); const [nome, setNome] = useState(''); const [papel, setPapel] = useState('atendente');
  const [telefone, setTelefone] = useState(''); const [canalId, setCanalId] = useState(''); const [enviarWa, setEnviarWa] = useState(true);
  const [busca, setBusca] = useState(''); const [contatoSel, setContatoSel] = useState(false);
  const [busy, setBusy] = useState(false); const [resultado, setResultado] = useState<ConviteResultado | null>(null);
  const [passo, setPasso] = useState(0);
  const contatosQ = useContatosBuscaCfg(demo ? '' : busca);
  const contatos = demo
    ? (busca.trim().length >= 2 ? (seed?.contatos ?? []).filter((c) => (c.nome + ' ' + (c.telefone ?? '')).toLowerCase().includes(busca.trim().toLowerCase())).slice(0, 6) : [])
    : (contatosQ.data ?? []);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  useEffect(() => { if (temCanal && !canalId) setCanalId(canais[0].id); }, [temCanal, canalId, canais]);
  const wa = enviarWa && temCanal;
  const telOk = telefone.replace(/\D/g, '').length >= 10;
  const podeEnviar = emailOk && (!wa || (telOk && !!canalId));
  const PASSOS = ['Quem é', 'Perfil', 'Envio', 'Revisar'];
  const okPasso = [emailOk, true, !wa || (telOk && !!canalId), true];

  async function enviar() {
    if (!emailOk) { aoAvisar({ tom: 'erro', texto: 'Informe um e-mail válido.' }); return; }
    if (wa && !telOk) { aoAvisar({ tom: 'erro', texto: 'Informe um telefone válido para o WhatsApp.' }); return; }
    setBusy(true);
    const r = await aoConvidar({ email: email.trim().toLowerCase(), nome: nome.trim(), papel, telefone: wa ? telefone.trim() : undefined, canal_id: wa ? canalId : undefined, enviar_whatsapp: wa });
    setBusy(false);
    if (r.error) { aoAvisar({ tom: 'erro', texto: traduzCfg(r.code || r.error) }); return; }
    setResultado(r);
  }
  async function tentarNovamente() {
    if (!resultado?.convite_id) return;
    setBusy(true); const r = await aoReenviar(resultado.convite_id); setBusy(false);
    if (r.error) { aoAvisar({ tom: 'erro', texto: traduzCfg(r.code || r.error) }); return; }
    setResultado(r);
  }
  async function copiar(link?: string | null) {
    const l = link ?? resultado?.inviteLink;
    if (l) { try { await navigator.clipboard.writeText(l); aoAvisar({ tom: 'ok', texto: 'Link copiado. Compartilhe só com o convidado.' }); } catch { aoAvisar({ tom: 'ok', texto: l }); } }
  }
  const canal = canais.find((c) => c.id === canalId);

  return (
    <DrawerV2 aberto aoFechar={() => { if (!busy) aoFechar(); }} largura={640} className="us-gaveta">
      <header className="us-g-cab">
        <AvEq nome={nome || email || '+'} papel={papel} grande />
        <div className="us-g-quem">
          <b>{nome.trim() || 'Convidar pessoa'}</b>
          <small>{email.trim() || 'O convite chega por WhatsApp ou por um link seguro'}</small>
          <span className="us-g-selos"><SeloPapelEq papel={papel} /></span>
        </div>
        <button type="button" className="us-g-x" onClick={() => { if (!busy) aoFechar(); }} aria-label="Fechar">×</button>
      </header>
      {!resultado && (
        <ol className="us-passos" aria-label="Passos">
          {PASSOS.map((p, i) => (
            <li key={p} className={i === passo ? 'on' : i < passo ? 'feito' : undefined}>
              <button type="button" disabled={i > passo && !okPasso.slice(0, i).every(Boolean)} onClick={() => setPasso(i)}>
                <span className="num">{i < passo ? '✓' : i + 1}</span>{p}
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="us-g-corpo">
        {resultado ? (
          <section className="us-g-sec">
            <h4>Pronto</h4>
            {resultado.estado === 'enviado_whatsapp' ? (
              <div className="cfa-nota ok">✓ Convite enviado pelo WhatsApp para <b>{telefone.trim()}</b>. A pessoa abre o link, define a senha e entra.</div>
            ) : resultado.estado === 'falha_envio' ? (
              <>
                <div className="cfa-nota atencao">Convite criado, mas não foi possível enviar pelo WhatsApp.{resultado.erroEnvio ? ' ' + resultado.erroEnvio : ''} A vaga foi preservada.</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <BotaoSec disabled={busy} onClick={tentarNovamente}>{busy ? 'Enviando…' : 'Tentar novamente'}</BotaoSec>
                  {podeAdmin && resultado.inviteLink && <BotaoSec onClick={() => copiar(resultado.inviteLink)}>Copiar link</BotaoSec>}
                </div>
              </>
            ) : resultado.estado === 'link_gerado' && resultado.inviteLink ? (
              <>
                <div className="cfa-nota ok">Convite criado para <b>{email.trim().toLowerCase()}</b>. Link seguro gerado.</div>
                <div className="cfa-nota atencao">Este link permite acesso à conta. Compartilhe somente com o usuário convidado.</div>
                <BotaoSec onClick={() => copiar(resultado.inviteLink)} style={{ alignSelf: 'flex-start' }}>Copiar link do convite</BotaoSec>
              </>
            ) : (
              <div className="cfa-nota ok">Convite criado para <b>{email.trim().toLowerCase()}</b>. A entrega ainda não foi confirmada.</div>
            )}
          </section>
        ) : passo === 0 ? (
          <section className="us-g-sec">
            <h4>Quem é a pessoa</h4>
            <div className="campo" style={{ marginBottom: 0, position: 'relative' }}>
              <label htmlFor="cfa-cv-nome">Nome</label>
              <Input id="cfa-cv-nome" value={nome} autoFocus onChange={(e) => { setNome(e.target.value); setBusca(e.target.value); setContatoSel(false); }} placeholder="Nome da pessoa" />
              {!contatoSel && busca.trim().length >= 2 && contatos.length > 0 && (
                <div className="cfa-cts">
                  {contatos.map((c) => (
                    <button key={c.id} type="button" className="cfa-ct" onClick={() => { setNome(c.nome); if (c.telefone) setTelefone(c.telefone); setBusca(''); setContatoSel(true); }}>
                      {c.nome}{c.telefone ? ' · ' + c.telefone : ''}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-cv-email">E-mail <span style={{ color: 'var(--rubro)' }}>*</span></label>
              <Input id="cfa-cv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="pessoa@empresa.com" />
              {email.trim() && !emailOk && <span className="us-erro" style={{ marginTop: 4, display: 'block' }}>Confira o e-mail.</span>}
            </div>
            <p className="us-nota">É com esse e-mail que a pessoa entra no sistema. Digitar o nome busca nos contatos e já traz o telefone.</p>
          </section>
        ) : passo === 1 ? (
          <section className="us-g-sec">
            <h4>Perfil</h4>
            <EscolhaPapelEq valor={papel} aoMudar={setPapel} papeis={podeAdmin ? PAPEIS_EQ : ['supervisor', 'atendente']} />
          </section>
        ) : passo === 2 ? (
          <section className="us-g-sec">
            <h4>Como o convite chega</h4>
            {temCanal ? (
              <>
                <div className="us-senha-opc" role="radiogroup" aria-label="Envio do convite">
                  <button type="button" role="radio" aria-checked={enviarWa} className={enviarWa ? 'on' : undefined} onClick={() => setEnviarWa(true)}>
                    <b>Pelo WhatsApp</b><span>O sistema manda o link para o número da pessoa, por um dos números conectados.</span>
                  </button>
                  <button type="button" role="radio" aria-checked={!enviarWa} className={!enviarWa ? 'on' : undefined} onClick={() => setEnviarWa(false)}>
                    <b>Link para copiar</b><span>Você copia o link seguro e manda do jeito que preferir.</span>
                  </button>
                </div>
                {enviarWa && (<>
                  <div className="campo" style={{ marginBottom: 0 }}>
                    <label htmlFor="cfa-cv-tel">Telefone (WhatsApp) <span style={{ color: 'var(--rubro)' }}>*</span></label>
                    <Input id="cfa-cv-tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="+55 11 99999-8888" />
                  </div>
                  <div className="campo" style={{ marginBottom: 0 }}>
                    <label htmlFor="cfa-cv-canal">Número que envia</label>
                    <select id="cfa-cv-canal" className="inp" value={canalId} onChange={(e) => setCanalId(e.target.value)}>
                      {canais.map((c) => <option key={c.id} value={c.id}>{c.alias}{c.numero ? ' · ' + c.numero : ''}</option>)}
                    </select>
                  </div>
                </>)}
              </>
            ) : <div className="cfa-nota">Nenhum canal de WhatsApp conectado. O convite será criado com link seguro para copiar.</div>}
            <p className="us-nota">Sem senha manual: a pessoa recebe um link seguro e define a própria senha. O convite consome uma vaga do plano até ser aceito ou cancelado.</p>
          </section>
        ) : (
          <section className="us-g-sec">
            <h4>Confira antes de convidar</h4>
            <dl className="us-revisa">
              <div><dt>Nome</dt><dd>{nome.trim() || '—'}</dd></div>
              <div><dt>E-mail</dt><dd>{email.trim().toLowerCase()}</dd></div>
              <div><dt>Perfil</dt><dd><SeloPapelEq papel={papel} /></dd></div>
              <div><dt>Envio</dt><dd>{wa ? `WhatsApp para ${telefone.trim()}${canal ? ` · pelo ${canal.alias}` : ''}` : 'Link seguro para copiar'}</dd></div>
            </dl>
          </section>
        )}
      </div>
      <footer className="us-g-pe">
        {resultado ? (<><span>Convite criado</span><BotaoPrimario onClick={aoFechar}>Concluir</BotaoPrimario></>) : (<>
          <span>Passo {passo + 1} de {PASSOS.length}</span>
          {passo > 0 && <BotaoSec onClick={() => setPasso(passo - 1)} disabled={busy}>Voltar</BotaoSec>}
          {passo < PASSOS.length - 1
            ? <BotaoPrimario disabled={!okPasso[passo]} onClick={() => setPasso(passo + 1)}>Continuar</BotaoPrimario>
            : <BotaoPrimario disabled={busy || !podeEnviar} onClick={enviar}>{busy ? 'Enviando…' : (wa ? 'Convidar e enviar' : 'Criar convite')}</BotaoPrimario>}
        </>)}
      </footer>
    </DrawerV2>
  );
}

/* ===================== Canais (resumo) ===================== */
function PainelCanais({ anima, demo, seed, podeGerenciar, onNav }: { anima: boolean; demo: boolean; seed: SeedCfg | null; podeGerenciar: boolean; onNav: (p: string) => void }) {
  const waQ = useWaCanais();
  const fbQ = useFbStatus();
  const wa = demo ? (seed?.canais ?? []) : (waQ.data ?? []);
  const fb = demo ? (seed?.fb ?? []).filter((p) => p.estado === 'conectado') : (fbQ.data ?? []).filter((p) => p.estado === 'conectado');
  const waIndisponivel = !demo && !WA_REAL;
  const fbCarregando = !demo && fbQ.isLoading;

  return (
    <CardVidro spot sobe={anima} className="cfg-painel" atraso={0.15}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="cfg-sec" style={{ marginBottom: 4 }}>WhatsApp</div>
          <p style={{ fontSize: 12, color: 'var(--txt-2)', marginBottom: 13 }}>Resumo das conexões. Para conectar ou remover um número, abra Integrações.</p>
        </div>
        <BotaoSec onClick={() => onNav('/integracoes')}>Abrir Integrações</BotaoSec>
      </div>
      {waIndisponivel ? (
        <p style={{ fontSize: 12, color: 'var(--txt-3)', padding: '10px 0' }}>Os canais ainda não estão disponíveis nesta instalação.</p>
      ) : (!demo && waQ.isLoading) ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-hidden><Skeleton altura={44} raio={10} /><Skeleton altura={44} raio={10} largura="80%" /></div>
      ) : wa.length === 0 ? (
        <p style={{ fontSize: 11.5, color: 'var(--txt-3)', padding: '10px 0' }}>Nenhum WhatsApp conectado. Conecte em Integrações.</p>
      ) : (
        wa.map((c) => (
          <div className="cfa-canal" key={c.id}>
            <span className="ic"><IcWa /></span>
            <div className="tx">
              <div className="t">{c.alias}</div>
              <div className="d">
                {formatarTelefone(c.numero) || 'Sem número'}
                {TIPO_ORIGEM[c.origemTipo || ''] ? ' · ' + TIPO_ORIGEM[c.origemTipo as string] : ''}
                {c.gestorNome ? ' · Gestor: ' + c.gestorNome : ''}
              </div>
            </div>
            <div className="ac">
              <BadgeStatus tom={WA_ST[c.status]?.tom || 'neutro'}>{WA_ST[c.status]?.t || c.status}</BadgeStatus>
              {podeGerenciar && <BotaoMini onClick={() => onNav('/integracoes')}>Configurar origem comercial</BotaoMini>}
            </div>
          </div>
        ))
      )}

      <div className="cfg-div" />
      <div className="cfg-sec" style={{ marginBottom: 4 }}>Facebook</div>
      <p style={{ fontSize: 11.5, color: 'var(--txt-2)', marginBottom: 13 }}>Páginas conectadas ao Messenger.</p>
      {fbCarregando ? (
        <div aria-hidden><Skeleton altura={44} raio={10} largura="70%" /></div>
      ) : fb.length === 0 ? (
        <p style={{ fontSize: 11.5, color: 'var(--txt-3)', padding: '10px 0' }}>Nenhuma Página conectada. Conecte em Integrações.</p>
      ) : (
        fb.map((p) => (
          <div className="cfa-canal" key={p.id}>
            <span className="ic"><IcFb /></span>
            <div className="tx"><div className="t">{p.pagina_nome || p.pagina_id}</div><div className="d">Messenger</div></div>
            <div className="ac"><BadgeStatus tom="ok">Conectado</BadgeStatus></div>
          </div>
        ))
      )}
    </CardVidro>
  );
}

/* ===================== Atendimento — config da organização ===================== */
function PainelConfigAtendimento({ anima, demo, seed, setSeed, aoAvisar, podeGerenciar }: {
  anima: boolean; demo: boolean; seed: SeedCfg | null; setSeed: Dispatch<SetStateAction<SeedCfg | null>>;
  aoAvisar: (a: Aviso) => void; podeGerenciar: boolean;
}) {
  const cfgQ = useConfigAtendimento();
  const salvar = useSalvarConfigAtendimento();
  const statusQ = useStatusDefs();
  const [c, setC] = useState<ConfigAtendimento | null>(null);
  const fonte = demo ? seed?.cfgAt ?? null : cfgQ.data ?? null;
  useEffect(() => { if (fonte) setC(fonte); }, [fonte]);

  const dis = !podeGerenciar;
  const toggleDia = (i: number) => setC((v) => v && ({ ...v, dias: v.dias.includes(i) ? v.dias.filter((d) => d !== i) : [...v.dias, i].sort() }));
  async function salvarCfg() {
    if (!c) return;
    try {
      if (demo) setSeed((s) => s && ({ ...s, cfgAt: c }));
      else await salvar.mutateAsync(c);
      aoAvisar({ tom: 'ok', texto: 'Configurações de atendimento salvas' });
    } catch (e) { aoAvisar({ tom: 'erro', texto: traduzCfg((e as Error).message) }); }
  }

  return (
    <CardVidro spot sobe={anima} className="cfg-painel" atraso={0.15} style={{ marginBottom: 12 }}>
      <div className="cfg-sec" style={{ marginBottom: 4 }}>Configurações de atendimento</div>
      <p style={{ fontSize: 11.5, color: 'var(--txt-2)', marginBottom: 13 }}>
        Horário, jornada e regras da operação — válidas para toda a organização.{dis ? ' Somente administradores editam.' : ''}
      </p>
      {!c ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-hidden><Skeleton altura={36} raio={9} /><Skeleton altura={36} raio={9} largura="58%" /></div>
      ) : (
        <>
          <div className="form-2col">
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-hini">Início do atendimento</label>
              <Input id="cfa-hini" type="time" value={c.horario_inicio} disabled={dis} onChange={(e) => setC({ ...c, horario_inicio: e.target.value })} />
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-hfim">Fim do atendimento</label>
              <Input id="cfa-hfim" type="time" value={c.horario_fim} disabled={dis} onChange={(e) => setC({ ...c, horario_fim: e.target.value })} />
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-semresp">Conversa sem resposta após (min)</label>
              <Input id="cfa-semresp" type="number" min={1} value={c.tempo_sem_resposta_min} disabled={dis} onChange={(e) => setC({ ...c, tempo_sem_resposta_min: Number(e.target.value) || 0 })} />
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-inat">Tempo de inatividade para encerrar (min) <span className="cfa-embreve" title="O encerramento automático por inatividade ainda não está ativo; a regra fica salva.">Em breve</span></label>
              <Input id="cfa-inat" type="number" min={0} value={c.tempo_inatividade_min} disabled={dis} onChange={(e) => setC({ ...c, tempo_inatividade_min: Number(e.target.value) || 0 })} />
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-stpad">Status padrão de nova conversa</label>
              <select id="cfa-stpad" className="inp" value={c.status_padrao} disabled={dis} onChange={(e) => setC({ ...c, status_padrao: e.target.value })}>
                <option value="">Padrão do sistema</option>
                {(statusQ.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
              </select>
            </div>
            <div className="campo" style={{ marginBottom: 0, gridColumn: '1 / -1' }}>
              <label>Dias de atendimento</label>
              <div className="cfa-dias">
                {DIAS_SEMANA.map((d) => (
                  <button key={d.i} type="button" className={c.dias.includes(d.i) ? 'chip on' : 'chip'} aria-pressed={c.dias.includes(d.i)} disabled={dis} onClick={() => toggleDia(d.i)}>{d.l}</button>
                ))}
              </div>
            </div>
            <div className="campo" style={{ marginBottom: 0, gridColumn: '1 / -1' }}>
              <label htmlFor="cfa-msg">Mensagem fora do horário <span className="cfa-embreve" title="A resposta automática fora do horário ainda não está ativa; a mensagem fica salva.">Em breve</span></label>
              <textarea id="cfa-msg" className="inp" rows={2} value={c.mensagem_fora_horario} disabled={dis} onChange={(e) => setC({ ...c, mensagem_fora_horario: e.target.value })} placeholder="Ex.: Nosso horário é das 8h às 18h. Retornaremos em breve." style={{ height: 'auto', padding: '8px 11px', resize: 'vertical', fontFamily: 'var(--fonte)' }} />
            </div>
          </div>
          {podeGerenciar && (
            <div className="cfa-rodape">
              <BotaoPrimario disabled={!demo && salvar.isPending} onClick={salvarCfg}>{!demo && salvar.isPending ? 'Salvando…' : 'Salvar configurações'}</BotaoPrimario>
            </div>
          )}
        </>
      )}
    </CardVidro>
  );
}

/* ===================== Atendimento — Status e Etiquetas ===================== */
function PainelStatusEtiquetas({ anima, canManage, section, aoAvisar }: { anima: boolean; canManage: boolean; section: string | null; aoAvisar: (a: Aviso) => void }) {
  const statusQ = useStatusDefs();
  const etqQ = useEtiquetas();
  const a = useAtendimentoActions();
  const statusCardRef = useRef<HTMLDivElement>(null);
  const etqCardRef = useRef<HTMLDivElement>(null);
  const [destaque, setDestaque] = useState<string | null>(null);

  useEffect(() => {
    if (!section) return;
    const alvo = section === 'etiquetas' ? etqCardRef.current : statusCardRef.current;
    if (!alvo) return;
    const t = setTimeout(() => {
      alvo.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setDestaque(section);
      setTimeout(() => setDestaque(null), 2200);
    }, 120);
    return () => clearTimeout(t);
  }, [section]);

  const statuses = (statusQ.data ?? []).slice().sort((x, y) => x.ordem - y.ordem);
  const etqs = (etqQ.data ?? []).slice().sort((x, y) => x.ordem - y.ordem);

  const [nsName, setNsName] = useState('');
  const [nsColor, setNsColor] = useState(PALETA_CORES[0]);
  const [etName, setEtName] = useState('');
  const [etColor, setEtColor] = useState(PALETA_CORES[1]);
  const [etDesc, setEtDesc] = useState('');
  const [del, setDel] = useState<{ s: StatusDef; count: number } | null>(null);
  const [subId, setSubId] = useState('');
  const [confirmar, setConfirmar] = useState<{ titulo: string; texto: string; acao: () => Promise<void> } | null>(null);
  const [confirmando, setConfirmando] = useState(false);

  /* popover de cor — portal (regra 10): .cfg-painel é vidro com backdrop-filter,
     que vira containing block de position:fixed; dentro dele o popover ficaria preso */
  const [picker, setPicker] = useState<{ kind: 'status' | 'etq'; id: string; orig: string; cor: string } | null>(null);
  const [pickerPos, setPickerPos] = useState({ left: -9999, top: -9999 });
  const pickerRect = useRef<DOMRect | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const [raizPop, setRaizPop] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!picker) return;
    const el = criarRaizPortalV2(document) as HTMLDivElement;
    setRaizPop(el);
    return () => { el.remove(); setRaizPop(null); };
  }, [!!picker]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(p: Promise<void>, ok: string) { try { await p; aoAvisar({ tom: 'ok', texto: ok }); } catch (e) { aoAvisar({ tom: 'erro', texto: (e as Error).message || 'Falha na operação' }); } }
  function persistirCor(kind: 'status' | 'etq', id: string, cor: string) { run(kind === 'status' ? a.atualizarStatus(id, { cor }) : a.atualizarEtiqueta(id, { cor }), 'Cor atualizada'); }
  function commitPending() { if (picker && picker.cor.toLowerCase() !== picker.orig.toLowerCase()) persistirCor(picker.kind, picker.id, picker.cor); }
  function openPicker(kind: 'status' | 'etq', id: string, cor: string, rect: DOMRect) { commitPending(); pickerRect.current = rect; setPickerPos({ left: -9999, top: -9999 }); setPicker({ kind, id, orig: cor, cor }); }
  function fecharPicker() { commitPending(); setPicker(null); }
  function aplicarCorPaleta(cor: string) { if (!picker) return; const { kind, id, orig } = picker; setPicker(null); if (cor.toLowerCase() !== orig.toLowerCase()) persistirCor(kind, id, cor); }
  const corDaRow = (kind: 'status' | 'etq', id: string, cor: string) => (picker && picker.kind === kind && picker.id === id ? picker.cor : cor);

  useLayoutEffect(() => {
    if (!picker || !pickerRef.current || !pickerRect.current) return;
    const el = pickerRef.current; const pw = el.offsetWidth; const ph = el.offsetHeight; const r = pickerRect.current;
    const left = Math.max(10, Math.min(r.left, window.innerWidth - pw - 10));
    let top = r.bottom + 6; if (top + ph > window.innerHeight - 10) top = Math.max(10, r.top - ph - 6);
    setPickerPos({ left, top });
  }, [picker, raizPop]);

  useEffect(() => {
    if (!picker) return;
    function onDown(e: MouseEvent) { const t = e.target as HTMLElement; if (pickerRef.current?.contains(t)) return; if (t.closest && t.closest('.atd-cor')) return; fecharPicker(); }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') fecharPicker(); }
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [picker]); // eslint-disable-line react-hooks/exhaustive-deps

  function moveStatus(idx: number, dir: -1 | 1) {
    const arr = statuses.map((s) => s.id); const j = idx + dir; if (j < 0 || j >= arr.length) return;
    [arr[idx], arr[j]] = [arr[j], arr[idx]]; run(a.reordenarStatus(arr), 'Ordem atualizada');
  }
  async function startDeleteStatus(s: StatusDef) {
    try {
      const count = await a.contarConversasComStatus(s.id);
      if (count > 0) { setDel({ s, count }); setSubId(statuses.find((x) => x.id !== s.id && x.ativo)?.id ?? ''); }
      else setConfirmar({ titulo: 'Excluir status', texto: `Excluir o status "${s.nome}"?`, acao: async () => run(a.excluirStatus(s.id, null), 'Status excluído') });
    } catch (e) { aoAvisar({ tom: 'erro', texto: (e as Error).message }); }
  }
  function confirmDeleteStatus() {
    if (!del) return;
    if (!subId) { aoAvisar({ tom: 'erro', texto: 'Escolha um status substituto.' }); return; }
    const id = del.s.id; setDel(null); run(a.excluirStatus(id, subId), 'Status excluído e conversas reatribuídas');
  }

  return (
    <>
      <div className={'vidro spot ' + (anima ? 'sobe ' : '') + (destaque === 'status' ? 'cfg-painel atd-bloco cfa-destaque' : 'cfg-painel atd-bloco')} ref={statusCardRef} style={{ animationDelay: '.2s', marginBottom: 12 }}>
        <div className="cfg-sec" style={{ marginBottom: 4 }}>Status das conversas</div>
        <p style={{ fontSize: 11.5, color: 'var(--txt-2)', marginBottom: 10 }}>
          Estados configuráveis usados em Dados do cliente e nos filtros. {canManage ? 'Crie, renomeie, defina cor, ordene, marque padrão, desative ou exclua.' : 'Somente administradores e gestores podem editar.'}
        </p>
        {statusQ.isLoading && <div aria-hidden><Skeleton altura={30} raio={8} /><Skeleton altura={30} raio={8} largura="72%" style={{ marginTop: 8 }} /></div>}
        {statuses.map((s, idx) => (
          <div className="atd-linha" key={s.id}>
            <button type="button" className="atd-cor" style={{ background: corDaRow('status', s.id, s.cor) }} disabled={!canManage} title="Alterar cor" aria-label="Alterar cor" onClick={(e) => openPicker('status', s.id, s.cor, e.currentTarget.getBoundingClientRect())} />
            <input className="atd-nome" defaultValue={s.nome} disabled={!canManage} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== s.nome) run(a.atualizarStatus(s.id, { nome: v }), 'Status renomeado'); }} />
            {s.sistema && <span className="atd-sys" title="Status de sistema">sistema</span>}
            {s.padrao
              ? <BadgeStatus tom="ok">Padrão</BadgeStatus>
              : canManage && <button type="button" className="atd-mini" title="Tornar padrão" onClick={() => run(a.definirStatusPadrao(s.id), '“' + s.nome + '” agora é o padrão')}><IcEstrela /></button>}
            <div className="atd-acoes">
              <button type="button" className="atd-mini" title="Subir" disabled={!canManage || idx === 0} onClick={() => moveStatus(idx, -1)}><IcUp /></button>
              <button type="button" className="atd-mini" title="Descer" disabled={!canManage || idx === statuses.length - 1} onClick={() => moveStatus(idx, 1)}><IcDown /></button>
              <button type="button" className={s.ativo ? 'tgl' : 'tgl off'} role="switch" aria-checked={s.ativo} title={s.ativo ? 'Ativo' : 'Inativo'} disabled={!canManage} onClick={() => run(a.atualizarStatus(s.id, { ativo: !s.ativo }), s.ativo ? 'Status desativado' : 'Status ativado')} />
              <button type="button" className="atd-mini perigo" title="Excluir" disabled={!canManage} onClick={() => startDeleteStatus(s)}><IcLixo /></button>
            </div>
          </div>
        ))}
        {del && (
          <div className="atd-del">
            O status <b>“{del.s.nome}”</b> está em uso por {del.count} conversa{del.count === 1 ? '' : 's'}. Escolha um substituto:
            <select className="inp" value={subId} onChange={(e) => setSubId(e.target.value)}>
              <option value="">Selecione…</option>
              {statuses.filter((x) => x.id !== del.s.id).map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
            </select>
            {/* destrutivo = btn-perigo (auditoria: primário platina não sinaliza perigo) */}
            <button type="button" className="p-btn btn-perigo btn-mini" onClick={confirmDeleteStatus}>Excluir e reatribuir</button>
            <BotaoMini onClick={() => setDel(null)}>Cancelar</BotaoMini>
          </div>
        )}
        {canManage && (
          <div className="atd-add">
            <input type="color" value={nsColor} onChange={(e) => setNsColor(e.target.value)} title="Cor" aria-label="Cor do novo status" />
            <Input placeholder="Novo status (ex.: Aguardando documento)" value={nsName} onChange={(e) => setNsName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && nsName.trim()) { run(a.criarStatus(nsName.trim(), nsColor), 'Status criado'); setNsName(''); } }} />
            <BotaoSec disabled={!nsName.trim()} onClick={() => { run(a.criarStatus(nsName.trim(), nsColor), 'Status criado'); setNsName(''); }}>＋ Adicionar</BotaoSec>
          </div>
        )}
      </div>

      <div className={'vidro spot ' + (anima ? 'sobe ' : '') + (destaque === 'etiquetas' ? 'cfg-painel atd-bloco cfa-destaque' : 'cfg-painel atd-bloco')} ref={etqCardRef} style={{ animationDelay: '.25s' }}>
        <div className="cfg-sec" style={{ marginBottom: 4 }}>Etiquetas</div>
        <p style={{ fontSize: 11.5, color: 'var(--txt-2)', marginBottom: 10 }}>
          Etiquetas coloridas aplicáveis a contatos, conversas e oportunidades. Não é possível duplicar o nome na organização.
        </p>
        {etqQ.isLoading && <div aria-hidden><Skeleton altura={30} raio={8} largura="64%" /></div>}
        {etqs.length === 0 && !etqQ.isLoading && <p style={{ fontSize: 11.5, color: 'var(--txt-3)', padding: '8px 0' }}>Nenhuma etiqueta ainda.</p>}
        {etqs.map((e) => (
          <div className="atd-linha" key={e.id}>
            <button type="button" className="atd-cor" style={{ background: corDaRow('etq', e.id, e.cor) }} disabled={!canManage} title="Alterar cor" aria-label="Alterar cor" onClick={(ev) => openPicker('etq', e.id, e.cor, ev.currentTarget.getBoundingClientRect())} />
            <input className="atd-nome" defaultValue={e.nome} disabled={!canManage} onKeyDown={(ev) => { if (ev.key === 'Enter') (ev.target as HTMLInputElement).blur(); }} onBlur={(ev) => { const v = ev.target.value.trim(); if (v && v !== e.nome) run(a.atualizarEtiqueta(e.id, { nome: v }), 'Etiqueta renomeada'); }} />
            <input className="atd-desc" placeholder="Descrição (opcional)" defaultValue={e.descricao ?? ''} disabled={!canManage} onBlur={(ev) => { const v = ev.target.value.trim(); if (v !== (e.descricao ?? '')) run(a.atualizarEtiqueta(e.id, { descricao: v || null }), 'Descrição atualizada'); }} />
            <div className="atd-acoes">
              <button type="button" className={e.ativo ? 'tgl' : 'tgl off'} role="switch" aria-checked={e.ativo} title={e.ativo ? 'Ativa' : 'Inativa'} disabled={!canManage} onClick={() => run(a.atualizarEtiqueta(e.id, { ativo: !e.ativo }), e.ativo ? 'Etiqueta desativada' : 'Etiqueta ativada')} />
              <button type="button" className="atd-mini perigo" title="Excluir" disabled={!canManage} onClick={() => setConfirmar({ titulo: 'Excluir etiqueta', texto: `Excluir a etiqueta "${e.nome}"?`, acao: async () => run(a.excluirEtiqueta(e.id), 'Etiqueta excluída') })}><IcLixo /></button>
            </div>
          </div>
        ))}
        {canManage && (
          <div className="atd-add">
            <input type="color" value={etColor} onChange={(e) => setEtColor(e.target.value)} title="Cor" aria-label="Cor da nova etiqueta" />
            <Input placeholder="Nova etiqueta" value={etName} onChange={(e) => setEtName(e.target.value)} />
            <Input placeholder="Descrição (opcional)" value={etDesc} onChange={(e) => setEtDesc(e.target.value)} />
            <BotaoSec disabled={!etName.trim()} onClick={() => { run(a.criarEtiqueta(etName.trim(), etColor, etDesc.trim() || null), 'Etiqueta criada'); setEtName(''); setEtDesc(''); }}>＋ Adicionar</BotaoSec>
          </div>
        )}
      </div>

      {picker && raizPop && createPortal(
        <div ref={pickerRef} className="cor-pop" style={{ left: pickerPos.left, top: pickerPos.top }} role="dialog" aria-label="Selecionar cor">
          <div className="cab-c">Cor</div>
          <div className="cor-swatches">
            {PALETA_CORES.map((c) => (
              <button key={c} type="button" className={c.toLowerCase() === picker.cor.toLowerCase() ? 'cor-sw sel' : 'cor-sw'} style={{ background: c }} title={c} aria-label={c} onClick={() => aplicarCorPaleta(c)} />
            ))}
          </div>
          <div className="cor-custom">
            <label className="cor-native" title="Cor personalizada">
              <input type="color" value={picker.cor} onChange={(ev) => setPicker((pp) => pp && ({ ...pp, cor: ev.target.value }))} />
              <span className="cor-native-sw" style={{ background: picker.cor }} />Personalizada
            </label>
            <span className="cor-hex">{picker.cor.toUpperCase()}</span>
            <BotaoMini onClick={fecharPicker}>Aplicar</BotaoMini>
          </div>
        </div>,
        raizPop,
      )}

      <ConfirmDialogV2
        aberto={!!confirmar}
        titulo={confirmar?.titulo ?? ''}
        mensagem={confirmar?.texto ?? ''}
        rotuloConfirmar="Excluir"
        destrutivo
        carregando={confirmando}
        aoConfirmar={async () => {
          const cf = confirmar; if (!cf) return;
          setConfirmando(true);
          try { await cf.acao(); setConfirmar(null); }
          finally { setConfirmando(false); }
        }}
        aoCancelar={() => { if (!confirmando) setConfirmar(null); }}
      />
    </>
  );
}

/* ===================== Notificações ===================== */
function PainelNotif({ anima, demo, seed, setSeed, aoAvisar }: {
  anima: boolean; demo: boolean; seed: SeedCfg | null; setSeed: Dispatch<SetStateAction<SeedCfg | null>>; aoAvisar: (a: Aviso) => void;
}) {
  const prefsQ = usePreferencias();
  const salvar = useSalvarPreferencias();
  const [p, setP] = useState<Prefs | null>(null);
  const fonte = demo ? seed?.prefs ?? null : prefsQ.data ?? null;
  useEffect(() => { if (fonte) setP(fonte); }, [fonte]);
  // só os grupos dos ambientes da pessoa (na Reviza, pelo perfil; fora dela, os dois)
  const ambientesP = usePapel().data?.ambientes;
  const temAmb = (a: 'cobrancas' | 'atendimento') => !isRevizaMode || !ambientesP || ambientesP.includes(a);
  const gruposNotif: AmbNotif[] = [...(temAmb('atendimento') ? ['atendimento' as const] : []), ...(temAmb('cobrancas') ? ['cobrancas' as const] : []), 'geral'];

  async function flip(grupo: 'notif_email' | 'notif_app', k: string, v: boolean) {
    if (!p) return;
    const np: Prefs = { ...p, [grupo]: { ...p[grupo], [k]: v } };
    setP(np);
    try {
      if (demo) setSeed((s) => s && ({ ...s, prefs: np }));
      else await salvar.mutateAsync(np);
    } catch (e) { aoAvisar({ tom: 'erro', texto: traduzCfg((e as Error).message) }); setP(p); }
  }

  return (
    <CardVidro spot sobe={anima} className="cfg-painel" atraso={0.15}>
      <div className="cfg-sec" style={{ marginBottom: 4 }}>Notificações</div>
      <p style={{ fontSize: 12, color: 'var(--txt-2)', marginBottom: 12 }}>Preferências individuais. As alterações são salvas automaticamente.</p>
      {!p ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-hidden><Skeleton altura={30} raio={8} /><Skeleton altura={30} raio={8} largura="76%" /><Skeleton altura={30} raio={8} largura="60%" /></div>
      ) : (
        <>
          {gruposNotif.map((amb, gi) => {
            const linhas = [
              ...NOTIF_EMAIL.filter((n) => n.amb === amb && (!n.soAtenvo || !isRevizaMode)).map((n) => ({ ...n, grupo: 'notif_email' as const })),
              ...NOTIF_APP.filter((n) => n.amb === amb && (!n.soAtenvo || !isRevizaMode)).map((n) => ({ ...n, grupo: 'notif_app' as const })),
            ];
            return (
              <div key={amb}>
                {gi > 0 && <div className="cfg-div" />}
                <div className="cfg-sec cfa-grupo-notif">{ROTULO_AMB_NOTIF[amb]}</div>
                {linhas.map((n) => (
                  <LinhaToggle key={n.grupo + n.k} ligado={!!p[n.grupo][n.k]} aoMudar={(v) => flip(n.grupo, n.k, v)}
                    titulo={<>{n.t}<span className="cfa-canal-notif">{n.grupo === 'notif_email' ? 'E-mail' : 'No aplicativo'}</span></>} descricao={n.d} />
                ))}
              </div>
            );
          })}
        </>
      )}
    </CardVidro>
  );
}

/* ===================== Preferências ===================== */
function PainelPrefs({ anima, demo, seed, setSeed, aoAvisar }: {
  anima: boolean; demo: boolean; seed: SeedCfg | null; setSeed: Dispatch<SetStateAction<SeedCfg | null>>; aoAvisar: (a: Aviso) => void;
}) {
  const prefsQ = usePreferencias();
  const salvar = useSalvarPreferencias();
  const [p, setP] = useState<Prefs | null>(null);
  const fonte = demo ? seed?.prefs ?? null : prefsQ.data ?? null;
  useEffect(() => { if (fonte) setP(fonte); }, [fonte]);

  async function persist(patch: Partial<Prefs>) {
    if (!p) return;
    const np = { ...p, ...patch };
    setP(np);
    try {
      if (demo) setSeed((s) => s && ({ ...s, prefs: np }));
      else await salvar.mutateAsync(np);
      if (patch.densidade) document.documentElement.dataset.densidade = patch.densidade;
    } catch (e) { aoAvisar({ tom: 'erro', texto: traduzCfg((e as Error).message) }); setP(p); }
  }
  useEffect(() => { if (p?.densidade) document.documentElement.dataset.densidade = p.densidade; }, [p?.densidade]);

  return (
    <CardVidro spot sobe={anima} className="cfg-painel" atraso={0.15}>
      <div className="cfg-sec" style={{ marginBottom: 4 }}>Preferências</div>
      <p style={{ fontSize: 11.5, color: 'var(--txt-2)', marginBottom: 12 }}>Personalize a aparência e o comportamento. Salvas na sua conta.</p>
      {!p ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} aria-hidden><Skeleton altura={36} raio={9} /><Skeleton altura={36} raio={9} largura="66%" /></div>
      ) : (
        <>
          {/* Tema (Claro/Escuro/Sistema) do v1 NÃO é exposto: Platina é tema único
              (precedente do login). A preferência salva (prefs.tema) fica intacta. */}
          <div className="form-2col">
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-p-idioma">Idioma</label>
              <select id="cfa-p-idioma" className="inp" value="pt-BR" disabled><option value="pt-BR">Português (Brasil)</option></select>
              <div className="cfa-desc-c">Idioma da interface.</div>
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-p-data">Formato de data</label>
              <select id="cfa-p-data" className="inp" value={p.formato_data} onChange={(e) => persist({ formato_data: e.target.value })}>
                <option value="dd/MM/yyyy">DD/MM/AAAA</option>
                <option value="MM/dd/yyyy">MM/DD/AAAA</option>
                <option value="yyyy-MM-dd">AAAA-MM-DD</option>
              </select>
              <div className="cfa-desc-c">Como as datas são exibidas.</div>
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-p-dens">Densidade da interface</label>
              <select id="cfa-p-dens" className="inp" value={p.densidade} onChange={(e) => persist({ densidade: e.target.value as Prefs['densidade'] })}>
                <option value="confortavel">Confortável</option>
                <option value="compacta">Compacta</option>
              </select>
              <div className="cfa-desc-c">Espaçamento de listas e tabelas.</div>
            </div>
            <div className="campo" style={{ marginBottom: 0 }}>
              <label htmlFor="cfa-p-home">Página inicial</label>
              <select id="cfa-p-home" className="inp" value={p.pagina_inicial} onChange={(e) => persist({ pagina_inicial: e.target.value })}>
                <option value="/whatsapp">WhatsApp</option>
                <option value="/kanban">Kanban</option>
                {!isRevizaMode && <option value="/relatorios">Relatórios</option>}
              </select>
              <div className="cfa-desc-c">Tela exibida ao entrar.</div>
            </div>
          </div>
          <div className="cfg-div" />
          {/* Modo de Performance — preferência POR DISPOSITIVO (localStorage,
              lib/perf.ts), não entra nas Prefs da conta: quem engasga é a
              máquina. Manual vence a auto-detecção; aplica na hora, sem reload. */}
          <div className="cfa-perf">
            <div className="tx">
              <div className="t">Modo de Performance</div>
              <div className="d">Modo Leve desativa efeitos visuais pesados para rodar mais fluido em computadores mais antigos. Salvo neste computador.</div>
            </div>
            <PerfSegmentado />
          </div>
          <div className="cfg-div" />
          <LinhaToggle ligado={!!p.mostrar_dicas} aoMudar={(v) => persist({ mostrar_dicas: v })} titulo="Mostrar dicas e tutoriais" descricao="Sugestões contextuais pela interface." />
          <LinhaToggle ligado={!!p.sons} aoMudar={(v) => persist({ sons: v })} titulo="Reproduzir sons" descricao="Efeitos sonoros em ações e alertas (respeita o som de notificação)." />
        </>
      )}
    </CardVidro>
  );
}

/* Automático / Leve / Completo — estado próprio (não passa pelo persist das
   Prefs: vive no localStorage do dispositivo). salvarModoPerf re-resolve e
   re-aplica [data-perf] na raiz imediatamente, sem reload; a assinatura
   mantém o controle em sincronia com o alternador da topbar. */
function PerfSegmentado() {
  const [modo, setModo] = useState<ModoPerf>(() => lerModoPerf());
  useEffect(() => assinarModoPerf(setModo), []);
  return (
    <Segmentado
      rotulo="Modo de Performance"
      valor={modo}
      aoMudar={(v) => { setModo(v); salvarModoPerf(v); }}
      opcoes={[
        { valor: 'auto', rotulo: 'Automático' },
        { valor: 'lite', rotulo: 'Leve' },
        { valor: 'full', rotulo: 'Completo' },
      ]}
    />
  );
}
