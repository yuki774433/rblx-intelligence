import { median, percentileRanker, proportionDiff, round, roundOrNull, sum, wilsonLower } from "../../../shared/stats.ts";
import { GENRES, MECHANICS, tagLabel, THEMES } from "../../../shared/taxonomy.ts";
import { TRACTION_CCU } from "../../../shared/thresholds.ts";
import type { Combo, GameRow, GapCell, GenreStats, MarketReport, Opportunity, TagLift } from "../../../shared/types.ts";

const DAY = 86_400;
const MIN_AGE_DAYS = 14;
const WINNER_TOP = 0.2;
const LOSER_BOTTOM = 0.5;
const AGE_BUCKETS = [90, 365, 1095, Infinity];
const ACTIVE_CCU = 5;

const ccuOf = (r: GameRow) => r.avg24 ?? r.ccu ?? 0;

export type Outcome = "win" | "lose" | "mid";

/**
 * Vencedores são os 20% com mais jogadores dentro da própria faixa de idade; o grupo de comparação é
 * a metade de baixo da mesma faixa. Sem separar por idade, "jogo antigo" pareceria causa de sucesso.
 */
export function buildCohort(rows: readonly GameRow[], now: number): Map<number, Outcome> {
  const outcome = new Map<number, Outcome>();
  let from = MIN_AGE_DAYS;
  for (const to of AGE_BUCKETS) {
    const bucket = rows.filter((r) => r.ageDays >= from && r.ageDays < to && r.ccu != null && now - (r.lastAt ?? 0) < 3 * DAY);
    const rank = percentileRanker(bucket.map(ccuOf));
    for (const r of bucket) {
      const p = rank(ccuOf(r));
      outcome.set(r.id, p >= 1 - WINNER_TOP ? "win" : p <= LOSER_BOTTOM ? "lose" : "mid");
    }
    from = to;
  }
  return outcome;
}

interface Trait {
  tag: string;
  kind: TagLift["kind"];
  label: string;
  has: (r: GameRow) => boolean | null;
}

function traits(now: number): Trait[] {
  const daysSinceUpdate = (r: GameRow) => (now - r.updated) / DAY;
  return [
    ...MECHANICS.map((m): Trait => ({ tag: m.id, kind: "mechanic", label: m.label, has: (r) => r.mechanics.includes(m.id) })),
    ...THEMES.map((t): Trait => ({ tag: t.id, kind: "theme", label: t.label, has: (r) => r.themes.includes(t.id) })),
    ...GENRES.filter((g) => !g.parent).map((g): Trait => ({ tag: g.id, kind: "genre", label: g.label, has: (r) => r.family === g.id })),
    { tag: "update-7", kind: "trait", label: "Atualizado nos últimos 7 dias", has: (r) => daysSinceUpdate(r) <= 7 },
    { tag: "group", kind: "trait", label: "Publicado por um grupo", has: (r) => r.creatorType === "Group" },
    { tag: "verified", kind: "trait", label: "Criador verificado", has: (r) => r.verified },
    { tag: "paid", kind: "trait", label: "Acesso pago", has: (r) => (r.price ?? 0) > 0 },
    { tag: "like-85", kind: "trait", label: "Aprovação de 85% ou mais", has: (r) => (r.likePct == null ? null : r.likePct >= 85) },
    { tag: "small-server", kind: "trait", label: "Servidor de até 12 jogadores", has: (r) => (r.maxPlayers == null ? null : r.maxPlayers <= 12) },
    { tag: "big-server", kind: "trait", label: "Servidor de 30 ou mais", has: (r) => (r.maxPlayers == null ? null : r.maxPlayers >= 30) },
    { tag: "short-name", kind: "trait", label: "Nome com até 3 palavras", has: (r) => r.name.replace(/\[[^\]]*\]|\([^)]*\)/g, "").trim().split(/\s+/).length <= 3 },
    { tag: "bracket-name", kind: "trait", label: "Aviso entre colchetes no nome", has: (r) => /[[(【][^\])】]+[\])】]/.test(r.name) },
    { tag: "emoji-name", kind: "trait", label: "Emoji no nome", has: (r) => /\p{Extended_Pictographic}/u.test(r.name) },
  ];
}

