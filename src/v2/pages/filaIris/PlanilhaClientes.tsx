/* ============================================================================
   Fila da Iris — a aba PLANILHA DE CLIENTES (dono 28/11). Uma linha por cliente que a Iris passou; a equipe preenche o
   horário agendado, mensagem ou ligação, a situação (a cor) e a observação. Tudo salva na hora: a tela muda antes e o
   banco confirma; deu erro, volta como estava e avisa. A lista relê sozinha a cada minuto e ao voltar para a aba, sem
   passar por cima do que está sendo escrito: sair de um campo sem mudar nada nunca regrava o valor velho, e a linha em
   edição não muda de lugar. Títulos e conteúdo centralizados; só o Cliente à esquerda (regra do dono).
   Dono 02/12: UMA lista só ("não seja mais dividido em tópicos"): Do dia, Para resolver e Remarketing juntos, cada linha
   com a marca da parte, a hora mais recente primeiro (a última mensagem do cliente ou a entrada na planilha) e a coluna
   "Última mensagem". Centenas por atendente (~2.700 com todas): a tabela desenha de 150 em 150 (mais ao rolar ou no
   "Mostrar mais"), "Buscar cliente" filtra a lista (atalho: /) e o "Ver na planilha" dos avisos acende a linha do cliente.
   ============================================================================ */
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { BotaoSec } from '../../components/Botao';
import { IcBaixo, IcBusca, IcConversa, IcPredio, IcSeta, IcTelefone, IcVoltar, IcX } from './icones';
import {
  AVISO_HORARIO, CONTATOS, MAX_OBSERVACAO, ROTULO_CATEGORIA, ROTULO_SECAO, SECOES, SITUACOES, avisoDeLeitura, buscaDoPedido,
  comCampo, contagem, contarPartes, decidirAoSair, decidirHorario, decidirTexto, diaHora, diaPorExtenso, dicaDaIris, foneDaPlanilha, limitesDoHorario, mesclarLinhas,
  mudouDesdeOErro, nomeParaAviso, rotuloDaPassagem, opcoesDeAtendente, ordemEstavel, ordenarLinhas, passaBusca, resumoPlanilha, rotuloDia,
  textoJanela, textoLigacao, textoVisita, textoParaResolver, vazioDaPlanilha, valorDatetimeLocal,
  ROTULO_FASE, type CampoPlanilha, type ContatoTipo, type FaltaHorario, type FontePlanilha, type InfoDia, type LinhaPlanilha, type Situacao,
} from './planilha';
import './planilha.css';

/** o que a célula mostra depois de mexer: salvando, salvo (some sozinho) ou o erro (fica até mexer de novo) */
type EstadoCelula = 'salvando' | 'salvo' | { erro: string };
type EstadosDaLinha = Partial<Record<CampoPlanilha, EstadoCelula>>;
/** a célula conta para a aba que tem um rascunho (o cursor nela e o texto diferente do salvo): a virada das 18h espera */
type AoRascunho = (chave: string, sujo: boolean) => void;
type Salvar = (l: LinhaPlanilha, campo: CampoPlanilha, valor: string | null) => void;
const SEM_ESTADOS: EstadosDaLinha = {};
const SEM_LINHAS: LinhaPlanilha[] = [];
const ROTULO_CAMPO: Record<CampoPlanilha, string> = {
  ligar_em: 'o horário', contato_tipo: 'o tipo de contato', situacao: 'a situação', observacao: 'a observação',
};
const TODAS = 'todas';
/** quantas linhas entram de cada vez ("Para resolver" tem centenas por atendente: a tabela desenha aos poucos) */
const PASSO = 150;
/** a linha pedida pelo aviso ("Ver na planilha") fica acesa este tanto */
const DESTAQUE_MS = 2600;
const chaveDe = (id: string, campo: CampoPlanilha) => `${id}|${campo}`;
function semChave<T>(o: Record<string, T>, k: string): Record<string, T> {
  if (!(k in o)) return o;
  const n = { ...o };
  delete n[k];
  return n;
}
/* o navegador que cresce o campo sozinho (CSS field-sizing): nada de medir a altura de cada observação ao abrir a lista */
const CRESCE_SOZINHO = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content');

export interface PropsPlanilha {
  fonte: FontePlanilha;
  /** administrador: recebe a equipe toda e escolhe a atendente */
  admin: boolean;
  /** quem está olhando (usuarios.id; na demonstração, o do "Ver como") */
  euId: string | null;
  /** o aviso da tela (o toast da Fila) */
  avisar?: (t: string) => void;
  /** a demonstração não abre o WhatsApp de verdade: avisa (sem isto, o link para a conversa) */
  abrirConversa?: (l: LinhaPlanilha) => void;
  /** a planilha já lida (o teste renderiza sem esperar a leitura) */
  inicial?: { info: InfoDia; linhas: LinhaPlanilha[] };
  /** o título "Planilha de clientes" ao lado do dia (a página própria já tem o título no cabeçalho: false) */
  titulo?: boolean;
  /** o "Ver na planilha" dos avisos e do WhatsApp (?cliente=<contato>): a planilha de hoje é lida de novo e a linha do
      cliente aparece (pela busca) e acende; sem linha, o aviso diz */
  destacarContato?: string | null;
  /** o pedido foi recebido (a rota tira o ?cliente= da URL) */
  aoDestacar?: () => void;
  /** muda a cada vez que a pessoa chega à página pelo menu ou por um aviso ("Abrir a planilha"), mesmo já estando nela:
      a planilha de hoje é lida de novo */
  releitura?: string;
}

/* ---------------------------------------------------------------- as células */

function EstadoDaCelula({ estado }: { estado?: EstadoCelula }) {
  if (!estado) return null;
  if (typeof estado === 'object') return <span className="pcl-erro" role="alert">{estado.erro}</span>;
  return <span className="pcl-est" data-ok={estado === 'salvo' ? '' : undefined} role="status">{estado === 'salvo' ? 'Salvo' : 'Salvando…'}</span>;
}

/** escolha da lista (a situação com a cor; mensagem ou ligação): salva ao escolher */
function CelulaEscolha<V extends string>({ valor, opcoes, rotulo, cor, estado, aoMudar }: {
  valor: V | null; opcoes: ReadonlyArray<{ slug: V; rotulo: string }>; rotulo: string;
  /** a situação: a pílula pinta com a cor */
  cor?: boolean; estado?: EstadoCelula; aoMudar: (v: V | null) => void;
}) {
  return (
    <div className="pcl-cel">
      <span className="pcl-sel-caixa">
        <select className={cor ? 'pcl-sel pcl-sel-sit' : 'pcl-sel'} value={valor ?? ''} aria-label={rotulo}
          data-situacao={cor && valor ? valor : undefined} aria-invalid={typeof estado === 'object' || undefined}
          onChange={(e) => aoMudar((e.target.value || null) as V | null)}>
          <option value="">—</option>
          {opcoes.map((o) => <option key={o.slug} value={o.slug}>{o.rotulo}</option>)}
        </select>
        <IcBaixo t={11} />
      </span>
      <EstadoDaCelula estado={estado} />
    </div>
  );
}

/** o horário agendado: parado, um botão curto ("Agendar" ou "30/11 14:00") para caber na tabela; ao clicar, abre o campo
    de data e hora por cima da célula. A data completa salva sozinha um instante depois de escolhida, e ao sair do campo
    (ou Enter); o dia sem a hora pede a hora e o ano fora do ano passado ao próximo pede para conferir o ano (o editor
    fica aberto, 28/11); Esc desiste; o x tira o horário */
