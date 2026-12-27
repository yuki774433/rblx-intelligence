import { ImageDown, Maximize2, Minimize2 } from "lucide-react";
import { createContext, useEffect, useState } from "react";
import type { RefObject } from "react";
import { normalizeText } from "../../../shared/query.ts";
import { date } from "../lib/format.ts";

/** O que o painel precisa do gráfico que está dentro dele, sem depender da biblioteca de gráficos. */
export interface ChartHandle {
  image: () => string;
}
/** O gráfico se apresenta ao painel mais próximo quando nasce e se despede quando some. */
export const ChartHost = createContext<((chart: ChartHandle | null) => void) | null>(null);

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

/** Imagem pronta para compartilhar: título, gráfico, e de onde o número veio. */
async function downloadImage(chart: ChartHandle, title: string, note: string): Promise<void> {
  const picture = new Image();
  picture.src = chart.image();
  await picture.decode();
  const pad = 40;
  const top = 96;
  const canvas = Object.assign(document.createElement("canvas"), { width: picture.width + pad * 2, height: picture.height + top + 76 });
  const draw = canvas.getContext("2d")!;
  const font = getComputedStyle(document.documentElement).fontFamily;
  draw.fillStyle = "#191a1f";
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.fillStyle = "#e6e7eb";
  draw.font = `600 34px ${font}`;
  draw.fillText(title, pad, 60, picture.width);
  draw.drawImage(picture, pad, top);
  draw.fillStyle = "#a5a8b3";
  draw.font = `400 24px ${font}`;
  draw.fillText(`${note}RBLX Intelligence, ${date(Date.now() / 1000)}`, pad, canvas.height - 26, picture.width);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (blob) download(blob, fileName(title, "png"));
}

export function ChartTools({ chart, title, note, target }: { chart: ChartHandle; title: string; note: string; target: RefObject<HTMLElement | null> }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement != null && document.fullscreenElement === target.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [target]);
  const Size = full ? Minimize2 : Maximize2;
  return (
    <>
      <button className="square" title="Baixar imagem" aria-label={`Baixar imagem: ${title}`} onClick={() => void downloadImage(chart, title, note)}><ImageDown size={15} /></button>
      {document.fullscreenEnabled && (
        <button className="square" title={full ? "Sair da tela cheia" : "Ampliar"} aria-label={`${full ? "Sair da tela cheia" : "Ampliar"}: ${title}`} onClick={() => void (full ? document.exitFullscreen() : target.current?.requestFullscreen())}><Size size={15} /></button>
      )}
    </>
  );
}
