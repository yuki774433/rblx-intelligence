import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FakeRoblox } from "./helpers/fake-roblox.ts";
import { fakeGame, startFakeRoblox } from "./helpers/fake-roblox.ts";
import { parseGameLink } from "../shared/query.ts";

// A configuração é lida uma vez, na importação: o ambiente vem antes dos módulos.
let fake: FakeRoblox;
let modules: Awaited<ReturnType<typeof load>>;
const work = mkdtempSync(join(tmpdir(), "rblx-"));

async function load() {
  return {
    ...(await import("../server/src/db/index.ts")), ...(await import("../server/src/collector/pipeline.ts")), ...(await import("../server/src/analytics/index.ts")),
    ...(await import("../server/src/collector/store.ts")), ...(await import("../server/src/collector/import-history.ts")), ...(await import("../server/src/collector/discover.ts")), ...(await import("../server/src/api/app.ts")),
    ...(await import("../server/src/export.ts")), ...(await import("../shared/history.ts")),
  };
}

before(async () => {
  fake = await startFakeRoblox([
    ...Array.from({ length: 60 }, (_, i) => fakeGame(i + 1, { name: `Pet Simulator ${i + 1}`, playing: 2000 - i * 30 })),
    fakeGame(900, { name: "Tycoon vazio", playing: 0, visits: 12, created: "2020-01-01T00:00:00Z" }),
  ]);
  const web = join(work, "web");
  mkdirSync(web);
  writeFileSync(join(web, "index.html"), '<html data-mode="live"></html>');
  Object.assign(process.env, { ROBLOX_BASE_OVERRIDE: fake.url, ROBLOX_MIN_GAP_MS: "1", WEB_DIST: web, CYCLE_MINUTES: "15", EARLIER_DIR: join(work, "historico") });
  modules = await load();
});
after(() => fake.close());

const now = () => Math.floor(Date.now() / 1000);

test("um ciclo descobre, lê, classifica e grava jogos", async () => {
  const { Db, Collector } = modules;
  const db = new Db(":memory:");
  const report = await new Collector(db).cycle();
  assert.equal(report.status, "ok", report.notes.join("; "));
  const { n } = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM games")!;
  assert.equal(n, 60, "o jogo vazio e antigo fica de fora");
  const game = db.get<{ icon_url: string; up_votes: number; pass_median: number; peak_playing: number }>("SELECT * FROM games WHERE universe_id = 1")!;
  assert.equal(game.icon_url, "https://tr.rbxcdn.com/1");
  assert.equal(game.up_votes, 900);
  assert.equal(game.pass_median, 299);
  assert.equal(game.peak_playing, 2000);
  assert.ok(db.get("SELECT 1 FROM chart_ranks WHERE sort_id = 'top-playing-now' AND universe_id = 1 AND best_rank = 1"));
  assert.equal(db.get<{ status: string }>("SELECT status FROM runs ORDER BY id DESC")!.status, "ok");
});

test("falha na descoberta não impede as leituras", async () => {
  const { Db, Collector } = modules;
  const db = new Db(":memory:");
  const collector = new Collector(db);
  await collector.cycle();
  db.run("UPDATE games SET next_due_at = 0");
  db.run("DELETE FROM snapshots");
  fake.fail.push({ path: "get-sorts", status: 400, times: 5 });
  const report = await collector.cycle({ discovery: "off" });
  fake.fail.length = 0;
  assert.equal(report.status, "partial");
  assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM snapshots")!.n, 60);
});

