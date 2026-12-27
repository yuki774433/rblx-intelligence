import type { Db } from "../db/index.ts";
import { DAY } from "../config.ts";
import { errorText, logger } from "../log.ts";
import type { RobloxHttp } from "../roblox/http.ts";
import { RobloxError } from "../roblox/http.ts";
import type { Store } from "./store.ts";

const log = logger("importador");

/**
 * Histórico diário anterior à nossa coleta. Vem do Roblox Trend Tracker, um rastreador aberto no
 * GitHub que lê a mesma API pública do Roblox e publica um CSV por dia. Fica em tabela separada e
 * aparece sempre identificado e com crédito: nunca é misturado às leituras próprias.
 */
export const TRACKER = {
  id: "roblox-trend-tracker",
  label: "Roblox Trend Tracker",
  url: "https://github.com/Smoove061/roblox-trend-tracker",
  firstDay: Date.UTC(2026, 9, 6) / 1000 / DAY,
  fileUrl(day: number): string {
    const date = new Date(day * DAY * 1000).toISOString().slice(0, 10);
    return `https://raw.githubusercontent.com/Smoove061/roblox-trend-tracker/main/data/rollups/${date.slice(0, 4)}/${date.slice(5, 7)}/${date}.csv`;
  },
};

/**
 * Até meados de dezembro de 2026 o rastreador lia de 1 a 7 vezes por dia, em horários variados. A
 * média desses dias depende da hora em que a leitura caiu, então só serve para comparar jogos lidos
 * no mesmo momento (parte do mercado). Crescimento e soma de público pedem dias com 12 ou mais.
 */
export const RELIABLE_READINGS = 12;

export interface ImportedRow {
  id: number;
  readings: number;
  avg: number;
  min: number | null;
  max: number | null;
  visits: number | null;
}

/** Lê o CSV pelo nome das colunas, para sobreviver a mudanças de ordem. */
export function parseRollup(csv: string): ImportedRow[] {
  const lines = csv.split(/\r?\n/);
  const header = (lines.shift() ?? "").split(",").map((h) => h.trim());
  const cols = Object.fromEntries((["universe_id", "samples", "avg_ccu", "low_ccu", "peak_ccu", "visits_end"] as const).map((name) => [name, header.indexOf(name)])) as Record<string, number>;
  if (cols.universe_id! < 0 || cols.avg_ccu! < 0) return [];
  return lines.flatMap((line) => {
    const cells = line.split(",");
    const number = (name: string): number | null => {
      const raw = cells[cols[name]!]?.trim();
      const value = raw ? Number(raw) : NaN;
      return Number.isFinite(value) && value >= 0 ? value : null;
    };
    const id = number("universe_id");
    const avg = number("avg_ccu");
    if (!id || !Number.isInteger(id) || avg == null) return [];
    return [{ id, readings: number("samples") ?? 1, avg, min: number("low_ccu"), max: number("peak_ccu"), visits: number("visits_end") }];
  });
}

/** Horas do dia com leitura própria. Com o dia bem coberto, a cópia de terceiros não é necessária. */
const coveredHours = (db: Db, day: number) => db.get<{ n: number }>("SELECT COUNT(DISTINCT hour) AS n FROM hourly WHERE hour >= ? AND hour < ?", day * 24, (day + 1) * 24)!.n;

/** Baixa os dias que faltam, do mais novo para o mais antigo. Devolve quantos dias entraram. */
export async function importHistory(store: Store, http: RobloxHttp, now: number, limit: number): Promise<number> {
  const { db } = store;
  const today = Math.floor(now / DAY);
  const done = new Set(db.all<{ day: number }>("SELECT day FROM imported_files WHERE source = ?", TRACKER.id).map((r) => r.day));
  const wanted: number[] = [];
  for (let day = today - 1; day >= TRACKER.firstDay && wanted.length < limit; day--) {
    if (!done.has(day) && coveredHours(db, day) < 18) wanted.push(day);
  }
  let imported = 0;
  for (const day of wanted) {
    let rows: ImportedRow[];
    try {
      rows = parseRollup(await http.getText(TRACKER.fileUrl(day)));
    } catch (error) {
      if (!(error instanceof RobloxError && error.status === 404)) {
        log.warn(`Histórico interrompido: ${errorText(error)}`);
        break;
      }
      // O arquivo de ontem pode ainda não ter saído; os antigos que faltam não vão aparecer mais.
      if (day >= today - 3) continue;
      rows = [];
    }
    db.transaction(() => {
      for (const r of rows) {
        db.run("INSERT OR REPLACE INTO imported_daily(source, universe_id, day, readings, avg, min, max, visits) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", TRACKER.id, r.id, day, r.readings, r.avg, r.min, r.max, r.visits);
      }
      db.run("INSERT OR REPLACE INTO imported_files(source, day, fetched_at, rows) VALUES (?, ?, ?, ?)", TRACKER.id, day, now, rows.length);
    });
    // Os jogos que ele conhece viram candidatos: a ficha e as leituras são sempre nossas.
    if (rows.length && imported === 0) store.addCandidates("histórico importado", rows.map((r) => ({ universeId: r.id, playing: Math.round(r.avg) })), now, false);
    if (rows.length) imported++;
  }
  if (imported) log.info(`${imported} dias de histórico importados`);
  return imported;
}
