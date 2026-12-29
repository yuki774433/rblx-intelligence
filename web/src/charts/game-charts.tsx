import { useMemo } from "react";
import { byDay } from "../../../shared/periods.ts";
import type { PeriodComparison, PeriodPoint } from "../../../shared/periods.ts";
import { commonMeans, dailyVisits, dayParts, weekdays } from "../../../shared/shares.ts";
import type { Part } from "../../../shared/shares.ts";
import { mean, sum } from "../../../shared/stats.ts";
import type { GameHistory, GameRow } from "../../../shared/types.ts";
import type { Views } from "../components/chart-tools.tsx";
import { BarList, Empty, shortName } from "../components/ui.tsx";
import { dateTime, dateUtc, dayMonth, esc, int, pct, short, signed } from "../lib/format.ts";
import { axis, Chart, GRAY, INK, LEGEND, SERIES, tipRow, tooltip } from "./chart.tsx";
import { categoryViews, Pie, TimeBars } from "./kinds.tsx";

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

const DAY = 86_400;
const localHour = (t: number) => new Date(t * 1000).getHours();
const HOUR_NOTE = "Cada fatia é a parte do público de um dia típico em cada período, no seu horário.";
const WEEK_NOTE = "Cada fatia é a parte de um dia numa semana típica. Cada dia é medido contra a média dos 7 dias em volta, para crescimento não parecer ritmo.";
const againstWeek = (ratio: number) => `${signed(ratio - 1)} contra a média da semana`;
const weekColors = (parts: Part[]) => parts.map((p, i) => ({ ...p, color: SERIES[i]! }));

/** Pizza de uma linha do tempo de público: períodos do dia quando a leitura é por hora, dias da semana quando é por dia. */
function RhythmPie({ points, daily, name, format }: { points: { t: number; v: number }[]; daily: boolean; name: string; format?: (v: number) => string }) {
  const parts = useMemo(() => (daily ? weekdays(points) : dayParts(points, localHour)), [points, daily]);
  if (!parts) return <Empty title="Falta leitura para a pizza">{daily ? "São precisos 13 dias seguidos com leituras suficientes." : "São precisas leituras nas 24 horas do dia."}</Empty>;
  return <Pie parts={daily ? weekColors(parts) : parts} ordered format={daily || !format ? againstWeek : format} label={name} />;
}

const gapFor = (resolution: GameHistory["resolution"]) => (resolution === "day" ? 2.5 * 86_400 : 5 * 3600);

const ZOOM = [
  { type: "inside", zoomOnMouseWheel: "ctrl" },
  { type: "slider", height: 20, bottom: 4, borderColor: "transparent", backgroundColor: "#202127", fillerColor: "rgba(74,125,255,.18)", dataBackground: { lineStyle: { opacity: 0 }, areaStyle: { color: "#34363f" } }, selectedDataBackground: { lineStyle: { opacity: 0 }, areaStyle: { color: "#435a94" } }, handleStyle: { color: INK.secondary, borderColor: INK.secondary }, moveHandleSize: 0, showDetail: false },
];

/** Histórico de um jogo. O número de visitas é um ganho por dia; o de jogadores, uma média por hora ou dia. */
export function historyViews(history: GameHistory, metric: "ccu" | "visits", busy: boolean): Views {
  if (metric === "visits") {
    const points = dailyVisits(history, Date.now() / 1000);
    const ownFrom = history.own[0]?.t ?? Infinity;
    const note = history.imported && points.some((p) => p.t < ownFrom) ? `Contador de visitas do Roblox, lido pelo ${history.imported.source} ${ownFrom < Infinity ? `antes de ${dateUtc(ownFrom)}` : "em todos os dias"}.` : null;
    const name = "visitas no dia";
    const short1 = points.length < 2 ? () => <Empty title="Faltam dias completos">O ganho de visitas precisa de dois dias seguidos de leitura.</Empty> : null;
    return {
      id: "historico-visitas", first: "barras",
      options: [
        { kind: "linhas", note, draw: short1 ?? (() => <TimeArea points={points.map((p) => ({ t: p.t, ccu: p.v }))} daily name={name} height={300} />) },
        { kind: "barras", note, draw: short1 ?? (() => <TimeBars points={points} daily format={short} name={name} height={300} />) },
        { kind: "pizza", note: WEEK_NOTE, draw: () => <RhythmPie points={points} daily name="Visitas por dia da semana" /> },
      ],
    };
  }
  const daily = history.resolution === "day";
  // Dias com poucas leituras oscilam com a hora em que foram lidos e enganariam a média da semana.
  const rhythm = () => (daily ? [...byDay(history)].filter(([, d]) => d.reliable).map(([day, d]) => ({ t: day * DAY, v: d.avg })) : history.own.map((p) => ({ t: p.t, v: p.avg })));
  return {
    id: "historico-jogadores", first: "linhas",
    options: [
      { kind: "linhas", draw: () => <HistoryChart history={history} busy={busy} /> },
      { kind: "barras", note: daily || !barSlots(history).daily ? null : "Uma barra por dia, pela média das leituras do dia.", draw: () => <HistoryBars history={history} busy={busy} /> },
      { kind: "pizza", note: daily ? WEEK_NOTE : HOUR_NOTE, draw: () => <RhythmPie points={rhythm()} daily={daily} format={(v) => `média de ${int(v)} jogadores`} name="Ritmo do público" /> },
    ],
  };
}

