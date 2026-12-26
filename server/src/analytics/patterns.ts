import { median, quantile, round, sorted, sum } from "../../../shared/stats.ts";
import type { GameRow, NamePattern } from "../../../shared/types.ts";
import { cleanName } from "../classify/classifier.ts";

/**
 * Descobre padrões de nome que vários criadores estão copiando ("steal a", "grow a", "nights in").
 * Não depende da taxonomia: é assim que nichos sem nome aparecem antes de virarem gênero.
 */

const STOPWORDS = new Set(
  "a an the of in on to for and or with your my by at from is it be as vs i you me we us new update upd alpha beta game games roblox v1 v2 v3 de do da o e um uma el la los x2 2x release released testing test event season part chapter remastered remake official the".split(" "),
);
const MIN_GAMES = 4;
const MIN_CREATORS = 4;
const NEW_AGE = 120;
const MAX_PATTERNS = 60;

function ngrams(name: string): Set<string> {
  const tokens = name.split(" ").filter(Boolean).slice(0, 10);
  const grams = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    for (let n = 1; n <= 3 && i + n <= tokens.length; n++) {
      const slice = tokens.slice(i, i + n);
      if (slice.every((t) => STOPWORDS.has(t) || /^\d+$/.test(t) || t.length < 2)) continue;
      // Artigo solto na frente não ajuda; no fim ("steal a") faz parte do padrão.
      if (n > 1 && STOPWORDS.has(slice[0]!)) continue;
      grams.add(slice.join(" "));
    }
  }
  return grams;
}

function monthOf(ts: number): string {
  return new Date(ts * 1000).toISOString().slice(0, 7);
}

export function lastMonths(now: number, count: number): string[] {
  const date = new Date(now * 1000);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - (count - 1 - i), 1)).toISOString().slice(0, 7));
}

export function byMonth(rows: readonly GameRow[], now: number, count = 18): { m: string; n: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(monthOf(r.created), (counts.get(monthOf(r.created)) ?? 0) + 1);
  return lastMonths(now, count).map((m) => ({ m, n: counts.get(m) ?? 0 }));
}

function phaseOf(rows: readonly GameRow[], leaderShare: number): NamePattern["phase"] {
  const born = (from: number, to: number) => rows.filter((r) => r.ageDays >= from && r.ageDays < to).length;
  const recent = born(0, 30);
  const before = born(30, 60);
  if (rows.length >= 25 && (leaderShare >= 0.5 || recent < before)) return "lotado";
  if (recent > before * 1.2 && recent >= 3) return quantile(sorted(rows.map((r) => r.ageDays)), 0.8)! <= 75 ? "surgindo" : "acelerando";
  return recent + before >= Math.max(3, rows.length * 0.35) ? "acelerando" : "esfriando";
}

export function buildPatterns(rows: readonly GameRow[], now: number): NamePattern[] {
  const active = rows.filter((r) => (r.ccu ?? 0) >= 5);
  const groups = new Map<string, GameRow[]>();
  for (const row of active) {
    for (const gram of ngrams(cleanName(row.name))) {
      const list = groups.get(gram);
      if (list) list.push(row);
      else groups.set(gram, [row]);
    }
  }
  const baseNew = active.filter((r) => r.ageDays <= NEW_AGE).length / Math.max(active.length, 1) || 0.01;
  const ccuOf = (r: GameRow) => r.avg24 ?? r.ccu ?? 0;

  const found = [...groups].flatMap(([pattern, list]) => {
    if (list.length < MIN_GAMES) return [];
    const creators = new Set(list.map((r) => `${r.creatorType}${r.creatorId}`)).size;
    if (creators < MIN_CREATORS) return [];
    const young = list.filter((r) => r.ageDays <= NEW_AGE);
    // Encolhe a proporção para grupos pequenos antes de comparar com a base.
    const newShare = (young.length + 3 * baseNew) / (list.length + 3);
    const lift = newShare / baseNew;
    if (young.length < 3 || lift < 1.25) return [];
    const youngCcu = sum(young.map(ccuOf));
    const score = Math.log10(youngCcu + 10) * Math.log2(1 + young.length) * lift;
    return [{ pattern, list, creators, lift, newShare: young.length / list.length, score }];
  });
  found.sort((a, b) => b.score - a.score || b.pattern.length - a.pattern.length);

  const chosen: (typeof found)[number][] = [];
  for (const candidate of found) {
    const ids = new Set(candidate.list.map((r) => r.id));
    // "steal", "steal a" e "steal a brainrot" costumam ser os mesmos jogos: fica o melhor da família.
    const duplicate = chosen.some((c) => {
      const shared = c.list.filter((r) => ids.has(r.id)).length;
      return shared / Math.min(c.list.length, ids.size) >= 0.7;
    });
    if (!duplicate) chosen.push(candidate);
    if (chosen.length >= MAX_PATTERNS) break;
  }

  return chosen.map(({ pattern, list, creators, lift, newShare }) => {
    const ranked = [...list].sort((a, b) => ccuOf(b) - ccuOf(a));
    const ccu = sum(list.map(ccuOf));
    const leaderShare = ccu > 0 ? ccuOf(ranked[0]!) / ccu : 0;
    return {
      pattern, example: ranked[0]!.name, games: list.length, creators, ccu: Math.round(ccu),
      medianCcu: Math.round(median(list.map(ccuOf)) ?? 0), medianAgeDays: Math.round(median(list.map((r) => r.ageDays)) ?? 0),
      newShare: round(newShare, 3), lift: round(lift, 2), firstCreated: Math.min(...list.map((r) => r.created)),
      byMonth: byMonth(list, now, 12), leader: ranked[0]!.id, leaderShare: round(leaderShare, 3),
      phase: phaseOf(list, leaderShare), top: ranked.slice(0, 8).map((r) => r.id),
    };
  });
}
