import type { Db } from "../db/index.ts";
import { config, DAY, HOUR } from "../config.ts";
import { errorText, logger } from "../log.ts";
import type { GameInfo, RobloxApi } from "../roblox/api.ts";
import { chunk, mapLimit } from "../roblox/http.ts";
import type { NamePattern } from "../../../shared/types.ts";
import { SEED_KEYWORDS } from "./keywords.ts";
import { meritOf } from "./store.ts";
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

/** Países com muitos jogadores: o que estoura em um deles costuma aparecer lá antes da lista mundial. */
const COUNTRIES = ["br", "us", "id", "ph", "mx", "vn", "th", "gb", "tr", "in", "co", "ar", "fr", "de", "sa", "jp", "kr", "pl", "my", "pe"];

async function readCountries(api: RobloxApi, store: Store, now: number, limit: number): Promise<number> {
  const turn = Number(store.db.getMeta("country_turn") ?? 0);
  const countries = Array.from({ length: Math.min(limit, COUNTRIES.length) }, (_, i) => COUNTRIES[(turn + i) % COUNTRIES.length]!);
  store.db.setMeta("country_turn", String((turn + countries.length) % COUNTRIES.length));
  const results = await mapLimit(countries, 2, async (country) => {
    const lists = await api.charts("phone", country);
    return lists.reduce((n, list) => n + store.addCandidates(`país:${country}`, list.games, now), 0);
  });
  return tally("países", results);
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
  countries: number;
  creators: number;
}

/**
 * A ordem importa quando a cota acaba: países e criadores têm cota folgada e a busca não, então ela
 * fica por último. Os termos que não couberem continuam no começo da fila da próxima rodada.
 */
export async function discover(api: RobloxApi, store: Store, now: number, options: DiscoveryOptions): Promise<number> {
  const fresh =
    (await readCountries(api, store, now, options.countries)) +
    (await followCreators(api, store, now, options.creators)) +
    (await searchKeywords(api, store, now, options.keywords, options.pages));
  log.info(`${fresh} jogos desconhecidos encontrados`);
  return fresh;
}

/** Com a base cheia: quantos candidatos são avaliados por ciclo e quantos podem tomar o lugar de outro. */
const REVIEWS = 750;
const MAX_SWAPS = 300;

/**
 * Escolhe quem entra. Havendo vaga, entram todos. Com a base cheia, um candidato só toma o lugar de um
 * jogo que valha menos da metade dele, para os dois não ficarem se revezando.
 */
export function chooseNewcomers(store: Store, games: readonly GameInfo[], room: number, swaps: number, now: number): { enter: GameInfo[]; leave: number[] } {
  const ranked = [...games].sort((a, b) => meritOf(b.playing, b.createdAt, now) - meritOf(a.playing, a.createdAt, now));
  const enter = ranked.slice(0, Math.max(room, 0));
  const rivals = ranked.slice(enter.length, enter.length + swaps);
  const weak = rivals.length ? store.weakest(rivals.length, now) : [];
  const won = rivals.findIndex((g, i) => !weak[i] || meritOf(g.playing, g.createdAt, now) <= 2 * weak[i].merit);
  const count = won < 0 ? rivals.length : won;
  return { enter: [...enter, ...rivals.slice(0, count)], leave: weak.slice(0, count).map((g) => g.id) };
}

/** Lê a ficha dos candidatos e coloca na base os que valem acompanhar. */
export async function admitCandidates(api: RobloxApi, store: Store, now: number, limit: number): Promise<number> {
  const ids = store.takeCandidates(Math.min(limit, Math.max(config.maxGames - store.countGames(), REVIEWS)));
  let swaps = MAX_SWAPS;
  let fresh = 0;
  let refused = 0;
  // Grava a cada 500: uma interrupção no meio da carga inicial não perde o que já foi lido.
  for (const part of chunk(ids, 500)) {
    const { items, failed } = await api.games(part);
    const { enter: good, leave } = chooseNewcomers(store, items.filter((g) => worthTracking(g, now)), config.maxGames - store.countGames(), swaps, now);
    const goodIds = good.map((g) => g.universeId);
    const votes = await api.votes(goodIds);
    fresh += store.saveReadings(good, new Map(votes.items.map((v) => [v.universeId, v])), now).fresh;
    store.retire(leave);
    swaps -= leave.length;
    const accepted = new Set(goodIds);
    store.rejectCandidates(items.filter((g) => !accepted.has(g.universeId)), now);
    refused += items.length - good.length;
    const known = new Set([...items.map((g) => g.universeId), ...failed]);
    store.markMissing(part.filter((id) => !known.has(id)), now);
  }
  if (ids.length) log.info(`${fresh} jogos novos na base`, { avaliados: ids.length, recusados: refused, trocados: MAX_SWAPS - swaps });
  return fresh;
}

export const DISCOVERY_STALE = 2 * HOUR;
