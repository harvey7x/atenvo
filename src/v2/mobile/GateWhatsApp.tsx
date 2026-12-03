import { Suspense } from 'react';
import { lazyComRecarga } from '@/lib/recargaChunk';

/* ------------------------------------------------------------------
   Rota /whatsapp (e /pos-venda, /remarketing/conversas): o inbox completo em
   qualquer aparelho. Até 03/12 o celular era desviado para o chat simplificado
   (/m); o dono pediu o sistema inteiro no celular, e o inbox já tem o modo
   "um painel por vez" (data-cel-painel, ≤760px). O gate fica só como ponto
   de carga sob demanda do chunk do WhatsApp.
   ------------------------------------------------------------------ */

const WhatsAppV2 = lazyComRecarga(() => import('../pages/WhatsApp'));

export default function GateWhatsApp({ modo = 'atendimento' }: { modo?: 'atendimento' | 'posvenda' | 'remarketing' } = {}) {
  return <Suspense fallback={null}><WhatsAppV2 modo={modo} /></Suspense>;
}