/** Barras precisam de uma largura de tempo só: por dia quando há dias importados antes da nossa coleta, por hora no resto. */
function barSlots(history: GameHistory): { daily: boolean; own: { t: number; v: number }[]; earlier: { t: number; v: number }[] } {
  const ours = new Set(history.own.map((p) => Math.floor(p.t / DAY)));
  const earlier = (history.imported?.points ?? []).filter((p) => !ours.has(Math.floor(p.t / DAY))).map((p) => ({ t: p.t, v: p.avg }));
  const daily = history.resolution === "day" || earlier.length >= 3;
  const size = daily ? DAY : 3600;
  const slots = new Map<number, number[]>();
  for (const p of history.own) slots.set(Math.floor(p.t / size), [...(slots.get(Math.floor(p.t / size)) ?? []), p.avg]);
  return { daily, own: [...slots].map(([k, list]) => ({ t: k * size, v: mean(list) })), earlier: daily ? earlier : [] };
}

function HistoryBars({ history, height = 300, busy }: { history: GameHistory; height?: number; busy?: boolean }) {
  const option = useMemo(() => {
    const { daily, own, earlier } = barSlots(history);
    const series = [{ name: `${history.imported?.source ?? ""} (média do dia)`, color: GRAY, points: earlier }, { name: "Nossa coleta", color: SERIES[0]!, points: own }].filter((s) => s.points.length > 0);
    const count = own.length + earlier.length;
    return {
      grid: { ...FULL_GRID, top: series.length > 1 ? 40 : 16, bottom: count > 60 ? 44 : 8 }, legend: series.length > 1 ? LEGEND : undefined, dataZoom: count > 60 ? ZOOM : undefined,
      xAxis: axis.time(), yAxis: axis.value({ axisLabel: { color: INK.secondary, formatter: (v: number) => short(v) } }),
      tooltip: tooltip({
        trigger: "axis",
        formatter: (items: { seriesName: string; color: string; value: [number, number] }[]) => (items.length ? (daily ? dateUtc : dateTime)(items[0]!.value[0] / 1000) + items.map((i) => tipRow(i.color, int(i.value[1]), i.seriesName)).join("") : ""),
      }),
      // As duas séries nunca dividem o mesmo horário, então ocupam o mesmo lugar em vez de ficarem lado a lado.
      series: series.map((s) => ({ name: s.name, type: "bar", data: s.points.map((p) => [p.t * 1000, Math.round(p.v)]), itemStyle: { color: s.color, borderRadius: count > 80 ? 0 : [3, 3, 0, 0] }, barGap: "-100%", barMaxWidth: 24, barMinWidth: 1 })),
    };
  }, [history]);
  return <Chart option={option} height={height} busy={busy} label="Jogadores simultâneos em barras" />;
}

