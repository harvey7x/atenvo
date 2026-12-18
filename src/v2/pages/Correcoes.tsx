/* CORREÇÕES (dono 17/12: "a pessoa vai escrever o que está acontecendo… vai ficar registrado e aí o Claude vai pegar e vai corrigir").
   À esquerda, o registro (onde foi, o que aconteceu — dá para falar em vez de digitar —, o cliente e os prints, que dá para colar);
   à direita, o que já foi registrado. Dono 18/12: "não precisa ter isso, só dizer que foi resolvida" → sem texto de resposta,
   só o selo Resolvida e quando. Dados e regras: @/data/correcoes. */
import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useBuscaContatos } from '@/data/contatos';
import { diaSP, horaSP, somaDias } from '@/data/agenda';
import { foneBR } from '@/data/ligacoes';
import {
  CORRECOES_REAL, filtrar, resolvida, MAX_PRINTS, MIN_TEXTO, recusaDoPrint, ROTULO_STATUS, ROTULO_TIPO, useApagarCorrecao, useCorrecoes, usePrints, useRegistrarCorrecao,
  type Correcao, type Filtro, type TipoCorrecao,
} from '@/data/correcoes';
import { BadgeStatus, BotaoMini, BotaoPrimario, BotaoSec, CardVidro, ConfirmDialogV2, EstadoErro, EstadoVazio, Segmentado, Skeleton, type TomStatus } from '../components';
import './presenciais.css';
import { Ditado } from './correcoes/Ditado';
import { aoChegarPrint, guardarRascunho, lerRascunho, limparRascunho, pegarPrints } from '@/data/correcoesRascunho';
import './correcoes.css';

const TOM: Record<Correcao['status'], TomStatus> = { aberta: 'atencao', corrigindo: 'neutro', corrigida: 'ok', sem_erro: 'ok' };
const EXEMPLO: Record<TipoCorrecao, string> = {
  ia: 'Ex.: a cliente disse que só pode depois das 15h e a Allana marcou a ligação para as 10h.',
  sistema: 'Ex.: cliquei em Ligação realizada e o aviso continuou na tela.',
};
/** "hoje às 13:40" · "ontem às 09:10" · "14/12 às 17:05" */
function quando(iso: string): string {
  const d = diaSP(iso), hoje = diaSP(new Date());
  return `${d === hoje ? 'hoje' : d === somaDias(hoje, -1) ? 'ontem' : `${d.slice(8)}/${d.slice(5, 7)}`} às ${horaSP(iso)}`;
}

export default function Correcoes() {
  const q = useCorrecoes();
  const [params] = useSearchParams();
  const pedido = params.get('id');
  const [filtro, setFiltro] = useState<Filtro>('abertas');
  const itens = useMemo(() => q.data?.itens ?? [], [q.data]);
  // o aviso do sino traz o registro: abre na lista em que ele está
  const achado = pedido ? itens.find((c) => c.id === pedido) : undefined;
  const statusDoPedido = achado?.status;
  useEffect(() => { if (statusDoPedido) setFiltro(statusDoPedido === 'corrigida' || statusDoPedido === 'sem_erro' ? 'resolvidas' : 'abertas'); }, [pedido, statusDoPedido]);
  const lista = filtrar(itens, filtro), n = (f: Filtro) => filtrar(itens, f).length;

  return (
    <div className="cor" data-correcoes>
      <header className="pr-cab sobe">
        <div>
          <h2>Correções</h2>
          <p>Algo deu errado no sistema ou a Allana respondeu errado? Registre aqui para ser corrigido.</p>
        </div>
      </header>
      <div className="cor-grade">
        <Formulario aoRegistrar={() => setFiltro('abertas')} />
        <CardVidro className="cor-lista">
          <div className="cor-lista-cab">
            <h3>{q.data?.eh_admin ? 'Registros da equipe' : 'Seus registros'}</h3>
            <Segmentado<Filtro> rotulo="Mostrar" valor={filtro} aoMudar={setFiltro}
              opcoes={[{ valor: 'abertas', rotulo: `Abertas${q.data ? ` ${n('abertas')}` : ''}` }, { valor: 'resolvidas', rotulo: `Resolvidas${q.data ? ` ${n('resolvidas')}` : ''}` }]} />
          </div>
          {q.isError && !q.data ? <EstadoErro titulo="Não foi possível carregar os registros" descricao="Houve uma falha na consulta. Tente de novo." aoTentarDeNovo={() => void q.refetch()} />
            : !q.data ? <div className="cor-espera"><Skeleton style={{ height: 84 }} /><Skeleton style={{ height: 84 }} /></div>
            : lista.length === 0 ? <EstadoVazio titulo={filtro === 'abertas' ? 'Nenhum erro em aberto' : 'Nada resolvido ainda'} descricao={filtro === 'abertas' ? 'O que for registrado aparece aqui até ser corrigido.' : 'Quando um erro for corrigido, a resposta aparece aqui.'} />
            : <ol>{lista.map((c) => <Registro key={c.id} c={c} admin={!!q.data.eh_admin} aceso={c.id === pedido} />)}</ol>}
        </CardVidro>
      </div>
    </div>
  );
}

