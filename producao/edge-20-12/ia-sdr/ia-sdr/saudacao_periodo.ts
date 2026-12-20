/** 30/11 (monitor, casos Milka/Jocler): a vigia da Helena responde mensagens de DIAS atrás e o modelo copiava o período do cliente
 *  ("Boa tarde" do dia 27) às 10h da manhã. A nota do período já vai no prompt; aqui a correção mecânica da SAUDAÇÃO (início da bolha,
 *  ou logo depois de "Oi, <nome>!") para o período de AGORA. Despedida no meio do texto ("tenha uma boa tarde") não é mexida. */
export type Periodo = 'manhã' | 'tarde' | 'noite';

const CERTO: Record<Periodo, string> = { 'manhã': 'bom dia', tarde: 'boa tarde', noite: 'boa noite' };
const RE_SAUDACAO = /^(\s*(?:(?:oi|olá|ola)\b[^!.?\n]{0,40}[!,.]\s*)?)(bom dia|boa tarde|boa noite)\b/i;

export function corrigirSaudacaoPeriodo(bolha: string, p: Periodo): string {
  const m = RE_SAUDACAO.exec(bolha);
  if (!m) return bolha;
  const certo = CERTO[p];
  if (m[2].toLowerCase() === certo) return bolha;
  const trocado = /^[A-ZÁÉÍÓÚ]/.test(m[2]) ? certo[0].toUpperCase() + certo.slice(1) : certo;
  return m[1] + trocado + bolha.slice(m[1].length + m[2].length);
}

/** 30/11 (caso Milka): a 1ª bolha já é a apresentação ("Oi, Milka! Tudo bem? Aqui é a Helena…") e a 2ª cumprimentava DE NOVO
 *  ("Oi, dona Milka! Boa tarde, tudo bem? Como posso…"). Na 2ª em diante, o cumprimento repetido sai e fica o resto da frase. */
const RE_CUMPRIMENTO = /^\s*(?:oi|olá|ola)\b[^!.?\n]{0,40}[!,.]\s*(?:(?:bom dia|boa tarde|boa noite)[!,.]?\s*)?(?:tudo bem( por aí)?\?\s*)?/i;
export function semCumprimentoRepetido(bolhas: string[]): string[] {
  let jaCumprimentou = false;
  const out: string[] = [];
  for (const b of bolhas) {
    if (RE_CUMPRIMENTO.test(b)) {
      if (jaCumprimentou) {
        const resto = b.replace(RE_CUMPRIMENTO, '').trim();
        if (resto) out.push(resto[0].toUpperCase() + resto.slice(1));
        continue;
      }
      jaCumprimentou = true;
    }
    out.push(b);
  }
  return out;
}
