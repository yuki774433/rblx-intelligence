import { cleanName } from "./classify.ts";
import { measure } from "./ideas.ts";
import { ngrams } from "./names.ts";
import { inGenre } from "./query.ts";
import { percentileRanker, proportionDiff, sum } from "./stats.ts";
import { familyOf, GENRES, MECHANICS, tagLabel } from "./taxonomy.ts";
import { TRACTION_CCU } from "./thresholds.ts";
import type { GameRow } from "./types.ts";

/**
 * Sofisticação de mercado: a escada de cinco estágios de Eugene Schwartz ("Breakthrough Advertising",
 * 1966) aplicada aos subgêneros. A teoria fala do que o público já ouviu; aqui isso é medido pelo que
 * dá para ver de fora: quantos jogos parecidos têm público, quantas visitas eles somam, que mecânicas
 * viraram padrão e quanto do público ficou com jogos antigos. O estágio é uma leitura dessas medidas.
 */

const DAY = 86_400;
const ACTIVE = 5;
export const MIN_GENRE = 8;
/** Uma mecânica é padrão quando 30% dos jogos a citam e ela é 1,5 vez mais comum que na base. */
export const STANDARD = { share: 0.3, lift: 1.5 };
/** Um traço é raro quando menos de 12% dos jogos do gênero o têm. */
export const RARE_SHARE = 0.12;
export const LOYAL = { old: 0.6, top3: 0.6, entry: 0.75 };

export type SophStage = 1 | 2 | 3 | 4 | 5;
export const SOPH_STAGES: { stage: SophStage; label: string; seen: string; rule: string; play: string }[] = [
  { stage: 1, label: "Novidade", seen: "O jogador viu poucos jogos assim.", rule: "Exposição abaixo de 20", play: "Diga o que o jogo é, sem enfeite. Nome e ícone que mostram a ação bastam, porque ainda não há com o que comparar." },
  { stage: 2, label: "Promessa maior", seen: "Já existem alguns, e a ideia é conhecida.", rule: "Exposição de 20 a 39", play: "Mostre a mesma promessa maior: mais itens, mapa maior, mais gente por servidor. O jogador já entende a ideia e compara tamanho." },
  { stage: 3, label: "Mecanismo novo", seen: "O jogador já viu a promessa muitas vezes, mas as mecânicas variam.", rule: "Exposição de 40 ou mais, com até 1 mecânica padrão", play: "Mostre como o seu jogo funciona de um jeito que os outros não têm. A promessa sozinha não separa mais ninguém." },
  { stage: 4, label: "Mecanismo turbinado", seen: "A promessa e as mecânicas já se repetem de jogo em jogo.", rule: "Exposição de 40 ou mais, com 2 ou mais mecânicas padrão", play: "As mecânicas padrão são o mínimo. Melhore uma delas a ponto de aparecer no vídeo ou na miniatura: mais rápida, mais fácil ou mais funda." },
  { stage: 5, label: "Identidade", seen: "O público escolheu os seus jogos e fica neles.", rule: "Exposição de 40 ou mais, 60% do público em jogos de mais de 1 ano, e líderes que seguram 60% ou estreias que vingam pouco", play: "Promessa e mecânica já não bastam. Fale com um grupo: um tema, uma comunidade ou um jeito de jogar com que a pessoa se identifica e que os grandes ignoram." },
];

export interface Sophistication {
  tag: string;
  label: string;
  family: string;
  stage: SophStage;
  games: number;
  visits: number;
  ccu: number;
  /** Exposição, 0 a 100: média da posição do subgênero em jogos ativos e em visitas somadas. */
  seen: number;
  standard: { tag: string; label: string; share: number }[];
  /** Parte do público em jogos com mais de 1 ano. */
  oldShare: number;
  top3Share: number | null;
  entrants: number;
  entrantsOk: number;
  entrantRate: number | null;
}

const ccu = (r: GameRow) => r.avg24 ?? r.ccu ?? 0;
const activeOf = (rows: readonly GameRow[]) => rows.filter((r) => (r.ccu ?? 0) >= ACTIVE);
const isEntrant = (r: GameRow) => r.ageDays >= 14 && r.ageDays <= 180;
const count = (rows: readonly GameRow[], pick: (r: GameRow) => string[]) => {
  const out = new Map<string, number>();
  for (const r of rows) for (const tag of pick(r)) out.set(tag, (out.get(tag) ?? 0) + 1);
  return out;
};

const MECHANIC_IDS = MECHANICS.filter((m) => !m.promo).map((m) => m.id);

