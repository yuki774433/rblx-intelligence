import type { Db } from "../db/index.ts";
import { config, DAY, HOUR } from "../config.ts";
import { errorText, logger } from "../log.ts";
import type { GameInfo, RobloxApi } from "../roblox/api.ts";
import { mapLimit } from "../roblox/http.ts";
import type { NamePattern } from "../../../shared/types.ts";
import { SEED_KEYWORDS } from "./keywords.ts";
import type { Store } from "./store.ts";

const log = logger("descoberta");
const PARALLEL = 3;

/** Um jogo entra na base se tem gente jogando, se já teve público ou se acabou de nascer. */
export function worthTracking(game: GameInfo, now: number): boolean {
  const young = now - game.createdAt < 30 * DAY;
  return game.playing >= 5 || (game.visits ?? 0) >= 10_000 || (young && game.playing >= 1);
}

/** Lê as listas oficiais. A posição de cada jogo fica guardada: entrar numa lista é sinal de tração. */
export async function readCharts(api: RobloxApi, store: Store, now: number, full: boolean): Promise<number> {
  const lists = await api.charts();
  if (full) {
    // O celular mostra listas diferentes das do computador.
    const phone = await api.charts("phone").catch(() => []);
    for (const list of phone) if (!lists.some((l) => l.sortId === list.sortId)) lists.push(list);
  }
  const results = await mapLimit(lists, PARALLEL, async (list) => {
    const complete = await api.chartContent(list.sortId).catch((error: unknown) => {
      log.warn(`Lista ${list.sortId} veio só com o começo: ${errorText(error)}`);
      return [];
    });
    const games = complete.length > list.games.length ? complete : list.games;
    const unique = [...new Map(games.map((g) => [g.universeId, g])).values()];
    store.saveChart(list.sortId, list.label, unique.map((g) => g.universeId), now);
    return store.addCandidates(`lista:${list.sortId}`, unique, now);
  });
  return results.reduce((n, r) => n + (r.status === "fulfilled" ? r.value : 0), 0);
}

function nextKeywords(db: Db, limit: number): string[] {
  const patterns = db.getDocument<NamePattern[]>("name-patterns")?.value ?? [];
  // Padrões de nome que estão surgindo furam a fila: é onde nascem os próximos clones.
  const hot = patterns.filter((p) => p.phase !== "esfriando").slice(0, 40).map((p) => p.pattern);
  const seen = new Map(db.all<{ keyword: string; last_run: number }>("SELECT keyword, last_run FROM keyword_log").map((r) => [r.keyword, r.last_run]));
  const age = (k: string) => seen.get(k) ?? 0;
  const pool = [...new Set([...hot, ...SEED_KEYWORDS])];
  return pool.sort((a, b) => age(a) - age(b)).slice(0, limit);
}

async function searchKeywords(api: RobloxApi, store: Store, now: number, limit: number, pages: number): Promise<number> {
  const keywords = nextKeywords(store.db, limit);
  const results = await mapLimit(keywords, PARALLEL, async (keyword) => {
    const found = await api.search(keyword, pages);
    const fresh = store.addCandidates(`busca:${keyword}`, found, now);
    store.db.run(
      "INSERT INTO keyword_log(keyword, last_run, found, fresh) VALUES (?, ?, ?, ?) ON CONFLICT(keyword) DO UPDATE SET last_run = excluded.last_run, found = excluded.found, fresh = excluded.fresh",
      keyword, now, found.length, fresh,
    );
    return fresh;
  });
  return tally("busca", results);
}

async function followRecommendations(api: RobloxApi, store: Store, now: number, limit: number): Promise<number> {
  // Prioriza jogos novos com público: os recomendados deles tendem a ser do mesmo nicho emergente.
  const seeds = store.db.all<{ id: number }>(
    `SELECT universe_id AS id FROM games WHERE status = 'active' AND playing >= 20 AND (recs_at IS NULL OR recs_at < ?)
     ORDER BY recs_at IS NOT NULL, (created_at > ?) DESC, playing DESC LIMIT ?`,
    now - 7 * DAY, now - 120 * DAY, limit,
  );
  const results = await mapLimit(seeds, PARALLEL, async ({ id }) => {
    const found = await api.recommendations(id);
    store.db.run("UPDATE games SET recs_at = ? WHERE universe_id = ?", now, id);
    return store.addCandidates("recomendado", found, now);
  });
  return tally("recomendações", results);
}