function CelulaHorario({ valor, nome, chave, estado, aoSalvar, aoRascunho, aoFaltarHora }: {
  valor: string | null; nome: string; chave: string; estado?: EstadoCelula;
  aoSalvar: (iso: string | null) => void; aoRascunho: AoRascunho;
  /** a célula saiu da tela com o dia escolhido e sem a hora: o aviso da tela diz que não foi salvo */
  aoFaltarHora?: () => void;
}) {
  const externo = valorDatetimeLocal(valor);
  const [rascunho, setRascunho] = useState(externo);
  const [focado, setFocado] = useState(false);
  const [editando, setEditando] = useState(false);
  /** saiu do campo com o dia sem a hora (ou com o ano fora do que o horário aceita): o editor continua aberto, com o aviso */
  const [falta, setFalta] = useState<FaltaHorario | null>(null);
  const desistir = useRef(false);
  const campo = useRef<HTMLInputElement>(null);
  const espera = useRef<number | null>(null);
  /** o último valor que este editor viu salvo (abre com o do banco e passa a ser o que ele mesmo gravou): só o que mudou
      desde então é salvo, e uma releitura no meio nunca é atropelada pelo rascunho velho */
  const base = useRef(externo);
  /** o valor de quando o editor abriu (o Esc volta para ele, mesmo depois de um salvar automático) */
  const aoAbrir = useRef(externo);
  /** o mesmo, como o banco guarda: o Esc devolve exatamente ele (até um horário de um ano que o editor já não aceita) */
  const isoAoAbrir = useRef(valor);
  /** o navegador tem a data pela metade (validity.badInput); guardado a cada mudança (ao desmontar, o campo já saiu) */
  const incompleto = useRef(false);
  const ultimo = useRef({ rascunho, externo, aoSalvar, aoRascunho, chave, aoFaltarHora });
  ultimo.current = { rascunho, externo, aoSalvar, aoRascunho, chave, aoFaltarHora };
  const parar = () => { if (espera.current != null) { window.clearTimeout(espera.current); espera.current = null; } };
  /** manda o que está no campo; devolve o que falta (a hora, ou conferir o ano): ao sair, o editor fica aberto pedindo */
  const gravar = (saindo: boolean): FaltaHorario | null => {
    parar();
    const u = ultimo.current;
    const d = decidirHorario({ rascunho: u.rascunho, base: base.current, externo: u.externo, incompleto: incompleto.current, saindo });
    if (d.acao === 'completar') return d.falta;
    if (d.acao === 'adotar') setRascunho(u.externo);
    else if (d.acao === 'salvar') { base.current = u.rascunho; u.aoSalvar(d.iso); }
    return null;
  };
  const gravarRef = useRef(gravar);
  gravarRef.current = gravar;
  /* a célula saiu da tela com uma escolha esperando (a linha mudou de parte, trocou de aba): salva já, em vez de perder;
     com o dia escolhido e sem a hora não há o que salvar — o aviso da tela conta */
  useEffect(() => () => {
    /* decide como ao sair do campo: salva o que estiver completo; o dia sem a hora avisa; o ano fora do que o horário
       aceita não vai (o aviso "Confira o ano." já apareceu no editor) */
    if (espera.current != null || incompleto.current) {
      if (gravarRef.current(true) === 'hora') ultimo.current.aoFaltarHora?.();
    }
    ultimo.current.aoRascunho(ultimo.current.chave, false);
  }, []);
  /* o que veio do banco só entra com o editor fechado (nunca por cima do que está sendo escolhido) */
  useEffect(() => { if (!focado && !editando) setRascunho(externo); }, [externo, focado, editando]);
  /* ao abrir: o foco no campo e, se o navegador deixar, o calendário já aberto */
  useEffect(() => {
    if (!editando) return;
    const el = campo.current;
    if (!el) return;
    el.focus();
    try { (el as HTMLInputElement & { showPicker?: () => void }).showPicker?.(); } catch { /* sem o calendário: digita */ }
  }, [editando]);
  const abrir = () => {
    base.current = externo; aoAbrir.current = externo; isoAoAbrir.current = valor; incompleto.current = false;
    setRascunho(externo); setFalta(null); setEditando(true);
  };
  const fechar = () => { setFalta(null); setEditando(false); };
  const mostra = valor ? diaHora(valor) : '';
  /* o calendário do navegador só oferece do ano passado ao próximo (o que vier fora disso, digitado, pede para conferir) */
  const limites = editando ? limitesDoHorario() : null;
  return (
    <div className="pcl-cel">
      {editando ? (
        <span className="pcl-hora-edit">
          <input ref={campo} type="datetime-local" className="pcl-in" value={rascunho} aria-label={`Horário agendado para ${nome}`}
            min={limites?.min} max={limites?.max}
            data-vazio={rascunho ? undefined : ''} aria-invalid={!!falta || typeof estado === 'object' || undefined}
            onFocus={() => setFocado(true)}
            onBlur={(e) => {
              setFocado(false);
              aoRascunho(chave, false);
              if (desistir.current) {
                desistir.current = false; parar(); incompleto.current = false;
                /* Esc depois de um salvar automático deste mesmo editor: volta ao valor de quando abriu */
                if (base.current !== aoAbrir.current) {
                  aoSalvar(isoAoAbrir.current);
                  base.current = aoAbrir.current;
                  setRascunho(aoAbrir.current);
                } else setRascunho(externo);
                fechar();
                return;
              }
              incompleto.current = e.currentTarget.validity.badInput;
              const f = gravar(true);
              if (f) setFalta(f); else fechar();
            }}
            onChange={(e) => {
              const v = e.target.value;
              incompleto.current = e.target.validity.badInput;
              setRascunho(v);
              if (!incompleto.current) setFalta(null);
              aoRascunho(chave, incompleto.current || (v !== base.current && v !== externo));
              parar();
              espera.current = window.setTimeout(() => gravar(false), 1200);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
              else if (e.key === 'Escape') { e.preventDefault(); desistir.current = true; e.currentTarget.blur(); }
            }} />
          {falta && <span className="pcl-erro pcl-hora-aviso" role="alert">{AVISO_HORARIO[falta]}</span>}
        </span>
      ) : (
        <span className="pcl-hora">
          {/* o erro pinta o contorno pelo data-erro (aria-invalid não vale num botão) */}
          <button type="button" className="pcl-hora-bt" data-vazio={mostra ? undefined : ''}
            data-erro={typeof estado === 'object' ? '' : undefined} onClick={abrir}
            aria-label={mostra ? `Horário agendado para ${nome}: ${mostra}. Mudar o horário` : `Agendar o horário para ${nome}`}>
            {mostra || 'Agendar'}
          </button>
          {externo && (
            <button type="button" className="pcl-limpar" onClick={() => { parar(); aoSalvar(null); }}
              aria-label={`Tirar o horário de ${nome}`} title="Tirar o horário"><IcX t={9} /></button>
          )}
        </span>
      )}
      <EstadoDaCelula estado={estado} />
    </div>
  );
}

/** a observação: salva ao sair do campo e no Enter (Shift+Enter = linha nova); Esc desiste. Só vai o que a pessoa mudou
    desde que entrou no campo; o texto que não salvou fica no campo para tentar de novo (nada do que foi escrito se perde)
    — menos quando outra pessoa mudou a observação depois do erro: aí fica o texto dela e o aviso diz (28/11) */
