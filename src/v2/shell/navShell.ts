/* O que o shell sabe e as telas do formato cápsula usam (Início, Allana): os itens do menu que ESTA pessoa
   vê em todos os ambientes dela (mesmo filtro de papel e de áreas do menu), quem ela é e os contadores.
   Assim o Início só mostra atalhos para telas que a pessoa abre de verdade. */
import { createContext, useContext } from 'react';
import type { ItemBarra } from './BarraAlfa';

export type NavShell = {
  itens: ItemBarra[];
  nome: string;
  admin: boolean;
  conversas: { rota: string; n: number } | null;
  novidadesNovas: number;
};

export const NavShellContext = createContext<NavShell>({ itens: [], nome: '', admin: false, conversas: null, novidadesNovas: 0 });
export const useNavShell = () => useContext(NavShellContext);
