/** Eixo ajustado aos dados, em dezenas, para as bolhas não se amontoarem no meio. */
export const fit = (values: number[]) => ({ min: Math.max(0, Math.floor((Math.min(...values) - 6) / 10) * 10), max: Math.min(100, Math.ceil((Math.max(...values) + 6) / 10) * 10) });

/** Escolhe quais nomes escrever: percorre por prioridade e pula o que encostaria em outro nome ou sairia pela direita. */
export function pickLabels<T extends { tag: string; label: string }>(list: readonly T[], at: (item: T) => { cx: number; bottom: number }, room = Infinity): ReadonlySet<string> {
  const boxes: { l: number; r: number; t: number; b: number }[] = [];
  const out = new Set<string>();
  for (const g of list) {
    if (out.has(g.tag)) continue;
    const { cx, bottom } = at(g);
    const half = g.label.length * 3.6 + 4;
    const box = { l: cx - half, r: cx + half, t: bottom - 17, b: bottom };
    if (box.r > room || boxes.some((o) => box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t)) continue;
    boxes.push(box);
    out.add(g.tag);
  }
  return out;
}
