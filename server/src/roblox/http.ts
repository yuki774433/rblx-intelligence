import { AsyncLocalStorage } from "node:async_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { logger } from "../log.ts";

const log = logger("roblox");

export class RobloxError extends Error {
  readonly status: number;
  readonly url: string;
  constructor(message: string, status: number, url: string) {
    super(message);
    this.name = "RobloxError";
    this.status = status;
    this.url = url;
  }
}

export interface HttpStats {
  requests: number;
  errors: number;
  throttled: number;
}

/** Estado de um grupo de endereços que divide o mesmo limite no servidor. */
interface Lane {
  nextAt: number;
  /** Fim da janela de contagem atual e a duração dela, que muda por endereço. */
  windowEnd: number;
  windowMs: number;
  /** Cota informada no cabeçalho x-ratelimit-limit. A real pode ser menor. */
  declared: number;
  sent: number;
  ok: number;
  /** A janela atual já levou um 429. */
  hit: boolean;
  /** Pedidos que cabem numa janela, aprendido com os 429. Nulo enquanto não houve nenhum. */
  capacity: number | null;
  /** Janelas seguidas em que quase nada passou. */
  starved: number;
  closedUntil: number;
  /** Multiplica o intervalo entre pedidos. Sobe a cada erro do servidor e volta a 1 com os acertos. */
  slow: number;
}

export interface HttpOptions {
  minGapMs: number;
  timeoutMs: number;
  baseOverride?: string | null;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
}

const WINDOW_MS = 60_000;
const MIN_LEARNED = 3;
const CLOSED_MS = 10 * 60_000;
/** Abaixo disto por minuto, cada pedido precisa render o máximo. */
const TIGHT_PER_MINUTE = 10;
/** Com o servidor instável, o intervalo entre pedidos cresce até este tanto. */
const MAX_SLOW = 16;

const laneKey = (url: URL) => `${url.host}${url.pathname.split("/").slice(0, 5).map((part) => (/^\d+$/.test(part) ? "#" : part)).join("/")}`;

/**
 * Cliente HTTP com uma fila por grupo de endereços. O Roblox conta pedidos por janela de um minuto e
 * cada endereço tem uma cota diferente e não documentada. O cliente descobre a cota no primeiro 429,
 * espera a janela virar e daí em diante para um pedido antes do limite, testando de vez em quando se
 * cabe mais um.
 */
export class RobloxHttp {
  readonly stats: HttpStats = { requests: 0, errors: 0, throttled: 0 };
  #lanes = new Map<string, Lane>();
  /** Hora em que o trabalho em andamento tem que parar de esperar por cota. */
  #deadline = new AsyncLocalStorage<number>();
  #options: Required<Omit<HttpOptions, "baseOverride">> & { baseOverride: string | null };

  constructor(options: HttpOptions) {
    this.#options = { maxRetries: 4, fetchImpl: fetch, ...options, baseOverride: options.baseOverride ?? null };
  }

  /**
   * Roda um trabalho com tempo máximo. A cota de alguns endereços varia muito: a busca já foi vista com
   * 4 pedidos por segundo e com 1 por minuto. Passado o prazo, os pedidos que ainda faltam falham na
   * hora, e o que já veio é aproveitado.
   */
  within<T>(ms: number, work: () => Promise<T>): Promise<T> {
    return this.#deadline.run(Date.now() + ms, work);
  }

  /** O endereço está com tão pouca cota que vale mais pedir coisas novas do que se aprofundar. */
  isTight(url: string): boolean {
    const lane = this.#lane(url);
    return (Math.min(lane.declared, lane.capacity ?? Infinity) * 60_000) / lane.windowMs < TIGHT_PER_MINUTE;
  }

