/* O BALÃOZINHO DA ALLANA NO CANTO (dono 14/12).
   REGRA DO DONO: "eles só conseguem usar o que recarregaram lá" + "primeiro eles vão ter que assinar o plano com voz".
   O balão só pensa quando a empresa tem CONTA na Allana com plano com voz (IA completa ou Allana Pro) e SALDO de IA.
   Fora disso aparece TRAVADO: ao clicar, um painel compacto explica o porquê e mostra o que ela vai fazer.
   A conta é perguntada à função allana-ponte (servidor do Reviza), que pergunta à Allana com a chave guardada no servidor.
   Na prévia (sem rede) o estado é simulado: começa travado ("sem plano") e dá para ver como fica ativa. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { BalaoAllana } from '../components/MascoteAllana';
import { isPrevia, isRevizaMode, supabase } from '@/lib/supabase';

export type ContaAllana =
  | { estado: 'carregando' }
  | { estado: 'sem-conta' }
  | { estado: 'sem-plano'; plano?: string | null }
  | { estado: 'sem-saldo' }
  | { estado: 'ativa'; saldo: number; gasto_mes?: number };

const CHAVE_PREVIA = 'reviza.allana-previa';

/** o estado da conta da empresa na Allana (a cada 5 min e quando a aba volta) */
export function useContaAllana(): [ContaAllana, () => void] {
  const [conta, setConta] = useState<ContaAllana>({ estado: 'carregando' });
  const ler = useCallback(async () => {
    if (isPrevia || !supabase) {
      setConta(localStorage.getItem(CHAVE_PREVIA) === 'ativa' ? { estado: 'ativa', saldo: 184.37, gasto_mes: 15.63 } : { estado: 'sem-plano', plano: null });
      return;
    }
    // Atenvo (14/12): a Allana ainda não tem servidor aqui — nada de chamar serviço; só o estado "em preparação"
    if (!isRevizaMode) { setConta({ estado: 'sem-conta' }); return; }
    const { data, error } = await supabase.functions.invoke('allana-ponte/conta', { method: 'GET' });
    setConta(error || !data?.estado ? { estado: 'sem-conta' } : (data as ContaAllana));
  }, []);
  useEffect(() => {
    void ler();
    const t = window.setInterval(() => void ler(), 5 * 60_000);
    const vis = () => { if (document.visibilityState === 'visible') void ler(); };
    document.addEventListener('visibilitychange', vis);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [ler]);
  return [conta, ler];
}

/** o que ela vai fazer quando a conta estiver ativa (o resumo da proposta do dono) */
const VAI_FAZER = [
  'Dizer quantos clientes você fechou hoje, na semana e no mês',
  'Responder um cliente para você ou continuar o atendimento dele',
  'Te lembrar do que você pedir: "me lembra de ligar para a dona Maria às 15h"',
  'Avisar 15 minutos antes de cada ligação marcada',
  'Avisar quando tiver presencial: "hoje tem um presencial daqui a 1 hora"',
];
const SUGESTOES = ['Quantos clientes eu fechei hoje?', 'Quem está esperando resposta?', 'Como está a dona Maria?'];

type Cartao = { titulo: string; ferramenta: string; campos: { k: string; v: string }[]; cliente?: boolean };
type Fala = { de: 'eu' | 'allana'; texto: string; feitos?: string[] };
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** conversa com a Allana (servidor: allana-ponte/balao). Na prévia, respostas de exemplo. */
async function pedir(corpo: Record<string, unknown>): Promise<{ texto?: string; feitos?: string[]; pendente?: Cartao | null; sem_ia?: boolean }> {
  if (isPrevia || !supabase) {
    await new Promise((r) => setTimeout(r, 900));
    if (corpo.decisao === 'aceitar') return { texto: 'Pronto, mandei. A dona Maria deve responder em breve; te aviso no sino.', feitos: ['Mensagem enviada para Maria Aparecida'] };
    if (corpo.decisao === 'cancelar') return { texto: 'Tudo bem, não mandei. Quer que eu escreva de outro jeito?' };
    const m = String(corpo.mensagem ?? '').toLowerCase();
    if (m.includes('fechei')) return { texto: 'Hoje você fechou **3 clientes**: Antônio Pereira, Ivone Castro e Terezinha Alves. Na semana são 11, dois a mais que na semana passada.\n\nQuer ver quem está mais perto de fechar agora?' };
    if (m.includes('esperando')) return { texto: '**2 clientes** esperam resposta sua:\n- Maria Aparecida: há 34 min (mandou um áudio)\n- José Carlos: há 12 min\n\nQuer que eu responda a Maria por você?' };
    if (m.includes('maria') || m.includes('responde')) return { texto: 'A Maria está em **Documentação**: já mandou o extrato do INSS e falta a foto do documento. Escrevi uma resposta para ela:', pendente: { titulo: 'Responder o cliente', ferramenta: 'responder_cliente', cliente: true, campos: [{ k: 'cliente', v: 'Maria Aparecida Souza' }, { k: 'mensagem', v: 'Oi, dona Maria! Recebi o seu extrato, obrigada. Agora só falta uma foto do seu documento com foto (RG ou CNH), frente e verso. Pode mandar por aqui mesmo.' }] } };
    return { texto: 'Na prévia eu respondo só alguns exemplos. Tente: "quantos eu fechei hoje?", "quem está esperando?" ou "como está a dona Maria?".' };
  }
  if (!isRevizaMode) return { texto: 'A Allana ainda está em preparação aqui. Logo ela conversa com você.' };
  const { data, error } = await supabase.functions.invoke('allana-ponte/balao', { body: corpo });
  if (error) return { texto: 'Não consegui falar com a Allana agora. Tente de novo em instantes.' };
  return data;
}

export function Texto({ t }: { t: string }) {
  // negrito com ** e listas com "- " (o que a Allana usa)
  return <>{t.split('\n').map((linha, i) => {
    const li = linha.startsWith('- ');
    const partes = (li ? linha.slice(2) : linha).split(/(\*\*[^*]+\*\*)/g).map((p, k) => p.startsWith('**') ? <b key={k}>{p.slice(2, -2)}</b> : <span key={k}>{p}</span>);
    return linha.trim() === '' ? <br key={i} /> : li ? <div key={i} className="cp-allana-li">{partes}</div> : <p key={i}>{partes}</p>;
  })}</>;
}

function PainelConversa({ conta, admin, aoFechar }: { conta: Extract<ContaAllana, { estado: 'ativa' }>; admin: boolean; aoFechar: () => void }) {
  const [falas, setFalas] = useState<Fala[]>([]);
  const [cartao, setCartao] = useState<Cartao | null>(null);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [falas, cartao, pensando]);

  const enviar = async (corpo: Record<string, unknown>, eu?: string) => {
    if (eu) setFalas((f) => [...f, { de: 'eu', texto: eu }]);
    setPensando(true); setCartao(null);
    const r = await pedir({ ...corpo, tela: window.location.pathname });
    setPensando(false);
    if (r.texto || r.feitos?.length) setFalas((f) => [...f, { de: 'allana', texto: r.texto ?? '', feitos: r.feitos }]);
    setCartao(r.pendente ?? null);
  };
  const mandar = () => { const t = texto.trim(); if (!t || pensando) return; setTexto(''); void enviar({ mensagem: t }, t); };

  return (
    <section className="cp-allana-pop cp-allana-chat" role="dialog" aria-label="Conversa com a Allana">
      <header>
        <span className="cp-allana-pop-ic" aria-hidden><BalaoAllana tam={30} /></span>
        <div><b>Allana</b><span className="cp-allana-trava">{admin ? `Saldo ${brl(conta.saldo)}` : 'sua assistente'}</span></div>
        <button type="button" className="cp-allana-x" aria-label="Nova conversa" title="Nova conversa" onClick={() => { setFalas([]); setCartao(null); void pedir({ acao: 'nova' }); }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        </button>
        <button type="button" className="cp-allana-x" aria-label="Fechar" onClick={aoFechar}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </header>
      <div className="cp-allana-msgs">
        {falas.length === 0 && (
          <div className="cp-allana-vazio">
            <p>Oi! Me pergunte sobre os seus clientes ou peça para eu fazer algo. Antes de qualquer envio, eu te mostro e você aceita.</p>
            <div className="cp-allana-sug">{SUGESTOES.map((s) => <button key={s} type="button" onClick={() => void enviar({ mensagem: s }, s)}>{s}</button>)}</div>
          </div>
        )}
        {falas.map((f, i) => (
          <div key={i} className={`cp-allana-fala ${f.de}`}>
            {f.texto && <Texto t={f.texto} />}
            {f.feitos?.map((x) => <span key={x} className="cp-allana-feito">✓ {x}</span>)}
          </div>
        ))}
        {pensando && <div className="cp-allana-fala allana cp-allana-pensa"><i /><i /><i /></div>}
        {cartao && (
          <div className="cp-allana-cartao">
            <b>{cartao.titulo}</b>
            {cartao.campos.map((c) => <div key={c.k} className={c.k === 'mensagem' ? 'cp-allana-msgcli' : ''}><small>{c.k}</small><span>{c.v}</span></div>)}
            <div className="cp-allana-acoes">
              <button type="button" className="sim" onClick={() => void enviar({ decisao: 'aceitar' })}>{cartao.cliente ? 'Aceitar e enviar' : 'Aceitar'}</button>
              <button type="button" onClick={() => void enviar({ decisao: 'cancelar' })}>Cancelar</button>
            </div>
          </div>
        )}
        <div ref={fim} />
      </div>
      <form className="cp-allana-campo" onSubmit={(e) => { e.preventDefault(); mandar(); }}>
        <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Peça para a Allana…" disabled={pensando} aria-label="Mensagem para a Allana" />
        <button type="submit" disabled={!texto.trim() || pensando} aria-label="Enviar">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
      </form>
    </section>
  );
}

export function BalaoAllanaCanto({ alta, admin }: { alta: boolean; admin: boolean }) {
  const [conta, reler] = useContaAllana();
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const travada = conta.estado !== 'ativa';

  useEffect(() => {
    if (!aberto) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false); };
    const fora = (e: MouseEvent) => { if (travada && raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false); };
    document.addEventListener('keydown', esc); document.addEventListener('mousedown', fora);
    return () => { document.removeEventListener('keydown', esc); document.removeEventListener('mousedown', fora); };
  }, [aberto, travada]);

  const titulo = conta.estado === 'sem-plano' ? 'Falta o plano com voz' : conta.estado === 'sem-saldo' ? 'O saldo da Allana acabou' : conta.estado === 'carregando' ? 'Conferindo a Allana…' : 'A Allana ainda não está ativa';
  const selo = conta.estado === 'sem-plano' ? 'Sem plano com voz' : conta.estado === 'sem-saldo' ? 'Saldo zerado' : 'Sem conta · sem saldo';
  const texto = conta.estado === 'sem-plano'
    ? 'A Allana dentro do Atenvo faz parte dos planos com voz da Allana: IA completa ou Allana Pro. Assine um deles e recarregue o saldo de IA para liberar.'
    : conta.estado === 'sem-saldo'
      ? 'Ela volta a trabalhar assim que o saldo for recarregado na Allana.'
      : 'Para usar a Allana aqui, a empresa precisa de uma conta na Allana com o plano com voz e saldo recarregado. Ela só trabalha com o que foi recarregado lá.';
  const pe = admin
    ? (conta.estado === 'sem-plano' ? 'Assine o IA completa ou o Allana Pro na tela Planos da Allana.' : conta.estado === 'sem-saldo' ? 'Recarregue o saldo em Consumo e saldo, na Allana.' : 'Fale com a Allana para criar a conta da empresa e assinar o plano com voz.')
    : 'Avise o administrador da empresa.';

  return (
    <div ref={raiz} className="cp-allana-canto" data-alta={alta || undefined}>
      {aberto && travada && (
        <section className="cp-allana-pop" role="dialog" aria-label={titulo}>
          <header>
            <span className="cp-allana-pop-ic" aria-hidden><BalaoAllana tam={30} /></span>
            <div><b>{titulo}</b><span className="cp-allana-trava">{selo}</span></div>
          </header>
          <p>{texto}</p>
          <div className="cp-allana-vai">
            <small>Quando estiver ativa, ela vai:</small>
            <ul>{VAI_FAZER.map((t) => <li key={t}>{t}</li>)}</ul>
          </div>
          <p className="cp-allana-pe">{pe}</p>
          {(isPrevia || !supabase) && (
            <button type="button" className="cp-allana-previa" onClick={() => { localStorage.setItem(CHAVE_PREVIA, 'ativa'); reler(); }}>Prévia: ver como fica com o plano ativo</button>
          )}
        </section>
      )}
      {aberto && conta.estado === 'ativa' && (
        <>
          <PainelConversa conta={conta} admin={admin} aoFechar={() => setAberto(false)} />
          {(isPrevia || !supabase) && <button type="button" className="cp-allana-previa fora" onClick={() => { localStorage.removeItem(CHAVE_PREVIA); reler(); setAberto(false); }}>Prévia: voltar para travada</button>}
        </>
      )}
      <button type="button" className="cp-allana-flut" data-travada={travada || undefined} onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto} aria-label={travada ? 'Allana — ainda não está ativa' : 'Falar com a Allana'}>
        <BalaoAllana />
        {travada && <span className="cp-allana-cadeado" aria-hidden>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><rect x="5" y="11" width="14" height="10" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
        </span>}
        {!aberto && <span className="cp-allana-dica" aria-hidden><b>Allana</b><small>{travada ? (conta.estado === 'sem-plano' ? 'falta o plano com voz' : 'ainda não está ativa') : 'sua assistente'}</small></span>}
      </button>
    </div>
  );
}
