/* =====================================================================
   BARRA NO FORMATO DA ALLANA (dono 14/12: "copia esse sistema [a Allana]… do mesmo formato, com animaçãozinha").
   - uma pílula PRETA flutuante à esquerda: fechada mostra só os ícones; ao chegar o mouse ela ABRE por cima
     do conteúdo, com os nomes entrando um atrás do outro;
   - no alto, o lugar da LOGO DA EMPRESA ("inserir foto": eles colocam a logo deles — sem o ícone de antes);
   - embaixo dela, a troca de área (Cobranças / Atendimento / Configurações), como a troca de empresa da Allana;
   - os itens são os MESMOS do menu de antes (mesmo filtro de papel), separados por grupo; a marca do item
     aberto DESLIZA até ele, e um realce acompanha o mouse;
   - no pé: Configurações, o tema e a conta.
   Celular (≤760px): a barra sai da tela e o botão do topo a abre por cima, já aberta, com um véu atrás.
   ===================================================================== */
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import { IRMAS, ICONE_AMBIENTE, rotuloAtalho, type AmbienteBarra, type GrupoBarra, type ItemBarra, type ModoBarra } from './BarraAlfa';
import { BotaoAreaAllana, type AllanaNaBarra } from './BotaoAreaAllana';
import { lerLogo } from '../lib/capsulaAlfa';
import './barra-capsula.css';
import './barra-allana.css';

