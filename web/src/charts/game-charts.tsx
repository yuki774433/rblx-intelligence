import { useMemo } from "react";
import type { PeriodComparison, PeriodPoint } from "../../../shared/periods.ts";
import type { GameHistory, GameRow } from "../../../shared/types.ts";
import { dateTime, dateUtc, dayMonth, esc, int, pct, short, signed } from "../lib/format.ts";
import { axis, Chart, INK, SERIES, tipRow, tooltip } from "./chart.tsx";
import { shortName } from "../components/ui.tsx";

const FULL_GRID = { left: 8, right: 16, top: 16, bottom: 8, containLabel: true };

/** Horas sem leitura viram intervalo em branco, não uma linha reta ligando os dois lados. */
function withGaps(points: { t: number; v: number }[], maxGap: number): [number, number | null][] {
  const out: [number, number | null][] = [];
  points.forEach((p, i) => {
    const previous = points[i - 1];
    if (previous && p.t - previous.t > maxGap) out.push([(previous.t + 1) * 1000, null]);
    out.push([p.t * 1000, p.v]);
  });
  return out;
}

const gapFor = (resolution: GameHistory["resolution"]) => (resolution === "day" ? 2.5 * 86_400 : 5 * 3600);

export function HistoryChart({ history, metric, height = 300, busy }: { history: GameHistory; metric: "ccu" | "visits"; height?: number; busy?: boolean }) {
  const option = useMemo(() => {
    const daily = history.resolution === "day";
    const label = (t: number, isDay: boolean) => (isDay ? dateUtc(t) : dateTime(t));
    if (metric === "visits") {
      const source = history.own.length > 1 ? history.own : (history.imported?.points ?? []);
      const byDay = new Map<number, number>();
      for (const p of source) if (p.visits != null) byDay.set(Math.floor(p.t / 86_400), p.visits);
      const days = [...byDay].sort((a, b) => a[0] - b[0]);
      const gains = days.slice(1).flatMap(([d, v], i) => (d - days[i]![0] === 1 && v >= days[i]![1] ? [[d * 86_400_000, v - days[i]![1]]] : []));
      return {
        grid: FULL_GRID, xAxis: axis.time(), yAxis: axis.value({ axisLabel: { color: INK.secondary, formatter: (v: number) => short(v) } }),
        tooltip: tooltip({ trigger: "axis", formatter: (p: { value: [number, number] }[]) => `${dateUtc(p[0]!.value[0] / 1000)}${tipRow(SERIES[0]!, int(p[0]!.value[1]), "visitas no dia")}` }),
        series: [{ type: "bar", data: gains, barMaxWidth: 24, itemStyle: { color: SERIES[0], borderRadius: [4, 4, 0, 0] } }],
      };
    }
    const own = withGaps(history.own.map((p) => ({ t: p.t, v: p.avg })), gapFor(history.resolution));
    const imported = history.imported ? withGaps(history.imported.points.map((p) => ({ t: p.t, v: Math.round(p.avg) })), gapFor("day")) : [];
    const range = new Map(history.own.map((p) => [p.t * 1000, p]));
    const readings = new Map((history.imported?.points ?? []).map((p) => [p.t * 1000, p.readings]));
    const both = own.length > 0 && imported.length > 0;
    return {
      grid: { ...FULL_GRID, top: both ? 40 : 16, bottom: history.own.length + imported.length > 60 ? 44 : 8 },
      legend: both ? { top: 0, left: 0, itemWidth: 18, itemHeight: 3, itemStyle: { borderWidth: 0 }, textStyle: { color: INK.secondary, fontSize: 13 }, icon: "rect" } : undefined,
      xAxis: axis.time(), yAxis: axis.value({ axisLabel: { color: INK.secondary, formatter: (v: number) => short(v) } }),
      dataZoom: own.length + imported.length > 60 ? [
        { type: "inside", zoomOnMouseWheel: "ctrl" },
        { type: "slider", height: 20, bottom: 4, borderColor: "transparent", backgroundColor: "#202127", fillerColor: "rgba(74,125,255,.18)", dataBackground: { lineStyle: { opacity: 0 }, areaStyle: { color: "#34363f" } }, selectedDataBackground: { lineStyle: { opacity: 0 }, areaStyle: { color: "#435a94" } }, handleStyle: { color: INK.secondary, borderColor: INK.secondary }, moveHandleSize: 0, showDetail: false },
      ] : undefined,
      tooltip: tooltip({
        trigger: "axis",
        formatter: (items: { seriesName: string; color: string; value: [number, number | null] }[]) => {
          const live = items.filter((i) => i.value[1] != null);
          if (!live.length) return "";
          const t = live[0]!.value[0];
          const extra = range.get(t);
          const minmax = extra?.min != null && extra.max != null && extra.min !== extra.max ? `<div class="tip-note">mínimo ${int(extra.min)}, máximo ${int(extra.max)}</div>` : "";
          const count = live.some((i) => i.seriesName !== "Nossa coleta") ? readings.get(t) : undefined;
          const few = count != null && count < 12 ? `<div class="tip-note">média de só ${count} ${count === 1 ? "leitura" : "leituras"} no dia</div>` : "";
          return label(t / 1000, daily || live.every((i) => i.seriesName !== "Nossa coleta")) + live.map((i) => tipRow(i.color, int(i.value[1]), i.seriesName)).join("") + minmax + few;
        },
      }),
      series: [
        ...(imported.length ? [{ name: `${history.imported!.source} (média do dia)`, type: "line", data: imported, showSymbol: false, lineStyle: { width: 2, color: "#8d909c" }, itemStyle: { color: "#8d909c" }, z: 1 }] : []),
        { name: "Nossa coleta", type: "line", data: own, showSymbol: history.own.length < 40, symbolSize: 8, symbol: "circle", lineStyle: { width: 2, color: SERIES[0], join: "round" }, itemStyle: { color: SERIES[0], borderColor: INK.surface, borderWidth: 2 }, areaStyle: { color: SERIES[0], opacity: 0.1 }, z: 2 },
      ],
    };
  }, [history, metric]);
  return <Chart option={option} height={height} busy={busy} label={metric === "ccu" ? "Jogadores simultâneos ao longo do tempo" : "Visitas ganhas por dia"} />;
}

