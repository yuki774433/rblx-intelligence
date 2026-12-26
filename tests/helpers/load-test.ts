/** Teste de carga manual: node tests/helpers/load-test.ts [jogos] [dias] [arquivo.db] */
import { rmSync } from "node:fs";
import { analyze, gameDetail, gameHistory } from "../../server/src/analytics/index.ts";
import { packCatalog } from "../../shared/catalog.ts";
import { queryGames } from "../../shared/query.ts";
import { Db } from "../../server/src/db/index.ts";
import { seedSynthetic } from "./synthetic.ts";

const [games = "10000", days = "21", path = "/tmp/rblx-synthetic.db"] = process.argv.slice(2);
for (const suffix of ["", "-wal", "-shm"]) rmSync(path + suffix, { force: true });
const db = new Db(path);
const now = Math.floor(Date.now() / 1000);
const time = <T>(label: string, work: () => T): T => {
  const start = performance.now();
  const result = work();
  console.log(`${label.padEnd(34)} ${(performance.now() - start).toFixed(1)} ms`);
  return result;
};
time("gerar base fictícia", () => seedSynthetic(db, { games: Number(games), days: Number(days), now }));
console.log("leituras", db.get("SELECT COUNT(*) AS n FROM snapshots"), "horas", db.get("SELECT COUNT(*) AS n FROM hourly"), `banco ${(db.sizeBytes() / 1e6).toFixed(0)} MB`);
time("análise completa (com classificação)", () => analyze(db, now));
const analysis = time("análise completa (2ª vez)", () => analyze(db, now));
time("busca + filtro + ordenação", () => queryGames(analysis.rows, { q: "pet", sort: "g7", minCcu: 20 }));
time("ordenar tudo", () => queryGames(analysis.rows, { sort: "momentum" }));
time("detalhe do jogo", () => gameDetail(db, analysis, 1));
time("histórico 7 dias", () => gameHistory(db, 1, "7d", now));
const packed = time("serializar catálogo", () => JSON.stringify(packCatalog(analysis.at, analysis.rows)));
console.log(`catálogo ${(packed.length / 1e6).toFixed(2)} MB; memória ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB`);
console.log({ generos: analysis.genres.filter((g) => g.active >= 8).length, padroes: analysis.trends.patterns.length, emergentes: analysis.trends.emerging.length, oportunidades: analysis.market.opportunities.length, combos: analysis.market.combos.length, lifts: analysis.market.lifts.length, episodios: analysis.trends.episodes.length, saltos: analysis.overview.spikes.length });
db.close();