function buildLifts(rows: readonly GameRow[], cohort: ReadonlyMap<number, Outcome>, now: number): TagLift[] {
  const winners = rows.filter((r) => cohort.get(r.id) === "win");
  const losers = rows.filter((r) => cohort.get(r.id) === "lose");
  return traits(now)
    .flatMap((trait): TagLift[] => {
      const count = (list: GameRow[]) => {
        let yes = 0;
        let known = 0;
        for (const r of list) {
          const value = trait.has(r);
          if (value == null) continue;
          known++;
          if (value) yes++;
        }
        return { yes, known };
      };
      const w = count(winners);
      const l = count(losers);
      if (w.yes + l.yes < 12 || !w.known || !l.known) return [];
      const { diff, lo, hi } = proportionDiff(w.yes, w.known, l.yes, l.known);
      return [{
        tag: trait.tag, kind: trait.kind, label: trait.label, winners: w.yes, losers: l.yes,
        pWin: round(w.yes / w.known, 4), pLose: round(l.yes / l.known, 4),
        diff: round(diff, 4), lo: round(lo, 4), hi: round(hi, 4), significant: lo > 0 || hi < 0,
      }];
    })
    .sort((a, b) => b.diff - a.diff);
}

function buildCombos(rows: readonly GameRow[], cohort: ReadonlyMap<number, Outcome>): Combo[] {
  const judged = rows.filter((r) => cohort.has(r.id) && r.family);
  const base = judged.filter((r) => cohort.get(r.id) === "win").length / Math.max(judged.length, 1);
  const groups = new Map<string, GameRow[]>();
  const add = (key: string, row: GameRow) => {
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  };
  // Só mecânicas de jogo; avisos comuns de descrição (códigos, like, beta) não são estrutura.
  const boilerplate = new Set(["codes", "group-reward", "weekly-updates", "early-access", "premium", "upgrades", "events", "daily"]);
  for (const row of judged) {
    const mechanics = row.mechanics.filter((m) => !boilerplate.has(m)).sort();
    for (let i = 0; i < mechanics.length; i++) {
      add(`${row.family}|${mechanics[i]}`, row);
      for (let j = i + 1; j < mechanics.length; j++) add(`${row.family}|${mechanics[i]}|${mechanics[j]}`, row);
    }
  }
  const combos = [...groups].flatMap(([key, list]) => {
    if (list.length < 10 || new Set(list.map((r) => r.creatorId)).size < 6) return [];
    const wins = list.filter((r) => cohort.get(r.id) === "win").length;
    const ranked = [...list].sort((a, b) => ccuOf(b) - ccuOf(a));
    return [{
      combo: {
        parts: key.split("|"), games: list.length, ccu: Math.round(sum(list.map(ccuOf))), medianCcu: Math.round(median(list.map(ccuOf)) ?? 0),
        winRate: round(wins / list.length, 4), lift: round(base > 0 ? wins / list.length / base : 0, 2), top: ranked.slice(0, 6).map((r) => r.id),
      } satisfies Combo,
      floor: wilsonLower(wins, list.length),
      ids: new Set(list.map((r) => r.id)),
    }];
  });
  combos.sort((a, b) => b.floor - a.floor);
  const chosen: typeof combos = [];
  for (const c of combos) {
    const repeated = chosen.some((o) => {
      let shared = 0;
      for (const id of c.ids) if (o.ids.has(id)) shared++;
      return shared / Math.min(c.ids.size, o.ids.size) > 0.75;
    });
    if (!repeated) chosen.push(c);
    if (chosen.length >= 36) break;
  }
  return chosen.map((c) => c.combo);
}

