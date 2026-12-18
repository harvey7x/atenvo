/* A ÁREA DA ALLANA NO ATENVO (18/12): o saldo e a entrada nas telas dela. Quem fala com a Allana é o servidor
   (função allana-ponte, rotas conta e entrar, com a chave guardada lá); o navegador nunca vê a chave. */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

export type ContaArea = { estado: 'ativa' | 'sem-saldo' | 'sem-conta'; saldo?: number; gasto_mes?: number };

/** a conta da CAF na Allana (o saldo só vem para o administrador). Sem servidor (demonstração): um exemplo. */
export function useContaArea(ligado = true) {
  return useQuery({
    queryKey: ['allana-area-conta'],
    enabled: ligado,
    refetchInterval: 60_000,
    // revisão 18/12: falha da consulta NÃO vira "sem conta" (era alarme vermelho falso): vira erro, com nova tentativa
    retry: 2,
    queryFn: async (): Promise<ContaArea> => {
      if (!supabase) return { estado: 'ativa', saldo: 129.42, gasto_mes: 330.75 };
      const { data, error } = await supabase.functions.invoke('allana-ponte/conta', { method: 'GET' });
      if (error) throw new Error('Não consegui conferir a Allana agora.');
      if (!data?.estado) return { estado: 'sem-conta' };
      return data as ContaArea;
    },
  });
}

/** o código de uso único que abre a Allana para este administrador (feito no servidor; nunca vai no endereço) */
export async function codigoDeEntrada(): Promise<string> {
  if (!supabase) throw new Error('sem servidor');
  const { data, error } = await supabase.functions.invoke('allana-ponte/entrar', { body: {} });
  if (error || !data?.codigo) throw new Error('sem código');
  return String(data.codigo);
}
