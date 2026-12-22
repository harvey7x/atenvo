/* AS PERGUNTAS À ALLANA, no pé do painel "O seu dia" (16/12, parte 2). Só consulta; cada pergunta gasta do saldo da Allana,
   por isso o limite por dia (a função devolve quantas restam). A conversa fica só nesta tela e no servidor por 30 min. */
import { useEffect, useRef, useState } from 'react';
import { useOrg } from '@/context/OrgContext';
import { perguntarAllana, novaConversaAllana, type RespostaPreparada } from '@/data/allanaDia';
import { useSendWaMessage } from '@/data/whatsapp';
import { useAuth } from '@/context/AuthContext';
import { vozLiberadaPara } from '../components/AssistenteBalao';
import { Texto } from './BalaoAllanaCanto';

export type FalaAllana = { de: 'eu' | 'allana'; texto: string; botoes?: { rotulo: string; conversa: string }[]; confirmar?: RespostaPreparada[] };
/** [o que aparece no botão, o que é perguntado]: curtas, para caberem as duas na linha */
const SUGESTOES = [['Quem ligar hoje?', 'Quem eu tenho que ligar hoje?'], ['Quantos fechei no mês?', 'Quantos eu fechei neste mês?']];

/** o estado mora no pai: fechar o painel não apaga a conversa nem perde a resposta que está chegando */
export function usePerguntasAllana() {
  const { currentOrg } = useOrg();
  const [falas, setFalas] = useState<FalaAllana[]>([]);
  const [pensando, setPensando] = useState(false);
  const [restam, setRestam] = useState<number | null>(null);
  const vez = useRef(0);
  const perguntar = async (t: string, voz = false) => {
    const texto = t.trim();
    if (!texto || pensando || !currentOrg?.id) return;
    const minha = ++vez.current;
    setFalas((f) => [...f, { de: 'eu', texto }]); setPensando(true);
    try {
      const r = await perguntarAllana(currentOrg.id, texto, voz);
      if (minha !== vez.current) return;
      setFalas((f) => [...f, { de: 'allana', texto: r.texto, botoes: r.botoes, confirmar: r.confirmar }]);
      if (typeof r.restam === 'number') setRestam(r.restam);
    } catch {
      if (minha === vez.current) setFalas((f) => [...f, { de: 'allana', texto: 'Não consegui responder agora. Tente de novo em instantes.' }]);
    } finally { if (minha === vez.current) setPensando(false); }
  };
  const limpar = () => { vez.current++; setFalas([]); setPensando(false); if (currentOrg?.id) void novaConversaAllana(currentOrg.id); };
  return { falas, pensando, restam, perguntar, limpar };
}

/* (22/12, dono: "responder cliente" por voz) a Allana PREPARA a mensagem; nada sai sem o toque em Enviar.
   O envio é o mesmo da tela de conversas (assinatura, número e travas do servidor iguais), em nome de quem tocou. */
function CartaoResposta({ c, abrir }: { c: RespostaPreparada; abrir: (conversa: string) => void }) {
  const enviar = useSendWaMessage();
  const [texto, setTexto] = useState(c.mensagem);
  const [estado, setEstado] = useState<'pronta' | 'enviada' | 'cancelada' | 'erro'>('pronta');
  const [erro, setErro] = useState('');
  const mandar = () => {
    if (!texto.trim() || enviar.isPending) return;
    enviar.mutate({ conversaId: c.conversa_id, text: texto.trim() }, {
      onSuccess: () => setEstado('enviada'),
      onError: (e) => { setEstado('erro'); setErro(String((e as Error)?.message ?? 'Não foi possível enviar.')); },
    });
  };
  return (
    <div className="cp-allana-resp" data-estado={estado}>
      <span className="cp-allana-resp-topo"><b>Para {c.cliente}</b>
        <button type="button" className="cp-allana-resp-abrir" onClick={() => abrir(c.conversa_id)}>Abrir conversa</button></span>
      {estado === 'pronta' || estado === 'erro'
        ? <textarea value={texto} maxLength={600} rows={3} onChange={(e) => setTexto(e.target.value)} aria-label={`Mensagem para ${c.cliente}`} />
        : <p>{texto}</p>}
      {estado === 'erro' && <small className="cp-allana-resp-erro">{erro}</small>}
      {(estado === 'pronta' || estado === 'erro') && (
        <span className="cp-allana-resp-acoes">
          <button type="button" onClick={() => setEstado('cancelada')} disabled={enviar.isPending}>Cancelar</button>
          <button type="button" className="cp-allana-resp-enviar" onClick={mandar} disabled={!texto.trim() || enviar.isPending}>{enviar.isPending ? 'Enviando…' : 'Enviar'}</button>
        </span>
      )}
      {estado === 'enviada' && <small className="cp-allana-resp-ok">Enviada</small>}
      {estado === 'cancelada' && <small className="cp-allana-resp-fim">Não enviada</small>}
    </div>
  );
}

