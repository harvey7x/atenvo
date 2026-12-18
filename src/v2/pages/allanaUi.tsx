/* ============================================================================
   AS PEÇAS DO VISUAL DA ALLANA, para a área da Allana no Atenvo (dono 18/12: "seguir o mesmo design da Allana").
   Reproduz os componentes do painel dela (~/Atenvo/allana-ia/src/components/ui e components/charts): cabeçalho
   de página, cartão, seletor em pílula (Seg), cartão de número (kpi) com variação e mini barras, gráfico de barras com
   linhas de grade, funil em barras deitadas, etiqueta com ponto, vazio e carregando. O estilo fica em allana-ui.css
   (classes al-, escopadas em .v2 .aal). Ícones = os mesmos traços do Lucide que a Allana usa, desenhados aqui.
   Gráficos SEMPRE em barras (regra do dono).
   ============================================================================ */
import type { HTMLAttributes, KeyboardEvent, ReactNode } from 'react';
import { fmt, variacao } from '@/data/painelAllana';
import './allana-ui.css';

/* ---------------------------------------------------------------- ícones (traço Lucide, 2px) */
const P: Record<string, ReactNode> = {
  conversa: <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />,
  certo: <><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></>,
  repassa: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M19 8v6M22 11h-6" /></>,
  trofeu: <><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" /><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" /></>,
  calendario: <><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></>,
  pessoas: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
  telefone: <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92Z" />,
  repete: <><path d="m17 2 4 4-4 4" /><path d="M3 11v-1a4 4 0 0 1 4-4h14" /><path d="m7 22-4-4 4-4" /><path d="M21 13v1a4 4 0 0 1-4 4H3" /></>,
  carteira: <><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" /><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" /></>,
  moedas: <><circle cx="8" cy="8" r="6" /><path d="M18.09 10.37A6 6 0 1 1 10.34 18M7 6h1v4M16.71 13.88l.7.71-2.82 2.82" /></>,
  alerta: <><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4M12 17h.01" /></>,
  sobe: <><path d="M7 7h10v10" /><path d="M7 17 17 7" /></>,
  desce: <><path d="m7 7 10 10" /><path d="M17 7v10H7" /></>,
  tendencia: <><path d="m22 7-8.5 8.5-5-5L2 17" /><path d="M16 7h6v6" /></>,
  queda: <><path d="m22 17-8.5-8.5-5 5L2 7" /><path d="M16 17h6v-6" /></>,
  busca: <><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></>,
  fechar: <path d="M18 6 6 18M6 6l12 12" />,
  abrir: <><path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></>,
  info: <><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></>,
  relogio: <><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></>,
  alvo: <><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></>,
  seta: <><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></>,
  chevron: <path d="m9 18 6-6-6-6" />,
  funil: <path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z" />,
  fora: <><circle cx="12" cy="12" r="10" /><path d="m4.9 4.9 14.2 14.2" /></>,
  recarga: <><path d="M12 5v14M5 12h14" /></>,
  atualizar: <><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /><path d="M8 16H3v5" /></>,
  entrada: <><path d="M17 7 7 17" /><path d="M17 17H7V7" /></>,
  saida: <><path d="M7 7h10v10" /><path d="M7 17 17 7" /></>,
  balao: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
};
export type NomeIcone = keyof typeof P;
export function Icone({ nome, tamanho }: { nome: NomeIcone; tamanho?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={tamanho} height={tamanho} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      {P[nome]}
    </svg>
  );
}

/* ---------------------------------------------------------------- clicável (Enter/espaço também) */
/** sem aria-label: o leitor de tela lê o conteúdo do cartão (o número, a porcentagem e a variação); o rótulo fica na dica */
export function clicavel(aoClicar: (() => void) | undefined, rotulo: string) {
  if (!aoClicar) return {};
  return {
    role: 'button' as const, tabIndex: 0, title: rotulo,
    onClick: aoClicar,
    onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aoClicar(); } },
  };
}

/* ---------------------------------------------------------------- cabeçalho da página */
export function Cabecalho({ titulo, sub, acoes }: { titulo: string; sub?: ReactNode; acoes?: ReactNode }) {
  return (
    <header className="al-cab">
      <div className="al-cab-tx"><h1>{titulo}</h1>{sub && <p>{sub}</p>}</div>
      {acoes && <div className="al-cab-acoes">{acoes}</div>}
    </header>
  );
}

