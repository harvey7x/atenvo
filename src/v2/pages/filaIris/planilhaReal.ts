/* ============================================================================
   Fila da Iris — a PLANILHA DE CLIENTES real (o banco): planilha_dia_info · planilha_dia_listar · planilha_dia_salvar.
   A mesma cara da demonstração (planilha.ts). Quem não é administrador recebe só as próprias linhas (o banco garante);
   o administrador recebe a equipe toda e escolhe a atendente na tela.
   ============================================================================ */
import { useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { useOrg } from '@/context/OrgContext';
import {
  erroDaPlanilha, faseDaRpc, infoDaRpc, lerEmPaginas, linhaDaRpc, SEM_CONEXAO, type FontePlanilha, type LinhaPlanilhaRpc,
} from './planilha';

/* (erroDaPlanilha e a leitura em páginas moram em planilha.ts: assim têm teste sem o supabase) */
type ErroRpc = { message?: string; code?: string } | null | undefined;
export { erroDaPlanilha };

/* O PostgREST corta qualquer resposta em 1000 linhas SEM AVISAR (o mesmo teto da fila, 14/11): a planilha do
   administrador com a equipe toda lê em páginas pela ordem do id, cada página depois do último id da anterior (28/11:
   uma linha que entra ou sai no meio da leitura não empurra outra para fora, como no salto por posição) */
const PAGINA = 1000;

export function useFontePlanilhaReal(): FontePlanilha {
  const { currentOrg } = useOrg();
  const org = currentOrg?.id;
  return useMemo<FontePlanilha>(() => {
    const chamar = async (nome: string, args: Record<string, unknown>, acao: 'ler' | 'salvar'): Promise<unknown> => {
      if (!supabase || !org) throw new Error(SEM_CONEXAO);
      let res: { data: unknown; error: ErroRpc };
      try {
        res = await supabase.rpc(nome, { p_org: org, ...args });
      } catch (e) {
        throw new Error(erroDaPlanilha({ message: e instanceof Error ? e.message : String(e) }, acao));
      }
      if (res.error) throw new Error(erroDaPlanilha(res.error, acao));
      return res.data;
    };
    /* a função devolve uma linha: vem como lista (returns table) ou como objeto */
    const umaLinha = (d: unknown) => (Array.isArray(d) ? d[0] : d) ?? null;
    return {
      modo: 'real',
      info: async (dia) => {
        const info = infoDaRpc(umaLinha(await chamar('planilha_dia_info', { p_dia: dia ?? null }, 'ler')));
        if (!info) throw new Error('Não deu para carregar a planilha agora.');
        return info;
      },
      listar: async (dia, atendenteId) => {
        const sb = supabase;
        if (!sb || !org) throw new Error(SEM_CONEXAO);
        const args = { p_org: org, p_dia: dia, p_atendente: atendenteId };
        const linhas = await lerEmPaginas<LinhaPlanilhaRpc>(async (depoisDe) => {
          let res: { data: unknown; error: ErroRpc };
          try {
            let q = sb.rpc('planilha_dia_listar', args).order('id').limit(PAGINA);
            if (depoisDe != null) q = q.gt('id', depoisDe);
            res = await q;
          } catch (e) {
            throw new Error(erroDaPlanilha({ message: e instanceof Error ? e.message : String(e) }, 'ler'));
          }
          if (res.error) throw new Error(erroDaPlanilha(res.error, 'ler'));
          return (Array.isArray(res.data) ? res.data : []) as LinhaPlanilhaRpc[];
        }, PAGINA);
        const lidas = linhas.map(linhaDaRpc);
        const ids = [...new Set(lidas.map((l) => l.contatoId))];
        /* dono 17/12: a ligação que o cliente marcou (e quem liga), à parte — se falhar, sem o ícone */
        const comLigacao = async (ls: typeof lidas) => {
          const por = new Map<string, { quando: string; quem: string | null; minha: boolean; tipo?: string | null }>();
          try {
            for (let i = 0; i < ids.length; i += PAGINA) {
              const r = await sb.rpc('planilha_ligacoes', { p_org: org, p_contatos: ids.slice(i, i + PAGINA) });
              if (r.error) throw r.error;
              for (const x of (Array.isArray(r.data) ? r.data : []) as { contato_id: string; quando: string; quem: string | null; minha: boolean; tipo?: string | null }[]) por.set(x.contato_id, x);
            }
          } catch { return ls; }
          return ls.map((l) => { const x = por.get(l.contatoId); return { ...l, ligacaoEm: x?.quando ?? null, ligacaoQuem: x?.quem ?? null, ligacaoMinha: x?.minha ?? false, ligacaoTipo: x ? (x.tipo === 'presencial' ? 'presencial' as const : 'ligacao' as const) : null }; });
        };
        /* dono 09/12: a fase de cada cliente (Iris qualificando, esperando atendente...), à parte — se falhar, sem fase */
        try {
          const fases = new Map<string, ReturnType<typeof faseDaRpc>>();
          for (let i = 0; i < ids.length; i += 1000) {
            const r = await sb.rpc('planilha_fases', { p_org: org, p_contatos: ids.slice(i, i + 1000) });
            if (r.error) throw r.error;
            for (const f of (Array.isArray(r.data) ? r.data : []) as { contato_id: string; fase: unknown }[]) fases.set(f.contato_id, faseDaRpc(f.fase));
          }
          return await comLigacao(lidas.map((l) => ({ ...l, fase: fases.get(l.contatoId) ?? null })));
        } catch {
          return await comLigacao(lidas);
        }
      },
      salvar: async (id, campo, valor) => {
        const r = umaLinha(await chamar('planilha_dia_salvar', { p_id: id, p_campo: campo, p_valor: valor }, 'salvar')) as
          { atualizado_em?: string | null; resolvido_em?: string | null } | null;
        return { atualizadoEm: r?.atualizado_em || new Date().toISOString(), resolvidoEm: r?.resolvido_em ?? null };
      },
    };
  }, [org]);
}
