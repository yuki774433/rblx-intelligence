import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname } from "node:path";
import type { Analysis } from "./analytics/index.ts";
import { Db } from "./db/index.ts";
import { logger } from "./log.ts";

const log = logger("cópia");

/** Cópia compacta e consistente do banco, feita pelo próprio SQLite. A cópia é conferida antes de valer. */
export function backup(db: Db, out: string): void {
  mkdirSync(dirname(out), { recursive: true });
  rmSync(out, { force: true });
  db.run("VACUUM INTO ?", out);
  const copy = new Db(out);
  try {
    const check = copy.get<{ quick_check: string }>("PRAGMA quick_check")?.quick_check;
    if (check !== "ok") throw new Error(`Cópia do banco com defeito: ${check}`);
    const count = (d: Db, table: string) => d.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)!.n;
    for (const table of ["games", "snapshots", "daily"]) {
      if (count(copy, table) !== count(db, table)) throw new Error(`Cópia incompleta na tabela ${table}`);
    }
    // Sai do modo WAL para a cópia ser um arquivo só.
    copy.raw.exec("PRAGMA journal_mode = DELETE");
  } finally {
    copy.close();
  }
  log.info(`Banco copiado para ${out}`, { megabytes: Math.round(statSync(out).size / 1e6) });
}

const HEAD = "dia,jogos,jogos_ativos,jogadores,criadores,novos_7_dias\n";

/** Uma linha por dia em CSV: um registro legível que fica no histórico do repositório. */
export function appendJournal(analysis: Analysis, file: string): boolean {
  const day = new Date(analysis.at * 1000).toISOString().slice(0, 10);
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, HEAD);
  }
  if (readFileSync(file, "utf8").includes(`\n${day},`)) return false;
  const t = analysis.overview.totals;
  appendFileSync(file, `${[day, t.games, t.active, t.ccu, t.creators, t.newGames7].join(",")}\n`);
  return true;
}
