/* A ÁREA DA ALLANA DENTRO DO ATENVO (dono 18/12: "quero que tenha um local da Allana dentro do Atenvo, que nem tá na
   Reviza… isso é muito importante"). Cópia da área da Reviza (reviza-sist/wt-formato/src/v2/pages/AreaAllana.tsx):
   a barra, a logo e as cores são do Atenvo; a "Visão geral" é o painel do Atenvo (PainelAllana); as outras telas são as
   de verdade da Allana, num quadro que fica montado enquanto a pessoa está na área (trocar de menu não recarrega nada).
   O quadro só abre na primeira tela dela (quem só olha a Visão geral não gasta uma entrada). Em cima, sempre à mão:
   o saldo e o botão de recarregar. A conversa com o quadro só aceita o endereço da Allana.
   Revisão 18/12: o supervisor também entra, mas só nas telas do Atenvo (Visão geral, Pessoas, Saldo, Previsão): as
   telas dela (quadro) e a recarga são do administrador. A situação no topo separa "não consegui conferir" (cinza) de
   "sem conta" e "sem saldo" (vermelho), avisa em amarelo quando o saldo não cobre o dia e segue o saldo mostrado. */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AllanaCarregando } from '../components/MascoteAllana';
import { lerCor } from '../lib/capsulaAlfa';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { useOrg } from '@/context/OrgContext';
import { prever, useGastosAllana } from '@/data/allanaCustos';
import { enderecoDaTela, enderecoLaFora, telaDoEndereco, URL_ALLANA } from '../lib/areaAllana';
import { codigoDeEntrada, useContaArea } from '../data/allanaArea';
import './allana-ui.css';
import './area-allana.css';