async function followCreators(api: RobloxApi, store: Store, now: number, limit: number): Promise<number> {
  const creators = store.db.all<{ type: "User" | "Group"; id: number }>(
    `SELECT g.creator_type AS type, g.creator_id AS id FROM games g
     LEFT JOIN creators c ON c.creator_type = g.creator_type AND c.creator_id = g.creator_id
     WHERE g.status = 'active' AND g.creator_id > 1 AND (c.checked_at IS NULL OR c.checked_at < ?)
     GROUP BY g.creator_type, g.creator_id HAVING MAX(g.playing) >= 200
     ORDER BY c.checked_at IS NOT NULL, MAX(g.playing) DESC LIMIT ?`,
    now - 3 * DAY, limit,
  );
  const results = await mapLimit(creators, PARALLEL, async ({ type, id }) => {
    const ids = await api.creatorGames(type, id);
    store.db.run("INSERT INTO creators(creator_type, creator_id, checked_at) VALUES (?, ?, ?) ON CONFLICT(creator_type, creator_id) DO UPDATE SET checked_at = excluded.checked_at", type, id, now);
    return store.addCandidates("mesmo criador", ids.map((universeId) => ({ universeId, playing: null })), now);
  });
  return tally("criadores", results);
}

function tally(label: string, results: PromiseSettledResult<number>[]): number {
  const failed = results.filter((r) => r.status === "rejected");
  if (failed.length) log.warn(`${failed.length} de ${results.length} consultas de ${label} falharam: ${errorText((failed[0] as PromiseRejectedResult).reason)}`);
  return results.reduce((n, r) => n + (r.status === "fulfilled" ? r.value : 0), 0);
}

export interface DiscoveryOptions {
  keywords: number;
  pages: number;
  recommendations: number;
  creators: number;
}

export async function discover(api: RobloxApi, store: Store, now: number, options: DiscoveryOptions): Promise<number> {
  const fresh =
    (await searchKeywords(api, store, now, options.keywords, options.pages)) +
    (await followRecommendations(api, store, now, options.recommendations)) +
    (await followCreators(api, store, now, options.creators));
  log.info(`${fresh} jogos desconhecidos encontrados`);
  return fresh;
}

/** Lê a ficha dos candidatos e coloca na base os que valem acompanhar. */
export async function admitCandidates(api: RobloxApi, store: Store, now: number, limit: number): Promise<number> {
  const room = config.maxGames - store.countGames();
  if (room < limit) store.makeRoom(limit - Math.max(room, 0), now);
  const slots = Math.min(limit, config.maxGames - store.countGames());
  if (slots <= 0) return 0;
  const ids = store.takeCandidates(slots);
  if (!ids.length) return 0;
  const { items, failed } = await api.games(ids);
  const good = items.filter((g) => worthTracking(g, now));
  const goodIds = good.map((g) => g.universeId);
  const votes = await api.votes(goodIds);
  const { fresh } = store.saveReadings(good, new Map(votes.items.map((v) => [v.universeId, v])), now);
  const accepted = new Set(goodIds);
  store.rejectCandidates(items.filter((g) => !accepted.has(g.universeId)).map((g) => g.universeId), now);
  const returned = new Set(items.map((g) => g.universeId));
  const failedSet = new Set(failed);
  store.markMissing(ids.filter((id) => !returned.has(id) && !failedSet.has(id)), now);
  log.info(`${fresh} jogos novos na base`, { avaliados: ids.length, recusados: items.length - good.length });
  return fresh;
}

export const DISCOVERY_STALE = 2 * HOUR;
