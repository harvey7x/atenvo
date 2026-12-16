/* O ÍCONE DA ALLANA NO ATENVO (dono 16/12: "tira esses lembretes que ficam aparecendo… deixar tudo pra Allana, no ícone").
   Parte 1: o dia da pessoa. Um número no ícone quando chega a hora. A única coisa que aparece sozinha é a
   notificação muda de cliente novo (AllanaPassagem, pedido do dono 16/12).
   Parte 2: as perguntas (AllanaPerguntas), só para quem o servidor liberou (`perguntas`). As ações são a parte 3. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { BalaoAllana } from '../components/MascoteAllana';
import { CampoAllana, ConversaAllana, usePerguntasAllana } from './AllanaPerguntas';
import { AllanaPassagem } from './AllanaPassagem';
import {
  haQuanto, paraAgora, quandoLigacao, quandoPresencial, useAllanaDia, useAvisosAllana, useAvisoVisto, useBaixaLigacao, type AvisoAllana, type Baixa,
} from '@/data/allanaDia';

type Aba = 'novos' | 'ligacoes' | 'visitas' | 'esperando';
const VAZIO: Record<Aba, string> = {
  novos: 'Nenhum cliente novo.', ligacoes: 'Nenhuma ligação marcada.', visitas: 'Nenhuma visita hoje.', esperando: 'Ninguém esperando resposta.',
};

/** "Equipe": as linhas ficam separadas por atendente; "Meus": uma lista só */
function Lista<T extends { atendente: string | null }>({ itens, separar, linha }: { itens: T[]; separar: boolean; linha: (x: T) => ReactNode }) {
  if (!separar) return <ul className="cp-lista">{itens.map(linha)}</ul>;
  const grupos = new Map<string, T[]>();
  for (const x of itens) { const k = x.atendente ?? 'Sem atendente'; grupos.set(k, [...(grupos.get(k) ?? []), x]); }
  return <>{[...grupos].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR')).map(([nome, l]) => (
    <section key={nome} className="cp-grupo"><h4>{nome}<span>{l.length}</span></h4><ul className="cp-lista">{l.map(linha)}</ul></section>
  ))}</>;
}

