import { mean } from "./stats.ts";
import type { GameHistory } from "./types.ts";

/**
 * Compara um período fechado com o anterior de mesmo tamanho, dia da semana contra dia da semana.
 * Só entram na conta os dias bem medidos dos dois lados.
 */

const DAY = 86_400;
const OWN_HOURS = 18;
const IMPORTED_READINGS = 12;

interface Day {
  avg: number;
  max: number | null;
  visits: number | null;
  reliable: boolean;
}

export interface PeriodPoint {
  day: number;
  current: number | null;
  previousDay: number;
  previous: number | null;
  /** Os dois dias têm leituras suficientes para comparar. */
  paired: boolean;
}

export interface PeriodComparison {
  days: number;
  points: PeriodPoint[];
  paired: number;
  avg: { current: number; previous: number } | null;
  peak: { current: number; previous: number } | null;
  /** Visitas ganhas. O contador é exato, então vale mesmo com poucas leituras no dia. */
  visits: { current: number; previous: number } | null;
}

/** Média de cada dia, com a coleta própria na frente da importada e a marca de quem tem leituras suficientes. */
export function byDay(history: GameHistory): Map<number, Day> {
  const days = new Map<number, Day>();
  for (const p of history.imported?.points ?? []) {
    days.set(Math.floor(p.t / DAY), { avg: p.avg, max: p.max, visits: p.visits, reliable: (p.readings ?? 0) >= IMPORTED_READINGS });
  }
  for (const p of history.own) {
    const day = Math.floor(p.t / DAY);
    const reliable = (p.readings ?? 0) >= OWN_HOURS;
    if (reliable || !days.has(day)) days.set(day, { avg: p.avg, max: p.max, visits: p.visits, reliable });
  }
  return days;
}

export function comparePeriods(history: GameHistory, days: number, now: number): PeriodComparison {
  const series = byDay(history);
  const last = Math.floor(now / DAY) - 1;
  const points = Array.from({ length: days }, (_, i): PeriodPoint => {
    const day = last - days + 1 + i;
    const a = series.get(day);
    const b = series.get(day - days);
    return { day, current: a?.avg ?? null, previousDay: day - days, previous: b?.avg ?? null, paired: a?.reliable === true && b?.reliable === true };
  });
  const both = points.filter((p) => p.paired);
  const enough = both.length >= Math.ceil(days / 2);
  const peak = (pick: (p: PeriodPoint) => number) => {
    const known = both.map((p) => series.get(pick(p))!.max).filter((v): v is number => v != null);
    return known.length ? Math.max(...known) : null;
  };
  const gained = (from: number, to: number) => {
    const a = series.get(from)?.visits;
    const b = series.get(to)?.visits;
    return a != null && b != null && b >= a ? b - a : null;
  };
  const [peakNow, peakBefore] = [peak((p) => p.day), peak((p) => p.previousDay)];
  const [visitsNow, visitsBefore] = [gained(last - days, last), gained(last - 2 * days, last - days)];
  return {
    days, points, paired: both.length,
    avg: enough ? { current: mean(both.map((p) => p.current!)), previous: mean(both.map((p) => p.previous!)) } : null,
    peak: enough && peakNow != null && peakBefore != null ? { current: peakNow, previous: peakBefore } : null,
    visits: visitsNow != null && visitsBefore != null ? { current: visitsNow, previous: visitsBefore } : null,
  };
}
