import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import type { Db } from "../db/index.ts";
import { DAY, HOUR, MINUTE, TIERS, config } from "../config.ts";
import { errorText, logger } from "../log.ts";
import { classifyChanged } from "../classify/classifier.ts";
import { TRACKER } from "../collector/import-history.ts";
import { familyOf } from "../../../shared/taxonomy.ts";
import { median } from "../../../shared/stats.ts";
import type { AiReport, ChangeEvent, GameDetail, GameHistory, GameRow, GenreStats, HistoryPoint, MarketReport, Meta, NamePattern, Overview, RunInfo, TagEvidence, Trends } from "../../../shared/types.ts";
import { buildCatalog } from "./catalog.ts";
import { earlierReadings } from "./earlier.ts";
import { buildGenres } from "./genres.ts";
import { buildInsights, findSimilar } from "./insights.ts";
import { buildMarket } from "./market.ts";
import { buildOverview } from "./overview.ts";
import { buildPatterns } from "./patterns.ts";
import { loadDailyPanel } from "./series.ts";
import { buildTrends } from "./trends.ts";

const log = logger("análise");

/** Resultado puro da análise: só dados, para poder atravessar de uma thread para outra. */
export interface AnalysisData {
  at: number;
  rows: GameRow[];
  genres: GenreStats[];
  overview: Overview;
  trends: Trends;
  market: MarketReport;
}

export interface Analysis extends AnalysisData {
  byId: Map<number, GameRow>;
  byFamily: Map<string, GameRow[]>;
  genreById: Map<string, GenreStats>;
}

export const RANGES = { "24h": 1, "7d": 7, "30d": 30, "90d": 90, "1a": 365, tudo: 3650 } as const;
export type Range = keyof typeof RANGES;

const NO_FAMILY = "";

/** Recalcula tudo a partir do banco. Roda depois de cada coleta e na partida do servidor. */
export function analyze(db: Db, now = Math.floor(Date.now() / 1000)): Analysis {
  return indexAnalysis(computeAnalysis(db, now));
}

/** O mesmo que analyze, em outra thread: o site continua respondendo durante o cálculo. */
export function analyzeInBackground(dbPath: string): Promise<Analysis> {
  return new Promise((done, fail) => {
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { workerData: { dbPath } });
    worker.once("message", (data: AnalysisData) => done(indexAnalysis(data)));
    worker.once("error", fail);
    worker.once("exit", (code) => code !== 0 && fail(new Error(`Análise encerrada com código ${code}`)));
  });
}