test("pico só sobe, e mudanças do jogo ficam registradas", () => {
  const { Db, Store } = modules;
  const db = new Db(":memory:");
  const store = new Store(db);
  const info = { universeId: 1, rootPlaceId: 10, name: "A", description: "", creatorId: 1, creatorName: "c", creatorType: "User" as const, creatorVerified: false, genreL1: null, genreL2: null, maxPlayers: 10, price: null, createdAt: 1000, updatedAt: 1000, playing: 500, visits: 100, favorites: null };
  const t = now();
  store.saveReadings([info], new Map(), t);
  store.saveReadings([{ ...info, playing: 300, name: "B", updatedAt: 9000, visits: null }], new Map(), t + 60);
  const game = db.get<{ peak_playing: number; peak_at: number; playing: number; visits: number }>("SELECT * FROM games")!;
  assert.deepEqual([game.peak_playing, game.peak_at, game.playing, game.visits], [500, t, 300, 100], "visita ausente mantém a última conhecida");
  assert.deepEqual(db.all<{ field: string }>("SELECT field FROM changes ORDER BY field").map((c) => c.field), ["atualizacao", "nome"]);
  assert.equal(db.get<{ visits: number | null }>("SELECT visits FROM snapshots WHERE ts = ?", t + 60)!.visits, null, "a leitura guarda o que veio, sem inventar");
});

test("jogo só sai da coleta depois de faltar várias vezes", () => {
  const { Db, Store } = modules;
  const db = new Db(":memory:");
  const store = new Store(db);
  db.run("INSERT INTO games(universe_id, root_place_id, name, created_at, updated_at, first_seen_at) VALUES (1, 1, 'x', 0, 0, 0)");
  const status = () => db.get<{ status: string }>("SELECT status FROM games")!.status;
  for (let i = 0; i < 5; i++) store.markMissing([1], now());
  assert.equal(status(), "active");
  store.markMissing([1], now());
  assert.equal(status(), "unavailable");
});

test("com a base cheia, um jogo em alta toma o lugar do mais parado", () => {
  const { Db, Store, chooseNewcomers } = modules;
  const db = new Db(":memory:");
  const store = new Store(db);
  const t = now();
  const old = t - 400 * 86_400;
  const game = (universeId: number, playing: number, createdAt = old) => ({ universeId, rootPlaceId: universeId, name: `J${universeId}`, description: "", creatorId: 1, creatorName: "c", creatorType: "User" as const, creatorVerified: false, genreL1: null, genreL2: null, maxPlayers: 10, price: null, createdAt, updatedAt: old, playing, visits: 100, favorites: null });
  store.addCandidates("busca:x", [1, 2, 3, 4, 5].map((universeId) => ({ universeId, playing: null })), t);
  store.saveReadings([game(1, 10), game(2, 12), game(3, 14), game(4, 6), game(5, 9000), game(6, 5)], new Map(), t);
  // O 1 está parado agora, mas teve público nesta semana; o 4 está numa lista oficial; o 6 foi pedido por link.
  db.run("INSERT INTO daily(universe_id, day, hours, avg, min, max) VALUES (1, ?, 5, 300, 10, 700)", Math.floor(t / 86_400) - 1);
  store.saveChart("em-alta", "Em alta", [4], t);

  const full = chooseNewcomers(store, [game(10, 5000), game(11, 8, t - 86_400), game(12, 20)], 0, 300, t);
  assert.deepEqual(full.enter.map((g) => g.universeId), [10, 11], "o recém-nascido entra com pouco público; o antigo de 20 não vale o dobro de ninguém");
  assert.deepEqual(full.leave, [2, 3]);
  assert.equal(chooseNewcomers(store, [game(10, 5000), game(11, 8, t - 86_400)], 0, 1, t).leave.length, 1, "respeita o limite de trocas");
  assert.deepEqual(chooseNewcomers(store, [game(12, 20), game(13, 6)], 2, 300, t), { enter: [game(12, 20), game(13, 6)], leave: [] }, "havendo vaga, ninguém sai");
});

