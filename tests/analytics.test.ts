import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Analysis } from "../server/src/analytics/index.ts";
import { analyze, gameDetail } from "../server/src/analytics/index.ts";
import { daysAboveHalf, findEpisodes } from "../server/src/analytics/trends.ts";
import { DAY, HOUR } from "../server/src/config.ts";
import { rollup } from "../server/src/collector/rollup.ts";
import { Db } from "../server/src/db/index.ts";
import { queryGames } from "../shared/query.ts";
import { proportionDiff, wilsonLower } from "../shared/stats.ts";
import { seedSynthetic } from "./helpers/synthetic.ts";

const now = Math.floor(Date.UTC(2026, 5, 15, 18) / 1000);

function addGame(db: Db, id: number, over: Record<string, string | number> = {}): void {
  const row = { universe_id: id, root_place_id: id * 10, name: `Jogo ${id}`, created_at: now - 400 * DAY, updated_at: now - DAY, first_seen_at: now - 20 * DAY, playing: 100, visits: 1_000_000, last_snapshot_at: now, creator_id: id, tier: 1, ...over };
  db.run(`INSERT INTO games(${Object.keys(row).join(",")}) VALUES (${Object.keys(row).map(() => "?").join(",")})`, ...Object.values(row));
}

function addHours(db: Db, id: number, hours: number, value: (hoursAgo: number) => number | null): void {
  for (let ago = hours; ago >= 0; ago--) {
    const v = value(ago);
    if (v != null) db.run("INSERT INTO snapshots(universe_id, ts, playing, visits) VALUES (?, ?, ?, ?)", id, now - ago * HOUR, v, 1_000_000 - ago * 100);
  }
}

test("crescimento de 24 h compara horários iguais e ignora buracos na coleta", () => {
  const db = new Db(":memory:");
  addGame(db, 1);
  // Público dobra de um dia para o outro, com pico à noite, e a coleta parou 12 h ontem.
  addHours(db, 1, 47, (ago) => {
    const evening = (18 - ago + 48) % 24 >= 12 ? 3 : 1;
    if (ago >= 30 && ago < 42) return null;
    return (ago < 24 ? 200 : 100) * evening;
  });
  rollup(db, now);
  const [row] = analyze(db, now).rows;
  assert.ok(Math.abs(row!.g24! - 1) < 0.02, `esperado +100%, veio ${row!.g24}`);
  assert.equal(row!.g7, null, "sem 8 dias não há crescimento semanal");
  assert.equal(row!.visits24, 2400);
});

test("sem histórico suficiente as métricas ficam vazias, não zeradas", () => {
  const db = new Db(":memory:");
  addGame(db, 1, { first_seen_at: now });
  addHours(db, 1, 0, () => 100);
  rollup(db, now);
  const [row] = analyze(db, now).rows;
  for (const key of ["g24", "g7", "g30", "visits24", "avg24", "session", "accel"] as const) assert.equal(row![key], null, key);
  assert.equal(row!.ccu, 100);
});

test("contador de visitas que anda para trás não gera número negativo", () => {
  const db = new Db(":memory:");
  addGame(db, 1);
  for (let ago = 30; ago >= 0; ago--) db.run("INSERT INTO snapshots(universe_id, ts, playing, visits) VALUES (1, ?, 50, ?)", now - ago * HOUR, ago > 10 ? 9000 : 100);
  rollup(db, now);
  assert.equal(analyze(db, now).rows[0]!.visits24, null);
});

test("base vazia não quebra a análise", () => {
  const a = analyze(new Db(":memory:"), now);
  assert.equal(a.rows.length, 0);
  assert.equal(a.overview.totals.ccu, 0);
});