function Formulario({ aoRegistrar }: { aoRegistrar: () => void }) {
  // o que já foi escrito fica guardado enquanto a pessoa vai tirar o print de outra tela (câmera do topo)
  const [tipo, setTipo] = useState<TipoCorrecao>(() => lerRascunho().tipo);
  const [texto, setTexto] = useState(() => lerRascunho().texto);
  const [cliente, setCliente] = useState<{ id: string; nome: string } | null>(() => lerRascunho().cliente);
  const [prints, setPrints] = useState<{ f: File; url: string }[]>(() => lerRascunho().prints.map((f) => { const url = URL.createObjectURL(f); return { f, url }; }));
  useEffect(() => { guardarRascunho({ tipo, texto, cliente, prints: prints.map((p) => p.f) }); }, [tipo, texto, cliente, prints]);
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);
  const registrar = useRegistrarCorrecao();
  const urls = useRef<string[]>([]);
  // solta as imagens só quando a tela sai de verdade (no modo de desenvolvimento o React desmonta e monta de novo na hora)
  const viva = useRef(false);
  useEffect(() => { urls.current.push(...prints.map((p) => p.url)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { viva.current = true; return () => { viva.current = false; const u = [...urls.current]; window.setTimeout(() => { if (!viva.current) u.forEach((x) => URL.revokeObjectURL(x)); }, 1000); }; }, []);
  const [chegou, setChegou] = useState(0);

  const juntar = (fs: File[]) => {
    setErro(null); setFeito(false);
    const novos = [...prints];
    for (const f of fs) {
      const r = recusaDoPrint(f, novos.length);
      if (r) { setErro(r); break; }
      const url = URL.createObjectURL(f); urls.current.push(url); novos.push({ f, url });
    }
    setPrints(novos);
  };
  // prints da câmera do topo: os que ela deixou antes de abrir esta aba e os que chegarem com ela aberta
  useEffect(() => aoChegarPrint(() => setChegou((n) => n + 1)), []);
  useEffect(() => { const fs = pegarPrints(); if (fs.length) juntar(fs); }, [chegou]); // eslint-disable-line react-hooks/exhaustive-deps
  const colar = (e: ClipboardEvent) => {
    const fs = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    if (fs.length) { e.preventDefault(); juntar(fs); }
  };
  const enviar = () => {
    if (registrar.isPending) return;
    if (texto.trim().length < MIN_TEXTO) { setErro('Conte um pouco mais do que aconteceu.'); return; }
    setErro(null); setFeito(false);
    registrar.mutate({ tipo, texto, cliente, prints: prints.map((p) => p.f) }, {
      onSuccess: () => { limparRascunho(); setTexto(''); setCliente(null); setPrints([]); setFeito(true); aoRegistrar(); },
      onError: (e) => setErro(e.message),
    });
  };
  return (
    <CardVidro className="cor-form" onPaste={colar}>
      <div className="campo">
        <span className="cor-rot">Onde foi o erro</span>
        <Segmentado<TipoCorrecao> rotulo="Onde foi o erro" valor={tipo} aoMudar={setTipo} opcoes={[{ valor: 'ia', rotulo: 'Na Allana' }, { valor: 'sistema', rotulo: 'No sistema' }]} />
      </div>
      <div className="campo">
        <label htmlFor="cor-texto">O que aconteceu</label>
        <div className="cor-escrita">
          <textarea id="cor-texto" className="inp" rows={6} maxLength={3000} value={texto} placeholder={EXEMPLO[tipo]} onChange={(e) => { setTexto(e.target.value); setFeito(false); if (erro) setErro(null); }} />
          <Ditado aoFalar={(f) => { setTexto((v) => `${v.trimEnd()}${v.trim() ? ' ' : ''}${f}`.slice(0, 3000)); setFeito(false); setErro(null); }} />
        </div>
      </div>
      {cliente ? (
        <div className="campo"><span className="cor-rot">Cliente</span>
          <div className="cor-cli"><b>{cliente.nome}</b><BotaoMini onClick={() => setCliente(null)}>Trocar</BotaoMini></div></div>
      ) : <BuscaCliente aoEscolher={setCliente} />}
      <div className="campo">
        <span className="cor-rot">Print <small>opcional</small></span>
        <div className="cor-prints">
          {prints.map((p, i) => (
            <span key={p.url} className="cor-print"><img src={p.url} alt={`Print ${i + 1}`} />
              <button type="button" aria-label={`Tirar o print ${i + 1}`} onClick={() => setPrints(prints.filter((x) => x !== p))}>
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button></span>
          ))}
          {prints.length < MAX_PRINTS && <BotaoSec mini onClick={() => arquivo.current?.click()}>＋ Escolher imagem</BotaoSec>}
          <small className="cor-dica">{prints.length ? 'Para mostrar outra tela, vá até ela e clique na câmera lá em cima.' : 'Ou vá até a tela do erro e clique na câmera lá em cima: o print chega aqui sozinho.'}</small>
          <input ref={arquivo} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => { juntar([...(e.target.files ?? [])]); e.target.value = ''; }} />
        </div>
      </div>
      {erro && <p className="cor-erro" role="alert">{erro}</p>}
      <div className="cor-pe">
        {feito && <span className="cor-feito" role="status">Registrado. Quando for corrigido, você recebe o aviso no sino.</span>}
        <BotaoPrimario onClick={enviar} disabled={registrar.isPending}>{registrar.isPending ? 'Registrando…' : 'Registrar erro'}</BotaoPrimario>
      </div>
    </CardVidro>
  );
}

