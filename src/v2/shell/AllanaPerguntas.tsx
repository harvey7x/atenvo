/* AS PERGUNTAS À ALLANA, no pé do painel "O seu dia" (16/12, parte 2). Só consulta; cada pergunta gasta do saldo da Allana,
   por isso o limite por dia (a função devolve quantas restam). A conversa fica só nesta tela e no servidor por 30 min. */
import { useEffect, useRef, useState } from 'react';
import { useOrg } from '@/context/OrgContext';
import { perguntarAllana, novaConversaAllana } from '@/data/allanaDia';
import { Texto } from './BalaoAllanaCanto';

export type FalaAllana = { de: 'eu' | 'allana'; texto: string; botoes?: { rotulo: string; conversa: string }[] };
/** [o que aparece no botão, o que é perguntado]: curtas, para caberem as duas na linha */
const SUGESTOES = [['Quem ligar hoje?', 'Quem eu tenho que ligar hoje?'], ['Quantos fechei no mês?', 'Quantos eu fechei neste mês?']];

/** o estado mora no pai: fechar o painel não apaga a conversa nem perde a resposta que está chegando */
export function usePerguntasAllana() {
  const { currentOrg } = useOrg();
  const [falas, setFalas] = useState<FalaAllana[]>([]);
  const [pensando, setPensando] = useState(false);
  const [restam, setRestam] = useState<number | null>(null);
  const vez = useRef(0);
  const perguntar = async (t: string) => {
    const texto = t.trim();
    if (!texto || pensando || !currentOrg?.id) return;
    const minha = ++vez.current;
    setFalas((f) => [...f, { de: 'eu', texto }]); setPensando(true);
    try {
      const r = await perguntarAllana(currentOrg.id, texto);
      if (minha !== vez.current) return;
      setFalas((f) => [...f, { de: 'allana', texto: r.texto, botoes: r.botoes }]);
      if (typeof r.restam === 'number') setRestam(r.restam);
    } catch {
      if (minha === vez.current) setFalas((f) => [...f, { de: 'allana', texto: 'Não consegui responder agora. Tente de novo em instantes.' }]);
    } finally { if (minha === vez.current) setPensando(false); }
  };
  const limpar = () => { vez.current++; setFalas([]); setPensando(false); if (currentOrg?.id) void novaConversaAllana(currentOrg.id); };
  return { falas, pensando, restam, perguntar, limpar };
}

export function ConversaAllana({ p, abrir }: { p: ReturnType<typeof usePerguntasAllana>; abrir: (conversa: string) => void }) {
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [p.falas, p.pensando]);
  return (
    <div className="cp-allana-msgs" aria-live="polite">
      {p.falas.map((f, i) => (
        <div key={i} className={`cp-allana-fala ${f.de}`}>
          <Texto t={f.texto} />
          {!!f.botoes?.length && <div className="cp-dia-botoes">{f.botoes.map((b) => <button key={b.conversa} type="button" onClick={() => abrir(b.conversa)}>{b.rotulo}</button>)}</div>}
        </div>
      ))}
      {p.pensando && <div className="cp-allana-fala allana cp-allana-pensa" role="status" aria-label="A Allana está consultando"><i /><i /><i /></div>}
      <div ref={fim} />
    </div>
  );
}

export function CampoAllana({ p, sugerir }: { p: ReturnType<typeof usePerguntasAllana>; sugerir: boolean }) {
  const [texto, setTexto] = useState('');
  const acabou = p.restam === 0;
  return (
    <div className="cp-dia-pe">
      {sugerir && <div className="cp-dia-sug">{SUGESTOES.map(([rotulo, s]) => <button key={s} type="button" onClick={() => void p.perguntar(s)}>{rotulo}</button>)}</div>}
      <form className="cp-allana-campo" onSubmit={(e) => { e.preventDefault(); if (!texto.trim() || p.pensando) return; void p.perguntar(texto); setTexto(''); }}>
        <input value={texto} maxLength={600} onChange={(e) => setTexto(e.target.value)} placeholder={acabou ? 'As perguntas de hoje acabaram' : 'Pergunte para a Allana'} disabled={acabou} aria-label="Pergunta para a Allana" />
        <button type="submit" disabled={!texto.trim() || p.pensando || acabou} aria-label="Perguntar">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
      </form>
      {p.restam !== null && p.restam > 0 && p.restam <= 5 && <small className="cp-dia-restam">{p.restam === 1 ? 'Resta 1 pergunta hoje' : `Restam ${p.restam} perguntas hoje`}</small>}
    </div>
  );
}
