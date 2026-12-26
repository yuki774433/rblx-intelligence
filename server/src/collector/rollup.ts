import type { Db } from "../db/index.ts";
import { config, DAY, HOUR } from "../config.ts";

/**
 * Resume leituras em horas e horas em dias. As leituras cruas vencem em poucos dias; o resumo
 * diário nunca é apagado, então o histórico longo cabe no banco mesmo com 10.000 jogos.
 */
export function rollup(db: Db, now: number): void {
  const last = Number(db.getMeta("rollup_at") ?? 0);
  const fromHour = Math.floor(Math.max(last - HOUR, 0) / HOUR);
  const fromDay = Math.floor((fromHour * HOUR) / DAY);
  db.transaction(() => {
    db.run(
      `INSERT OR REPLACE INTO hourly(universe_id, hour, n, avg, min, max, visits, favorites)
       SELECT universe_id, ts / ${HOUR}, COUNT(*), AVG(playing), MIN(playing), MAX(playing), MAX(visits), MAX(favorites)
       FROM snapshots WHERE ts >= ? GROUP BY universe_id, ts / ${HOUR}`,
      fromHour * HOUR,
    );
    db.run(
      `INSERT OR REPLACE INTO daily(universe_id, day, hours, avg, min, max, visits, favorites, up_votes, down_votes)
       SELECT h.universe_id, h.hour / 24, COUNT(*), AVG(h.avg), MIN(h.min), MAX(h.max), MAX(h.visits), MAX(h.favorites), g.up_votes, g.down_votes
       FROM hourly h JOIN games g ON g.universe_id = h.universe_id WHERE h.hour >= ? GROUP BY h.universe_id, h.hour / 24`,
      fromDay * 24,
    );
    db.setMeta("rollup_at", String(now));
  });
}

export function prune(db: Db, now: number): void {
  db.transaction(() => {
    db.run("DELETE FROM snapshots WHERE ts < ?", now - config.rawRetentionDays * DAY);
    db.run("DELETE FROM hourly WHERE hour < ?", Math.floor((now - config.hourlyRetentionDays * DAY) / HOUR));
    db.run("DELETE FROM runs WHERE started_at < ?", now - 60 * DAY);
  });
}
