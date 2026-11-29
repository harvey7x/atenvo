// Paridade com o gerador do Mac (~/Atenvo/relatorios-v3): o modelo J e o HTML animado têm de sair IGUAIS aos do Python.
//   ~/.deno/bin/deno test --allow-read --allow-env supabase/functions/relatorio-link/paridade_test.ts
// Lê os JSON de dados/ e os modelos/HTML de saida/ do Python (RELATORIOS_V3 troca a pasta). Sem a pasta, os testes são pulados.
// RELATORIO_REF = pasta com os HTML regerados SEM link de PDF (python3 historia.py saida/modelo-….json numa cópia):
// aí a comparação é byte a byte para todos os modelos; sem ela, compara o de 28/11 tirando só os dois trechos do PDF.
import { montarModelo, type Modelo } from './modelo.ts';
import { montarHtml } from './historia.ts';
import { milhar, pyFixed, pyFloat, pyRound } from './py.ts';

const BASE = Deno.env.get('RELATORIOS_V3') ?? `${Deno.env.get('HOME')}/Atenvo/relatorios-v3`;
const REF = Deno.env.get('RELATORIO_REF') ?? '';
const existe = (p: string) => { try { Deno.statSync(p); return true; } catch { return false; } };
const ler = (p: string) => JSON.parse(Deno.readTextFileSync(p));
const semBase = !existe(`${BASE}/dados`);

