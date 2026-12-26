import { RELIABLE_READINGS } from "../collector/import-history.ts";
import type { Db } from "../db/index.ts";
import { DAY, HOUR } from "../config.ts";
import { clamp, median, percentileRanker, round, roundOrNull } from "../../../shared/stats.ts";
import { familyOf } from "../../../shared/taxonomy.ts";
import type { GameRow, Stage } from "../../../shared/types.ts";

/**
 * Monta o catálogo em memória: uma linha por jogo com medições e métricas calculadas.
 *
 * Crescimento usa janelas pareadas: cada bloco de 3 horas só é comparado ao mesmo bloco do período
 * anterior. Se a coleta ficou parada de madrugada, a madrugada sai dos dois lados da conta e o
 * horário de pico não vira "crescimento" falso.
 */

const BLOCK_HOURS = 3;
const MIN_BLOCKS_24H = 3;
const MIN_BLOCKS_7D = 8;
const MIN_DAYS_30D = 7;

interface DbGame {
  id: number; placeId: number; name: string; creator: string; creatorId: number | null; creatorType: "User" | "Group"; verified: number;
  icon: string | null; og1: string | null; og2: string | null; created: number; updated: number; maxPlayers: number | null; price: number | null;
  ccu: number | null; visits: number | null; favorites: number | null; up: number | null; down: number | null;
  peak: number | null; peakAt: number | null; firstSeen: number; firstPlaying: number | null; lastAt: number | null;
}

interface Growth { cur: number; prev: number; n: number }

function pairedBlocks(db: Db, hourNow: number, windowHours: number, shiftHours: number, minBlocks: number): Map<number, Growth> {
  // Blocos contados de agora para trás: o bloco 0 são sempre as últimas 3 horas, nunca um pedaço.
  const rows = db.all<{ id: number } & Growth>(
    `WITH blocks AS (
       SELECT universe_id, (?1 - hour) / ${BLOCK_HOURS} AS block, SUM(avg * n) / SUM(n) AS avg
       FROM hourly WHERE hour > ?1 - ?2 - ?3 AND hour <= ?1 GROUP BY universe_id, (?1 - hour) / ${BLOCK_HOURS}
     )
     SELECT a.universe_id AS id, SUM(a.avg) AS cur, SUM(b.avg) AS prev, COUNT(*) AS n
     FROM blocks a JOIN blocks b ON b.universe_id = a.universe_id AND b.block = a.block + ?3 / ${BLOCK_HOURS}
     WHERE a.block < ?2 / ${BLOCK_HOURS} GROUP BY a.universe_id HAVING COUNT(*) >= ?4`,
    hourNow, windowHours, shiftHours, minBlocks,
  );
  return new Map(rows.map((r) => [r.id, r]));
}

function pairedDays(db: Db, table: "daily" | "imported_daily", lastDay: number, window: number, minDays: number): Map<number, Growth> {
  const reliable = table === "imported_daily" ? `AND a.readings >= ${RELIABLE_READINGS} AND b.readings >= ${RELIABLE_READINGS}` : "";
  const rows = db.all<{ id: number } & Growth>(
    `SELECT a.universe_id AS id, SUM(a.avg) AS cur, SUM(b.avg) AS prev, COUNT(*) AS n
     FROM ${table} a JOIN ${table} b ON b.universe_id = a.universe_id AND b.day = a.day - ?2
     WHERE a.day > ?1 - ?2 AND a.day <= ?1 ${reliable}
     GROUP BY a.universe_id HAVING COUNT(*) >= ?3`,
    lastDay, window, minDays,
  );
  return new Map(rows.map((r) => [r.id, r]));
}

/** Contador acumulado (visitas) há N horas: última leitura dentro de uma tolerância de meio dia. */
function counterBefore(db: Db, hourNow: number, hoursAgo: number): Map<number, { hour: number; visits: number }> {
  const rows = db.all<{ id: number; hour: number; visits: number }>(
    `SELECT universe_id AS id, MAX(hour) AS hour, visits FROM hourly
     WHERE hour <= ? AND hour >= ? AND visits IS NOT NULL GROUP BY universe_id`,
    hourNow - hoursAgo, hourNow - hoursAgo - 12,
  );
  return new Map(rows.map((r) => [r.id, r]));
}

function ratio(g: Growth | undefined): number | null {
  if (!g || g.prev <= 0) return null;
  return g.cur / g.prev - 1;
}