function buildGaps(rows: readonly GameRow[]): MarketReport["gaps"] & { byKey: Map<string, GameRow[]> } {
  const byKey = new Map<string, GameRow[]>();
  const themeCcu = new Map<string, number>();
  const familyCcu = new Map<string, number>();
  for (const row of rows) {
    if (!row.family || (row.ccu ?? 0) < ACTIVE_CCU) continue;
    familyCcu.set(row.family, (familyCcu.get(row.family) ?? 0) + ccuOf(row));
    for (const theme of row.themes) {
      themeCcu.set(theme, (themeCcu.get(theme) ?? 0) + ccuOf(row));
      const key = `${row.family}|${theme}`;
      const list = byKey.get(key);
      if (list) list.push(row);
      else byKey.set(key, [row]);
    }
  }
  const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([id]) => id);
  const genres = top(familyCcu, 16);
  const themes = top(themeCcu, 18);
  const cells: GapCell[] = genres.flatMap((genre) =>
    themes.map((theme) => {
      const list = byKey.get(`${genre}|${theme}`) ?? [];
      const best = list.reduce<GameRow | null>((a, r) => (!a || ccuOf(r) > ccuOf(a) ? r : a), null);
      return { genre, theme, games: list.length, ccu: Math.round(sum(list.map(ccuOf))), medianCcu: roundOrNull(median(list.map(ccuOf))), best: best?.id ?? null };
    }),
  );
  return { genres, themes, cells, byKey };
}

const LICENSED_THEMES = new Set(["anime", "superheroes", "toys"]);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const num = (v: number) => Math.round(v).toLocaleString("pt-BR");

function genreOpportunity(g: GenreStats): Opportunity {
  const why: string[] = [];
  const risks: string[] = [];
  const c = g.components!;
  if (g.entrantSuccess != null && g.entrantCount >= 5) {
    const line = `${pct(g.entrantSuccess)} das ${g.entrantCount} estreias dos últimos 180 dias na base seguram ${TRACTION_CCU} jogadores`;
    (c.entry >= 50 ? why : risks).push(line);
  } else risks.push(`Só ${g.entrantCount} lançamentos recentes para avaliar a entrada`);
  if (g.medianCcu != null && c.demand >= 50) why.push(`Jogo mediano do gênero segura ${num(g.medianCcu)} jogadores`);
  if (g.top3Share != null) {
    if (g.top3Share >= 0.7) risks.push(`Os 3 maiores concentram ${pct(g.top3Share)} do público`);
    else if (c.openness >= 50) why.push(`Público dividido: os 3 maiores têm ${pct(g.top3Share)}`);
  }
  const trend = g.g7 ?? g.g24;
  const window = g.g7 != null ? "7 dias" : "24 h";
  if (trend != null && Math.abs(trend) >= 0.03) (trend > 0 ? why : risks).push(`Público ${trend > 0 ? "subiu" : "caiu"} ${pct(Math.abs(trend))} em ${window}, na mesma cesta de jogos`);
  if (g.novelty != null && g.novelty >= 1.3) why.push(`Jogos com menos de 90 dias pesam ${g.novelty.toLocaleString("pt-BR")}x mais aqui que no mercado`);
  if (g.durability != null && g.durability < 0.15) risks.push("Quase nenhum público em jogos com mais de 1 ano: pode ser moda passageira");
  if (g.confidence === "baixa") risks.push("Amostra pequena: trate como pista, não como conclusão");
  return { id: g.tag, title: g.label, tag: g.tag, theme: null, score: g.opportunity!, why, risks, confidence: g.confidence, examples: g.top.slice(0, 5) };
}