function HistoryChart({ history, height = 300, busy }: { history: GameHistory; height?: number; busy?: boolean }) {
  const option = useMemo(() => {
    const daily = history.resolution === "day";
    const label = (t: number, isDay: boolean) => (isDay ? dateUtc(t) : dateTime(t));
    const own = withGaps(history.own.map((p) => ({ t: p.t, v: p.avg })), gapFor(history.resolution));
    const imported = history.imported ? withGaps(history.imported.points.map((p) => ({ t: p.t, v: Math.round(p.avg) })), gapFor("day")) : [];
    const range = new Map(history.own.map((p) => [p.t * 1000, p]));
    const readings = new Map((history.imported?.points ?? []).map((p) => [p.t * 1000, p.readings]));
    const both = own.length > 0 && imported.length > 0;
    return {
      grid: { ...FULL_GRID, top: both ? 40 : 16, bottom: history.own.length + imported.length > 60 ? 44 : 8 },
      legend: both ? LEGEND : undefined,
      xAxis: axis.time(), yAxis: axis.value({ axisLabel: { color: INK.secondary, formatter: (v: number) => short(v) } }),
      dataZoom: own.length + imported.length > 60 ? ZOOM : undefined,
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
        ...(imported.length ? [{ name: `${history.imported!.source} (média do dia)`, type: "line", data: imported, showSymbol: false, lineStyle: { width: 2, color: GRAY }, itemStyle: { color: GRAY }, z: 1 }] : []),
        { name: "Nossa coleta", type: "line", data: own, showSymbol: history.own.length < 40, symbolSize: 8, symbol: "circle", lineStyle: { width: 2, color: SERIES[0], join: "round" }, itemStyle: { color: SERIES[0], borderColor: INK.surface, borderWidth: 2 }, areaStyle: { color: SERIES[0], opacity: 0.1 }, z: 2 },
      ],
    };
  }, [history]);
  return <Chart option={option} height={height} busy={busy} label="Jogadores simultâneos ao longo do tempo" />;
}

/** Período atual sobre o anterior, alinhados pelo dia da semana. */
export function periodViews(comparison: PeriodComparison): Views {
  const { avg, days, paired } = comparison;
  const part = (label: string, value: number, color: string) => ({ label, value, color });
  return {
    id: "periodos", first: "linhas",
    options: [
      { kind: "linhas", draw: () => <PeriodChart comparison={comparison} /> },
      { kind: "barras", draw: () => <PeriodChart comparison={comparison} bars /> },
      {
        kind: "pizza", note: avg && `Média de jogadores dos dois períodos lado a lado, só com os ${paired} de ${days} dias comparáveis. Metade para cada um quer dizer que nada mudou.`,
        draw: () => (avg ? <Pie ordered parts={[part("Período atual", avg.current, SERIES[0]!), part("Período anterior", avg.previous, GRAY)]} format={(v) => `média de ${int(v)} jogadores`} label="Período atual e anterior" />
          : <Empty title="Poucos dias comparáveis">São precisas leituras suficientes em metade dos dias dos dois períodos.</Empty>),
      },
    ],
  };
}

function PeriodChart({ comparison, height = 240, bars }: { comparison: PeriodComparison; height?: number; bars?: boolean }) {
  const option = useMemo(() => {
    const { points, days } = comparison;
    const line = (name: string, color: string, pick: (p: PeriodPoint) => number | null, z: number) => ({
      name, z, data: points.map(pick),
      ...(bars ? { type: "bar", barMaxWidth: 16, barGap: "10%", itemStyle: { color, borderRadius: [2, 2, 0, 0] } }
        : { type: "line", showSymbol: days <= 14, symbol: "circle", symbolSize: 7, lineStyle: { width: 2, color }, itemStyle: { color, borderColor: INK.surface, borderWidth: 2 } }),
    });
    return {
      grid: { ...FULL_GRID, top: 40 },
      legend: { ...LEGEND, data: ["Período atual", "Período anterior"] },
      xAxis: axis.category(points.map((p) => dayMonth(p.day * 86_400)), { boundaryGap: bars === true }),
      yAxis: axis.value({ axisLabel: { color: INK.secondary, formatter: (v: number) => short(v) } }),
      tooltip: tooltip({
        trigger: "axis",
        formatter: (items: { dataIndex: number }[]) => {
          const p = points[items[0]!.dataIndex]!;
          const change = p.paired && p.previous ? `<div class="tip-note">${signed(p.current! / p.previous - 1)}</div>` : `<div class="tip-note">poucas leituras em um dos dias: fora da conta</div>`;
          return tipRow(SERIES[0]!, int(p.current), dateUtc(p.day * 86_400)) + tipRow(GRAY, int(p.previous), dateUtc(p.previousDay * 86_400)) + change;
        },
      }),
      series: [line("Período anterior", GRAY, (p) => p.previous, 1), line("Período atual", SERIES[0]!, (p) => p.current, 2)],
    };
  }, [comparison, bars]);
  return <Chart option={option} height={height} label={`Últimos ${comparison.days} dias comparados com os ${comparison.days} anteriores`} />;
}

