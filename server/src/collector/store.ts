import type { Db } from "../db/index.ts";
import { DAY, HOUR, MINUTE, TIERS } from "../config.ts";
import type { GameInfo, Votes } from "../roblox/api.ts";

/** Gravação das leituras. Tudo que muda o banco durante a coleta passa por aqui. */

const NEW_GAME_WATCH = 3 * DAY;
const YOUNG_GAME = 30 * DAY;
const MAX_MISSES = 6;

/** Decide de quanto em quanto tempo um jogo é lido. */
export function tierFor(input: { playing: number; now: number; firstSeen: number; created: number; inCharts: boolean }): number {
  if (input.playing >= 500 || input.inCharts) return 1;
  if (input.playing >= 5 && input.now - input.firstSeen < NEW_GAME_WATCH && input.now - input.created < YOUNG_GAME) return 1;
  if (input.playing >= 50) return 2;
  if (input.playing >= 5) return 3;
  return 4;
}

export function dueAfter(tier: number, now: number): number {
  const minutes = TIERS.find((t) => t.tier === tier)!.minutes;
  // Pequena folga: um ciclo que começa segundos antes do prazo ainda pega o jogo.
  return minutes === 0 ? now : now + minutes * MINUTE - 5 * MINUTE;
}

interface StoredGame {
  universe_id: number;
  name: string;
  genre_l1: string | null;
  genre_l2: string | null;
  max_players: number | null;
  price: number | null;
  updated_at: number;
  first_seen_at: number;
  peak_playing: number | null;
  votes_at: number | null;
  up_votes: number | null;
  down_votes: number | null;
}

export class Store {
  readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  dueGames(now: number, limit: number): number[] {
    return this.db
      .all<{ id: number }>(
        "SELECT universe_id AS id FROM games WHERE status = 'active' AND next_due_at <= ? ORDER BY tier, last_snapshot_at LIMIT ?",
        now, limit,
      )
      .map((r) => r.id);
  }

  dueVotes(now: number, ids: readonly number[]): number[] {
    // Curtidas mudam devagar: reler a cada 6 h corta metade dos pedidos.
    const stale = new Set(
      this.db.all<{ id: number }>("SELECT universe_id AS id FROM games WHERE status = 'active' AND (votes_at IS NULL OR votes_at < ?)", now - 6 * HOUR).map((r) => r.id),
    );
    return ids.filter((id) => stale.has(id));
  }

  addCandidates(via: string, found: readonly { universeId: number; playing: number | null }[], now: number): number {
    let added = 0;
    this.db.transaction(() => {
      for (const game of found) {
        added += this.db.run(
          `INSERT INTO candidates(universe_id, via, found_at, hint_playing)
           SELECT ?1, ?2, ?3, ?4 WHERE NOT EXISTS (SELECT 1 FROM games WHERE universe_id = ?1)
           ON CONFLICT(universe_id) DO NOTHING`,
          game.universeId, via, now, game.playing,
        );
      }
    });
    return added;
  }

  takeCandidates(limit: number): number[] {
    return this.db
      .all<{ id: number }>("SELECT universe_id AS id FROM candidates WHERE rejected_at IS NULL ORDER BY attempts, COALESCE(hint_playing, 0) DESC, found_at LIMIT ?", limit)
      .map((r) => r.id);
  }

  /** Jogos sem público suficiente ficam lembrados, para não serem buscados de novo a cada rodada. */
  rejectCandidates(ids: readonly number[], now: number): void {
    this.db.transaction(() => {
      for (const id of ids) this.db.run("UPDATE candidates SET rejected_at = ? WHERE universe_id = ?", now, id);
      this.db.run("DELETE FROM candidates WHERE rejected_at < ?", now - 10 * DAY);
    });
  }

  /** Com a base cheia, aposenta jogos parados há mais tempo. O histórico deles continua guardado. */
  makeRoom(slots: number, now: number): number {
    return this.db.run(
      `UPDATE games SET status = 'retired' WHERE universe_id IN (
         SELECT universe_id FROM games WHERE status = 'active' AND tier = 4 AND first_seen_at < ? ORDER BY playing, visits LIMIT ?)`,
      now - 14 * DAY, slots,
    );
  }

  countGames(): number {
    return this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM games WHERE status = 'active'")!.n;
  }

