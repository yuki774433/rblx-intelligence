import { ArrowDownRight, ArrowRight, ArrowUpRight, BadgeCheck, Calculator, ChevronDown, Download, FileDown, FlaskConical, Sparkles, Table2 } from "lucide-react";
import type { ReactNode } from "react";
import { useId, useRef, useState } from "react";
import type { GameRow, Provenance, Stage } from "../../../shared/types.ts";
import { tagLabel } from "../../../shared/taxonomy.ts";
import { clip, NONE, signed } from "../lib/format.ts";
import { href } from "../lib/state.ts";
import { ChartHost, ChartTools, downloadTable, KindSwitch, useView } from "./chart-tools.tsx";
import type { ChartHandle, Views } from "./chart-tools.tsx";

export const PROVENANCE: Record<Provenance, { label: string; short: string; help: string; icon: typeof BadgeCheck }> = {
  verified: { label: "Dado verificado", short: "Verificado", help: "Lido direto da API pública do Roblox, sem alteração.", icon: BadgeCheck },
  calculated: { label: "Métrica calculada", short: "Calculado", help: "Conta feita sobre dados verificados. A fórmula está em Dados e método.", icon: Calculator },
  analysis: { label: "Análise automática", short: "Análise", help: "Conclusão gerada por regras ou por IA a partir das métricas. Pode errar.", icon: Sparkles },
  hypothesis: { label: "Hipótese", short: "Hipótese", help: "Previsão ou aposta. Precisa ser testada.", icon: FlaskConical },
  imported: { label: "Dado importado", short: "Importado", help: "Medição real feita por outro serviço e importada com crédito.", icon: Download },
};

export function Source({ of, note }: { of: Provenance; note?: string }) {
  const p = PROVENANCE[of];
  const Icon = p.icon;
  return (
    <span className={`source source-${of}`} title={`${p.label}: ${note ?? p.help}`}>
      <Icon size={13} aria-hidden /> {p.short}
    </span>
  );
}

export function Delta({ value, empty = NONE }: { value: number | null | undefined; empty?: string }) {
  if (value == null) return <span className="none">{empty}</span>;
  const flat = Math.abs(value) < 0.0005;
  const Icon = flat ? ArrowRight : value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`delta ${flat ? "" : value > 0 ? "up" : "down"}`}>
      <Icon size={14} aria-hidden />
      {signed(value)}
    </span>
  );
}

export function Icon({ game, size = 40 }: { game: Pick<GameRow, "icon" | "name">; size?: number }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size, borderRadius: size < 24 ? 2 : 4 };
  return game.icon && !broken
    ? <img className="icon" src={game.icon} alt="" loading="lazy" decoding="async" style={style} onError={() => setBroken(true)} />
    : <span className="icon blank" style={{ ...style, fontSize: size * 0.42 }} aria-hidden>{game.name.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 1).toUpperCase() || "?"}</span>;
}

/** Nome sem avisos entre colchetes, que ocupam espaço e mudam toda semana. */
export function gameTitle(name: string): string {
  const clean = name.replace(/[[【(][^\])】]*[\])】]/g, " ").replace(/\s+/g, " ").trim();
  return clean.replace(/[^\p{L}\p{N}]/gu, "").length >= 2 ? clean : name;
}

export function GameLink({ game, meta, size = 36 }: { game: GameRow; meta?: ReactNode; size?: number }) {
  return (
    <a className="game" href={href("jogo", game.id)} title={game.name}>
      <Icon game={game} size={size} />
      <span className="game-text">
        <span className="game-name">{gameTitle(game.name)}</span>
        <span className="game-meta">{meta ?? (game.genre ? tagLabel(game.genre) : game.creator)}</span>
      </span>
    </a>
  );
}

