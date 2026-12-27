import { TRACTION_CCU } from "../../../shared/thresholds.ts";
import { clamp, median, percentileRanker, quantile, round, roundOrNull, sorted, sum } from "../../../shared/stats.ts";
import { GENRES } from "../../../shared/taxonomy.ts";
import type { GameRow, GenreStats } from "../../../shared/types.ts";
import { medianOf } from "./catalog.ts";

/** Idade de uma estreia: nova o bastante para contar, velha o bastante para já ter mostrado serviço. */
const ENTRANT_MAX_AGE = 180;
/** Tempo mínimo de vida para julgar um lançamento. */
const ENTRANT_MIN_AGE = 14;
const NEW_AGE = 90;
const ACTIVE_CCU = 5;
const MIN_SAMPLE = 8;

export const OPPORTUNITY_WEIGHTS = { demand: 0.25, entry: 0.3, openness: 0.15, growth: 0.2, engagement: 0.1 } as const;
export const SATURATION_WEIGHTS = { concentration: 0.3, flood: 0.25, failure: 0.3, crowding: 0.15 } as const;

const now24 = (r: GameRow) => r.avg24 ?? r.ccu ?? 0;

/** Crescimento agregado sobre a mesma cesta de jogos nas duas pontas, ponderado por público. */
function panelGrowth(rows: readonly GameRow[], key: "g24" | "g7"): { growth: number | null; panel: number } {
  let cur = 0;
  let prev = 0;
  let panel = 0;
  for (const r of rows) {
    const g = r[key];
    if (g == null || g <= -1) continue;
    const value = now24(r);
    cur += value;
    prev += value / (1 + g);
    panel++;
  }
  return { growth: panel >= 3 && prev > 0 ? round(cur / prev - 1, 4) : null, panel };
}

interface Raw {
  tag: string;
  parent: string | null;
  label: string;
  description: string;
  rows: GameRow[];
  active: GameRow[];
  ccu: number;
  ranked: GameRow[];
  effective: number | null;
  entrants: GameRow[];
  entrantHits: number;
  new90: GameRow[];
}

function collect(rows: readonly GameRow[]): Raw[] {
  const members = new Map<string, GameRow[]>();
  const put = (tag: string, row: GameRow) => {
    const list = members.get(tag);
    if (list) list.push(row);
    else members.set(tag, [row]);
  };
  for (const row of rows) {
    if (!row.genre) continue;
    put(row.genre, row);
    if (row.family && row.family !== row.genre) put(row.family, row);
  }
  return GENRES.map((def) => {
    const own = members.get(def.id) ?? [];
    const active = own.filter((r) => (r.ccu ?? 0) >= ACTIVE_CCU);
    const ranked = [...active].sort((a, b) => now24(b) - now24(a));
    const ccu = sum(active.map(now24));
    const hhi = ccu > 0 ? sum(active.map((r) => (now24(r) / ccu) ** 2)) : 0;
    const entrants = own.filter((r) => r.ageDays <= ENTRANT_MAX_AGE && r.ageDays >= ENTRANT_MIN_AGE);
    return {
      tag: def.id, parent: def.parent, label: def.label, description: def.desc, rows: own, active, ccu, ranked,
      effective: hhi > 0 ? 1 / hhi : null,
      entrants, entrantHits: entrants.filter((r) => now24(r) >= TRACTION_CCU).length,
      new90: active.filter((r) => r.ageDays <= NEW_AGE),
    };
  });
}

function verdictOf(s: GenreStats): GenreStats["verdict"] {
  if (s.active < MIN_SAMPLE || s.opportunity == null || s.saturation == null) return "amostra-pequena";
  if ((s.novelty ?? 0) >= 1.6 && s.saturation >= 50) return "aquecido";
  if (s.opportunity >= 60 && s.saturation < 55) return "oportunidade";
  if (s.saturation >= 62 && s.opportunity < 55) return "saturado";
  if (s.share < 0.004) return "nicho";
  return "disputado";
}

