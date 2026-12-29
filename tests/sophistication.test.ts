import assert from "node:assert/strict";
import { test } from "node:test";
import { ngrams } from "../shared/names.ts";
import { commonMeans, dailyVisits, dayParts, foldParts, weekdays } from "../shared/shares.ts";
import { differenceTest, genreMemory, sophisticationMap } from "../shared/sophistication.ts";
import type { GameHistory, GameRow } from "../shared/types.ts";

const DAY = 86_400;
const NOW = Date.UTC(2026, 11, 28) / 1000;
let id = 0;
const game = (genre: string, extra: Partial<GameRow> = {}): GameRow => {
  const ageDays = extra.ageDays ?? 60;
  return { id: ++id, name: `Game ${id}`, genre, family: "", genres: [genre], themes: [], mechanics: [], ccu: 600, avg24: 600, visits: 1000, created: NOW - ageDays * DAY, ...extra, ageDays } as GameRow;
};
const many = (n: number, genre: string, extra: (i: number) => Partial<GameRow> = () => ({})) => Array.from({ length: n }, (_, i) => game(genre, extra(i)));

test("cada subgênero cai no estágio que as medidas mandam", () => {
  const rows = [
    // Cinco subgêneros pequenos e pouco visitados embaixo, para dar posição aos outros.
    ...many(8, "heist"), ...many(9, "co-op-horror", () => ({ visits: 2000 })),
    ...many(10, "clicker", () => ({ visits: 3000 })), ...many(11, "digging", () => ({ visits: 4000 })), ...many(12, "merge", () => ({ visits: 5000 })),
    // Muito visto, com uma mecânica padrão só.
    ...many(20, "escape", () => ({ visits: 50_000, mechanics: ["quests"] })),
    // Muito visto, com três mecânicas padrão.
    ...many(24, "steal-a", () => ({ visits: 60_000, mechanics: ["base", "upgrades", "chase"] })),
    // Muito visto, com o público em poucos jogos antigos.
    ...many(30, "life-rp", (i) => (i < 2 ? { ccu: 90_000, avg24: 90_000, ageDays: 2000, visits: 9e6 } : { ccu: 20, avg24: 20, visits: 70_000 })),
    ...many(4, "racing"),
  ];
  const stage = Object.fromEntries(sophisticationMap(rows).genres.map((g) => [g.tag, g.stage]));
  assert.equal(stage.heist, 1);
  assert.equal(stage.escape, 3);
  assert.equal(stage["steal-a"], 4);
  assert.equal(stage["life-rp"], 5);
  assert.equal(stage.racing, undefined, "menos de 8 jogos não tem estágio");
});

test("recurso de divulgação não vira mecânica padrão", () => {
  const rows = [...many(20, "steal-a", () => ({ mechanics: ["codes", "group-reward"] })), ...many(60, "escape", () => ({ mechanics: ["quests"] }))];
  assert.deepEqual(sophisticationMap(rows).genres.find((g) => g.tag === "steal-a")!.standard, []);
});

test("estreia com traço raro é comparada com a comum, e quem não teve nada lido fica fora", () => {
  const rows = [
    ...many(100, "escape", (i) => ({ mechanics: ["coop"], ccu: i < 40 ? 900 : 50, avg24: i < 40 ? 900 : 50 })),
    ...many(12, "escape", (i) => ({ mechanics: ["coop"], themes: [["space", "school", "food"][i % 3]!], ccu: 900, avg24: 900 })),
    ...many(30, "escape"),
  ];
  const d = differenceTest(rows, ["escape"])!;
  assert.deepEqual([d.rare.games, d.rare.ok, d.common.games, d.common.ok], [12, 12, 100, 40]);
  assert.equal(d.sure, true);
  assert.equal(differenceTest(rows.slice(0, 100), ["escape"]), null, "sem os dois lados não há comparação");
});

test("palavras repetidas juntam plural e não contam a mesma ideia duas vezes", () => {
  const names = ["Steal a Pet", "Steal a Car", "Steal a Dog", "Anomaly Elevator", "Find Anomalies", "Anomaly Night"];
  const words = genreMemory(names.map((name) => game("steal-a", { name })), "steal-a", NOW).words;
  assert.deepEqual(words.map((w) => [w.text.toLowerCase().slice(0, 5), w.games]).sort(), [["anoma", 3], ["steal", 3]]);
  assert.ok([...ngrams("don t steal").values()].includes("don't steal"));
});

