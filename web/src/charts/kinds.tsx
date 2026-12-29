import { useMemo } from "react";
import { foldParts } from "../../../shared/shares.ts";
import { sum } from "../../../shared/stats.ts";
import type { Kind, View, Views } from "../components/chart-tools.tsx";
import { BarList, Empty } from "../components/ui.tsx";
import type { BarRow } from "../components/ui.tsx";
import { clip, dateTime, dateUtc, esc, pct } from "../lib/format.ts";
import { axis, Chart, INK, LEGEND, ramp, SERIES, tipRow, tooltip } from "./chart.tsx";

/** Fatias escuras pedem texto branco; o resto, preto. */
const DEEP = new Set<string>([ramp(4, 6), ramp(5, 6), INK.dim]);
const follow = (href: string | undefined) => {
  if (href) location.hash = href;
};

export interface Slice {
  label: string;
  value: number;
  href?: string;
  color?: string;
  tip?: string;
}

const share = (v: number) => (v < 0.001 ? "< 0,1%" : pct(v, 1));

/** Partes de um todo. Passou de oito, as menores viram "Outros", em cinza. */
export function Pie({ parts, format, label, ordered }: { parts: Slice[]; format: (v: number) => string; label: string; ordered?: boolean }) {
  const slices = useMemo(() => {
    const total = sum(parts.map((p) => p.value));
    if (ordered) return parts.map((p, i) => ({ ...p, share: p.value / total, color: p.color ?? ramp(i, parts.length) })).filter((p) => p.value > 0);
    const { shown, rest } = foldParts(parts, SERIES.length);
    const list: (Slice & { share: number; color: string })[] = shown.map((p, i) => ({ ...p, share: p.value / total, color: p.color ?? SERIES[i]! }));
    if (rest.length === 1) list.push({ ...rest[0]!, share: rest[0]!.value / total, color: INK.dim });
    else if (rest.length) list.push({ label: `Outros (${rest.length})`, value: sum(rest.map((p) => p.value)), share: sum(rest.map((p) => p.value)) / total, color: INK.dim });
    return list;
  }, [parts, ordered]);
  const option = useMemo(() => (width: number) => {
    const wide = width >= 440;
    const longest = Math.max(...slices.map((s) => s.label.length)) * 7 + 8;
    const name = wide ? Math.min(longest, width * 0.46, 290) : width - 96;
    const radius = wide ? Math.min(140, (width - name - 110) / 2) : Math.min(120, width / 2 - 20);
    const left = wide ? Math.max(4, (width - radius * 2 - name - 110) / 2) : 0;
    return {
      legend: {
        orient: "vertical", selectedMode: false, icon: "rect", itemWidth: 11, itemHeight: 11, itemGap: 8, data: slices.map((_, i) => String(i)),
        ...(wide ? { left: left + radius * 2 + 28, top: "middle" } : { left: 0, top: radius * 2 + 24 }),
        formatter: (i: string) => `{n|${clip(slices[Number(i)]!.label, Math.floor(name / 6.9))}}{v|${share(slices[Number(i)]!.share)}}`,
        textStyle: { rich: { n: { width: name, color: INK.primary, fontSize: 13.5, lineHeight: 17 }, v: { width: 50, align: "right", color: INK.secondary, fontSize: 13.5, lineHeight: 17 } } },
      },
      tooltip: tooltip({
        trigger: "item",
        formatter: (p: { name: string }) => {
          const s = slices[Number(p.name)]!;
          return `<b>${esc(s.label)}</b>${tipRow(s.color, share(s.share), format(s.value))}${s.tip ? `<div class="tip-note">${esc(s.tip)}</div>` : ""}`;
        },
      }),
      series: [{
        type: "pie", radius, center: wide ? [left + radius, "50%"] : ["50%", radius + 6], startAngle: 90, itemStyle: { borderColor: INK.surface, borderWidth: 2 }, labelLine: { show: false }, emphasis: { scaleSize: 4 },
        data: slices.map((s, i) => ({ name: String(i), value: s.value, itemStyle: { color: s.color }, cursor: s.href ? "pointer" : "default", label: { show: s.share * radius * 3.8 >= 26, position: "inside", formatter: pct(s.share), color: DEEP.has(s.color) ? "#fff" : "#0b0b0b", fontSize: 13, fontWeight: 600 } })),
      }],
    };
  }, [slices, format, ordered]);
  if (!slices.length) return <Empty title="Nada para dividir" />;
  return (
    <Chart option={option} label={`${label}: ${slices.map((s) => `${s.label} ${share(s.share)}`).join(", ")}`} onClick={(p) => follow(slices[Number(p.name)]?.href)}
      height={(width) => (width >= 440 ? Math.max(300, slices.length * 25 + 16) : Math.min(120, width / 2 - 20) * 2 + 36 + slices.length * 25)} />
  );
}

export interface LineSet {
  name: string;
  values: (number | null)[];
  color?: string;
}

