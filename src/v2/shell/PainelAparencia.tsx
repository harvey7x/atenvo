/* =====================================================================
   "CORES E LOGO" (dono 14/12: "eles vão poder colocar uma foto da logo deles… e coloca no sistema
   para alterar as cores, colocar outra cor também").
   - a logo da empresa (vai para o alto da barra preta);
   - a cor de destaque: 8 prontas (o verde-limão é o padrão) ou qualquer outra no seletor de cor;
   - o tema claro / escuro.
   Tudo muda NA HORA e fica guardado neste aparelho (lib/capsulaAlfa.ts).
   ===================================================================== */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { COR_PADRAO, CORES_PRONTAS, lerCor, reduzirFoto, salvarCor, salvarLogo } from '../lib/capsulaAlfa';
import { IcCamera, useLogoEmpresa } from './BarraCapsula';
import { criarRaizPortalV2 } from '../components/portal';
import { ZOOMS, lerZoom, salvarZoom } from '../lib/zoomSistema';

export function PainelAparencia({ aberto, aoFechar, tema, aoTema }: {
  aberto: boolean; aoFechar: () => void; tema: 'dark' | 'light'; aoTema: (t: 'dark' | 'light') => void;
}) {
  const logo = useLogoEmpresa();
  const [cor, setCor] = useState(lerCor);
  const [erro, setErro] = useState('');
  const [zoom, setZoom] = useState(lerZoom);
  const arquivo = useRef<HTMLInputElement>(null);
  const caixa = useRef<HTMLDivElement>(null);

  // raiz de portal do v2 (regra 10: o portal monta com a classe v2)
  const [raiz, setRaiz] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!aberto) return;
    const el = criarRaizPortalV2(document) as HTMLDivElement;
    setRaiz(el);
    return () => { el.remove(); setRaiz(null); };
  }, [aberto]);
  useEffect(() => { if (aberto) { setCor(lerCor()); setErro(''); } }, [aberto]);
  useEffect(() => { if (aberto && raiz) window.setTimeout(() => caixa.current?.focus(), 0); }, [aberto, raiz]);
  useEffect(() => {
    if (!aberto) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); aoFechar(); } };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [aberto, aoFechar]);
  if (!aberto || !raiz) return null;

  const trocarCor = (hex: string) => { const h = hex.toUpperCase(); setCor(h); salvarCor(h); };
  const escolherFoto = async (f: File | undefined) => {
    if (!f) return;
    try { setErro(''); salvarLogo(await reduzirFoto(f)); } catch (e) { setErro(e instanceof Error ? e.message : 'Não deu para usar essa imagem.'); }
    if (arquivo.current) arquivo.current.value = '';
  };
  const pronta = CORES_PRONTAS.some((c) => c.hex === cor);

  return createPortal(
    <div className="apr-veu" onMouseDown={(e) => { if (e.target === e.currentTarget) aoFechar(); }}>
      <div ref={caixa} tabIndex={-1} className="apr-caixa" role="dialog" aria-modal="true" aria-labelledby="apr-tit">
        <div className="apr-cab">
          <div>
            <span className="apr-rot"><i aria-hidden />Aparência</span>
            <h2 id="apr-tit">Cores e logo</h2>
            <p>Muda na hora, em todas as telas. Fica guardado neste aparelho.</p>
          </div>
          <button type="button" className="apr-x" onClick={aoFechar} aria-label="Fechar">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>

        <section className="apr-sec">
          <h3>Logo da empresa</h3>
          <div className="apr-logo">
            <span className="apr-logo-q">{logo ? <img src={logo} alt="Logo atual" /> : <IcCamera />}</span>
            <div className="apr-logo-tx">
              <b>{logo ? 'Esta é a logo que aparece no alto da barra' : 'Nenhuma logo ainda'}</b>
              <span>PNG com fundo transparente fica melhor. Quadrada ou redonda.</span>
              <div className="apr-logo-bts">
                <button type="button" className="apr-bt pri" onClick={() => arquivo.current?.click()}>{logo ? 'Trocar a foto' : 'Inserir foto'}</button>
                {logo && <button type="button" className="apr-bt" onClick={() => salvarLogo(null)}>Tirar a logo</button>}
              </div>
              {erro && <span className="apr-erro" role="alert">{erro}</span>}
            </div>
            <input ref={arquivo} type="file" accept="image/*" hidden onChange={(e) => void escolherFoto(e.target.files?.[0])} />
          </div>
        </section>

        <section className="apr-sec">
          <h3>Cor de destaque</h3>
          <div className="apr-cores" role="radiogroup" aria-label="Cor de destaque">
            {CORES_PRONTAS.map((c) => (
              <button key={c.hex} type="button" role="radio" aria-checked={cor === c.hex} className="apr-cor" onClick={() => trocarCor(c.hex)} title={c.nome}>
                <span className="apr-bola" style={{ background: c.hex }} aria-hidden />
                <span className="apr-cor-nome">{c.hex === COR_PADRAO ? `${c.nome} (padrão)` : c.nome}</span>
              </button>
            ))}
            <label className={pronta ? 'apr-cor' : 'apr-cor on'} title="Escolher outra cor">
              <span className="apr-bola apr-arco" style={pronta ? undefined : { background: cor }} aria-hidden />
              <span className="apr-cor-nome">{pronta ? 'Outra cor' : `Outra · ${cor}`}</span>
              <input type="color" value={cor.toLowerCase()} onChange={(e) => trocarCor(e.target.value)} aria-label="Escolher outra cor" />
            </label>
          </div>
          <div className="apr-amostra" aria-hidden>
            <span className="apr-am-bt">Botão principal</span>
            <span className="apr-am-pil"><i />Etiqueta</span>
            <span className="apr-am-barras"><i style={{ height: '40%' }} /><i style={{ height: '70%' }} /><i style={{ height: '55%' }} /><i style={{ height: '90%' }} /></span>
          </div>
        </section>

        <section className="apr-sec">
          <h3>Tema</h3>
          <div className="apr-tema" role="radiogroup" aria-label="Tema">
            <button type="button" role="radio" aria-checked={tema === 'light'} onClick={() => aoTema('light')}>Claro</button>
            <button type="button" role="radio" aria-checked={tema === 'dark'} onClick={() => aoTema('dark')}>Escuro</button>
          </div>
        </section>

        <section className="apr-sec">
          <h3>Tamanho da tela</h3>
          <div className="apr-tema" role="radiogroup" aria-label="Tamanho da tela">
            {ZOOMS.map((z) => (
              <button key={z.valor} type="button" role="radio" aria-checked={zoom === z.valor} onClick={() => { setZoom(z.valor); salvarZoom(z.valor); }}>{z.rotulo}</button>
            ))}
          </div>
        </section>

        <div className="apr-pe">
          <button type="button" className="apr-bt" onClick={() => trocarCor(COR_PADRAO)} disabled={cor === COR_PADRAO}>Voltar à cor padrão</button>
          <button type="button" className="apr-bt pri" onClick={aoFechar}>Pronto</button>
        </div>
      </div>
    </div>,
    raiz,
  );
}