/** Quanto cada mecânica aparece, só entre os jogos em que alguma foi lida: descrição vazia não é ausência. */
function mechanicShares(rows: readonly GameRow[]): { known: number; share: (tag: string) => number } {
  const known = rows.filter((r) => r.mechanics.length > 0);
  const counts = count(known, (r) => r.mechanics);
  return { known: known.length, share: (tag) => (counts.get(tag) ?? 0) / Math.max(known.length, 1) };
}

export interface MarketMap {
  genres: Sophistication[];
  /** Taxa de estreias que vingam na base inteira. */
  entrantRate: number | null;
}

export function sophisticationMap(rows: readonly GameRow[]): MarketMap {
  const active = activeOf(rows);
  const base = measure(active);
  const usual = mechanicShares(active);
  const groups = GENRES.filter((g) => g.parent).map((g) => ({ g, list: active.filter((r) => inGenre(r, g.id)) })).filter((x) => x.list.length >= MIN_GENRE)
    .map((x) => ({ ...x, visits: sum(x.list.map((r) => r.visits ?? 0)) }));
  const byGames = percentileRanker(groups.map((x) => x.list.length));
  const byVisits = percentileRanker(groups.map((x) => x.visits));

  const genres = groups.map(({ g, list, visits }): Sophistication => {
    const scope = measure(list);
    const total = sum(list.map(ccu));
    const { share } = mechanicShares(list);
    const standard = MECHANIC_IDS.filter((tag) => share(tag) >= STANDARD.share && share(tag) >= STANDARD.lift * usual.share(tag))
      .map((tag) => ({ tag, label: tagLabel(tag), share: share(tag) })).sort((a, b) => b.share - a.share);
    const seen = Math.round((byGames(list.length) + byVisits(visits)) * 50);
    const oldShare = total > 0 ? sum(list.filter((r) => r.ageDays > 365).map(ccu)) / total : 0;
    const closed = (scope.top3Share ?? 1) >= LOYAL.top3 || (scope.entrantRate != null && base.entrantRate != null && scope.entrantRate <= base.entrantRate * LOYAL.entry);
    const stage: SophStage = seen < 20 ? 1 : seen < 40 ? 2 : oldShare >= LOYAL.old && closed ? 5 : standard.length >= 2 ? 4 : 3;
    return {
      tag: g.id, label: g.label, family: familyOf(g.id), stage, games: list.length, visits, ccu: total, seen, standard, oldShare,
      top3Share: scope.top3Share, entrants: scope.entrants, entrantsOk: scope.entrantsOk, entrantRate: scope.entrantRate,
    };
  });
  return { genres: genres.sort((a, b) => b.ccu - a.ccu), entrantRate: base.entrantRate };
}

export interface DifferenceTest {
  rare: { games: number; ok: number };
  common: { games: number; ok: number };
  lo: number;
  hi: number;
  diff: number;
  sure: boolean;
}

/** Temas e mecânicas do jogo que menos de 12% do gênero tem. */
function rareTags(row: GameRow, share: ReadonlyMap<string, number>, size: number): string[] {
  const tags = [...row.themes, ...row.mechanics.filter((m) => MECHANIC_IDS.includes(m))];
  return tags.filter((t) => (share.get(t) ?? 0) / size < RARE_SHARE);
}

/**
 * Estreias com algum traço raro contra estreias que só têm o que já é comum. Quem não teve nada lido
 * fica de fora: falta de descrição não é jogo comum.
 */
export function differenceTest(rows: readonly GameRow[], tags: readonly string[]): DifferenceTest | null {
  const active = activeOf(rows);
  const rare = { games: 0, ok: 0 };
  const common = { games: 0, ok: 0 };
  for (const tag of tags) {
    const list = active.filter((r) => inGenre(r, tag));
    const share = count(list, (r) => [...r.themes, ...r.mechanics]);
    for (const r of list) {
      if (!isEntrant(r) || r.themes.length + r.mechanics.length === 0) continue;
      const side = rareTags(r, share, list.length).length ? rare : common;
      side.games++;
      if (ccu(r) >= TRACTION_CCU) side.ok++;
    }
  }
  if (Math.min(rare.games, common.games) < 10) return null;
  const d = proportionDiff(rare.ok, rare.games, common.ok, common.games);
  return { rare, common, ...d, sure: d.lo > 0 || d.hi < 0 };
}

