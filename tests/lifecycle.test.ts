import assert from "node:assert/strict";
import { test } from "node:test";
import { sinceEarlier } from "../server/src/analytics/earlier.ts";
import { lifeStages } from "../shared/lifecycle.ts";
import type { GameRow, TrendEpisode, Trends } from "../shared/types.ts";

const DAY = 86_400;
const day = (n: number) => (20_000 + n) * DAY;
const series = (tag: string, share: (i: number) => number): Trends["tagSeries"][number] => ({ tag, label: tag, games: 10, points: Array.from({ length: 40 }, (_, i) => [day(i), share(i)]) });
const wave = (tag: string, started: number, peak: number, ended: number | null): TrendEpisode => ({ tag, label: tag, started: day(started), peakDay: day(peak), ended: ended == null ? null : day(ended), days: (ended ?? 39) - started, peakGrowth: 1 });

test("cada tendência cai em uma fase só", () => {
  const stages = lifeStages({
    generatedAt: day(39),
    tagSeries: [
      series("nova", (i) => (i < 32 ? 0.01 : 0.02)), series("longa", (i) => 0.01 + i * 0.001), series("passada", (i) => (i === 25 || i === 24 || i === 26 ? 0.03 : 0.02)),
      series("fria", (i) => (i > 10 && i < 20 ? 0.03 : 0.01)), series("firme", () => 0.05), series("voltou", () => 0.03), series("minuscula", () => 0.0001),
    ],
    episodes: [wave("nova", 32, 37, null), wave("longa", 10, 39, null), wave("passada", 20, 25, null), wave("fria", 11, 15, 20), wave("voltou", 5, 12, 20)],
  });
  const tags = Object.fromEntries(Object.entries(stages).map(([k, list]) => [k, list.map((e) => e.tag)]));
  assert.deepEqual(tags, { comecando: ["nova"], subindo: ["longa"], perdendo: ["passada"], acabou: ["fria"], estavel: ["firme"] });
});

test("ganho de visitas só compara contadores válidos", () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, visits: 2_000_000 + i * 1_000_000, lastAt: day(40) })) as GameRow[];
  const readings = new Map(rows.map((r) => [r.id, { t: day(0), ccu: 5, visits: 1_000_000, favorites: 0, up: 0, down: 0 }]));
  readings.set(1, { t: day(0), ccu: 5, visits: 9e9, favorites: 0, up: 0, down: 0 });
  readings.set(2, { t: day(38), ccu: 5, visits: 1, favorites: 0, up: 0, down: 0 });
  const since = sinceEarlier(rows, readings)!;
  assert.equal(since.games, 38, "contador que encolheu e leitura recente demais ficam de fora");
  assert.equal(since.gained[0]!.id, 40);
  assert.equal(since.gained[0]!.perDay, 1_000_000);
  assert.equal(sinceEarlier(rows.slice(0, 10), readings), null);
});