function BuscaCliente({ aoEscolher }: { aoEscolher: (c: { id: string; nome: string }) => void }) {
  const [t, setT] = useState('');
  const q = useBuscaContatos(CORRECOES_REAL ? t : '');
  const achados = !CORRECOES_REAL ? (t.trim().length > 1 ? [{ id: 'demo', nome: t.trim(), tel: '5551990000000' }] : [])
    : t.trim().length > 1 ? (q.data ?? []).slice(0, 6).map((c) => ({ id: c.id, nome: c.nome || c.tel || 'Cliente', tel: c.tel || null })) : [];
  return (
    <div className="campo">
      <label htmlFor="cor-cliente">Cliente <small>se foi com algum</small></label>
      <input id="cor-cliente" className="inp" value={t} autoComplete="off" placeholder="Nome ou telefone" onChange={(e) => setT(e.target.value)} />
      {achados.length > 0 && <ul className="cor-achados">{achados.map((c) => (
        <li key={c.id}><button type="button" onClick={() => aoEscolher(c)}><b>{c.nome}</b>{c.tel && <span className="num">{foneBR(c.tel)}</span>}</button></li>
      ))}</ul>}
      {CORRECOES_REAL && t.trim().length > 1 && q.isSuccess && achados.length === 0 && <small>Nenhum cliente encontrado.</small>}
    </div>
  );
}

function Registro({ c, admin, aceso }: { c: Correcao; admin: boolean; aceso: boolean }) {
  const nav = useNavigate();
  const apagar = useApagarCorrecao();
  const prints = usePrints(c);
  const [confirma, setConfirma] = useState(false);
  const li = useRef<HTMLLIElement>(null);
  useEffect(() => { if (aceso) li.current?.scrollIntoView({ block: 'center' }); }, [aceso]);
  return (
    <li ref={li} className="cor-item" data-aceso={aceso ? '' : undefined}>
      <div className="cor-item-cab">
        <BadgeStatus tom={TOM[c.status]}>{ROTULO_STATUS[c.status]}</BadgeStatus>
        <span className="cor-meta">{[ROTULO_TIPO[c.tipo], admin ? c.autor : null, quando(c.criado_em)].filter(Boolean).join(' · ')}{c.respondida_em && resolvida(c) && <> · resolvida {quando(c.respondida_em)}</>}</span>
      </div>
      <p className="cor-texto">{c.texto}</p>
      {c.prints.length > 0 && (
        <div className="cor-prints">
          {(prints.data ?? []).map((u, i) => <a key={u} className="cor-print" href={u} target="_blank" rel="noreferrer" title="Abrir o print"><img src={u} alt={`Print ${i + 1}`} loading="lazy" /></a>)}
          {prints.isError && <small className="cor-dica">Não deu para abrir o print agora.</small>}
        </div>
      )}
      {(c.cliente || (c.meu && c.status === 'aberta')) && (
        <div className="cor-item-pe">
          {c.cliente && (c.conversa_id
            ? <button type="button" className="cor-lnk" onClick={() => nav(`/whatsapp?conversa=${encodeURIComponent(c.conversa_id!)}`)}>Abrir a conversa de {c.cliente}</button>
            : <span className="cor-meta">Cliente: {c.cliente}</span>)}
          {c.meu && c.status === 'aberta' && <button type="button" className="cor-lnk" onClick={() => setConfirma(true)}>Apagar</button>}
        </div>
      )}
      {apagar.isError && <p className="cor-erro" role="alert">{apagar.error.message}</p>}
      <ConfirmDialogV2 aberto={confirma} titulo="Apagar este registro?" mensagem="Ele sai da lista e não será corrigido." rotuloConfirmar="Apagar" destrutivo carregando={apagar.isPending}
        aoConfirmar={() => apagar.mutate(c, { onSettled: () => setConfirma(false) })} aoCancelar={() => setConfirma(false)} />
    </li>
  );
}
