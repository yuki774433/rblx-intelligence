import assert from "node:assert/strict";
import { test } from "node:test";
import { checkup, measure, mechanicLifts, nameClashes, readIdea, studyIdea, themePairings } from "../shared/ideas.ts";
import { familyOf } from "../shared/taxonomy.ts";
import type { GameRow } from "../shared/types.ts";

const NOW = 1_800_000_000;
let next = 1;
const game = (over: Partial<GameRow>): GameRow => ({
  id: next++, placeId: 1, name: "Jogo", creator: "c", creatorId: 1, creatorType: "User", verified: false, icon: null, genre: "horror", family: "horror", genres: ["horror"], themes: [], mechanics: [],
  og1: null, og2: null, created: NOW - 60 * 86_400, updated: NOW - 86_400, maxPlayers: 10, price: null, ccu: 100, visits: 10_000, favorites: 100, up: 90, down: 10, likePct: 90, peak: 100, peakAt: NOW, importedPeak: null, importedPeakDay: null,
  ageDays: 60, avg24: null, g24: null, g7: null, g30: null, gFirst: null, gFirstHours: null, visits24: null, visits7: null, vpd: 100, accel: null, session: null, heat: null, momentum: null, stage: "estavel", charts: 0, spark: null,
  firstSeen: NOW, lastAt: NOW, historySource: "own", gImported: false, ...over,
});

test("ideias em português viram etiquetas da taxonomia", () => {
  const cases: [string, string, string | null, string[]][] = [
    ["Um jogo de terror cooperativo em uma escola", "horror", "school", ["coop"]],
    ["roube ovos dos outros jogadores e leve para a sua base", "steal", "eggs", ["stealing"]],
    ["corrida de carros com mutações", "vehicles", "cars", ["mutations"]],
    ["simulador de pesca com peixes raros", "simulator", "ocean", ["luck-rolls"]],
    ["tower defense de anime", "tower-defense", "anime", []],
  ];
  for (const [text, family, theme, mechanics] of cases) {
    const idea = readIdea(text);
    assert.ok(idea.genre, text);
    assert.equal(familyOf(idea.genre), family, `${text}: ${idea.genre}`);
    assert.equal(idea.theme, theme, text);
    for (const m of mechanics) assert.ok(idea.mechanics.includes(m), `${text}: ${idea.mechanics}`);
  }
  assert.deepEqual(readIdea("abc"), { genre: null, theme: null, mechanics: [] });
});

test("a mistura só sustenta a leitura quando tem exemplos", () => {
  const crowd = Array.from({ length: 60 }, () => game({ genre: "obby", family: "obby", genres: ["obby"], ccu: 80 }));
  const horror = Array.from({ length: 20 }, (_, i) => game({ ccu: i % 2 ? 900 : 300 }));
  const few = studyIdea([...crowd, ...horror, game({ themes: ["school"] })], { genre: "horror", theme: "school", mechanics: [] });
  assert.equal(few.basis, "genero");
  assert.equal(few.reading, "aberto");
  assert.ok(few.cons.some((c) => c.startsWith("Só 1 jogo ativo junta")));
  const none = studyIdea(crowd, { genre: "horror", theme: null, mechanics: [] });
  assert.equal(none.reading, "sem-exemplos");
  assert.equal(none.basis, null);
});

test("um líder dominante deixa a leitura difícil", () => {
  const rows = [game({ ccu: 90_000 }), ...Array.from({ length: 14 }, () => game({ ccu: 60 })), ...Array.from({ length: 40 }, () => game({ genre: "obby", family: "obby", genres: ["obby"], ccu: 800 }))];
  const study = studyIdea(rows, { genre: "horror", theme: null, mechanics: [] });
  assert.equal(study.reading, "dificil");
  assert.ok(study.cons.some((c) => c.includes("Os 3 maiores")));
});

test("poucos exemplos puxam o tema para a média do gênero", () => {
  const rows = [
    ...Array.from({ length: 40 }, (_, i) => game({ ccu: i < 20 ? 900 : 50, themes: ["school"] })),
    ...Array.from({ length: 3 }, () => game({ ccu: 900, themes: ["space"] })),
  ];
  const [first, second] = themePairings(rows, "horror");
  assert.equal(first!.tag, "space");
  assert.ok(first!.score < 0.75, "3 de 3 não pode aparecer como 100%");
  assert.equal(second!.tag, "school");
});

test("diferença de mecânica só é segura fora da margem de erro", () => {
  const rows = Array.from({ length: 80 }, (_, i) => game({ ccu: 1000 - i * 10, mechanics: [...(i < 20 ? ["coop"] : []), ...(i % 2 ? ["pvp"] : [])] }));
  const lifts = new Map(mechanicLifts(rows, "horror").map((m) => [m.tag, m]));
  assert.equal(lifts.get("coop")!.sure, true);
  assert.equal(lifts.get("pvp")!.sure, false);
});

test("diagnóstico ordena posição e inverte medidas em que menos é melhor", () => {
  const rows = Array.from({ length: 30 }, (_, i) => game({ ccu: 10 + i, likePct: 60 + i, updated: NOW - (i + 1) * 86_400 }));
  const best = checkup(rows, rows[29]!, NOW)!;
  assert.ok(best.standings.find((s) => s.key === "publico")!.p > 0.95);
  assert.ok(best.standings.find((s) => s.key === "atualizacao")!.p < 0.05);
  assert.equal(checkup(rows.slice(0, 5), rows[0]!, NOW), null);
  assert.equal(measure(rows).games, 30);
});

test("nomes parecidos aparecem do mais igual ao menos igual", () => {
  const rows = [game({ name: "Grow a Garden" }), game({ name: "Garden Tycoon" }), game({ name: "Outro" })];
  assert.deepEqual(nameClashes(rows, "Grow a Garden").map((r) => r.name), ["Grow a Garden"]);
  assert.equal(nameClashes(rows, "garden").length, 2);
  assert.equal(nameClashes(rows, "ab").length, 0);
});