const STAGES: Record<Stage, { label: string; help: string }> = {
  nascente: { label: "Nascente", help: "Até 45 dias de vida e subindo" },
  ascendente: { label: "Subindo", help: "Público cresceu 20% ou mais no período" },
  pico: { label: "No auge", help: "A 10% do melhor dia já medido" },
  estavel: { label: "Estável", help: "Variação menor que 20%" },
  queda: { label: "Em queda", help: "Público caiu 20% ou mais no período" },
  consolidado: { label: "Consolidado", help: "Mais de 1 ano, mil jogadores ou mais e estável" },
  indefinido: { label: "Sem fase", help: "Falta histórico ou público para dizer" },
};
export const stageLabel = (s: Stage) => STAGES[s].label;
export const StageTag = ({ stage }: { stage: Stage }) => <span className={`stage stage-${stage}`} title={STAGES[stage].help}>{STAGES[stage].label}</span>;

export function Spark({ values, width = 92, height = 28 }: { values: number[] | null; width?: number; height?: number }) {
  if (!values || values.length < 2) return <span className="none">{NONE}</span>;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const x = (i: number) => (i / (values.length - 1)) * (width - 6) + 3;
  const y = (v: number) => height - 4 - ((v - min) / (max - min || 1)) * (height - 8);
  const last = values.length - 1;
  return (
    <svg className="spark" width={width} height={height} aria-hidden>
      <polyline points={values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} />
      <circle cx={x(last)} cy={y(values[last]!)} r={2.6} />
    </svg>
  );
}

/** Medidor de 0 a 100 com o número ao lado. */
export function Score({ value, tone = "blue" }: { value: number | null; tone?: "blue" | "heat" }) {
  if (value == null) return <span className="none">{NONE}</span>;
  return (
    <span className={`score ${tone}`}>
      <span className="score-track"><span style={{ width: `${value}%` }} /></span>
      <b>{value}</b>
    </span>
  );
}

export interface TableData {
  head: string[];
  rows: (string | number)[][];
}

interface PanelProps {
  title: string;
  sub?: ReactNode;
  source?: Provenance;
  table?: TableData;
  actions?: ReactNode;
  /** Formas de desenhar o gráfico do painel; o que vier em children fica embaixo dele. */
  views?: Views;
  before?: ReactNode;
  children?: ReactNode;
  className?: string;
  /** Recolhível; abre fechado quando "closed". */
  fold?: "open" | "closed";
  /** Nome usado nos arquivos baixados, quando o título sozinho não diz do que se trata. */
  exportTitle?: string;
}

export function Panel({ title, sub, source, table, actions, views, before, children, className = "", fold, exportTitle = title }: PanelProps) {
  const [open, setOpen] = useState(fold !== "closed");
  const [asTable, setAsTable] = useState(false);
  const [chart, setChart] = useState<ChartHandle | null>(null);
  const box = useRef<HTMLElement>(null);
  const view = useView(views);
  const id = useId();
  return (
    <section ref={box} className={`panel ${className}`} aria-labelledby={id}>
      <header>
        <div className="panel-title">
          <h2 id={id}>
            {fold ? (
              <button className="fold" aria-expanded={open} onClick={() => setOpen(!open)}>
                <ChevronDown size={14} className={open ? "" : "shut"} aria-hidden /> {title}
              </button>
            ) : title}
          </h2>
          {source && <Source of={source} />}
        </div>
        <div className="panel-actions">
          {open && actions}
          {open && views && <KindSwitch views={views} title={title} off={asTable} onPick={() => setAsTable(false)} />}
          {open && table && (
            <button className="ghost" aria-pressed={asTable} onClick={() => setAsTable(!asTable)} title={asTable ? "Ver gráfico" : "Ver como tabela"}>
              <Table2 size={16} aria-hidden /> <span className="wide">{asTable ? "Gráfico" : "Tabela"}</span>
            </button>
          )}
          {open && asTable && table && <button className="square" title="Baixar tabela em CSV" aria-label={`Baixar tabela: ${title}`} onClick={() => downloadTable(exportTitle, table)}><FileDown size={15} /></button>}
          {open && chart && <ChartTools chart={chart} title={exportTitle} note={source === "imported" ? "Dados do Roblox Trend Tracker. " : source ? `${PROVENANCE[source].label}. ` : ""} caption={view?.note ?? ""} target={box} />}
        </div>
      </header>
      {open && (
        <div className="panel-body">
          {sub && <p className="sub">{sub}</p>}
          <ChartHost value={setChart}>
            {asTable && table ? <PlainTable data={table} /> : (
              <>
                {before}
                {view?.note && <p className="sub chart-note">{view.note}</p>}
                {view?.draw()}
                {children}
              </>
            )}
          </ChartHost>
        </div>
      )}
    </section>
  );
}

