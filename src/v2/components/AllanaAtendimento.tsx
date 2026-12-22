/* A ALLANA E A EQUIPE NA MESMA CONVERSA (dono 22/12): enquanto ela atende, ninguém escreve; para escrever, a pessoa
   interrompe e assume. Para reativar, a tela mostra antes o que ela vai falar e o que acontece depois. */
import { useMemo, useState } from 'react';
import type { WaMessage } from '@/data/whatsappDemo';
import { useAllanaAssumido, useAllanaAssumir, useAllanaReativar, type AllanaAssumido } from '@/data/whatsapp';
import { clienteEsperando, textoDaReativacao } from '@/lib/allanaReativar';
import { BotaoMini, BotaoPrimario, BotaoSec } from './Botao';
import { ModalV2 } from './ModalV2';
import { MascoteAllana } from './MascoteAllana';
import './allanaAtendimento.css';

type Avisar = (t: { tom: 'ok' | 'erro'; texto: string }) => void;

/** um lugar só para as duas telas (computador e celular): estado, interromper e reativar */
export function useAllanaNaConversa(conversaId: string | null, aoAvisar: Avisar) {
  const estado = useAllanaAssumido(conversaId).data;
  const assumirMut = useAllanaAssumir();
  const [reativando, setReativando] = useState<string | null>(null);
  const interromper = async () => {
    if (!conversaId || assumirMut.isPending) return;
    try {
      await assumirMut.mutateAsync({ conversaId });
      aoAvisar({ tom: 'ok', texto: 'Cliente com você. A Allana parou nesta conversa.' });
    } catch (e) { aoAvisar({ tom: 'erro', texto: (e as Error).message || 'Não deu para assumir o cliente' }); }
  };
  return {
    estado, atendendo: !!estado?.atendendo && !estado.assumido, assumindo: assumirMut.isPending, interromper,
    abrirReativar: () => setReativando(conversaId),
    fecharReativar: () => setReativando(null),
    reativarAberto: !!conversaId && reativando === conversaId,
  };
}

const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

/** a faixa no alto da conversa: com quem está o cliente e o que dá para fazer */
export function FaixaAllana({ estado, assumindo, aoInterromper, aoReativar }: { estado: AllanaAssumido; assumindo: boolean; aoInterromper: () => void; aoReativar: () => void }) {
  if (estado.assumido) return (
    <div className="wa-assumido sim" role="status">
      <span className="dot" aria-hidden />
      <b>Cliente com {estado.por_nome || 'a equipe'}</b>
      <span className="det">{estado.em ? 'desde ' + quando(estado.em) + ' · ' : ''}a Allana não manda mensagem</span>
      <span className="acts"><BotaoMini onClick={aoReativar}>Reativar a Allana</BotaoMini></span>
    </div>
  );
  // atendendo, o botão forte é o da caixa de escrever; aqui em cima fica o discreto (serve também com a nota interna aberta)
  const Bt = estado.atendendo ? BotaoMini : BotaoPrimario;
  const assumir = (
    <Bt {...(estado.atendendo ? {} : { mini: true })} disabled={assumindo} title="A Allana para nesta conversa: não responde, não retoma e não manda lembrete" onClick={aoInterromper}>
      {assumindo ? 'Assumindo…' : estado.atendendo ? 'Interromper' : 'Assumir cliente'}
    </Bt>
  );
  if (estado.atendendo) return (
    <div className="wa-assumido" role="status">
      <MascoteAllana tam={18} />
      <b>A Allana está atendendo</b>
      {estado.reativada_em && <span className="det">volta a responder quando o cliente escrever</span>}
      <span className="acts">{assumir}</span>
    </div>
  );
  return (
    <div className="wa-assumido" role="status">
      <span className="det">{estado.allana ? 'Cliente com a equipe. A Allana não está nesta conversa.' : 'A Allana pode entrar nesta conversa.'}</span>
      <span className="acts">{estado.allana && <BotaoMini onClick={aoReativar}>Reativar a Allana</BotaoMini>}{assumir}</span>
    </div>
  );
}

/** no lugar da caixa de escrever enquanto a Allana atende */
export function TravaAllana({ assumindo, aoInterromper }: { assumindo: boolean; aoInterromper: () => void }) {
  return (
    <div className="wa-trava-ia allana" role="region" aria-label="A Allana está atendendo este cliente">
      <MascoteAllana tam={30} />
      <div className="tx">
        <b>A Allana está atendendo este cliente</b>
        <span>Para escrever, interrompa o atendimento dela. Fica registrado que você assumiu.</span>
      </div>
      <button type="button" className="bt" disabled={assumindo} onClick={aoInterromper}>{assumindo ? 'Assumindo…' : 'Interromper e assumir'}</button>
    </div>
  );
}

