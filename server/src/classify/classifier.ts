import { createHash } from "node:crypto";
import type { Db } from "../db/index.ts";
import type { TagEvidence } from "../../../shared/types.ts";
import { GENRES, MECHANICS, THEMES } from "../../../shared/taxonomy.ts";
import type { GenreDef, TagDef } from "../../../shared/taxonomy.ts";
import { normalizeText } from "../../../shared/query.ts";

/** Aumente ao mudar pesos ou padrões: força a reclassificação de toda a base. */
const VERSION = "1";

const NAME_HIT = 3;
const OFFICIAL_SUBGENRE = 3;
const OFFICIAL_GENRE = 1.2;
const DESCRIPTION_HIT = 1;
const DESCRIPTION_CAP = 2;
const GENRE_THRESHOLD = 2;

export interface ClassifierInput {
  name: string;
  description: string;
  genreL1: string | null;
  genreL2: string | null;
}

export interface Classification {
  genres: TagEvidence[];
  themes: TagEvidence[];
  mechanics: TagEvidence[];
}

/** Tira avisos de atualização do nome: "[UPD 3] 🐟 Fisch" vira "fisch". */
export function cleanName(name: string): string {
  const stripped = name.replace(/[[({【「][^\])}】」]*[\])}】」]/g, " ");
  const base = normalizeText(stripped);
  return base || normalizeText(name);
}

function globalOf(pattern: RegExp): RegExp {
  return new RegExp(pattern.source, "g");
}

const globals = new Map<RegExp, RegExp>();
function matchesIn(pattern: RegExp | undefined, text: string): string[] {
  if (!pattern || !text) return [];
  let g = globals.get(pattern);
  if (!g) globals.set(pattern, (g = globalOf(pattern)));
  const found = new Set<string>();
  for (const match of text.matchAll(g)) {
    found.add(match[0].trim());
    if (found.size >= 4) break;
  }
  return [...found];
}

function scoreGenre(def: GenreDef, name: string, description: string, input: ClassifierInput): TagEvidence | null {
  let score = 0;
  const why: string[] = [];
  const inName = matchesIn(def.n, name);
  if (inName.length) {
    score += NAME_HIT + Math.min(inName.length - 1, 2) * 0.5;
    why.push(`nome: ${inName.join(", ")}`);
  }
  if (input.genreL2 && def.o?.includes(input.genreL2)) {
    score += OFFICIAL_SUBGENRE;
    why.push(`Roblox: ${input.genreL2}`);
  } else if (input.genreL1 && def.o?.includes(input.genreL1)) {
    score += OFFICIAL_GENRE;
    why.push(`Roblox: ${input.genreL1}`);
  }
  const inDescription = matchesIn(def.d, description);
  if (inDescription.length) {
    score += Math.min(inDescription.length * DESCRIPTION_HIT, DESCRIPTION_CAP);
    why.push(`descrição: ${inDescription.join(", ")}`);
  }
  return score > 0 ? { tag: def.id, kind: "genre", score, evidence: why.join(" · ") } : null;
}

function scoreTag(def: TagDef, kind: "theme" | "mechanic", name: string, description: string): TagEvidence | null {
  const inName = matchesIn(def.n, name);
  const inDescription = matchesIn(def.d, description);
  if (!inName.length && !inDescription.length) return null;
  const evidence = [inName.length ? `nome: ${inName.join(", ")}` : "", inDescription.length ? `descrição: ${inDescription.join(", ")}` : ""].filter(Boolean).join(" · ");
  return { tag: def.id, kind, score: inName.length * 2 + inDescription.length, evidence };
}

/**
 * Classifica por evidência textual. Cada etiqueta guarda o que a justificou, para a pessoa poder
 * conferir na tela do jogo. O primeiro gênero da lista é o principal.
 */
export function classify(input: ClassifierInput): Classification {
  const name = cleanName(input.name);
  const fullName = normalizeText(input.name);
  const description = normalizeText(input.description);

  const scored = GENRES.map((def) => scoreGenre(def, name, description, input)).filter((t) => t !== null);
  const byId = new Map(scored.map((t) => [t.tag, t]));
  const parentOf = new Map(GENRES.map((g) => [g.id, g.parent]));

  // Subgênero forte sustenta a família; família citada dá um empurrão ao subgênero.
  const ranked = scored
    .map((t) => {
      const parent = parentOf.get(t.tag);
      const boost = parent ? Math.min((byId.get(parent)?.score ?? 0) * 0.35, 1.5) + 0.4 : 0;
      return { tag: t, rank: t.score + boost };
    })
    .filter((r) => r.tag.score >= GENRE_THRESHOLD)
    .sort((a, b) => b.rank - a.rank);

  // Se a família venceu mas existe um subgênero dela com evidência própria, o específico vira o principal.
  const leader = ranked[0];
  if (leader && parentOf.get(leader.tag.tag) === null) {
    const specific = ranked.findIndex((r) => parentOf.get(r.tag.tag) === leader.tag.tag);
    if (specific > 0) ranked.unshift({ ...ranked.splice(specific, 1)[0]!, rank: leader.rank });
  }

  const top = ranked[0]?.rank ?? 0;
  const genres = ranked.filter((r) => r.rank >= Math.max(GENRE_THRESHOLD, top * 0.45)).slice(0, 4).map((r) => r.tag);

  const tags = (defs: TagDef[], kind: "theme" | "mechanic") =>
    defs.map((def) => scoreTag(def, kind, kind === "theme" ? name : fullName, description)).filter((t) => t !== null).sort((a, b) => b.score - a.score);

  // Tema citado só de passagem na descrição não define o jogo.
  const themes = tags(THEMES, "theme").filter((t) => t.score >= 2).slice(0, 3);
  return { genres, themes, mechanics: tags(MECHANICS, "mechanic").slice(0, 14) };
}

/** Classifica só o que é novo ou mudou de nome, descrição ou gênero oficial. */
export function classifyChanged(db: Db): number {
  const rows = db.all<{ id: number; name: string; description: string; l1: string | null; l2: string | null; hash: string | null }>(
    "SELECT universe_id AS id, name, description, genre_l1 AS l1, genre_l2 AS l2, classified_hash AS hash FROM games WHERE status = 'active'",
  );
  let changed = 0;
  db.transaction(() => {
    for (const row of rows) {
      const hash = createHash("sha1").update([VERSION, row.name, row.description, row.l1, row.l2].join("\u0000")).digest("base64url").slice(0, 16);
      if (hash === row.hash) continue;
      changed++;
      const result = classify({ name: row.name, description: row.description, genreL1: row.l1, genreL2: row.l2 });
      db.run("DELETE FROM tags WHERE universe_id = ?", row.id);
      for (const tag of [...result.genres, ...result.themes, ...result.mechanics]) {
        db.run("INSERT OR REPLACE INTO tags(universe_id, tag, kind, score, evidence) VALUES (?, ?, ?, ?, ?)", row.id, tag.tag, tag.kind, tag.score, tag.evidence);
      }
      const main = result.genres[0]?.tag;
      if (main) db.run("INSERT OR REPLACE INTO primary_genre(universe_id, tag) VALUES (?, ?)", row.id, main);
      else db.run("DELETE FROM primary_genre WHERE universe_id = ?", row.id);
      db.run("UPDATE games SET classified_hash = ? WHERE universe_id = ?", hash, row.id);
    }
  });
  return changed;
}
