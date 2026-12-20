// Formatação de números e texto IGUAL à do Python (relatorio.py / historia.py), para o relatório da nuvem sair
// byte a byte como o do Mac. Puro, sem rede.

/** f'{v:.{c}f}' do Python: arredonda o valor EXATO do double; no empate exato vai para o par (o toFixed do JS sobe). */
export function pyFixed(v: number, c: number): string {
  if (Object.is(v, -0)) return '-' + (0).toFixed(c);
  const longo = Math.abs(v).toFixed(c + 30);
  const ponto = longo.indexOf('.');
  const cauda = longo.slice(ponto + 1 + c);
  if (cauda[0] === '5' && /^0*$/.test(cauda.slice(1))) {
    let inteiro = BigInt(longo.slice(0, ponto + 1 + c).replace('.', ''));
    if (inteiro % 2n === 1n) inteiro += 1n;
    const d = inteiro.toString().padStart(c + 1, '0');
    return (v < 0 ? '-' : '') + (c ? d.slice(0, -c) + '.' + d.slice(-c) : d);
  }
  return v.toFixed(c);
}
/** round(v, casas) do Python (metade para o par, sem zero negativo). */
export function pyRound(v: number, casas = 0): number { return Number(pyFixed(v, casas)) + 0; }
/** f'{v:,.{c}f}' trocando vírgula e ponto: 1.234,5 */
export function milhar(v: number, c = 0): string {
  const s = pyFixed(v, c); const neg = s.startsWith('-'); const [int, frac] = (neg ? s.slice(1) : s).split('.');
  return (neg ? '-' : '') + int.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (frac !== undefined ? ',' + frac : '');
}
/** str() de um float do Python: o inteiro leva ".0" */
export function pyFloat(v: number): string { return Number.isInteger(v) ? v.toFixed(1) : String(v); }
/** html.escape(s, quote=True) */
export function esc(s: unknown): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
}
/** str.capitalize(): primeira maiúscula, o resto minúsculo */
export function capitalize(s: string): string { return s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s; }
/** sum(x or 0 for x in it) */
export function soma(it: Iterable<number | null | undefined>): number { let t = 0; for (const x of it) t = t + (x || 0); return t; }
/** índice do primeiro maior (max(range(n), key=...) do Python) */
export function iMax(vals: number[]): number { let m = 0; for (let i = 1; i < vals.length; i++) if (vals[i] > vals[m]) m = i; return m; }