export function ConversaAllana({ p, abrir }: { p: ReturnType<typeof usePerguntasAllana>; abrir: (conversa: string) => void }) {
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [p.falas, p.pensando]);
  return (
    <div className="cp-allana-msgs" aria-live="polite">
      {p.falas.map((f, i) => (
        <div key={i} className={`cp-allana-fala ${f.de}`}>
          <Texto t={f.texto} />
          {f.confirmar?.map((c) => <CartaoResposta key={c.conversa_id} c={c} abrir={abrir} />)}
          {!!f.botoes?.length && <div className="cp-dia-botoes">{f.botoes.map((b) => <button key={b.conversa} type="button" onClick={() => abrir(b.conversa)}>{b.rotulo}</button>)}</div>}
        </div>
      ))}
      {p.pensando && <div className="cp-allana-fala allana cp-allana-pensa" role="status" aria-label="A Allana está consultando"><i /><i /><i /></div>}
      <div ref={fim} />
    </div>
  );
}

// deno-lint-ignore no-explicit-any
type Reconhecedor = any;
const SR: Reconhecedor = typeof window !== 'undefined' ? (window as Reconhecedor).SpeechRecognition || (window as Reconhecedor).webkitSpeechRecognition : null;

/* (22/12, dono: "quando eu mandar um comando para ela por voice, eu quero que ela faça") o microfone: fala → texto (o navegador,
   em português) → vai para a Allana como pergunta falada. Por enquanto só para quem tem o assistente de voz liberado. */
function useMicrofone(aoTerminar: (t: string) => void, aoParcial: (t: string) => void) {
  const [ouvindo, setOuvindo] = useState(false);
  const rec = useRef<Reconhecedor>(null);
  useEffect(() => () => { try { rec.current?.abort(); } catch { /* já parou */ } }, []);
  const alternar = () => {
    if (!SR) return;
    if (ouvindo) { try { rec.current?.stop(); } catch { /* já parou */ } return; }
    const r = new SR();
    r.lang = 'pt-BR'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
    let final = '';
    r.onresult = (e: Reconhecedor) => {
      let parcial = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += t; else parcial += t;
      }
      aoParcial((final + parcial).trim());
    };
    r.onerror = () => setOuvindo(false);
    r.onend = () => { setOuvindo(false); rec.current = null; if (final.trim()) aoTerminar(final.trim()); };
    rec.current = r;
    try { r.start(); setOuvindo(true); } catch { setOuvindo(false); }
  };
  return { ouvindo, alternar, disponivel: !!SR };
}

export function CampoAllana({ p, sugerir }: { p: ReturnType<typeof usePerguntasAllana>; sugerir: boolean }) {
  const [texto, setTexto] = useState('');
  const acabou = p.restam === 0;
  const { user } = useAuth();
  const mic = useMicrofone((t) => { setTexto(''); void p.perguntar(t, true); }, setTexto);
  const comMic = mic.disponivel && vozLiberadaPara(user?.id);
  return (
    <div className="cp-dia-pe">
      {sugerir && <div className="cp-dia-sug">{SUGESTOES.map(([rotulo, s]) => <button key={s} type="button" onClick={() => void p.perguntar(s)}>{rotulo}</button>)}</div>}
      <form className="cp-allana-campo" onSubmit={(e) => { e.preventDefault(); if (!texto.trim() || p.pensando) return; void p.perguntar(texto); setTexto(''); }}>
        <input value={texto} maxLength={600} onChange={(e) => setTexto(e.target.value)} placeholder={acabou ? 'As perguntas de hoje acabaram' : mic.ouvindo ? 'Pode falar…' : comMic ? 'Pergunte ou toque no microfone' : 'Pergunte para a Allana'} disabled={acabou} aria-label="Pergunta para a Allana" />
        {comMic && (
          <button type="button" className="cp-allana-mic" data-ouvindo={mic.ouvindo || undefined} disabled={p.pensando || acabou}
            onClick={mic.alternar} aria-label={mic.ouvindo ? 'Parar de ouvir' : 'Falar com a Allana'} title={mic.ouvindo ? 'Ouvindo… toque para parar' : 'Falar com a Allana'}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          </button>
        )}
        <button type="submit" disabled={!texto.trim() || p.pensando || acabou} aria-label="Perguntar">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
      </form>
      {p.restam !== null && p.restam > 0 && p.restam <= 5 && <small className="cp-dia-restam">{p.restam === 1 ? 'Resta 1 pergunta hoje' : `Restam ${p.restam} perguntas hoje`}</small>}
    </div>
  );
}
