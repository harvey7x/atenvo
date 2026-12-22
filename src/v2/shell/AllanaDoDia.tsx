/* O ÍCONE DA ALLANA NO ATENVO (dono 16/12: "tira esses lembretes que ficam aparecendo… deixar tudo pra Allana, no ícone").
   Parte 1: o dia da pessoa. Um número no ícone quando chega a hora. A única coisa que aparece sozinha é a
   notificação muda de cliente novo (AllanaPassagem, pedido do dono 16/12).
   Parte 2: as perguntas (AllanaPerguntas), só para quem o servidor liberou (`perguntas`). As ações são a parte 3.
   18/12 (dono: "eu quero a Allana da Reviza nessa parte aqui [a barra]… aí tu pode remover o balãozinho dela. Quando a
   gente apertar ali na Allana vai aparecer o balão dela"): o balãozinho do canto saiu. Quem abre é a Allana grande da
   barra (BotaoAreaAllana) e o balão sai dela, preso ao lado da barra (useAncora). O número vai para o ícone da barra. */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import { BalaoAllana } from '../components/MascoteAllana';
import { CampoAllana, ConversaAllana, usePerguntasAllana } from './AllanaPerguntas';
import { AllanaPassagem, AllanaSaldoAviso } from './AllanaPassagem';
import {
  ehAlerta, haQuanto, lerResumo, ordenarNovos, paraAgora, TITULO_ALERTA, resumoEquipe, ROTULO_ETIQUETA, tomEspera, quandoLigacao, quandoPresencial, useAllanaDia, useAvisosAllana, useAvisoVisto, useAvisoSaldo, useAvisoSaldoVisto, useBaixaLigacao, type AvisoAllana, type Baixa,
} from '@/data/allanaDia';

type Aba = 'novos' | 'ligacoes' | 'visitas' | 'esperando';
const VAZIO: Record<Aba, string> = {
  novos: 'Nenhum cliente novo.', ligacoes: 'Nenhuma ligação marcada.', visitas: 'Nenhuma visita hoje.', esperando: 'Ninguém esperando resposta.',
};

/** o balão preso ao lado da Allana da barra: acompanha a barra abrindo e fechando; sem a barra à vista (celular), embaixo */
function useAncora(raiz: RefObject<HTMLElement>, ligado: boolean, chave: unknown): CSSProperties | undefined {
  const [pos, setPos] = useState<CSSProperties | undefined>();
  useLayoutEffect(() => {
    if (!ligado) return;
    let raf = 0, ate = 0;
    const medir = () => {
      const a = document.querySelector('[data-allana-ancora]')?.getBoundingClientRect();
      const b = document.getElementById('ba-barra')?.getBoundingClientRect();
      const el = raiz.current;
      if (!a || !a.width || !b || b.right <= 0 || window.innerWidth < 640) { setPos(undefined); return; }
      const h = el?.offsetHeight ?? 0;
      const meio = a.top + a.height / 2;
      const top = Math.max(12, Math.min(meio - 46, window.innerHeight - h - 12));
      setPos({ left: Math.round(b.right + 14), top: Math.round(top), '--seta': `${Math.round(meio - top)}px` } as CSSProperties);
    };
    const rodar = () => { medir(); raf = performance.now() < ate ? requestAnimationFrame(rodar) : 0; };
    const acordar = (ms = 700) => { ate = Math.max(ate, performance.now() + ms); if (!raf) raf = requestAnimationFrame(rodar); };
    acordar(400);
    const barra = document.getElementById('ba-barra');
    const ev = () => acordar();
    const deBarra = ['pointerenter', 'pointerleave', 'transitionrun', 'transitionend', 'click', 'focusin'];
    window.addEventListener('resize', ev); document.addEventListener('scroll', ev, true);
    deBarra.forEach((t) => barra?.addEventListener(t, ev));
    const ro = new ResizeObserver(ev);
    if (barra) ro.observe(barra);
    if (raiz.current) ro.observe(raiz.current);
    return () => {
      cancelAnimationFrame(raf); ro.disconnect();
      window.removeEventListener('resize', ev); document.removeEventListener('scroll', ev, true);
      deBarra.forEach((t) => barra?.removeEventListener(t, ev));
    };
  }, [ligado, chave]); // eslint-disable-line react-hooks/exhaustive-deps
  return pos;
}

