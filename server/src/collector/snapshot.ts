import { DAY } from "../config.ts";
import { errorText, logger } from "../log.ts";
import type { RobloxApi } from "../roblox/api.ts";
import { mapLimit } from "../roblox/http.ts";
import { median, sorted } from "../../../shared/stats.ts";
import type { Store } from "./store.ts";

const log = logger("coleta");

export interface SnapshotResult {
  due: number;
  saved: number;
  missing: number;
  failed: number;
}

/** Lê todos os jogos vencidos e grava uma leitura de cada um com o mesmo horário. */
export async function snapshotDue(api: RobloxApi, store: Store, now: number, limit: number): Promise<SnapshotResult> {
  const due = store.dueGames(now, limit);
  if (!due.length) return { due: 0, saved: 0, missing: 0, failed: 0 };
  const [games, votes] = await Promise.all([api.games(due), api.votes(store.dueVotes(now, due))]);
  store.saveReadings(games.items, new Map(votes.items.map((v) => [v.universeId, v])), now);
  const returned = new Set(games.items.map((g) => g.universeId));
  const failed = new Set(games.failed);
  const missing = due.filter((id) => !returned.has(id) && !failed.has(id));
  store.markMissing(missing, now);
  if (failed.size) log.warn(`${failed.size} jogos ficaram sem leitura neste ciclo; serão tentados no próximo`);
  return { due: due.length, saved: games.items.length, missing: missing.length, failed: failed.size };
}

/** Ícones e capas. Refaz quando o jogo é novo, foi atualizado ou a cópia tem mais de uma semana. */
export async function refreshMedia(api: RobloxApi, store: Store, now: number, limit: number): Promise<number> {
  const ids = store.db
    .all<{ id: number }>(
      `SELECT universe_id AS id FROM games WHERE status = 'active' AND (media_at IS NULL OR media_at < ? OR (updated_at > media_at AND media_at < ?))
       ORDER BY media_at IS NOT NULL, playing DESC LIMIT ?`,
      now - 7 * DAY, now - DAY / 2, limit,
    )
    .map((r) => r.id);
  if (!ids.length) return 0;
  const [icons, thumbs] = await Promise.all([api.icons(ids), api.thumbnails(ids)]);
  store.db.transaction(() => {
    for (const icon of icons.items) store.db.run("UPDATE games SET icon_url = ? WHERE universe_id = ?", icon.url, icon.universeId);
    for (const thumb of thumbs.items) store.db.run("UPDATE games SET thumbs = ? WHERE universe_id = ?", JSON.stringify(thumb.urls), thumb.universeId);
    const failed = new Set([...icons.failed, ...thumbs.failed]);
    for (const id of ids) if (!failed.has(id)) store.db.run("UPDATE games SET media_at = ? WHERE universe_id = ?", now, id);
  });
  return icons.items.length;
}

/** Preços dos passes, só para jogos com público relevante: um pedido por jogo. */
export async function refreshPasses(api: RobloxApi, store: Store, now: number, limit: number): Promise<number> {
  const ids = store.db
    .all<{ id: number }>(
      "SELECT universe_id AS id FROM games WHERE status = 'active' AND playing >= 50 AND (passes_at IS NULL OR passes_at < ?) ORDER BY passes_at IS NOT NULL, playing DESC LIMIT ?",
      now - 14 * DAY, limit,
    )
    .map((r) => r.id);
  const results = await mapLimit(ids, 3, async (id) => {
    const { count, prices } = await api.passes(id);
    const s = sorted(prices);
    store.db.run(
      "UPDATE games SET pass_count = ?, pass_median = ?, pass_min = ?, pass_max = ?, passes_at = ? WHERE universe_id = ?",
      count, median(s) == null ? null : Math.round(median(s)!), s[0] ?? null, s.at(-1) ?? null, now, id,
    );
  });
  const failed = results.filter((r) => r.status === "rejected");
  if (failed.length) log.warn(`Passes: ${failed.length} de ${ids.length} falharam: ${errorText((failed[0] as PromiseRejectedResult).reason)}`);
  return ids.length - failed.length;
}
