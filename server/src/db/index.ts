import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue, StatementSync } from "node:sqlite";
import { MIGRATIONS } from "./schema.ts";

export type Param = SQLInputValue;

/** Camada fina sobre o SQLite embutido no Node: cache de comandos, transações aninhadas e migrações. */
export class Db {
  readonly raw: DatabaseSync;
  readonly path: string;
  #statements = new Map<string, StatementSync>();
  #depth = 0;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.path = path;
    this.raw = new DatabaseSync(path);
    this.raw.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 10000;
      PRAGMA temp_store = MEMORY;
      PRAGMA cache_size = -65536;
      PRAGMA mmap_size = 268435456;
    `);
    this.#migrate();
  }

  #migrate(): void {
    const { user_version: version } = this.get<{ user_version: number }>("PRAGMA user_version")!;
    for (let i = version; i < MIGRATIONS.length; i++) {
      this.transaction(() => {
        this.raw.exec(MIGRATIONS[i]!);
        this.raw.exec(`PRAGMA user_version = ${i + 1}`);
      });
    }
  }

  #prepare(sql: string): StatementSync {
    let statement = this.#statements.get(sql);
    if (!statement) {
      statement = this.raw.prepare(sql);
      this.#statements.set(sql, statement);
    }
    return statement;
  }

  all<T>(sql: string, ...params: Param[]): T[] {
    return this.#prepare(sql).all(...params) as T[];
  }

  get<T>(sql: string, ...params: Param[]): T | undefined {
    return this.#prepare(sql).get(...params) as T | undefined;
  }

  run(sql: string, ...params: Param[]): number {
    return Number(this.#prepare(sql).run(...params).changes);
  }

  transaction<T>(work: () => T): T {
    const name = `sp${this.#depth}`;
    this.raw.exec(this.#depth === 0 ? "BEGIN IMMEDIATE" : `SAVEPOINT ${name}`);
    this.#depth++;
    try {
      const result = work();
      this.#depth--;
      this.raw.exec(this.#depth === 0 ? "COMMIT" : `RELEASE ${name}`);
      return result;
    } catch (error) {
      this.#depth--;
      this.raw.exec(this.#depth === 0 ? "ROLLBACK" : `ROLLBACK TO ${name}; RELEASE ${name}`);
      throw error;
    }
  }

  getMeta(key: string): string | null {
    return this.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", key)?.value ?? null;
  }

  setMeta(key: string, value: string): void {
    this.run("INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
  }

  putDocument(key: string, builtAt: number, value: unknown): void {
    this.run(
      "INSERT INTO documents(key, built_at, json) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET built_at = excluded.built_at, json = excluded.json",
      key, builtAt, JSON.stringify(value),
    );
  }

  getDocument<T>(key: string): { builtAt: number; value: T } | null {
    const row = this.get<{ built_at: number; json: string }>("SELECT built_at, json FROM documents WHERE key = ?", key);
    return row ? { builtAt: row.built_at, value: JSON.parse(row.json) as T } : null;
  }

  sizeBytes(): number {
    const pages = this.get<{ page_count: number }>("PRAGMA page_count")!.page_count;
    const size = this.get<{ page_size: number }>("PRAGMA page_size")!.page_size;
    return pages * size;
  }

  /** Junta o WAL ao arquivo principal, para que copiar só o .db seja seguro. */
  checkpoint(): void {
    this.raw.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  }

  close(): void {
    this.checkpoint();
    this.raw.close();
  }
}
