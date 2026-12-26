import type { GameRow } from "./types.ts";

/** Catálogo em colunas: sem repetir o nome dos campos, 10.000 jogos viajam em bem menos bytes. */
export interface PackedCatalog {
  at: number;
  cols: (keyof GameRow)[];
  data: unknown[][];
}

export const CATALOG_COLUMNS: (keyof GameRow)[] = [
  "id", "placeId", "name", "creator", "creatorId", "creatorType", "verified", "icon", "genre", "family", "genres", "themes", "mechanics",
  "og1", "og2", "created", "updated", "maxPlayers", "price", "ccu", "visits", "favorites", "up", "down", "likePct", "peak", "peakAt",
  "importedPeak", "importedPeakDay", "ageDays", "avg24", "g24", "g7", "g30", "gFirst", "gFirstHours", "visits24", "visits7", "vpd",
  "accel", "session", "heat", "momentum", "stage", "charts", "spark", "firstSeen", "lastAt", "historySource", "gImported",
];

export function packCatalog(at: number, rows: readonly GameRow[]): PackedCatalog {
  return { at, cols: CATALOG_COLUMNS, data: rows.map((row) => CATALOG_COLUMNS.map((c) => row[c])) };
}

export function unpackCatalog(packed: PackedCatalog): GameRow[] {
  return packed.data.map((values) => {
    const row: Record<string, unknown> = {};
    packed.cols.forEach((c, i) => (row[c] = values[i]));
    return row as unknown as GameRow;
  });
}