export interface GenreMemory {
  /** Palavras e trechos que mais se repetem nos nomes. */
  words: { text: string; games: number; share: number }[];
  mechanics: { tag: string; label: string; share: number; usual: number; games: number; standard: boolean }[];
  /** Jogos ainda ativos que já existiam em cada mês. */
  growth: { t: number; games: number }[];
  /** Ano de criação dos mesmos jogos. */
  years: { label: string; games: number }[];
  /** Quando existiu o décimo jogo que ainda tem público. */
  tenth: number | null;
  /** Estreias que passaram do corte e o que elas têm de raro no gênero. */
  breakouts: { id: number; rare: string[] }[];
  difference: DifferenceTest | null;
}

/** O que o jogador de um subgênero já viu, e o que têm as estreias que furaram a fila. */
export function genreMemory(rows: readonly GameRow[], tag: string, now: number): GenreMemory {
  const active = activeOf(rows);
  const list = active.filter((r) => inGenre(r, tag));
  const size = Math.max(list.length, 1);

  const grams = new Map<string, { games: number; forms: Map<string, number> }>();
  for (const r of list) {
    for (const [gram, written] of ngrams(cleanName(r.name))) {
      const entry = grams.get(gram) ?? { games: 0, forms: new Map<string, number>() };
      if (!grams.has(gram)) grams.set(gram, entry);
      entry.games++;
      entry.forms.set(written, (entry.forms.get(written) ?? 0) + 1);
    }
  }
  const repeated = [...grams].map(([gram, e]) => ({ gram, games: e.games, text: [...e.forms].sort((a, b) => b[1] - a[1])[0]![0] })).filter((g) => g.games >= 3).sort((a, b) => b.games - a.games || b.gram.length - a.gram.length);
  const words: GenreMemory["words"] = [];
  const taken: string[] = [];
  for (const g of repeated) {
    if (words.length >= 8) break;
    // "steal a" já conta a história de "steal": quando quase todos usam a forma longa, fica só ela.
    if (taken.some((t) => ` ${t} `.includes(` ${g.gram} `) || ` ${g.gram} `.includes(` ${t} `))) continue;
    const longer = repeated.find((o) => o.gram !== g.gram && ` ${o.gram} `.includes(` ${g.gram} `) && o.games >= g.games * 0.75);
    const pick = longer ?? g;
    taken.push(pick.gram);
    words.push({ text: pick.text, games: pick.games, share: pick.games / size });
  }

  words.sort((a, b) => b.games - a.games);

  const inside = mechanicShares(list);
  const usual = mechanicShares(active);
  const mechanics = MECHANIC_IDS.map((id) => {
    const share = inside.share(id);
    return { tag: id, label: tagLabel(id), share, usual: usual.share(id), games: Math.round(share * inside.known), standard: share >= STANDARD.share && share >= STANDARD.lift * usual.share(id) };
  }).filter((m) => m.games > 0).sort((a, b) => b.share - a.share);

  const tags = count(list, (r) => [...r.themes, ...r.mechanics]);

  const born = list.map((r) => r.created).sort((a, b) => a - b);
  const breakouts = list.filter((r) => isEntrant(r) && ccu(r) >= TRACTION_CCU).sort((a, b) => ccu(b) - ccu(a)).slice(0, 8).map((r) => ({ id: r.id, rare: rareTags(r, tags, size) }));
  return { words, mechanics, growth: cumulative(born, now), years: byYear(born, now), tenth: born[9] ?? null, breakouts, difference: differenceTest(rows, [tag]) };
}

/** Os últimos quatro anos separados e o resto junto. */
function byYear(born: readonly number[], now: number): { label: string; games: number }[] {
  const year = (t: number) => new Date(t * 1000).getUTCFullYear();
  const first = year(now) - 3;
  const out = [{ label: `Antes de ${first}`, games: born.filter((t) => year(t) < first).length }];
  for (let y = first; y <= year(now); y++) out.push({ label: String(y), games: born.filter((t) => year(t) === y).length });
  return out;
}

/** Total acumulado no fim de cada mês, nos últimos cinco anos. */
function cumulative(born: readonly number[], now: number): { t: number; games: number }[] {
  if (!born.length) return [];
  const today = new Date(now * 1000);
  const out: { t: number; games: number }[] = [];
  let seen = 0;
  for (let back = 59; back >= 0; back--) {
    const next = Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back + 1, 1) / 1000;
    while (seen < born.length && born[seen]! < next) seen++;
    if (seen > 0) out.push({ t: Math.min(next - DAY, now), games: seen });
  }
  return out;
}
