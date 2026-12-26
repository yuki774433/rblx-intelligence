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

interface Lane {
  gap: number;
  nextAt: number;
  streak: number;
}

export interface HttpOptions {
  minGapMs: number;
  timeoutMs: number;
  baseOverride?: string | null;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
}

const MAX_GAP_MS = 8_000;
const RECOVERY_STREAK = 25;

/**
 * Cliente HTTP com uma fila por host. O espaçamento entre pedidos dobra a cada 429 e volta a cair
 * aos poucos, então o coletor encontra sozinho o ritmo que o Roblox aceita.
 */
export class RobloxHttp {
  readonly stats: HttpStats = { requests: 0, errors: 0, throttled: 0 };
  #lanes = new Map<string, Lane>();
  #options: Required<Omit<HttpOptions, "baseOverride">> & { baseOverride: string | null };

  constructor(options: HttpOptions) {
    this.#options = { maxRetries: 4, fetchImpl: fetch, ...options, baseOverride: options.baseOverride ?? null };
  }

  #lane(host: string): Lane {
    let lane = this.#lanes.get(host);
    if (!lane) {
      lane = { gap: this.#options.minGapMs, nextAt: 0, streak: 0 };
      this.#lanes.set(host, lane);
    }
    return lane;
  }

  async #waitTurn(lane: Lane): Promise<void> {
    const now = Date.now();
    const at = Math.max(now, lane.nextAt);
    lane.nextAt = at + lane.gap;
    if (at > now) await sleep(at - now);
  }

  async getText(url: string): Promise<string> {
    const { host } = new URL(url);
    const lane = this.#lane(host);
    const target = this.#options.baseOverride ? url.replace(/^https:\/\//, `${this.#options.baseOverride}/`) : url;

    for (let attempt = 0; ; attempt++) {
      await this.#waitTurn(lane);
      this.stats.requests++;
      let failure: RobloxError;
      let retryAfterMs = 0;
      try {
        const response = await this.#options.fetchImpl(target, {
          headers: { accept: "application/json, text/plain, */*", "user-agent": "rblx-intelligence/1.0" },
          signal: AbortSignal.timeout(this.#options.timeoutMs),
        });
        if (response.ok) {
          lane.streak++;
          if (lane.streak >= RECOVERY_STREAK && lane.gap > this.#options.minGapMs) {
            lane.gap = Math.max(this.#options.minGapMs, lane.gap * 0.7);
            lane.streak = 0;
          }
          return await response.text();
        }
        await response.body?.cancel();
        failure = new RobloxError(`HTTP ${response.status}`, response.status, url);
        if (response.status === 429) {
          this.stats.throttled++;
          lane.streak = 0;
          lane.gap = Math.min(MAX_GAP_MS, Math.max(lane.gap, 100) * 2);
          retryAfterMs = Number(response.headers.get("retry-after") ?? 0) * 1000;
          lane.nextAt = Math.max(lane.nextAt, Date.now() + Math.max(retryAfterMs, lane.gap));
        } else if (response.status < 500 && response.status !== 408) {
          this.stats.errors++;
          throw failure;
        }
      } catch (error) {
        if (error instanceof RobloxError) throw error;
        failure = new RobloxError(describeNetworkError(error), 0, url);
      }
      if (attempt >= this.#options.maxRetries) {
        this.stats.errors++;
        throw failure;
      }
      const backoff = Math.max(retryAfterMs, 500 * 2 ** attempt * (0.75 + Math.random() * 0.5));
      log.warn(`${failure.message} em ${host}; nova tentativa em ${Math.round(backoff)} ms`, { attempt: attempt + 1 });
      await sleep(backoff);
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
