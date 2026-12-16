/* INÍCIO (formato cápsula, dono 14/12): a página de entrada no formato da referência — data em cápsula,
   cartões grandes com os atalhos do dia, cartões pequenos numerados, a faixa grande "O que mudou" na cor de
   destaque e a Allana no canto (o shell desenha). Só mostra atalhos para telas que ESTA pessoa abre (os itens
   do menu dela, via navShell). Nenhum dado novo: só leva às telas que já existem. */
import type { ReactNode } from 'react';
import { MascoteAllana } from '../components/MascoteAllana';
import { Link } from 'react-router-dom';
import { useNavShell } from '../shell/navShell';
import { isRevizaMode } from '@/lib/supabase';
import { novidadesPara } from '../data/novidades';
import { temRecurso } from '../data/config/recursos';
import type { ItemBarra } from '../shell/BarraAlfa';

const Seta = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);

function saudacao(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}

/* os atalhos grandes e os pequenos: cada um só entra se a pessoa tem a tela */
type Grande = { slug: string; titulo: string; sub: (n: number) => string; texto: string; botao: string; tom?: 'ac' | 'esc' };
const GRANDES: Grande[] = [
  { slug: 'whatsapp', titulo: 'Conversas', sub: (n) => (n > 0 ? `${n} ${n === 1 ? 'mensagem nova' : 'mensagens novas'} esperando` : 'Nenhuma mensagem esperando'), texto: 'Atenda os clientes no WhatsApp com scripts, etiquetas e o histórico de cada um, sem sair do sistema.', botao: 'Abrir as conversas', tom: 'ac' },
  { slug: 'cobrancas/conversas', titulo: 'Conversas das cobranças', sub: (n) => (n > 0 ? `${n} ${n === 1 ? 'mensagem não lida' : 'mensagens não lidas'}` : 'Tudo lido'), texto: 'As mensagens dos clientes da carteira, pelos números de cobrança do Atenvo.', botao: 'Abrir as conversas', tom: 'ac' },
  { slug: 'cobrancas/planilha', titulo: 'Gestão de cobranças', sub: () => 'Carteira, ciclos e pagamentos', texto: 'Quem pagou, quem vence nos próximos dias e quem precisa de um lembrete — tudo numa tela só.', botao: 'Abrir a gestão' },
  { slug: 'allana', titulo: 'Allana', sub: () => 'Atendente virtual · em preparação', texto: 'Ela vai atender no WhatsApp, qualificar o cliente e passar para a equipe na hora certa, com o resumo pronto.', botao: 'Ver a Allana', tom: 'esc' },
  { slug: 'kanban', titulo: 'Kanban', sub: () => 'O funil de clientes', texto: 'Cada cliente na etapa em que está: do lead novo ao fechado, com o responsável e o próximo passo.', botao: 'Abrir o Kanban' },
  { slug: 'cobrancas/painel', titulo: 'Painel', sub: () => 'Os números das cobranças', texto: 'Recebido no mês, previsão, inadimplência e a saúde da carteira, em barras.', botao: 'Abrir o painel' },
];
type Pequeno = { slug: string; titulo: string; sub: string };
const PEQUENOS: Pequeno[] = [
  { slug: 'kanban', titulo: 'Kanban', sub: 'O funil de clientes' },
  isRevizaMode ? { slug: 'agenda', titulo: 'Agenda', sub: 'Reuniões, ligações e retornos' } : { slug: 'agenda', titulo: 'Ligações', sub: 'Quem ligar hoje e a que horas' },
  { slug: 'tarefas', titulo: 'Tarefas', sub: 'O que a equipe tem para fazer' },
  { slug: 'cobrancas/painel', titulo: 'Painel', sub: 'Os números das cobranças' },
  { slug: 'contatos', titulo: 'Contatos', sub: 'Todos os clientes' },
  { slug: 'cobrancas/calendario', titulo: 'Calendário', sub: 'Vencimentos do mês' },
  { slug: 'novidades', titulo: 'O que mudou', sub: 'As novidades do sistema' },
];