  #lane(url: string): Lane {
    const key = laneKey(new URL(url));
    let lane = this.#lanes.get(key);
    if (!lane) {
      lane = { nextAt: 0, windowEnd: 0, windowMs: WINDOW_MS, declared: Infinity, sent: 0, ok: 0, hit: false, capacity: null, starved: 0, closedUntil: 0, slow: 1 };
      this.#lanes.set(key, lane);
    }
    return lane;
  }

  async #waitTurn(lane: Lane, url: string): Promise<void> {
    const deadline = this.#deadline.getStore() ?? Infinity;
    const outOfTime = () => new RobloxError("Tempo da etapa esgotado à espera de cota", 429, url);
    for (;;) {
      const now = Date.now();
      if (now >= deadline) throw outOfTime();
      if (now >= lane.windowEnd) {
        if (lane.capacity != null && !lane.hit && lane.sent >= lane.capacity) lane.capacity++;
        if (!lane.hit) lane.starved = 0;
        lane.windowEnd = now + lane.windowMs;
        lane.sent = 0;
        lane.ok = 0;
        lane.hit = false;
      }
      const full = lane.hit || lane.sent >= Math.min(lane.declared, lane.capacity ?? Infinity);
      if (!full) {
        lane.sent++;
        const at = Math.max(now, lane.nextAt);
        lane.nextAt = at + this.#options.minGapMs * lane.slow;
        if (at > now) await sleep(at - now);
        return;
      }
      if (lane.windowEnd >= deadline) throw outOfTime();
      await sleep(lane.windowEnd - now + 50 + Math.random() * 150);
    }
  }

  #readQuota(lane: Lane, header: string | null): void {
    const match = /^(\d+)\b.*?;w=(\d+)/.exec(header ?? "");
    if (!match) return;
    const windowMs = Number(match[2]) * 1000;
    // Janela de outro tamanho: o que foi aprendido com a anterior não vale mais.
    if (windowMs !== lane.windowMs) lane.capacity = null;
    lane.windowMs = windowMs;
    lane.declared = Math.max(1, Number(match[1]));
    lane.windowEnd = Math.min(lane.windowEnd, Date.now() + windowMs);
  }

  /** Vários pedidos em voo recebem 429 juntos; só o primeiro de cada janela muda o ritmo. */
  #throttled(lane: Lane, waitMs: number): void {
    this.stats.throttled++;
    if (lane.hit) return;
    lane.hit = true;
    lane.capacity = lane.ok >= MIN_LEARNED ? lane.ok : lane.capacity;
    lane.starved = lane.ok < MIN_LEARNED ? lane.starved + 1 : 0;
    lane.windowEnd = Date.now() + waitMs;
    // Cota quase zerada por vários minutos: melhor desistir por ora do que segurar o ciclo inteiro.
    if (lane.starved >= 2) lane.closedUntil = Date.now() + CLOSED_MS;
  }

  async getText(url: string): Promise<string> {
    const { host } = new URL(url);
    const lane = this.#lane(url);
    const target = this.#options.baseOverride ? url.replace(/^https:\/\//, `${this.#options.baseOverride}/`) : url;

    for (let attempt = 0; ; attempt++) {
      if (Date.now() < lane.closedUntil) throw new RobloxError("Cota esgotada por alguns minutos", 429, url);
      await this.#waitTurn(lane, url);
      this.stats.requests++;
      let failure: RobloxError;
      let backoff = 500 * 2 ** attempt * (0.75 + Math.random() * 0.5);
      try {
        const response = await this.#options.fetchImpl(target, {
          headers: { accept: "application/json, text/plain, */*", "user-agent": "rblx-intelligence/1.0" },
          signal: AbortSignal.timeout(this.#options.timeoutMs),
        });
        this.#readQuota(lane, response.headers.get("x-ratelimit-limit"));
        if (response.ok) {
          lane.ok++;
          lane.slow = Math.max(1, lane.slow * 0.8);
          return await response.text();
        }
        await response.body?.cancel();
        failure = new RobloxError(`HTTP ${response.status}`, response.status, url);
        if (response.status === 429) {
          const header = (name: string) => Number(response.headers.get(name) ?? 0) * 1000 || 0;
          const wait = Math.min(WINDOW_MS + 5000, Math.max(header("retry-after"), header("x-ratelimit-reset"), 1000 * 2 ** attempt));
          this.#throttled(lane, wait);
          backoff = 0; // a fila já segura até a janela virar
        } else if (response.status < 500 && response.status !== 408) {
          this.stats.errors++;
          throw failure;
        } else {
          lane.slow = Math.min(MAX_SLOW, lane.slow * 2);
        }
      } catch (error) {
        if (error instanceof RobloxError) throw error;
        failure = new RobloxError(describeNetworkError(error), 0, url);
      }
      if (attempt >= this.#options.maxRetries) {
        this.stats.errors++;
        throw failure;
      }
      // Um erro solto some na tentativa seguinte. Só vira aviso quando insiste.
      if (failure.status !== 429 && attempt >= 2) log.warn(`${failure.message} em ${host}; nova tentativa em ${Math.round(backoff)} ms`, { attempt: attempt + 1 });
      if (backoff) await sleep(backoff);
    }
  }

  async getJson(url: string): Promise<unknown> {
    const body = await this.getText(url);
    try {
      return JSON.parse(body);
    } catch {
      this.stats.errors++;
      throw new RobloxError("Resposta não é JSON", 200, url);
    }
  }
}

function describeNetworkError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  if (error.name === "TimeoutError") return "Tempo esgotado";
  const cause = error.cause;
  return cause instanceof Error ? `${error.message}: ${cause.message}` : error.message;
}

/** Executa tarefas com concorrência limitada. Uma falha não derruba as outras. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, work: (item: T, index: number) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results = new Array<PromiseSettledResult<R>>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      try {
        results[index] = { status: "fulfilled", value: await work(items[index]!, index) };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
