import { BarChart, HeatmapChart, LineChart, PieChart, ScatterChart } from "echarts/charts";
import { DataZoomComponent, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent, VisualMapComponent } from "echarts/components";
import * as echarts from "echarts/core";
import type { EChartsCoreOption } from "echarts/core";
import ptBR from "echarts/i18n/langPT-br-obj.js";
import { CanvasRenderer } from "echarts/renderers";
import { useContext, useEffect, useRef, useState } from "react";
import { ChartHost } from "../components/chart-tools.tsx";

echarts.use([BarChart, LineChart, ScatterChart, HeatmapChart, PieChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent, VisualMapComponent, CanvasRenderer]);
// Meses em minúscula, como se escreve em português.
echarts.registerLocale("PT", { ...ptBR, time: { ...ptBR.time, monthAbbr: ptBR.time.monthAbbr.map((m: string) => m.toLowerCase()) } });

export const SERIES = ["#4a7dff", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
export const INK = { primary: "#e6e7eb", secondary: "#a5a8b3", muted: "#7f828e", grid: "#282a32", axis: "#41444f", surface: "#191a1f", raised: "#23242b", dim: "#5b5e6a" };
/** Do claro ao escuro, para partes que têm ordem (idade, tamanho, hora). */
const RAMP = ["#d0dcff", "#a6bdff", "#7e9dff", "#5a7ef5", "#4163cf", "#324ea3"];
export const ramp = (i: number, n: number) => RAMP[n <= 1 ? 2 : Math.round((i / (n - 1)) * (RAMP.length - 1))]!;
/** Série de fundo ou de comparação. */
export const GRAY = "#8d909c";
/** Legenda de linhas e barras: um traço da cor da série. */
export const LEGEND = { top: 0, left: 0, itemWidth: 18, itemHeight: 3, itemStyle: { borderWidth: 0 }, icon: "rect", textStyle: { color: INK.secondary, fontSize: 13 } };
const FONT = '"Source Sans 3 Variable", system-ui, -apple-system, "Segoe UI", sans-serif';

const axisBase = {
  axisLine: { show: false, lineStyle: { color: INK.axis } },
  axisTick: { show: false },
  axisLabel: { color: INK.secondary, fontSize: 12, fontFamily: FONT, hideOverlap: true },
  nameTextStyle: { color: INK.secondary, fontSize: 12, fontFamily: FONT },
  splitLine: { show: true, lineStyle: { color: INK.grid, width: 1 } },
};

export const axis = {
  value: (extra: object = {}) => ({ type: "value", ...axisBase, ...extra }),
  time: (extra: object = {}) => ({ type: "time", ...axisBase, splitLine: { show: false }, axisLine: { show: true, lineStyle: { color: INK.axis } }, ...extra }),
  category: (data: string[], extra: object = {}) => ({ type: "category", data, ...axisBase, splitLine: { show: false }, axisLine: { show: true, lineStyle: { color: INK.axis } }, ...extra }),
  log: (extra: object = {}) => ({ type: "log", ...axisBase, ...extra }),
};

export const tooltip = (extra: object = {}) => ({
  backgroundColor: INK.raised, borderColor: "#41444f", borderWidth: 1, padding: [9, 12], confine: true, transitionDuration: 0,
  textStyle: { color: INK.primary, fontSize: 13, fontFamily: FONT },
  extraCssText: "box-shadow:0 8px 24px rgba(0,0,0,.45);border-radius:4px;max-width:320px;white-space:normal;",
  axisPointer: { type: "line", lineStyle: { color: INK.secondary, width: 1, type: "solid" }, label: { show: false } },
  ...extra,
});

/** Linha de dica: valor em destaque, nome da série depois, traço da cor da série. */
export const tipRow = (color: string | null, value: string, label: string) =>
  `<div class="tip-row">${color ? `<i style="background:${color}"></i>` : ""}<b>${value}</b><span>${label}</span></div>`;

interface ChartProps {
  /** Como função, recebe a largura disponível, para mudar a disposição e não só o tamanho. */
  option: EChartsCoreOption | ((width: number) => EChartsCoreOption);
  height: number | ((width: number) => number);
  label: string;
  onClick?: (params: { data: unknown; dataIndex: number; seriesIndex?: number; name: string }) => void;
  busy?: boolean;
}

export function Chart({ option, height, label, onClick, busy }: ChartProps) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const click = useRef(onClick);
  const register = useContext(ChartHost);
  const [width, setWidth] = useState(0);
  click.current = onClick;

  useEffect(() => {
    const instance = echarts.init(host.current!, null, { renderer: "canvas", locale: "PT" });
    chart.current = instance;
    instance.on("click", (params) => click.current?.(params as never));
    // De 20 em 20 pixels: arrastar a janela não redesenha tudo a cada quadro.
    const measure = () => setWidth(Math.floor(host.current!.clientWidth / 20) * 20);
    measure();
    const observer = new ResizeObserver(() => {
      instance.resize();
      measure();
    });
    observer.observe(host.current!);
    register?.({ image: () => instance.getDataURL({ pixelRatio: 2, excludeComponents: ["dataZoom"], backgroundColor: INK.surface }) });
    return () => {
      register?.(null);
      observer.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, [register]);

  const fluid = typeof option === "function";
  const room = fluid ? width : 1;
  useEffect(() => {
    if (!room) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    chart.current?.setOption({ animation: !still, animationDuration: 350, animationDurationUpdate: 250, textStyle: { fontFamily: FONT }, ...(fluid ? option(room) : option) }, { notMerge: true });
  }, [option, fluid, room]);

  return <div ref={host} className="chart" role="img" aria-label={label} style={{ height: typeof height === "function" ? height(width || 600) : height, opacity: busy ? 0.5 : 1, cursor: onClick ? "pointer" : undefined }} />;
}
