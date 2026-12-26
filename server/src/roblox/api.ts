import { randomUUID } from "node:crypto";
import { chunk, mapLimit, RobloxHttp } from "./http.ts";

/**
 * Leitura das APIs públicas do Roblox. Nenhuma exige login.
 *
 * Regra de ouro: campo ausente ou com tipo errado vira null (ou descarta o item, se for essencial).
 * Nada aqui preenche lacuna com zero, porque zero jogadores é uma medição e "não sei" não é.
 */

export interface GameInfo {
  universeId: number;
  rootPlaceId: number;
  name: string;
  description: string;
  creatorId: number | null;
  creatorName: string;
  creatorType: "User" | "Group";
  creatorVerified: boolean;
  genreL1: string | null;
  genreL2: string | null;
  maxPlayers: number | null;
  price: number | null;
  createdAt: number;
  updatedAt: number;
  playing: number;
  visits: number | null;
  favorites: number | null;
}

export interface Votes {
  universeId: number;
  up: number;
  down: number;
}

export interface FoundGame {
  universeId: number;
  playing: number | null;
}

export interface ChartList {
  sortId: string;
  label: string;
  games: FoundGame[];
}

export interface PassInfo {
  prices: number[];
  count: number;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const asArray = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);
const asText = (value: unknown): string | null => (typeof value === "string" ? value : null);
const asCount = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null);
const asId = (value: unknown): number | null => {
  const id = asCount(value);
  return id ? id : null;
};
const asTime = (value: unknown): number | null => {
  const ms = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
};
const asGenre = (value: unknown): string | null => {
  const text = asText(value)?.trim();
  return !text || text === "All" || text === "None" ? null : text;
};

export function parseGame(raw: Json): GameInfo | null {
  const universeId = asId(raw.id);
  const rootPlaceId = asId(raw.rootPlaceId);
  const name = asText(raw.name);
  const createdAt = asTime(raw.created);
  const updatedAt = asTime(raw.updated);
  const playing = asCount(raw.playing);
  if (!universeId || !rootPlaceId || !name || createdAt == null || updatedAt == null || playing == null) return null;
  const creator = isObject(raw.creator) ? raw.creator : {};
  return {
    universeId,
    rootPlaceId,
    name: name.trim(),
    description: asText(raw.description)?.trim() ?? "",
    creatorId: asId(creator.id),
    creatorName: asText(creator.name) ?? "",
    creatorType: creator.type === "Group" ? "Group" : "User",
    creatorVerified: creator.hasVerifiedBadge === true,
    genreL1: asGenre(raw.genre_l1),
    genreL2: asGenre(raw.genre_l2),
    maxPlayers: asCount(raw.maxPlayers),
    price: asCount(raw.price),
    createdAt,
    updatedAt,
    playing,
    visits: asCount(raw.visits),
    favorites: asCount(raw.favoritedCount),
  };
}

/** Listas de descoberta e busca usam formatos parecidos, com o id em universeId. */
export function parseFound(raw: Json): FoundGame | null {
  const universeId = asId(raw.universeId);
  if (!universeId || raw.isSponsored === true) return null;
  return { universeId, playing: asCount(raw.playerCount) };
}

const GAMES = "https://games.roblox.com";
const APIS = "https://apis.roblox.com";
const THUMBS = "https://thumbnails.roblox.com";

export const GAME_BATCH = 50;
const VOTE_BATCH = 50;
const ICON_BATCH = 100;
const THUMB_BATCH = 40;
const PARALLEL = 4;

export class RobloxApi {
  readonly http: RobloxHttp;
  readonly #session = randomUUID();

  constructor(http: RobloxHttp) {
    this.http = http;
  }

