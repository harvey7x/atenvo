/* O período escolhido na área da Allana (Hoje / 7 dias / 30 dias / datas), o mesmo na Visão geral e em Pessoas:
   fica guardado no navegador, então clicar num número da Visão geral abre a lista do MESMO período. */
import { useEffect, useState } from 'react';
import { hojeSP, intervalo, somaDias, type Escolha } from '@/data/painelAllana';

const CHAVE = 'atenvo-allana-resultados-periodo';
const CHAVE_DATAS = 'atenvo-allana-periodo-datas';
const ler = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const gravar = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* aba privada */ } };

export const OPCOES_PERIODO: { valor: Escolha; rotulo: string }[] = [
  { valor: 'hoje', rotulo: 'Hoje' }, { valor: '7', rotulo: '7 dias' }, { valor: '30', rotulo: '30 dias' }, { valor: 'personalizado', rotulo: 'Escolher datas' },
];

export function usePeriodoAllana() {
  const hoje = hojeSP();
  const [escolha, setEscolha] = useState<Escolha>(() => {
    const v = ler(CHAVE);
    return v === 'hoje' || v === '7' || v === '30' || v === 'personalizado' ? v : '7';
  });
  const [pers, setPers] = useState<{ de: string; ate: string }>(() => {
    try { const j = JSON.parse(ler(CHAVE_DATAS) ?? 'null'); if (j && /^\d{4}-\d\d-\d\d$/.test(j.de) && /^\d{4}-\d\d-\d\d$/.test(j.ate)) return j; } catch { /* nada */ }
    return { de: somaDias(hoje, -13), ate: hoje };
  });
  useEffect(() => { gravar(CHAVE, escolha); }, [escolha]);
  useEffect(() => { gravar(CHAVE_DATAS, JSON.stringify(pers)); }, [pers]);
  const { de, ate } = intervalo(escolha, hoje, pers);
  return { hoje, escolha, setEscolha, pers, setPers, de, ate };
}