/** Período atual sobre o anterior, alinhados pelo dia da semana. */
export function PeriodChart({ comparison, height = 240 }: { comparison: PeriodComparison; height?: number }) {
  const option = useMemo(() => {
    const { points, days } = comparison;
    const line = (name: string, color: string, pick: (p: PeriodPoint) => number | null, z: number) => ({
      name, type: "line", z, data: points.map(pick), showSymbol: days <= 14, symbol: "circle", symbolSize: 7,
      lineStyle: { width: 2, color }, itemStyle: { color, borderColor: INK.surface, borderWidth: 2 },
    });
    return {
      grid: { ...FULL_GRID, top: 40 },
      legend: { top: 0, left: 0, itemWidth: 18, itemHeight: 3, itemStyle: { borderWidth: 0 }, textStyle: { color: INK.secondary, fontSize: 13 }, icon: "rect", data: ["Período atual", "Período anterior"] },
      xAxis: axis.category(points.map((p) => dayMonth(p.day * 86_400)), { boundaryGap: false }),
      yAxis: axis.value({ axisLabel: { color: INK.secondary, formatter: (v: number) => short(v) } }),
      tooltip: tooltip({
        trigger: "axis",
        formatter: (items: { dataIndex: number }[]) => {
          const p = points[items[0]!.dataIndex]!;
          const change = p.paired && p.previous ? `<div class="tip-note">${signed(p.current! / p.previous - 1)}</div>` : `<div class="tip-note">poucas leituras em um dos dias: fora da conta</div>`;
          return tipRow(SERIES[0]!, int(p.current), dateUtc(p.day * 86_400)) + tipRow("#8d909c", int(p.previous), dateUtc(p.previousDay * 86_400)) + change;
        },
      }),
      series: [line("Período anterior", "#8d909c", (p) => p.previous, 1), line("Período atual", SERIES[0]!, (p) => p.current, 2)],
    };
  }, [comparison]);
  return <Chart option={option} height={height} label={`Últimos ${comparison.days} dias comparados com os ${comparison.days} anteriores`} />;
}

export function CompareChart({ histories, games, indexed, height = 360, busy }: { histories: GameHistory[]; games: GameRow[]; indexed: boolean; height?: number; busy?: boolean }) {
  const option = useMemo(() => {
    const byId = new Map(games.map((g, i) => [g.id, { game: g, color: SERIES[i % SERIES.length]! }]));
    // O nome no fim da linha só entra quando as pontas ficam longe o bastante para caber.
    const ends = histories.map((h) => h.own.at(-1)?.avg ?? 0).sort((a, b) => a - b);
    const direct = !indexed && innerWidth > 720 && games.length <= 4 && ends.every((v, i) => i === 0 || v - ends[i - 1]! > ends.at(-1)! * 0.08);
    const series = histories.flatMap((h) => {
      const entry = byId.get(h.id);
      if (!entry) return [];
      const ownStart = h.own[0]?.t ?? Infinity;
      const merged = [...(h.imported?.points.filter((p) => p.t < ownStart) ?? []), ...h.own].map((p) => ({ t: p.t, v: p.avg }));
      const base = merged.find((p) => p.v > 0)?.v ?? 1;
      const data = withGaps(merged.map((p) => ({ t: p.t, v: indexed ? Math.round((p.v / base) * 1000) / 10 : Math.round(p.v) })), gapFor(h.imported ? "day" : h.resolution));
      return [{
        name: shortName(entry.game.name), type: "line", data, showSymbol: data.length < 30, symbol: "circle", symbolSize: 8, lineStyle: { width: 2, color: entry.color }, itemStyle: { color: entry.color, borderColor: INK.surface, borderWidth: 2 },
        endLabel: { show: direct, formatter: () => shortName(entry.game.name, 16), color: INK.secondary, fontSize: 12, distance: 6 },
      }];
    });
    return {
      grid: { ...FULL_GRID, top: 40, right: direct ? 118 : 16 },
      legend: { top: 0, left: 0, itemWidth: 18, itemHeight: 3, itemStyle: { borderWidth: 0 }, icon: "rect", textStyle: { color: INK.secondary, fontSize: 13 } },
      xAxis: axis.time(), yAxis: axis.value({ axisLabel: { color: INK.secondary, formatter: (v: number) => short(v) } }),
      tooltip: tooltip({
        trigger: "axis",
        formatter: (items: { seriesName: string; color: string; value: [number, number | null] }[]) => {
          const live = items.filter((i) => i.value[1] != null).sort((a, b) => b.value[1]! - a.value[1]!);
          return live.length ? dateTime(live[0]!.value[0] / 1000) + live.map((i) => tipRow(i.color, indexed ? `${int(i.value[1])}` : int(i.value[1]), esc(i.seriesName))).join("") : "";
        },
      }),
      series,
    };
  }, [histories, games, indexed]);
  return <Chart option={option} height={height} busy={busy} label="Comparação de jogadores simultâneos" />;
}