export function buildGenres(rows: readonly GameRow[], coverageDays: number): GenreStats[] {
  const raw = collect(rows);
  const families = raw.filter((r) => r.parent === null);
  const marketCcu = sum(families.map((f) => f.ccu)) || 1;
  const marketNew = sum(families.map((f) => sum(f.new90.map(now24)))) / marketCcu;
  const allEntrants = sum(families.map((f) => f.entrants.length));
  const baseEntry = allEntrants ? sum(families.map((f) => f.entrantHits)) / allEntrants : 0;
  // Suavização: com poucos lançamentos, a taxa do gênero é puxada para a média do mercado.
  const entryRate = (g: Raw) => (g.entrantHits + 10 * baseEntry) / (g.entrants.length + 10);
  const top3 = (g: Raw) => (g.ccu > 0 ? sum(g.ranked.slice(0, 3).map(now24)) / g.ccu : 1);

  const result: GenreStats[] = [];
  // Famílias são comparadas com famílias e subgêneros com subgêneros.
  for (const level of [families, raw.filter((r) => r.parent !== null)]) {
    const eligible = level.filter((g) => g.active.length >= MIN_SAMPLE);
    const ranker = (pick: (g: Raw) => number | null) => {
      const rank = percentileRanker(eligible.map(pick).filter((v): v is number => v != null));
      return (g: Raw) => {
        const value = pick(g);
        return value == null ? 0.5 : rank(value);
      };
    };
    const medianCcu = (g: Raw) => medianOf(g.active, now24);
    const like = (g: Raw) => medianOf(g.active, (r) => r.likePct);
    const session = (g: Raw) => medianOf(g.active, (r) => r.session);
    const novelty = (g: Raw) => (g.ccu > 0 && marketNew > 0 ? sum(g.new90.map(now24)) / g.ccu / marketNew : null);
    const growth = new Map(level.map((g) => [g, { d1: panelGrowth(g.active, "g24"), d7: panelGrowth(g.active, "g7") }]));
    const trend = (g: Raw) => growth.get(g)!.d7.growth ?? growth.get(g)!.d1.growth;

    const pDemand = ranker(medianCcu);
    const pUpper = ranker((g) => quantile(sorted(g.active.map(now24)), 0.9));
    const pEntry = ranker(entryRate);
    const pTop3 = ranker(top3);
    const pTrend = ranker(trend);
    const pNovelty = ranker(novelty);
    const pLike = ranker(like);
    const pSession = ranker(session);
    const pFlood = ranker((g) => (g.active.length ? g.new90.length / g.active.length : null));
    const pCrowd = ranker((g) => (g.ccu > 0 ? g.active.length / g.ccu : null));

    for (const g of level) {
      const ccus = sorted(g.active.map(now24));
      const { d1, d7 } = growth.get(g)!;
      const scored = g.active.length >= MIN_SAMPLE;
      const components = scored
        ? {
            demand: Math.round((pDemand(g) * 0.6 + pUpper(g) * 0.4) * 100),
            entry: Math.round(pEntry(g) * 100),
            openness: Math.round((1 - pTop3(g)) * 100),
            growth: Math.round((trend(g) == null ? pNovelty(g) : pTrend(g) * 0.6 + pNovelty(g) * 0.4) * 100),
            engagement: Math.round((pLike(g) * 0.5 + pSession(g) * 0.5) * 100),
          }
        : null;
      const saturation = scored
        ? SATURATION_WEIGHTS.concentration * pTop3(g) + SATURATION_WEIGHTS.flood * pFlood(g) + SATURATION_WEIGHTS.failure * (1 - pEntry(g)) + SATURATION_WEIGHTS.crowding * pCrowd(g)
        : null;
      const stats: GenreStats = {
        tag: g.tag, parent: g.parent, label: g.label, description: g.description,
        games: g.rows.length, active: g.active.length, ccu: Math.round(g.ccu), share: round(g.ccu / marketCcu, 5),
        medianCcu: roundOrNull(quantile(ccus, 0.5)), p75Ccu: roundOrNull(quantile(ccus, 0.75)), p90Ccu: roundOrNull(quantile(ccus, 0.9)),
        top1Share: g.ccu > 0 ? round(now24(g.ranked[0]!) / g.ccu, 4) : null,
        top3Share: g.ccu > 0 ? round(top3(g), 4) : null,
        effective: roundOrNull(g.effective, 1),
        likePct: roundOrNull(like(g), 1), session: roundOrNull(session(g), 1),
        g24: d1.growth, g7: d7.growth, panel24: d1.panel, panel7: d7.panel,
        new90: g.new90.length, new90Share: g.active.length ? round(g.new90.length / g.active.length, 4) : null,
        entrantSuccess: g.entrants.length ? round(g.entrantHits / g.entrants.length, 4) : null, entrantCount: g.entrants.length,
        novelty: roundOrNull(novelty(g), 2),
        durability: g.ccu > 0 ? round(sum(g.active.filter((r) => r.ageDays > 365).map(now24)) / g.ccu, 4) : null,
        medianAgeTop: roundOrNull(median(g.ranked.slice(0, 10).map((r) => r.ageDays))),
        saturation: saturation == null ? null : Math.round(clamp(saturation, 0, 1) * 100),
        opportunity: components
          ? Math.round(sum(Object.entries(OPPORTUNITY_WEIGHTS).map(([key, w]) => w * components[key as keyof typeof components])))
          : null,
        components,
        verdict: "disputado",
        confidence: g.active.length >= 40 && g.entrants.length >= 15 && coverageDays >= 8 ? "alta" : g.active.length >= 15 && g.entrants.length >= 5 ? "media" : "baixa",
        top: g.ranked.slice(0, 12).map((r) => r.id),
      };
      stats.verdict = verdictOf(stats);
      result.push(stats);
    }
  }
  return result;
}