const svg = (corpo: ReactNode, tam = 18) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">{corpo}</svg>
);
export const IcCasa = () => svg(<><path d="M3.5 10.5 12 3.5l8.5 7" /><path d="M5.5 9v10.5h13V9" /><path d="M10 19.5v-5h4v5" /></>);
const IcSol = () => svg(<><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19" /></>);
const IcLua = () => svg(<path d="M20 14.5A8 8 0 0 1 9.5 4 7 7 0 1 0 20 14.5z" />);
const IcEngrenagem = () => svg(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>);
export const IcMenu = () => svg(<><path d="M4 7h16M4 12h16M4 17h16" /></>);
export const IcCamera = () => svg(<><path d="M4 8.5h3l1.6-2.5h6.8L17 8.5h3v11H4z" /><circle cx="12" cy="13.5" r="3.4" /></>);
export const IcPaleta = () => svg(<><path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.3 0 1.9-.8 1.9-1.7 0-1.3-1.2-1.6-1.2-2.8 0-1 .8-1.7 1.8-1.7h2.3c2.2 0 3.7-1.6 3.7-3.6 0-4-3.8-7.2-8.5-7.2z" /><circle cx="7.6" cy="11" r="1.1" /><circle cx="10.4" cy="7.4" r="1.1" /><circle cx="14.8" cy="7.6" r="1.1" /></>);
const IcSetas = () => svg(<path d="M8 15l4 4 4-4M8 9l4-4 4 4" />, 14);
const IcCheck = () => svg(<path d="M20 6 9 17l-5-5" />, 15);

/** a logo da empresa guardada neste aparelho; atualiza quando ela muda no painel "Cores e logo" */
export function useLogoEmpresa(): string | null {
  const [logo, setLogo] = useState<string | null>(lerLogo);
  useEffect(() => {
    const f = () => setLogo(lerLogo());
    window.addEventListener('reviza-aparencia', f);
    window.addEventListener('storage', f);
    return () => { window.removeEventListener('reviza-aparencia', f); window.removeEventListener('storage', f); };
  }, []);
  return logo;
}

export type BarraCapsulaProps = {
  modo: ModoBarra;
  sobreposta: boolean;
  aoFecharSobreposta: () => void;
  carregando: boolean;
  /** as áreas que a pessoa tem (Cobranças, Atendimento, Configurações) e a que está na tela */
  ambientes: AmbienteBarra[];
  ambienteAtual: AmbienteBarra | null;
  aoTrocarAmbiente: (id: string) => void;
  /** os itens da área que está na tela */
  grupos: GrupoBarra[];
  rodape: ItemBarra[];
  /** o ambiente Configurações (no pé), quando a pessoa o tem */
  config?: { rota: string; ativo: boolean } | null;
  tema: 'dark' | 'light';
  aoAlternarTema: () => void;
  conta?: { nome: string; cargo: string; iniciais: string } | null;
  aoAbrirConta: (r: DOMRect) => void;
  contaAberta: boolean;
  /** abre o painel "Cores e logo" (o lugar da logo leva até ele) */
  aoAbrirAparencia: () => void;
  aoBuscar: () => void;
  aoSair: () => void;
  /** a Allana grande no meio da barra (18/12, como na Reviza): abre o balão dela e, para o administrador, a área dela */
  allana?: AllanaNaBarra | null;
};

/* ---------- A ORGANIZAÇÃO DA BARRA, como a da Allana (dono 14/12: "quero que a barra deles fique igual, organizada dessa
   maneira"): títulos de seção e PASTAS que abrem e fecham (os itens de dentro ficam recuados, com uma linha guia).
   Vale para as três áreas: o item que a pessoa não tem (papel/recurso) simplesmente não aparece; pasta com um item só
   vira item solto; o que não estiver aqui cai no fim, com o título do grupo de sempre. ---------- */
const icPasta = {
  vendas: svg(<><rect x="3.5" y="4" width="17" height="16" rx="2.5" /><path d="M9.5 4v16M15 4v16" /></>),
  equipe: svg(<><path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20" /><circle cx="10" cy="8" r="3.5" /><path d="M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.3M15.5 4.6a3.5 3.5 0 0 1 0 6.8" /></>),
  auto: svg(<><rect x="3" y="3.5" width="7" height="7" rx="1.6" /><rect x="14" y="13.5" width="7" height="7" rx="1.6" /><path d="M10 7h3.5a3 3 0 0 1 3 3v3.5" /></>),
  ferramentas: svg(<path d="M14.7 6.3a4 4 0 0 0 5 5L21 13l-7 7-2-2 1.6-1.6a4 4 0 0 1-5-5L3.5 6.5 6.5 3.5l4.9 5.1z" />),
  clientes: svg(<><circle cx="12" cy="8" r="3.6" /><path d="M5 20a7 7 0 0 1 14 0" /></>),
  mensagens: svg(<><path d="M21 3 10 14" /><path d="m21 3-7 18-4-7-7-4z" /></>),
  admin: svg(<><path d="M12 3 4.5 6v5.5c0 4.5 3.2 8.2 7.5 9.5 4.3-1.3 7.5-5 7.5-9.5V6z" /><path d="m9 12 2 2 4-4" /></>),
  ajustes: svg(<><path d="M20 7h-9M14 17H5" /><circle cx="17" cy="17" r="3" /><circle cx="7" cy="7" r="3" /></>),
  treinar: svg(<><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3" /><path d="M7.5 15h9" /></>),
};
type Pasta = { pasta: string; rotulo: string; icone: ReactNode; filhos: string[] };
type Secao = { rotulo: string; itens: (string | Pasta)[] };
const ARVORE: Secao[] = [
  // Atendimento (dono 14/12, 2ª: "a parte de inteligência pode remover toda… automação tu vai tirar; pendências e
  // remarketing removem; a planilha de clientes tem que ficar nas vendas, e a agenda também")
  { rotulo: 'Atendimento', itens: ['whatsapp', 'pos-venda',
    { pasta: 'vendas', rotulo: 'Vendas', icone: icPasta.vendas, filhos: ['kanban', 'contatos', 'planilha-clientes', 'fila-iris', 'presenciais', 'agenda'] },
    { pasta: 'time', rotulo: 'Equipe', icone: icPasta.equipe, filhos: ['tarefas', 'chat-equipe', 'scripts'] }] },
  // Automações só na Reviza (no Atenvo saíram do menu); some sozinho onde não há os itens
  { rotulo: 'Inteligência', itens: [
    { pasta: 'automacoes', rotulo: 'Automações', icone: icPasta.auto, filhos: ['agendamentos', 'automacoes/sequencias', 'automacoes/palavras', 'automacoes/formularios', 'automacoes/disparos'] }] },
  // Gestão: Dashboard e Painel da Equipe (antes o Painel caía solto no fim do menu — era o "bugado")
  { rotulo: 'Gestão', itens: ['dashboard', 'equipe',
    { pasta: 'ferramentas', rotulo: 'Ferramentas', icone: icPasta.ferramentas, filhos: ['ferramentas/unificador', 'ferramentas/conversor', 'ferramentas/coletor-inss'] }, 'novidades', 'correcoes'] },
  // Cobranças
  { rotulo: 'Visão geral', itens: ['cobrancas/painel', 'cobrancas/atendentes'] },
  { rotulo: 'Carteira', itens: ['cobrancas/planilha',
    { pasta: 'cob-clientes', rotulo: 'Clientes', icone: icPasta.clientes, filhos: ['cobrancas/novos', 'cobrancas/cancelados', 'cobrancas/clientes', 'cobrancas/ciclos'] },
    'cobrancas/financeiro', 'cobrancas/calendario'] },
  { rotulo: 'WhatsApp', itens: ['cobrancas/conversas',
    { pasta: 'cob-msg', rotulo: 'Mensagens', icone: icPasta.mensagens, filhos: ['cobrancas/regua', 'cobrancas/envios', 'cobrancas/numeros'] }] },
  { rotulo: 'Equipe', itens: ['cobrancas/avisos', 'cobrancas/analise',
    { pasta: 'cob-adm', rotulo: 'Administração', icone: icPasta.admin, filhos: ['cobrancas/registros', 'cobrancas/usuarios'] }] },
  // Configurações
  { rotulo: 'Conexões', itens: ['config/whatsapp', 'config/integracoes'] },
  { rotulo: 'Equipe', itens: ['config/usuarios', 'config/equipes', 'config/registros'] },
  { rotulo: 'Atendimento', itens: ['config/iris', 'config/atendimento',
    { pasta: 'cfg-auto', rotulo: 'Avisos automáticos', icone: icPasta.auto, filhos: ['config/retomada', 'config/aviso-espera', 'config/avisos-equipe'] },
    { pasta: 'cfg-funil', rotulo: 'Funil e clientes', icone: icPasta.ajustes, filhos: ['config/venda', 'config/campos', 'config/lembrete', 'config/cofre', 'config/produtos'] },
    { pasta: 'cfg-int', rotulo: 'Sistemas de fora', icone: icPasta.ferramentas, filhos: ['config/webhooks', 'config/importacao'] }] },
  { rotulo: 'Minha conta', itens: ['config/conta', 'config/notificacoes', 'config/preferencias'] },
  // Allana (área, 18/12 — a mesma da Reviza)
  { rotulo: 'Allana', itens: ['allana', 'allana/pessoas'] },
  { rotulo: 'Atendimento automático', itens: ['allana/respostas', 'allana/disparo', 'allana/remarketing', 'allana/automacoes', 'allana/avisos'] },
  { rotulo: 'Inteligência', itens: ['allana/inteligencia', 'allana/agentes',
    { pasta: 'al-treinar', rotulo: 'Treinar', icone: icPasta.treinar, filhos: ['allana/treinar', 'allana/testar', 'allana/qualidade'] }] },
  { rotulo: 'Saldo e gastos', itens: ['allana/saldo', 'allana/previsao', 'allana/recarga', 'allana/relatorios'] },
];
type Entrada = { tipo: 'item'; item: ItemBarra } | { tipo: 'pasta'; id: string; rotulo: string; icone: ReactNode; filhos: ItemBarra[] };
/** monta as seções da barra a partir dos itens que a pessoa tem (os grupos de sempre) */
function organizar(grupos: GrupoBarra[], tirar: Set<string>): { rotulo: string; entradas: Entrada[] }[] {
  const porSlug = new Map<string, ItemBarra>();
  for (const g of grupos) for (const it of g.itens) if (!tirar.has(it.slug)) porSlug.set(it.slug, it);
  const usados = new Set<string>();
  const saida: { rotulo: string; entradas: Entrada[] }[] = [];
  for (const sec of ARVORE) {
    const entradas: Entrada[] = [];
    for (const e of sec.itens) {
      if (typeof e === 'string') { const it = porSlug.get(e); if (it && !usados.has(e)) { usados.add(e); entradas.push({ tipo: 'item', item: it }); } continue; }
      const filhos = e.filhos.map((f) => porSlug.get(f)).filter((x): x is ItemBarra => !!x && !usados.has(x.slug));
      filhos.forEach((f) => usados.add(f.slug));
      if (filhos.length === 1) entradas.push({ tipo: 'item', item: filhos[0] });
      else if (filhos.length > 1) entradas.push({ tipo: 'pasta', id: e.pasta, rotulo: e.rotulo, icone: e.icone, filhos });
    }
    if (entradas.length) saida.push({ rotulo: sec.rotulo, entradas });
  }
  for (const g of grupos) {
    const sobra = g.itens.filter((it) => porSlug.has(it.slug) && !usados.has(it.slug));
    if (sobra.length) saida.push({ rotulo: g.rotulo, entradas: sobra.map((item) => ({ tipo: 'item' as const, item })) });
  }
  return saida;
}
const CHAVE_PASTAS = 'reviza.barra-pastas';
const CHAVE_FIXA = 'reviza.barra-fixa';
/* a mola da Allana (framer: 420/38/0.9) em curva CSS; navegador antigo cai numa curva comum */
const MOLA_CSS = typeof CSS !== 'undefined' && CSS.supports('transition-timing-function', 'linear(0, 1)')
  ? 'linear(0, 0.0255, 0.0823, 0.1569, 0.2398, 0.3244, 0.4067, 0.4840, 0.5550, 0.6189, 0.6756, 0.7253, 0.7686, 0.8059, 0.8378, 0.8650, 0.8880, 0.9073, 0.9236, 0.9371, 0.9484, 0.9578, 0.9655, 0.9719, 0.9772, 0.9815, 0.9850, 0.9879, 0.9902, 0.9921, 0.9937, 0.9949, 0.9959, 0.9968, 0.9974, 0.9979, 0.9984, 0.9987, 0.9990, 0.9992, 0.9994, 0.9995, 1)'
  : 'cubic-bezier(.16, 1, .3, 1)';
const IcSeta = () => svg(<path d="m6 9 6 6 6-6" />, 14);
const IcSair = () => svg(<><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" /></>, 16);
const IcAlfinete = () => svg(<><path d="M12 17v5" /><path d="M9 10.8V5h6v5.8l2.5 3.2h-11z" /><path d="M8 5h8" /></>, 16);
const IcLupa = () => svg(<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>);

type ItemProps = { to: string; rotulo: string; icone: ReactNode; i: number; badge?: number; ativoExtra?: boolean; aoEscolher?: () => void; aoPassar: (el: HTMLElement | null) => void; fim?: boolean; sub?: boolean; escondido?: boolean };
function Item({ to, rotulo, icone, i, badge, ativoExtra, aoEscolher, aoPassar, fim, sub, escondido }: ItemProps) {
  const n = badge && badge > 0 ? (badge > 99 ? '99+' : String(badge)) : '';
  return (
    <NavLink to={to} end={fim} aria-label={n ? `${rotulo} (${n})` : undefined}
      className={({ isActive }) => (isActive || ativoExtra ? 'cap-i on' : 'cap-i') + (sub ? ' cap-sub' : '')} aria-current={ativoExtra ? 'page' : undefined}
      tabIndex={escondido ? -1 : undefined}
      style={{ '--i': i } as CSSProperties} onClick={aoEscolher}
      onMouseEnter={(e) => aoPassar(e.currentTarget)} onFocus={(e) => aoPassar(e.currentTarget)}>
      {!sub && <span className="cap-ico">{icone}</span>}
      <span className={sub ? 'cap-tx' : 'cap-fade cap-tx'}>{rotulo}</span>
      {n && <span className="cap-n num" aria-hidden>{n}</span>}
    </NavLink>
  );
}

export function BarraCapsula(p: BarraCapsulaProps) {
  const raiz = useRef<HTMLElement>(null);
  const trilho = useRef<HTMLElement>(null);
  const luz = useRef<HTMLSpanElement>(null);
  const realce = useRef<HTMLSpanElement>(null);
  const { pathname } = useLocation();
  const [quente, setQuente] = useState(false);
  const [trocaAberta, setTrocaAberta] = useState(false);
  const [fixa, setFixa] = useState(() => { try { return localStorage.getItem(CHAVE_FIXA) === '1'; } catch { return false; } });
  const [pastas, setPastas] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem(CHAVE_PASTAS) ?? '{}'); } catch { return {}; } });
  const timer = useRef<number>();
  const gaveta = p.modo === 'gaveta';
  const aberta = gaveta ? p.sobreposta : (fixa || quente || trocaAberta || p.contaAberta);
  useLayoutEffect(() => { raiz.current?.toggleAttribute('inert', gaveta && !p.sobreposta); }, [gaveta, p.sobreposta]);
  // barra aberta (fixa OU com o mouse em cima): o conteúdo anda para o lado e volta quando ela fecha (dono 14/12).
  // LEVE para PC simples: o espaço muda UMA vez (um único recálculo da tela) e o conteúdo só DESLIZA (transform,
  // que a placa de vídeo faz sozinha) — nada de recalcular a tela a cada quadro.
  const empurrada = useRef<boolean | null>(null);
  useLayoutEffect(() => {
    const r = document.documentElement;
    const depois = aberta && !gaveta;
    const antes = empurrada.current;
    empurrada.current = depois;
    // o atributo sempre acompanha o estado (mesmo quando o React remonta a barra)
    if (antes === depois || antes === null) { if (depois) r.setAttribute('data-cap-fixa', ''); else r.removeAttribute('data-cap-fixa'); return; }
    const app = raiz.current?.closest('.p-app') as HTMLElement | null;
    const principal = app?.querySelector(':scope > .principal') as HTMLElement | null;
    const padAntes = app ? parseFloat(getComputedStyle(app).paddingLeft) : 0;
    if (depois) r.setAttribute('data-cap-fixa', ''); else r.removeAttribute('data-cap-fixa');
    if (!app || !principal || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const dx = padAntes - parseFloat(getComputedStyle(app).paddingLeft);
    if (!dx) return;
    for (const el of Array.from(principal.children) as HTMLElement[]) {
      if (getComputedStyle(el).position === 'fixed') continue;
      // se ainda estava deslizando, parte de onde está (sem pulo)
      const resto = new DOMMatrixReadOnly(getComputedStyle(el).transform === 'none' ? undefined : getComputedStyle(el).transform).m41;
      el.getAnimations().forEach((a) => { if ((a as Animation & { id: string }).id === 'cap-desliza') a.cancel(); });
      const a = el.animate([{ transform: `translateX(${dx + resto}px)` }, { transform: 'translateX(0)' }], { duration: 440, easing: MOLA_CSS });
      a.id = 'cap-desliza';
    }
  }, [aberta, gaveta]);
  useEffect(() => () => document.documentElement.removeAttribute('data-cap-fixa'), []);
  const alternarFixa = () => setFixa((v) => { try { localStorage.setItem(CHAVE_FIXA, v ? '0' : '1'); } catch { /* só nesta sessão */ } return !v; });
  const alternarPasta = (id: string, v?: boolean) => setPastas((a) => {
    const n = { ...a, [id]: v ?? !a[id] };
    try { localStorage.setItem(CHAVE_PASTAS, JSON.stringify(n)); } catch { /* só nesta sessão */ }
    return n;
  });

  // abre ao chegar o mouse (um instante depois, para não abrir só de passar), fecha um pouco depois de sair
  const entrar = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setQuente(true), 70); };
  const sair = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => { setQuente(false); passar(null); }, 240); };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => { setTrocaAberta(false); }, [pathname]);

  const irma = (slug: string) => IRMAS[slug]?.some((s) => pathname === '/' + s) ?? false;
  const ehAtivo = (slug: string) => pathname === '/' + slug || (slug !== 'allana' && pathname.startsWith('/' + slug + '/')) || irma(slug);
  const secoes = p.carregando ? [] : organizar(p.grupos, new Set());
  // a Allana fica no meio: logo depois de Vendas no Atendimento (como na Reviza); nas outras áreas, no fim da primeira seção
  const temVendas = secoes.some((sc) => sc.entradas.some((e) => e.tipo === 'pasta' && e.id === 'vendas'));
  // a pasta da tela aberta abre sozinha
  useEffect(() => {
    for (const sc of secoes) for (const e of sc.entradas) if (e.tipo === 'pasta' && e.filhos.some((f) => ehAtivo(f.slug)) && !pastas[e.id]) alternarPasta(e.id, true);
  }, [pathname, p.grupos]); // eslint-disable-line react-hooks/exhaustive-deps

  // a marca do item aberto desliza até ele (e acompanha a barra e as pastas abrindo/fechando)
  // 14/12 (dono: "o rosa vai pra cima meio bugadinho"): antes a marca calculava o destino UMA vez e o item ainda
  // estava andando (as pastas fechando junto com a barra) → ia para o lugar velho e dava um segundo pulo.
  // Agora é uma MOLA de verdade (a da Allana: 460/36) que PERSEGUE o item a cada quadro até assentar.
  const mola = useRef({ ini: false, raf: 0, el: null as HTMLElement | null, preso: false, x: 0, y: 0, w: 0, h: 0, vx: 0, vy: 0, vw: 0, vh: 0 });
  const posicionar = useCallback(() => {
    const t = trilho.current; const l = luz.current; if (!t || !l) return;
    const m = mola.current;
    const alvo = () => { const at = t.querySelector<HTMLElement>('.cap-i.on'); return at && at.offsetHeight > 0 ? at : null; };
    const pinta = () => {
      l.style.transform = `translate3d(${m.x}px, ${m.y}px, 0)`;
      l.style.width = `${m.w}px`; l.style.height = `${m.h}px`;
    };
    const a0 = alvo();
    if (!a0) { l.style.opacity = '0'; m.ini = false; return; }
    l.style.opacity = '1';
    if (!m.ini || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      Object.assign(m, { ini: true, el: a0, preso: true, x: a0.offsetLeft, y: a0.offsetTop, w: a0.offsetWidth, h: a0.offsetHeight, vx: 0, vy: 0, vw: 0, vh: 0 });
      pinta(); return;
    }
    // trocou de item → a mola leva até o novo; o MESMO item andando (pasta fechando em cima) → vai colada nele
    if (a0 !== m.el) { m.el = a0; m.preso = false; }
    if (m.raf) return; // já está correndo: segue o item onde ele estiver
    let ultimo = performance.now(); let quietos = 0;
    const passo = (agora: number) => {
      const at = alvo(); if (!at) { m.raf = 0; return; }
      const alvoV = { x: at.offsetLeft, y: at.offsetTop, w: at.offsetWidth, h: at.offsetHeight };
      if (at !== m.el) { m.el = at; m.preso = false; }
      if (m.preso) {
        const parado = alvoV.x === m.x && alvoV.y === m.y && alvoV.w === m.w && alvoV.h === m.h;
        Object.assign(m, alvoV); pinta();
        if (parado && ++quietos > 3) { m.raf = 0; return; }
        if (!parado) quietos = 0;
        ultimo = agora; m.raf = requestAnimationFrame(passo); return;
      }
      let dt = Math.min(0.034, (agora - ultimo) / 1000); ultimo = agora;
      let andando = false;
      // dois meios-passos: estável mesmo quando o PC engasga um quadro
      for (let k = 0; k < 2; k++) {
        const d = dt / 2;
        for (const c of ['x', 'y', 'w', 'h'] as const) {
          const v = ('v' + c) as 'vx' | 'vy' | 'vw' | 'vh';
          m[v] += (-460 * (m[c] - alvoV[c]) - 36 * m[v]) * d;
          m[c] += m[v] * d;
        }
      }
      for (const c of ['x', 'y', 'w', 'h'] as const) if (Math.abs(m[c] - alvoV[c]) > 0.4 || Math.abs(m[('v' + c) as 'vx']) > 4) andando = true;
      if (!andando && ++quietos > 2) { Object.assign(m, alvoV, { vx: 0, vy: 0, vw: 0, vh: 0, preso: true }); pinta(); m.raf = 0; return; }
      if (andando) quietos = 0;
      pinta();
      m.raf = requestAnimationFrame(passo);
    };
    m.raf = requestAnimationFrame(passo);
  }, []);
  useEffect(() => () => cancelAnimationFrame(mola.current.raf), []);
  useLayoutEffect(posicionar, [pathname, p.grupos, p.rodape, p.carregando, pastas, aberta, posicionar]);
  // ao abrir/fechar a barra ou uma pasta, o realce do mouse some (o item embaixo dele mudou de lugar)
  useLayoutEffect(() => { if (realce.current) realce.current.style.opacity = '0'; }, [aberta, pastas, pathname]);
  useEffect(() => {
    const t = trilho.current; if (!t) return;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(posicionar) : null; ro?.observe(t);
    // o esfumado em cima/embaixo só aparece quando há itens escondidos daquele lado
    const sombras = () => {
      t.toggleAttribute('data-rola-cima', t.scrollTop > 2);
      t.toggleAttribute('data-rola-baixo', t.scrollTop + t.clientHeight < t.scrollHeight - 2);
    };
    const fim = () => { posicionar(); sombras(); };
    const ro2 = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sombras) : null;
    ro2?.observe(t); if (t.firstElementChild) ro2?.observe(t.lastElementChild as Element);
    t.addEventListener('transitionend', fim); t.addEventListener('scroll', sombras, { passive: true });
    sombras();
    return () => { ro?.disconnect(); ro2?.disconnect(); t.removeEventListener('transitionend', fim); t.removeEventListener('scroll', sombras); };
  }, [posicionar]);
  // o realce do mouse vai de item em item
  const passar = (el: HTMLElement | null) => {
    const r = realce.current; if (!r) return;
    if (!el || el.classList.contains('on')) { r.style.opacity = '0'; return; }
    r.style.opacity = '1';
    r.style.transform = `translate(${el.offsetLeft}px, ${el.offsetTop}px)`;
    r.style.height = `${el.offsetHeight}px`;
    r.style.width = `${el.offsetWidth}px`;
  };
  // o item aberto fica à vista dentro do trilho (ele rola quando a tela é baixa)
  useEffect(() => {
    const t = trilho.current; const at = t?.querySelector<HTMLElement>('.cap-i.on');
    if (!t || !at) return;
    const topo = at.offsetTop; const fim = topo + at.offsetHeight;
    if (topo < t.scrollTop) t.scrollTop = Math.max(0, topo - 12);
    else if (fim > t.scrollTop + t.clientHeight) t.scrollTop = fim - t.clientHeight + 12;
  }, [pathname, p.grupos]);
  // ao abrir a barra, as pastas crescem: espera a animação e mostra de novo o item aberto (o de dentro da pasta)
  useEffect(() => {
    const id = window.setTimeout(() => {
      const t = trilho.current; if (!t) return;
      const ats = t.querySelectorAll<HTMLElement>('.cap-i.on'); const at = ats[ats.length - 1];
      if (!at || at.offsetHeight === 0) return;
      const topo = at.offsetTop; const fim = topo + at.offsetHeight;
      if (topo < t.scrollTop || fim > t.scrollTop + t.clientHeight) t.scrollTo({ top: Math.max(0, topo - t.clientHeight / 3), behavior: 'smooth' });
    }, 420);
    return () => window.clearTimeout(id);
  }, [aberta]);
  // Esc fecha a troca de área e a gaveta do celular
  useEffect(() => {
    if (!p.sobreposta && !trocaAberta) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      if (trocaAberta) setTrocaAberta(false); else p.aoFecharSobreposta();
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [p.sobreposta, trocaAberta, p.aoFecharSobreposta]); // eslint-disable-line react-hooks/exhaustive-deps
  // clique fora fecha a troca de área
  useEffect(() => {
    if (!trocaAberta) return;
    const fora = (e: MouseEvent) => { if (raiz.current && !raiz.current.contains(e.target as Node)) setTrocaAberta(false); };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [trocaAberta]);

  const escolher = p.sobreposta ? p.aoFecharSobreposta : undefined;
  const amb = p.ambienteAtual;
  const nav = useNavigate();
  let idx = 0;

  return (
    <>
      <aside ref={raiz} id="ba-barra" className="cap-barra" aria-label="Barra lateral" data-modo={p.modo} data-x={aberta ? '1' : '0'}
        data-aberta={p.sobreposta || undefined}
        onMouseEnter={gaveta ? undefined : entrar} onMouseLeave={gaveta ? undefined : sair}
        onFocusCapture={gaveta ? undefined : () => { window.clearTimeout(timer.current); setQuente(true); }}
        onBlurCapture={gaveta ? undefined : (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) sair(); }}>
        <div className="cap-clip">
          {/* a logo da Allana no alto (dono 14/12): fechada mostra só o símbolo; aberta, a logo inteira */}
          <Link to="/inicio" className="cap-logo" onClick={escolher} aria-label="Allana IA · início">
            <span className="cap-marca"><span className="cap-marca-l" role="img" aria-label="Allana IA" /></span>
          </Link>

          {/* a troca de área, como a troca de empresa da Allana */}
          {amb && (
            <button type="button" className="cap-amb" aria-haspopup="listbox" aria-expanded={trocaAberta}
              aria-label={`Área: ${amb.rotulo}${p.ambientes.length > 1 ? ' — trocar' : ''}`}
              onClick={() => p.ambientes.length > 1 && setTrocaAberta((v) => !v)} style={p.ambientes.length > 1 ? undefined : { cursor: 'default' }}>
              <span className="cap-amb-q">{ICONE_AMBIENTE[amb.id] ?? ICONE_AMBIENTE.cobrancas}</span>
              <span className="cap-fade cap-amb-tx"><b>{amb.rotulo}</b><span>{p.ambientes.length > 1 ? 'Trocar de área' : 'Sua área'}</span></span>
              {p.ambientes.length > 1 && <span className="cap-fade cap-amb-seta"><IcSetas /></span>}
            </button>
          )}

          <nav ref={trilho} className="cap-trilho" aria-label="Navegação principal" onMouseLeave={() => passar(null)}>
            <span ref={realce} className="cap-realce" aria-hidden />
            <span ref={luz} className="cap-luz" aria-hidden />
            <Item to="/inicio" rotulo="Início" icone={<IcCasa />} i={idx++} fim aoEscolher={escolher} aoPassar={passar} />
            {secoes.map((sc, k) => (
              <div className="cap-grupo" key={sc.rotulo + k} role="group" aria-label={sc.rotulo}>
                <div className="cap-sep"><span className="cap-fade">{sc.rotulo}</span></div>
                {sc.entradas.map((e, n) => {
                  const ult = n === sc.entradas.length - 1;
                  const depois = p.allana && (temVendas ? e.tipo === 'pasta' && e.id === 'vendas' : k === 0 && ult)
                    ? <BotaoAreaAllana allana={p.allana} i={idx} aoEscolher={escolher} aoPassar={passar} /> : null;
                  if (e.tipo === 'item') {
                    const it = e.item;
                    return (<Fragment key={it.slug}><Item to={`/${it.slug}`} fim={it.slug === 'allana'} rotulo={it.rotulo} icone={it.icone} i={idx++} badge={it.badge} ativoExtra={irma(it.slug)} aoEscolher={escolher} aoPassar={passar} />{depois}</Fragment>);
                  }
                  const abertaPasta = !!pastas[e.id] && aberta;
                  const filhoAtivo = e.filhos.some((f) => ehAtivo(f.slug));
                  const marcada = filhoAtivo && !abertaPasta;
                  const soma = e.filhos.reduce((t, f) => t + (f.badge ?? 0), 0);
                  const i = idx++;
                  return (
                    <Fragment key={e.id}><div className="cap-pasta" data-aberta={abertaPasta ? '1' : '0'}>
                      <button type="button" className={marcada ? 'cap-i cap-pasta-bt on' : 'cap-i cap-pasta-bt'} style={{ '--i': i } as CSSProperties}
                        aria-expanded={abertaPasta} aria-label={aberta ? undefined : e.rotulo}
                        onMouseEnter={(ev) => passar(ev.currentTarget)} onFocus={(ev) => passar(ev.currentTarget)}
                        onClick={() => {
                          if (aberta) alternarPasta(e.id);
                          else { nav('/' + (e.filhos.find((f) => ehAtivo(f.slug)) ?? e.filhos[0]).slug); escolher?.(); }
                        }}>
                        <span className="cap-ico">{e.icone}</span>
                        <span className="cap-fade cap-tx">{e.rotulo}</span>
                        {soma > 0 && !abertaPasta && <span className="cap-n num" aria-hidden>{soma > 99 ? '99+' : soma}</span>}
                        <span className="cap-fade cap-pasta-seta" aria-hidden><IcSeta /></span>
                      </button>
                      <div className="cap-pasta-filhos">
                        <div>
                          {e.filhos.map((f) => (
                            <Item key={f.slug} to={`/${f.slug}`} rotulo={f.rotulo} icone={null} i={idx} badge={f.badge} ativoExtra={irma(f.slug)} sub escondido={!abertaPasta} aoEscolher={escolher} aoPassar={passar} />
                          ))}
                        </div>
                      </div>
                    </div>{depois}</Fragment>
                  );
                })}
              </div>
            ))}
            {!p.carregando && p.rodape.length > 0 && (
              <div className="cap-grupo" role="group" aria-label="Sistema">
                <div className="cap-sep"><span className="cap-fade">Sistema</span></div>
                {p.rodape.map((it) => <Item key={it.slug} to={`/${it.slug}`} rotulo={it.rotulo} icone={it.icone} i={idx++} badge={it.badge} aoEscolher={escolher} aoPassar={passar} />)}
              </div>
            )}
          </nav>

          <div className="cap-pe">
            <button type="button" className="cap-i cap-pe-busca" onClick={() => { escolher?.(); p.aoBuscar(); }}>
              <span className="cap-ico"><IcLupa /></span><span className="cap-fade cap-tx">Buscar</span>
              <kbd className="cap-fade cap-kbd">{rotuloAtalho('K')}</kbd>
            </button>
            {p.config && (
              <NavLink to={p.config.rota} className={p.config.ativo ? 'cap-i on-leve' : 'cap-i'} onClick={escolher}>
                <span className="cap-ico"><IcEngrenagem /></span><span className="cap-fade cap-tx">Configurações</span>
              </NavLink>
            )}
            <button type="button" className="cap-i cap-pe-tema" onClick={p.aoAlternarTema}>
              <span className="cap-ico">{p.tema === 'dark' ? <IcSol /> : <IcLua />}</span>
              <span className="cap-fade cap-tx">{p.tema === 'dark' ? 'Tema claro' : 'Tema escuro'}</span>
            </button>
            {p.conta && (
              <div className="cap-eu">
                <button type="button" className="cap-eu-bt" aria-label={`Conta: ${p.conta.nome}`} aria-haspopup="menu" aria-expanded={p.contaAberta}
                  onClick={(e) => p.aoAbrirConta(e.currentTarget.getBoundingClientRect())}>
                  <span className="cap-av" aria-hidden>{p.conta.iniciais}</span>
                  <span className="cap-fade cap-eu-tx"><b>{p.conta.nome}</b><span>{p.conta.cargo}</span></span>
                </button>
                <button type="button" className="cap-fade cap-eu-ac" onClick={p.aoSair} aria-label="Sair" title="Sair"><IcSair /></button>
                {!gaveta && (
                  <button type="button" className="cap-fade cap-eu-ac" onClick={alternarFixa} aria-pressed={fixa}
                    aria-label={fixa ? 'Soltar a barra (fecha sozinha)' : 'Deixar a barra sempre aberta'} title={fixa ? 'Soltar a barra' : 'Deixar a barra sempre aberta'}><IcAlfinete /></button>
                )}
              </div>
            )}
          </div>
        </div>

        {trocaAberta && amb && (
          <div className="cap-pop" role="listbox" aria-label="Trocar de área">
            <div className="cap-pop-h">Áreas do sistema</div>
            {p.ambientes.map((a) => (
              <button key={a.id} type="button" role="option" aria-selected={a.id === amb.id} className="cap-pop-op"
                onClick={() => { setTrocaAberta(false); escolher?.(); if (a.id !== amb.id) p.aoTrocarAmbiente(a.id); }}>
                <span className="cap-amb-q">{ICONE_AMBIENTE[a.id] ?? ICONE_AMBIENTE.cobrancas}</span>
                <span className="cap-pop-tx"><b>{a.rotulo}</b>{a.descricao && <span>{a.descricao}</span>}</span>
                {a.id === amb.id && <IcCheck />}
              </button>
            ))}
          </div>
        )}
      </aside>
      {p.sobreposta && <div className="ba-veu cap-veu" onClick={p.aoFecharSobreposta} aria-hidden />}
    </>
  );
}

