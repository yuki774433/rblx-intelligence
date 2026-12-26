import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import compress from "@fastify/compress";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Analysis, Range } from "../analytics/index.ts";
import { aiReports, buildMeta, gameDetail, gameHistory, RANGES } from "../analytics/index.ts";
import type { Collector } from "../collector/pipeline.ts";
import { config } from "../config.ts";
import type { Db } from "../db/index.ts";
import { errorText, logger } from "../log.ts";
import { packCatalog } from "../../../shared/catalog.ts";
import { queryGames } from "../../../shared/query.ts";
import { tagLabel } from "../../../shared/taxonomy.ts";
import type { GameQuery, GameRow, SortKey } from "../../../shared/types.ts";

const log = logger("api");

export interface AppContext {
  db: Db;
  version: string;
  analysis: () => Analysis;
  refresh: () => Promise<void>;
  collector: Collector | null;
}

const SORT_KEYS = new Set<SortKey>(["ccu", "avg24", "g24", "g7", "g30", "visits", "visits24", "vpd", "favorites", "likePct", "momentum", "heat", "peak", "created", "updated", "ageDays", "session", "accel", "name"]);
const NUMBER_FIELDS = ["creator", "minCcu", "maxCcu", "maxAge", "minAge", "minLike", "page", "size"] as const;
const TEXT_FIELDS = ["q", "genre", "theme", "mechanic", "og1", "stage"] as const;

class BadRequest extends Error {
  readonly statusCode = 400;
}

export function parseGameQuery(input: Record<string, string | undefined>): GameQuery {
  const query: GameQuery = {};
  for (const key of TEXT_FIELDS) if (input[key]) query[key] = input[key]!.slice(0, 120);
  for (const key of NUMBER_FIELDS) {
    if (input[key] == null || input[key] === "") continue;
    const value = Number(input[key]);
    if (!Number.isFinite(value)) throw new BadRequest(`Parâmetro "${key}" precisa ser um número`);
    query[key] = value;
  }
  if (input.wide === "1") query.wide = true;
  if (input.ids) query.ids = input.ids.split(",").map(Number).filter(Number.isFinite).slice(0, 200);
  if (input.sort) {
    if (!SORT_KEYS.has(input.sort as SortKey)) throw new BadRequest(`Ordenação desconhecida: "${input.sort}"`);
    query.sort = input.sort as SortKey;
  }
  if (input.dir) query.dir = input.dir === "asc" ? "asc" : "desc";
  return query;
}

/** Aceita link do jogo, link antigo ou só o número. Devolve o id do lugar ou do universo. */
export function parseGameLink(text: string): { placeId?: number; universeId?: number } | null {
  const trimmed = text.trim();
  const place = trimmed.match(/roblox\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?games\/(\d+)/i) ?? trimmed.match(/[?&]placeId=(\d+)/i);
  if (place) return { placeId: Number(place[1]) };
  const universe = trimmed.match(/^universe:(\d+)$/i);
  if (universe) return { universeId: Number(universe[1]) };
  return /^\d{4,20}$/.test(trimmed) ? { placeId: Number(trimmed) } : null;
}

const CSV_COLUMNS: [string, (r: GameRow) => string | number | null][] = [
  ["universe_id", (r) => r.id], ["place_id", (r) => r.placeId], ["nome", (r) => r.name], ["criador", (r) => r.creator], ["genero", (r) => (r.genre ? tagLabel(r.genre) : null)],
  ["genero_roblox", (r) => r.og1], ["subgenero_roblox", (r) => r.og2], ["temas", (r) => r.themes.map(tagLabel).join("; ")], ["mecanicas", (r) => r.mechanics.map(tagLabel).join("; ")],
  ["ccu", (r) => r.ccu], ["media_24h", (r) => r.avg24], ["pico_observado", (r) => r.peak], ["visitas", (r) => r.visits], ["visitas_24h", (r) => r.visits24], ["favoritos", (r) => r.favorites],
  ["aprovacao_pct", (r) => r.likePct], ["cresc_24h", (r) => r.g24], ["cresc_7d", (r) => r.g7], ["cresc_30d", (r) => r.g30], ["tracao", (r) => r.momentum], ["fase", (r) => r.stage],
  ["criado_em", (r) => new Date(r.created * 1000).toISOString()], ["atualizado_em", (r) => new Date(r.updated * 1000).toISOString()], ["lido_em", (r) => (r.lastAt ? new Date(r.lastAt * 1000).toISOString() : null)],
];

