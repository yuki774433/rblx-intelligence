import type { Db } from "../db/index.ts";
import { DAY, HOUR } from "../config.ts";
import { median, round, sum } from "../../../shared/stats.ts";
import type { GameRow, Overview, Trends } from "../../../shared/types.ts";
import type { DailyPanel } from "./series.ts";
import { marketHourly, sumDaily } from "./series.ts";

const ccuOf = (r: GameRow) => r.avg24 ?? r.ccu ?? 0;
/** Abaixo disso, uma dúzia de amigos entrando já viraria "maior alta do dia". */
const MOVER_MIN_CCU = 100;

function movers(rows: readonly GameRow[], direction: 1 | -1): number[] {
  const trend = (r: GameRow) => r.g24 ?? r.g7;
  return rows
    .filter((r) => Math.max(ccuOf(r), ccuOf(r) / (1 + Math.max(trend(r) ?? 0, -0.95))) >= MOVER_MIN_CCU && trend(r) != null && trend(r)! * direction > 0.03)
    .sort((a, b) => (trend(b)! - trend(a)!) * direction)
    .slice(0, 30)
    .map((r) => r.id);
}

/** Salto repentino: última leitura muito acima do normal do próprio jogo naquele horário do dia. */
function findSpikes(db: Db, rows: readonly GameRow[], now: number): Overview["spikes"] {
  const hour = Math.floor(now / HOUR);
  const usual = new Map<number, number[]>();
  for (const r of db.all<{ id: number; avg: number }>(
    `SELECT universe_id AS id, avg FROM hourly WHERE hour > ?1 - 24 * 8 AND hour < ?1 - 12 AND ABS((hour % 24) - (?1 % 24)) <= 1`, hour,
  )) {
    const list = usual.get(r.id);
    if (list) list.push(r.avg);
    else usual.set(r.id, [r.avg]);
  }
  return rows
    .flatMap((r) => {
      const history = usual.get(r.id);
      if (!history || history.length < 4 || (r.ccu ?? 0) < 150 || now - (r.lastAt ?? 0) > 3 * HOUR) return [];
      const normal = median(history)!;
      const spread = median(history.map((v) => Math.abs(v - normal)))! * 1.4826;
      const ratio = r.ccu! / Math.max(normal, 1);
      return ratio >= 1.5 && r.ccu! - normal > 4 * Math.max(spread, normal * 0.05) ? [{ id: r.id, ratio: round(ratio, 2), now: r.ccu!, usual: Math.round(normal), at: r.lastAt! }] : [];
    })
    .sort((a, b) => b.ratio - a.ratio)
    .slice(0, 20);
}

function hourOfDay(points: Overview["market"]): Overview["hourOfDay"] {
  const days = new Map<number, { t: number; ccu: number }[]>();
  for (const p of points) {
    const day = Math.floor(p.t / DAY);
    const list = days.get(day);
    if (list) list.push(p);
    else days.set(day, [p]);
  }
  const complete = [...days.values()].filter((d) => d.length >= 22);
  if (complete.length < 3) return null;
  const ratios = new Map<number, number[]>();
  for (const day of complete) {
    const mean = sum(day.map((p) => p.ccu)) / day.length;
    for (const p of day) {
      const h = Math.floor((p.t % DAY) / HOUR);
      ratios.set(h, [...(ratios.get(h) ?? []), p.ccu / mean]);
    }
  }
  return Array.from({ length: 24 }, (_, h) => ({ h, ratio: round(median(ratios.get(h) ?? [1])!, 4) }));
}

function growth(rows: readonly GameRow[], key: "g24" | "g7"): { value: number | null; panel: number } {
  const known = rows.filter((r) => r[key] != null && r[key]! > -1 && ccuOf(r) > 0);
  const prev = sum(known.map((r) => ccuOf(r) / (1 + r[key]!)));
  return { value: known.length >= 30 && prev > 0 ? round(sum(known.map(ccuOf)) / prev - 1, 4) : null, panel: known.length };
}

export function buildOverview(db: Db, rows: readonly GameRow[], trends: Trends, panel: DailyPanel, now: number): Overview {
  const ranked = [...rows].sort((a, b) => (b.ccu ?? 0) - (a.ccu ?? 0));
  const total = sum(rows.map((r) => r.ccu ?? 0));
  const share = (from: number, to: number) => (total ? round(sum(ranked.slice(from, to).map((r) => r.ccu ?? 0)) / total, 4) : 0);
  const market = marketHourly(db, now);
  const long = sumDaily(panel, panel.games.keys());
  const longDays = long.points.filter(([t]) => panel.reliable.has(t / DAY));
  const d1 = growth(rows, "g24");
  const d7 = growth(rows, "g7");
  const visits = rows.map((r) => r.visits24).filter((v) => v != null);
  const bucket = (defs: { label: string; lo: number; hi: number }[], pick: (r: GameRow) => number) =>
    defs.map(({ label, lo, hi }) => {
      const list = rows.filter((r) => pick(r) >= lo && pick(r) < hi && r.ccu != null);
      return { label, games: list.length, ccu: sum(list.map((r) => r.ccu!)) };
    });
  return {
    generatedAt: now,
    totals: {
      games: rows.length, active: rows.filter((r) => (r.ccu ?? 0) >= 5).length, ccu: total,
      visits24: visits.length >= rows.length * 0.5 ? sum(visits) : null,
      newGames7: rows.filter((r) => r.ageDays <= 7).length,
      creators: new Set(rows.map((r) => `${r.creatorType}${r.creatorId}`)).size,
      genres: new Set(rows.map((r) => r.genre).filter(Boolean)).size,
    },
    market: market.points, marketPanel: market.panel,
    marketLong: longDays.length >= 5 ? longDays.map(([t, ccu]) => ({ t, ccu })) : [], marketLongPanel: long.games,
    g24: d1.value, panel24: d1.panel, g7: d7.value, panel7: d7.panel,
    gainers: movers(rows, 1), losers: movers(rows, -1), emerging: trends.emerging.slice(0, 24),
    spikes: findSpikes(db, rows, now),
    concentration: { top10: share(0, 10), top50: share(10, 50), top100: share(50, 100), rest: share(100, ranked.length) },
    ageMix: bucket([
      { label: "Até 30 dias", lo: 0, hi: 30 }, { label: "1 a 3 meses", lo: 30, hi: 90 }, { label: "3 a 12 meses", lo: 90, hi: 365 },
      { label: "1 a 3 anos", lo: 365, hi: 1095 }, { label: "Mais de 3 anos", lo: 1095, hi: Infinity },
    ], (r) => r.ageDays).map(({ label, games, ccu }) => ({ bucket: label, games, ccu })),
    ccuBuckets: bucket([
      { label: "0 a 4", lo: 0, hi: 5 }, { label: "5 a 49", lo: 5, hi: 50 }, { label: "50 a 499", lo: 50, hi: 500 },
      { label: "500 a 4.999", lo: 500, hi: 5000 }, { label: "5 mil a 49 mil", lo: 5000, hi: 50_000 }, { label: "50 mil ou mais", lo: 50_000, hi: Infinity },
    ], (r) => r.ccu ?? 0),
    hourOfDay: hourOfDay(market.points),
  };
}
