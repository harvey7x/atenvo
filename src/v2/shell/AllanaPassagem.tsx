/* "ACABEI DE PASSAR UM CLIENTE PARA TI" (dono 16/12): a Allana avisa no próprio ícone, com a voz dela, quando o atendimento
   passa a ser da pessoa, e conta a situação do cliente. Só para o atendente da conversa. Some ao abrir, no "Ok" ou quando ele
   já respondeu o cliente. Ela fala uma vez (o servidor garante, mesmo com várias abas); o botão de som cala neste aparelho. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useOrg } from '@/context/OrgContext';
import { haQuanto, proximoAFalar, useAvisoVisto, vozDoAviso, type AvisoAllana } from '@/data/allanaDia';

const CHAVE_MUDO = 'atenvo.allana.avisos.mudo';
const lerMudo = () => { try { return localStorage.getItem(CHAVE_MUDO) === '1'; } catch { return false; } };

function useVoz(org: string | undefined) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [tocando, setTocando] = useState<string | null>(null);
  const espera = useRef<(() => void) | null>(null);
  const parar = useCallback(() => {
    if (espera.current) { document.removeEventListener('pointerdown', espera.current); espera.current = null; }
    audio.current?.pause(); audio.current = null; setTocando(null);
  }, []);
  const tocar = useCallback(async (id: string, auto: boolean) => {
    if (!org) return false;
    parar(); setTocando(id);
    const url = await vozDoAviso(org, id, auto).catch(() => null);
    if (!url) { setTocando((t) => (t === id ? null : t)); return false; }
    const a = new Audio(url);
    audio.current = a;
    const fim = () => { if (audio.current === a) { audio.current = null; setTocando(null); } };
    a.onended = fim; a.onerror = fim;
    try { await a.play(); } catch {
      // o navegador só libera som depois do primeiro clique na página: ela fala nesse clique
      if (audio.current !== a) return false;
      const ao = () => { espera.current = null; if (audio.current === a) a.play().catch(fim); };
      espera.current = ao;
      document.addEventListener('pointerdown', ao, { once: true });
    }
    return true;
  }, [org, parar]);
  useEffect(() => parar, [parar]);
  return { tocando, tocar, parar };
}

export function AllanaPassagem({ avisos, oculto, abrir }: { avisos: AvisoAllana[]; oculto: boolean; abrir: (conversa: string) => void }) {
  const { currentOrg } = useOrg();
  const visto = useAvisoVisto();
  const { tocando, tocar, parar } = useVoz(currentOrg?.id);
  const [mudo, setMudo] = useState(lerMudo);
  const [semVoz, setSemVoz] = useState<string | null>(null);
  const tentados = useRef(new Set<string>());

  // uma fala por vez: a próxima só começa quando a anterior termina
  useEffect(() => {
    if (mudo || tocando) return;
    const a = proximoAFalar(avisos, Date.now(), tentados.current);
    if (!a) return;
    tentados.current.add(a.id);
    void tocar(a.id, true);
  }, [avisos, mudo, tocando, tocar]);

  // quem ela está falando vem na frente; senão, o mais recente
  const a = avisos.find((x) => x.id === tocando) ?? avisos[avisos.length - 1];
  if (!a || oculto) return null;

  const resolver = () => { if (tocando === a.id) parar(); visto.mutate(a.id); };
  const ouvir = async () => {
    if (tocando === a.id) { parar(); return; }
    setSemVoz(null);
    if (!(await tocar(a.id, false))) setSemVoz(a.id);
  };
  const trocarMudo = () => {
    const m = !mudo;
    setMudo(m);
    if (m) { parar(); } else { avisos.forEach((x) => tentados.current.add(x.id)); }
    try { localStorage.setItem(CHAVE_MUDO, m ? '1' : '0'); } catch { /* sem armazenamento: vale até recarregar */ }
  };

  return (
    <section className="cp-allana-pop cp-passa" role="status" aria-label="Aviso da Allana">
      <div className="cp-passa-topo">
        <span>{a.tipo === 'falha' ? 'Preciso de ti neste cliente' : 'Passei um cliente para ti'}</span>
        <button type="button" aria-pressed={mudo} aria-label={mudo ? 'Ligar a voz dos avisos' : 'Desligar a voz dos avisos'} title={mudo ? 'Ligar a voz' : 'Desligar a voz'} onClick={trocarMudo}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />{mudo ? <path d="m16 9.5 5 5m0-5-5 5" /> : <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.3 6.5a7.8 7.8 0 0 1 0 11" />}
          </svg>
        </button>
      </div>
      <b>{a.cliente}</b>
      <small>{haQuanto(a.criado_em, Date.now())}{avisos.length > 1 ? ` · mais ${avisos.length - 1} esperando` : ''}</small>
      {a.resumo && <p>{a.resumo}</p>}
      {semVoz === a.id && <p className="cp-passa-sem">A voz não está disponível agora.</p>}
      <div className="cp-allana-acoes">
        <button type="button" className="sim" onClick={() => { resolver(); abrir(a.conversa_id); }}>Abrir conversa</button>
        <button type="button" onClick={() => void ouvir()}>{tocando === a.id ? 'Parar' : 'Ouvir'}</button>
        <button type="button" onClick={resolver}>Ok</button>
      </div>
    </section>
  );
}
