import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { useOrg } from '@/context/OrgContext';
import { useAuth } from '@/context/AuthContext';

/* CORREÇÕES (dono 17/12): a equipe registra o que deu errado no sistema ou na Allana, com o cliente e os prints; a correção é feita
   fora do sistema e a resposta volta aqui. O atendente vê os registros dele; o administrador, todos (o banco confere — migration
   20261217190000). Sem backend, os mesmos hooks devolvem os exemplos. */
export const CORRECOES_REAL = isSupabaseConfigured && !!supabase;
export const MAX_PRINTS = 3;
export const MIN_TEXTO = 10;
const MAX_BYTES = 10 * 1024 * 1024;
const TIPOS_IMG: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const BUCKET = 'correcoes';

export type TipoCorrecao = 'ia' | 'sistema';
export type StatusCorrecao = 'aberta' | 'corrigindo' | 'corrigida' | 'sem_erro';
export interface Correcao {
  id: string; tipo: TipoCorrecao; texto: string; autor: string | null; meu: boolean; cliente: string | null; conversa_id: string | null;
  prints: string[]; status: StatusCorrecao; resposta: string | null; respondida_em: string | null; criado_em: string;
}
export interface ListaCorrecoes { eh_admin: boolean; itens: Correcao[] }
export const ROTULO_STATUS: Record<StatusCorrecao, string> = { aberta: 'Aberta', corrigindo: 'Corrigindo', corrigida: 'Corrigida', sem_erro: 'Não era erro' };
export const ROTULO_TIPO: Record<TipoCorrecao, string> = { ia: 'Allana', sistema: 'Sistema' };

/* ---------------- contas (puras, testadas) ---------------- */
export const resolvida = (c: Pick<Correcao, 'status'>) => c.status === 'corrigida' || c.status === 'sem_erro';
export type Filtro = 'abertas' | 'resolvidas';
export const filtrar = (l: Correcao[], f: Filtro) => l.filter((c) => resolvida(c) === (f === 'resolvidas'));
/** por que esta imagem não entra (null = entra) */
export function recusaDoPrint(f: Pick<File, 'type' | 'size'>, jaTem: number): string | null {
  if (jaTem >= MAX_PRINTS) return `São no máximo ${MAX_PRINTS} prints.`;
  if (!TIPOS_IMG[f.type]) return 'O print precisa ser uma imagem (PNG, JPG ou WebP).';
  if (f.size > MAX_BYTES) return 'Este print passa de 10 MB.';
  return null;
}

/* ---------------- demonstração ---------------- */
const ha = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
let demo: Correcao[] = [
  { id: 'd1', tipo: 'ia', texto: 'A cliente falou que só pode atender depois das 15h e a Allana marcou a ligação para as 10h.', autor: 'Juliana', meu: false, cliente: 'Maria Aparecida Souza', conversa_id: 'c1', prints: [], status: 'aberta', resposta: null, respondida_em: null, criado_em: ha(18) },
  { id: 'd2', tipo: 'sistema', texto: 'Quando eu troco a etapa do card no Kanban e volto para o WhatsApp, a conversa abre no topo em vez de abrir na última mensagem.', autor: 'Isadora', meu: false, cliente: null, conversa_id: null, prints: [], status: 'corrigindo', resposta: null, respondida_em: null, criado_em: ha(95) },
  { id: 'd3', tipo: 'ia', texto: 'A Allana pediu o comprovante de residência de novo, mas o cliente já tinha mandado ontem.', autor: 'Giovana', meu: false, cliente: 'Antônio Pereira', conversa_id: 'c4', prints: [], status: 'corrigida', resposta: 'Ela não lia o comprovante quando ele vinha em PDF. Agora lê e não pede outra vez.', respondida_em: ha(1300), criado_em: ha(1560) },
  { id: 'd4', tipo: 'sistema', texto: 'O cliente sumiu da minha planilha depois que marquei como fechado.', autor: 'Juliana', meu: false, cliente: 'Neusa Pacheco', conversa_id: 'c7', prints: [], status: 'sem_erro', resposta: 'Cliente fechado sai da planilha no dia seguinte. Ele continua no Pós-venda.', respondida_em: ha(2800), criado_em: ha(2950) },
];

