/* FALAR EM VEZ DE DIGITAR (dono 18/12: "deixa pra que dê pra colocar áudio para transcrever").
   Usa o ditado do próprio navegador (Chrome/Edge/Safari): a pessoa fala e o texto entra no campo enquanto fala.
   Não passa pela IA nem pelo servidor do Atenvo, então não gasta crédito. Navegador sem ditado → o botão não aparece. */
import { useEffect, useRef, useState } from 'react';

type Resultado = { isFinal: boolean; 0: { transcript: string } };
type Evento = { resultIndex: number; results: ArrayLike<Resultado> };
type Reconhecedor = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: Evento) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
};
type Construtor = new () => Reconhecedor;

const construtor = (): Construtor | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: Construtor; webkitSpeechRecognition?: Construtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export const ERRO_DITADO: Record<string, string> = {
  'not-allowed': 'O navegador bloqueou o microfone. Clique no cadeado ao lado do endereço e libere o microfone.',
  'service-not-allowed': 'O navegador bloqueou o microfone. Clique no cadeado ao lado do endereço e libere o microfone.',
  'audio-capture': 'Nenhum microfone encontrado neste computador.',
  network: 'Sem internet para entender o áudio. Tente de novo.',
};

/** "o cliente disse" + "que só pode às 15h" → frase com a 1ª letra maiúscula */
export const frase = (t: string): string => { const x = t.trim().replace(/\s+/g, ' '); return x ? x[0].toUpperCase() + x.slice(1) : ''; };

export function Ditado({ aoFalar }: { aoFalar: (texto: string) => void }) {
  const C = construtor();
  const [ouvindo, setOuvindo] = useState(false);
  const [parcial, setParcial] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const rec = useRef<Reconhecedor | null>(null);
  const falar = useRef(aoFalar); falar.current = aoFalar;
  useEffect(() => () => rec.current?.abort(), []);
  if (!C) return null;

  const parar = () => rec.current?.stop();
  const comecar = () => {
    setErro(null); setParcial('');
    const r = new C();
    r.lang = 'pt-BR'; r.continuous = true; r.interimResults = true;
    r.onresult = (e) => {
      let meio = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) { const f = frase(t); if (f) falar.current(f); } else meio += t;
      }
      setParcial(meio.trim());
    };
    r.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') setErro(ERRO_DITADO[e.error] ?? 'Não deu para ouvir agora. Tente de novo.'); };
    r.onend = () => { setOuvindo(false); setParcial(''); rec.current = null; };
    rec.current = r;
    try { r.start(); setOuvindo(true); } catch { setErro('Não deu para ligar o microfone agora. Tente de novo.'); }
  };

  return (
    <div className="cor-dit">
      <button type="button" className="cor-mic" data-ouvindo={ouvindo ? '' : undefined} aria-pressed={ouvindo} onClick={ouvindo ? parar : comecar}>
        {ouvindo ? <i aria-hidden /> : (
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        )}
        {ouvindo ? 'Parar' : 'Falar'}
      </button>
      {erro ? <small data-erro role="alert">{erro}</small>
        : <small aria-live="polite">{ouvindo ? (parcial || 'Ouvindo… pode falar.') : 'Fale, que o texto aparece aqui.'}</small>}
    </div>
  );
}