/** O histórico importado só até onde a coleta própria começa. */
const joined = (h: GameHistory) => {
  const start = h.own[0]?.t ?? Infinity;
  return [...(h.imported?.points.filter((p) => p.t < start) ?? []), ...h.own].map((p) => ({ t: p.t, v: p.avg }));
};
const baseOf = (points: { v: number }[]) => points.find((p) => p.v > 0)?.v ?? 1;

export function compareViews(histories: GameHistory[], games: GameRow[], indexed: boolean, busy: boolean): Views {
  const list = games.flatMap((game, i) => {
    const h = histories.find((x) => x.id === game.id);
    return h ? [{ game, points: joined(h), color: SERIES[i % SERIES.length]! }] : [];
  });
  const daily = histories.some((h) => h.imported || h.resolution === "day");
  const common = commonMeans(list.map((x) => x.points), daily ? DAY : 3600);
  const lacking = <Empty title="Sem horário em comum">Os jogos escolhidos não têm leituras nos mesmos horários deste período.</Empty>;
  const when = common && (daily ? `${dateUtc(common.from)} e ${dateUtc(common.to - DAY)}` : `${dateTime(common.from)} e ${dateTime(common.to)}`);
  const row = (value: (i: number) => number) => list.map((x, i) => ({ key: String(x.game.id), label: shortName(x.game.name), value: value(i), color: x.color }));
  return {
    id: "comparar", first: "linhas",
    options: [
      { kind: "linhas", draw: () => <CompareChart histories={histories} games={games} indexed={indexed} busy={busy} /> },
      indexed
        ? { kind: "barras", note: "Onde cada jogo está agora, contando que começou o período em 100.", draw: () => <BarList format={(v) => int(v)} rows={row((i) => ((list[i]!.points.at(-1)?.v ?? 0) / baseOf(list[i]!.points)) * 100)} /> }
        : { kind: "barras", note: common && `Média de jogadores entre ${when}, só nos ${daily ? "dias" : "horários"} em que todos foram lidos.`, draw: () => (common ? <BarList format={(v) => short(v)} rows={row((i) => common.means[i]!)} /> : lacking) },
      {
        kind: "pizza", note: common && `Como o público somado destes jogos se divide entre eles, pela média entre ${when}.${indexed ? " Usa jogadores, porque índices não se somam." : ""}`,
        draw: () => (common ? <Pie ordered parts={row((i) => common.means[i]!)} format={(v) => `média de ${int(v)} jogadores`} label="Público dividido entre os jogos" /> : lacking),
      },
    ],
  };
}

