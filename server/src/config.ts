import { resolve } from "node:path";

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw == null || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`Variável ${name} inválida: "${raw}" não é um número`);
  return value;
}

function text(name: string, fallback: string): string {
  return process.env[name] || fallback;
}

export const MINUTE = 60;
export const HOUR = 3600;
export const DAY = 86_400;

export const config = {
  dbPath: resolve(text("DB_PATH", "data/rblx.db")),
  webDist: resolve(text("WEB_DIST", "dist")),
  /** Relatórios escritos por IA, versionados junto do código. */
  reportsDir: resolve(text("REPORTS_DIR", "relatorios")),
  /** Leituras reais anteriores a esta coleta, também versionadas. */
  earlierDir: resolve(text("EARLIER_DIR", "historico")),
  port: int("PORT", 4870),
  host: text("HOST", "127.0.0.1"),

  /** Teto de jogos acompanhados. O banco e as consultas foram testados com 10.000. */
  maxGames: int("MAX_GAMES", 10_000),
  /** Ciclo do coletor em minutos. Cada jogo só é lido quando a faixa dele vence. */
  cycleMinutes: int("CYCLE_MINUTES", 15),
  discoveryMinutes: int("DISCOVERY_MINUTES", 60),
  /** Consultas de busca por rodada de descoberta (há mais de 200 termos em rodízio). */
  discoveryKeywords: int("DISCOVERY_KEYWORDS", 30),
  /** Países cuja página Charts é lida por rodada, em rodízio. */
  discoveryCountries: int("DISCOVERY_COUNTRIES", 3),
  discoveryCreators: int("DISCOVERY_CREATORS", 20),

  /** Intervalo mínimo entre pedidos ao mesmo endereço. A cota por minuto é descoberta em uso. */
  minRequestGapMs: int("ROBLOX_MIN_GAP_MS", 150),
  requestTimeoutMs: int("ROBLOX_TIMEOUT_MS", 15_000),
  /** Usado apenas nos testes, para apontar o cliente a um servidor simulado local. */
  baseOverride: process.env.ROBLOX_BASE_OVERRIDE || null,

  rawRetentionDays: int("RAW_RETENTION_DAYS", 14),
  hourlyRetentionDays: int("HOURLY_RETENTION_DAYS", 120),

  importHistory: text("IMPORT_HISTORY", "on") === "on",
} as const;

/**
 * Faixas de leitura. Jogos grandes ou em movimento são lidos sempre; a cauda é lida menos vezes.
 * Isso mantém 10.000 jogos dentro do limite de pedidos sem perder os que importam.
 */
export const TIERS = [
  { tier: 1, label: "Quentes: 500+ jogadores, novos ou em tendência", minutes: 0 },
  { tier: 2, label: "Ativos: 50 a 499 jogadores", minutes: 60 },
  { tier: 3, label: "Cauda: 5 a 49 jogadores", minutes: 180 },
  { tier: 4, label: "Dormentes: menos de 5 jogadores", minutes: 1440 },
] as const;
