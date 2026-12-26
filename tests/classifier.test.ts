import assert from "node:assert/strict";
import { test } from "node:test";
import { classify, cleanName } from "../server/src/classify/classifier.ts";
import { GENRES, familyOf } from "../shared/taxonomy.ts";

const main = (name: string, description = "", l1: string | null = null, l2: string | null = null) => classify({ name, description, genreL1: l1, genreL2: l2 }).genres[0]?.tag;

test("nomes conhecidos caem no gênero esperado", () => {
  const cases: [string, string, string | null, string | null, string[]][] = [
    ["Pet Simulator 99!", "Hatch eggs and collect pets", "Simulation", "Incremental Simulator", ["pet-games"]],
    ["[🎄] Fisch", "Fishing game. Catch rare fish", "Simulation", null, ["fishing"]],
    ["Steal a Brainrot", "Steal brainrots from other players and lock your base", "Simulation", null, ["steal-a"]],
    ["Grow a Garden 🌱", "Plant seeds, harvest crops", "Simulation", null, ["farming"]],
    ["Tower Defense Simulator", "Place towers and stop waves of enemies", "Strategy", "Tower Defense", ["classic-td"]],
    ["DOORS 👁️", "A horror game. Escape from entities", "Survival", "Escape", ["horror", "liminal", "escape"]],
    ["Brookhaven 🏡RP", "A place to roleplay and live your life. Own houses and vehicles", "Roleplay & Avatar Sim", "Life", ["life-rp"]],
    ["Tower of Hell", "Climb the tower, no checkpoints", "Obby & Platformer", "Tower Obby", ["tower-obby"]],
    ["The Strongest Battlegrounds", "Choose your character and fight other players", "Action", "Battlegrounds & Fighting", ["battlegrounds"]],
    ["Murder Mystery 2", "Innocents, sheriff and the murderer", "Party & Casual", "Minigame", ["social-deduction"]],
    ["Sol's RNG", "Roll for rare auras", "Party & Casual", null, ["aura-rng"]],
    ["Restaurant Tycoon 2", "Run your own restaurant and serve customers", "Simulation", "Tycoon", ["business-tycoon"]],
  ];
  for (const [name, description, l1, l2, expected] of cases) {
    const tag = main(name, description, l1, l2);
    assert.ok(tag && expected.includes(tag), `${name}: veio ${tag}, esperado ${expected.join(" ou ")}`);
  }
});

test("aviso entre colchetes não influencia o gênero", () => {
  assert.equal(cleanName("[🎣 FISHING UPDATE] Royale High"), "royale high");
  assert.equal(cleanName("[ALPHA]"), "alpha");
});

test("sem evidência não há palpite", () => {
  assert.deepEqual(classify({ name: "Zxqv", description: "", genreL1: null, genreL2: null }), { genres: [], themes: [], mechanics: [] });
});

test("cada etiqueta guarda a evidência que a justificou", () => {
  const { mechanics } = classify({ name: "X", description: "Rebirth and trade!", genreL1: null, genreL2: null });
  assert.match(mechanics.find((m) => m.tag === "rebirth")!.evidence, /descrição: rebirth/);
});

test("taxonomia é uma árvore válida de duas camadas", () => {
  const ids = GENRES.map((g) => g.id);
  assert.equal(new Set(ids).size, ids.length, "id repetido");
  for (const g of GENRES) if (g.parent) assert.equal(familyOf(g.parent), g.parent, `${g.id} aponta para pai inexistente`);
});
