/* ============================================================================
   Fila da Iris — a rota /fila-iris agora é só a PLANILHA DE CLIENTES (dono 28/11: "pode remover aquela fila da Iris ali,
   a gente não vai mais usar, e coloca todos os clientes como, tipo, para resolver ali... segunda-feira vai ter todos os
   clientes pra gente resolver"). O cabeçalho na mesma linguagem da Fila (as classes fi-), o aviso (toast) com a cara do
   da Fila e a planilha. A Fila (FilaIrisTela.tsx) fica no repositório sem uso, para voltar se for preciso.
   ============================================================================ */
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { criarRaizPortalV2 } from '../../components/portal';
import { IcInfo } from './icones';
import PlanilhaClientes, { type PropsPlanilha } from './PlanilhaClientes';
import { doisNomes, type FontePlanilha, type LinhaPlanilha } from './planilha';
import './filaIris.css';

export interface PropsPaginaPlanilha {
  fonte: FontePlanilha;
  admin: boolean;
  /** quem está olhando (usuarios.id; na demonstração, o do Matheus) */
  euId: string | null;
  /** o "Ver na planilha" dos avisos chega com ?cliente=<contato>: a linha dele aparece e acende */
  cliente?: string | null;
  /** o pedido foi recebido: a rota tira o ?cliente= da URL */
  aoConsumirCliente?: () => void;
  /** muda a cada chegada à página pelo menu ou por um aviso, mesmo já estando nela: a planilha de hoje é lida de novo */
  releitura?: string;
  /** a planilha já lida (o teste renderiza sem esperar a leitura) */
  inicial?: PropsPlanilha['inicial'];
}

export default function PaginaPlanilha({ fonte, admin, euId, cliente, aoConsumirCliente, releitura, inicial }: PropsPaginaPlanilha) {
  /* o aviso da página: a mesma cara do da Fila, acima de tudo (raiz de portal v2) */
  const [toast, setToast] = useState<{ t: string; n: number } | null>(null);
  const avisar = useCallback((t: string) => setToast({ t, n: Date.now() }), []);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [toast]);
  const [raiz, setRaiz] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const el = criarRaizPortalV2(document) as HTMLDivElement;
    setRaiz(el);
    return () => { el.remove(); };
  }, []);
  /* a demonstração não abre o WhatsApp de verdade: avisa (no sistema, o link para a conversa) */
  const abrirConversa = fonte.modo === 'demo'
    ? (l: LinhaPlanilha) => avisar(`Prévia: aqui abre a conversa de ${doisNomes(l.cliente)} no WhatsApp.`)
    : undefined;
  return (
    <div className="fi">
      <header className="fi-cab">
        <div className="fi-cab-tx">
          <h1>Planilha de clientes</h1>
          <p className="fi-cab-sub"><span>Uma linha por cliente. O que você preenche salva na hora.</span></p>
        </div>
      </header>
      <PlanilhaClientes fonte={fonte} admin={admin} euId={euId} avisar={avisar} abrirConversa={abrirConversa} inicial={inicial}
        titulo={false} destacarContato={cliente} aoDestacar={aoConsumirCliente} releitura={releitura} />
      {raiz && toast && createPortal(
        <div className="fi-toast" role="status" key={toast.n}>
          <IcInfo t={14} /><span>{toast.t}</span>
        </div>,
        raiz,
      )}
    </div>
  );
}
