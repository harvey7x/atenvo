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
  haQuanto, paraAgora, quandoLigacao, quandoPresencial, useAllanaDia, useAvisosAllana, useAvisoVisto, useBaixaLigacao, type AvisoAllana, type Baixa, type ClienteDia,
} from '@/data/allanaDia';

const MOSTRA = 4;

function Secao({ titulo, total, children }: { titulo: string; total: number; children: ReactNode }) {
  if (total === 0) return null;
  return <section className="cp-dia-sec"><h4>{titulo}<span>{total}</span></h4>{children}</section>;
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
  const [todos, setTodos] = useState<Record<string, boolean>>({});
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
  const totalPassados = verEquipe ? data?.clientes.passados ?? 0 : clientes.filter((c) => c.tipo === 'passado').length;
  const totalEsperando = (verEquipe ? data?.clientes.esperando : data?.clientes.esperando_meus) ?? 0;
  const vazio = !!data && !ligacoes.length && !presenciais.length && !totalPassados && !totalEsperando && (verEquipe || !avisos.length);

  const abrir = (conversa: string | null) => { if (!conversa) return; setAberto(false); navigate(`/whatsapp?conversa=${encodeURIComponent(conversa)}`); };
  const abrirNovo = (a: AvisoAllana) => { visto.mutate(a.id); abrir(a.conversa_id); };
  const dar = (id: string, status: Baixa) => baixa.mutate({ id, status });
  const dono = (a: string | null) => (verEquipe ? ` · ${a ?? 'sem atendente'}` : '');

  const listaClientes = (tipo: ClienteDia['tipo']) => {
    const l = clientes.filter((c) => c.tipo === tipo);
    return (
      <>
        {(todos[tipo] ? l : l.slice(0, MOSTRA)).map((c) => (
          <button key={c.conversa_id} type="button" className="cp-dia-item" onClick={() => abrir(c.conversa_id)}>
            <b>{c.cliente}</b><small>{haQuanto(c.desde, agora)}{dono(c.atendente)}</small>
            {c.resumo && <span className="cp-dia-resumo">{c.resumo}</span>}
          </button>
        ))}
        {l.length > MOSTRA && (
          <button type="button" className="cp-dia-mais" onClick={() => setTodos((t) => ({ ...t, [tipo]: !t[tipo] }))}>{todos[tipo] ? 'Mostrar menos' : `Ver mais ${l.length - MOSTRA}`}</button>
        )}
      </>
    );
  };

  return (
    <div ref={raiz} className="cp-allana-canto" data-alta={alta || undefined}>
      {!aberto && <AllanaPassagem avisos={avisos} abrirCliente={abrirNovo} abrirLista={() => { setEquipe(false); setAberto(true); }} />}
      {aberto && (
        <section className="cp-allana-pop cp-allana-chat cp-dia" role="dialog" aria-label="O seu dia com a Allana">
          <header>
            <span className="cp-allana-pop-ic" aria-hidden><BalaoAllana tam={30} /></span>
            <div><b>{conversando ? 'Allana' : verEquipe ? 'O dia da equipe' : 'O seu dia'}</b></div>
            {conversando && <button type="button" className="cp-dia-volta" onClick={perguntas.limpar}>Voltar ao dia</button>}
            {data?.eh_admin && !conversando && (
              <div className="cp-dia-abas" role="group" aria-label="Ver">
                <button type="button" aria-pressed={!equipe} onClick={() => setEquipe(false)}>Meus</button>
                <button type="button" aria-pressed={equipe} onClick={() => setEquipe(true)}>Equipe</button>
              </div>
            )}
            <button type="button" className="cp-allana-x" aria-label="Fechar" onClick={() => setAberto(false)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </header>
          {conversando && <ConversaAllana p={perguntas} abrir={abrir} />}
          <div className="cp-dia-corpo" hidden={conversando}>
            {!data && (isError
              ? <p className="cp-dia-vazio">Não consegui ler o seu dia agora. <button type="button" onClick={() => void refetch()}>Tentar de novo</button></p>
              : <p className="cp-dia-vazio">Carregando…</p>)}
            {vazio && <p className="cp-dia-vazio">Nada pendente agora.</p>}
            {baixa.isError && <p className="cp-dia-erro" role="alert">Não consegui registrar a ligação. Tente de novo.</p>}
            {!verEquipe && (
              <Secao titulo="Clientes novos" total={avisos.length}>
                {[...avisos].reverse().map((a) => (
                  <button key={a.id} type="button" className="cp-dia-item" onClick={() => abrirNovo(a)}>
                    <b>{a.cliente}</b><small>{haQuanto(a.criado_em, agora)}{a.tipo === 'falha' ? ' · a Allana não conseguiu continuar' : ''}</small>
                    {a.resumo && <span className="cp-dia-resumo">{a.resumo}</span>}
                  </button>
                ))}
              </Secao>
            )}
            <Secao titulo="Ligações" total={ligacoes.length}>
              {ligacoes.map((l) => {
                const q = quandoLigacao(l, agora);
                const indo = baixa.isPending && baixa.variables?.id === l.id;
                return (
                  <div key={l.id} className="cp-dia-item" data-tom={q.tom}>
                    <button type="button" className="cp-dia-abre" onClick={() => abrir(l.conversa_id)}>
                      <b>{l.cliente}</b><small>{q.texto}{l.forma === 'mensagem' ? ' · por mensagem' : ''}{dono(l.atendente)}</small>
                    </button>
                    <div className="cp-allana-acoes">
                      <button type="button" className="sim" disabled={indo} onClick={() => dar(l.id, 'ligou')}>{l.forma === 'mensagem' ? 'Falei com ele' : 'Liguei'}</button>
                      <button type="button" disabled={indo} onClick={() => dar(l.id, 'nao_atendeu')}>Não atendeu</button>
                    </div>
                  </div>
                );
              })}
            </Secao>
            <Secao titulo="Presenciais de hoje" total={presenciais.length}>
              {presenciais.map((p) => {
                const q = quandoPresencial(p, agora);
                return (
                  <button key={p.id} type="button" className="cp-dia-item" data-tom={q.tom} onClick={() => (p.conversa_id ? abrir(p.conversa_id) : navigate('/presenciais'))}>
                    <b>{p.cliente}</b><small>{q.texto}{dono(p.atendente)}</small>
                  </button>
                );
              })}
            </Secao>
            <Secao titulo={verEquipe ? 'A Allana passou para a equipe' : 'A Allana passou para você'} total={totalPassados}>{listaClientes('passado')}</Secao>
            <Secao titulo="Esperando resposta" total={totalEsperando}>{listaClientes('esperando')}</Secao>
          </div>
          {data?.perguntas && <CampoAllana p={perguntas} sugerir={!conversando} />}
        </section>
      )}
      <button type="button" className="cp-allana-flut" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}
        aria-label={n > 0 ? `Allana: ${n} para agora` : 'Allana: ver o seu dia'}>
        <BalaoAllana />
        {n > 0 && <span className="cp-dia-n" aria-hidden>{n > 9 ? '9+' : n}</span>}
        {!aberto && <span className="cp-allana-dica" aria-hidden><b>Allana</b><small>{n > 0 ? `${n} para agora` : 'o seu dia'}</small></span>}
      </button>
    </div>
  );
}
