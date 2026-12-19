/* A ÁREA DA ALLANA DENTRO DO ATENVO (dono 18/12: "quero que tenha um local da Allana dentro do Atenvo, que nem tá na
   Reviza"). Mesmo desenho da Reviza (reviza-sist/wt-formato/src/v2/lib/areaAllana.ts): a barra, a logo e as cores são do
   Atenvo; o miolo são as telas de verdade da Allana, num quadro (pages/AreaAllana.tsx). Aqui fica o mapa:
   endereço no Atenvo → tela na Allana. Rota null = tela do próprio Atenvo (Visão geral, Pessoas, Saldo e consumo, Previsão).
   Sem planos: a empresa só coloca saldo. Os números que ela atende seguem na ponte (allana_ponte_config). */
export type TelaAllana = { slug: string; rotulo: string; rota: string | null };
export const GRUPOS_ALLANA: { rotulo: string; itens: TelaAllana[] }[] = [
  { rotulo: 'Allana', itens: [
    { slug: 'allana', rotulo: 'Visão geral', rota: null },
    // 18/12: a lista das pessoas virou tela própria (os números da Visão geral abrem aqui, com o filtro)
    { slug: 'allana/pessoas', rotulo: 'Pessoas atendidas', rota: null },
  ] },
  { rotulo: 'Atendimento automático', itens: [
    { slug: 'allana/respostas', rotulo: 'Respostas automáticas', rota: '/fluxos' },
    // 19/12 (dono: "quero acompanhar… ter métricas… quantos foram fechados através de um disparo"): o acompanhamento é do
    // Atenvo (pages/DisparosAllana); criar um disparo novo continua sendo a tela dela (allana/disparo/novo, fora do menu)
    { slug: 'allana/disparo', rotulo: 'Disparo inteligente', rota: null },
    { slug: 'allana/remarketing', rotulo: 'Remarketing', rota: '/remarketing' },
    { slug: 'allana/automacoes', rotulo: 'Automações', rota: '/automacoes' },
    { slug: 'allana/avisos', rotulo: 'Avisos', rota: '/avisos' },
  ] },
  { rotulo: 'Inteligência', itens: [
    { slug: 'allana/inteligencia', rotulo: 'Central de inteligência', rota: '/inteligencia' },
    { slug: 'allana/agentes', rotulo: 'Agentes', rota: '/agentes' },
    { slug: 'allana/treinar', rotulo: 'Conhecimento', rota: '/conhecimento' },
    { slug: 'allana/testar', rotulo: 'Testar', rota: '/testar' },
    { slug: 'allana/qualidade', rotulo: 'Qualidade', rota: '/qualidade' },
  ] },
  { rotulo: 'Saldo e gastos', itens: [
    // 18/12 (dono: "o saldo: preciso saber o consumo correto"; "a previsão: realista"): consumo e previsão são do Atenvo,
    // pelo extrato real (pages/SaldoAllana, pages/PrevisaoAllana); a recarga (Pix) continua sendo a tela da Allana.
    { slug: 'allana/saldo', rotulo: 'Saldo e consumo', rota: null },
    { slug: 'allana/previsao', rotulo: 'Previsão de gastos', rota: null },
    { slug: 'allana/recarga', rotulo: 'Recarregar', rota: '/saldo' },
    { slug: 'allana/relatorios', rotulo: 'Relatórios', rota: '/relatorios' },
  ] },
];
/** telas que existem mas não aparecem no menu (abrem por um botão) */
const FORA_DO_MENU: TelaAllana[] = [{ slug: 'allana/disparo/novo', rotulo: 'Novo disparo', rota: '/campanhas' }];
export const TELAS_ALLANA = [...GRUPOS_ALLANA.flatMap((g) => g.itens), ...FORA_DO_MENU];
export const ehRotaAllana = (p: string) => /^\/allana(\/|$)/.test(p);
export const telaDoEndereco = (p: string): TelaAllana | undefined => TELAS_ALLANA.find((t) => `/${t.slug}` === p.replace(/\/+$/, ''));
/** a tela da Allana (com ou sem um detalhe depois, ex.: /agentes/123) → o endereço no Atenvo */
export function enderecoDaTela(rota: string): string | null {
  const t = TELAS_ALLANA.find((x) => x.rota && (rota === x.rota || rota.startsWith(`${x.rota}/`)));
  return t ? `/${t.slug}` : rota === '/' ? '/allana' : null;
}
/** telas que na Allana são dela e aqui são do Atenvo */
const LA_FORA: [RegExp, string][] = [
  [/^\/(conversas|atendimentos)/, '/whatsapp'], [/^\/crm/, '/kanban'], [/^\/agenda/, '/agenda'], [/^\/contatos/, '/contatos'],
  [/^\/(canais|sistema)/, '/integracoes'], [/^\/(integracoes|configuracoes)/, '/config/integracoes'],
];
export const enderecoLaFora = (rota: string) => LA_FORA.find(([r]) => r.test(rota))?.[1] ?? null;

/** de onde vêm as telas (na prévia/demonstração local, a demonstração da Allana em localhost:5291) */
const SEM_SERVIDOR = import.meta.env.VITE_PREVIA === 'true' || (import.meta.env.DEV && !import.meta.env.VITE_SUPABASE_URL);
export const URL_ALLANA = String(import.meta.env.VITE_ALLANA_URL || (SEM_SERVIDOR ? 'http://localhost:5291' : 'https://alannaia.com.br')).replace(/\/+$/, '');