/** diferenças campo a campo (caminho: esperado ≠ obtido) */
function difs(esp: unknown, obt: unknown, caminho = 'J', out: string[] = []): string[] {
  if (Array.isArray(esp) && Array.isArray(obt)) {
    if (esp.length !== obt.length) out.push(`${caminho}: tamanho ${esp.length} ≠ ${obt.length}`);
    for (let i = 0; i < Math.min(esp.length, obt.length); i++) difs(esp[i], obt[i], `${caminho}[${i}]`, out);
  } else if (esp && obt && typeof esp === 'object' && typeof obt === 'object' && !Array.isArray(esp) && !Array.isArray(obt)) {
    const ks = new Set([...Object.keys(esp as object), ...Object.keys(obt as object)]);
    for (const k of ks) {
      const a = (esp as Record<string, unknown>)[k], b = (obt as Record<string, unknown>)[k];
      if (a === undefined || b === undefined) out.push(`${caminho}.${k}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
      else difs(a, b, `${caminho}.${k}`, out);
    }
  } else if (!Object.is(esp, obt)) out.push(`${caminho}: ${JSON.stringify(esp)} ≠ ${JSON.stringify(obt)}`);
  return out;
}
function afirma(cond: boolean, msg: string) { if (!cond) throw new Error(msg); }
function primeiraDif(a: string, b: string): string {
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return `posição ${i} de ${a.length}/${b.length}: esperado «${a.slice(Math.max(0, i - 60), i + 60)}» obtido «${b.slice(Math.max(0, i - 60), i + 60)}»`;
}
const menos7 = (d: string) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - 7); return x.toISOString().slice(0, 10); };
function modeloDoDia(dia: string): Modelo {
  const ant = menos7(dia); const pAnt = `${BASE}/dados/periodo-${ant}-${ant}.json`, dAnt = `${BASE}/dados/dia-${ant}.json`;
  const temAnt = existe(pAnt) && existe(dAnt);
  // o dólar de cada período vai dentro do próprio arquivo do Python (P.dolar); o parâmetro avulso fica nulo
  return montarModelo(ler(`${BASE}/dados/dia-${dia}.json`), ler(`${BASE}/dados/periodo-${dia}-${dia}.json`), temAnt ? ler(dAnt) : null, temAnt ? ler(pAnt) : null, null, new Date());
}
const semPdf = (h: string) => h.replace(/<a class="bt sec2" href="[^"]*" target="_blank" rel="noopener">PDF<\/a>/, '').replace(/<a href="[^"]*" target=_blank rel=noopener>Baixar em PDF<\/a> · /, '');

Deno.test('formatação igual à do Python (empates vão para o par)', () => {
  const casos: Array<[string, string]> = [
    [pyFixed(0.5, 0), '0'], [pyFixed(1.5, 0), '2'], [pyFixed(2.5, 0), '2'], [pyFixed(-2.5, 0), '-2'], [pyFixed(0.125, 2), '0.12'], [pyFixed(0.375, 2), '0.38'],
    [pyFixed(2.675, 2), '2.67'], [pyFixed(1.005, 2), '1.00'], [pyFixed(77.5, 0), '78'], [pyFixed(78.5, 0), '78'], [pyFixed(0.25, 1), '0.2'], [pyFixed(0.35, 1), '0.3'],
    [String(pyRound(-0.4)), '0'], [String(pyRound(113.525, 2)), '113.53'], [String(pyRound(65.825, 2)), '65.83'], [milhar(1234567.891, 2), '1.234.567,89'], [milhar(-1234.5, 0), '-1.234'], [milhar(999.5, 0), '1.000'],
    [pyFloat(12), '12.0'], [pyFloat(0.28), '0.28'],
  ];
  for (const [obt, esp] of casos) afirma(obt === esp, `esperado ${esp}, obtido ${obt}`);
});

for (const dia of ['2026-11-27', '2026-11-28']) {
  Deno.test({ name: `modelo J de ${dia} igual ao do Python (campo a campo, fora "gerado")`, ignore: semBase, fn: () => {
    const esp = ler(`${BASE}/saida/modelo-Relatorio-diario-CAF-${dia}.json`); const obt = JSON.parse(JSON.stringify(modeloDoDia(dia)));
    delete esp.gerado; delete obt.gerado;
    const d = difs(esp, obt);
    afirma(d.length === 0, `${d.length} diferença(s):\n` + d.slice(0, 40).join('\n'));
    afirma(JSON.stringify(Object.keys(esp)) === JSON.stringify(Object.keys(obt)), 'ordem das chaves do modelo diferente');
  } });
}

Deno.test({ name: 'HTML de 28/11 (modelo do Python) igual ao animado do Python fora os dois trechos do PDF', ignore: semBase, fn: () => {
  const J = ler(`${BASE}/saida/modelo-Relatorio-diario-CAF-2026-11-28.json`) as Modelo;
  const esp = semPdf(Deno.readTextFileSync(`${BASE}/saida/Relatorio-diario-CAF-2026-11-28-animado.html`)); const obt = montarHtml(J);
  afirma(esp === obt, primeiraDif(esp, obt));
} });

Deno.test({ name: 'HTML de 28/11 COM link de PDF igual ao animado do Python, byte a byte', ignore: semBase, fn: () => {
  const J = ler(`${BASE}/saida/modelo-Relatorio-diario-CAF-2026-11-28.json`) as Modelo;
  const esp = Deno.readTextFileSync(`${BASE}/saida/Relatorio-diario-CAF-2026-11-28-animado.html`);
  const pdf = /<a class="bt sec2" href="([^"]*)"/.exec(esp)?.[1];
  if (!pdf) return;   // o arquivo do Mac foi regerado sem PDF
  const obt = montarHtml(J, pdf.replaceAll('&amp;', '&'));
  afirma(esp === obt, primeiraDif(esp, obt));
} });

for (const nome of ['Relatorio-diario-CAF-2026-11-27', 'Relatorio-diario-CAF-2026-11-28', 'Relatorio-mensal-CAF-2026-11-11-a-2026-11-27']) {
  Deno.test({ name: `HTML de ${nome} igual ao do Python regerado sem PDF, byte a byte`, ignore: semBase || !REF || !existe(`${REF}/saida/${nome}-animado.html`), fn: () => {
    const esp = Deno.readTextFileSync(`${REF}/saida/${nome}-animado.html`); const obt = montarHtml(ler(`${BASE}/saida/modelo-${nome}.json`) as Modelo);
    afirma(new TextEncoder().encode(esp).length === new TextEncoder().encode(obt).length && esp === obt, primeiraDif(esp, obt));
  } });
}

for (const dia of ['2026-11-27', '2026-11-28']) {
  Deno.test({ name: `ponta a ponta ${dia}: dados do Python → montarModelo → montarHtml = HTML do Python`, ignore: semBase || !REF, fn: () => {
    const py = ler(`${BASE}/saida/modelo-Relatorio-diario-CAF-${dia}.json`);
    const J = modeloDoDia(dia); J.gerado = py.gerado;
    const esp = Deno.readTextFileSync(`${REF}/saida/Relatorio-diario-CAF-${dia}-animado.html`); const obt = montarHtml(J);
    afirma(esp === obt, primeiraDif(esp, obt));
  } });
}
