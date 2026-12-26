import type { Db } from "../../server/src/db/index.ts";
import { DAY, HOUR } from "../../server/src/config.ts";
import { rollup } from "../../server/src/collector/rollup.ts";

/**
 * Base fictícia para teste de carga e de tela. Marca o banco como sintético, e a interface exibe um
 * aviso fixo enquanto essa marca existir. Nunca use para o site publicado.
 */
const NOUNS = ["Fish", "Pet", "Garden", "Tower", "Zombie", "Brainrot", "Dragon", "Car", "Ninja", "Pizza", "Island", "Obby", "Sword", "School", "Train", "Mine", "Aura", "Horror", "Football", "Castle"];
const SHAPES = ["{} Simulator", "{} Tycoon", "Steal a {}", "Grow a {}", "{} RNG", "Survive the {}", "{} Tower Defense", "{} Battlegrounds", "Escape {} Obby", "{} Roleplay", "Idle {}", "{} Racing", "Find the {}", "{} Legends RPG", "Scary {} Story", "+1 {} Every Second"];
const WORDS = ["rebirth", "trade with friends", "hatch eggs", "daily rewards", "boss fights", "craft weapons", "build your own base", "steal from other players", "ranked matches", "new worlds", "offline earnings", "use code RELEASE", "leaderboards", "co-op with friends", "story chapters", "custom skins"];
const OFFICIAL: [string, string][] = [["Simulation", "Incremental Simulator"], ["Simulation", "Tycoon"], ["Survival", "Escape"], ["RPG", "Action RPG"], ["Strategy", "Tower Defense"], ["Obby & Platformer", "Classic Obby"], ["Roleplay & Avatar Sim", "Life"], ["Shooter", "Deathmatch Shooter"], ["Action", "Battlegrounds & Fighting"], ["Party & Casual", "Minigame"]];

export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedSynthetic(db: Db, options: { games: number; days: number; now: number; seed?: number }): void {
  const random = seededRandom(options.seed ?? 7);
  const { now, days } = options;
  const start = Math.floor(now / HOUR) - days * 24;
  db.setMeta("synthetic", "1");
  db.transaction(() => {
    for (let i = 1; i <= options.games; i++) {
      const noun = NOUNS[Math.floor(random() * NOUNS.length)]!;
      const shape = SHAPES[Math.floor(random() ** 1.3 * SHAPES.length)]!;
      const [l1, l2] = OFFICIAL[Math.floor(random() * OFFICIAL.length)]!;
      const age = 5 + random() ** 2.2 * 2500;
      const created = Math.floor(now - age * DAY);
      const base = Math.exp(random() ** 2 * 11.5);
      const drift = (random() - 0.5) * 0.12;
      const text = WORDS.filter(() => random() < 0.28).join(", ");
      const firstSeen = Math.max(start * HOUR, created);
      db.run(
        `INSERT INTO games(universe_id, root_place_id, name, description, creator_id, creator_name, creator_type, creator_verified, genre_l1, genre_l2, max_players,
           created_at, updated_at, first_seen_at, first_playing, discovered_via, thumbs) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'[]')`,
        i, i * 10, `[TESTE] ${shape.replace("{}", noun)} ${i}`, `Dados fictícios. Play now: ${text}.`, 5000 + Math.floor(random() * options.games * 0.7), `Criador ${i}`, random() < 0.6 ? "Group" : "User", random() < 0.05 ? 1 : 0,
        l1, l2, [6, 8, 12, 20, 30, 50][Math.floor(random() * 6)]!, created, Math.floor(now - random() ** 2 * Math.min(age, 300) * DAY), firstSeen, Math.round(base), "teste",
      );
      const step = base >= 50 ? 1 : base >= 5 ? 3 : 24;
      let visits = Math.floor(base * 90 * age);
      const session = 6 + random() * 25;
      let last = 0;
      let peak = 0;
      for (let h = Math.ceil(firstSeen / HOUR); h <= Math.floor(now / HOUR); h += step) {
        const daily = 1 + 0.35 * Math.sin(((h % 24) - 14) / 24 * 2 * Math.PI);
        const weekend = [0, 6].includes(new Date(h * HOUR * 1000).getUTCDay()) ? 1.2 : 1;
        const trend = Math.exp(drift * ((h - start) / 24));
        last = Math.max(0, Math.round(base * daily * weekend * trend * (0.9 + random() * 0.2)));
        peak = Math.max(peak, last);
        visits += Math.round((last * 60 * step) / session);
        db.run("INSERT INTO snapshots(universe_id, ts, playing, visits, favorites) VALUES (?, ?, ?, ?, ?)", i, h * HOUR, last, visits, Math.round(visits / 60));
      }
      const up = Math.round(visits / 120 * (0.5 + random() * 0.45));
      db.run("UPDATE games SET playing = ?, visits = ?, favorites = ?, up_votes = ?, down_votes = ?, peak_playing = ?, peak_at = ?, last_snapshot_at = ?, tier = ? WHERE universe_id = ?",
        last, visits, Math.round(visits / 60), up, Math.round(visits / 120) - up, peak, now - Math.floor(random() * days * DAY), Math.floor(now / HOUR) * HOUR, base >= 500 ? 1 : base >= 50 ? 2 : base >= 5 ? 3 : 4, i);
    }
  });
  rollup(db, now);
}
