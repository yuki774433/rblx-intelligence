import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Analysis } from "./analytics/index.ts";
import { aiReports, buildMeta, gameDetail } from "./analytics/index.ts";
import { TRACKER } from "./collector/import-history.ts";
import { config, DAY, HOUR } from "./config.ts";
import type { Db } from "./db/index.ts";
import { logger } from "./log.ts";
import { packCatalog } from "../../shared/catalog.ts";
import type { PackedHistory } from "../../shared/history.ts";
import { SHARDS, shardOf } from "../../shared/history.ts";
import { toCsv } from "./api/app.ts";

const log = logger("exportação");

function packHistory(db: Db, id: number, now: number, withHours: boolean): PackedHistory {
  const hours = withHours ? db.all<{ hour: number; avg: number }>("SELECT hour, avg FROM hourly WHERE universe_id = ? AND hour > ? ORDER BY hour", id, Math.floor(now / HOUR) - 30 * 24) : [];
  let h: PackedHistory["h"] = null;
  if (hours.length) {
    const start = hours[0]!.hour;
    const values = new Array<number | null>(hours.at(-1)!.hour - start + 1).fill(null);
    for (const r of hours) values[r.hour - start] = Math.round(r.avg);
    h = [start, values];
  }
  const d = db.all<{ day: number; avg: number; min: number; max: number; visits: number | null; hours: number }>("SELECT day, avg, min, max, visits, hours FROM daily WHERE universe_id = ? ORDER BY day", id);
  const i = db.all<{ day: number; avg: number; min: number | null; max: number | null; visits: number | null; readings: number }>(
    "SELECT day, avg, min, max, visits, readings FROM imported_daily WHERE universe_id = ? AND source = ? ORDER BY day", id, TRACKER.id);
  return {
    h, d: d.map((r) => [r.day, Math.round(r.avg), r.min, r.max, r.visits, r.hours]),
    i: i.length ? { source: TRACKER.label, url: TRACKER.url, points: i.map((r) => [r.day, Math.round(r.avg), r.min, r.max, r.visits, r.readings]) } : null,
  };
}

/**
 * Gera o site completo em arquivos: a mesma interface, lendo JSON pronto em vez da API. É o que vai
 * para o GitHub Pages depois de cada coleta.
 */
export function exportSite(db: Db, analysis: Analysis, out: string, version: string): void {
  if (!existsSync(join(config.webDist, "index.html"))) throw new Error("Interface não compilada. Rode antes: npm run build");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(config.webDist, out, { recursive: true });
  const index = join(out, "index.html");
  writeFileSync(index, readFileSync(index, "utf8").replace('data-mode="live"', 'data-mode="static"'));
  writeFileSync(join(out, ".nojekyll"), "");

  const data = join(out, "data");
  mkdirSync(join(data, "detail"), { recursive: true });
  mkdirSync(join(data, "history"), { recursive: true });
  const write = (name: string, value: unknown) => writeFileSync(join(data, name), JSON.stringify(value));
  write("meta.json", buildMeta(db, analysis, "static", version));
  write("catalog.json", packCatalog(analysis.at, analysis.rows));
  write("overview.json", analysis.overview);
  write("genres.json", analysis.genres);
  write("trends.json", analysis.trends);
  write("market.json", analysis.market);
  write("ai-reports.json", aiReports(db));
  writeFileSync(join(data, "jogos.csv"), `\uFEFF${toCsv(analysis.rows)}`);

  const shards = Array.from({ length: SHARDS }, () => ({ detail: {} as Record<number, unknown>, history: {} as Record<number, PackedHistory> }));
  for (const row of analysis.rows) {
    const shard = shards[shardOf(row.id)]!;
    // A linha do jogo já está no catálogo; não precisa ir de novo no detalhe.
    const { row: _row, ...detail } = gameDetail(db, analysis, row.id)!;
    shard.detail[row.id] = detail;
    shard.history[row.id] = packHistory(db, row.id, analysis.at, (row.avg24 ?? row.ccu ?? 0) >= 20);
  }
  shards.forEach((shard, i) => {
    write(`detail/${i}.json`, shard.detail);
    write(`history/${i}.json`, shard.history);
  });
  log.info(`Site com ${analysis.rows.length} jogos gravado em ${out}`, { dias: Math.round((analysis.at - (analysis.rows[0]?.firstSeen ?? analysis.at)) / DAY) });
}