test("crescimento conta os jogos que já existiam e termina no total", () => {
  const memory = genreMemory(many(12, "escape", (i) => ({ ageDays: 30 + i * 40 })), "escape", NOW);
  assert.equal(memory.growth.at(-1)!.games, 12);
  assert.ok(memory.growth.every((p, i, all) => i === 0 || p.games >= all[i - 1]!.games));
  assert.equal(memory.years.reduce((n, y) => n + y.games, 0), 12);
});

test("pizza do dia pesa cada hora igual e exige as 24", () => {
  const hour = (t: number) => Math.floor(t / 3600) % 24;
  const points = Array.from({ length: 48 }, (_, i) => ({ t: i * 3600, v: hour(i * 3600) < 6 ? 300 : 100 }));
  // Vinte leituras a mais na mesma hora não mudam a fatia dela.
  const extra = Array.from({ length: 20 }, () => ({ t: 3600, v: 300 }));
  assert.deepEqual(dayParts([...points, ...extra], hour)!.map((p) => p.value), [300, 100, 100, 100]);
  assert.equal(dayParts(points.filter((p) => hour(p.t) !== 13), hour), null);
});

test("dia da semana mede o ritmo, não o crescimento", () => {
  const monday = Date.UTC(2026, 10, 2) / 1000;
  const days = (n: number, v: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ t: monday + i * DAY, v: v(i) }));
  // Domingo com o dobro dos outros dias, num jogo que cresce 10% ao dia.
  const flat = weekdays(days(28, (i) => (i % 7 === 6 ? 200 : 100)))!;
  assert.deepEqual([flat[0]!.label, flat[6]!.label], ["Segunda", "Domingo"]);
  assert.ok(Math.abs(flat[6]!.value / flat[0]!.value - 2) < 1e-9);
  const growing = weekdays(days(28, (i) => (i % 7 === 6 ? 200 : 100) * 1.1 ** i))!;
  assert.ok(Math.abs(growing[6]!.value / growing[2]!.value - 2) < 0.2);
  // Só crescimento: os sete dias ficam iguais.
  const trend = weekdays(days(28, (i) => 100 * 1.1 ** i))!;
  assert.ok(Math.max(...trend.map((p) => p.value)) - Math.min(...trend.map((p) => p.value)) < 1e-9);
  // Precisa de 13 dias seguidos para os sete terem uma semana inteira em volta.
  assert.notEqual(weekdays(days(13, () => 5)), null);
  assert.equal(weekdays(days(12, () => 5)), null);
});

test("comparação usa só os horários em que todos foram lidos", () => {
  const a = [{ t: 0, v: 1000 }, { t: 3600, v: 10 }, { t: 7200, v: 20 }];
  const b = [{ t: 3700, v: 30 }, { t: 7300, v: 50 }];
  const common = commonMeans([a, b], 3600)!;
  assert.deepEqual([common.means, common.slots], [[15, 40], 2]);
  assert.equal(commonMeans([a.slice(0, 1), b], 3600), null);
});

test("visitas por dia só entre dias seguidos, e as fatias pequenas ficam para o resto", () => {
  const point = (day: number, visits: number) => ({ t: day * DAY + 3600, avg: 1, visits });
  const history = { own: [point(1, 100), point(2, 150), point(5, 900), point(6, 1000)], imported: null } as unknown as GameHistory;
  assert.deepEqual(dailyVisits(history, 9 * DAY).map((p) => p.v), [50, 100]);
  // O dia em andamento fica fora, e o contador importado completa os dias sem leitura nossa.
  assert.deepEqual(dailyVisits(history, 6 * DAY + 7200).map((p) => p.v), [50]);
  const joined = { ...history, imported: { points: [point(0, 70), point(1, 90)] } } as unknown as GameHistory;
  assert.deepEqual(dailyVisits(joined, 9 * DAY).map((p) => p.v), [30, 50, 100]);
  const { shown, rest } = foldParts([5, 9, 0, 1, 7].map((value) => ({ value })), 2);
  assert.deepEqual([shown.map((p) => p.value), rest.map((p) => p.value)], [[9, 7], [5, 1]]);
});