function buildOpportunities(genres: readonly GenreStats[], gaps: ReturnType<typeof buildGaps>, rows: readonly GameRow[]): Opportunity[] {
  const parents = new Map(genres.map((g) => [g.tag, g]));
  const fromGenres = genres.filter((g) => g.opportunity != null && g.parent !== null && g.verdict !== "saturado").map(genreOpportunity);

  const themeSize = new Map<string, number>();
  for (const r of rows) for (const t of r.themes) themeSize.set(t, (themeSize.get(t) ?? 0) + 1);
  const cells = [...gaps.byKey].filter(([, list]) => list.length >= 4 && list.length <= 25);
  const perGame = (list: GameRow[]) => median(list.map(ccuOf)) ?? 0;
  const rankDemand = percentileRanker(cells.map(([, list]) => perGame(list)));
  const rankCount = percentileRanker(cells.map(([, list]) => list.length));
  const fromCells = cells.flatMap(([key, list]): Opportunity[] => {
    const [family, theme] = key.split("|") as [string, string];
    const genre = parents.get(family);
    const proven = list.filter((r) => ccuOf(r) >= 200);
    // Exige prova de demanda: ao menos dois jogos de criadores diferentes já funcionando.
    if (!genre?.opportunity || new Set(proven.map((r) => r.creatorId)).size < 2) return [];
    const ranked = [...list].sort((a, b) => ccuOf(b) - ccuOf(a));
    const total = sum(list.map(ccuOf));
    const leader = ccuOf(ranked[0]!) / total;
    const raw = 100 * (0.4 * rankDemand(perGame(list)) + 0.2 * (1 - rankCount(list.length)) + 0.15 * (1 - leader)) + 0.25 * genre.opportunity;
    // Poucos exemplos puxam a nota para o meio: 4 jogos não sustentam uma nota extrema.
    const score = Math.round(50 + (raw - 50) * (list.length / (list.length + 4)));
    const why = [
      `${proven.length} de ${list.length} jogos com essa mistura passam de 200 jogadores`,
      `Mediana de ${num(perGame(list))} jogadores por jogo, com só ${list.length} concorrentes ativos na base`,
    ];
    const risks: string[] = [];
    if (leader >= 0.6) risks.push(`O líder tem ${pct(leader)} do público da mistura`);
    if (LICENSED_THEMES.has(theme)) risks.push("Tema costuma usar marcas de terceiros: verifique direitos antes de lançar");
    if (theme === "brainrot") risks.push("Tema de meme envelhece rápido: planeje ciclo curto");
    if (list.length < 6) risks.push("Poucos exemplos: trate como hipótese");
    return [{ id: key, title: `${genre.label} + ${tagLabel(theme)}`, tag: family, theme, score, why, risks, confidence: list.length >= 12 ? "media" : "baixa", examples: ranked.slice(0, 5).map((r) => r.id) }];
  });
  const best = (list: Opportunity[], n: number) => list.sort((a, b) => b.score - a.score).slice(0, n);
  return best([...best(fromGenres, 16), ...best(fromCells, 16)], 32);
}

function buckets(rows: readonly GameRow[], cohort: ReadonlyMap<number, Outcome>, defs: { bucket: string; test: (r: GameRow) => boolean }[]): MarketReport["updateCadence"] {
  return defs.map(({ bucket, test }) => {
    const list = rows.filter((r) => cohort.has(r.id) && test(r));
    return {
      bucket, games: list.length,
      medianCcu: list.length >= 5 ? Math.round(median(list.map(ccuOf))!) : null,
      winRate: list.length >= 10 ? round(list.filter((r) => cohort.get(r.id) === "win").length / list.length, 4) : null,
    };
  });
}

function topCreators(rows: readonly GameRow[]): MarketReport["topCreators"] {
  const groups = new Map<string, GameRow[]>();
  for (const r of rows) {
    if (r.creatorId <= 1) continue;
    const key = `${r.creatorType}:${r.creatorId}`;
    const list = groups.get(key);
    if (list) list.push(r);
    else groups.set(key, [r]);
  }
  return [...groups.values()]
    .map((list) => {
      const ranked = list.sort((a, b) => ccuOf(b) - ccuOf(a));
      const lead = ranked[0]!;
      return { id: lead.creatorId, type: lead.creatorType, name: lead.creator, games: list.length, ccu: Math.round(sum(list.map(ccuOf))), hits: list.filter((r) => ccuOf(r) >= 1000).length, top: ranked.slice(0, 5).map((r) => r.id) };
    })
    .sort((a, b) => b.ccu - a.ccu)
    .slice(0, 60);
}

