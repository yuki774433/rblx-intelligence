import type { Db } from "../db/index.ts";
import { earlierReadings } from "../analytics/earlier.ts";
import { config, MINUTE } from "../config.ts";
import { errorText, logger } from "../log.ts";
import { RobloxApi } from "../roblox/api.ts";
import { RobloxHttp } from "../roblox/http.ts";
import { admitCandidates, discover, readCharts } from "./discover.ts";
import type { DiscoveryOptions } from "./discover.ts";
import { importHistory } from "./import-history.ts";
import { prune, rollup } from "./rollup.ts";
import { refreshMedia, refreshPasses, snapshotDue } from "./snapshot.ts";
import { Store } from "./store.ts";

const log = logger("ciclo");
const seconds = () => Math.floor(Date.now() / 1000);

/**
 * Tempo máximo de cada etapa, em minutos. No GitHub o banco só é guardado no fim do ciclo: uma etapa
 * presa por falta de cota faria perder a coleta inteira.
 */
const LIMITS = { history: 5, charts: 4, readings: 25, discovery: 15, admit: 8, media: 5, passes: 3 } as const;

export interface CycleOptions {
  discovery?: Partial<DiscoveryOptions> | "auto" | "off";
  admit?: number;
}

export interface CycleReport {
  status: "ok" | "partial" | "failed";
  saved: number;
  fresh: number;
  notes: string[];
}

/**
 * Um ciclo completo de coleta. Cada etapa é isolada: se a busca cair, as leituras continuam; se as
 * leituras caírem, o resumo do que já existe continua. O resultado fica registrado em "runs".
 */
export class Collector {
  readonly db: Db;
  readonly store: Store;
  readonly http: RobloxHttp;
  readonly api: RobloxApi;
  #busy = false;

  constructor(db: Db) {
    this.db = db;
    this.store = new Store(db);
    this.http = new RobloxHttp({ minGapMs: config.minRequestGapMs, timeoutMs: config.requestTimeoutMs, baseOverride: config.baseOverride });
    this.api = new RobloxApi(this.http);
    db.setMeta("cycle_minutes", String(config.cycleMinutes));
  }

  get busy(): boolean {
    return this.#busy;
  }