/* ---------------- servidor ---------------- */
const CHAVE = 'correcoes';
export function useCorrecoes() {
  const { currentOrg } = useOrg();
  return useQuery({
    queryKey: [CHAVE, currentOrg?.id], enabled: !!currentOrg?.id, refetchInterval: 60_000, staleTime: 20_000,
    queryFn: async (): Promise<ListaCorrecoes> => {
      if (!CORRECOES_REAL) return { eh_admin: true, itens: demo };
      const { data, error } = await supabase!.rpc('correcoes_lista', { p_org: currentOrg.id });
      if (error) throw new Error(error.message);
      return data as ListaCorrecoes;
    },
  });
}

export interface NovaCorrecao { tipo: TipoCorrecao; texto: string; cliente: { id: string; nome: string } | null; prints: File[] }
const ERRO: Record<string, string> = { texto_curto: 'Conte um pouco mais do que aconteceu.', muitas: 'Você já registrou muitos erros nesta hora. Tente mais tarde.' };
export function useRegistrarCorrecao() {
  const qc = useQueryClient();
  const { currentOrg } = useOrg();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (n: NovaCorrecao) => {
      if (!CORRECOES_REAL) {
        demo = [{ id: `n${Date.now()}`, tipo: n.tipo, texto: n.texto.trim(), autor: 'Você', meu: true, cliente: n.cliente?.nome ?? null, conversa_id: n.cliente ? 'c1' : null, prints: n.prints.map((f) => URL.createObjectURL(f)), status: 'aberta', resposta: null, respondida_em: null, criado_em: new Date().toISOString() }, ...demo];
        return;
      }
      const sb = supabase!, subidos: string[] = [];
      try {
        for (const f of n.prints) {
          const caminho = `${currentOrg.id}/${user!.id}/${crypto.randomUUID()}.${TIPOS_IMG[f.type] ?? 'png'}`;
          const { error } = await sb.storage.from(BUCKET).upload(caminho, f, { contentType: f.type, upsert: false });
          if (error) throw new Error('Não deu para enviar o print. Tente de novo.');
          subidos.push(caminho);
        }
        const { error } = await sb.rpc('correcao_registrar', { p_org: currentOrg.id, p_tipo: n.tipo, p_texto: n.texto, p_contato: n.cliente?.id ?? null, p_prints: subidos });
        if (error) throw new Error(ERRO[error.message] ?? 'Não deu para registrar agora. Tente de novo.');
      } catch (e) {
        if (subidos.length) void sb.storage.from(BUCKET).remove(subidos); // não registrou: o print não fica sobrando
        throw e;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [CHAVE] }),
  });
}

export function useApagarCorrecao() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (c: Correcao) => {
      if (!CORRECOES_REAL) { demo = demo.filter((x) => x.id !== c.id); return; }
      const { data, error } = await supabase!.rpc('correcao_apagar', { p_id: c.id });
      if (error) throw new Error('Não deu para apagar. Se a correção já começou, ela fica registrada.');
      if ((data as string[] | null)?.length) void supabase!.storage.from(BUCKET).remove(data as string[]);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: [CHAVE] }),
  });
}

/** os endereços dos prints de um registro (valem uma hora); só busca quando o registro tem print */
export function usePrints(c: Correcao) {
  return useQuery({
    queryKey: [CHAVE, 'prints', c.id], enabled: c.prints.length > 0, staleTime: 50 * 60_000,
    queryFn: async (): Promise<string[]> => {
      if (!CORRECOES_REAL) return c.prints;
      const { data, error } = await supabase!.storage.from(BUCKET).createSignedUrls(c.prints, 3600);
      if (error) throw new Error(error.message);
      return (data ?? []).flatMap((x) => (x.signedUrl ? [x.signedUrl] : []));
    },
  });
}
