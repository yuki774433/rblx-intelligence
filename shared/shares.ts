import { mean } from "./stats.ts";
import type { GameHistory } from "./types.ts";

/**
 * Leituras em partes, para os gráficos de pizza e de barras. Uma linha do tempo não é um todo: estas
 * funções trocam a pergunta por uma em que as partes somam 100% de verdade, ou devolvem nulo.
 */
export interface Part {
  label: string;
  value: number;
}
interface Point {
  t: number;
  v: number;
}

const DAY = 86_400;
const PERIODS = ["Madrugada, 0h às 6h", "Manhã, 6h às 12h", "Tarde, 12h às 18h", "Noite, 18h à 0h"];
const WEEK = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

function group(points: readonly Point[], key: (t: number) => number): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const p of points) {
    const k = key(p.t);
    const list = out.get(k);
    if (list) list.push(p.v);
    else out.set(k, [p.v]);
  }
  return out;
}

/** Público de um dia típico por período. Cada hora entra pela própria média: hora com mais leituras não pesa mais. */
export function dayParts(points: readonly Point[], hourOf: (t: number) => number): Part[] | null {
  const hours = group(points, hourOf);
  if (hours.size < 24) return null;
  return PERIODS.map((label, i) => ({ label, value: mean(Array.from({ length: 6 }, (_, h) => mean(hours.get(i * 6 + h)!))) }));
}

/**
 * Quanto cada dia da semana (em UTC) fica acima ou abaixo da média dos sete dias em volta dele. Sem isso, um jogo
 * que cresceu na segunda-feira passada teria uma "segunda forte" que é só crescimento. Exige os sete dias da semana.
 */
export function weekdays(points: readonly Point[]): Part[] | null {
  const days = new Map(points.map((p) => [Math.floor(p.t / DAY), p.v]));
  const ratios = [...days].flatMap(([day, v]) => {
    const around = Array.from({ length: 7 }, (_, i) => days.get(day - 3 + i)).filter((x) => x != null);
    const base = around.length === 7 ? mean(around) : 0;
    return base > 0 ? [{ t: day * DAY, v: v / base }] : [];
  });
  // 1º de janeiro de 1970 foi uma quinta-feira.
  const week = group(ratios, (t) => (Math.floor(t / DAY) + 3) % 7);
  return week.size < 7 ? null : WEEK.map((label, i) => ({ label, value: mean(week.get(i)!) }));
}

/** Visitas ganhas em cada dia encerrado, pela diferença do contador oficial. Dias sem leitura nossa usam o contador importado. */
export function dailyVisits(history: GameHistory, now: number): Point[] {
  const last = new Map<number, number>();
  for (const p of [...(history.imported?.points ?? []), ...history.own]) if (p.visits != null) last.set(Math.floor(p.t / DAY), p.visits);
  last.delete(Math.floor(now / DAY));
  const days = [...last].sort((a, b) => a[0] - b[0]);
  return days.slice(1).flatMap(([day, v], i) => (day - days[i]![0] === 1 && v >= days[i]![1] ? [{ t: day * DAY, v: v - days[i]![1] }] : []));
}

/** Média de cada série só nos trechos em que todas foram lidas, para nenhuma ganhar por ter mais histórico. */
export function commonMeans(series: readonly (readonly Point[])[], size: number): { means: number[]; slots: number; from: number; to: number } | null {
  const buckets = series.map((s) => group(s, (t) => Math.floor(t / size)));
  const shared = [...(buckets[0]?.keys() ?? [])].filter((k) => buckets.every((b) => b.has(k)));
  if (!shared.length) return null;
  return { means: buckets.map((b) => mean(shared.map((k) => mean(b.get(k)!)))), slots: shared.length, from: Math.min(...shared) * size, to: (Math.max(...shared) + 1) * size };
}

/** As maiores partes e o resto somado, para a pizza não virar confete. */
export function foldParts<T extends { value: number }>(parts: readonly T[], max: number): { shown: T[]; rest: T[] } {
  const known = parts.filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
  return { shown: known.slice(0, max), rest: known.slice(max) };
}
