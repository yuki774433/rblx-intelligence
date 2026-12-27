const nf = new Intl.NumberFormat("pt-BR");
const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
const dayFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const utcDay = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const clockFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const utcShort = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });

export const NONE = "sem dado";

export const int = (v: number | null | undefined): string => (v == null ? NONE : nf.format(Math.round(v)));
export const short = (v: number | null | undefined): string => (v == null ? NONE : Math.abs(v) < 10_000 ? nf.format(Math.round(v)) : compact.format(v));
export const dec = (v: number | null | undefined, digits = 1): string => (v == null ? NONE : v.toLocaleString("pt-BR", { maximumFractionDigits: digits }));
export const pct = (v: number | null | undefined, digits = 0): string => (v == null ? NONE : `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: digits })}%`);
export const signed = (v: number | null | undefined): string => {
  if (v == null) return NONE;
  const p = v * 100;
  const text = Math.abs(p) >= 1000 ? compact.format(Math.abs(p)) : Math.abs(p).toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(p) < 10 ? 1 : 0 });
  return `${p > 0.05 ? "+" : p < -0.05 ? "−" : ""}${text}%`;
};
export const date = (ts: number | null | undefined): string => (ts == null ? NONE : dayFormat.format(ts * 1000));
export const dateUtc = (ts: number): string => utcDay.format(ts * 1000);
export const clock = (ts: number): string => clockFormat.format(ts * 1000);
export const dayMonth = (ts: number): string => utcShort.format(ts * 1000);
export const dateTime = (ts: number | null | undefined): string => (ts == null ? NONE : timeFormat.format(ts * 1000));

export function ago(ts: number | null | undefined, now = Date.now() / 1000): string {
  if (ts == null) return NONE;
  const s = Math.max(0, now - ts);
  if (s < 90) return "agora há pouco";
  if (s < 5400) return `há ${Math.round(s / 60)} min`;
  if (s < 129_600) return `há ${Math.round(s / 3600)} h`;
  return `há ${age(s / 86_400)}`;
}

export function age(days: number | null | undefined): string {
  if (days == null) return NONE;
  if (days < 1) return "menos de 1 dia";
  if (days < 60) return `${Math.round(days)} ${Math.round(days) === 1 ? "dia" : "dias"}`;
  if (days < 730) return `${Math.round(days / 30.44)} meses`;
  return `${dec(days / 365.25)} anos`;
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const month = (m: string): string => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;

/** Escapa texto de terceiros antes de entrar no HTML das dicas dos gráficos. */
export const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
