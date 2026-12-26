import type { Db } from "../db/index.ts";
import { DAY } from "../config.ts";
import { errorText, logger } from "../log.ts";
import type { RobloxHttp } from "../roblox/http.ts";
import { RobloxError } from "../roblox/http.ts";

const log = logger("importador");

/**
 * Histórico diário anterior à nossa coleta, medido pelo RoWatcher (rowatcher.com) e publicado na API
 * aberta deles, que pede crédito e link. Fica numa tabela separada e aparece sempre identificado:
 * nunca é misturado às leituras próprias.
 */
export const ROWATCHER = {
  id: "rowatcher",
  label: "RoWatcher",
  gameUrl: (universeId: number) => `https://rowatcher.com/games/${universeId}`,
  historyUrl: (universeId: number, days: number) => `https://rowatcher.com/api/v1/games/${universeId}/history.csv?days=${days}`,
};

export interface ImportedDay {
  day: number;
  avg: number | null;
  min: number | null;
  max: number | null;
  visits: number | null;
}

/** Lê o CSV pelo nome das colunas, para sobreviver a mudanças de ordem. */
export function parseHistoryCsv(csv: string): ImportedDay[] {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim() && !line.startsWith("#"));
  const header = lines.shift()?.split(",").map((h) => h.trim().replace(/^"|"$/g, "").toLowerCase()) ?? [];
  const column = (pattern: RegExp) => header.findIndex((h) => pattern.test(h));
  const cols = { day: column(/date|day/), avg: column(/avg|average|mean/), min: column(/low|min/), max: column(/high|max|peak/), visits: column(/visits/) };
  if (cols.day < 0 || (cols.avg < 0 && cols.max < 0)) return [];
  const number = (cells: string[], index: number): number | null => {
    const raw = index < 0 ? "" : (cells[index] ?? "").trim().replace(/^"|"$/g, "");
    const value = raw === "" ? NaN : Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : null;
  };
  return lines.flatMap((line) => {
    const cells = line.split(",");
    const time = Date.parse(`${(cells[cols.day] ?? "").trim().replace(/^"|"$/g, "").slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(time)) return [];
    const row = { day: time / 1000 / DAY, avg: number(cells, cols.avg), min: number(cells, cols.min), max: number(cells, cols.max), visits: number(cells, cols.visits) };
    return row.avg == null && row.max == null ? [] : [row];
  });
}

export async function importHistory(db: Db, http: RobloxHttp, now: number, limit: number, days = 365): Promise<number> {
  const ids = db.all<{ id: number }>(
    `SELECT g.universe_id AS id FROM games g LEFT JOIN import_log l ON l.universe_id = g.universe_id AND l.source = ?
     WHERE g.status = 'active' AND g.playing >= 100 AND l.universe_id IS NULL ORDER BY g.playing DESC LIMIT ?`,
    ROWATCHER.id, limit,
  );
  let imported = 0;
  for (const { id } of ids) {
    try {
      const rows = parseHistoryCsv(await http.getText(ROWATCHER.historyUrl(id, days)));
      db.transaction(() => {
        for (const r of rows) {
          db.run("INSERT OR REPLACE INTO imported_daily(source, universe_id, day, avg, min, max, visits) VALUES (?, ?, ?, ?, ?, ?, ?)", ROWATCHER.id, id, r.day, r.avg, r.min, r.max, r.visits);
        }
        db.run("INSERT OR REPLACE INTO import_log(source, universe_id, fetched_at, days) VALUES (?, ?, ?, ?)", ROWATCHER.id, id, now, rows.length);
      });
      if (rows.length) imported++;
    } catch (error) {
      if (error instanceof RobloxError && error.status === 429) {
        log.info("Cota diária do RoWatcher usada; o restante continua amanhã");
        break;
      }
      if (error instanceof RobloxError && error.status === 404) {
        db.run("INSERT OR REPLACE INTO import_log(source, universe_id, fetched_at, days) VALUES (?, ?, ?, 0)", ROWATCHER.id, id, now);
        continue;
      }
      log.warn(`Histórico do jogo ${id} não importado: ${errorText(error)}`);
    }
  }
  return imported;
}