const dataCurta = (d = new Date()) =>
  `${d.getDate()} de ${d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')} · ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;

export default function Inicio() {
  const nav = useNavShell();
  const tem = (slug: string): ItemBarra | undefined => nav.itens.find((i) => i.slug === slug);
  const primeiro = nav.nome.trim().split(/\s+/)[0] || '';

  // 3 grandes: a conversa (a do Atendimento vence a das Cobranças), depois os outros que a pessoa tem
  const grandes: (Grande & { item: ItemBarra })[] = [];
  for (const g of GRANDES) {
    const item = tem(g.slug); if (!item) continue;
    if (g.slug === 'cobrancas/conversas' && grandes.some((x) => x.slug === 'whatsapp')) continue;
    grandes.push({ ...g, item });
    if (grandes.length === 3) break;
  }
  const usados = new Set(grandes.map((g) => g.slug));
  const pequenos = PEQUENOS.filter((p) => !usados.has(p.slug)).map((p) => ({ ...p, item: tem(p.slug) })).filter((p): p is Pequeno & { item: ItemBarra } => !!p.item).slice(0, 3);
  const painel = tem('dashboard') ?? tem('cobrancas/painel');
  const novidades = novidadesPara(nav.admin, temRecurso).slice(0, 3);
  const temNovidades = !!tem('novidades');

  const numDe = (g: Grande) => (g.slug === 'whatsapp' || g.slug === 'cobrancas/conversas' ? nav.conversas?.n ?? 0 : 0);

  return (
    <div className="cp-pg cp-inicio">
      <div className="cp-linha">
        <span className="cp-rot">{dataCurta()}</span>
        {painel && <Link className="cp-bt" to={`/${painel.slug}`}>Ver {painel.slug === 'dashboard' ? 'o dashboard' : 'o painel'} <Seta /></Link>}
      </div>

      <h1 className="cp-titulo">{saudacao()}{primeiro ? `, ${primeiro}` : ''}.<small>Tudo o que o Atenvo precisa hoje, num lugar só.</small></h1>

      <span className="cp-rot">Atalhos</span>
      {grandes.length > 0 && (
        <div className={grandes.length === 2 ? 'cp-grade g2' : 'cp-grade'}>
          {grandes.map((g, i) => {
            const n = numDe(g);
            return (
              <section key={g.slug} className={i === 0 ? 'cp-cartao destaque' : 'cp-cartao'}>
                <div className="cp-cab">
                  {g.slug === 'allana'
                    ? <span className="cp-orbe" aria-hidden><MascoteAllana /></span>
                    : <span className={'cp-ico' + (g.tom === 'ac' ? ' ac' : '')} aria-hidden>{g.item.icone}</span>}
                  <div>
                    <h3>{g.titulo}</h3>
                    <p className={g.tom === 'ac' && n > 0 ? 'ac' : undefined}>{g.sub(n)}</p>
                  </div>
                </div>
                <p className="cp-txt">{g.texto}</p>
                <Link to={`/${g.slug}`} className={'cp-bt larg' + (i === 0 ? ' ac' : '')}>{g.botao} <Seta /></Link>
              </section>
            );
          })}
        </div>
      )}

      {pequenos.length > 0 && (
        <div className={pequenos.length === 2 ? 'cp-grade g2' : 'cp-grade'}>
          {pequenos.map((p, i) => (
            <Link key={p.slug} to={`/${p.slug}`} className="cp-cartao cp-mini">
              <span className="cp-num num">{String(i + 1).padStart(2, '0')}</span>
              <span className="cp-ico p" aria-hidden>{p.item.icone}</span>
              <span>
                <b>{p.titulo}</b>
                <span className="cp-mini-sub">{p.slug === 'novidades' && nav.novidadesNovas > 0 ? `${nav.novidadesNovas} para você ver` : p.sub}</span>
              </span>
            </Link>
          ))}
        </div>
      )}

      {novidades.length > 0 && (
        <section className="cp-faixa" aria-labelledby="cp-faixa-t">
          <span className="cp-rot escuro">Novidades</span>
          <h2 id="cp-faixa-t">O que mudou<em>Melhorias que já chegaram para a equipe.</em></h2>
          <p>Tudo já vem ligado: é só usar.</p>
          {temNovidades && <Link to="/novidades" className="cp-bt esc cp-faixa-bt">Ver todas <Seta /></Link>}
          <div className="cp-faixa-itens">
            {novidades.map((n) => (
              <article key={n.id} className="cp-faixa-it">
                <small><span>{n.quando}</span><b>{n.onde.split('›')[0].trim()}</b></small>
                <strong>{n.titulo}</strong>
                <p>{resumir(n.texto, 150)}</p>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function resumir(t: string, max: number): ReactNode {
  if (t.length <= max) return t;
  const corte = t.slice(0, max);
  return corte.slice(0, corte.lastIndexOf(' ')).replace(/[,;:.]$/, '') + '…';
}