export function Cartao({ titulo, dica, acao, rodape, children, className = '', hero, semPad, ...resto }: {
  titulo?: ReactNode; dica?: ReactNode; acao?: ReactNode; rodape?: ReactNode; children?: ReactNode; className?: string; hero?: boolean; semPad?: boolean;
} & Omit<HTMLAttributes<HTMLElement>, 'title'>) {
  return (
    <section className={`al-cartao${hero ? ' al-hero' : ''}${semPad ? ' al-sem-pad' : ''} ${className}`.trim()} {...resto}>
      {(titulo || acao) && (
        <div className="al-cartao-cab" style={semPad ? { padding: '18px 20px 0', marginBottom: 6 } : undefined}>
          <div>{titulo && <h2>{titulo}</h2>}{dica && <div className="al-dica">{dica}</div>}</div>
          {acao}
        </div>
      )}
      {children}
      {rodape && <p className="al-cartao-rodape" style={semPad ? { margin: 0, padding: '12px 20px 14px' } : undefined}>{rodape}</p>}
    </section>
  );
}

export function Secao({ titulo, lado }: { titulo: string; lado?: ReactNode }) {
  return <div className="al-secao"><h2>{titulo}</h2>{lado && <span>{lado}</span>}</div>;
}

/* ---------------------------------------------------------------- seletor em pílula */
export function Seg<T extends string>({ valor, opcoes, aoMudar, rotulo, pequeno }: {
  valor: T; opcoes: { valor: T; rotulo: string }[]; aoMudar: (v: T) => void; rotulo: string; pequeno?: boolean;
}) {
  return (
    <div className={'al-seg' + (pequeno ? ' al-seg-p' : '')} role="group" aria-label={rotulo}>
      {opcoes.map((o) => (
        <button key={o.valor} type="button" aria-pressed={o.valor === valor} onClick={() => aoMudar(o.valor)}>{o.rotulo}</button>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- etiqueta */
export type TomSelo = 'bom' | 'ruim' | 'alerta' | 'info' | 'neutro' | 'contorno';
export function Selo({ tom = 'neutro', children, semPonto, title }: { tom?: TomSelo; children: ReactNode; semPonto?: boolean; title?: string }) {
  return <span className={'al-selo' + (semPonto ? ' al-sem-ponto' : '')} data-tom={tom} title={title}>{children}</span>;
}

/* ---------------------------------------------------------------- variação contra o período anterior */
/** `sem` = não dá para comparar (ex.: a Allana ainda não existia no período anterior): mostra o texto em cinza.
 *  `neutro` = mostra a variação sem verde/vermelho (gasto total maior não é ruim por si só). */
export function Delta({ atual, anterior, menorMelhor, sem, neutro }: { atual: number; anterior: number; menorMelhor?: boolean; sem?: string; neutro?: boolean }) {
  if (sem) return <span className="al-delta" title="Sem comparação com o período anterior">{sem}</span>;
  const v = variacao(atual, anterior, menorMelhor);
  if (!v.chip) return <span className="al-delta" title="Comparado ao período anterior">{v.contexto}</span>;
  return (
    <span className="al-delta" data-tom={neutro ? undefined : v.tom} title={`Comparado ao período anterior (${v.contexto})`}>
      <Icone nome={v.seta === 'up' ? 'sobe' : 'desce'} />
      <b className="al-num">{v.chip.replace(/^[+−]/, '')}</b>
      <span>vs. anterior</span>
    </span>
  );
}

/* ---------------------------------------------------------------- mini barras */
export function MiniBarras({ valores, rotulo }: { valores: number[]; rotulo: string }) {
  if (valores.length < 2) return null;
  const vs = valores.slice(-14);
  const max = Math.max(1, ...vs);
  return (
    <span className="al-mini" role="img" aria-label={rotulo}>
      {vs.map((v, i) => <i key={i} style={{ height: `${Math.max(8, (v / max) * 100)}%` }} />)}
    </span>
  );
}

/* ---------------------------------------------------------------- cartão de número */
export function Kpi({ icone, rotulo, valor, sufixo, sub, pe, serie, aoClicar, grande, className = '' }: {
  icone: NomeIcone; rotulo: string; valor: ReactNode; sufixo?: ReactNode; sub?: ReactNode; pe?: ReactNode; serie?: number[];
  aoClicar?: () => void; grande?: boolean; className?: string;
}) {
  return (
    <div className={`al-cartao al-kpi${aoClicar ? ' al-clica' : ''}${grande ? ' al-grande' : ''} ${className}`.trim()} {...clicavel(aoClicar, `Ver a lista: ${rotulo}`)}>
      <div className="al-kpi-rot"><Icone nome={icone} /><span>{rotulo}</span></div>
      <div className="al-kpi-val al-num">{valor}{sufixo && <small>{sufixo}</small>}</div>
      {sub !== undefined && <div className="al-kpi-sub">{sub}</div>}
      <div className="al-kpi-pe">{pe ?? <span />}{serie && <MiniBarras valores={serie} rotulo={`${rotulo} por dia`} />}</div>
    </div>
  );
}

/* ---------------------------------------------------------------- gráfico de barras */
/** marcas "redondas" do eixo (0, 25, 50, 75, 100…) */
export function marcasEixo(max: number, quantas = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const cru = max / quantas;
  const pot = 10 ** Math.floor(Math.log10(cru));
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * pot).find((p) => p >= cru) ?? 10 * pot;
  const topo = Math.ceil(max / passo) * passo;
  const r: number[] = [];
  for (let v = 0; v <= topo + passo / 1e6; v += passo) r.push(Math.round(v * 1e6) / 1e6);
  return r;
}
/** extra = uma parte prevista em cima da real (listrada), na mesma barra (ex.: hoje = gasto até agora + o que falta) */
export type ItemBarra = { chave: string; valor: number; rotulo: string; dica?: string; cls?: string; extra?: number };
export function BarrasDia({ itens, rotulo, altura = 190, formatar = fmt, valores = 'auto', eixoFmt }: {
  itens: ItemBarra[]; rotulo: string; altura?: number; formatar?: (n: number) => string; valores?: 'auto' | 'sempre' | 'nunca'; eixoFmt?: (n: number) => string;
}) {
  const max = Math.max(0, ...itens.map((i) => i.valor + (i.extra ?? 0)));
  const marcas = marcasEixo(max);
  const topo = marcas[marcas.length - 1] || 1;
  const denso = itens.length > 16;
  const mostraValor = valores === 'sempre' || (valores === 'auto' && !denso);
  const passo = denso ? Math.ceil(itens.length / 10) : 1;
  const fEixo = eixoFmt ?? ((n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 }));
  return (
    <div className="al-bc" role="img" aria-label={`${rotulo}: ${itens.map((i) => `${i.rotulo} ${formatar(i.valor)}`).join(', ')}`}>
      <div className="al-bc-eixo" style={{ height: altura }} aria-hidden>
        {marcas.map((m) => <span key={m} style={{ bottom: `${(m / topo) * 100}%` }}>{fEixo(m)}</span>)}
      </div>
      <div className="al-bc-area" style={{ height: altura }}>
        {marcas.slice(1).map((m) => <span key={m} className="al-bc-linha" style={{ bottom: `${(m / topo) * 100}%` }} aria-hidden />)}
        <div className="al-bc-cols">
          {itens.map((i, k) => (
            <div key={i.chave} className={'al-bc-col' + (i.cls ? ` ${i.cls}` : '')} title={i.dica ?? `${i.rotulo}: ${formatar(i.valor)}`}>
              {mostraValor && i.valor > 0 && <span className="al-bc-v">{formatar(i.valor + (i.extra ?? 0))}</span>}
              {(i.extra ?? 0) > 0 && <i className="al-bc-extra" style={{ height: `${((i.extra ?? 0) / topo) * 100}%`, animationDelay: `${Math.min(k, 30) * 18}ms` }} />}
              <i data-com-extra={(i.extra ?? 0) > 0 || undefined} style={{ height: `${i.valor > 0 ? Math.max(1.5, (i.valor / topo) * 100) : 0}%`, animationDelay: `${Math.min(k, 30) * 18}ms` }} />
            </div>
          ))}
        </div>
      </div>
      <div className="al-bc-x" aria-hidden>
        {itens.map((i, k) => <span key={i.chave} className={i.cls?.includes('al-hoje') ? 'al-hoje' : undefined}>{k % passo === 0 || k === itens.length - 1 ? i.rotulo : ''}</span>)}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- funil */
export type PassoFunil = { chave: string; rotulo: string; sub?: string; valor: number; taxa?: string | null; perda?: boolean; tom?: 'bom' | 'ruim'; aoClicar?: () => void; base?: number };
export function Funil({ passos, topo }: { passos: PassoFunil[]; topo?: number }) {
  const max = Math.max(1, topo ?? passos[0]?.valor ?? 1);
  return (
    <div className="al-fn">
      {passos.map((p, i) => {
        const corpo = (
          <>
            <div className="al-fn-cab">
              <span className="al-fn-rot">{p.rotulo}{p.sub && <small>{p.sub}</small>}</span>
              <span className="al-fn-dir">
                {p.taxa && <span className={p.perda ? 'al-perda' : undefined}>{p.taxa}</span>}
                <b className="al-num">{fmt(p.valor)}</b>
              </span>
            </div>
            <div className="al-fn-trilho"><i data-tom={p.tom} style={{ width: `${p.valor > 0 ? Math.max(1.5, (p.valor / max) * 100) : 0}%`, animationDelay: `${i * 70}ms` }} /></div>
          </>
        );
        return p.aoClicar
          ? <button key={p.chave} type="button" className="al-fn-l al-clica" onClick={p.aoClicar} title={`Ver a lista: ${p.rotulo}`}>{corpo}</button>
          : <div key={p.chave} className="al-fn-l">{corpo}</div>;
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- barra empilhada */
export function Empilhada({ partes, rotulo }: { partes: { n: number; tom: 'bom' | 'ruim' | 'mudo'; rotulo: string }[]; rotulo: string }) {
  const total = partes.reduce((s, p) => s + p.n, 0);
  return (
    <div>
      <div className="al-emp" role="img" aria-label={`${rotulo}: ${partes.map((p) => `${p.rotulo} ${p.n}`).join(', ')}`}>
        {total > 0 && partes.filter((p) => p.n > 0).map((p) => <i key={p.rotulo} data-tom={p.tom} style={{ width: `${(p.n / total) * 100}%` }} />)}
      </div>
      <div className="al-emp-leg">
        {partes.map((p) => <span key={p.rotulo}><i data-tom={p.tom} aria-hidden />{p.rotulo} <b className="al-num">{fmt(p.n)}</b></span>)}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- vazio, erro e carregando */
export function Vazio({ titulo, texto, icone = 'info', acao }: { titulo?: string; texto?: ReactNode; icone?: NomeIcone; acao?: ReactNode }) {
  return <div className="al-vazio"><Icone nome={icone} />{titulo && <b>{titulo}</b>}{texto && <span>{texto}</span>}{acao}</div>;
}
export function Erro({ texto, aoTentar }: { texto: string; aoTentar: () => void }) {
  return (
    <Cartao>
      <Vazio icone="alerta" titulo="Não carregou" texto={texto} acao={<button type="button" className="al-btn" onClick={aoTentar} style={{ marginTop: 8 }}>Tentar de novo</button>} />
    </Cartao>
  );
}
export function Esqueleto({ altura, raio }: { altura: number; raio?: number }) {
  return <span className="al-esq" style={{ height: altura, borderRadius: raio }} aria-hidden />;
}
export function Carregando({ blocos = [120, 260] }: { blocos?: number[] }) {
  return (
    <div className="al-pagina" aria-busy role="status" aria-label="Carregando">
      {blocos.map((h, i) => <Esqueleto key={i} altura={h} raio={20} />)}
    </div>
  );
}
export function Atualizando({ ativo }: { ativo: boolean }) {
  return ativo ? <span className="al-atualizando"><i />atualizando</span> : null;
}

/** iniciais do nome ("Maria Aparecida 8" → "MA") */
export function iniciais(nome?: string): string {
  const ps = (nome ?? '').replace(/[^\p{L}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!ps.length) return '?';
  return ((ps[0][0] ?? '') + (ps.length > 1 ? ps[ps.length - 1][0] : '')).toUpperCase();
}
