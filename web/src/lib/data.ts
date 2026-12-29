import { useQuery } from "@tanstack/react-query";
import type { PackedCatalog } from "../../../shared/catalog.ts";
import { unpackCatalog } from "../../../shared/catalog.ts";
import type { PackedHistory } from "../../../shared/history.ts";
import { shardOf, unpackHistory } from "../../../shared/history.ts";
import { sophisticationMap } from "../../../shared/sophistication.ts";
import type { MarketMap } from "../../../shared/sophistication.ts";
import type { AiReport, GameDetail, GameHistory, GameRow, GenreStats, MarketReport, Meta, Overview, Trends } from "../../../shared/types.ts";

/**
 * Uma única porta para os dados. No servidor próprio ela lê a API; na versão publicada em arquivos,
 * lê os mesmos documentos já prontos. As telas não sabem a diferença.
 */
export const isStatic = document.documentElement.dataset.mode === "static";

async function load<T>(url: string): Promise<T> {
  const response = await fetch(url, isStatic ? undefined : { headers: { accept: "application/json" } });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Falha ao carregar (${response.status})`);
  }
  return (await response.json()) as T;
}

const path = (name: string) => (isStatic ? `./data/${name}.json` : `./api/${name}`);

export interface Catalog {
  at: number;
  rows: GameRow[];
  byId: Map<number, GameRow>;
}

const REFRESH = isStatic ? 5 * 60_000 : 60_000;

function useDocument<T>(name: string) {
  return useQuery({ queryKey: [name], queryFn: () => load<T>(path(name)), staleTime: Infinity });
}

export const useMeta = () => useQuery({ queryKey: ["meta"], queryFn: () => load<Meta>(path("meta")), refetchInterval: REFRESH, staleTime: 20_000 });
export const useOverview = () => useDocument<Overview>("overview");
export const useGenres = () => useDocument<GenreStats[]>("genres");
export const useTrends = () => useDocument<Trends>("trends");
export const useMarket = () => useDocument<MarketReport>("market");
export const useAiReports = () => useDocument<AiReport[]>("ai-reports");

export const useCatalog = () =>
  useQuery({
    queryKey: ["catalog"],
    staleTime: Infinity,
    queryFn: async (): Promise<Catalog> => {
      const packed = await load<PackedCatalog>(path("catalog"));
      const rows = unpackCatalog(packed);
      return { at: packed.at, rows, byId: new Map(rows.map((r) => [r.id, r])) };
    },
  });

const maps = new WeakMap<GameRow[], MarketMap>();
/** O estágio de cada subgênero, calculado uma vez por catálogo e usado por várias telas. */
export function useSophistication(): MarketMap | null {
  const rows = useCatalog().data?.rows;
  if (!rows) return null;
  const known = maps.get(rows) ?? sophisticationMap(rows);
  maps.set(rows, known);
  return known;
}

export const ANALYSIS_KEYS = ["catalog", "overview", "genres", "trends", "market", "ai-reports"];

const shards = new Map<string, Promise<unknown>>();
function shard<T>(kind: "detail" | "history", id: number): Promise<Record<string, T>> {
  const url = `./data/${kind}/${shardOf(id)}.json`;
  let pending = shards.get(url);
  if (!pending) {
    pending = load(url);
    pending.catch(() => shards.delete(url));
    shards.set(url, pending);
  }
  return pending as Promise<Record<string, T>>;
}

export function useDetail(id: number) {
  const catalog = useCatalog();
  const at = catalog.data?.at ?? 0;
  return useQuery({
    queryKey: ["detail", id, at],
    enabled: catalog.data != null,
    staleTime: Infinity,
    queryFn: async (): Promise<GameDetail> => {
      if (!isStatic) return load<GameDetail>(`./api/games/${id}`);
      const row = catalog.data!.byId.get(id);
      const detail = (await shard<Omit<GameDetail, "row">>("detail", id))[id];
      if (!row || !detail) throw new Error("Jogo não está na base");
      return { row, ...detail };
    },
  });
}

export async function fetchHistory(id: number, range: string, now: number): Promise<GameHistory> {
  if (!isStatic) return load<GameHistory>(`./api/games/${id}/history?range=${range}`);
  const packed = (await shard<PackedHistory>("history", id))[id];
  if (!packed) throw new Error("Jogo não está na base");
  return unpackHistory(id, range, packed, now);
}

export function useHistories(ids: readonly number[], range: string) {
  const at = useCatalog().data?.at ?? 0;
  return useQuery({
    queryKey: ["history", ids.join(","), range, at],
    enabled: ids.length > 0 && at > 0,
    staleTime: Infinity,
    placeholderData: (previous: GameHistory[] | undefined) => previous,
    queryFn: () => Promise.all(ids.map((id) => fetchHistory(id, range, at))),
  });
}

export async function post<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const json = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(json.error ?? "O servidor recusou o pedido");
  return json;
}
