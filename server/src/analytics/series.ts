import type { Db } from "../db/index.ts";
import { RELIABLE_READINGS } from "../collector/import-history.ts";
import { DAY, HOUR } from "../config.ts";
import type { GameRow } from "../../../shared/types.ts";

/**
 * Séries agregadas com cesta fixa. Somar "todos os jogos da base" faria o mercado parecer crescer toda
 * vez que o coletor descobre um jogo antigo, então quem entrou tarde na base fica fora da soma.
 */

export interface DailyPanel {
  start: number;
  end: number;
  /** jogo -> (dia -> média de jogadores) */
  games: Map<number, Map<number, number>>;
  imported: number;
  /** Dias com leituras bastantes para somar público; os outros só servem para comparar partes. */
  reliable: ReadonlySet<number>;
}

const MIN_CCU = 50;

export function loadDailyPanel(db: Db, rows: readonly GameRow[], now: number, maxDays = 180): DailyPanel {
  const today = Math.floor(now / DAY);
  const eligible = new Map(rows.filter((r) => (r.ccu ?? 0) >= MIN_CCU || (r.importedPeak ?? 0) >= 500).map((r) => [r.id, r]));
  const games = new Map<number, Map<number, number>>();
  const imported = new Set<number>();
  const put = (id: number, day: number, value: number) => {
    if (!eligible.has(id)) return;
    let days = games.get(id);
    if (!days) games.set(id, (days = new Map()));
    days.set(day, value);
  };
  for (const r of db.all<{ id: number; day: number; v: number }>("SELECT universe_id AS id, day, avg AS v FROM imported_daily WHERE day > ?", today - maxDays)) {
    put(r.id, r.day, r.v);
    imported.add(r.id);
  }
  // Leitura própria tem prioridade; dias com poucas horas cobertas não representam o dia.
  for (const r of db.all<{ id: number; day: number; v: number }>("SELECT universe_id AS id, day, avg AS v FROM daily WHERE day > ? AND day < ? AND hours >= 8", today - maxDays, today)) put(r.id, r.day, r.v);

  // A base cresce rápido nos primeiros dias. A janela começa quando ela para de encher: a contagem
  // do dia já é 90% da de quatro dias depois.
  const perDay = new Map<number, number>();
  for (const days of games.values()) for (const d of days.keys()) perDay.set(d, (perDay.get(d) ?? 0) + 1);
  const known = [...perDay.keys()].sort((a, b) => a - b);
  const start = known.find((d) => perDay.get(d)! >= 0.9 * (perDay.get(d + 4) ?? perDay.get(known.at(-1)!)!)) ?? known[0] ?? today;
  for (const [id, days] of games) {
    for (const d of days.keys()) if (d < start) days.delete(d);
    const first = Math.min(...days.keys());
    const born = Math.floor(eligible.get(id)!.created / DAY);
    if (first > start + 3 && born < first - 4) games.delete(id);
  }
  const reliable = new Set([
    ...db.all<{ day: number }>("SELECT day FROM imported_daily GROUP BY day HAVING MAX(readings) >= ?", RELIABLE_READINGS).map((r) => r.day),
    ...db.all<{ day: number }>("SELECT day FROM daily GROUP BY day HAVING MAX(hours) >= 8").map((r) => r.day),
  ]);
  let end = 0;
  for (const days of games.values()) for (const d of days.keys()) if (d > end) end = d;
  return { start, end, games, imported: imported.size, reliable };
}

/** Soma diária de um subconjunto da cesta; lacunas curtas repetem o último valor por até 3 dias. */
export function sumDaily(panel: DailyPanel, ids: Iterable<number>): { points: [number, number][]; games: number } {
  const length = panel.end - panel.start + 1;
  if (length < 2) return { points: [], games: 0 };
  const totals = new Array<number>(length).fill(0);
  let games = 0;
  for (const id of ids) {
    const days = panel.games.get(id);
    if (!days) continue;
    games++;
    let last = 0;
    let gap = 0;
    for (let i = 0; i < length; i++) {
      const value = days.get(panel.start + i);
      if (value != null) {
        last = value;
        gap = 0;
      } else if (++gap > 3) last = 0;
      totals[i] = totals[i]! + last;
    }
  }
  return { points: totals.map((v, i) => [(panel.start + i) * DAY, Math.round(v)]), games };
}

/** Mercado hora a hora: jogos presentes desde o começo da janela, com o último valor repetido entre leituras. */
export function marketHourly(db: Db, now: number, days = 14): { points: { t: number; ccu: number }[]; panel: number } {
  const bounds = db.get<{ first: number | null; last: number | null }>("SELECT MIN(hour) AS first, MAX(hour) AS last FROM hourly WHERE hour > ?", Math.floor(now / HOUR) - days * 24);
  if (bounds?.first == null || bounds.last == null) return { points: [], panel: 0 };
  const { first, last } = bounds as { first: number; last: number };
  // Jogos com 500+ jogadores são quase todo o público e os únicos lidos em todo ciclo.
  const ids = db.all<{ id: number }>("SELECT universe_id AS id FROM games WHERE status = 'active' AND tier = 1 AND first_seen_at < ? ORDER BY playing DESC LIMIT 2000", (first + 1) * HOUR);
  const length = last - first + 1;
  const totals = new Array<number>(length).fill(0);
  let panel = 0;
  for (const { id } of ids) {
    const values = new Array<number | null>(length).fill(null);
    for (const r of db.all<{ hour: number; avg: number }>("SELECT hour, avg FROM hourly WHERE universe_id = ? AND hour >= ?", id, first)) values[r.hour - first] = r.avg;
    if (values[0] == null) continue;
    panel++;
    let carry = values[0];
    for (let h = 0; h < length; h++) {
      carry = values[h] ?? carry;
      totals[h] = totals[h]! + carry;
    }
  }
  // Horas em que o coletor não rodou não viram linha reta: ficam fora da série.
  const covered = new Set(db.all<{ hour: number }>("SELECT DISTINCT hour FROM hourly WHERE hour >= ?", first).map((r) => r.hour));
  return { points: totals.flatMap((v, h) => (covered.has(first + h) ? [{ t: (first + h) * HOUR, ccu: Math.round(v) }] : [])), panel };
}
