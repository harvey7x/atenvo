// Decisão do templates_sync para UM template vindo da Meta.
//
// Com mais de um WABA na org, um homônimo (mesmo nome+idioma) de OUTRO WABA não pode
// ser sobrescrito: status de aprovação e meta_template_id são a verdade do WABA dono,
// e "última WABA vence" trocaria um 'aprovado' do canal vivo por um 'pendente' alheio —
// o remarketing pararia em bloqueada_janela sem ninguém ter mexido em nada.
export type TemplateExistente = { id: string; waba_id: string | null } | null;

export type DecisaoTemplate =
  | { acao: 'inserir' }
  | { acao: 'atualizar'; id: string }
  | { acao: 'ignorar'; motivo: string };

export function decidirSyncTemplate(existente: TemplateExistente, waba: string): DecisaoTemplate {
  if (!existente) return { acao: 'inserir' };
  // waba_id nulo = template criado no painel antes de qualquer sync: o primeiro WABA
  // que trouxer o nome adota o registro (comportamento de sempre).
  if (existente.waba_id && existente.waba_id !== waba) {
    return { acao: 'ignorar', motivo: `pertence ao WABA ${existente.waba_id}` };
  }
  return { acao: 'atualizar', id: existente.id };
}