  /** Divide em lotes, tolera falhas parciais e devolve o que deu certo junto com os ids perdidos. */
  async #batched<T>(ids: readonly number[], size: number, load: (batch: number[]) => Promise<T[]>): Promise<{ items: T[]; failed: number[] }> {
    const batches = chunk(ids, size);
    const results = await mapLimit(batches, PARALLEL, load);
    const items: T[] = [];
    const failed: number[] = [];
    results.forEach((result, i) => {
      if (result.status === "fulfilled") items.push(...result.value);
      else failed.push(...batches[i]!);
    });
    return { items, failed };
  }

  games(ids: readonly number[]): Promise<{ items: GameInfo[]; failed: number[] }> {
    return this.#batched(ids, GAME_BATCH, async (batch) => {
      const body = await this.http.getJson(`${GAMES}/v1/games?universeIds=${batch.join(",")}`);
      return asArray((body as Json).data).map(parseGame).filter((g) => g !== null);
    });
  }

  votes(ids: readonly number[]): Promise<{ items: Votes[]; failed: number[] }> {
    return this.#batched(ids, VOTE_BATCH, async (batch) => {
      const body = await this.http.getJson(`${GAMES}/v1/games/votes?universeIds=${batch.join(",")}`);
      return asArray((body as Json).data).flatMap((raw) => {
        const universeId = asId(raw.id);
        const up = asCount(raw.upVotes);
        const down = asCount(raw.downVotes);
        return universeId && up != null && down != null ? [{ universeId, up, down }] : [];
      });
    });
  }

  icons(ids: readonly number[]): Promise<{ items: { universeId: number; url: string }[]; failed: number[] }> {
    return this.#batched(ids, ICON_BATCH, async (batch) => {
      const body = await this.http.getJson(`${THUMBS}/v1/games/icons?universeIds=${batch.join(",")}&returnPolicy=PlaceHolder&size=256x256&format=Webp&isCircular=false`);
      return asArray((body as Json).data).flatMap((raw) => {
        const universeId = asId(raw.targetId);
        const url = asText(raw.imageUrl);
        return universeId && url && raw.state === "Completed" ? [{ universeId, url }] : [];
      });
    });
  }

  thumbnails(ids: readonly number[]): Promise<{ items: { universeId: number; urls: string[] }[]; failed: number[] }> {
    return this.#batched(ids, THUMB_BATCH, async (batch) => {
      const body = await this.http.getJson(`${THUMBS}/v1/games/multiget/thumbnails?universeIds=${batch.join(",")}&countPerUniverse=5&defaults=true&size=768x432&format=Webp&isCircular=false`);
      return asArray((body as Json).data).flatMap((raw) => {
        const universeId = asId(raw.universeId);
        const urls = asArray(raw.thumbnails).flatMap((t) => (t.state === "Completed" && asText(t.imageUrl) ? [t.imageUrl as string] : []));
        return universeId && urls.length ? [{ universeId, urls }] : [];
      });
    });
  }

  /** Todas as listas da página Charts do Roblox (Em alta, Em ascensão, por gênero...). */
  async charts(device: "computer" | "phone" = "computer", country = "all"): Promise<ChartList[]> {
    const lists = new Map<string, ChartList>();
    let token = "";
    for (let page = 0; page < 12; page++) {
      const query = new URLSearchParams({ sessionId: this.#session, device, country });
      if (token) query.set("sortsPageToken", token);
      const body = (await this.http.getJson(`${APIS}/explore-api/v1/get-sorts?${query}`)) as Json;
      for (const sort of asArray(body.sorts)) {
        const sortId = asText(sort.sortId);
        const games = asArray(sort.games).map(parseFound).filter((g) => g !== null);
        if (sortId && games.length) lists.set(sortId, { sortId, label: asText(sort.sortDisplayName) ?? sortId, games });
      }
      token = asText(body.nextSortsPageToken) ?? "";
      if (!token) break;
    }
    return [...lists.values()];
  }

  /** Conteúdo completo de uma lista; get-sorts devolve só o começo de cada uma. */
  async chartContent(sortId: string, device: "computer" | "phone" = "computer", country = "all"): Promise<FoundGame[]> {
    const games: FoundGame[] = [];
    let token = "";
    for (let page = 0; page < 10; page++) {
      const query = new URLSearchParams({ sessionId: this.#session, sortId, device, country });
      if (token) query.set("pageToken", token);
      const body = (await this.http.getJson(`${APIS}/explore-api/v1/get-sort-content?${query}`)) as Json;
      games.push(...asArray(body.games).map(parseFound).filter((g) => g !== null));
      token = asText(body.nextPageToken) ?? "";
      if (!token) break;
    }
    return games;
  }

  async search(keyword: string, pages: number): Promise<FoundGame[]> {
    const games: FoundGame[] = [];
    let token = "";
    for (let page = 0; page < pages; page++) {
      const query = new URLSearchParams({ searchQuery: keyword, sessionId: this.#session, pageType: "all" });
      if (token) query.set("pageToken", token);
      const body = (await this.http.getJson(`${APIS}/search-api/omni-search?${query}`)) as Json;
      for (const group of asArray(body.searchResults)) {
        if (group.contentGroupType !== "Game") continue;
        games.push(...asArray(group.contents).map(parseFound).filter((g) => g !== null));
      }
      token = asText(body.nextPageToken) ?? "";
      if (!token) break;
    }
    return games;
  }

  async recommendations(universeId: number): Promise<FoundGame[]> {
    const body = (await this.http.getJson(`${GAMES}/v1/games/recommendations/game/${universeId}?maxRows=50&isTruncatedResultsEnabled=false`)) as Json;
    return asArray(body.games).map(parseFound).filter((g) => g !== null);
  }

  /** Outros jogos públicos do mesmo criador: revela lançamentos antes de aparecerem nas listas. */
  async creatorGames(type: "User" | "Group", id: number): Promise<number[]> {
    const url = type === "Group"
      ? `${GAMES}/v2/groups/${id}/gamesV2?accessFilter=2&limit=50&sortOrder=Desc`
      : `${GAMES}/v2/users/${id}/games?accessFilter=2&limit=50&sortOrder=Desc`;
    const body = (await this.http.getJson(url)) as Json;
    return asArray(body.data).flatMap((g) => asId(g.id) ?? []);
  }

  async universeOfPlace(placeId: number): Promise<number | null> {
    const body = (await this.http.getJson(`${APIS}/universes/v1/places/${placeId}/universe`)) as Json;
    return asId(body.universeId);
  }

  async passes(universeId: number): Promise<PassInfo> {
    const body = (await this.http.getJson(`${APIS}/game-passes/v1/universes/${universeId}/game-passes?passView=Full&pageSize=100`)) as Json;
    const passes = asArray(body.gamePasses);
    const prices = passes.flatMap((p) => (p.isForSale === false ? [] : asId(p.price) ?? []));
    return { count: passes.length, prices };
  }
}
