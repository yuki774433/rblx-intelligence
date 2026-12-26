import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import type { Analysis } from "./analytics/index.ts";
import { analyze, analyzeInBackground, buildMeta } from "./analytics/index.ts";
import { createApp } from "./api/app.ts";
import { appendJournal, backup } from "./backup.ts";
import { Collector, Scheduler } from "./collector/pipeline.ts";
import { config } from "./config.ts";
import { Db } from "./db/index.ts";
import { exportSite } from "./export.ts";
import { errorText, logger } from "./log.ts";

const log = logger("rblx");
const version = (JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string }).version;

const HELP = `RBLX Intelligence ${version}

  serve     Site, API e coleta contínua no mesmo processo (use --no-collect para só servir)
  worker    Só a coleta contínua, sem site
  collect   Um ciclo de coleta e termina. --deep faz a primeira carga: busca todos os termos
            (acontece sozinho quando a base está vazia)
  analyze   Recalcula as análises sem coletar
  export    Gera o site estático em --out (padrão: site) e anota o dia em --journal
  backup    Cópia conferida do banco em --out
  status    Resumo do banco
`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { "no-collect": { type: "boolean" }, deep: { type: "boolean" }, rounds: { type: "string" }, out: { type: "string" }, journal: { type: "string" } },
});

async function serve(db: Db): Promise<void> {
  const collector = values["no-collect"] ? null : new Collector(db);
  let analysis: Analysis = analyze(db);
  const refresh = async () => {
    try {
      analysis = await analyzeInBackground(db.path);
    } catch (error) {
      log.error(`Análise falhou; o site segue com a anterior: ${errorText(error)}`);
    }
  };
  const app = await createApp({ db, version, analysis: () => analysis, refresh, collector });
  await app.listen({ port: config.port, host: config.host });
  log.info(`Pronto em http://${config.host === "0.0.0.0" ? "localhost" : config.host}:${config.port}`);

  const scheduler = collector ? new Scheduler(collector, refresh) : null;
  scheduler?.start();
  // Com a coleta em outro processo, percebe dados novos pelo carimbo do último resumo.
  let seen = db.getMeta("rollup_at");
  const watcher = collector ? null : setInterval(() => {
    const stamp = db.getMeta("rollup_at");
    if (stamp !== seen) {
      seen = stamp;
      void refresh();
    }
  }, 30_000);

  const stop = async () => {
    scheduler?.stop();
    if (watcher) clearInterval(watcher);
    await app.close();
    db.close();
    process.exit(0);
  };
  process.once("SIGINT", () => void stop());
  process.once("SIGTERM", () => void stop());
}

/** Primeira carga: percorre todos os termos de busca e segue recomendações até a base encher. */
async function deepCollect(collector: Collector): Promise<void> {
  const rounds = Number(values.rounds ?? 6);
  for (let i = 1; i <= rounds; i++) {
    const { fresh, notes } = await collector.cycle({ discovery: { keywords: 70, pages: 3, countries: 8, creators: 60 }, admit: 4000 });
    log.info(`Rodada ${i} de ${rounds}: ${fresh} jogos novos`, notes.length ? { notes } : undefined);
    if (fresh < 20 && i > 2) break;
  }
}

async function main(): Promise<void> {
  const command = positionals[0] ?? "help";
  if (command === "help") return void process.stdout.write(HELP);
  const db = new Db(config.dbPath);
  try {
    switch (command) {
      case "serve":
        return await serve(db);
      case "worker": {
        new Scheduler(new Collector(db), async () => void analyze(db)).start();
        return;
      }
      case "collect": {
        const collector = new Collector(db);
        if (values.deep || !db.get("SELECT 1 FROM games LIMIT 1")) await deepCollect(collector);
        else {
          const report = await collector.cycle();
          if (report.status === "failed") process.exitCode = 1;
        }
        break;
      }
      case "analyze":
        analyze(db);
        break;
      case "export": {
        const analysis = analyze(db);
        exportSite(db, analysis, resolve(values.out ?? "site"), version);
        if (values.journal) appendJournal(analysis, resolve(values.journal));
        break;
      }
      case "backup":
        backup(db, resolve(values.out ?? "data/copia.db"));
        break;
      case "status": {
        const { runs, sources: _sources, ...meta } = buildMeta(db, analyze(db), "live", version);
        process.stdout.write(`${JSON.stringify({ ...meta, lastRuns: runs.slice(0, 5) }, null, 2)}\n`);
        break;
      }
      default:
        process.stdout.write(HELP);
        process.exitCode = 2;
    }
    db.close();
  } catch (error) {
    log.error(errorText(error), { stack: error instanceof Error ? error.stack : undefined });
    process.exitCode = 1;
    db.close();
  }
}

await main();