const PainelAllana = lazy(() => import('./PainelAllana'));
const SaldoAllana = lazy(() => import('./SaldoAllana'));
const PrevisaoAllana = lazy(() => import('./PrevisaoAllana'));
const PessoasAllana = lazy(() => import('./PessoasAllana'));
const DisparosAllana = lazy(() => import('./DisparosAllana'));
const ORIGEM = new URL(URL_ALLANA).origin;
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function AreaAllana() {
  const loc = useLocation();
  const nav = useNavigate();
  const quadro = useRef<HTMLIFrameElement>(null);
  const [aberta, setAberta] = useState(false);
  const [demorou, setDemorou] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [saldoQuadro, setSaldoQuadro] = useState<number | null>(null);
  const qc = useQueryClient();
  const admin = useOrg().currentOrg?.role !== 'gestor';   // a rota já barra o atendente
  const conta = useContaArea();
  const gastos = useGastosAllana();
  const saldo = saldoQuadro ?? conta.data?.saldo ?? gastos.data?.saldo ?? null;
  const tela = telaDoEndereco(loc.pathname);
  // a Visão geral (e endereço que não é tela dela) é do Atenvo: o quadro fica escondido, montado se já abriu
  const naPropria = !tela?.rota;
  const [montar, setMontar] = useState(!naPropria && admin);
  useEffect(() => { if (!naPropria && admin) setMontar(true); }, [naPropria, admin]);
  const aqui = useRef(loc.pathname);      // o endereço no Atenvo
  aqui.current = loc.pathname;
  const veioDoQuadro = useRef('');        // a troca que partiu do quadro (não é mandada de volta)
  // o quadro só muda o endereço depois que a tela pedida abriu (senão a abertura levaria sempre para a Visão geral)
  const aceitaRota = useRef(false);
  const recarregar = useRef(false);

  const quem = useRef('');
  quem.current = useAuth().user?.name ?? '';

  const mandar = useCallback((tipo: string, dados: Record<string, unknown> = {}) => {
    quadro.current?.contentWindow?.postMessage({ allana: 1, tipo, ...dados }, ORIGEM);
  }, []);
  const mandarAparencia = useCallback(() => {
    mandar('aparencia', { cor: lerCor(), tema: document.documentElement.getAttribute('data-tema') === 'dark' ? 'dark' : 'light', quem: quem.current });
  }, [mandar]);

  useEffect(() => {
    const ouvir = (e: MessageEvent) => {
      if (e.origin !== ORIGEM || e.source !== quadro.current?.contentWindow) return;
      const m = e.data as { allana?: number; tipo?: string; rota?: string; saldo?: number } | null;
      if (!m || m.allana !== 1) return;
      if (m.tipo === 'pronta') mandarAparencia();
      else if (m.tipo === 'entrar') codigoDeEntrada().then((codigo) => mandar('codigo', { codigo }), () => { setAberta(true); mandar('sem-entrada'); });
      else if (m.tipo === 'aberta') {
        setAberta(true);
        mandarAparencia();
        if (recarregar.current) { recarregar.current = false; window.setTimeout(() => mandar('recarregar'), 300); }
      } else if (m.tipo === 'saldo') {
        const n = Number(m.saldo);
        // o quadro mandou o saldo (ex.: logo depois da recarga): a situação do topo confere de novo na hora
        if (Number.isFinite(n)) { setSaldoQuadro(n); void qc.invalidateQueries({ queryKey: ['allana-area-conta'] }); }
      }
      else if (m.tipo === 'fora') { const d = enderecoLaFora(String(m.rota)); if (d) nav(d); }
      else if (m.tipo === 'rota') {
        const d = enderecoDaTela(String(m.rota ?? '/'));
        // na Visão geral (do Atenvo) o quadro escondido não leva a pessoa embora
        if (d && d !== aqui.current && !!telaDoEndereco(aqui.current)?.rota && aceitaRota.current) { veioDoQuadro.current = d; nav(d, { replace: true }); }
      }
    };
    window.addEventListener('message', ouvir);
    return () => window.removeEventListener('message', ouvir);
  }, [mandar, mandarAparencia, nav, qc]);

  useEffect(() => { if (!aberta) { aceitaRota.current = false; return; } const t = window.setTimeout(() => { aceitaRota.current = true; }, 600); return () => window.clearTimeout(t); }, [aberta]);

  // clicou num menu do Atenvo → o quadro vai para a tela (clicar de novo no mesmo menu volta do detalhe para a lista)
  useEffect(() => {
    if (!aberta || !tela?.rota) return;
    if (veioDoQuadro.current === loc.pathname) { veioDoQuadro.current = ''; return; }
    mandar('rota', { rota: tela.rota });
  }, [loc.key, aberta]); // eslint-disable-line react-hooks/exhaustive-deps

  // mudou a cor ou o tema no Atenvo → muda aqui na hora
  useEffect(() => {
    window.addEventListener('reviza-aparencia', mandarAparencia);
    const ob = new MutationObserver(mandarAparencia);
    ob.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
    return () => { window.removeEventListener('reviza-aparencia', mandarAparencia); ob.disconnect(); };
  }, [mandarAparencia]);

  useEffect(() => {
    if (aberta || !montar) { setDemorou(false); return; }
    const t = window.setTimeout(() => setDemorou(true), 20_000);
    return () => window.clearTimeout(t);
  }, [aberta, montar, tentativa]);

  const irRecarregar = () => {
    if (aberta) { if (loc.pathname !== '/allana/recarga') nav('/allana/recarga'); window.setTimeout(() => mandar('recarregar'), 80); } else { recarregar.current = true; nav('/allana/recarga'); }
  };
  // a situação segue o saldo MOSTRADO (o do quadro chega antes da conferência de 60 s)
  const semSaldo = saldo != null ? saldo <= 0 : conta.data?.estado === 'sem-saldo';
  // o saldo não cobre o resto de hoje no ritmo real (a mesma conta da Previsão)
  const acabaHoje = !semSaldo && saldo != null && !!gastos.data && (() => { const p = prever(gastos.data, saldo); return !p.semBase && p.acabaEm?.emDias === 0; })();
  const situacao: { tom: string; txt: string } =
    conta.isPending && saldo == null ? { tom: 'mudo', txt: 'Conferindo a Allana…' }
      : semSaldo ? { tom: 'err', txt: 'Saldo acabou · ela parou de atender' }
        : conta.isError && !conta.data ? { tom: 'mudo', txt: 'Não consegui conferir a Allana agora' }
          : conta.data?.estado === 'sem-conta' ? { tom: 'err', txt: 'A CAF ainda não tem conta na Allana' }
            : acabaHoje ? { tom: 'aviso', txt: 'Saldo acaba hoje · recarregue' }
              : { tom: 'ok', txt: 'Allana · atendendo agora' };

  return (
    <div className="aal">
      <div className="aal-faixa">
        <span className="al-sobrelinha al-status" data-tom={situacao.tom} role="status" aria-live="polite">
          <i aria-hidden />{situacao.txt}
        </span>
        <div className="aal-saldo" data-zero={semSaldo || undefined}>
          <span>Saldo</span><b className="al-num">{saldo == null ? '—' : brl(saldo)}</b>
          {admin && <button type="button" className="al-btn al-pri" onClick={irRecarregar}>Recarregar</button>}
        </div>
      </div>
      {!admin && !naPropria && (
        <div className="aal-propria"><div className="al-pagina"><div className="al-aviso"><span>Esta tela da Allana é só do administrador. Aqui você vê a Visão geral, as Pessoas, os Disparos, o Saldo e a Previsão.</span></div></div></div>
      )}
      {naPropria && (
        <div className="aal-propria">
          <Suspense fallback={<div className="aal-abrindo" role="status"><div><AllanaCarregando /><span>Carregando…</span></div></div>}>
            {tela?.slug === 'allana/saldo' ? <SaldoAllana saldoAgora={saldo} aoRecarregar={admin ? irRecarregar : undefined} /> : tela?.slug === 'allana/previsao' ? <PrevisaoAllana saldoAgora={saldo} /> : tela?.slug === 'allana/pessoas' ? <PessoasAllana /> : tela?.slug === 'allana/disparo' ? <DisparosAllana /> : <PainelAllana />}
          </Suspense>
        </div>
      )}
      {montar && (
        <div className="aal-miolo" hidden={naPropria}>
          {!aberta && (
            <div className="aal-abrindo" role="status" aria-live="polite">
              {demorou
                ? <div><b>A Allana não abriu</b><span>Confira a internet e tente de novo.</span><button type="button" className="al-btn al-pri" onClick={() => { setDemorou(false); setTentativa((t) => t + 1); }}>Tentar de novo</button></div>
                : <div><AllanaCarregando /><span>Abrindo a Allana…</span></div>}
            </div>
          )}
          <iframe key={tentativa} ref={quadro} title="Allana" src={`${URL_ALLANA}/?dentro=atenvo`} allow="microphone; clipboard-write" data-aberta={aberta || undefined} />
        </div>
      )}
    </div>
  );
}