/** Crescimento amortecido: com público minúsculo, 4 para 8 jogadores não vale "+100%". */
function damped(g: Growth | undefined, pad = 25): number | null {
  if (!g) return null;
  const cur = g.cur / g.n;
  const prev = g.prev / g.n;
  return (cur + pad) / (prev + pad) - 1;
}

function sparklines(db: Db, now: number): Map<number, number[]> {
  const day = Math.floor(now / DAY);
  const hour = Math.floor(now / HOUR);
  const series = new Map<number, number[]>();
  const push = (map: Map<number, Map<number, number>>, id: number, key: number, value: number) => {
    let points = map.get(id);
    if (!points) map.set(id, (points = new Map()));
    points.set(key, value);
  };
  const daily = new Map<number, Map<number, number>>();
  for (const r of db.all<{ id: number; day: number; avg: number }>(`SELECT universe_id AS id, day, avg FROM imported_daily WHERE day > ? AND readings >= ${RELIABLE_READINGS}`, day - 30)) push(daily, r.id, r.day, r.avg);
  for (const r of db.all<{ id: number; day: number; avg: number }>("SELECT universe_id AS id, day, avg FROM daily WHERE day > ? AND hours >= 6", day - 30)) push(daily, r.id, r.day, r.avg);
  for (const [id, points] of daily) {
    if (points.size >= 5) series.set(id, [...points].sort((a, b) => a[0] - b[0]).map((p) => Math.round(p[1])));
  }
  const hourly = new Map<number, Map<number, number>>();
  for (const r of db.all<{ id: number; block: number; avg: number }>("SELECT universe_id AS id, hour AS block, avg FROM hourly WHERE hour > ?", hour - 36)) {
    if (!series.has(r.id)) push(hourly, r.id, r.block, r.avg);
  }
  for (const [id, points] of hourly) {
    if (points.size >= 3) series.set(id, [...points].sort((a, b) => a[0] - b[0]).map((p) => Math.round(p[1])));
  }
  return series;
}

function stageOf(row: GameRow, historyDays: number, dailyPeak: number | null): Stage {
  if (row.ccu == null || (row.avg24 ?? row.ccu) < 5) return "indefinido";
  const trend = row.g7 ?? row.g24;
  if (row.ageDays <= 45 && (trend == null ? (row.heat ?? 0) >= 70 : trend >= 0.1)) return "nascente";
  if (trend == null) return row.ageDays >= 730 && row.ccu >= 1000 ? "consolidado" : "indefinido";
  if (trend >= 0.2) return "ascendente";
  if (trend <= -0.2) return "queda";
  if (historyDays >= 14 && dailyPeak && row.avg24 && row.ageDays < 365 && row.avg24 >= dailyPeak * 0.9) return "pico";
  if (row.ageDays >= 365 && row.ccu >= 1000) return "consolidado";
  return "estavel";
}

