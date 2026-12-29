/** Estatística básica, sem dependências, usada no servidor e na interface. */

export function quantile(sorted: readonly number[], q: number): number | null {
  if (sorted.length === 0) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const a = sorted[lo]!;
  const b = sorted[Math.min(lo + 1, sorted.length - 1)]!;
  return a + (b - a) * (pos - lo);
}

export function sorted(values: Iterable<number>): number[] {
  return Array.from(values).sort((a, b) => a - b);
}

export function median(values: Iterable<number>): number | null {
  return quantile(sorted(values), 0.5);
}

export function sum(values: Iterable<number>): number {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

export function mean(values: readonly number[]): number {
  return sum(values) / values.length;
}

/** Função de percentil: devolve a posição (0 a 1) de um valor na distribuição, com empates no meio. */
export function percentileRanker(values: Iterable<number>): (v: number) => number {
  const s = sorted(values);
  const n = s.length;
  return (v) => {
    if (n === 0) return 0.5;
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (s[mid]! < v) lo = mid + 1;
      else hi = mid;
    }
    const below = lo;
    hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (s[mid]! <= v) lo = mid + 1;
      else hi = mid;
    }
    return (below + (lo - below) / 2) / n;
  };
}

/** Limite inferior de Wilson (95%): evita que 3 curtidas de 3 pareçam 100% de aprovação. */
export function wilsonLower(success: number, total: number, z = 1.96): number {
  if (total <= 0) return 0;
  const p = success / total;
  const z2 = z * z;
  const centre = p + z2 / (2 * total);
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total);
  return Math.max(0, (centre - margin) / (1 + z2 / total));
}

/** Diferença entre duas proporções com intervalo de Newcombe (95%), estável em amostras pequenas. */
export function proportionDiff(a: number, na: number, b: number, nb: number): { diff: number; lo: number; hi: number } {
  if (na === 0 || nb === 0) return { diff: 0, lo: -1, hi: 1 };
  const pa = a / na;
  const pb = b / nb;
  const la = wilsonLower(a, na);
  const ua = 1 - wilsonLower(na - a, na);
  const lb = wilsonLower(b, nb);
  const ub = 1 - wilsonLower(nb - b, nb);
  const diff = pa - pb;
  return {
    diff,
    lo: diff - Math.sqrt((pa - la) ** 2 + (ub - pb) ** 2),
    hi: diff + Math.sqrt((ua - pa) ** 2 + (pb - lb) ** 2),
  };
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function round(v: number, digits = 0): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

export function roundOrNull(v: number | null | undefined, digits = 0): number | null {
  return v == null || !Number.isFinite(v) ? null : round(v, digits);
}