/** Idade contra público: os emergentes acesos sobre o resto do mercado em cinza. */
export function AgeScatter({ rows, highlight, onPick, height = 380 }: { rows: GameRow[]; highlight: ReadonlySet<number>; onPick: (id: number) => void; height?: number }) {
  const option = useMemo(() => {
    const point = (r: GameRow) => ({ value: [Math.max(r.ageDays, 1), Math.max(r.ccu ?? 1, 1)], id: r.id, name: gameLabel(r) });
    const live = rows.filter((r) => (r.ccu ?? 0) >= 5);
    const rest = live.filter((r) => !highlight.has(r.id)).sort((a, b) => (b.ccu ?? 0) - (a.ccu ?? 0)).slice(0, 1600);
    return {
      grid: { ...FULL_GRID, top: 40, bottom: 28 },
      legend: { top: 0, left: 0, itemWidth: 10, itemHeight: 10, icon: "circle", textStyle: { color: INK.secondary, fontSize: 13 } },
      xAxis: axis.log({ name: "Idade do jogo", nameLocation: "middle", nameGap: 30, min: 1, splitLine: { show: false }, axisLine: { show: true, lineStyle: { color: INK.axis } }, axisLabel: { color: INK.secondary, formatter: (v: number) => (v < 31 ? `${v} d` : v < 365 ? `${Math.round(v / 30.4)} meses` : `${Math.round(v / 365)} anos`) } }),
      yAxis: axis.log({ min: 5, axisLabel: { color: INK.secondary, formatter: (v: number) => short(v) } }),
      tooltip: tooltip({ trigger: "item", formatter: (p: { data: { name: string; value: [number, number] } }) => `<b>${esc(p.data.name)}</b><div class="tip-note">${int(p.data.value[1])} jogando, ${int(p.data.value[0])} dias de vida</div>` }),
      series: [
        { name: "Mercado", type: "scatter", data: rest.map(point), symbolSize: 6, itemStyle: { color: "#6d707c", opacity: 0.45 }, emphasis: { scale: 2 }, large: false },
        { name: "Emergentes", type: "scatter", data: live.filter((r) => highlight.has(r.id)).map(point), symbolSize: 11, itemStyle: { color: SERIES[0], borderColor: INK.surface, borderWidth: 2 }, emphasis: { scale: 1.5 }, z: 3 },
      ],
    };
  }, [rows, highlight]);
  return <Chart option={option} height={height} label="Idade e público de cada jogo" onClick={(p) => onPick((p.data as { id: number }).id)} />;
}

const gameLabel = (r: GameRow) => shortName(r.name, 40);

/** Por hora, a área parte do zero. Por dia, o eixo se ajusta à variação e a área some para não exagerar. */
export function TimeArea({ points, height = 240, daily, name, share }: { points: { t: number; ccu: number }[]; height?: number; daily?: boolean; name: string; share?: boolean }) {
  const option = useMemo(() => ({
    grid: FULL_GRID, xAxis: axis.time(), yAxis: axis.value({ scale: daily ?? false, axisLabel: { color: INK.secondary, formatter: (v: number) => (share ? pct(v, 1) : short(v)) } }),
    tooltip: tooltip({ trigger: "axis", formatter: (p: { value: [number, number] }[]) => (p[0]?.value[1] == null ? "" : `${daily ? dateUtc(p[0].value[0] / 1000) : dateTime(p[0].value[0] / 1000)}${tipRow(SERIES[0]!, share ? pct(p[0].value[1], 2) : int(p[0].value[1]), name)}`) }),
    series: [{ type: "line", data: withGaps(points.map((p) => ({ t: p.t, v: p.ccu })), daily ? 2.5 * 86_400 : 5 * 3600), showSymbol: points.length < 30, symbol: "circle", symbolSize: 8, lineStyle: { width: 2, color: SERIES[0], join: "round" }, itemStyle: { color: SERIES[0], borderColor: INK.surface, borderWidth: 2 }, areaStyle: daily ? undefined : { color: SERIES[0], opacity: 0.1 } }],
  }), [points, daily, name, share]);
  return <Chart option={option} height={height} label={name} />;
}