function CompareChart({ histories, games, indexed, height = 360, busy }: { histories: GameHistory[]; games: GameRow[]; indexed: boolean; height?: number; busy?: boolean }) {
  const option = useMemo(() => {
    const byId = new Map(games.map((g, i) => [g.id, { game: g, color: SERIES[i % SERIES.length]! }]));
    // O nome no fim da linha só entra quando as pontas ficam longe o bastante para caber.
    const ends = histories.map((h) => h.own.at(-1)?.avg ?? 0).sort((a, b) => a - b);
    const direct = !indexed && innerWidth > 720 && games.length <= 4 && ends.every((v, i) => i === 0 || v - ends[i - 1]! > ends.at(-1)! * 0.08);
    const series = histories.flatMap((h) => {
      const entry = byId.get(h.id);
      if (!entry) return [];
      const merged = joined(h);
      const base = baseOf(merged);
      const data = withGaps(merged.map((p) => ({ t: p.t, v: indexed ? Math.round((p.v / base) * 1000) / 10 : Math.round(p.v) })), gapFor(h.imported ? "day" : h.resolution));
      return [{
        name: shortName(entry.game.name), type: "line", data, showSymbol: data.length < 30, symbol: "circle", symbolSize: 8, lineStyle: { width: 2, color: entry.color }, itemStyle: { color: entry.color, borderColor: INK.surface, borderWidth: 2 },
        endLabel: { show: direct, formatter: () => shortName(entry.game.name, 16), color: INK.secondary, fontSize: 12, distance: 6 },
      }];
    });
    return {
      grid: { ...FULL_GRID, top: innerWidth < 720 && games.length > 3 ? 62 : 40, right: direct ? 118 : 16 },
      legend: LEGEND,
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

const AGES: [string, number][] = [["Até 30 dias", 30], ["1 a 3 meses", 91], ["3 a 6 meses", 182], ["6 meses a 1 ano", 365], ["1 a 3 anos", 1096], ["Mais de 3 anos", Infinity]];

export function ageViews(rows: GameRow[], highlight: ReadonlySet<number>, onPick: (id: number) => void): Views {
  const live = rows.filter((r) => (r.ccu ?? 0) >= 5);
  const groups = AGES.map(([label, to], i) => ({ label, list: live.filter((r) => r.ageDays <= to && r.ageDays > (AGES[i - 1]?.[1] ?? -1)) }));
  return categoryViews({
    id: "idade-publico", label: "Jogos por idade", format: (v) => int(v), note: "Quantos jogos com 5 ou mais jogadores existem em cada idade.",
    pie: { note: "Cada fatia é a parte dos jogos com 5 ou mais jogadores que tem essa idade.", ordered: true, format: (v) => `${int(v)} jogos` },
    rows: groups.map((g) => ({ key: g.label, label: g.label, value: g.list.length, note: `${short(sum(g.list.map((r) => r.ccu ?? 0)))} jogando` })),
    own: { kind: "pontos", note: "Cada ponto é um jogo. Clique para abrir.", draw: () => <AgeScatter rows={rows} highlight={highlight} onPick={onPick} /> },
  });
}

/** Idade contra público: os emergentes acesos sobre o resto do mercado em cinza. */
function AgeScatter({ rows, highlight, onPick, height = 380 }: { rows: GameRow[]; highlight: ReadonlySet<number>; onPick: (id: number) => void; height?: number }) {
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

interface TimeViewOptions {
  id: string;
  points: { t: number; ccu: number }[];
  daily: boolean;
  name: string;
  height?: number;
  /** Os valores são fatias do mercado, não jogadores. */
  share?: boolean;
}
export function timeViews({ id, points, daily, name, height = 240, share }: TimeViewOptions): Views {
  const list = points.map((p) => ({ t: p.t, v: p.ccu }));
  const week = mean(list.slice(-7).map((p) => p.v));
  return {
    id, first: "linhas",
    options: [
      { kind: "linhas", draw: () => <TimeArea points={points} daily={daily} share={share} name={name} height={height} /> },
      { kind: "barras", draw: () => <TimeBars points={list} daily={daily} format={(v) => (share ? pct(v, 1) : short(v))} name={name} height={height} /> },
      share
        ? { kind: "pizza", note: "Fatia média dos últimos 7 dias medidos, contra todo o resto do mercado.", draw: () => <Pie ordered parts={[{ label: name, value: week, color: SERIES[0]! }, { label: "Resto do mercado", value: 1 - week, color: INK.dim }]} format={(v) => `${pct(v, 2)} do público`} label="Fatia do mercado" /> }
        : { kind: "pizza", note: daily ? WEEK_NOTE : HOUR_NOTE, draw: () => <RhythmPie points={list} daily={daily} format={(v) => `média de ${short(v)} jogadores`} name="Ritmo do mercado" /> },
    ],
  };
}

/** Por hora, a área parte do zero. Por dia, o eixo se ajusta à variação e a área some para não exagerar. */
function TimeArea({ points, height = 240, daily, name, share }: { points: { t: number; ccu: number }[]; height?: number; daily?: boolean; name: string; share?: boolean }) {
  const option = useMemo(() => ({
    grid: FULL_GRID, xAxis: axis.time(), yAxis: axis.value({ scale: daily ?? false, axisLabel: { color: INK.secondary, formatter: (v: number) => (share ? pct(v, 1) : short(v)) } }),
    tooltip: tooltip({ trigger: "axis", formatter: (p: { value: [number, number] }[]) => (p[0]?.value[1] == null ? "" : `${daily ? dateUtc(p[0].value[0] / 1000) : dateTime(p[0].value[0] / 1000)}${tipRow(SERIES[0]!, share ? pct(p[0].value[1], 2) : int(p[0].value[1]), name)}`) }),
    series: [{ type: "line", data: withGaps(points.map((p) => ({ t: p.t, v: p.ccu })), daily ? 2.5 * 86_400 : 5 * 3600), showSymbol: points.length < 30, symbol: "circle", symbolSize: 8, lineStyle: { width: 2, color: SERIES[0], join: "round" }, itemStyle: { color: SERIES[0], borderColor: INK.surface, borderWidth: 2 }, areaStyle: daily ? undefined : { color: SERIES[0], opacity: 0.1 } }],
  }), [points, daily, name, share]);
  return <Chart option={option} height={height} label={name} />;
}
