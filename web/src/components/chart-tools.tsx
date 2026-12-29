import { AlignStartVertical, ChartColumn, ChartGantt, ChartLine, ChartPie, ChartScatter, Grid3x3, ImageDown, Maximize2, Minimize2, RectangleEllipsis } from "lucide-react";
import { createContext, useEffect, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { normalizeText } from "../../../shared/query.ts";
import { date } from "../lib/format.ts";
import { chartKinds } from "../lib/state.ts";

/** O que o painel precisa do gráfico que está dentro dele, sem depender da biblioteca de gráficos. */
export interface ChartHandle {
  image: () => string;
}
/** O gráfico se apresenta ao painel mais próximo quando nasce e se despede quando some. */
export const ChartHost = createContext<((chart: ChartHandle | null) => void) | null>(null);

/** Formas de desenhar o mesmo dado. As três primeiras existem em todo gráfico; as outras são a forma própria de alguns. */
const KINDS = {
  linhas: { label: "Linhas", icon: ChartLine },
  barras: { label: "Barras", icon: ChartColumn },
  pizza: { label: "Pizza", icon: ChartPie },
  pontos: { label: "Pontos", icon: ChartScatter },
  mapa: { label: "Mapa de calor", icon: Grid3x3 },
  faixas: { label: "Faixas", icon: AlignStartVertical },
  tempo: { label: "Linha do tempo", icon: ChartGantt },
  unica: { label: "Barra única", icon: RectangleEllipsis },
};
export type Kind = keyof typeof KINDS;
export interface View {
  kind: Kind;
  draw: () => ReactNode;
  /** O que esta forma mostra, quando não é o mesmo que o título do painel diz. */
  note?: string | null;
}
export interface Views {
  id: string;
  /** Na ordem dos botões. */
  options: View[];
  /** A forma usada até a pessoa escolher outra. */
  first: Kind;
}

/** A forma escolhida para um gráfico fica guardada no navegador. */
export function useView(views: Views | undefined): View | undefined {
  const chosen = chartKinds.use();
  return views && (views.options.find((o) => o.kind === chosen[views.id]) ?? views.options.find((o) => o.kind === views.first) ?? views.options[0]);
}

export function KindSwitch({ views, title, off, onPick }: { views: Views; title: string; off?: boolean; onPick?: () => void }) {
  const current = useView(views);
  return (
    <div className="tabs kinds" role="group" aria-label={`Tipo de gráfico: ${title}`}>
      {views.options.map(({ kind }) => {
        const { label, icon: Icon } = KINDS[kind];
        return (
          <button key={kind} title={label} aria-label={label} aria-pressed={!off && kind === current?.kind} onClick={() => {
            chartKinds.set((all) => ({ ...all, [views.id]: kind }));
            onPick?.();
          }}><Icon size={15} aria-hidden /></button>
        );
      })}
    </div>
  );
}

/** Gráfico com troca de tipo fora de um painel. */
export function Switchable({ views, title }: { views: Views; title: string }) {
  const view = useView(views);
  return (
    <div className="switchable">
      <KindSwitch views={views} title={title} />
      {view?.note && <p className="sub chart-note">{view.note}</p>}
      {/* O painel em volta não baixa a imagem deste gráfico com o título dele. */}
      <ChartHost value={null}>{view?.draw()}</ChartHost>
    </div>
  );
}

const fileName = (title: string, ext: string) => `${normalizeText(title).replace(/ /g, "-") || "grafico"}.${ext}`;

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function downloadTable(title: string, data: { head: string[]; rows: (string | number)[][] }): void {
  // Ponto e vírgula: é o separador que planilhas em português esperam. Aspa simples neutraliza fórmula em texto de terceiros.
  const cell = (value: string | number) => {
    const text = String(value);
    const safe = typeof value === "string" && /^[=@\t]/.test(text) ? `'${text}` : text;
    return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const body = [data.head, ...data.rows].map((row) => row.map(cell).join(";")).join("\r\n");
  download(new Blob([`\uFEFF${body}`], { type: "text/csv;charset=utf-8" }), fileName(title, "csv"));
}

/** Imagem pronta para compartilhar: título, o que o gráfico mostra, gráfico, e de onde o número veio. */
async function downloadImage(chart: ChartHandle, title: string, note: string, caption: string): Promise<void> {
  const picture = new Image();
  picture.src = chart.image();
  await picture.decode();
  const pad = 40;
  const line = 32;
  const font = getComputedStyle(document.documentElement).fontFamily;
  const canvas = document.createElement("canvas");
  const draw = canvas.getContext("2d")!;
  draw.font = `400 24px ${font}`;
  const lines: string[] = [];
  for (const word of caption.split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1);
    if (last && draw.measureText(`${last} ${word}`).width <= picture.width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  const top = 96 + lines.length * line;
  // Mudar o tamanho limpa o canvas: as cores e fontes vêm depois.
  canvas.width = picture.width + pad * 2;
  canvas.height = picture.height + top + 76;
  draw.fillStyle = "#191a1f";
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.fillStyle = "#e6e7eb";
  draw.font = `600 34px ${font}`;
  draw.fillText(title, pad, 60, picture.width);
  draw.drawImage(picture, pad, top);
  draw.fillStyle = "#a5a8b3";
  draw.font = `400 24px ${font}`;
  lines.forEach((text, i) => draw.fillText(text, pad, 100 + i * line));
  draw.fillText(`${note}RBLX Intelligence, ${date(Date.now() / 1000)}`, pad, canvas.height - 26, picture.width);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (blob) download(blob, fileName(title, "png"));
}

export function ChartTools({ chart, title, note, caption, target }: { chart: ChartHandle; title: string; note: string; caption: string; target: RefObject<HTMLElement | null> }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement != null && document.fullscreenElement === target.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [target]);
  const Size = full ? Minimize2 : Maximize2;
  return (
    <>
      <button className="square" title="Baixar imagem" aria-label={`Baixar imagem: ${title}`} onClick={() => void downloadImage(chart, title, note, caption)}><ImageDown size={15} /></button>
      {document.fullscreenEnabled && (
        <button className="square" title={full ? "Sair da tela cheia" : "Ampliar"} aria-label={`${full ? "Sair da tela cheia" : "Ampliar"}: ${title}`} onClick={() => void (full ? document.exitFullscreen() : target.current?.requestFullscreen())}><Size size={15} /></button>
      )}
    </>
  );
}
