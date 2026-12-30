/* AVISO DE SALDO da Allana. A notificacao flutuante de cliente novo (16/12) SAIU em 30/12 a pedido do dono
   ("remove esses avisos... so deixa poluida a nossa tela"): o cliente novo continua no numero do icone da Allana
   e na lista. Fica so o aviso de saldo, que e critico e apenas para administradores. */
import type { AvisoSaldo } from '@/data/allanaDia';


/* SALDO ACABANDO (dono 21/12: "no ícone e no WhatsApp"). Só para administradores. Não some sozinha: fica até alguém
   apertar Ok ou o saldo voltar. Zerado aparece em vermelho. A mesma mensagem vai para o WhatsApp do dono (allana-ponte). */
export function AllanaSaldoAviso({ avisos, ok }: { avisos: AvisoSaldo[]; ok: (id: number) => void }) {
  if (!avisos.length) return null;
  const a = avisos.find((x) => x.nivel === 'zerado') ?? avisos[0];
  return (
    <div className="cp-novo cp-saldo" role="alert" data-nivel={a.nivel}>
      <div className="cp-novo-abre">
        <b>{a.nivel === 'zerado' ? 'A Allana parou' : 'Saldo acabando'}</b>
        <span>{a.texto}</span>
      </div>
      <button type="button" className="cp-novo-x" aria-label="Ok, já vi" onClick={() => avisos.forEach((x) => ok(x.id))}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
  );
}