export function AllanaDoDia({ aberto, setAberto, aoContar }: { aberto: boolean; setAberto: (v: boolean) => void; aoContar: (n: number) => void }) {
  const navigate = useNavigate();
  const { data, isError, refetch } = useAllanaDia(true);
  const baixa = useBaixaLigacao();
  const { data: avisos = [] } = useAvisosAllana();
  const visto = useAvisoVisto();
  const { data: saldo = [] } = useAvisoSaldo();
  const saldoVisto = useAvisoSaldoVisto();
  const perguntas = usePerguntasAllana();
  const conversando = perguntas.falas.length > 0;
  const [equipe, setEquipe] = useState(false);
  const [pessoa, setPessoa] = useState<string | null>(null); // Equipe: de quem é a lista aberta
  const [aba, setAba] = useState<Aba | null>(null); // null = a mais urgente
  const corpo = useRef<HTMLDivElement>(null);
  const [agora, setAgora] = useState(() => Date.now());
  const raiz = useRef<HTMLDivElement>(null);

  useEffect(() => { const t = window.setInterval(() => setAgora(Date.now()), 30_000); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    if (!aberto) return;
    setAgora(Date.now());
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false); };
    // clicar na própria Allana da barra é ela que fecha (senão fecharia aqui e abriria de novo lá)
    const fora = (e: MouseEvent) => { if (raiz.current && !raiz.current.contains(e.target as Node) && !(e.target as Element).closest?.('.baa-item')) setAberto(false); };
    document.addEventListener('keydown', esc); document.addEventListener('mousedown', fora);
    return () => { document.removeEventListener('keydown', esc); document.removeEventListener('mousedown', fora); };
  }, [aberto]);

  // respondeu o cliente → o aviso sai dos novos: lê o dia de novo na hora, para ele já aparecer como respondido
  const qtdAvisos = avisos.length, antes = useRef(qtdAvisos);
  useEffect(() => { if (qtdAvisos < antes.current) void refetch(); antes.current = qtdAvisos; }, [qtdAvisos, refetch]);

  const n = paraAgora(data, agora) + avisos.length;
  const verEquipe = equipe && !!data?.eh_admin;
  const vale = (x: { meu: boolean; atendente: string | null }) => (verEquipe ? (x.atendente ?? 'Sem atendente') === pessoa : x.meu);
  const quadro = verEquipe && !pessoa && data ? resumoEquipe(data, agora) : null;
  const ligacoes = data?.ligacoes.filter(vale) ?? [];
  const presenciais = data?.presenciais.filter(vale) ?? [];
  const novos = new Set(avisos.map((a) => a.conversa_id)); // os novos têm a seção deles: não repetem em "passou para você"
  const clientes = data?.clientes.lista.filter((c) => vale(c) && (verEquipe || !novos.has(c.conversa_id))) ?? [];
  const passados = ordenarNovos(clientes.filter((c) => c.tipo === 'passado'), agora);
  const esperando = clientes.filter((c) => c.tipo === 'esperando');
  // os que a pessoa ainda não viu ficam em cima, com a bolinha
  const meusNovos = verEquipe ? [] : ordenarNovos(avisos.map((a) => ({ ...a, desde: a.criado_em })), agora);
  const respondidos = (data?.respondidos ?? []).filter((c) => vale(c) && (verEquipe || !novos.has(c.conversa_id)));
  const total: Record<Aba, number> = {
    novos: meusNovos.length + passados.length, ligacoes: ligacoes.length, visitas: presenciais.length,
    esperando: verEquipe ? esperando.length : data?.clientes.esperando_meus ?? 0,
  };
  const naHora = ligacoes.some((l) => quandoLigacao(l, agora).tom !== 'calmo');
  const urgente: Aba = naHora ? 'ligacoes' : (['novos', 'ligacoes', 'esperando', 'visitas'] as const).find((x) => total[x] > 0) ?? 'novos';
  const vendo = aba ?? urgente;
  const naLista = { novos: total.novos, ligacoes: total.ligacoes, visitas: total.visitas, esperando: esperando.length }[vendo];
  const trocar = (x: Aba) => { setAba(x); corpo.current?.scrollTo({ top: 0 }); };
  // a aba não muda sozinha enquanto a pessoa dá baixa, e reabre onde ela parou (para ir de cliente em cliente)
  const mostrar = (x: Aba) => { setAba(data ? x : null); setAberto(true); };
  // abriu pela Allana da barra: a aba de onde parou, se ainda tem algo; senão a mais urgente
  const antesAberto = useRef(aberto);
  useEffect(() => {
    if (aberto && !antesAberto.current) setAba(data ? (aba && total[aba] > 0 ? aba : urgente) : null);
    antesAberto.current = aberto;
  }, [aberto]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { aoContar(n); }, [n, aoContar]);
  const pos = useAncora(raiz, true, aberto);

  const abrir = (conversa: string | null) => { if (!conversa) return; setAberto(false); navigate(`/whatsapp?conversa=${encodeURIComponent(conversa)}`); };
  const abrirNovo = (a: AvisoAllana) => { visto.mutate(a.id); abrir(a.conversa_id); };
  const dar = (id: string, status: Baixa) => baixa.mutate({ id, status });

  const linhaCliente = (c: { conversa_id: string; cliente: string; resumo: string | null; desde: string }, ao: () => void, novo = false, falha = false) => {
    const tipo = (c as { tipo?: string }).tipo;
    const et = falha || tipo === 'respondeu' || ehAlerta(tipo) ? [] : lerResumo(c.resumo).etiquetas;
    return (
      <li key={c.conversa_id}>
        <button type="button" className="cp-lin" onClick={ao}>
          <span className="cp-lin-topo">{novo && <i className="cp-lin-novo" aria-label="Novo" />}<b>{c.cliente}</b><small data-espera={tomEspera(c.desde, agora)}>{haQuanto(c.desde, agora)}</small></span>
          {et.length > 0 && <span className="cp-lin-et">{et.map((x) => <em key={x} data-et={x}>{ROTULO_ETIQUETA[x]}</em>)}</span>}
          {(c.resumo || falha) && <span className="cp-lin-txt">{falha ? `A Allana não conseguiu continuar. ${c.resumo ?? ''}` : tipo === 'respondeu' ? `Respondeu: ${c.resumo}` : ehAlerta(tipo) ? `${TITULO_ALERTA[tipo]}: ${c.resumo}` : c.resumo}</span>}
        </button>
      </li>
    );
  };

  return (
    <div ref={raiz} className="cp-allana-canto cp-allana-preso" data-solto={!pos || undefined} data-aberto={aberto || undefined} style={pos}>
      {!aberto && <AllanaSaldoAviso avisos={saldo} ok={(id) => saldoVisto.mutate(id)} />}
      {!aberto && <AllanaPassagem avisos={avisos} abrirCliente={abrirNovo} abrirLista={() => { setEquipe(false); mostrar('novos'); }} />}
      {aberto && (
        <section className="cp-allana-pop cp-allana-chat cp-dia" role="dialog" aria-label="O seu dia com a Allana">
          <header>
            <span className="cp-allana-pop-ic" aria-hidden><BalaoAllana tam={30} /></span>
            {verEquipe && pessoa && !conversando && (
              <button type="button" className="cp-allana-x" aria-label="Voltar para a equipe" onClick={() => { setPessoa(null); setAba(null); }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m14.5 6-6 6 6 6" /></svg>
              </button>
            )}
            <div><b>{conversando ? 'Allana' : verEquipe ? pessoa ?? 'O dia da equipe' : 'O seu dia'}</b></div>
            {conversando && <button type="button" className="cp-dia-volta" onClick={perguntas.limpar}>Voltar ao dia</button>}
            {data?.eh_admin && !conversando && (
              <div className="cp-dia-abas" role="group" aria-label="Ver">
                <button type="button" aria-pressed={!equipe} onClick={() => { setEquipe(false); setAba(null); }}>Meus</button>
                <button type="button" aria-pressed={equipe} onClick={() => { setEquipe(true); setPessoa(null); setAba(null); }}>Equipe</button>
              </div>
            )}
            <button type="button" className="cp-allana-x" aria-label="Fechar" onClick={() => setAberto(false)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </header>
          {conversando && <ConversaAllana p={perguntas} abrir={abrir} />}
          {!conversando && data && !quadro && (
            <div className="cp-conta" role="tablist" aria-label="O que ver" onKeyDown={(e) => {
              const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
              if (!d) return;
              e.preventDefault();
              const b = [...e.currentTarget.querySelectorAll('button')];
              const x = b[(b.indexOf(document.activeElement as HTMLButtonElement) + d + b.length) % b.length];
              x.focus(); x.click();
            }}>
              {([['novos', 'Novos'], ['ligacoes', 'Ligações'], ['visitas', 'Visitas'], ['esperando', 'Esperando']] as const).map(([id, nome]) => (
                <button key={id} type="button" role="tab" tabIndex={vendo === id ? 0 : -1} aria-selected={vendo === id} data-zero={total[id] === 0 || undefined} data-hora={(id === 'ligacoes' && naHora) || undefined} onClick={() => trocar(id)}>
                  <b>{total[id]}</b><span>{nome}</span>
                </button>
              ))}
            </div>
          )}
          <div ref={corpo} className="cp-dia-corpo" role="tabpanel" hidden={conversando}>
            {!data && (isError
              ? <p className="cp-dia-vazio">Não consegui ler o seu dia agora. <button type="button" onClick={() => void refetch()}>Tentar de novo</button></p>
              : <p className="cp-dia-vazio">Carregando…</p>)}
            {baixa.isError && <p className="cp-dia-erro" role="alert">Não consegui registrar a ligação. Tente de novo.</p>}
            {quadro && (quadro.length === 0 ? <p className="cp-dia-vazio">Ninguém da equipe tem pendência agora.</p> : (
              <table className="cp-quadro">
                <thead><tr><th scope="col">Atendente</th><th scope="col">Novos</th><th scope="col">Ligações atrasadas</th><th scope="col">Esperando</th><th scope="col">Mais antigo</th></tr></thead>
                <tbody>{quadro.map((x) => (
                  <tr key={x.nome} onClick={() => { setPessoa(x.nome); setAba(null); }}>
                    <th scope="row"><button type="button">{x.nome}</button></th>
                    <td data-zero={!x.novos || undefined}>{x.novos}</td>
                    <td data-zero={!x.atrasadas || undefined} data-hora={x.atrasadas > 0 || undefined}>{x.atrasadas}</td>
                    <td data-zero={!x.esperando || undefined}>{x.esperando}</td>
                    <td className="cp-quadro-t" data-espera={x.maisAntigo ? tomEspera(x.maisAntigo, agora) : undefined} data-zero={!x.maisAntigo || undefined}>{x.maisAntigo ? haQuanto(x.maisAntigo, agora).slice(3) : '–'}</td>
                  </tr>
                ))}</tbody>
              </table>
            ))}
            {!quadro && data && total[vendo] === 0 && !(vendo === 'novos' && respondidos.length > 0) && <p className="cp-dia-vazio">{VAZIO[vendo]}</p>}
            {!quadro && vendo === 'novos' && total.novos > 0 && (
              <ul className="cp-lista">
                {meusNovos.map((a) => linhaCliente(a, () => abrirNovo(a), true, a.tipo === 'falha'))}
                {passados.map((c) => linhaCliente(c, () => abrir(c.conversa_id)))}
              </ul>
            )}
            {!quadro && vendo === 'novos' && respondidos.length > 0 && (
              <section className="cp-resp">
                <h4>Já respondidos<span>{respondidos.length}</span></h4>
                <ul className="cp-lista">{respondidos.map((c) => (
                  <li key={c.conversa_id}>
                    <button type="button" className="cp-lin" onClick={() => abrir(c.conversa_id)}>
                      <span className="cp-lin-topo"><b>{c.cliente}</b><small data-espera={c.vez === 'equipe' ? tomEspera(c.desde, agora) : undefined}>{haQuanto(c.desde, agora)}</small></span>
                      <span className="cp-lin-et">
                        {c.vez === 'equipe' ? <em data-et="voltou">O cliente respondeu</em> : (
                          <em data-et="respondido"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>{c.meu ? 'Você respondeu' : 'Respondido'}</em>
                        )}
                      </span>
                      {c.resumo && <span className="cp-lin-txt" data-curto>{c.resumo}</span>}
                    </button>
                  </li>
                ))}</ul>
              </section>
            )}
            {!quadro && vendo === 'esperando' && esperando.length > 0 && <ul className="cp-lista">{esperando.map((c) => linhaCliente(c, () => abrir(c.conversa_id)))}</ul>}
            {!quadro && vendo === 'visitas' && presenciais.length > 0 && (
              <ul className="cp-lista">{presenciais.map((p) => {
                const q = quandoPresencial(p, agora);
                return (
                  <li key={p.id}><button type="button" className="cp-lin" data-tom={q.tom} onClick={() => (p.conversa_id ? abrir(p.conversa_id) : navigate('/presenciais'))}>
                    <span className="cp-lin-topo"><b>{p.cliente}</b><small>{q.texto}</small></span>
                  </button></li>
                );
              })}</ul>
            )}
            {!quadro && vendo === 'ligacoes' && ligacoes.length > 0 && (
              <ul className="cp-lista">{ligacoes.map((l) => {
                const q = quandoLigacao(l, agora);
                const indo = baixa.isPending && baixa.variables?.id === l.id;
                return (
                  <li key={l.id} className="cp-lin-lig" data-tom={q.tom}>
                    <button type="button" className="cp-lin" onClick={() => abrir(l.conversa_id)}>
                      <span className="cp-lin-topo"><b>{l.cliente}</b></span>
                      <span className="cp-lin-txt">{q.texto}{l.forma === 'mensagem' ? ' · por mensagem' : ''}</span>
                    </button>
                    <div className="cp-lin-baixa">
                      <button type="button" disabled={indo} onClick={() => dar(l.id, 'ligou')}>{l.forma === 'mensagem' ? 'Falei' : 'Liguei'}</button>
                      <button type="button" disabled={indo} onClick={() => dar(l.id, 'nao_atendeu')}>Não atendeu</button>
                    </div>
                  </li>
                );
              })}</ul>
            )}
            {!quadro && total[vendo] > naLista && <p className="cp-dia-vazio">E mais {total[vendo] - naLista}.</p>}
          </div>
          {data?.perguntas && <CampoAllana p={perguntas} sugerir={!conversando} />}
        </section>
      )}
    </div>
  );
}