export function toCsv(rows: readonly GameRow[]): string {
  const cell = (value: string | number | null) => {
    if (value == null) return "";
    const text = String(value);
    // Nome de jogo é texto de terceiros: neutraliza fórmula ao abrir em planilha.
    const safe = typeof value === "string" && /^[=+\-@\t]/.test(text) ? `'${text}` : text;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [CSV_COLUMNS.map(([name]) => name).join(","), ...rows.map((r) => CSV_COLUMNS.map(([, get]) => cell(get(r))).join(","))].join("\r\n");
}

const notFound = (reply: FastifyReply) => reply.code(404).send({ error: "Rota não encontrada" });

export async function createApp(ctx: AppContext): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 16_384 });
  await app.register(compress, { threshold: 1024 });

  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    const status = error.statusCode ?? 500;
    if (status >= 500) log.error(errorText(error), { stack: error.stack });
    return reply.code(status).send({ error: status >= 500 ? "Erro interno. Veja o log do servidor." : error.message });
  });

  // Documentos grandes são serializados uma vez por análise e servidos com ETag.
  const cache = new Map<string, { at: number; body: string }>();
  const document = (key: string, build: (a: Analysis) => unknown) => (request: FastifyRequest, reply: FastifyReply) => {
    const analysis = ctx.analysis();
    const etag = `"${key}-${analysis.at}"`;
    reply.header("etag", etag).header("cache-control", "no-cache").type("application/json; charset=utf-8");
    if (request.headers["if-none-match"]?.replace(/^W\//, "") === etag) return reply.code(304).send();
    let entry = cache.get(key);
    if (entry?.at !== analysis.at) cache.set(key, (entry = { at: analysis.at, body: JSON.stringify(build(analysis)) }));
    return reply.send(entry.body);
  };

  app.get("/api/health", () => ({ ok: true, analysisAt: ctx.analysis().at, collecting: ctx.collector?.busy ?? false }));
  app.get("/api/meta", () => buildMeta(ctx.db, ctx.analysis(), "live", ctx.version));
  app.get("/api/catalog", document("catalog", (a) => packCatalog(a.at, a.rows)));
  app.get("/api/overview", document("overview", (a) => a.overview));
  app.get("/api/genres", document("genres", (a) => a.genres));
  app.get("/api/trends", document("trends", (a) => a.trends));
  app.get("/api/market", document("market", (a) => a.market));
  app.get("/api/ai-reports", () => aiReports(ctx.db));

  app.get("/api/games", (request) => queryGames(ctx.analysis().rows, parseGameQuery(request.query as Record<string, string>)));
  app.get("/api/games.csv", (request, reply) => {
    const query = parseGameQuery(request.query as Record<string, string>);
    const rows: GameRow[] = [];
    for (let page = 1; ; page++) {
      const result = queryGames(ctx.analysis().rows, { ...query, page, size: 200 });
      rows.push(...result.rows);
      if (rows.length >= result.total || !result.rows.length) break;
    }
    return reply.type("text/csv; charset=utf-8").header("content-disposition", 'attachment; filename="rblx-jogos.csv"').send(`\uFEFF${toCsv(rows)}`);
  });
  app.get("/api/games/:id", (request, reply) => {
    const detail = gameDetail(ctx.db, ctx.analysis(), Number((request.params as { id: string }).id));
    return detail ?? reply.code(404).send({ error: "Jogo não está na base" });
  });
  app.get("/api/games/:id/history", (request) => {
    const { range = "30d" } = request.query as { range?: string };
    if (!(range in RANGES)) throw new BadRequest(`Período desconhecido: "${range}"`);
    return gameHistory(ctx.db, Number((request.params as { id: string }).id), range as Range, Math.floor(Date.now() / 1000));
  });

  // Rotas que mudam algo: livres só quando o servidor escuta apenas neste computador.
  const localOnly = ["127.0.0.1", "localhost", "::1"].includes(config.host);
  const token = process.env.ADMIN_TOKEN;
  const guard = async (request: FastifyRequest, reply: FastifyReply) => {
    if (localOnly || (token && request.headers["x-admin-token"] === token)) return;
    return reply.code(403).send({ error: "Ação disponível só para quem administra o servidor" });
  };
  app.post("/api/track", { preHandler: guard }, async (request, reply) => {
    if (!ctx.collector) return reply.code(409).send({ error: "Este servidor não coleta dados" });
    const link = parseGameLink(String((request.body as { link?: unknown } | null)?.link ?? ""));
    if (!link) throw new BadRequest("Cole o link de um jogo do Roblox ou o número dele");
    const id = link.universeId ?? (await ctx.collector.api.universeOfPlace(link.placeId!).catch(() => null));
    if (!id || !(await ctx.collector.track(id))) return reply.code(404).send({ error: "O Roblox não encontrou esse jogo" });
    await ctx.refresh();
    return { id };
  });
  app.post("/api/collect", { preHandler: guard }, async (_request, reply) => {
    if (!ctx.collector) return reply.code(409).send({ error: "Este servidor não coleta dados" });
    if (ctx.collector.busy) return reply.code(409).send({ error: "Já há uma coleta em andamento" });
    void ctx.collector.cycle().then(ctx.refresh, (error: unknown) => log.error(errorText(error)));
    return reply.code(202).send({ started: true });
  });

  if (existsSync(join(config.webDist, "index.html"))) {
    await app.register(fastifyStatic, { root: config.webDist, maxAge: "1h", setHeaders: (response, path) => {
      if (path.endsWith("index.html")) response.header("cache-control", "no-cache");
      else if (path.includes("assets")) response.header("cache-control", "public, max-age=31536000, immutable");
    } });
    const index = readFileSync(join(config.webDist, "index.html"), "utf8");
    app.setNotFoundHandler((request, reply) => (request.url.startsWith("/api/") ? notFound(reply) : reply.type("text/html").send(index)));
  } else {
    app.setNotFoundHandler((_request, reply) => notFound(reply));
    app.get("/", (_request, reply) => reply.type("text/plain; charset=utf-8").send("A interface ainda não foi compilada. Rode: npm run build"));
  }
  return app;
}
