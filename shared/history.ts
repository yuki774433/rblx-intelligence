import type { GameHistory, HistoryPoint } from "./types.ts";

/** Histórico compacto da versão estática: um arquivo por lote de jogos. */
export interface PackedHistory {
  /** [hora inicial, médias por hora] */
  h: [number, (number | null)[]] | null;
  /** [dia, média, mínimo, máximo, visitas, horas com leitura] */
  d: [number, number, number, number, number | null, number][];
  /** Igual, mas o último número são as leituras do dia. */
  i: { source: string; url: string; points: [number, number, number | null, number | null, number | null, number][] } | null;
}

export const SHARDS = 256;
export const shardOf = (id: number): number => id % SHARDS;

const HOUR = 3600;
const DAY = 86_400;

export const RANGE_DAYS: Record<string, number> = { "24h": 1, "7d": 7, "30d": 30, "90d": 90, "1a": 365, tudo: 3650 };

export function unpackHistory(id: number, range: string, packed: PackedHistory, now: number): GameHistory {
  const days = RANGE_DAYS[range] ?? 30;
  const since = now - days * DAY;
  const point = (t: number, avg: number, min: number | null = null, max: number | null = null, visits: number | null = null): HistoryPoint => ({ t, avg, min, max, visits });
  const own = days <= 30 && packed.h
    ? packed.h[1].flatMap((v, i) => (v == null || (packed.h![0] + i) * HOUR < since ? [] : [point((packed.h![0] + i) * HOUR, v)]))
    : packed.d.filter((d) => d[0] * DAY >= since).map((d) => ({ ...point(d[0] * DAY, d[1], d[2], d[3], d[4]), readings: d[5] }));
  const imported = days >= 7 && packed.i ? packed.i.points.filter((p) => p[0] * DAY >= since).map((p) => ({ ...point(p[0] * DAY, p[1], p[2], p[3], p[4]), readings: p[5] })) : [];
  return {
    id, range, resolution: days <= 30 ? "hour" : "day", own,
    imported: packed.i && imported.length ? { source: packed.i.source, url: packed.i.url, points: imported } : null,
  };
}
