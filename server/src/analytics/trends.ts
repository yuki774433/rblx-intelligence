import { DAY } from "../config.ts";
import { clamp, median, percentileRanker, round, sum } from "../../../shared/stats.ts";
import { GENRES, MECHANICS, tagLabel, THEMES } from "../../../shared/taxonomy.ts";
import type { GameRow, GenreStats, NamePattern, TagMove, TrendEpisode, Trends } from "../../../shared/types.ts";
import { TRACTION_CCU } from "../../../shared/thresholds.ts";
import { byMonth } from "./patterns.ts";
import type { DailyPanel } from "./series.ts";
import { sumDaily } from "./series.ts";
import { sinceEarlier } from "./earlier.ts";

const ccuOf = (r: GameRow) => r.avg24 ?? r.ccu ?? 0;

/** Emergentes: jogos novos ou acelerando que ainda não são gigantes. O teto é proposital. */
export const EMERGING_RULE = { minCcu: 30, maxCcu: 8000, maxAgeDays: 150, minMomentum: 60 } as const;

export function findEmerging(rows: readonly GameRow[], limit = 60): number[] {
  return rows
    .filter((r) => {
      const ccu = ccuOf(r);
      if (ccu < EMERGING_RULE.minCcu || ccu > EMERGING_RULE.maxCcu || (r.momentum ?? 0) < EMERGING_RULE.minMomentum) return false;
      const trend = r.g7 ?? r.g24;
      if (trend != null && trend < 0.05) return false;
      // Jogo antigo só entra se estiver mesmo acelerando, não por ser estável.
      return r.ageDays <= EMERGING_RULE.maxAgeDays || (trend != null && trend >= 0.35 && (r.accel ?? 0) >= 1.5);
    })
    .sort((a, b) => (b.momentum ?? 0) - (a.momentum ?? 0) || ccuOf(b) - ccuOf(a))
    .slice(0, limit)
    .map((r) => r.id);
}

function buildMoves(rows: readonly GameRow[]): TagMove[] {
  const active = rows.filter((r) => (r.ccu ?? 0) >= 5);
  const total = sum(active.map(ccuOf)) || 1;
  const newShare = sum(active.filter((r) => r.ageDays <= 90).map(ccuOf)) / total;
  const defs: { tag: string; kind: TagMove["kind"]; label: string; has: (r: GameRow) => boolean }[] = [
    ...GENRES.filter((g) => g.parent).map((g) => ({ tag: g.id, kind: "genre" as const, label: g.label, has: (r: GameRow) => r.genre === g.id })),
    ...THEMES.map((t) => ({ tag: t.id, kind: "theme" as const, label: t.label, has: (r: GameRow) => r.themes.includes(t.id) })),
    ...MECHANICS.map((m) => ({ tag: m.id, kind: "mechanic" as const, label: m.label, has: (r: GameRow) => r.mechanics.includes(m.id) })),
  ];
  const growth = (list: GameRow[], key: "g24" | "g7") => {
    const known = list.filter((r) => r[key] != null && r[key]! > -1);
    const prev = sum(known.map((r) => ccuOf(r) / (1 + r[key]!)));
    return { value: known.length >= 5 && prev > 0 ? round(sum(known.map(ccuOf)) / prev - 1, 4) : null, panel: known.length };
  };
  const moves = defs.flatMap((def): TagMove[] => {
    const list = active.filter(def.has);
    if (list.length < 5) return [];
    const ccu = sum(list.map(ccuOf));
    const entrants = list.filter((r) => r.ageDays >= 14 && r.ageDays <= 180);
    const d1 = growth(list, "g24");
    const d7 = growth(list, "g7");
    return [{
      tag: def.tag, kind: def.kind, label: def.label, games: list.length, ccu: Math.round(ccu), medianCcu: Math.round(median(list.map(ccuOf))!),
      g24: d1.value, g7: d7.value, panel: Math.max(d1.panel, d7.panel),
      novelty: newShare > 0 && ccu > 0 ? round(sum(list.filter((r) => r.ageDays <= 90).map(ccuOf)) / ccu / newShare, 2) : null,
      new90: list.filter((r) => r.ageDays <= 90).length,
      entrantSuccess: entrants.length >= 5 ? round(entrants.filter((r) => ccuOf(r) >= TRACTION_CCU).length / entrants.length, 4) : null,
      heat: 0, top: [...list].sort((a, b) => ccuOf(b) - ccuOf(a)).slice(0, 5).map((r) => r.id),
    }];
  });
  const trendOf = (m: TagMove) => m.g7 ?? m.g24;
  const rankTrend = percentileRanker(moves.map(trendOf).filter((v) => v != null));
  const rankNovelty = percentileRanker(moves.map((m) => m.novelty).filter((v) => v != null));
  const rankEntry = percentileRanker(moves.map((m) => m.entrantSuccess).filter((v) => v != null));
  for (const m of moves) {
    const t = trendOf(m);
    const parts: [number, number][] = [];
    if (t != null) parts.push([0.5, rankTrend(t)]);
    if (m.novelty != null) parts.push([0.3, rankNovelty(m.novelty)]);
    if (m.entrantSuccess != null) parts.push([0.2, rankEntry(m.entrantSuccess)]);
    const weight = sum(parts.map(([w]) => w));
    m.heat = weight ? Math.round(clamp(sum(parts.map(([w, v]) => w * v)) / weight, 0, 1) * 100) : 50;
  }
  return moves.sort((a, b) => b.heat - a.heat);
}