test("onda de gênero abre com 25% de alta e fecha ao devolver metade", () => {
  const flat = (v: number, n: number) => Array.from({ length: n }, () => v);
  const values = [...flat(100, 20), ...Array.from({ length: 15 }, (_, i) => 100 + i * 30), ...flat(520, 5), ...Array.from({ length: 20 }, (_, i) => Math.max(120, 520 - i * 40))];
  const points = values.map((v, i): [number, number] => [i * DAY, v]);
  const market = values.map((_, i): [number, number] => [i * DAY, 10_000]);
  const episodes = findEpisodes("x", "X", points, market);
  assert.equal(episodes.length, 1);
  assert.ok(episodes[0]!.ended !== null && episodes[0]!.days > 15 && episodes[0]!.days < 45);
  assert.deepEqual(findEpisodes("x", "X", market, market), [], "série parada não é onda");
});

test("vida útil do jogo separa quem já caiu de quem ainda está no auge", () => {
  const series = (f: (d: number) => number) => new Map(Array.from({ length: 60 }, (_, d) => [d, f(d)]));
  assert.deepEqual(daysAboveHalf(series((d) => (d < 10 ? 100 : d < 30 ? 1000 : 50))), { days: 20, finished: true });
  assert.equal(daysAboveHalf(series(() => 1000))!.finished, false);
  assert.equal(daysAboveHalf(new Map([[1, 500]])), null);
});

test("intervalos estatísticos seguram amostras pequenas", () => {
  assert.ok(wilsonLower(3, 3) < 0.5);
  assert.ok(wilsonLower(900, 1000) > 0.87);
  const small = proportionDiff(2, 3, 1, 3);
  assert.ok(small.lo < 0 && small.hi > 0);
  assert.ok(proportionDiff(600, 1000, 300, 1000).lo > 0.2);
});

let big: Analysis;
let bigDb: Db;
before(() => {
  bigDb = new Db(":memory:");
  seedSynthetic(bigDb, { games: 700, days: 16, now });
  big = analyze(bigDb, now);
});

test("cada jogo conta em um único gênero, então as partes somam o mercado", () => {
  const families = big.genres.filter((g) => !g.parent);
  const share = families.reduce((s, g) => s + g.share, 0);
  assert.ok(Math.abs(share - 1) < 0.001, `soma ${share}`);
  assert.equal(families.reduce((s, g) => s + g.games, 0), big.rows.filter((r) => r.genre).length);
});

test("notas ficam entre 0 e 100 e amostra pequena não recebe nota", () => {
  for (const g of big.genres) {
    if (g.active < 8) assert.equal(g.opportunity, null);
    else assert.ok(g.opportunity! >= 0 && g.opportunity! <= 100 && g.saturation! >= 0 && g.saturation! <= 100);
  }
  for (const r of big.rows) assert.ok(r.momentum == null || (r.momentum >= 0 && r.momentum <= 100));
});

test("emergentes não são os gigantes do mercado", () => {
  assert.ok(big.trends.emerging.length > 0);
  for (const id of big.trends.emerging) assert.ok((big.byId.get(id)!.avg24 ?? 0) <= 8000);
});

test("busca, filtro e ordenação", () => {
  const page = queryGames(big.rows, { genre: "simulator", sort: "g7", dir: "desc", size: 20 });
  assert.ok(page.total > 0 && page.rows.every((r) => r.family === "simulator"));
  const values = page.rows.map((r) => r.g7).filter((v) => v != null);
  assert.deepEqual(values, [...values].sort((a, b) => b - a));
  const asc = queryGames(big.rows, { sort: "g7", dir: "asc", size: 200, page: Math.ceil(big.rows.length / 200) }).rows;
  assert.equal(asc.at(-1)!.g7, null, "sem dado fica no fim nas duas direções");
  assert.ok(queryGames(big.rows, { q: "péT simulátor" }).total > 0, "busca ignora acento e caixa");
  assert.equal(queryGames(big.rows, { q: "zzzzzz" }).total, 0);
});

test("detalhe traz explicações com origem declarada", () => {
  const detail = gameDetail(bigDb, big, big.trends.emerging[0]!)!;
  assert.ok(detail.insights.length > 0);
  for (const i of detail.insights) assert.ok(["analysis", "calculated", "hypothesis"].includes(i.provenance));
  assert.ok(!detail.similar.includes(detail.row.id));
  assert.equal(gameDetail(bigDb, big, 99_999_999), null);
});
