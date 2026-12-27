import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { config, DAY } from "../config.ts";
import { errorText, logger } from "../log.ts";
import type { EarlierReading, GameRow, Trends } from "../../../shared/types.ts";

const log = logger("leituras antigas");

interface EarlierFile {
  fonte: string;
  colunas: string[];
  /** universeId, lidoEm, jogando, visitas, favoritos, curtidas, descurtidas */
  leituras: [number, number, number, number, number, number, number][];
}

let cache: Map<number, EarlierReading> | null = null;

/**
 * Leituras avulsas feitas antes desta coleta, guardadas no repositório como "historico/leituras-*.json".
 * São medições reais da API do Roblox, uma por jogo; quando há mais de uma, vale a mais antiga.
 */
export function earlierReadings(): ReadonlyMap<number, EarlierReading> {
  if (cache) return cache;
  cache = new Map();
  if (!existsSync(config.earlierDir)) return cache;
  for (const file of readdirSync(config.earlierDir).filter((f) => /^leituras-.*\.json$/.test(f)).sort()) {
    try {
      const { leituras } = JSON.parse(readFileSync(join(config.earlierDir, file), "utf8")) as EarlierFile;
      for (const [id, t, ccu, visits, favorites, up, down] of leituras) {
        const known = cache.get(id);
        if (!known || t < known.t) cache.set(id, { t, ccu, visits, favorites, up, down });
      }
    } catch (error) {
      log.warn(`Arquivo ${file} ignorado: ${errorText(error)}`);
    }
  }
  return cache;
}

const MIN_DAYS = 7;

/** Quem mais ganhou visitas entre a leitura antiga e a de agora. Contador contra contador, sem estimativa. */
export function sinceEarlier(rows: readonly GameRow[], readings: ReadonlyMap<number, EarlierReading> = earlierReadings()): Trends["since"] {
  const known = rows.flatMap((r) => {
    const before = readings.get(r.id);
    if (!before || r.visits == null || r.lastAt == null) return [];
    const days = (r.lastAt - before.t) / DAY;
    // O Roblox às vezes devolve o contador zerado ou corrigido para baixo: não é ganho.
    if (days < MIN_DAYS || before.visits <= 0 || r.visits < before.visits) return [];
    const gained = r.visits - before.visits;
    return [{ id: r.id, from: before.t, gained, perDay: Math.round(gained / days), growth: Math.round((gained / before.visits) * 1000) / 1000 }];
  });
  if (known.length < 30) return null;
  const top = (key: "gained" | "growth", min = 0) => known.filter((k) => k.gained >= min).sort((a, b) => b[key] - a[key]).slice(0, 15);
  return { from: Math.min(...known.map((k) => k.from)), games: known.length, gained: top("gained"), growth: top("growth", 1_000_000) };
}