function smooth(points: readonly [number, number][], window = 7): number[] {
  return points.map((_, i) => {
    const slice = points.slice(Math.max(0, i - window + 1), i + 1);
    return sum(slice.map((p) => p[1])) / slice.length;
  });
}

/**
 * Ondas passadas de um gênero ou tema: começa quando a parte dele no mercado sobe 25% acima do piso
 * recente e termina quando devolve metade do ganho.
 */
export function findEpisodes(tag: string, label: string, series: readonly [number, number][], market: readonly [number, number][]): TrendEpisode[] {
  if (series.length < 21 || series.length !== market.length) return [];
  const own = smooth(series);
  const all = smooth(market);
  const share = own.map((v, i) => (all[i]! > 0 ? v / all[i]! : 0));
  const episodes: TrendEpisode[] = [];
  let open: { start: number; floor: number; peak: number; peakAt: number } | null = null;
  const close = (end: number, finished: boolean) => {
    if (open && open.peakAt - open.start >= 2) {
      episodes.push({
        tag, label, started: series[open.start]![0], peakDay: series[open.peakAt]![0], ended: finished ? series[end]![0] : null,
        days: end - open.start, peakGrowth: round(open.peak / open.floor - 1, 3),
      });
    }
    open = null;
  };
  for (let i = 7; i < share.length; i++) {
    const value = share[i]!;
    if (!open) {
      const floor = Math.min(...share.slice(Math.max(6, i - 14), i + 1));
      if (floor > 0.0005 && value >= floor * 1.25) open = { start: i, floor, peak: value, peakAt: i };
      continue;
    }
    if (value > open.peak) {
      open.peak = value;
      open.peakAt = i;
    } else if (value < open.floor + (open.peak - open.floor) * 0.5) close(i, true);
  }
  if (open) close(share.length - 1, false);
  return episodes;
}

/**
 * Público do jogo como se todo dia tivesse o tamanho de um dia típico do mercado. Tira o efeito de fim
 * de semana, de férias e da hora em que a leitura caiu, que mexem com todos os jogos ao mesmo tempo.
 */
export function againstMarket(panel: DailyPanel, market: readonly [number, number][]): (id: number) => ReadonlyMap<number, number> {
  const typical = median(market.map((p) => p[1])) ?? 0;
  const factor = new Map(market.map(([t, v]) => [t / DAY, v > 0 ? typical / v : 1]));
  return (id) => new Map([...(panel.games.get(id) ?? [])].map(([day, v]) => [day, v * (factor.get(day) ?? 1)]));
}

/** Dias entre a primeira e a última vez que o jogo ficou acima de metade do próprio pico. */
export function daysAboveHalf(days: ReadonlyMap<number, number>): { days: number; finished: boolean } | null {
  if (days.size < 30) return null;
  const sortedDays = [...days].sort((a, b) => a[0] - b[0]);
  const peak = Math.max(...sortedDays.map((d) => d[1]));
  if (peak < 200) return null;
  const above = sortedDays.filter((d) => d[1] >= peak / 2);
  const end = above.at(-1)![0];
  return { days: end - above[0]![0] + 1, finished: sortedDays.at(-1)![0] - end >= 7 };
}

export function buildTrends(rows: readonly GameRow[], genres: readonly GenreStats[], patterns: NamePattern[], panel: DailyPanel, now: number): Trends {
  const active = rows.filter((r) => (r.ccu ?? 0) >= 5);
  const market = sumDaily(panel, panel.games.keys());
  const relative = againstMarket(panel, market.points);
  const moves = buildMoves(rows);
  const groups: { tag: string; ids: number[] }[] = [
    ...GENRES.map((g) => ({ tag: g.id, ids: rows.filter((r) => r.genre === g.id || r.family === g.id).map((r) => r.id) })),
    ...THEMES.map((t) => ({ tag: t.id, ids: rows.filter((r) => r.themes.includes(t.id)).map((r) => r.id) })),
  ];
  const tagSeries: Trends["tagSeries"] = [];
  const episodes: TrendEpisode[] = [];
  for (const { tag, ids } of groups) {
    const { points, games } = sumDaily(panel, ids);
    if (games < 5 || points.length < 5) continue;
    tagSeries.push({ tag, label: tagLabel(tag), games, points: points.map(([t, v], i) => [t, market.points[i]![1] > 0 ? round(v / market.points[i]![1], 5) : 0]) });
    episodes.push(...findEpisodes(tag, tagLabel(tag), points, market.points));
  }
  const lifetimes = genres
    .filter((g) => g.active >= 8)
    .map((g) => {
      const spans = rows.filter((r) => r.genre === g.tag || r.family === g.tag).map((r) => daysAboveHalf(relative(r.id))).filter((s) => s !== null);
      const finished = spans.filter((s) => s.finished);
      return {
        tag: g.tag, label: g.label, games: spans.length, finished: finished.length,
        medianDaysAboveHalf: finished.length >= 5 ? Math.round(median(finished.map((s) => s.days))!) : null,
        durability: g.durability, medianAgeTop: g.medianAgeTop,
      };
    });
  return {
    generatedAt: now,
    emerging: findEmerging(rows),
    moves,
    patterns,
    episodes: episodes.sort((a, b) => Number(a.ended !== null) - Number(b.ended !== null) || b.peakGrowth - a.peakGrowth).slice(0, 60),
    lifetimes,
    creationWaves: genres.filter((g) => g.active >= 8).map((g) => ({
      tag: g.tag, label: g.label, months: byMonth(active.filter((r) => r.genre === g.tag || r.family === g.tag), now),
    })),
    tagSeries,
    since: sinceEarlier(rows),
  };
}