/** Linha sobre categorias: um ponto por item, na ordem em que eles vêm. */
export function CategoryLine({ names, sets, format, label, max, hrefs, notes, height = 320 }: { names: string[]; sets: LineSet[]; format: (v: number) => string; label: string; max?: number; hrefs?: (string | undefined)[]; notes?: (string | undefined)[]; height?: number }) {
  const option = useMemo(() => (width: number) => {
    // Nomes que não cabem lado a lado ficam inclinados; se nem assim cabem, entra um sim, outro não.
    const slot = (width - 60) / names.length;
    const longest = Math.max(...names.map((n) => n.length)) * 6.6 + 6;
    // Série longa de meses: escreve alguns, na horizontal.
    const dense = names.length > 24;
    const tilted = !dense && longest > slot;
    const many = sets.length > 1;
    return {
      grid: { left: 8, right: 16, top: many ? (width < 520 && sets.length > 2 ? 64 : 40) : 16, bottom: 8, containLabel: true },
      legend: many ? LEGEND : undefined,
      xAxis: axis.category(names, { boundaryGap: true, axisLabel: { color: INK.secondary, fontSize: 12, rotate: tilted ? 40 : 0, width: tilted ? 136 : undefined, overflow: "truncate", interval: Math.max(0, Math.ceil((dense ? longest : tilted ? 19 : 0) / slot) - 1) } }),
      yAxis: axis.value({ max, axisLabel: { color: INK.secondary, formatter: format } }),
      tooltip: tooltip({
        trigger: "axis",
        formatter: (items: { dataIndex: number; seriesIndex: number }[]) => {
          const i = items[0]!.dataIndex;
          const rows = sets.map((s, k) => ({ s, v: s.values[i], color: s.color ?? SERIES[k]! })).filter((r) => r.v != null);
          return `<b>${esc(names[i]!)}</b>${rows.map((r) => tipRow(many ? r.color : null, format(r.v!), many ? esc(r.s.name) : "")).join("")}${notes?.[i] ? `<div class="tip-note">${esc(notes[i])}</div>` : ""}`;
        },
      }),
      series: sets.map((s, k) => {
        const color = s.color ?? SERIES[k]!;
        return { name: s.name, type: "line", data: s.values, symbol: "circle", symbolSize: names.length > 40 ? 5 : 8, lineStyle: { width: 2, color, join: "round" }, itemStyle: { color, borderColor: INK.surface, borderWidth: names.length > 40 ? 1 : 2 } };
      }),
    };
  }, [names, sets, format, max, notes]);
  return <Chart option={option} height={height} label={label} onClick={hrefs?.some(Boolean) ? (p) => follow(hrefs[p.dataIndex]) : undefined} />;
}

/** Duas barras por linha, na mesma escala. */
export function PairBars({ rows, names, colors, format }: { rows: { key: string; label: string; a: number; b: number; note?: string; tip?: string }[]; names: [string, string]; colors: [string, string]; format: (v: number) => string }) {
  const top = Math.max(...rows.flatMap((r) => [r.a, r.b]), 1e-9);
  return (
    <>
      <p className="pair-legend">{names.map((n, i) => <span key={n}><i style={{ background: colors[i] }} />{n}</span>)}</p>
      <ul className="bars pair-bars">
        {rows.map((r) => (
          <li key={r.key} title={r.tip}><div>
            <span className="bar-label">{r.label}{r.note && <small>{r.note}</small>}</span>
            <span className="pair-tracks">{[r.a, r.b].map((v, i) => <span key={names[i]} className="bar" style={{ width: `${(v / top) * 100}%`, background: colors[i] }} />)}</span>
            <span className="pair-values"><b>{format(r.a)}</b><span>{format(r.b)}</span></span>
          </div></li>
        ))}
      </ul>
    </>
  );
}

/** Barras ao longo do tempo, sempre a partir do zero. */
export function TimeBars({ points, daily, format, name, height }: { points: { t: number; v: number }[]; daily?: boolean; format: (v: number) => string; name: string; height: number }) {
  const option = useMemo(() => ({
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true }, xAxis: axis.time(), yAxis: axis.value({ axisLabel: { color: INK.secondary, formatter: format } }),
    tooltip: tooltip({ trigger: "axis", formatter: (p: { value: [number, number] }[]) => `${(daily ? dateUtc : dateTime)(p[0]!.value[0] / 1000)}${tipRow(SERIES[0]!, format(p[0]!.value[1]), esc(name))}` }),
    series: [{ type: "bar", data: points.map((p) => [p.t * 1000, p.v]), barMaxWidth: 24, barMinWidth: 1, itemStyle: { color: SERIES[0], borderRadius: points.length > 80 ? 0 : [3, 3, 0, 0] } }],
  }), [points, daily, format, name]);
  return <Chart option={option} height={height} label={name} />;
}

interface CategoryOptions {
  id: string;
  label: string;
  rows: BarRow[];
  format: (v: number) => string;
  max?: number;
  diverging?: boolean;
  pie: { note: string; parts?: Slice[]; format?: (v: number) => string; ordered?: boolean };
  /** O que linhas e barras mostram, quando a forma própria do painel mostra outra coisa. */
  note?: string;
  /** Forma própria do painel, antes das três comuns. */
  own?: View;
  first?: Kind;
}

/** Linhas, barras e pizza para uma lista de itens com um valor cada. */
export function categoryViews({ id, label, rows, format, max, diverging, pie, note, own, first }: CategoryOptions): Views {
  return {
    id, first: first ?? own?.kind ?? "barras",
    options: [
      ...(own ? [own] : []),
      { kind: "linhas", note, draw: () => <RowsLine rows={rows} format={format} label={label} /> },
      { kind: "barras", note, draw: () => <BarList rows={rows} format={format} max={max} diverging={diverging} /> },
      { kind: "pizza", note: pie.note, draw: () => <Pie parts={pie.parts ?? rows} format={pie.format ?? format} ordered={pie.ordered} label={label} /> },
    ],
  };
}

function RowsLine({ rows, format, label }: { rows: BarRow[]; format: (v: number) => string; label: string }) {
  const { names, sets, hrefs, notes } = useMemo(() => ({ names: rows.map((r) => r.label), sets: [{ name: label, values: rows.map((r) => r.value) }], hrefs: rows.map((r) => r.href), notes: rows.map((r) => r.note) }), [rows, label]);
  return <CategoryLine names={names} sets={sets} hrefs={hrefs} notes={notes} format={format} label={label} />;
}
