import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/** Servidor local que imita o formato das APIs do Roblox. Serve só aos testes automáticos. */

export interface FakeGame {
  id: number;
  name: string;
  description: string;
  playing: number;
  visits: number;
  created: string;
  updated: string;
  l1: string;
  l2: string;
  creatorId: number;
  creatorType: "User" | "Group";
  up: number;
  down: number;
  maxPlayers: number;
}

export interface FakeRoblox {
  url: string;
  games: Map<number, FakeGame>;
  hits: Map<string, number>;
  /** Próximas respostas forçadas, por trecho de rota. */
  fail: { path: string; status: number; times: number; retryAfter?: number }[];
  close: () => Promise<void>;
}

export function fakeGame(id: number, over: Partial<FakeGame> = {}): FakeGame {
  return {
    id, name: `Game ${id}`, description: "Collect pets, rebirth and trade with friends!", playing: 100, visits: 100_000,
    created: "2025-01-01T00:00:00Z", updated: "2026-01-01T00:00:00Z", l1: "Simulation", l2: "Incremental Simulator",
    creatorId: 1000 + id, creatorType: "User", up: 900, down: 100, maxPlayers: 12, ...over,
  };
}

const PAGE = 20;

export async function startFakeRoblox(list: FakeGame[]): Promise<FakeRoblox> {
  const games = new Map(list.map((g) => [g.id, g]));
  const hits = new Map<string, number>();
  const fail: FakeRoblox["fail"] = [];
  const found = (g: FakeGame) => ({ universeId: g.id, name: g.name, playerCount: g.playing, totalUpVotes: g.up, totalDownVotes: g.down, rootPlaceId: g.id * 10 });

  const server = createServer((request, response) => {
    const url = new URL(request.url!, "http://fake");
    const path = url.pathname;
    const q = url.searchParams;
    hits.set(path, (hits.get(path) ?? 0) + 1);
    const forced = fail.find((f) => f.times > 0 && path.includes(f.path));
    if (forced) {
      forced.times--;
      response.writeHead(forced.status, forced.retryAfter ? { "retry-after": String(forced.retryAfter) } : {});
      return response.end();
    }
    const json = (body: unknown, status = 200) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    const picked = () => (q.get("universeIds") ?? "").split(",").flatMap((id) => games.get(Number(id)) ?? []);
    if (path.endsWith("/v1/games") && q.has("universeIds")) {
      if (q.get("universeIds")!.split(",").length > 50) return json({ errors: [{ code: 9 }] }, 400);
      return json({ data: picked().map((g) => ({
        id: g.id, rootPlaceId: g.id * 10, name: g.name, description: g.description, creator: { id: g.creatorId, name: `Criador ${g.creatorId}`, type: g.creatorType, hasVerifiedBadge: false },
        price: null, playing: g.playing, visits: g.visits, maxPlayers: g.maxPlayers, created: g.created, updated: g.updated, genre: "All", genre_l1: g.l1, genre_l2: g.l2, favoritedCount: 5000,
      })) });
    }
    if (path.endsWith("/v1/games/votes")) return json({ data: picked().map((g) => ({ id: g.id, upVotes: g.up, downVotes: g.down })) });
    if (path.endsWith("/get-sorts")) {
      const all = [...games.values()].sort((a, b) => b.playing - a.playing);
      return json({ sorts: [
        { contentType: "Filters" },
        { sortId: "top-playing-now", sortDisplayName: "Top Playing Now", contentType: "Games", games: all.slice(0, 5).map(found) },
        { sortId: "up-and-coming", sortDisplayName: "Up-and-Coming", contentType: "Games", games: all.slice(5, 9).map(found) },
      ], nextSortsPageToken: "" });
    }
    if (path.endsWith("/get-sort-content")) {
      const all = [...games.values()].sort((a, b) => b.playing - a.playing);
      const start = Number(q.get("pageToken") || 0);
      const slice = (q.get("sortId") === "top-playing-now" ? all : all.slice(5)).slice(start, start + PAGE);
      return json({ games: slice.map(found), nextPageToken: slice.length === PAGE && start < 3 * PAGE ? String(start + PAGE) : "" });
    }
    if (path.endsWith("/omni-search")) {
      const word = (q.get("searchQuery") ?? "").toLowerCase();
      const all = [...games.values()].filter((g) => g.name.toLowerCase().includes(word));
      const start = Number(q.get("pageToken") || 0);
      return json({ searchResults: [
        { contentGroupType: "User", contents: [{ universeId: 999 }] },
        ...all.slice(start, start + PAGE).map((g) => ({ contentGroupType: "Game", contents: [found(g)] })),
      ], nextPageToken: start + PAGE < all.length ? String(start + PAGE) : "" });
    }
    if (path.includes("/recommendations/game/")) return json({ games: [...games.values()].slice(0, 10).map(found) });
    if (path.endsWith("/v1/games/icons")) return json({ data: picked().map((g) => ({ targetId: g.id, state: "Completed", imageUrl: `https://tr.rbxcdn.com/${g.id}` })) });
    if (path.endsWith("/multiget/thumbnails")) return json({ data: picked().map((g) => ({ universeId: g.id, thumbnails: [{ state: "Completed", imageUrl: `https://tr.rbxcdn.com/t${g.id}` }] })) });
    if (path.endsWith("/gamesV2") || /\/v2\/users\/\d+\/games$/.test(path)) return json({ data: [] });
    if (path.endsWith("/game-passes")) return json({ gamePasses: [{ price: 99, isForSale: true }, { price: 499, isForSale: true }, { price: null, isForSale: false }] });
    if (path.endsWith("/universe")) return json({ universeId: Math.floor(Number(path.match(/places\/(\d+)/)![1]) / 10) });
    return json({ errors: [{ code: 404 }] }, 404);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, games, hits, fail,
    close: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }),
  };
}