  async cycle(options: CycleOptions = {}): Promise<CycleReport> {
    if (this.#busy) return { status: "ok", saved: 0, fresh: 0, notes: ["Já havia um ciclo em andamento"] };
    this.#busy = true;
    const startedAt = seconds();
    const before = { ...this.http.stats };
    this.db.run("UPDATE runs SET status = 'failed', finished_at = started_at, note = 'Interrompida' WHERE status = 'running'");
    this.db.run("INSERT INTO runs(kind, started_at, status) VALUES ('ciclo', ?, 'running')", startedAt);
    const runId = this.db.get<{ id: number }>("SELECT last_insert_rowid() AS id")!.id;

    const notes: string[] = [];
    let failures = 0;
    let steps = 0;
    const step = async <T>(name: string, fallback: T, work: () => Promise<T> | T, minutes = 1): Promise<T> => {
      steps++;
      const began = seconds();
      try {
        const result = await this.http.within(minutes * MINUTE * 1000, async () => work());
        const took = seconds() - began;
        if (took >= 10) log.info(`Etapa "${name}" levou ${took} s`);
        return result;
      } catch (error) {
        failures++;
        notes.push(`${name}: ${errorText(error)}`);
        log.error(`Etapa "${name}" falhou: ${errorText(error)}`);
        return fallback;
      }
    };

    try {
      // Antes da descoberta: na primeira execução, traz também milhares de jogos já conhecidos.
      if (config.importHistory) await step("histórico importado", 0, () => importHistory(this.store, this.http, startedAt, 200), LIMITS.history);

      await step("leituras antigas", 0, () => {
        const known = [...earlierReadings()].map(([universeId, r]) => ({ universeId, playing: r.ccu }));
        return this.store.addCandidates("leituras antigas", known, startedAt, false);
      });

      const lastDiscovery = Number(this.db.getMeta("discovery_at") ?? 0);
      const wanted = options.discovery ?? "auto";
      const discovering = wanted !== "off" && (wanted !== "auto" || startedAt - lastDiscovery >= (config.discoveryMinutes - 5) * MINUTE);

      await step("listas oficiais", 0, () => readCharts(this.api, this.store, startedAt, discovering), LIMITS.charts);
      // A busca tem cota própria e às vezes só libera um pedido por minuto. Rodando junto com as leituras,
      // ela aproveita a espera delas em vez de esticar o ciclo.
      const reading = step("leituras", { due: 0, saved: 0, missing: 0, failed: 0 }, () => snapshotDue(this.api, this.store, startedAt, config.maxGames), LIMITS.readings);
      const custom = typeof wanted === "object" ? wanted : {};
      const plan = { keywords: config.discoveryKeywords, pages: 2, countries: config.discoveryCountries, creators: config.discoveryCreators, ...custom };
      const searching = discovering ? step("descoberta", 0, () => discover(this.api, this.store, startedAt, plan), LIMITS.discovery) : null;
      const snapshot = await reading;
      await searching;
      if (snapshot.failed) notes.push(`${snapshot.failed} jogos sem leitura`);
      if (snapshot.due > 0 && snapshot.saved === 0) failures++;
      if (discovering) this.db.setMeta("discovery_at", String(startedAt));

      const fresh = await step("novos jogos", 0, () => admitCandidates(this.api, this.store, startedAt, options.admit ?? 1500), LIMITS.admit);
      await step("imagens", 0, () => refreshMedia(this.api, this.store, startedAt, 6000), LIMITS.media);
      await step("passes", 0, () => refreshPasses(this.api, this.store, startedAt, 60), LIMITS.passes);
      await step("resumos", undefined, () => {
        rollup(this.db, startedAt);
        prune(this.db, startedAt);
      });

      const status = failures === 0 ? "ok" : failures >= steps - 1 || (snapshot.due > 0 && snapshot.saved === 0) ? "failed" : "partial";
      this.#finish(runId, status, before, snapshot.saved + fresh, notes);
      log.info(`Ciclo ${status}: ${snapshot.saved} leituras, ${fresh} jogos novos, ${this.http.stats.requests - before.requests} pedidos em ${seconds() - startedAt} s`);
      return { status, saved: snapshot.saved + fresh, fresh, notes };
    } catch (error) {
      notes.push(errorText(error));
      this.#finish(runId, "failed", before, 0, notes);
      throw error;
    } finally {
      this.#busy = false;
    }
  }

  /** Acompanha um jogo pedido pela pessoa, mesmo que ele não passe no corte de público. */
  async track(universeId: number): Promise<boolean> {
    const now = seconds();
    const { items } = await this.api.games([universeId]);
    if (!items.length) return false;
    const votes = await this.api.votes([universeId]);
    this.store.saveReadings(items, new Map(votes.items.map((v) => [v.universeId, v])), now);
    await refreshMedia(this.api, this.store, now, 50);
    rollup(this.db, now);
    return true;
  }

  #finish(id: number, status: CycleReport["status"], before: { requests: number; errors: number; throttled: number }, items: number, notes: string[]): void {
    const s = this.http.stats;
    this.db.run("UPDATE runs SET finished_at = ?, status = ?, requests = ?, errors = ?, throttled = ?, items = ?, note = ? WHERE id = ?",
      seconds(), status, s.requests - before.requests, s.errors - before.errors, s.throttled - before.throttled, items, notes.join(" | ").slice(0, 500) || null, id);
  }
}

export class Scheduler {
  #timer: NodeJS.Timeout | null = null;
  #stopped = false;
  readonly #collector: Collector;
  readonly #after: () => Promise<void>;

  constructor(collector: Collector, after: () => Promise<void>) {
    this.#collector = collector;
    this.#after = after;
  }

  start(): void {
    const last = this.#collector.db.get<{ t: number | null }>("SELECT MAX(started_at) AS t FROM runs WHERE status IN ('ok', 'partial')")?.t ?? 0;
    const wait = Math.max(0, last + config.cycleMinutes * MINUTE - seconds());
    log.info(`Coleta a cada ${config.cycleMinutes} min; próxima em ${Math.round(wait / 60)} min`);
    this.#plan(wait * 1000);
  }

  stop(): void {
    this.#stopped = true;
    if (this.#timer) clearTimeout(this.#timer);
  }

  #plan(delayMs: number): void {
    if (this.#stopped) return;
    this.#timer = setTimeout(() => void this.#tick(), delayMs);
  }

  async #tick(): Promise<void> {
    const started = Date.now();
    try {
      await this.#collector.cycle();
      await this.#after();
    } catch (error) {
      log.error(`Ciclo interrompido: ${errorText(error)}`);
    }
    // Conta a partir do início, para o intervalo não esticar com a duração do ciclo.
    this.#plan(Math.max(MINUTE * 1000, config.cycleMinutes * MINUTE * 1000 - (Date.now() - started)));
  }
}