/* ---------- o lado esquerdo do topo: (celular) o botão do menu + o caminho "Área / Página", como na Allana ---------- */
export function TopoCapsula({ modo, sobreposta, aoAlternar, ambiente, inicioAmbiente, pagina }: {
  modo: ModoBarra; sobreposta: boolean; aoAlternar: () => void;
  ambiente: string; inicioAmbiente?: string; pagina: string;
}) {
  return (
    <div className="cap-topo-esq">
      {modo === 'gaveta' && (
        <button type="button" className="cap-menu-bt" onClick={aoAlternar} aria-controls="ba-barra" aria-expanded={sobreposta}
          aria-label={sobreposta ? 'Fechar o menu' : 'Abrir o menu'}><IcMenu /></button>
      )}
      <nav className="cap-crumb" aria-label="Você está em">
        {ambiente && (inicioAmbiente ? <Link to={inicioAmbiente} className="cap-crumb-amb">{ambiente}</Link> : <span className="cap-crumb-amb">{ambiente}</span>)}
        {ambiente && pagina && <span className="cap-crumb-barra" aria-hidden>/</span>}
        {pagina && <b key={pagina} className="cap-crumb-pg">{pagina}</b>}
      </nav>
    </div>
  );
}

/* a busca do topo, dentro da cápsula branca: "Buscar ⌘K" */
export function BuscaCapsula({ aberta, aoAbrir }: { aberta: boolean; aoAbrir: () => void }) {
  return (
    <button type="button" className="cap-busca" title="Buscar clientes, telas e ações" aria-haspopup="dialog" aria-expanded={aberta} onClick={aoAbrir}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <span className="cap-busca-tx">Buscar</span><kbd>{rotuloAtalho('K')}</kbd>
    </button>
  );
}