function CelulaObservacao({ valor, nome, chave, pede, estado, aoSalvar, aoDesistir, aoRascunho, aoMudouNoErro, lerAgora }: {
  valor: string | null; nome: string; chave: string;
  /** tem situação: a observação é obrigatória (o vermelho pede a explicação) */
  pede: boolean; estado?: EstadoCelula;
  aoSalvar: (t: string | null) => void; aoDesistir: () => void; aoRascunho: AoRascunho;
  /** outra pessoa mudou a observação depois do erro: o texto que não salvou não vai (o aviso da tela diz) */
  aoMudouNoErro: () => void;
  /** a observação da última leitura (a célula que sai da tela junto com a releitura não chegou a ver a nova); fora da
      lista = undefined */
  lerAgora: () => string | undefined;
}) {
  const externo = valor ?? '';
  const [texto, setTexto] = useState(externo);
  const [focado, setFocado] = useState(false);
  const desistir = useRef(false);
  const campo = useRef<HTMLTextAreaElement>(null);
  /** o texto quando a pessoa entrou no campo: só o que ela mudou desde então é salvo */
  const base = useRef(externo);
  const comErro = typeof estado === 'object';
  /** o valor de fora quando o salvar deu erro (null = sem erro): tentar de novo só enquanto ele for o mesmo */
  const externoNoErro = useRef<string | null>(null);
  const ultimo = useRef({ texto, externo, comErro, aoSalvar, aoRascunho, aoDesistir, aoMudouNoErro, lerAgora, chave });
  ultimo.current = { texto, externo, comErro, aoSalvar, aoRascunho, aoDesistir, aoMudouNoErro, lerAgora, chave };
  /* o que veio do banco entra só com o campo parado: nunca por cima do que está sendo escrito, nem do que não salvou */
  useEffect(() => { if (!focado && !comErro) setTexto(externo); }, [externo, focado, comErro]);
  /* o salvar deu erro: guarda o valor de fora daquele momento. Se ele muda com o erro na tela (outra pessoa escreveu
     depois), fica o texto novo, o erro sai e o aviso diz; com o cursor no campo, decide ao sair */
  useEffect(() => {
    if (!comErro) { externoNoErro.current = null; return; }
    if (externoNoErro.current == null) { externoNoErro.current = externo; return; }
    if (focado || !mudouDesdeOErro(externo, externoNoErro.current)) return;
    externoNoErro.current = null;
    const meu = ultimo.current.texto;
    setTexto(externo);
    ultimo.current.aoDesistir();
    /* o aviso só quando o texto que ficou é outro (o salvar que "deu erro" pode ter chegado: aí volta o próprio texto) */
    if (externo.trim() !== meu.trim()) ultimo.current.aoMudouNoErro();
  }, [comErro, externo, focado]);
  /* a célula saiu da tela (a linha mudou de parte, trocou de aba, a busca filtrou): salva o texto mudado, em vez de
     perder. Com erro, não tenta de novo sozinha (o aviso do erro já apareceu; o valor de agora pode ser de outra pessoa) */
  useEffect(() => () => {
    const u = ultimo.current;
    u.aoRascunho(u.chave, false);
    const d = decidirAoSair({ texto: u.texto, base: base.current, externo: u.externo, comErro: u.comErro,
      externoNoErro: externoNoErro.current, agora: u.lerAgora() });
    if (u.comErro) u.aoDesistir();
    if (d === 'mudou') u.aoMudouNoErro();
    else if (d === 'salvar') {
      const t = u.texto.trim();
      u.aoSalvar(t ? t.slice(0, MAX_OBSERVACAO) : null);
    }
  }, []);
  /* a altura acompanha o texto (parado, até duas linhas; escrevendo, até 120 px). Com field-sizing o navegador faz sozinho;
     sem ele, mede só quando há texto (vazio = a altura mínima do CSS: nada de medir campo por campo ao abrir a lista) */
  useEffect(() => {
    if (CRESCE_SOZINHO) return;
    const el = campo.current;
    if (!el) return;
    if (!texto) { el.style.height = ''; return; }
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, focado ? 120 : 52)}px`;
  }, [texto, focado]);
  const gravar = () => {
    if (desistir.current) { desistir.current = false; setTexto(externo); aoDesistir(); return; }
    if (decidirTexto({ texto, base: base.current, externo, comErro, externoNoErro: externoNoErro.current }) === 'adotar') {
      if (texto !== externo) setTexto(externo);
      /* com erro: o erro sai; o aviso só quando outra pessoa mudou a observação depois do erro e o texto dela é outro */
      if (comErro) {
        const mudou = mudouDesdeOErro(externo, externoNoErro.current);
        externoNoErro.current = null;
        aoDesistir();
        if (mudou && texto.trim() !== externo.trim()) aoMudouNoErro();
      }
      return;
    }
    const t = texto.trim();
    aoSalvar(t ? t.slice(0, MAX_OBSERVACAO) : null);
  };
  const falta = pede && !texto.trim();
  return (
    <div className="pcl-cel">
      <textarea ref={campo} className="pcl-obs" rows={1} value={texto} maxLength={MAX_OBSERVACAO}
        data-falta={falta ? '' : undefined} aria-invalid={comErro || undefined}
        placeholder={falta ? 'Falta a observação' : 'Escreva a observação'}
        aria-label={`Observações de ${nome}`} title={!focado && texto ? texto : undefined}
        onFocus={() => { base.current = texto; setFocado(true); }}
        onBlur={() => { setFocado(false); aoRascunho(chave, false); gravar(); }}
        onChange={(e) => {
          const v = e.target.value;
          setTexto(v);
          aoRascunho(chave, decidirTexto({ texto: v, base: base.current, externo }) === 'salvar');
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur(); }
          else if (e.key === 'Escape') { e.preventDefault(); desistir.current = true; e.currentTarget.blur(); }
        }} />
      <EstadoDaCelula estado={estado} />
    </div>
  );
}

/** o motivo do card perdido no Kanban (dono 08/12: "Ficou não elegível, fica vermelho e o motivo"): "Não elegível" em
    negrito e o porquê ("Não elegível — Já tem muitos processos"), inteiro — quebra em duas linhas na coluna estreita */
function MotivoDoKanban({ motivo }: { motivo: string }) {
  const [titulo, ...resto] = motivo.split(' — ');
  return (
    <span className="pcl-motivo" title={motivo}>
      {resto.length ? <><b>{titulo}</b>{` — ${resto.join(' — ')}`}</> : <b>{motivo}</b>}
    </span>
  );
}

/** o cliente marcou ligação (dono 17/12: "deixe um ícone aqui, mostrando que o cliente marcou ligação, pro atendente não se
    confundir"): o telefone e a hora; quando quem liga não é o atendente da linha, o nome embaixo */
function LigacaoMarcada({ texto, atrasada, quem, outra, presencial, visita }: { texto: string; atrasada: boolean; quem: string | null; outra: boolean; presencial?: boolean; visita?: string | null }) {
  /* dono 21/12 ("tá muito desorganizado"): sempre a pílula com o dia/hora e, embaixo, o que é — "Presencial" ou "Ligação"
     (ou quem liga, quando não é o atendente da linha): toda linha marcada tem a mesma altura */
  if (presencial) {
    const quando = visita ?? texto.replace(/^Atrasada /, '');
    return (
      <span className="pcl-lig" data-presencial="" title={`Visita marcada no escritório: ${quando}`}>
        <span className="pcl-lig-hora"><IcPredio t={12} /><span className="fi-sr">Visita marcada: </span>{quando}</span>
        <span className="pcl-lig-quem">Presencial</span>
      </span>
    );
  }
  const dica = `O cliente marcou ligação: ${texto}${quem ? `. Quem liga: ${quem}` : ''}`;
  return (
    <span className="pcl-lig" data-atrasada={atrasada ? '' : undefined} title={dica}>
      <span className="pcl-lig-hora"><IcTelefone t={12} /><span className="fi-sr">Ligação marcada: </span>{texto}</span>
      <span className="pcl-lig-quem">{outra && quem ? `${quem} liga` : 'Ligação'}</span>
    </span>
  );
}

/** uma linha da planilha (a cor da situação pinta a linha de leve; a pílula da situação, forte). Só redesenha quando a
    linha, os estados dela ou a coluna Atendente mudam (com ~300 linhas, salvar uma não redesenha as outras) */
const LinhaDaPlanilha = memo(function LinhaDaPlanilha({
  l, todas, destacada, ligacao, ligacaoAtrasada, estados, salvar, esquecerErro, aoRascunho, avisarHora, avisarObservacao, observacaoAgora, abrir, comRota,
}: {
  l: LinhaPlanilha; todas: boolean;
  /** a linha que o aviso pediu ("Ver na planilha"): acende um instante */
  destacada: boolean;
  /** a ligação marcada, já em texto (muda sozinho com a hora: a linha só redesenha quando o texto muda) */
  ligacao: string | null; ligacaoAtrasada: boolean;
  estados: EstadosDaLinha; salvar: Salvar;
  esquecerErro: (chave: string) => void; aoRascunho: AoRascunho;
  /** o horário ficou só com o dia quando a célula saiu da tela */
  avisarHora: (cliente: string) => void;
  /** a observação que não salvou foi mudada por outra pessoa: o texto da pessoa não vai */
  avisarObservacao: (cliente: string) => void;
  /** a observação da linha na última leitura (undefined = fora da lista) */
  observacaoAgora: (id: string) => string | undefined;
  abrir?: (l: LinhaPlanilha) => void; comRota: boolean;
}) {
  const nome = l.cliente;
  const rota = l.conversaId ? `/whatsapp?conversa=${encodeURIComponent(l.conversaId)}` : null;
  /* a dica só quando a Iris passou de fato (quem veio da Fila sem passagem não tem) */
  const passou = dicaDaIris(l);
  /* a hora em que a Iris passou e a categoria ficam embaixo do nome (sem coluna própria: a Observação precisa do espaço) */
  const passouCurto = l.passouEm
    ? `${rotuloDaPassagem(l.fonte, l.secao)} ${diaHora(l.passouEm)}${l.categoria ? ` · ${ROTULO_CATEGORIA[l.categoria]}` : ''}${l.passagens > 1 ? ` · ${l.passagens}x` : ''}`
    : '';
  /* em "Para resolver": "Desde 26/11 · 2 dias úteis", ou "Veio da Fila · Prioridade" para quem veio da Fila antiga */
  const sub = l.secao === 'resolver' ? textoParaResolver(l) : passouCurto;
  const conversa = { 'aria-label': `Abrir a conversa de ${nome}`, title: 'Abrir a conversa no WhatsApp' };
  return (
    <tr data-id={l.id} data-situacao={l.situacao ?? undefined} data-destaque={destacada ? '' : undefined}>
      <td className="pcl-c-cli">
        <span className="pcl-nome" title={nome}>{nome}</span>
        {/* a linha pequena: a marca da parte (dono 02/12: "quando for o cliente do remarket, deixa marcado ali remarket;
            quando for o cliente do dia, deixa marcado do dia"), o texto e, no fim, a marca da senha do INSS (dono 19/11;
            só a presença) — o nome fica inteiro e a coluna não muda de largura */}
        <span className="pcl-sub-linha" title={l.fase && sub ? (passou ? `${sub} — ${passou}` : sub) : undefined}>
          {/* dono 21/12: o telefone embaixo do nome (a coluna própria saiu: a planilha mais compacta) */}
          {foneDaPlanilha(l.telefone) && <span className="pcl-fone">{foneDaPlanilha(l.telefone)}</span>}
          <span className="pcl-parte" data-parte={l.secao}>{ROTULO_SECAO[l.secao]}</span>
          {/* a dica tem sempre a linha inteira (ela corta com …) e, quando a Iris passou, a passagem */}
          {/* (em "Do dia" a linha pequena já é a passagem: a dica longa basta, sem repetir) */}
          {/* dono 21/12: com a fase, o texto da passagem vai só para a dica da marca (cortado em "Pass…" não dizia nada) */}
          {sub && !l.fase && <span className="pcl-sub" title={l.secao !== 'resolver' ? (passou ?? sub) : passou ? `${sub} — ${passou}` : sub}>{sub}</span>}
          {/* dono 09/12: no lugar da "Senha do INSS", a fase em que o cliente está */}
          {l.fase && <span className="pcl-senha pcl-fase" data-fase={l.fase} title="A fase em que o cliente está agora">{ROTULO_FASE[l.fase]}</span>}
        </span>
      </td>
      {todas && <td><span className="pcl-elip" title={l.atendente}>{l.atendente}</span></td>}
      {/* a última mensagem que o cliente mandou (a lista vem na ordem da hora mais recente) e, embaixo, quando ninguém
          mandou nada depois dela, a marca "Cliente esperando" (dono 04/12: "algum indicador quando a pessoa mandou
          mensagem… pra gente não acabar deixando o cliente no vácuo") */}
      <td className="pcl-num">
        {l.clienteEsperando ? (<>
          <b className="pcl-msg-hora">{diaHora(l.ultimaMsgEm)}</b>
          <span className="pcl-esperando" title="O cliente mandou a última mensagem"><i aria-hidden />Cliente esperando</span>
        </>) : diaHora(l.ultimaMsgEm)}
      </td>
      <td>
        {ligacao && <LigacaoMarcada texto={ligacao} atrasada={ligacaoAtrasada} quem={l.ligacaoQuem ?? null} outra={l.ligacaoQuem !== l.atendente} presencial={l.ligacaoTipo === 'presencial'} visita={l.ligacaoTipo === 'presencial' ? textoVisita(l.ligacaoEm) : null} />}
        {/* com a ligação marcada, o "Agendar" vazio sai: dizia o contrário do que aconteceu */}
        {(!ligacao || l.ligarEm) && <CelulaHorario valor={l.ligarEm} nome={nome} chave={chaveDe(l.id, 'ligar_em')} estado={estados.ligar_em}
          aoSalvar={(v) => salvar(l, 'ligar_em', v)} aoRascunho={aoRascunho} aoFaltarHora={() => avisarHora(l.cliente)} />}
      </td>
      <td>
        <CelulaEscolha<ContatoTipo> valor={l.contatoTipo} opcoes={CONTATOS} rotulo={`Mensagem ou ligação para ${nome}`}
          estado={estados.contato_tipo} aoMudar={(v) => salvar(l, 'contato_tipo', v)} />
      </td>
      <td className="pcl-c-sit">
        <CelulaEscolha<Situacao> valor={l.situacao} opcoes={SITUACOES} rotulo={`Situação de ${nome}`} cor
          estado={estados.situacao} aoMudar={(v) => salvar(l, 'situacao', v)} />
      </td>
      <td className="pcl-c-obs">
        {/* o motivo do card perdido no Kanban (dono 08/12: "Ficou não elegível, fica vermelho e o motivo"), em cima da
            observação da equipe — ele já explica o vermelho: a observação não falta */}
        {l.motivo && <MotivoDoKanban motivo={l.motivo} />}
        <CelulaObservacao valor={l.observacao} nome={nome} chave={chaveDe(l.id, 'observacao')} pede={!!l.situacao && !l.motivo}
          estado={estados.observacao} aoSalvar={(v) => salvar(l, 'observacao', v)}
          aoDesistir={() => esquecerErro(chaveDe(l.id, 'observacao'))} aoRascunho={aoRascunho}
          aoMudouNoErro={() => avisarObservacao(l.cliente)} lerAgora={() => observacaoAgora(l.id)} />
      </td>
      <td className="pcl-c-abrir">
        {rota && (abrir
          ? <button type="button" className="pcl-abrir" onClick={() => abrir(l)} {...conversa}><IcConversa t={15} /></button>
          : comRota
            ? <Link className="pcl-abrir" to={rota} {...conversa}><IcConversa t={15} /></Link>
            : <a className="pcl-abrir" href={rota} {...conversa}><IcConversa t={15} /></a>)}
      </td>
    </tr>
  );
});

/* ---------------------------------------------------------------- a aba */

export default function PlanilhaClientes({
  fonte, admin, euId, avisar, abrirConversa, inicial, titulo = true, destacarContato, aoDestacar, releitura,
}: PropsPlanilha) {
  /* fora de um roteador (a prévia em HTML), o link da conversa é um <a> comum */
  const comRota = useInRouterContext();
  /* null = acompanha a planilha aberta agora (às 18h ela vira para o próximo dia útil); um dia = o que a pessoa escolheu */
  const [diaPedido, setDiaPedido] = useState<string | null>(null);
  const [info, setInfo] = useState<InfoDia | null>(inicial?.info ?? null);
  const [dados, setDados] = useState<{ dia: string; linhas: LinhaPlanilha[] } | null>(
    inicial ? { dia: inicial.info.dia, linhas: inicial.linhas } : null,
  );
  const [erro, setErro] = useState<string | null>(null);
  /** a atendente que o administrador escolheu (null = ainda não decidida: a regra decide uma vez, ao ler o dia) */
  const [escolhida, setEscolhida] = useState<string | null>(null);
  /** o que foi mudado e o banco ainda não confirmou (`id|campo` → valor): a tela já mostra */
  const [otimista, setOtimista] = useState<Record<string, string | null>>({});
  const [estados, setEstados] = useState<Record<string, EstadoCelula>>({});
  /** o cursor está na tabela: a ordem das linhas fica parada (a linha em edição não muda de lugar nem some) */
  const [focoNaTabela, setFocoNaTabela] = useState(false);
  /** "Buscar cliente" (nome ou telefone) na parte aberta; a lista segue o que foi digitado sem travar a digitação */
  const [busca, setBusca] = useState('');
  const termo = useDeferredValue(busca).trim();
  /** quantas linhas estão desenhadas (de 150 em 150), para a vista em que foram pedidas */
  const [limiteDe, setLimiteDe] = useState<{ vista: string; n: number }>({ vista: '', n: PASSO });
  /** o contato pedido pelo aviso, esperando uma leitura que COMEÇOU depois do pedido (`depoisDe` = a última leitura que já
      tinha começado); e a linha acesa */
  const [pedido, setPedido] = useState<{ contato: string; depoisDe: number } | null>(null);
  const [destaque, setDestaque] = useState<string | null>(null);
  /** o número da última leitura que entrou na tela (o pedido só é decidido com uma leitura posterior a ele) */
  const [lidaN, setLidaN] = useState(0);

  const seq = useRef(0);
  const lidaEm = useRef(0);
  const tentativa = useRef(0);
  const retentar = useRef<number | null>(null);
  const vivo = useRef(true);
  const rolo = useRef<HTMLDivElement>(null);
  const campoBusca = useRef<HTMLInputElement>(null);
  /** o fim da tabela: chegando perto dele ao rolar, entram mais 150 */
  const sentinela = useRef<HTMLDivElement>(null);
  /** a planilha lida tem mais de 1000 linhas (o administrador com todas): a releitura sozinha fica mais espaçada */
  const grande = useRef(false);
  /** a linha acesa já foi trazida para a vista (uma vez por pedido) */
  const rolouPara = useRef<string | null>(null);
  const aoDestacarRef = useRef(aoDestacar);
  aoDestacarRef.current = aoDestacar;
  /** os salvar em andamento, um por campo (o seguinte espera; vale o último valor pedido) */
  const envios = useRef(new Map<string, { proximo?: { valor: string | null } }>());
  /** os campos de texto com o cursor dentro e o texto mudado (a virada das 18h espera só por eles e pelos salvar) */
  const rascunhos = useRef(new Set<string>());
  /** a virada das 18h ficou esperando uma edição: solta na primeira releitura sem edição */
  const presaNaVirada = useRef(false);
  /** os nomes das atendentes já vistas (a escolhida continua na lista num dia em que não tem ninguém) */
  const nomes = useRef(new Map<string, string>());
  /** as linhas na ordem em que estavam na tela (a ordem parada usa) */
  const mostradas = useRef<{ vista: string; ids: string[] }>({ vista: '', ids: [] });
  /** as linhas de agora (a observação com erro que sai da tela junto com a releitura confere a leitura nova) */
  const linhasAgora = useRef<LinhaPlanilha[]>(SEM_LINHAS);
  const infoRef = useRef(info);
  infoRef.current = info;
  const fonteRef = useRef(fonte);
  fonteRef.current = fonte;
  const avisarRef = useRef(avisar);
  avisarRef.current = avisar;
  const abrirRef = useRef(abrirConversa);
  abrirRef.current = abrirConversa;

  const carregar = useCallback(async (dia: string | null): Promise<void> => {
    const n = ++seq.current;
    lidaEm.current = Date.now();
    try {
      const i = await fonte.info(dia ?? undefined);
      if (n !== seq.current || !vivo.current) return;
      /* editando de verdade: um salvar no caminho, ou o cursor num campo de texto com o texto mudado (lista aberta e erro
         antigo de outra célula não contam) */
      const ocupada = envios.current.size > 0 || rascunhos.current.size > 0;
      /* a virada das 18h esperou uma edição; a edição acabou: a planilha nova abre */
      if (presaNaVirada.current && dia != null && dia !== i.hoje && !ocupada) {
        presaNaVirada.current = false;
        setDiaPedido(null);
        avisarRef.current?.(`Abriu a planilha de ${diaPorExtenso(i.hoje)}.`);
        return;
      }
      const antes = infoRef.current;
      /* a planilha de hoje virou (18h) com a pessoa nela */
      const virou = !!antes && antes.hoje !== i.hoje && antes.dia === antes.hoje;
      if (dia == null && antes && virou && ocupada) {
        /* no meio de uma edição: fica no dia de antes até ela acabar (o botão Hoje leva para a nova) */
        presaNaVirada.current = true;
        setDiaPedido(antes.dia);
        return;
      }
      const linhas = await fonte.listar(i.dia, admin ? null : euId);
      if (n !== seq.current || !vivo.current) return;
      tentativa.current = 0;
      grande.current = linhas.length > 1000;
      for (const l of linhas) nomes.current.set(l.atendenteId, l.atendente);
      setErro(null);
      setInfo(i);
      setDados((d) => ({ dia: i.dia, linhas: d && d.dia === i.dia ? mesclarLinhas(d.linhas, linhas) : linhas }));
      setLidaN(n);
      /* o cursor saiu sem o aviso do navegador (o campo sumiu da tela): a ordem volta a andar */
      if (!rolo.current?.contains(document.activeElement)) setFocoNaTabela(false);
      if (dia == null && virou) avisarRef.current?.(`Abriu a planilha de ${diaPorExtenso(i.dia)}.`);
    } catch (e) {
      if (n !== seq.current || !vivo.current) return;
      setErro(e instanceof Error ? e.message : 'Não deu para carregar a planilha agora.');
      /* queda de rede não para a planilha num aviso: tenta de novo sozinha (5 s, 10 s… até 4 vezes; o minuto continua) */
      tentativa.current += 1;
      if (tentativa.current <= 4 && retentar.current == null) {
        retentar.current = window.setTimeout(() => { retentar.current = null; void carregarRef.current(diaRef.current); },
          Math.min(5000 * tentativa.current, 20_000));
      }
    }
  }, [fonte, admin, euId]);
  const carregarRef = useRef(carregar);
  carregarRef.current = carregar;
  const diaRef = useRef(diaPedido);
  diaRef.current = diaPedido;
  /** a pessoa escolheu o dia (‹ › Hoje): a espera da virada das 18h não vale mais */
  const irPara = (dia: string | null) => { presaNaVirada.current = false; setDiaPedido(dia); };

  /* lê ao abrir, ao trocar o dia e ao trocar quem está olhando */
  useEffect(() => { void carregar(diaPedido); }, [carregar, diaPedido]);
  /* a planilha muda sozinha (a Iris passa clientes, a equipe preenche): relê a cada minuto e ao voltar para a aba — com
     mais de 1000 linhas (o administrador com todas, ~2.700 em "Para resolver"), a cada 3 minutos, para não pesar */
  useEffect(() => {
    vivo.current = true;
    const t = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (grande.current && Date.now() - lidaEm.current < 170_000) return;
      void carregarRef.current(diaRef.current);
    }, 60_000);
    /* ao voltar para a aba: relê se a última leitura já tem 15 s (com mais de 1000 linhas, ~3 min, como o relógio) */
    const voltou = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lidaEm.current > (grande.current ? 170_000 : 15_000)) void carregarRef.current(diaRef.current);
    };
    document.addEventListener('visibilitychange', voltou);
    window.addEventListener('focus', voltou);
    return () => {
      vivo.current = false;
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', voltou);
      window.removeEventListener('focus', voltou);
      if (retentar.current != null) { window.clearTimeout(retentar.current); retentar.current = null; }
    };
  }, []);

  /* ---- salvar: a tela muda na hora; um salvar por campo de cada vez (o último valor pedido é o que fica). Funções
     estáveis (só refs dentro): as linhas memorizadas não redesenham por causa delas */
  const enviar: (l: LinhaPlanilha, campo: CampoPlanilha, valor: string | null) => Promise<void> = useCallback(async (l, campo, valor) => {
    const chave = chaveDe(l.id, campo);
    envios.current.set(chave, {});
    try {
      const r = await fonteRef.current.salvar(l.id, campo, valor);
      if (vivo.current) {
        /* fica a hora mais nova da linha: uma releitura no meio pode ter trazido uma gravação de outra pessoa depois desta */
        setDados((d) => d && {
          ...d,
          linhas: d.linhas.map((x) => (x.id === l.id ? {
            ...comCampo(x, campo, valor),
            atualizadoEm: Date.parse(r.atualizadoEm) > Date.parse(x.atualizadoEm) ? r.atualizadoEm : x.atualizadoEm,
            resolvidoEm: r.resolvidoEm,
          } : x)),
        });
      }
      /* o valor que esperava na fila sai mesmo com a tela já fechada (a última escolha da pessoa nunca se perde) */
      const prox = envios.current.get(chave)?.proximo;
      if (prox) { void enviar(l, campo, prox.valor); return; }
      envios.current.delete(chave);
      if (!vivo.current) return;
      setOtimista((o) => semChave(o, chave));
      setEstados((s) => ({ ...s, [chave]: 'salvo' }));
      window.setTimeout(() => { if (vivo.current) setEstados((s) => (s[chave] === 'salvo' ? semChave(s, chave) : s)); }, 1800);
    } catch (e) {
      /* já pediram outro valor para o mesmo campo: vale o mais novo */
      const prox = envios.current.get(chave)?.proximo;
      if (prox) { void enviar(l, campo, prox.valor); return; }
      envios.current.delete(chave);
      const msg = e instanceof Error ? e.message : 'Não deu para salvar agora. Tente de novo.';
      avisarRef.current?.(`Não salvou ${ROTULO_CAMPO[campo]} de ${nomeParaAviso(l.cliente)}: ${msg}`);
      if (!vivo.current) return;
      /* volta como estava (o texto da observação fica no campo dela para tentar de novo) */
      setOtimista((o) => semChave(o, chave));
      setEstados((s) => ({ ...s, [chave]: { erro: msg } }));
    }
  }, []);
  const salvar: Salvar = useCallback((l, campo, valor) => {
    const chave = chaveDe(l.id, campo);
    setOtimista((o) => ({ ...o, [chave]: valor }));
    setEstados((s) => ({ ...s, [chave]: 'salvando' }));
    const emAndamento = envios.current.get(chave);
    if (emAndamento) { emAndamento.proximo = { valor }; return; }
    void enviar(l, campo, valor);
  }, [enviar]);
  const esquecerErro = useCallback((chave: string) => setEstados((s) => (typeof s[chave] === 'object' ? semChave(s, chave) : s)), []);
  const marcarRascunho: AoRascunho = useCallback((chave, sujo) => {
    if (sujo) rascunhos.current.add(chave);
    else rascunhos.current.delete(chave);
  }, []);
  const abrir = useCallback((l: LinhaPlanilha) => abrirRef.current?.(l), []);
  const avisarHora = useCallback((cliente: string) => {
    avisarRef.current?.(`O horário de ${nomeParaAviso(cliente)} não foi salvo: faltou a hora.`);
  }, []);
  const avisarObservacao = useCallback((cliente: string) => {
    avisarRef.current?.(`A observação de ${nomeParaAviso(cliente)} foi mudada por outra pessoa. O seu texto não foi salvo.`);
  }, []);
  const observacaoAgora = useCallback((id: string) => {
    const x = linhasAgora.current.find((l) => l.id === id);
    return x ? x.observacao ?? '' : undefined;
  }, []);

  /* ---- o que aparece */
  const diaAlvo = diaPedido ?? info?.hoje ?? null;
  const pronto = !!dados && dados.dia === diaAlvo;
  const linhas = useMemo(() => {
    if (!dados) return SEM_LINHAS;
    const por = new Map<string, [CampoPlanilha, string | null][]>();
    for (const [k, v] of Object.entries(otimista)) {
      const i = k.lastIndexOf('|');
      const id = k.slice(0, i);
      let lista = por.get(id);
      if (!lista) { lista = []; por.set(id, lista); }
      lista.push([k.slice(i + 1) as CampoPlanilha, v]);
    }
    return por.size ? dados.linhas.map((l) => (por.get(l.id) ?? []).reduce((x, [c, v]) => comCampo(x, c, v), l)) : dados.linhas;
  }, [dados, otimista]);
  linhasAgora.current = linhas;
  const base = pronto ? linhas : SEM_LINHAS;
  const temMinhas = useMemo(() => !!euId && base.some((l) => l.atendenteId === euId), [base, euId]);
  /* a atendente do administrador: a escolha feita à mão vale entre os dias; sem ela, o padrão é decidido UMA vez por
     dia lido (a própria, se tem linhas; senão todas) — não troca sozinho quando a primeira linha chega no meio do dia,
     e é refeito na virada das 18h e ao navegar de dia */
  const [padraoQuem, setPadraoQuem] = useState<{ dia: string; quem: string } | null>(null);
  useEffect(() => {
    if (!admin || !pronto || !dados || padraoQuem?.dia === dados.dia) return;
    setPadraoQuem({ dia: dados.dia, quem: temMinhas && euId ? euId : TODAS });
  }, [admin, pronto, dados, padraoQuem, temMinhas, euId]);
  const quem = !admin ? null
    : escolhida ?? (padraoQuem && dados && padraoQuem.dia === dados.dia ? padraoQuem.quem : (temMinhas && euId ? euId : TODAS));
  const todas = admin && quem === TODAS;
  /* uma opção por atendente; quem não tem dono fica em "Sem atendente" (id ''), que também continua na lista se escolhida */
  const opcoesQuem = useMemo(
    () => opcoesDeAtendente(base, quem != null && quem !== TODAS ? quem : null, (id) => nomes.current.get(id)),
    [base, quem],
  );
  const daPessoa = useMemo(() => (!admin || todas ? base : base.filter((l) => l.atendenteId === quem)), [base, admin, todas, quem]);
  /* dono 02/12: uma lista só — a contagem do topo diz quantos de cada parte (Do dia, Para resolver, Remarketing) */
  const partes = useMemo(() => contarPartes(daPessoa), [daPessoa]);
  /* a busca filtra a lista; com o cursor na tabela, a ordem para: o que já estava na tela fica no lugar (mesmo se a
     releitura mudou a linha de parte, de hora ou de atendente) e o que é novo entra no fim; o cursor saiu, a ordem de
     sempre volta. A tabela desenha de 150 em 150 (centenas por atendente); os números do topo contam a lista inteira */
  const vista = `${dados?.dia ?? ''}|${quem ?? ''}|${termo}`;
  const ordenadas = useMemo(() => {
    const ideal = ordenarLinhas(termo ? daPessoa.filter((l) => passaBusca(l, termo)) : daPessoa);
    const antes = mostradas.current;
    return focoNaTabela && antes.vista === vista ? ordemEstavel(ideal, base, antes.ids) : ideal;
  }, [daPessoa, termo, focoNaTabela, vista, base]);
  const limite = limiteDe.vista === vista ? limiteDe.n : PASSO;
  const visiveis = useMemo(() => ordenadas.slice(0, limite), [ordenadas, limite]);
  const temMais = ordenadas.length > visiveis.length;
  useEffect(() => { mostradas.current = { vista, ids: visiveis.map((l) => l.id) }; }, [vista, visiveis]);
  const resumo = useMemo(() => resumoPlanilha(daPessoa), [daPessoa]);
  const mais = () => setLimiteDe({ vista, n: limite + PASSO });
  const maisRef = useRef(mais);
  maisRef.current = mais;

  /* "/" leva para a busca (fora de um campo de texto e sem janela por cima) */
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const alvo = e.target as HTMLElement | null;
      if (alvo && (/^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName) || alvo.isContentEditable)) return;
      if (document.querySelector('[aria-modal="true"], .fi-veu, .mvc-veu, .rcd-veu')) return;
      e.preventDefault();
      campoBusca.current?.focus();
    };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, []);
  /* chegou um pedido (o ?cliente= do "Ver na planilha") ou a pessoa voltou para cá pelo menu ou por um aviso ("Abrir a
     planilha", com a página já aberta): a planilha de HOJE é lida de novo — um cliente que a Iris acabou de passar ainda
     não está na lista da tela. O pedido sai da URL na hora e só é decidido com uma leitura que começou depois dele */
  const primeiraVez = useRef(true);
  const releituraVista = useRef(releitura);
  useEffect(() => {
    const voltou = releitura !== releituraVista.current;
    releituraVista.current = releitura;
    const abrindo = primeiraVez.current;
    primeiraVez.current = false;
    if (destacarContato) {
      /* ao abrir a página, a primeira leitura (que começa agora) já serve; com ela aberta, só uma que comece depois */
      setPedido({ contato: destacarContato, depoisDe: abrindo ? 0 : seq.current });
      aoDestacarRef.current?.();
    } else if (!voltou) return;
    if (abrindo) return;
    if (diaRef.current != null) irPara(null);
    else void carregarRef.current(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destacarContato, releitura]);
  /* com essa leitura: o cliente tem linha (em qualquer parte)? a busca mostra só ele (o telefone, ou o nome) — nada de
     desenhar centenas de linhas até chegar nele — e ele acende; limpar a busca volta à lista toda.
     Sem linha, o aviso diz */
  useEffect(() => {
    if (!pedido || !pronto || lidaN <= pedido.depoisDe) return;
    setPedido(null);
    const achou = buscaDoPedido(base, pedido.contato);
    if (!achou) { avisarRef.current?.(admin ? 'Este cliente não está na planilha.' : 'Este cliente não está na sua planilha.'); return; }
    if (admin && quem !== TODAS && achou.linha.atendenteId !== quem) setEscolhida(achou.linha.atendenteId);
    setBusca(achou.busca);
    rolouPara.current = null;
    setDestaque(achou.linha.id);
  }, [pedido, pronto, lidaN, base, admin, quem]);
  /* a linha acesa vem para a vista, uma vez (a busca já a deixou entre as primeiras) */
  useEffect(() => {
    if (!destaque || rolouPara.current === destaque) return;
    const el = rolo.current?.querySelector<HTMLElement>(`tr[data-id="${CSS.escape(destaque)}"]`);
    if (!el) return;
    rolouPara.current = destaque;
    el.scrollIntoView({ block: 'center' });
  }, [destaque, visiveis]);
  useEffect(() => {
    if (!destaque) return;
    const t = window.setTimeout(() => setDestaque(null), DESTAQUE_MS);
    return () => window.clearTimeout(t);
  }, [destaque]);
  /* chegando perto do fim da tabela ao rolar, entram mais 150 (o botão "Mostrar mais" faz o mesmo) */
  useEffect(() => {
    const el = sentinela.current;
    if (!temMais || !el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver((itens) => { if (itens.some((x) => x.isIntersecting)) maisRef.current(); },
      { root: rolo.current, rootMargin: '0px 0px 480px 0px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [temMais, limite, vista]);
  const estadosPorLinha = useMemo(() => {
    const m = new Map<string, EstadosDaLinha>();
    for (const [k, v] of Object.entries(estados)) {
      const i = k.lastIndexOf('|');
      const id = k.slice(0, i);
      const daLinha: EstadosDaLinha = { ...m.get(id) };
      daLinha[k.slice(i + 1) as CampoPlanilha] = v;
      m.set(id, daLinha);
    }
    return m;
  }, [estados]);
  const janelaTxt = info && info.dia === diaAlvo ? textoJanela(info.ini, info.fim) : '';
  const navegavel = !!info && pronto;
  /* a planilha vazia, sem busca: a frase muda com o dia (o aberto agora ou um que passou) e com quem olha */
  const vazio = vazioDaPlanilha({ abertaAgora: !!info && info.dia === info.hoje, paraVoce: !admin || quem === euId });

  return (
    <section className="pcl" aria-label="Planilha de clientes">
      <div className="pcl-topo">
        <div className="pcl-topo-tx">
          <div className="pcl-titulo">
            {titulo && <h2>Planilha de clientes</h2>}
            <div className="pcl-dia" role="group" aria-label="Dia da planilha">
              <button type="button" className="pcl-dia-bt" disabled={!navegavel} onClick={() => { if (info) irPara(info.anterior); }}
                aria-label="Dia útil anterior" title={info ? `Planilha de ${diaPorExtenso(info.anterior)}` : undefined}>
                <IcVoltar t={14} />
              </button>
              <span className="pcl-dia-rot" aria-live="polite">{diaAlvo ? rotuloDia(diaAlvo) : 'Carregando…'}</span>
              <button type="button" className="pcl-dia-bt" disabled={!navegavel || !info || info.dia >= info.hoje}
                onClick={() => { if (info) irPara(info.seguinte >= info.hoje ? null : info.seguinte); }}
                aria-label="Próximo dia útil" title={info && info.dia < info.hoje ? `Planilha de ${diaPorExtenso(info.seguinte)}` : undefined}>
                <IcSeta t={14} />
              </button>
            </div>
            {info && diaAlvo && diaAlvo !== info.hoje && (
              <button type="button" className="pcl-hoje" onClick={() => irPara(null)} title={`Planilha de ${diaPorExtenso(info.hoje)}`}>Hoje</button>
            )}
          </div>
          <p className="pcl-janela">{janelaTxt}</p>
        </div>
        {admin && (
          <label className="pcl-quem">
            <span>Atendente</span>
            <span className="pcl-sel-caixa">
              <select className="pcl-sel pcl-sel-quem" value={quem ?? TODAS} onChange={(e) => setEscolhida(e.target.value)}>
                <option value={TODAS}>Todas</option>
                {opcoesQuem.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
              </select>
              <IcBaixo t={11} />
            </span>
          </label>
        )}
      </div>

      {erro && (
        <div className="fi-aviso" data-tom="rubro" role="alert">
          <span>{avisoDeLeitura(erro)}</span>
          <BotaoSec mini onClick={() => { void carregar(diaPedido); }}>Tentar de novo</BotaoSec>
        </div>
      )}

      <div className="pcl-cartao vidro">
        <div className="pcl-cartao-cab">
          <div className="pcl-cab-esq">
            {/* dono 02/12: sem separar em partes — quantos de cada uma (a cor do ponto é a da marca na linha) */}
            <ul className="pcl-chips pcl-partes" aria-label="Quantos clientes de cada parte">
              {SECOES.map((p) => (
                <li key={p} className="pcl-chip" data-parte={p}><i aria-hidden />{ROTULO_SECAO[p]}<b>{contagem(partes[p])}</b></li>
              ))}
            </ul>
            <label className="fi-busca pcl-busca" title="Buscar pelo nome ou pelo telefone · atalho: /">
              <IcBusca t={14} />
              <input ref={campoBusca} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente"
                aria-label="Buscar cliente pelo nome ou pelo telefone"
                onKeyDown={(e) => { if (e.key === 'Escape') { setBusca(''); e.currentTarget.blur(); } }} />
              {busca
                ? <button type="button" className="fi-busca-x" onClick={() => { setBusca(''); campoBusca.current?.focus(); }} aria-label="Limpar a busca"><IcX t={10} /></button>
                : <kbd className="fi-busca-k" aria-hidden>/</kbd>}
            </label>
          </div>
          <ul className="pcl-chips" aria-label="Resumo da planilha">
            {SITUACOES.map((s) => (
              <li key={s.slug} className="pcl-chip" data-tipo={s.slug}><i aria-hidden />{s.rotulo}<b>{contagem(resumo[s.slug])}</b></li>
            ))}
            <li className="pcl-chip" data-tipo="sem_cor"><i aria-hidden />Sem cor<b>{contagem(resumo.semCor)}</b></li>
            <li className="pcl-chip" data-tipo="sem_obs" data-alerta={resumo.semObservacao ? '' : undefined}>
              <i aria-hidden />Sem observação<b>{contagem(resumo.semObservacao)}</b>
            </li>
            {/* dono 04/12: quantos mandaram a última mensagem (a marca "Cliente esperando" na linha) */}
            <li className="pcl-chip" data-tipo="esperando" data-esperando={resumo.esperando ? '' : undefined}>
              <i aria-hidden />Cliente esperando<b>{contagem(resumo.esperando)}</b>
            </li>
          </ul>
        </div>
        <div className="pcl-rolo" ref={rolo} onFocus={() => setFocoNaTabela(true)}
          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocoNaTabela(false); }}>
          {!pronto ? (
            erro ? (
              <div className="pcl-vazio"><b>Não deu para abrir esta planilha.</b><span>Use o Tentar de novo do aviso acima.</span></div>
            ) : (
              <div className="fi-carregando" role="status"><span className="fi-carregando-pt" aria-hidden />Carregando a planilha…</div>
            )
          ) : !ordenadas.length ? (
            termo ? (
              <div className="pcl-vazio">
                <b>{`Nenhum cliente com “${termo}”`}</b>
                <span>Confira o nome ou digite só uma parte do telefone.</span>
              </div>
            ) : (
              <div className="pcl-vazio">
                <b>{vazio.titulo}</b>
                {vazio.texto && <span>{vazio.texto}</span>}
              </div>
            )
          ) : (<>
            <table className="pcl-tab" data-todas={todas ? '' : undefined}>
              <caption className="fi-sr">{`Planilha de clientes de ${diaAlvo ? diaPorExtenso(diaAlvo) : ''}`}</caption>
              <colgroup>
                <col className="pcl-col-cli" />
                {todas && <col className="pcl-col-at" />}
                <col className="pcl-col-msg" />
                <col className="pcl-col-hora" />
                <col className="pcl-col-contato" />
                <col className="pcl-col-sit" />
                <col className="pcl-col-obs" />
                <col className="pcl-col-abrir" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Cliente</th>
                  {todas && <th scope="col">Atendente</th>}
                  <th scope="col" title="A última mensagem que o cliente mandou">Última mensagem</th>
                  <th scope="col">Horário agendado</th>
                  <th scope="col">Mensagem ou ligação</th>
                  <th scope="col">Situação</th>
                  <th scope="col">Observações</th>
                  <th scope="col">Conversa</th>
                </tr>
              </thead>
              <tbody>
                {visiveis.map((l) => {
                  const lig = textoLigacao(l.ligacaoEm);
                  return <LinhaDaPlanilha key={l.id} l={l} todas={todas} destacada={l.id === destaque}
                    ligacao={lig?.texto ?? null} ligacaoAtrasada={!!lig?.atrasada}
                    estados={estadosPorLinha.get(l.id) ?? SEM_ESTADOS} salvar={salvar}
                    esquecerErro={esquecerErro} aoRascunho={marcarRascunho} avisarHora={avisarHora}
                    avisarObservacao={avisarObservacao} observacaoAgora={observacaoAgora}
                    abrir={abrirConversa ? abrir : undefined} comRota={comRota} />;
                })}
              </tbody>
            </table>
            {temMais && (
              <div className="pcl-mais" ref={sentinela}>
                <span className="pcl-num">{`Mostrando ${contagem(visiveis.length)} de ${contagem(ordenadas.length)}`}</span>
                <BotaoSec mini onClick={mais}>{`Mostrar mais ${Math.min(PASSO, ordenadas.length - visiveis.length)}`}</BotaoSec>
              </div>
            )}
          </>)}
        </div>
      </div>
    </section>
  );
}