const MAX = 1000;
export function ReativarAllana({ conversaId, nome, msgs, aoFechar, aoAvisar }: { conversaId: string; nome: string; msgs: WaMessage[]; aoFechar: () => void; aoAvisar: Avisar }) {
  // o texto é montado uma vez, na abertura: mensagem que chegar depois não apaga o que a pessoa já escreveu
  const [inicio] = useState(() => ({ texto: textoDaReativacao(nome, msgs), esperando: clienteEsperando(msgs).esperando }));
  const espera = useMemo(() => clienteEsperando(msgs), [msgs]);
  const [modo, setModo] = useState<'manda' | 'espera'>(inicio.esperando ? 'manda' : 'espera');
  const [texto, setTexto] = useState(inicio.texto);
  const reativar = useAllanaReativar();
  const falta = modo === 'manda' && !texto.trim();
  const confirmar = async () => {
    if (reativar.isPending || falta) return;
    try {
      await reativar.mutateAsync({ conversaId, mensagem: modo === 'manda' ? texto.trim() : null });
      aoAvisar({ tom: 'ok', texto: modo === 'manda' ? 'Mensagem enviada. A Allana voltou para esta conversa.' : 'A Allana voltou. Ela responde quando o cliente escrever.' });
      aoFechar();
    } catch (e) { aoAvisar({ tom: 'erro', texto: (e as Error).message || 'Não deu para reativar a Allana' }); }
  };
  const opcao = (v: 'manda' | 'espera', titulo: string, det: string) => (
    <label className={'ra-op' + (modo === v ? ' on' : '')}>
      <input type="radio" name="ra-modo" checked={modo === v} onChange={() => setModo(v)} />
      <span><b>{titulo}</b><small>{det}</small></span>
    </label>
  );
  return (
    <ModalV2 aberto titulo="Reativar a Allana" largura={500} aoFechar={() => { if (!reativar.isPending) aoFechar(); }}
      rodape={<>
        <BotaoSec mini disabled={reativar.isPending} onClick={aoFechar}>Cancelar</BotaoSec>
        <BotaoPrimario mini disabled={reativar.isPending || falta} onClick={() => void confirmar()}>
          {reativar.isPending ? 'Reativando…' : modo === 'manda' ? 'Enviar e reativar' : 'Reativar sem mensagem'}
        </BotaoPrimario>
      </>}>
      <div className="ra">
        {espera.esperando && (
          <p className="ra-esp"><b>O cliente está esperando resposta</b>{espera.texto ? <span>“{espera.texto.length > 160 ? espera.texto.slice(0, 160) + '…' : espera.texto}”</span> : null}</p>
        )}
        <div className="ra-ops" role="radiogroup" aria-label="O que a Allana faz ao voltar">
          {opcao('manda', 'Ela manda uma mensagem agora', 'O cliente recebe exatamente o texto abaixo.')}
          {modo === 'manda' && (
            <div className="ra-tx">
              <textarea className="inp" rows={4} maxLength={MAX} value={texto} aria-label="Mensagem que a Allana vai mandar" onChange={(e) => setTexto(e.target.value)} />
              <div className="ra-pe">
                <span>{espera.esperando ? 'Se puder, já responda aqui o que ele perguntou.' : 'Pode mudar o texto à vontade.'}</span>
                {texto !== inicio.texto && <button type="button" className="lnk" onClick={() => setTexto(inicio.texto)}>Voltar ao texto pronto</button>}
              </div>
            </div>
          )}
          {opcao('espera', 'Ela espera o cliente escrever', 'Não manda nada agora.')}
        </div>
        <div className="ra-dep">
          <b>O que acontece depois</b>
          <ol>
            <li>O cliente escreve.</li>
            <li>A Allana lê a conversa toda, inclusive o que a equipe combinou com ele.</li>
            <li>Ela responde e segue o atendimento sozinha, de onde parou.</li>
          </ol>
          <p>Enquanto ela atende, a equipe não consegue escrever. Para voltar, é só interromper de novo.</p>
        </div>
      </div>
    </ModalV2>
  );
}