export function buildCatalog(db: Db, now: number): GameRow[] {
  const hourNow = Math.floor(now / HOUR);
  const today = Math.floor(now / DAY);
  const games = db.all<DbGame>(
    `SELECT universe_id AS id, root_place_id AS placeId, name, creator_name AS creator, creator_id AS creatorId, creator_type AS creatorType,
       creator_verified AS verified, icon_url AS icon, genre_l1 AS og1, genre_l2 AS og2, created_at AS created, updated_at AS updated,
       max_players AS maxPlayers, price, playing AS ccu, visits, favorites, up_votes AS up, down_votes AS down,
       peak_playing AS peak, peak_at AS peakAt, first_seen_at AS firstSeen, first_playing AS firstPlaying, last_snapshot_at AS lastAt
     FROM games WHERE status = 'active'`,
  );

  const tags = new Map<number, { genre: string[]; theme: string[]; mechanic: string[] }>();
  for (const t of db.all<{ id: number; tag: string; kind: "genre" | "theme" | "mechanic" }>("SELECT universe_id AS id, tag, kind FROM tags ORDER BY universe_id, kind, score DESC")) {
    let entry = tags.get(t.id);
    if (!entry) tags.set(t.id, (entry = { genre: [], theme: [], mechanic: [] }));
    entry[t.kind].push(t.tag);
  }
  const primary = new Map(db.all<{ id: number; tag: string }>("SELECT universe_id AS id, tag FROM primary_genre").map((r) => [r.id, r.tag]));

  const last24 = new Map(
    db.all<{ id: number; avg: number; n: number }>("SELECT universe_id AS id, AVG(avg) AS avg, COUNT(*) AS n FROM hourly WHERE hour > ? GROUP BY universe_id", hourNow - 24).map((r) => [r.id, r]),
  );
  const paired24 = pairedBlocks(db, hourNow, 24, 24, MIN_BLOCKS_24H);
  const paired7 = pairedBlocks(db, hourNow, 168, 168, MIN_BLOCKS_7D);
  const paired30 = pairedDays(db, "daily", today, 30, MIN_DAYS_30D);
  const importedLast = db.get<{ d: number | null }>("SELECT MAX(day) AS d FROM imported_daily")?.d ?? null;
  const importedFresh = importedLast != null && today - importedLast <= 4;
  // Um dia inteiro contra o anterior, e a semana contra a anterior com 4 ou mais dias em comum.
  const imported1 = importedFresh ? pairedDays(db, "imported_daily", importedLast, 1, 1) : new Map<number, Growth>();
  const imported7 = importedFresh ? pairedDays(db, "imported_daily", importedLast, 7, 4) : new Map<number, Growth>();
  const imported30 = importedFresh ? pairedDays(db, "imported_daily", importedLast, 30, 20) : new Map<number, Growth>();
  const importedPeaks = new Map(
    db.all<{ id: number; peak: number; day: number }>("SELECT universe_id AS id, MAX(max) AS peak, day FROM imported_daily GROUP BY universe_id").map((r) => [r.id, r]),
  );
  const ownDays = new Map(
    db.all<{ id: number; days: number; peak: number }>("SELECT universe_id AS id, COUNT(*) AS days, MAX(avg) AS peak FROM daily GROUP BY universe_id").map((r) => [r.id, r]),
  );
  const visits24 = counterBefore(db, hourNow, 24);
  const visits7 = counterBefore(db, hourNow, 168);
  const latest = new Map(
    db.all<{ id: number; hour: number; visits: number }>("SELECT universe_id AS id, MAX(hour) AS hour, visits FROM hourly WHERE hour > ? AND visits IS NOT NULL GROUP BY universe_id", hourNow - 30).map((r) => [r.id, r]),
  );
  const chartCount = new Map(
    db.all<{ id: number; n: number }>("SELECT universe_id AS id, COUNT(*) AS n FROM chart_ranks WHERE last_seen >= ? GROUP BY universe_id", now - 3 * HOUR).map((r) => [r.id, r.n]),
  );
  const sparks = sparklines(db, now);

  const perDay = (before: Map<number, { hour: number; visits: number }>, id: number, days: number): number | null => {
    const a = before.get(id);
    const b = latest.get(id);
    if (!a || !b || b.hour <= a.hour || b.visits < a.visits) return null;
    return ((b.visits - a.visits) / (b.hour - a.hour)) * 24 * days;
  };

  const rows = games.map((g): GameRow => {
    const tag = tags.get(g.id);
    const genre = primary.get(g.id) ?? tag?.genre[0] ?? null;
    const ageDays = Math.max((now - g.created) / DAY, 0);
    const votes = (g.up ?? 0) + (g.down ?? 0);
    const avg24 = last24.get(g.id);
    const v24 = perDay(visits24, g.id, 1);
    const vpd = g.visits != null && ageDays >= 1 ? g.visits / ageDays : null;
    const observedHours = g.lastAt ? (g.lastAt - g.firstSeen) / HOUR : 0;
    const own24 = ratio(paired24.get(g.id));
    const own7 = ratio(paired7.get(g.id));
    const own30 = ratio(paired30.get(g.id));
    const imp = importedPeaks.get(g.id);
    const enough = (avg24?.n ?? 0) >= 6;
    return {
      id: g.id, placeId: g.placeId, name: g.name, creator: g.creator, creatorId: g.creatorId ?? 0, creatorType: g.creatorType, verified: g.verified === 1,
      icon: g.icon, genre, family: genre ? familyOf(genre) : null, genres: tag?.genre ?? [], themes: tag?.theme ?? [], mechanics: tag?.mechanic ?? [],
      og1: g.og1, og2: g.og2, created: g.created, updated: g.updated, maxPlayers: g.maxPlayers, price: g.price,
      ccu: g.ccu, visits: g.visits, favorites: g.favorites, up: g.up, down: g.down,
      likePct: votes >= 20 ? round(((g.up ?? 0) / votes) * 100, 1) : null,
      peak: g.peak, peakAt: g.peakAt,
      importedPeak: imp ? Math.round(imp.peak) : null, importedPeakDay: imp?.day ?? null,
      ageDays: round(ageDays, 1),
      avg24: avg24 && enough ? Math.round(avg24.avg) : null,
      g24: roundOrNull(own24 ?? ratio(imported1.get(g.id)), 4),
      g7: roundOrNull(own7 ?? ratio(imported7.get(g.id)), 4),
      g30: roundOrNull(own30 ?? ratio(imported30.get(g.id)), 4),
      gFirst: g.ccu != null && g.firstPlaying && observedHours >= 0.5 ? round(g.ccu / g.firstPlaying - 1, 4) : null,
      gFirstHours: observedHours >= 0.5 ? round(observedHours, 1) : null,
      visits24: roundOrNull(v24), visits7: roundOrNull(perDay(visits7, g.id, 7)),
      vpd: roundOrNull(vpd),
      accel: v24 != null && vpd ? round(v24 / vpd, 2) : null,
      session: v24 != null && v24 >= 200 && avg24 && enough ? round((avg24.avg * 1440) / v24, 1) : null,
      heat: null, momentum: null, stage: "indefinido",
      charts: chartCount.get(g.id) ?? 0,
      spark: sparks.get(g.id) ?? null,
      firstSeen: g.firstSeen, lastAt: g.lastAt,
      historySource: imp ? "own+imported" : g.lastAt ? "own" : "none",
      gImported: (own24 == null && imported1.has(g.id)) || (own7 == null && imported7.has(g.id)),
    };
  });

  scoreMomentum(rows, (id) => paired24.get(id) ?? imported1.get(id), (id) => paired7.get(id) ?? imported7.get(id));
  for (const row of rows) {
    const own = ownDays.get(row.id);
    row.stage = stageOf(row, own?.days ?? 0, own?.peak ?? null);
  }
  return rows;
}