  /** Grava a ficha e a leitura do momento. Devolve quantos jogos são novos na base. */
  saveReadings(infos: readonly GameInfo[], votes: ReadonlyMap<number, Votes>, now: number): { fresh: number; saved: number } {
    let fresh = 0;
    const charted = new Set(
      this.db.all<{ id: number }>("SELECT DISTINCT universe_id AS id FROM chart_ranks WHERE last_seen >= ?", now - 2 * HOUR).map((r) => r.id),
    );
    this.db.transaction(() => {
      for (const info of infos) {
        const old = this.db.get<StoredGame>("SELECT * FROM games WHERE universe_id = ?", info.universeId);
        const vote = votes.get(info.universeId);
        const firstSeen = old?.first_seen_at ?? now;
        const tier = tierFor({ playing: info.playing, now, firstSeen, created: info.createdAt, inCharts: charted.has(info.universeId) });
        if (!old) {
          fresh++;
          const via = this.db.get<{ via: string }>("SELECT via FROM candidates WHERE universe_id = ?", info.universeId)?.via ?? "manual";
          this.db.run(
            `INSERT INTO games(universe_id, root_place_id, name, description, created_at, updated_at, first_seen_at, first_playing, discovered_via)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            info.universeId, info.rootPlaceId, info.name, info.description, info.createdAt, info.updatedAt, now, info.playing, via,
          );
        } else {
          this.#logChanges(old, info, now);
        }
        const isPeak = old?.peak_playing == null || info.playing > old.peak_playing;
        this.db.run(
          `UPDATE games SET root_place_id = ?, name = ?, description = ?, creator_id = ?, creator_name = ?, creator_type = ?, creator_verified = ?,
             genre_l1 = ?, genre_l2 = ?, max_players = ?, price = ?, created_at = ?, updated_at = ?,
             playing = ?, visits = COALESCE(?, visits), favorites = COALESCE(?, favorites),
             up_votes = COALESCE(?, up_votes), down_votes = COALESCE(?, down_votes), votes_at = COALESCE(?, votes_at),
             peak_playing = CASE WHEN ? THEN ? ELSE peak_playing END, peak_at = CASE WHEN ? THEN ? ELSE peak_at END,
             tier = ?, next_due_at = ?, misses = 0, status = 'active', last_snapshot_at = ?
           WHERE universe_id = ?`,
          info.rootPlaceId, info.name, info.description, info.creatorId, info.creatorName, info.creatorType, info.creatorVerified ? 1 : 0,
          info.genreL1, info.genreL2, info.maxPlayers, info.price, info.createdAt, info.updatedAt,
          info.playing, info.visits, info.favorites,
          vote?.up ?? null, vote?.down ?? null, vote ? now : null,
          isPeak ? 1 : 0, info.playing, isPeak ? 1 : 0, now,
          tier, dueAfter(tier, now), now,
          info.universeId,
        );
        this.db.run(
          "INSERT OR REPLACE INTO snapshots(universe_id, ts, playing, visits, favorites, up_votes, down_votes) VALUES (?, ?, ?, ?, ?, ?, ?)",
          info.universeId, now, info.playing, info.visits, info.favorites, vote?.up ?? null, vote?.down ?? null,
        );
        this.db.run("DELETE FROM candidates WHERE universe_id = ?", info.universeId);
      }
    });
    return { fresh, saved: infos.length };
  }

  #logChanges(old: StoredGame, info: GameInfo, now: number): void {
    const log = (field: string, before: string | number | null, after: string | number | null) => {
      if (before === after) return;
      this.db.run("INSERT INTO changes(universe_id, ts, field, old, new) VALUES (?, ?, ?, ?, ?)",
        info.universeId, now, field, before == null ? null : String(before), after == null ? null : String(after));
    };
    log("nome", old.name, info.name);
    log("genero", [old.genre_l1, old.genre_l2].filter(Boolean).join(" / ") || null, [info.genreL1, info.genreL2].filter(Boolean).join(" / ") || null);
    log("servidor", old.max_players, info.maxPlayers);
    log("preco", old.price, info.price);
    // "updated" muda a cada publicação; menos de 10 min de diferença costuma ser a mesma sessão de trabalho.
    if (info.updatedAt - old.updated_at > 10 * MINUTE) log("atualizacao", old.updated_at, info.updatedAt);
  }

  /**
   * Ids pedidos e não devolvidos: o jogo ficou privado, foi removido ou a ficha veio incompleta.
   * Só sai da coleta depois de várias faltas seguidas, para um soluço da API não apagar ninguém.
   */
  markMissing(ids: readonly number[], now: number): void {
    this.db.transaction(() => {
      for (const id of ids) {
        this.db.run(
          `UPDATE games SET misses = misses + 1, next_due_at = ?, status = CASE WHEN misses + 1 >= ? THEN 'unavailable' ELSE status END WHERE universe_id = ?`,
          now + HOUR, MAX_MISSES, id,
        );
        this.db.run("UPDATE candidates SET attempts = attempts + 1 WHERE universe_id = ?", id);
      }
      this.db.run("DELETE FROM candidates WHERE attempts >= 3");
    });
  }

  saveChart(sortId: string, label: string, ids: readonly number[], now: number): void {
    this.db.transaction(() => {
      this.db.run("INSERT INTO charts(sort_id, label, last_seen) VALUES (?, ?, ?) ON CONFLICT(sort_id) DO UPDATE SET label = excluded.label, last_seen = excluded.last_seen", sortId, label, now);
      ids.forEach((id, index) => {
        this.db.run(
          `INSERT INTO chart_ranks(sort_id, universe_id, first_seen, last_seen, best_rank, last_rank) VALUES (?1, ?2, ?3, ?3, ?4, ?4)
           ON CONFLICT(sort_id, universe_id) DO UPDATE SET last_seen = ?3, last_rank = ?4, best_rank = MIN(best_rank, ?4), sightings = sightings + 1`,
          sortId, id, now, index + 1,
        );
      });
    });
  }
}