export function buildMarket(rows: readonly GameRow[], genres: readonly GenreStats[], now: number): MarketReport {
  const cohort = buildCohort(rows, now);
  const gaps = buildGaps(rows);
  const updateAge = (r: GameRow) => (now - r.updated) / DAY;
  const between = (pick: (r: GameRow) => number | null, lo: number, hi: number) => (r: GameRow) => {
    const v = pick(r);
    return v != null && v >= lo && v < hi;
  };
  const counts = [...cohort.values()];
  return {
    generatedAt: now,
    cohort: {
      winners: counts.filter((o) => o === "win").length,
      losers: counts.filter((o) => o === "lose").length,
      minAgeDays: MIN_AGE_DAYS,
      rule: "Vencedores: 20% com mais jogadores na própria faixa de idade. Comparação: metade de baixo da mesma faixa.",
    },
    lifts: buildLifts(rows, cohort, now),
    combos: buildCombos(rows, cohort),
    gaps: { genres: gaps.genres, themes: gaps.themes, cells: gaps.cells },
    opportunities: buildOpportunities(genres, gaps, rows),
    underserved: genres.filter((g) => g.verdict === "oportunidade").sort((a, b) => b.opportunity! - a.opportunity!).map((g) => g.tag),
    saturated: genres.filter((g) => g.verdict === "saturado").sort((a, b) => b.saturation! - a.saturation!).map((g) => g.tag),
    updateCadence: buckets(rows, cohort, [
      { bucket: "Até 1 dia", test: between(updateAge, 0, 1) }, { bucket: "2 a 7 dias", test: between(updateAge, 1, 7) },
      { bucket: "8 a 30 dias", test: between(updateAge, 7, 30) }, { bucket: "1 a 3 meses", test: between(updateAge, 30, 90) },
      { bucket: "3 a 12 meses", test: between(updateAge, 90, 365) }, { bucket: "Mais de 1 ano", test: between(updateAge, 365, Infinity) },
    ]),
    serverSize: buckets(rows, cohort, [
      { bucket: "1 a 6", test: between((r) => r.maxPlayers, 1, 7) }, { bucket: "7 a 12", test: between((r) => r.maxPlayers, 7, 13) },
      { bucket: "13 a 20", test: between((r) => r.maxPlayers, 13, 21) }, { bucket: "21 a 30", test: between((r) => r.maxPlayers, 21, 31) },
      { bucket: "31 a 50", test: between((r) => r.maxPlayers, 31, 51) }, { bucket: "Mais de 50", test: between((r) => r.maxPlayers, 51, Infinity) },
    ]),
    creatorType: buckets(rows, cohort, [
      { bucket: "Grupo", test: (r) => r.creatorType === "Group" }, { bucket: "Usuário", test: (r) => r.creatorType === "User" },
    ]),
    pricing: buckets(rows, cohort, [
      { bucket: "Grátis", test: (r) => !r.price }, { bucket: "Pago", test: (r) => (r.price ?? 0) > 0 },
    ]),
    likeBuckets: buckets(rows, cohort, [
      { bucket: "Menos de 60%", test: between((r) => r.likePct, 0, 60) }, { bucket: "60 a 74%", test: between((r) => r.likePct, 60, 75) },
      { bucket: "75 a 84%", test: between((r) => r.likePct, 75, 85) }, { bucket: "85 a 91%", test: between((r) => r.likePct, 85, 92) },
      { bucket: "92% ou mais", test: between((r) => r.likePct, 92, 101) },
    ]),
    topCreators: topCreators(rows),
  };
}