export function computeAnalysis(db: Db, now: number): AnalysisData {
  const started = performance.now();
  const reclassified = classifyChanged(db);
  const rows = buildCatalog(db, now);
  const coverageDays = coverage(db).days;
  const genres = buildGenres(rows, coverageDays);
  const patterns = buildPatterns(rows, now);
  const panel = loadDailyPanel(db, rows, now);
  const trends = buildTrends(rows, genres, patterns, panel, now);
  const market = buildMarket(rows, genres, now);
  const overview = buildOverview(db, rows, trends, panel, now);

  db.transaction(() => {
    db.putDocument("name-patterns", now, patterns satisfies NamePattern[]);
    const day = Math.floor(now / DAY);
    for (const g of genres) {
      if (!g.games) continue;
      db.run("INSERT OR REPLACE INTO tag_daily(day, tag, games, ccu, growth, share, saturation, opportunity) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        day, g.tag, g.active, g.ccu, g.g7 ?? g.g24, g.share, g.saturation, g.opportunity);
    }
    db.setMeta("analysis_at", String(now));
  });

  log.info(`${rows.length} jogos analisados em ${Math.round(performance.now() - started)} ms`, { reclassificados: reclassified });
  return { at: now, rows, genres, overview, trends, market };
}

function indexAnalysis(data: AnalysisData): Analysis {
  const byFamily = new Map<string, GameRow[]>();
  for (const row of data.rows) {
    const key = row.family ?? NO_FAMILY;
    const list = byFamily.get(key);
    if (list) list.push(row);
    else byFamily.set(key, [row]);
  }
  return { ...data, byFamily, byId: new Map(data.rows.map((r) => [r.id, r])), genreById: new Map(data.genres.map((g) => [g.tag, g])) };
}

function coverage(db: Db): { first: number | null; last: number | null; hours: number; days: number } {
  const span = db.get<{ first: number | null; last: number | null }>("SELECT MIN(first_seen_at) AS first, MAX(last_snapshot_at) AS last FROM games")!;
  const hours = db.get<{ n: number }>("SELECT COUNT(DISTINCT hour) AS n FROM hourly")!.n;
  const days = db.get<{ n: number }>("SELECT COUNT(DISTINCT day) AS n FROM daily")!.n;
  return { ...span, hours, days };
}

export function buildMeta(db: Db, analysis: Analysis, mode: Meta["mode"], version: string): Meta {
  const now = Math.floor(Date.now() / 1000);
  const { first, last, hours, days } = coverage(db);
  const imported = db.get<{ n: number; g: number }>("SELECT COUNT(*) AS n, COUNT(DISTINCT universe_id) AS g FROM imported_daily")!;
  const tiers = new Map(
    db.all<{ tier: number; n: number; late: number }>(
      "SELECT tier, COUNT(*) AS n, SUM(next_due_at < ?) AS late FROM games WHERE status = 'active' GROUP BY tier", now - 2 * HOUR,
    ).map((t) => [t.tier, t]),
  );
  const span = first && last ? (last - first) / DAY : 0;
  const cycle = Number(db.getMeta("cycle_minutes") ?? config.cycleMinutes);
  return {
    name: "RBLX Intelligence", version, mode, synthetic: db.getMeta("synthetic") === "1", now,
    lastSnapshotAt: last, firstSnapshotAt: first, analysisAt: analysis.at, coverageHours: hours, coverageDays: days,
    games: analysis.rows.length, activeGames: analysis.overview.totals.active,
    snapshots: db.get<{ n: number }>("SELECT COUNT(*) AS n FROM snapshots")!.n,
    daily: db.get<{ n: number }>("SELECT COUNT(*) AS n FROM daily")!.n,
    importedDays: imported.n, importedGames: imported.g, dbBytes: db.sizeBytes(),
    sources: [
      { id: "roblox-games", label: "Roblox Games API", url: "https://games.roblox.com", role: "Jogadores, visitas, favoritos, curtidas, datas, gênero oficial e tamanho do servidor", provenance: "verified" },
      { id: "roblox-charts", label: "Roblox Charts e busca", url: "https://www.roblox.com/charts", role: "Descoberta de jogos e posição nas listas oficiais", provenance: "verified" },
      { id: "roblox-thumbs", label: "Roblox Thumbnails API", url: "https://thumbnails.roblox.com", role: "Ícones e capas", provenance: "verified" },
      ...(imported.n ? [{ id: TRACKER.id, label: TRACKER.label, url: TRACKER.url, role: "Histórico diário de outubro de 2026 até a nossa coleta ficar completa. Projeto aberto que lê a mesma API do Roblox", provenance: "imported" as const }] : []),
      ...(analysis.trends.since ? [{ id: "earlier", label: "Leituras de novembro de 2026", url: "https://games.roblox.com", role: `Uma leitura de cada jogo feita pela versão anterior desta plataforma na mesma API do Roblox. Serve para medir o ganho de visitas de ${analysis.trends.since.games.toLocaleString("pt-BR")} jogos`, provenance: "verified" as const }] : []),
    ],
    tiers: TIERS.map((t) => ({ tier: t.tier, label: t.label, everyMinutes: Math.max(t.minutes, cycle), games: tiers.get(t.tier)?.n ?? 0, overdue: tiers.get(t.tier)?.late ?? 0 })),
    runs: db.all<RunInfo>("SELECT id, kind, started_at AS startedAt, finished_at AS finishedAt, status, requests, errors, throttled, items, note FROM runs ORDER BY id DESC LIMIT 40"),
    growthReady: { h24: span >= 1.4, d7: span >= 8, d30: span >= 37 },
    staleAfterMinutes: Math.max(cycle * 3, 60) + (cycle * MINUTE > HOUR ? cycle : 0),
  };
}

export function gameHistory(db: Db, id: number, range: Range, now: number): GameHistory {
  const days = RANGES[range];
  const since = now - days * DAY;
  let own: HistoryPoint[];
  let resolution: GameHistory["resolution"];
  if (days <= 7) {
    resolution = "raw";
    own = db.all<HistoryPoint>("SELECT ts AS t, playing AS avg, NULL AS min, NULL AS max, visits, favorites FROM snapshots WHERE universe_id = ? AND ts >= ? ORDER BY ts", id, since);
  } else if (days <= 30) {
    resolution = "hour";
    own = db.all<HistoryPoint>(`SELECT hour * ${HOUR} AS t, ROUND(avg) AS avg, min, max, visits, favorites FROM hourly WHERE universe_id = ? AND hour >= ? ORDER BY hour`, id, Math.floor(since / HOUR));
  } else {
    resolution = "day";
    own = db.all<HistoryPoint>(`SELECT day * ${DAY} AS t, ROUND(avg) AS avg, min, max, visits, favorites, hours AS readings FROM daily WHERE universe_id = ? AND day >= ? ORDER BY day`, id, Math.floor(since / DAY));
  }
  const points = days < 7 ? [] : db.all<HistoryPoint>(
    `SELECT day * ${DAY} AS t, ROUND(avg) AS avg, min, max, visits, readings FROM imported_daily WHERE universe_id = ? AND source = ? AND day >= ? ORDER BY day`, id, TRACKER.id, Math.floor(since / DAY),
  );
  return { id, range, resolution, own, imported: points.length ? { source: TRACKER.label, url: TRACKER.url, points } : null };
}

/** Perfil por hora do dia (UTC), em relação à média do próprio jogo. Exige 3 dias quase completos. */
function hourlyProfile(db: Db, id: number, now: number): GameDetail["hourly"] {
  const rows = db.all<{ hour: number; avg: number }>("SELECT hour, avg FROM hourly WHERE universe_id = ? AND hour > ?", id, Math.floor(now / HOUR) - 14 * 24);
  if (rows.length < 60) return null;
  const mean = rows.reduce((s, r) => s + r.avg, 0) / rows.length;
  if (mean < 20) return null;
  return Array.from({ length: 24 }, (_, h) => {
    const m = median(rows.filter((r) => r.hour % 24 === h).map((r) => r.avg / mean));
    return m == null ? null : Math.round(m * 1000) / 1000;
  });
}

export function gameDetail(db: Db, analysis: Analysis, id: number): GameDetail | null {
  const row = analysis.byId.get(id);
  if (!row) return null;
  const extra = db.get<{ description: string; thumbs: string; count: number | null; median: number | null; min: number | null; max: number | null; at: number | null }>(
    "SELECT description, thumbs, pass_count AS count, pass_median AS median, pass_min AS min, pass_max AS max, passes_at AS at FROM games WHERE universe_id = ?", id,
  )!;
  const family = analysis.byFamily.get(row.family ?? NO_FAMILY) ?? [];
  const peers = row.genre && row.genre !== row.family ? family.filter((r) => r.genre === row.genre) : family;
  const enough = peers.filter((r) => (r.ccu ?? 0) >= 5).length >= 12;
  const scope = enough ? peers : family;
  const genre = row.genre ? analysis.genreById.get(enough ? row.genre : familyOf(row.genre)) : undefined;
  const position = [...peers].sort((a, b) => (b.ccu ?? 0) - (a.ccu ?? 0)).findIndex((r) => r.id === id);
  return {
    row, description: extra.description, thumbs: JSON.parse(extra.thumbs) as string[],
    tags: db.all<TagEvidence>("SELECT tag, kind, score, evidence FROM tags WHERE universe_id = ? ORDER BY kind, score DESC", id),
    insights: buildInsights(row, scope, genre, analysis.market, analysis.at),
    similar: findSimilar(row, family),
    sameCreator: analysis.rows.filter((r) => r.creatorId === row.creatorId && r.creatorType === row.creatorType && r.id !== id && row.creatorId > 1).sort((a, b) => (b.ccu ?? 0) - (a.ccu ?? 0)).slice(0, 8).map((r) => r.id),
    changes: db.all<ChangeEvent>('SELECT ts AS t, field, old AS "from", new AS "to" FROM changes WHERE universe_id = ? ORDER BY ts DESC LIMIT 60', id),
    chartHistory: db.all<GameDetail["chartHistory"][number]>(
      `SELECT r.sort_id AS sort, c.label, r.best_rank AS bestRank, r.last_rank AS lastRank, r.first_seen AS firstSeen, r.last_seen AS lastSeen
       FROM chart_ranks r JOIN charts c ON c.sort_id = r.sort_id WHERE r.universe_id = ? ORDER BY r.last_seen DESC, r.best_rank LIMIT 20`, id),
    genreRank: row.genre && position >= 0 ? { tag: row.genre, rank: position + 1, total: peers.length } : null,
    passes: extra.at ? { count: extra.count ?? 0, median: extra.median, min: extra.min, max: extra.max, checkedAt: extra.at } : null,
    hourly: hourlyProfile(db, id, analysis.at),
    earlier: earlierReadings().get(id) ?? null,
  };
}

/** Relatórios escritos por IA e guardados no repositório, do mais novo para o mais antigo. Um arquivo ruim não derruba os outros. */
export function aiReports(): AiReport[] {
  if (!existsSync(config.reportsDir)) return [];
  const reports = readdirSync(config.reportsDir).filter((file) => file.endsWith(".json")).flatMap((file) => {
    try {
      return [JSON.parse(readFileSync(join(config.reportsDir, file), "utf8")) as AiReport];
    } catch (error) {
      log.warn(`Relatório ${file} ignorado: ${errorText(error)}`);
      return [];
    }
  });
  return reports.sort((a, b) => b.createdAt - a.createdAt);
}