export function PlainTable({ data }: { data: TableData }) {
  return (
    <div className="scroll tall">
      <table>
        <thead><tr>{data.head.map((h, i) => <th key={h} className={i ? "num" : ""}>{h}</th>)}</tr></thead>
        <tbody>{data.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j ? "num" : ""}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {options.map(([v, text]) => <button key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><b>{title}</b>{children && <p>{children}</p>}</div>;
}

export function Loading({ error }: { error?: Error | null }) {
  return error
    ? <Empty title="Não foi possível carregar">{error.message}. Recarregue a página ou confira se o servidor está rodando.</Empty>
    : <div className="loading" role="status"><span /><span /><span /><span className="sr">Carregando</span></div>;
}

export function Stat({ label, value, note, source }: { label: string; value: ReactNode; note?: ReactNode; source?: Provenance }) {
  return (
    <div className="stat">
      <dt>{label}{source && <Source of={source} />}</dt>
      <dd>{value}</dd>
      {note && <dd className="note">{note}</dd>}
    </div>
  );
}

export interface BarRow {
  key: string;
  label: string;
  value: number;
  note?: string;
  href?: string;
  tip?: string;
  /** Quando a cor já identifica o item em outro lugar da tela. */
  color?: string;
}
/** Barras horizontais em HTML: um valor por linha, mesma base, rótulo clicável. */
export function BarList({ rows, format, max, diverging }: { rows: BarRow[]; format: (v: number) => string; max?: number; diverging?: boolean }) {
  const top = max ?? Math.max(...rows.map((r) => Math.abs(r.value)), 1e-9);
  return (
    <ul className={`bars ${diverging ? "diverging" : ""}`}>
      {rows.map((r) => {
        const width = `${Math.min(100, (Math.abs(r.value) / top) * 100)}%`;
        const body = (
          <>
            <span className="bar-label">{r.label}{r.note && <small>{r.note}</small>}</span>
            <span className="bar-track">
              <span className={`bar ${diverging ? (r.value < 0 ? "neg" : "pos") : ""}`} style={{ width: diverging ? `calc(${width} / 2)` : width, background: r.color }} />
            </span>
            <b className="bar-value">{format(r.value)}</b>
          </>
        );
        return <li key={r.key} title={r.tip}>{r.href ? <a href={r.href}>{body}</a> : <div>{body}</div>}</li>;
      })}
    </ul>
  );
}

const SHADES = ["#3d6df0", "#7ea3ff", "#2448b3", "#bccdff", "#41444f"];
/** Um todo dividido em partes, com a fatia escrita dentro quando cabe. */
export function SplitBar({ parts, format }: { parts: { label: string; value: number }[]; format: (v: number) => string }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <figure className="split">
      <div className="split-bar">
        {parts.map((p, i) => p.value > 0 && (
          <span key={p.label} style={{ flexGrow: p.value / total, background: SHADES[i], color: i === 1 || i === 3 ? "#0b0b0b" : "#fff" }} title={`${p.label}: ${format(p.value)}`}>
            {p.value / total >= 0.08 ? format(p.value) : ""}
          </span>
        ))}
      </div>
      <figcaption>{parts.map((p, i) => <span key={p.label}><i style={{ background: SHADES[i] }} />{p.label}{p.value / total < 0.08 ? ` ${format(p.value)}` : ""}</span>)}</figcaption>
    </figure>
  );
}

export const GenreLink = ({ tag }: { tag: string }) => <a className="chip" href={href("genero", tag)}>{tagLabel(tag)}</a>;
export const shortName = (name: string, max = 26) => clip(gameTitle(name), max);
