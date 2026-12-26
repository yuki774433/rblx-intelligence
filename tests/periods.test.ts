import assert from "node:assert/strict";
import { test } from "node:test";
import { comparePeriods } from "../shared/periods.ts";
import type { GameHistory, HistoryPoint } from "../shared/types.ts";

const DAY = 86_400;
const TODAY = 20_800;
const now = TODAY * DAY + 5000;
const point = (day: number, avg: number, readings: number, visits: number): HistoryPoint => ({ t: day * DAY, avg, min: avg - 10, max: avg + 10, visits, readings });
const history = (own: HistoryPoint[], imported: HistoryPoint[]): GameHistory =>
  ({ id: 1, range: "90d", resolution: "day", own, imported: imported.length ? { source: "x", url: "https://x", points: imported } : null });

test("compara os últimos dias fechados com os anteriores", () => {
  const own = Array.from({ length: 16 }, (_, i) => point(TODAY - 15 + i, i < 8 ? 100 : 150, 24, i * 1000));
  const c = comparePeriods(history(own, []), 7, now);
  assert.equal(c.paired, 7);
  assert.equal(c.points.at(-1)!.day, TODAY - 1, "hoje ainda não fechou e fica fora");
  assert.deepEqual(c.avg, { current: 150, previous: 100 });
  assert.deepEqual(c.peak, { current: 160, previous: 110 });
  assert.deepEqual(c.visits, { current: 7000, previous: 7000 });
});

test("dia com poucas leituras sai da média, mas o contador de visitas continua valendo", () => {
  const imported = Array.from({ length: 15 }, (_, i) => point(TODAY - 15 + i, 100, i < 6 ? 3 : 20, i * 500));
  const c = comparePeriods(history([], imported), 7, now);
  assert.equal(c.paired, 2);
  assert.equal(c.avg, null);
  assert.equal(c.peak, null);
  assert.deepEqual(c.visits, { current: 3500, previous: 3500 });
});

test("nossa coleta incompleta não substitui um dia importado", () => {
  const imported = Array.from({ length: 14 }, (_, i) => point(TODAY - 14 + i, 100, 20, i));
  const c = comparePeriods(history([point(TODAY - 1, 999, 1, 13)], imported), 7, now);
  assert.equal(c.points.at(-1)!.current, 100);
});
