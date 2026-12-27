import { createHash } from "node:crypto";
import { classify } from "../../../shared/classify.ts";
import type { Db } from "../db/index.ts";

/** Aumente ao mudar pesos ou padrões: força a reclassificação de toda a base. */
const VERSION = "2";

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
