import { median, percentileRanker } from "../../../shared/stats.ts";
import { TRACTION_CCU } from "../../../shared/thresholds.ts";
import type { GameRow, GenreStats, Insight, MarketReport } from "../../../shared/types.ts";

/**
 * Explica por que um jogo está indo bem ou mal comparando-o com o próprio gênero. Regras fixas sobre
 * números medidos: nenhuma frase sai sem a comparação que a sustenta.
 */

const DAY = 86_400;
const ccuOf = (r: GameRow) => r.avg24 ?? r.ccu ?? 0;
const num = (v: number, digits = 0) => v.toLocaleString("pt-BR", { maximumFractionDigits: digits });
const pct = (v: number) => `${num(v * 100)}%`;
const top = (p: number) => `${Math.max(1, Math.round((1 - p) * 100))}%`;

export function buildInsights(row: GameRow, peers: readonly GameRow[], genre: GenreStats | undefined, market: MarketReport, now: number): Insight[] {
  const out: Insight[] = [];
  const add = (kind: Insight["kind"], title: string, detail: string, provenance: Insight["provenance"] = "analysis") => out.push({ kind, title, detail, provenance });
  const label = genre?.label ?? "gênero";
  const active = peers.filter((r) => (r.ccu ?? 0) >= 5);
  const enough = active.length >= 12;
  const rank = (pick: (r: GameRow) => number | null) => {
    const value = pick(row);
    if (value == null || !enough) return null;
    const known = active.map(pick).filter((v): v is number => v != null);
    return known.length >= 12 ? { value, p: percentileRanker(known)(value), median: [...known].sort((a, b) => a - b)[known.length >> 1]! } : null;
  };

  const audience = rank(ccuOf);
  if (audience && audience.p >= 0.9) add("forca", `Entre os ${top(audience.p)} maiores de ${label}`, `Segura ${num(audience.value)} jogadores; o jogo mediano do gênero tem ${num(audience.median)}.`);

  const like = rank((r) => r.likePct);
  if (like) {
    const compare = `${num(like.value, 1)}% de aprovação contra ${num(like.median, 1)}% na mediana de ${label}.`;
    if (like.p >= 0.75) add("forca", "Jogadores aprovam mais que o normal", compare);
    else if (like.p <= 0.25) add("risco", "Aprovação abaixo do gênero", `${compare} Costuma indicar frustração com bugs, monetização ou promessa do ícone que o jogo não cumpre.`);
  }

  const session = rank((r) => r.session);
  if (session) {
    const compare = `Cerca de ${num(session.value)} min por visita, contra ${num(session.median)} min no gênero (estimativa por jogadores simultâneos e visitas do dia).`;
    if (session.p >= 0.75) add("forca", "Sessões longas", `${compare} Quem entra fica, e isso sustenta o público com menos visitas.`);
    else if (session.p <= 0.25) add("risco", "Sessões curtas", `${compare} O jogo depende de atrair muita gente nova o tempo todo.`);
  }

  if (row.accel != null && row.ageDays >= 30) {
    if (row.accel >= 2) add("forca", "Ritmo de visitas acima da própria história", `Ganhou ${num(row.visits24!)} visitas em 24 h, ${num(row.accel, 1)}x a média diária da vida do jogo.`, "calculated");
    else if (row.accel <= 0.4) add("risco", "Longe do melhor momento", `O ritmo de hoje é ${pct(row.accel)} da média diária da vida do jogo.`, "calculated");
  }

  const trend = row.g7 ?? row.g24;
  const window = row.g7 != null ? "na semana" : "em 24 h";
  if (trend != null && Math.abs(trend) >= 0.1) {
    // Contra o jogo típico, e não contra a soma do gênero: num gênero com um líder enorme a soma é o próprio líder.
    const others = active.filter((r) => r.id !== row.id).map((r) => (row.g7 != null ? r.g7 : r.g24)).filter((v): v is number => v != null);
    const typical = others.length >= 8 ? median(others) : null;
    const versus = typical == null ? "" : ` O jogo típico de ${label} variou ${typical > 0 ? "+" : ""}${pct(typical)}.`;
    const alone = typical != null && Math.sign(trend - typical) === Math.sign(trend) && Math.abs(trend - typical) >= Math.max(0.1, Math.abs(typical) / 2);
    const alike = typical != null && !alone && Math.sign(typical) === Math.sign(trend);
    add(trend > 0 ? "forca" : "risco", `${trend > 0 ? "Alta" : "Queda"} de ${pct(Math.abs(trend))} ${window}`, `${trend > 0 ? "Subiu" : "Caiu"} em horários comparáveis.${versus}${alone ? " O movimento é do jogo, não do gênero." : alike ? " O gênero foi junto." : ""}`);
  }

  const days = (now - row.updated) / DAY;
  const fresh = active.filter((r) => now - r.updated <= 7 * DAY).length / Math.max(active.length, 1);
  if (days <= 7) add("contexto", days < 1 ? "Atualizado nas últimas 24 h" : `Atualizado há ${Math.round(days) === 1 ? "1 dia" : `${Math.round(days)} dias`}`, enough ? `${pct(fresh)} dos jogos ativos de ${label} foram atualizados nos últimos 7 dias.` : "Atualização recente costuma puxar jogadores de volta.");
  else if (days >= 60) add("risco", `Sem atualização há ${Math.round(days)} dias`, enough ? `${pct(fresh)} dos concorrentes ativos atualizaram na última semana.` : "Jogos parados tendem a perder espaço nas recomendações.");

  if (row.ageDays <= 90 && ccuOf(row) >= TRACTION_CCU && genre?.entrantSuccess != null && genre.entrantCount >= 5) {
    add("forca", "Lançamento acima da média", `Tem ${Math.round(row.ageDays)} dias e já passou de ${TRACTION_CCU} jogadores. Dos lançamentos de ${label} na base, ${pct(genre.entrantSuccess)} chegaram lá.`);
  }

  const lifts = new Map(market.lifts.filter((l) => l.kind === "mechanic" && l.significant && l.diff > 0).map((l) => [l.tag, l]));
  const strong = row.mechanics.flatMap((m) => lifts.get(m) ?? []).sort((a, b) => b.diff - a.diff).slice(0, 3);
  if (strong.length) {
    add("contexto", "Usa mecânicas comuns entre vencedores", strong.map((l) => `${l.label} aparece em ${pct(l.pWin)} dos vencedores e ${pct(l.pLose)} dos demais`).join("; ") + ". É associação, não prova de causa.");
  }

  if (genre?.top3Share != null && genre.top3Share >= 0.6 && genre.active >= 8) {
    const position = genre.top.indexOf(row.id);
    if (position >= 0 && position < 3) add("contexto", "Um dos donos do gênero", `Os 3 maiores somam ${pct(genre.top3Share)} do público de ${label}.`);
    else add("risco", "Gênero dominado por poucos", `Os 3 maiores somam ${pct(genre.top3Share)} do público de ${label}.`);
  }

  const missing = market.lifts.filter((l) => l.kind === "mechanic" && l.significant && l.diff >= 0.08 && !row.mechanics.includes(l.tag)).slice(0, 2);
  if (missing.length && enough) {
    add("hipotese", "O que testar", `A descrição não menciona ${missing.map((l) => l.label.toLowerCase()).join(" nem ")}, mais comum entre vencedores. Vale checar se cabe no jogo.`, "hypothesis");
  }
  if (row.stage === "nascente" && genre) {
    add("hipotese", "O que observar", genre.durability != null && genre.durability < 0.2
      ? `${label} tem pouco público em jogos com mais de 1 ano. A aposta é que a onda seja curta.`
      : `Se mantiver a alta por mais duas semanas, tende a virar referência em ${label}.`, "hypothesis");
  }
  const order = { forca: 0, risco: 1, contexto: 2, hipotese: 3 } as const;
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

/** Concorrentes diretos: mesmo gênero ou família, com temas, mecânicas e nome parecidos. */
export function findSimilar(row: GameRow, family: readonly GameRow[], limit = 8): number[] {
  const words = new Set(row.name.toLowerCase().match(/\p{L}{3,}/gu) ?? []);
  const overlap = (a: readonly string[], b: readonly string[]) => (a.length && b.length ? a.filter((x) => b.includes(x)).length / Math.sqrt(a.length * b.length) : 0);
  return family
    .filter((r) => r.id !== row.id && (r.ccu ?? 0) >= 5)
    .map((r) => {
      const names = r.name.toLowerCase().match(/\p{L}{3,}/gu) ?? [];
      const score = (r.genre === row.genre ? 1 : 0) + overlap(row.themes, r.themes) + overlap(row.mechanics, r.mechanics) * 0.8 + names.filter((w) => words.has(w)).length * 0.35 + Math.log10((r.ccu ?? 0) + 1) * 0.12;
      return { id: r.id, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => r.id);
}

