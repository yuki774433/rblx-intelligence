import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFound, parseGame, RobloxApi } from "../server/src/roblox/api.ts";
import { mapLimit, RobloxError, RobloxHttp } from "../server/src/roblox/http.ts";
import { fakeGame, startFakeRoblox } from "./helpers/fake-roblox.ts";

const raw = { id: 5, rootPlaceId: 50, name: " Jogo ", description: null, creator: { id: 9, name: "Eu", type: "Group" }, playing: 0, visits: 10, created: "2025-01-01T00:00:00Z", updated: "2025-02-01T00:00:00Z", favoritedCount: 3 };

test("zero jogadores é medição; campo ausente descarta a leitura", () => {
  assert.equal(parseGame(raw)?.playing, 0);
  const { playing: _playing, ...without } = raw;
  assert.equal(parseGame(without), null);
  assert.equal(parseGame({ ...raw, playing: "12" }), null);
});

test("visitas ausentes viram null, nunca zero", () => {
  const { visits: _visits, ...without } = raw;
  assert.equal(parseGame(without)?.visits, null);
});

test("anúncio pago não conta como descoberta", () => {
  assert.equal(parseFound({ universeId: 1, playerCount: 5, isSponsored: true }), null);
  assert.deepEqual(parseFound({ universeId: 1 }), { universeId: 1, playing: null });
});

test("429 é respeitado, repetido e contado", async () => {
  const fake = await startFakeRoblox([fakeGame(1)]);
  try {
    const http = new RobloxHttp({ minGapMs: 1, timeoutMs: 2000, baseOverride: fake.url });
    fake.fail.push({ path: "/v1/games", status: 429, times: 1, retryAfter: 1 });
    const started = Date.now();
    const { items, failed } = await new RobloxApi(http).games([1]);
    assert.equal(items.length, 1);
    assert.equal(failed.length, 0);
    assert.equal(http.stats.throttled, 1);
    assert.ok(Date.now() - started >= 950, "esperou o retry-after");
  } finally {
    await fake.close();
  }
});

test("cota de um pedido por minuto não segura a etapa além do prazo", async () => {
  let calls = 0;
  const fetchImpl = (async () => {
    calls++;
    return new Response(JSON.stringify({ searchResults: [], nextPageToken: "outra" }), { headers: { "x-ratelimit-limit": "1, 1;w=60" } });
  }) as typeof fetch;
  const http = new RobloxHttp({ minGapMs: 1, timeoutMs: 2000, fetchImpl });
  const api = new RobloxApi(http);
  const started = Date.now();
  const results = await http.within(5000, () => mapLimit(["a", "b", "c"], 1, (word) => api.search(word, 2)));
  assert.ok(Date.now() - started < 1000, "desistiu na hora, porque a janela vira depois do prazo");
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected", "rejected"]);
  assert.equal(calls, 1, "com a cota apertada, não gasta pedido com a segunda página");
});

test("erro do servidor espaça os pedidos seguintes em vez de insistir em rajada", async () => {
  const at: number[] = [];
  const fetchImpl = (async () => {
    at.push(Date.now());
    return at.length <= 3 ? new Response("", { status: 503 }) : new Response("{}");
  }) as typeof fetch;
  const http = new RobloxHttp({ minGapMs: 20, timeoutMs: 2000, fetchImpl });
  const url = "https://games.roblox.com/v1/games";
  await Promise.all([http.getJson(url), http.getJson(url), http.getJson(url)]);
  assert.equal(http.stats.errors, 0, "todos deram certo na segunda tentativa");
  // Três erros seguidos: o intervalo de 20 ms passa a 160 ms e encolhe a cada acerto.
  assert.ok(at[4]! - at[3]! >= 100, `esperou ${at[4]! - at[3]!} ms`);
});

test("o prazo vale só para o trabalho que o pediu", async () => {
  const fetchImpl = (async () => {
    await new Promise((r) => setTimeout(r, 30));
    return new Response("{}");
  }) as typeof fetch;
  const http = new RobloxHttp({ minGapMs: 1, timeoutMs: 2000, fetchImpl });
  const twice = async () => {
    await http.getJson("https://games.roblox.com/v1/games");
    await http.getJson("https://games.roblox.com/v1/games");
  };
  const [short, long] = await Promise.allSettled([http.within(10, twice), http.within(5000, twice)]);
  assert.equal(short.status, "rejected");
  assert.equal(long.status, "fulfilled");
});

test("um lote com erro não derruba os outros", async () => {
  const fake = await startFakeRoblox(Array.from({ length: 120 }, (_, i) => fakeGame(i + 1)));
  try {
    const http = new RobloxHttp({ minGapMs: 1, timeoutMs: 2000, baseOverride: fake.url });
    fake.fail.push({ path: "/v1/games", status: 400, times: 1 });
    const { items, failed } = await new RobloxApi(http).games([...fake.games.keys()]);
    assert.equal(items.length + failed.length, 120);
    assert.equal(failed.length, 50);
  } finally {
    await fake.close();
  }
});

test("erro 404 não é repetido", async () => {
  const fake = await startFakeRoblox([]);
  try {
    const http = new RobloxHttp({ minGapMs: 1, timeoutMs: 2000, baseOverride: fake.url });
    await assert.rejects(http.getJson("https://games.roblox.com/nada"), (e: RobloxError) => e.status === 404);
    assert.equal(http.stats.requests, 1);
  } finally {
    await fake.close();
  }
});

test("mapLimit nunca passa do limite", async () => {
  let running = 0;
  let max = 0;
  await mapLimit(Array.from({ length: 20 }), 3, async () => {
    max = Math.max(max, ++running);
    await new Promise((r) => setTimeout(r, 2));
    running--;
  });
  assert.equal(max, 3);
});
