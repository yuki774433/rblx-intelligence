import type { TrendEpisode, Trends } from "./types.ts";

/**
 * Em que ponto cada gênero ou tema está, a partir das ondas medidas na fatia do mercado. Só descreve o
 * que já aconteceu: "perdendo força" quer dizer que o auge ficou para trás, não que a queda vai continuar.
 */

export type LifeStage = "comecando" | "subindo" | "perdendo" | "acabou" | "estavel";

export interface LifeEntry {
  tag: string;
  label: string;
  games: number;
  /** Fatia média do mercado nos últimos 3 dias. */
  share: number;
  /** Fatia de hoje dividida pela do auge da onda. */
  ofPeak: number | null;
  episode: TrendEpisode | null;
}

const DAY = 86_400;
/** Auge há poucos dias ainda conta como subida: a média móvel atrasa o topo. */
const FRESH_PEAK = 5;
const EARLY = 14;
const RECENT_END = 30;

const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / Math.max(values.length, 1);

export function lifeStages(trends: Pick<Trends, "tagSeries" | "episodes" | "generatedAt">): Record<LifeStage, LifeEntry[]> {
  const out: Record<LifeStage, LifeEntry[]> = { comecando: [], subindo: [], perdendo: [], acabou: [], estavel: [] };
  const last = Math.max(0, ...trends.tagSeries.map((s) => s.points.at(-1)?.[0] ?? 0));
  for (const series of trends.tagSeries) {
    if (series.points.length < 21) continue;
    const shares = series.points.map((p) => p[1]);
    const share = mean(shares.slice(-3));
    const episodes = trends.episodes.filter((e) => e.tag === series.tag).sort((a, b) => b.started - a.started);
    const live = episodes.find((e) => e.ended === null) ?? null;
    const episode = live ?? episodes.find((e) => last - e.ended! <= RECENT_END * DAY) ?? null;
    // Média de 3 dias em volta do auge, para um dia solto não virar régua.
    const at = episode ? series.points.findIndex((p) => p[0] === episode.peakDay) : -1;
    const peak = at >= 0 ? mean(shares.slice(Math.max(0, at - 1), at + 2)) : 0;
    const entry: LifeEntry = { tag: series.tag, label: series.label, games: series.games, share, ofPeak: peak > 0 ? share / peak : null, episode };
    if (live) {
      const climbing = (last - live.peakDay) / DAY <= FRESH_PEAK;
      out[!climbing ? "perdendo" : live.days <= EARLY ? "comecando" : "subindo"].push(entry);
    } else if (episode) {
      // Devolveu metade do ganho e depois voltou para perto do auge: não esfriou nem começou onda nova.
      if ((entry.ofPeak ?? 0) < 0.85) out.acabou.push(entry);
    } else if (!episodes.length) {
      const typical = mean(shares);
      const swing = Math.sqrt(mean(shares.map((v) => (v - typical) ** 2))) / Math.max(typical, 1e-9);
      if (swing <= 0.15 && share >= 0.002) out.estavel.push(entry);
    }
  }
  const growth = (e: LifeEntry) => e.episode?.peakGrowth ?? 0;
  for (const key of ["comecando", "subindo", "perdendo"] as const) out[key].sort((a, b) => growth(b) - growth(a));
  out.acabou.sort((a, b) => b.episode!.ended! - a.episode!.ended!);
  out.estavel.sort((a, b) => b.share - a.share);
  return out;
}