test("jogo recusado ou aposentado volta quando reaparece com público", () => {
  const { Db, Store } = modules;
  const db = new Db(":memory:");
  const store = new Store(db);
  const t = now();
  const see = (playing: number, live = true) => store.addCandidates("busca:x", [{ universeId: 1, playing }], t, live);
  assert.equal(see(10), 1);
  store.rejectCandidates([{ universeId: 1, playing: 8 }], t);
  assert.deepEqual(store.takeCandidates(5), []);
  see(12);
  see(5000, false);
  assert.deepEqual(store.takeCandidates(5), [], "variação pequena ou número antigo não reabre");
  see(400);
  assert.deepEqual(store.takeCandidates(5), [1]);

  db.run("INSERT INTO games(universe_id, root_place_id, name, created_at, updated_at, first_seen_at) VALUES (2, 2, 'x', 0, 0, 0)");
  const again = () => store.addCandidates("busca:x", [{ universeId: 2, playing: 900 }], t);
  assert.equal(again(), 0, "já acompanhado");
  store.retire([2]);
  assert.equal(again(), 1);
});

test("faixas de leitura", () => {
  const { tierFor } = modules;
  const base = { now: 1e9, firstSeen: 0, created: 0, inCharts: false };
  assert.equal(tierFor({ ...base, playing: 800 }), 1);
  assert.equal(tierFor({ ...base, playing: 10, inCharts: true }), 1);
  assert.equal(tierFor({ ...base, playing: 60 }), 2);
  assert.equal(tierFor({ ...base, playing: 8 }), 3);
  assert.equal(tierFor({ ...base, playing: 1 }), 4);
  assert.equal(tierFor({ ...base, playing: 8, firstSeen: 1e9 - 60, created: 1e9 - 86_400 }), 1, "jogo recém-nascido é observado de perto");
});

test("CSV importado é lido pelo nome das colunas", () => {
  const { parseRollup } = modules;
  const rows = parseRollup("date,avg_ccu,universe_id,samples,peak_ccu,low_ccu\n2026-01-02,100.5,7,39,180,50\n2026-01-02,,8,1,,\nlixo,1,x,2,3,4\n");
  assert.deepEqual(rows, [{ id: 7, readings: 39, avg: 100.5, min: 50, max: 180, visits: null }]);
  assert.deepEqual(parseRollup("<html>erro</html>"), []);
});

test("links do Roblox em vários formatos", () => {
  assert.deepEqual(parseGameLink("https://www.roblox.com/games/920587237/Adopt-Me"), { placeId: 920587237 });
  assert.deepEqual(parseGameLink("https://www.roblox.com/pt/games/920587237"), { placeId: 920587237 });
  assert.deepEqual(parseGameLink("920587237"), { placeId: 920587237 });
  assert.equal(parseGameLink("https://exemplo.com/1234"), null);
});

test("API, acompanhar jogo por link e exportação estática", async () => {
  const { Db, Collector, analyze, createApp, exportSite, shardOf, unpackHistory } = modules;
  const db = new Db(":memory:");
  const collector = new Collector(db);
  await collector.cycle();
  let analysis = analyze(db);
  const app = await createApp({ db, version: "teste", analysis: () => analysis, refresh: async () => void (analysis = analyze(db)), collector });
  const get = async (url: string) => (await app.inject({ url })).json();

  assert.equal((await get("/api/games?q=pet&size=5")).rows.length, 5);
  assert.equal((await app.inject({ url: "/api/games?sort=lixo" })).statusCode, 400);
  assert.equal((await app.inject({ url: "/api/games/123456" })).statusCode, 404);
  const first = await app.inject({ url: "/api/overview" });
  assert.equal((await app.inject({ url: "/api/overview", headers: { "if-none-match": first.headers.etag as string } })).statusCode, 304);

  const tracked = await app.inject({ method: "POST", url: "/api/track", payload: { link: "https://www.roblox.com/games/9000/x" } });
  assert.deepEqual(tracked.json(), { id: 900 });
  assert.equal((await get("/api/games/900")).row.name, "Tycoon vazio");

  const out = join(work, "site");
  exportSite(db, analysis, out, "teste");
  assert.match(readFileSync(join(out, "index.html"), "utf8"), /data-mode="static"/);
  const history = JSON.parse(readFileSync(join(out, "data/history", `${shardOf(1)}.json`), "utf8"));
  assert.equal(unpackHistory(1, "7d", history[1], now()).own[0]!.avg, 2000);
  assert.ok(existsSync(join(out, "data/catalog.json")));
  await app.close();
});
