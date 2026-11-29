/* ============================================================================
   Fila da Iris — rota /fila-iris. Dono 28/11: "pode remover aquela fila da Iris ali, a gente não vai mais usar, e coloca
   todos os clientes como, tipo, para resolver ali": a rota mostra só a PLANILHA DE CLIENTES (PaginaPlanilha). A Fila
   (filaIris/FilaIrisTela.tsx) fica no repositório sem uso, para voltar se for preciso — e nada dela é lido aqui (nem a
   fila_iris_itens a cada minuto, nem os recados da fila).
   - Demonstração: clientes fictícios (nada é gravado).
   - Sistema: o banco (planilha_dia_*), só para quem está liberado em fila_iris_config. Sem liberação, a rota cai no
     WhatsApp.
   ============================================================================ */
import { Suspense, useCallback, useRef } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { lazyComRecarga } from '@/lib/recargaChunk';
import { DEMO_MODE } from '@/lib/demo';
import { useAuth } from '@/context/AuthContext';
import { useOrg } from '@/context/OrgContext';
import { useAcessoFila } from '../hooks/useAcessoFila';
import { EQUIPE } from './filaIris/dados';
import { useFontePlanilhaLocal } from './filaIris/planilha';
import { useFontePlanilhaReal } from './filaIris/planilhaReal';

const PaginaPlanilha = lazyComRecarga(() => import('./filaIris/PaginaPlanilha'));

/** a marca da navegação que só tira o ?cliente= (não é uma chegada nova à página) */
const CONSUMIU = 'planilhaConsumiuCliente';

/** o "Ver na planilha" dos avisos e do WhatsApp chega com ?cliente=<contato>; recebido, o parâmetro sai da URL. O ?aba= de
    antes não vale mais (fica de lado) */
function usePedidoCliente(): [string | null, () => void] {
  const [params, setParams] = useSearchParams();
  const consumir = useCallback(() => {
    setParams((p) => { const n = new URLSearchParams(p); n.delete('cliente'); return n; }, { replace: true, state: { [CONSUMIU]: true } });
  }, [setParams]);
  return [params.get('cliente'), consumir];
}

/** muda a cada chegada à página pelo menu ou por um aviso ("Abrir a planilha"), mesmo já estando nela (o endereço é o
    mesmo, a navegação é nova): a planilha de hoje é lida de novo. Tirar o ?cliente= daqui não conta como chegada */
function useReleitura(): string {
  const local = useLocation();
  const chave = useRef(local.key);
  if (!(local.state as Record<string, unknown> | null)?.[CONSUMIU]) chave.current = local.key;
  return chave.current;
}

/** a demonstração olha como o Matheus (administrador: escolhe a atendente na planilha) */
const EU_DEMO = EQUIPE.find((a) => a.id === 'matheus')?.uid ?? null;

function FilaDemo() {
  const planilha = useFontePlanilhaLocal();
  const [cliente, consumir] = usePedidoCliente();
  const releitura = useReleitura();
  return (
    <Suspense fallback={null}>
      <PaginaPlanilha fonte={planilha} admin euId={EU_DEMO} cliente={cliente} aoConsumirCliente={consumir} releitura={releitura} />
    </Suspense>
  );
}

function FilaReal() {
  const planilha = useFontePlanilhaReal();
  const { user } = useAuth();
  const { currentOrg } = useOrg();
  const [cliente, consumir] = usePedidoCliente();
  const releitura = useReleitura();
  return (
    <Suspense fallback={null}>
      <PaginaPlanilha fonte={planilha} admin={currentOrg?.role === 'admin'} euId={user?.id ?? null}
        cliente={cliente} aoConsumirCliente={consumir} releitura={releitura} />
    </Suspense>
  );
}

export default function FilaIrisV2() {
  const acesso = useAcessoFila();
  if (DEMO_MODE) return <FilaDemo />;
  if (acesso === null) return null;
  if (!acesso) return <Navigate to="/whatsapp" replace />;
  return <FilaReal />;
}