export function AllanaDoDia({ alta }: { alta: boolean }) {
  const navigate = useNavigate();
  const { data, isError, refetch } = useAllanaDia(true);
  const baixa = useBaixaLigacao();
  const { data: avisos = [] } = useAvisosAllana();
  const visto = useAvisoVisto();
  const perguntas = usePerguntasAllana();
  const conversando = perguntas.falas.length > 0;
  const [aberto, setAberto] = useState(false);
  const [equipe, setEquipe] = useState(false);
  const [aba, setAba] = useState<Aba | null>(null); // null = a mais urgente
  const corpo = useRef<HTMLDivElement>(null);
  const [agora, setAgora] = useState(() => Date.now());
  const raiz = useRef<HTMLDivElement>(null);

  useEffect(() => { const t = window.setInterval(() => setAgora(Date.now()), 30_000); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    if (!aberto) return;
    setAgora(Date.now());
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false); };
    const fora = (e: MouseEvent) => { if (raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false); };
    document.addEventListener('keydown', esc); document.addEventListener('mousedown', fora);
    return () => { document.removeEventListener('keydown', esc); document.removeEventListener('mousedown', fora); };
  }, [aberto]);

  const n = paraAgora(data, agora) + avisos.length;
  const verEquipe = equipe && !!data?.eh_admin;
  const vale = (x: { meu: boolean }) => verEquipe || x.meu;
  const ligacoes = data?.ligacoes.filter(vale) ?? [];
  const presenciais = data?.presenciais.filter(vale) ?? [];
  const novos = new Set(avisos.map((a) => a.conversa_id)); // os novos têm a seção deles: não repetem em "passou para você"
  const clientes = data?.clientes.lista.filter((c) => vale(c) && (verEquipe || !novos.has(c.conversa_id))) ?? [];
  const passados = clientes.filter((c) => c.tipo === 'passado');
  const esperando = clientes.filter((c) => c.tipo === 'esperando');
  const meusNovos = verEquipe ? [] : avisos;
  const total: Record<Aba, number> = {
    novos: verEquipe ? data?.clientes.passados ?? 0 : meusNovos.length + passados.length,
    ligacoes: ligacoes.length, visitas: presenciais.length,
    esperando: (verEquipe ? data?.clientes.esperando : data?.clientes.esperando_meus) ?? 0,
  };
  const naHora = ligacoes.some((l) => quandoLigacao(l, agora).tom !== 'calmo');
  const urgente: Aba = naHora ? 'ligacoes' : (['novos', 'ligacoes', 'esperando', 'visitas'] as const).find((x) => total[x] > 0) ?? 'novos';
  const vendo = aba ?? urgente;
  const naLista = { novos: meusNovos.length + passados.length, ligacoes: total.ligacoes, visitas: total.visitas, esperando: esperando.length }[vendo];
  const trocar = (x: Aba) => { setAba(x); corpo.current?.scrollTo({ top: 0 }); };
  // a aba não muda sozinha enquanto a pessoa dá baixa, e reabre onde ela parou (para ir de cliente em cliente)
  const mostrar = (x: Aba) => { setAba(data ? x : null); setAberto(true); };

  const abrir = (conversa: string | null) => { if (!conversa) return; setAberto(false); navigate(`/whatsapp?conversa=${encodeURIComponent(conversa)}`); };
  const abrirNovo = (a: AvisoAllana) => { visto.mutate(a.id); abrir(a.conversa_id); };
  const dar = (id: string, status: Baixa) => baixa.mutate({ id, status });

  const linhaCliente = (c: { conversa_id: string; cliente: string; resumo: string | null }, quando: string, ao: () => void, novo = false) => (
    <li key={c.conversa_id}>
      <button type="button" className="cp-lin" onClick={ao}>
        <span className="cp-lin-topo">{novo && <i className="cp-lin-novo" aria-label="Novo" />}<b>{c.cliente}</b><small>{quando}</small></span>
        {c.resumo && <span className="cp-lin-txt">{c.resumo}</span>}
      </button>
    </li>
  );

  return (
    <div ref={raiz} className="cp-allana-canto" data-alta={alta || undefined}>
      {!aberto && <AllanaPassagem avisos={avisos} abrirCliente={abrirNovo} abrirLista={() => { setEquipe(false); mostrar('novos'); }} />}
      {aberto && (
        <section className="cp-allana-pop cp-allana-chat cp-dia" role="dialog" aria-label="O seu dia com a Allana">
          <header>
            <span className="cp-allana-pop-ic" aria-hidden><BalaoAllana tam={30} /></span>
            <div><b>{conversando ? 'Allana' : verEquipe ? 'O dia da equipe' : 'O seu dia'}</b></div>
            {conversando && <button type="button" className="cp-dia-volta" onClick={perguntas.limpar}>Voltar ao dia</button>}
            {data?.eh_admin && !conversando && (
              <div className="cp-dia-abas" role="group" aria-label="Ver">
                <button type="button" aria-pressed={!equipe} onClick={() => { setEquipe(false); setAba(null); }}>Meus</button>
                <button type="button" aria-pressed={equipe} onClick={() => { setEquipe(true); setAba(null); }}>Equipe</button>
              </div>
            )}
            <button type="button" className="cp-allana-x" aria-label="Fechar" onClick={() => setAberto(false)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </header>
          {conversando && <ConversaAllana p={perguntas} abrir={abrir} />}
          {!conversando && data && (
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
            {data && total[vendo] === 0 && <p className="cp-dia-vazio">{VAZIO[vendo]}</p>}
            {vendo === 'novos' && meusNovos.length > 0 && (
              <ul className="cp-lista">{[...meusNovos].reverse().map((a) => linhaCliente(
                a.tipo === 'falha' ? { ...a, resumo: `A Allana não conseguiu continuar. ${a.resumo ?? ''}` } : a, haQuanto(a.criado_em, agora), () => abrirNovo(a), true))}</ul>
            )}
            {vendo === 'novos' && passados.length > 0 && <Lista itens={passados} separar={verEquipe} linha={(c) => linhaCliente(c, haQuanto(c.desde, agora), () => abrir(c.conversa_id))} />}
            {vendo === 'esperando' && esperando.length > 0 && <Lista itens={esperando} separar={verEquipe} linha={(c) => linhaCliente(c, haQuanto(c.desde, agora), () => abrir(c.conversa_id))} />}
            {vendo === 'visitas' && presenciais.length > 0 && (
              <Lista itens={presenciais} separar={verEquipe} linha={(p) => {
                const q = quandoPresencial(p, agora);
                return (
                  <li key={p.id}><button type="button" className="cp-lin" data-tom={q.tom} onClick={() => (p.conversa_id ? abrir(p.conversa_id) : navigate('/presenciais'))}>
                    <span className="cp-lin-topo"><b>{p.cliente}</b><small>{q.texto}</small></span>
                  </button></li>
                );
              }} />
            )}
            {vendo === 'ligacoes' && ligacoes.length > 0 && (
              <Lista itens={ligacoes} separar={verEquipe} linha={(l) => {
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
              }} />
            )}
            {total[vendo] > naLista && <p className="cp-dia-vazio">E mais {total[vendo] - naLista}.</p>}
          </div>
          {data?.perguntas && <CampoAllana p={perguntas} sugerir={!conversando} />}
        </section>
      )}
      <button type="button" className="cp-allana-flut" onClick={() => (aberto ? setAberto(false) : mostrar(aba && total[aba] > 0 ? aba : urgente))} aria-expanded={aberto}
        aria-label={n > 0 ? `Allana: ${n} para agora` : 'Allana: ver o seu dia'}>
        <BalaoAllana />
        {n > 0 && <span className="cp-dia-n" aria-hidden>{n > 9 ? '9+' : n}</span>}
        {!aberto && <span className="cp-allana-dica" aria-hidden><b>Allana</b><small>{n > 0 ? `${n} para agora` : 'o seu dia'}</small></span>}
      </button>
    </div>
  );
}
