import type { GamePage, GameQuery, GameRow, SortKey } from "./types.ts";
import { familyOf } from "./taxonomy.ts";

/**
 * Busca, filtro e ordenação do catálogo. A mesma função roda no servidor (sobre o catálogo em
 * memória) e no navegador (na versão estática), então os dois modos nunca divergem.
 */

const MAX_PAGE_SIZE = 200;

export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+]+/gu, " ")
    .trim();
}

const searchCache = new WeakMap<GameRow, { name: string; creator: string }>();

function searchKeys(row: GameRow): { name: string; creator: string } {
  let keys = searchCache.get(row);
  if (!keys) {
    keys = { name: normalizeText(row.name), creator: normalizeText(row.creator) };
    searchCache.set(row, keys);
  }
  return keys;
}

/** Relevância textual. 0 significa que não bate. */
export function textScore(row: GameRow, query: string): number {
  if (!query) return 1;
  const { name, creator } = searchKeys(row);
  if (name === query) return 100;
  if (name.startsWith(query)) return 80;
  if (` ${name}`.includes(` ${query}`)) return 60;
  const terms = query.split(" ");
  let hits = 0;
  for (const term of terms) {
    if (` ${name}`.includes(` ${term}`)) hits += 1;
    else if (name.includes(term)) hits += 0.6;
    else if (creator.includes(term)) hits += 0.4;
    else return 0;
  }
  return (hits / terms.length) * 40;
}

/** Por padrão cada jogo conta em um gênero só (o principal); "wide" inclui os secundários. */
export function inGenre(row: GameRow, genre: string, wide = false): boolean {
  if (row.genre === genre || row.family === genre) return true;
  return wide && row.genres.some((g) => g === genre || familyOf(g) === genre);
}

function matches(row: GameRow, query: GameQuery, ids: Set<number> | null): boolean {
  if (ids && !ids.has(row.id)) return false;
  if (query.genre && !inGenre(row, query.genre, query.wide === true)) return false;
  if (query.theme && !row.themes.includes(query.theme)) return false;
  if (query.mechanic && !row.mechanics.includes(query.mechanic)) return false;
  if (query.og1 && row.og1 !== query.og1 && row.og2 !== query.og1) return false;
  if (query.stage && row.stage !== query.stage) return false;
  if (query.creator && row.creatorId !== query.creator) return false;
  if (query.minCcu != null && (row.ccu ?? -1) < query.minCcu) return false;
  if (query.maxCcu != null && (row.ccu ?? Infinity) > query.maxCcu) return false;
  if (query.maxAge != null && row.ageDays > query.maxAge) return false;
  if (query.minAge != null && row.ageDays < query.minAge) return false;
  if (query.minLike != null && (row.likePct ?? -1) < query.minLike) return false;
  return true;
}

function compare(a: GameRow, b: GameRow, key: SortKey, dir: 1 | -1): number {
  if (key === "name") return a.name.localeCompare(b.name) * dir;
  const va = a[key];
  const vb = b[key];
  // Sem dado vai sempre para o fim, nas duas direções.
  if (va == null && vb == null) return (b.ccu ?? 0) - (a.ccu ?? 0);
  if (va == null) return 1;
  if (vb == null) return -1;
  return va === vb ? (b.ccu ?? 0) - (a.ccu ?? 0) : (va - vb) * dir;
}

export function queryGames(rows: readonly GameRow[], query: GameQuery): GamePage {
  const text = normalizeText(query.q ?? "");
  const ids = query.ids ? new Set(query.ids) : null;
  const size = Math.min(Math.max(query.size ?? 50, 1), MAX_PAGE_SIZE);
  const page = Math.max(query.page ?? 1, 1);
  const found: { row: GameRow; score: number }[] = [];
  let sumCcu = 0;
  for (const row of rows) {
    if (!matches(row, query, ids)) continue;
    const score = textScore(row, text);
    if (score === 0) continue;
    found.push({ row, score });
    sumCcu += row.ccu ?? 0;
  }
  if (text && !query.sort) {
    found.sort((a, b) => b.score - a.score || (b.row.ccu ?? 0) - (a.row.ccu ?? 0));
  } else {
    const key = query.sort ?? "ccu";
    const dir = query.dir === "asc" ? 1 : -1;
    found.sort((a, b) => compare(a.row, b.row, key, dir));
  }
  return {
    total: found.length,
    page,
    size,
    sumCcu,
    rows: found.slice((page - 1) * size, page * size).map((f) => f.row),
  };
}

/** Aceita link do jogo, link antigo ou só o número. Devolve o id do lugar ou do universo. */
export function parseGameLink(text: string): { placeId?: number; universeId?: number } | null {
  const trimmed = text.trim();
  const place = trimmed.match(/roblox\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?games\/(\d+)/i) ?? trimmed.match(/[?&]placeId=(\d+)/i);
  if (place) return { placeId: Number(place[1]) };
  const universe = trimmed.match(/^universe:(\d+)$/i);
  if (universe) return { universeId: Number(universe[1]) };
  return /^\d{4,20}$/.test(trimmed) ? { placeId: Number(trimmed) } : null;
}

/** O que a pessoa digitou ou colou: nome, link do Roblox ou número do jogo. */
export function findGames(rows: readonly GameRow[], text: string, size: number): GameRow[] {
  const link = parseGameLink(text);
  if (link) {
    const id = link.placeId ?? link.universeId;
    const exact = rows.filter((r) => r.placeId === id || r.id === id);
    if (exact.length || /roblox\.com/i.test(text)) return exact.slice(0, size);
  }
  return normalizeText(text) ? queryGames(rows, { q: text, size }).rows : [];
}
