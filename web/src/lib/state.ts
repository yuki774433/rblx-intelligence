import { useEffect, useSyncExternalStore } from "react";
import type { Idea } from "../../../shared/ideas.ts";
import type { GameQuery } from "../../../shared/types.ts";

/** Estado pequeno e persistente no navegador. Sem armazenamento disponível, funciona só na sessão. */
function createStore<T>(key: string, initial: T) {
  let value = initial;
  try {
    const saved = localStorage.getItem(key);
    if (saved) value = JSON.parse(saved) as T;
  } catch {
    // Navegador sem armazenamento ou valor corrompido: começa do padrão.
  }
  const listeners = new Set<() => void>();
  const set = (next: T | ((current: T) => T)) => {
    value = typeof next === "function" ? (next as (current: T) => T)(value) : next;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Sem espaço ou sem permissão: segue valendo em memória.
    }
    for (const notify of listeners) notify();
  };
  const subscribe = (notify: () => void) => {
    listeners.add(notify);
    return () => void listeners.delete(notify);
  };
  return { get: () => value, set, use: () => useSyncExternalStore(subscribe, () => value) };
}

export const MAX_COMPARE = 5;
export const watchlist = createStore<number[]>("rblx.watch", []);
export const compareList = createStore<number[]>("rblx.compare", []);
export const filters = createStore<GameQuery>("rblx.filters", { sort: "ccu", dir: "desc" });
/** Pastas abertas na árvore lateral. */
export const treeOpen = createStore<string[]>("rblx.tree", ["mercado", "lista"]);
export interface IdeaDraft extends Idea {
  text: string;
  name: string;
  /** A pessoa corrigiu as etiquetas: o texto para de mandar nelas. */
  manual: boolean;
}
export const EMPTY_IDEA: IdeaDraft = { text: "", name: "", genre: null, theme: null, mechanics: [], manual: false };
/** A mesma ideia passa de "Testar ideia" para "Montar conceito". */
export const ideaDraft = createStore<IdeaDraft>("rblx.idea", EMPTY_IDEA);
/** Tipo escolhido em cada gráfico: linhas, barras, pizza ou a forma própria dele. */
export const chartKinds = createStore<Record<string, string>>("rblx.kinds", {});
export const recentSearches = createStore<string[]>("rblx.recent", []);
export const explorerView = createStore<"table" | "cards">("rblx.view", "table");

export function toggle(store: { set: (f: (ids: number[]) => number[]) => void }, id: number, max = Infinity): void {
  store.set((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : ids.length < max ? [...ids, id] : ids));
}

/** Endereços simples ("#genero-horror"), que funcionam em qualquer hospedagem de arquivos. */
export interface Route {
  page: string;
  arg: string | null;
}

const PAGES = ["painel", "explorar", "tendencias", "generos", "genero", "mercado", "sofisticacao", "criar", "comparar", "lista", "dados", "jogo"];

function parse(hash: string): Route {
  const text = decodeURIComponent(hash.replace(/^#/, ""));
  const page = PAGES.find((p) => text === p || text.startsWith(`${p}-`));
  if (!page) return { page: "painel", arg: null };
  return { page, arg: text.length > page.length ? text.slice(page.length + 1) : null };
}

let current = parse(location.hash);
/** Tela que fica atrás da janela do jogo. */
let background: Route = current.page === "jogo" ? { page: "painel", arg: null } : current;
let depth = 0;
const routeListeners = new Set<() => void>();
let snapshot = { route: current, background };

window.addEventListener("hashchange", () => {
  const next = parse(location.hash);
  const changedPage = next.page !== "jogo" && (next.page !== background.page || next.arg !== background.arg);
  current = next;
  if (next.page !== "jogo") background = next;
  snapshot = { route: current, background };
  for (const notify of routeListeners) notify();
  if (changedPage) window.scrollTo({ top: 0 });
});

export const useRoute = () => useSyncExternalStore((notify) => (routeListeners.add(notify), () => void routeListeners.delete(notify)), () => snapshot);
export const href = (page: string, arg?: string | number | null) => `#${page}${arg != null ? `-${arg}` : ""}`;
export function go(page: string, arg?: string | number | null): void {
  depth++;
  location.hash = href(page, arg);
}
export function closeGame(): void {
  // Volta no histórico quando a pessoa chegou por clique; quem abriu o link direto cai na tela de trás.
  if (depth > 0) history.back();
  else location.hash = href(background.page, background.arg);
}
document.addEventListener("click", (event) => {
  if ((event.target as Element).closest?.('a[href^="#"]')) depth++;
});

export function explore(query: GameQuery): void {
  filters.set({ sort: "ccu", dir: "desc", ...query });
  go("explorar");
}

export function useKey(key: string, action: (event: KeyboardEvent) => void): void {
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((event.target as Element | null)?.tagName ?? "");
      if (event.key === key && (!typing || key === "Escape")) action(event);
    };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  });
}