/** Pesos da pontuação de tração. Componentes sem dado saem da conta e o resto é reponderado. */
export const MOMENTUM_WEIGHTS = { g7: 0.3, g24: 0.25, accel: 0.2, heat: 0.1, youth: 0.1, charts: 0.05 } as const;
/** Peso de um componente neutro (50) misturado sempre, para pouca evidência não gerar nota extrema. */
const PRIOR_WEIGHT = 0.15;

function scoreMomentum(rows: GameRow[], day: (id: number) => Growth | undefined, week: (id: number) => Growth | undefined): void {
  const live = rows.filter((r) => (r.ccu ?? 0) >= 10);
  const heatRatio = (r: GameRow) => (r.vpd && r.ccu != null ? r.ccu / Math.max(r.vpd, 1) : null);
  const defined = (values: (number | null)[]) => values.filter((v): v is number => v != null);
  const rankHeat = percentileRanker(defined(live.map(heatRatio)));
  const g24 = (r: GameRow) => damped(day(r.id));
  const g7 = (r: GameRow) => damped(week(r.id));
  const rank24 = percentileRanker(defined(live.map(g24)));
  const rank7 = percentileRanker(defined(live.map(g7)));
  const rankAccel = percentileRanker(defined(live.map((r) => r.accel)));
  for (const r of live) {
    const ratioNow = heatRatio(r);
    r.heat = ratioNow == null ? null : Math.round(rankHeat(ratioNow) * 100);
    const parts: [number, number | null][] = [
      [MOMENTUM_WEIGHTS.g7, g7(r) == null ? null : rank7(g7(r)!)],
      [MOMENTUM_WEIGHTS.g24, g24(r) == null ? null : rank24(g24(r)!)],
      [MOMENTUM_WEIGHTS.accel, r.accel == null ? null : rankAccel(r.accel)],
      [MOMENTUM_WEIGHTS.heat, r.heat == null ? null : r.heat / 100],
      [MOMENTUM_WEIGHTS.youth, clamp(1 - r.ageDays / 180, 0, 1)],
      [MOMENTUM_WEIGHTS.charts, clamp(r.charts / 4, 0, 1)],
    ];
    let score = 0.5 * PRIOR_WEIGHT;
    let weight = PRIOR_WEIGHT;
    for (const [w, value] of parts) {
      if (value == null) continue;
      score += w * value;
      weight += w;
    }
    r.momentum = Math.round((score / weight) * 100);
  }
}

export function medianOf(rows: readonly GameRow[], pick: (row: GameRow) => number | null): number | null {
  return median(rows.map(pick).filter((v): v is number => v != null));
}
