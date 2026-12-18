/* CLIENTE NOVO (dono 16/12: "sem voz, só uma notificação em cima da Allana falando que tem cliente novo, senão atrapalha").
   Pequena, muda e só para o atendente da conversa. Um cliente: o clique abre a conversa. Vários: abre a lista no ícone.
   Fechar só esconde a notificação neste aparelho; o cliente segue no número e na lista até a pessoa abrir ou responder.
   18/12 (revisão): ela some sozinha depois de alguns segundos (cobria o começo da tela); volta quando chega cliente novo.
   O cliente continua no número do ícone e na lista. */
import { useEffect, useState } from 'react';

const SOME_MS = 9_000;
import type { AvisoAllana } from '@/data/allanaDia';

const CHAVE = 'atenvo.allana.avisos.fechados';
const ler = (): string[] => { try { const v = JSON.parse(localStorage.getItem(CHAVE) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

export function AllanaPassagem({ avisos, abrirCliente, abrirLista }: { avisos: AvisoAllana[]; abrirCliente: (a: AvisoAllana) => void; abrirLista: () => void }) {
  const [fechados, setFechados] = useState(ler);
  const novos = avisos.filter((a) => !fechados.includes(a.id));
  // some sozinha: guarda quais clientes já foram mostrados nesta tela; cliente novo faz aparecer de novo
  const chave = novos.map((a) => a.id).join(',');
  const [sumiu, setSumiu] = useState('');
  useEffect(() => {
    if (!chave) return;
    const t = window.setTimeout(() => setSumiu(chave), SOME_MS);
    return () => window.clearTimeout(t);
  }, [chave]);
  if (!novos.length || sumiu === chave) return null;
  const ultimo = novos[novos.length - 1];
  const fechar = () => {
    const l = [...fechados, ...novos.map((a) => a.id)].slice(-200);
    setFechados(l);
    try { localStorage.setItem(CHAVE, JSON.stringify(l)); } catch { /* sem armazenamento: vale até recarregar */ }
  };
  return (
    <div className="cp-novo" role="status">
      <button type="button" className="cp-novo-abre" onClick={() => (novos.length === 1 ? abrirCliente(ultimo) : abrirLista())}>
        <b>{novos.length === 1 ? 'Cliente novo' : `${novos.length} clientes novos`}</b>
        <small>{novos.length === 1 ? ultimo.cliente : `O último: ${ultimo.cliente}`}</small>
      </button>
      <button type="button" className="cp-novo-x" aria-label="Fechar a notificação" onClick={fechar}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
  );
}
