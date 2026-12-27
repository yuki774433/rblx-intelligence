import { median, quantile, round, sorted, sum } from "../../../shared/stats.ts";
import type { GameRow, NamePattern } from "../../../shared/types.ts";
import { cleanName } from "../../../shared/classify.ts";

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

/** "eggs" e "egg" são a mesma ideia. */
const singular = (word: string) => (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);

/** Trechos do nome, da forma no singular para a forma escrita. */
function ngrams(name: string): Map<string, string> {
  const tokens = name.split(" ").filter(Boolean).slice(0, 10);
  const grams = new Map<string, string>();
  for (let i = 0; i < tokens.length; i++) {
    for (let n = 1; n <= 3 && i + n <= tokens.length; n++) {
      const slice = tokens.slice(i, i + n);
      if (slice.every((t) => STOPWORDS.has(t) || /^\d+$/.test(t) || t.length < 2)) continue;
      // Artigo solto na frente não ajuda; no fim ("steal a") faz parte do padrão, e "for animals" também.
      if (n > 1 && STOPWORDS.has(slice[0]!) && slice[0] !== "for") continue;
      grams.set(slice.map(singular).join(" "), slice.join(" "));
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

const born = (rows: readonly GameRow[], from: number, to: number) => rows.filter((r) => r.ageDays >= from && r.ageDays < to).length;

/**
 * Jogos com menos de 30 dias sempre parecem poucos, porque muitos ainda não têm público nem foram
 * encontrados. "pace" é essa proporção no mercado inteiro: a fórmula é comparada com ela.
 */
function phaseOf(rows: readonly GameRow[], leaderShare: number, pace: number): NamePattern["phase"] {
  const recent = born(rows, 0, 30);
  const before = born(rows, 30, 60) * pace;
  if (rows.length >= 25 && (leaderShare >= 0.5 || recent < before * 0.85)) return "lotado";
  if (recent > before * 1.2 && recent >= 3) return quantile(sorted(rows.map((r) => r.ageDays)), 0.8)! <= 75 ? "surgindo" : "acelerando";
  return recent + before >= Math.max(3, rows.length * 0.35) ? "acelerando" : "esfriando";
}

export function buildPatterns(rows: readonly GameRow[], now: number): NamePattern[] {
  const active = rows.filter((r) => (r.ccu ?? 0) >= 5);
  const pace = Math.min(Math.max((born(active, 0, 30) + 5) / (born(active, 30, 60) + 5), 0.2), 2);
  const groups = new Map<string, GameRow[]>();
  const spellings = new Map<string, Map<string, number>>();
  for (const row of active) {
    for (const [gram, written] of ngrams(cleanName(row.name))) {
      const list = groups.get(gram);
      if (list) list.push(row);
      else groups.set(gram, [row]);
      const forms = spellings.get(gram) ?? new Map<string, number>();
      if (!spellings.has(gram)) spellings.set(gram, forms);
      forms.set(written, (forms.get(written) ?? 0) + 1);
    }
  }
  const spelling = (gram: string) => [...spellings.get(gram)!].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]![0];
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
    // Uma fórmula bem mais ampla que a já escolhida ("+1" depois de "+1 speed") continua valendo.
    const duplicate = chosen.some((c) => {
      const shared = c.list.filter((r) => ids.has(r.id)).length;
      return shared / ids.size >= 0.6 || shared / c.list.length >= 0.85 && ids.size < c.list.length * 1.6;
    });
    if (duplicate) continue;
    // "for animals" explica melhor que "animals" quando quase todos os jogos usam a forma longa.
    const longer = found
      .filter((f) => f.pattern.length > candidate.pattern.length && ` ${f.pattern} `.includes(` ${candidate.pattern} `) && f.list.length >= candidate.list.length * 0.6)
      .sort((a, b) => b.list.length - a.list.length || b.pattern.length - a.pattern.length)[0];
    chosen.push(longer ?? candidate);
    if (chosen.length >= MAX_PATTERNS) break;
  }

  return chosen.map(({ pattern, list, creators, lift, newShare }) => {
    const ranked = [...list].sort((a, b) => ccuOf(b) - ccuOf(a));
    const ccu = sum(list.map(ccuOf));
    const leaderShare = ccu > 0 ? ccuOf(ranked[0]!) / ccu : 0;
    return {
      pattern: spelling(pattern), example: ranked[0]!.name, games: list.length, creators, ccu: Math.round(ccu),
      medianCcu: Math.round(median(list.map(ccuOf)) ?? 0), medianAgeDays: Math.round(median(list.map((r) => r.ageDays)) ?? 0),
      newShare: round(newShare, 3), lift: round(lift, 2), firstCreated: Math.min(...list.map((r) => r.created)),
      byMonth: byMonth(list, now, 12), leader: ranked[0]!.id, leaderShare: round(leaderShare, 3),
      phase: phaseOf(list, leaderShare, pace), top: ranked.slice(0, 8).map((r) => r.id),
    };
  });
}
