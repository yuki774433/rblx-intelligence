import { classify } from "./classify.ts";
import { inGenre, normalizeText, textScore } from "./query.ts";
import { median, percentileRanker, proportionDiff } from "./stats.ts";
import { familyOf, isFamily, MECHANICS, THEMES } from "./taxonomy.ts";
import { TRACTION_CCU } from "./thresholds.ts";
import type { GameRow } from "./types.ts";

/**
 * Bancada de criação: lê uma ideia escrita em português ou inglês, mede o que já existe parecido e
 * mostra o que os jogos do gênero têm em comum. Roda igual no servidor e no navegador, sempre sobre
 * o catálogo. Nada aqui prevê sucesso: são medidas dos jogos que já estão na base.
 */

export interface Idea {
  genre: string | null;
  theme: string | null;
  mechanics: string[];
}

const DAY = 86_400;
const ACTIVE = 5;

/** Palavras que brasileiros usam para descrever jogos, no inglês que os padrões da taxonomia entendem. */
const WORDS: [RegExp, string][] = ([
  ["corrida de obstaculos|parkour", "obby parkour"], ["defesa de torres?|tower defense", "tower defense"], ["mundo aberto", "open world"], ["battle royale|ultimo a sobreviver", "battle royale last one standing"],
  ["pique esconde|esconde esconde", "hide and seek"], ["policia e ladrao", "cops and robbers"], ["quarto de fuga|sala de fuga|escape room", "escape room"], ["desenho animado", "cartoon"], ["fim do mundo", "apocalypse"],
  ["turno da noite|vigia noturno", "night shift"], ["troca[rs]? (de )?(itens|pets)|trocas", "trading"], ["passo(s)? por segundo", "speed simulator"], ["(por|em|de) turnos?", "turn based"], ["abrir (caixas|pacotes)|caixas surpresa", "unboxing packs"],
  ["(jogar |jogo )?com (os |seus |meus )?amigos|cooperativ[oa]s?|em equipe|em grupo", "co op with friends"], ["jogador contra jogador", "pvp"],
  ["terror|horror|assustador(es|a)?|medo|sustos?", "horror scary"], ["sobreviv(er|encia|a)", "survival survive"], ["simulador(es)?", "simulator"], ["magnata", "tycoon"], ["roub(ar|a|e|o|ando)", "steal"], ["ladr(ao|oes)", "robbery thief"],
  ["pesca(r|ria)?|peixes?", "fishing fish"], ["minera(r|cao|dor)|minerios?", "mining ores"], ["cav(ar|e|ando)", "dig digging"], ["fazenda|colheitas?|colher", "farm farming"], ["plantar|plantas?|jardim", "garden plants grow"],
  ["corridas?|correr de carro", "racing"], ["carros?", "cars driving"], ["dirigir|direcao", "driving"], ["motos?|bicicletas?", "bike"], ["avi(ao|oes)|aeroporto", "airplane airport flight"], ["trens?|metro", "train"], ["barcos?|navios?", "boat ship"],
  ["luta(s|r)?|brigas?|porrada", "fighting battlegrounds"], ["espadas?", "sword"], ["tiros?|atira(r|dor)|armas?", "gun shooter fps"], ["guerra|exercito|soldados?", "war military army"], ["zumbis?", "zombie zombies"],
  ["escola|colegio|faculdade", "school"], ["cidade", "city"], ["familia|bebes?", "family baby"], ["casas?", "house"], ["vida real", "life roleplay"], ["interpretacao|rp", "roleplay"], ["roupas?|moda|vestir|maquiagem", "fashion dress up outfits"],
  ["animais|animal|bichos?", "animals"], ["mascotes?|bichinhos?|pets?", "pets"], ["ovos?", "eggs"], ["chocar", "hatch eggs"], ["cachorros?", "dogs"], ["gatos?", "cats"], ["dinossauros?", "dinosaurs"], ["drag(ao|oes)", "dragons"],
  ["monstros?", "monsters"], ["tuba(rao|roes)", "sharks ocean"], ["oceano|mar|submarin[oa]|praia", "ocean underwater"], ["ilhas?", "island"], ["piratas?", "pirates"], ["espaco|planetas?|astronauta", "space planets"], ["robos?", "robots"],
  ["castelos?|cavaleiros?|medieval", "medieval castle knights"], ["magi(a|co|ca)|mag[oa]s?|bruxas?|feiticos?", "magic wizards"], ["vampiros?|lobisomem", "vampires"], ["super ?hero(i|is|ina)|herois?", "superhero heroes"], ["vil(ao|oes)", "villains"],
  ["prisao|cadeia|presos?", "prison"], ["policia(l|is)?", "police"], ["criminos[oa]s?|crimes?|mafia|gangue|favela", "criminal hood gang"], ["assalto|banco", "heist bank"], ["dinheiro|ricos?|milionario|luxo", "money rich"],
  ["comida|cozinha(r)?|restaurante|lanchonete|pizzaria", "food cook restaurant"], ["lojas?|mercado|supermercado", "shop store"], ["fabricas?", "factory"], ["empregos?|trabalh(o|ar)", "job work"], ["hotel", "hotel"], ["hospital", "hospital"],
  ["constru(ir|cao|a)", "build building"], ["fisica", "physics"], ["boneco de pano|ragdolls?", "ragdoll"], ["destrui(r|cao)|quebrar tudo", "destruction destroy"], ["desastres?|tornados?|tsunamis?|vulc(ao|oes)|enchentes?|terremotos?", "natural disasters tornado tsunami"],
  ["futebol", "soccer football"], ["basquete", "basketball"], ["volei", "volleyball"], ["academia|musculacao|treinar", "gym training strength"], ["velocidade", "speed"], ["fug(ir|a)|escapar", "escape"], ["persegu(ir|icao)", "chase run from"],
  ["quebra ?cabecas?", "puzzle"], ["perguntas?|adivinh(ar|e|a)", "quiz guess"], ["desenh(ar|o)", "draw drawing"], ["musica|ritmo", "music rhythm"], ["cartas?", "cards"], ["xadrez", "chess"], ["torres?", "tower"], ["escalar|subir|montanhas?", "climb climbing"],
  ["sorte|sorteio", "rng luck roll"], ["raridades?|rar[oa]s?", "rarity"], ["cliques?|clicar", "clicker click"], ["ocioso", "idle offline earnings"], ["coleciona(r|veis)|colecao", "collect collection"], ["fundir|juntar iguais", "merge"], ["evolu(ir|cao)", "evolution evolve"],
  ["limpar|limpeza|satisfatorio|relaxante", "clean satisfying asmr"], ["anomalias?", "anomaly"], ["detetive|assassino|misterio|impostor", "murder mystery detective"], ["natal", "christmas"], ["halloween", "halloween"],
  ["melhorias?|melhorar", "upgrades"], ["chef(ao|oes)", "boss"], ["ondas?|hordas?", "waves"], ["missoes|missao", "quests"], ["fabricar|criar itens", "crafting craft"], ["base", "your base"], ["habilidades?|poderes", "abilities powers"], ["personagens?", "characters"],
  ["historia|capitulos?", "story chapter"], ["ranking|placar", "leaderboard"], ["ranqueada?", "ranked"], ["renascer|renascimento", "rebirth"], ["mutac(ao|oes)", "mutations"], ["personaliza(r|cao)|decorar", "customize decorate"], ["voz", "voice chat"], ["rodadas?|partidas?", "rounds"], ["codigos?", "codes"],
] as [string, string][]).map(([pt, en]) => [new RegExp(`(?<= )(?:${pt})(?= )`, "g"), en]);

/** Texto normalizado, com os termos em português trocados pelos equivalentes em inglês. */
export function translateIdea(text: string): string {
  return WORDS.reduce((out, [pattern, english]) => out.replace(pattern, english), ` ${normalizeText(text)} `).replace(/\s+/g, " ").trim();
}

/** Primeira leitura de uma ideia: a pessoa confere e corrige na tela. */
export function readIdea(text: string): Idea {
  const english = translateIdea(text);
  const found = classify({ name: english, description: english, genreL1: null, genreL2: null });
  return { genre: found.genres[0]?.tag ?? null, theme: found.themes[0]?.tag ?? null, mechanics: found.mechanics.slice(0, 5).map((m) => m.tag) };
}

export interface Scope {
  games: number;
  median: number | null;
  top3Share: number | null;
  /** Jogos de 14 a 180 dias e quantos deles seguram o corte de tração. */
  entrants: number;
  entrantsOk: number;
  entrantRate: number | null;
  /** Nascidos nos últimos 30 dias: a concorrência que está chegando. */
  born30: number;
  g7: number | null;
}

const ccu = (r: GameRow) => r.avg24 ?? r.ccu ?? 0;
const entrant = (r: GameRow) => r.ageDays >= 14 && r.ageDays <= 180;
const rate = (ok: number, n: number, min: number) => (n >= min ? ok / n : null);

export function measure(rows: readonly GameRow[]): Scope {
  const active = rows.filter((r) => (r.ccu ?? 0) >= ACTIVE).sort((a, b) => ccu(b) - ccu(a));
  const total = active.reduce((s, r) => s + ccu(r), 0);
  const born = active.filter(entrant);
  const ok = born.filter((r) => ccu(r) >= TRACTION_CCU).length;
  const growth = active.flatMap((r) => (r.g7 == null ? [] : [r.g7]));
  return {
    games: active.length, median: median(active.map(ccu)), top3Share: active.length >= 4 && total > 0 ? active.slice(0, 3).reduce((s, r) => s + ccu(r), 0) / total : null,
    entrants: born.length, entrantsOk: ok, entrantRate: rate(ok, born.length, 5), born30: active.filter((r) => r.ageDays <= 30).length,
    g7: growth.length >= 5 ? median(growth) : null,
  };
}

export type Reading = "aberto" | "disputado" | "dificil" | "sem-exemplos";
export interface IdeaStudy {
  market: Scope;
  genre: Scope | null;
  /** Gênero e tema juntos. Nulo quando a ideia não tem os dois. */
  mix: Scope | null;
  reading: Reading;
  /** O recorte que sustenta a leitura. */
  basis: "mistura" | "genero" | null;
  pros: string[];
  cons: string[];
  similar: { id: number; shared: string[] }[];
}

const num = (v: number) => Math.round(v).toLocaleString("pt-BR");
const pct = (v: number) => `${Math.round(v * 100)}%`;
const change = (v: number) => {
  const points = Math.round(v * 100);
  return `${points < 0 ? "−" : points > 0 ? "+" : ""}${Math.abs(points)}%`;
};
const ENOUGH = 8;

export function studyIdea(rows: readonly GameRow[], idea: Idea): IdeaStudy {
  const market = measure(rows);
  const inside = idea.genre ? rows.filter((r) => inGenre(r, idea.genre!)) : [];
  const genre = idea.genre ? measure(inside) : null;
  const together = idea.genre && idea.theme ? inside.filter((r) => r.themes.includes(idea.theme!)) : null;
  const mix = together ? measure(together) : null;

  const basis = mix && mix.games >= ENOUGH ? "mistura" : genre && genre.games >= ENOUGH ? "genero" : null;
  const scope = basis === "mistura" ? mix : basis === "genero" ? genre : null;
  const where = basis === "mistura" ? "nesta mistura" : "neste gênero";
  const pros: string[] = [];
  const cons: string[] = [];

  if (scope && scope.median != null && market.median != null) {
    if (scope.median >= market.median * 1.25) pros.push(`O jogo mediano ${where} segura ${num(scope.median)} jogadores, contra ${num(market.median)} na base inteira.`);
    else if (scope.median <= market.median * 0.8) cons.push(`O jogo mediano ${where} segura só ${num(scope.median)} jogadores, contra ${num(market.median)} na base inteira.`);
  }
  if (scope?.entrantRate != null && market.entrantRate != null) {
    const text = `${scope.entrantsOk} das ${scope.entrants} estreias de 14 a 180 dias ${where} passam de ${TRACTION_CCU} jogadores (${pct(scope.entrantRate)}; na base, ${pct(market.entrantRate)}).`;
    if (scope.entrantRate >= market.entrantRate * 1.15) pros.push(text);
    else if (scope.entrantRate <= market.entrantRate * 0.8) cons.push(text);
  }
  if (scope?.top3Share != null) {
    if (scope.top3Share <= 0.45) pros.push(`O público não está preso: os 3 maiores têm ${pct(scope.top3Share)}.`);
    else if (scope.top3Share >= 0.8) cons.push(`Os 3 maiores têm ${pct(scope.top3Share)} do público. Sobra pouco para quem chega.`);
  }
  if (scope?.g7 != null && market.g7 != null) {
    // Férias e fim de semana mexem com todos: só conta o que foge do resto da base.
    const text = `Em 7 dias, o jogo típico ${where} variou ${change(scope.g7)}. Na base inteira, ${change(market.g7)}.`;
    if (scope.g7 - market.g7 >= 0.05) pros.push(text);
    else if (scope.g7 - market.g7 <= -0.05) cons.push(text);
  }
  if (scope && scope.born30 >= 5 && scope.born30 / scope.games >= 0.2) cons.push(`${scope.born30} dos ${scope.games} jogos ativos ${where} nasceram nos últimos 30 dias. A cópia está acelerada.`);
  if (mix && mix.games < ENOUGH) {
    cons.push(mix.games === 0
      ? "Nenhum jogo ativo da base junta esse gênero e esse tema. Pode ser espaço livre ou falta de interesse."
      : `Só ${mix.games} ${mix.games === 1 ? "jogo ativo junta" : "jogos ativos juntam"} esse gênero e esse tema. É pouco para medir, então a leitura usa o gênero inteiro.`);
  }

  let reading: Reading = "sem-exemplos";
  if (scope) {
    const better = scope.entrantRate != null && market.entrantRate != null ? scope.entrantRate / Math.max(market.entrantRate, 0.01) : 1;
    const held = scope.top3Share ?? 0;
    reading = better >= 1.1 && held < 0.65 ? "aberto" : better <= 0.75 || held >= 0.85 ? "dificil" : "disputado";
  }

  const wanted = [...(idea.theme ? [idea.theme] : []), ...idea.mechanics];
  const similar = rows.flatMap((r) => {
    const same = idea.genre ? inGenre(r, idea.genre) : false;
    const near = same || (idea.genre != null && r.genres.some((g) => familyOf(g) === familyOf(idea.genre!)));
    const shared = wanted.filter((t) => r.themes.includes(t) || r.mechanics.includes(t));
    const score = (same ? 3 : near ? 1 : 0) + (idea.theme && r.themes.includes(idea.theme) ? 2 : 0) + shared.length * 0.6;
    return (idea.genre ? near : shared.length > 0) && shared.length + (same ? 1 : 0) >= Math.min(2, wanted.length + 1) ? [{ id: r.id, shared, score: score + Math.log10(ccu(r) + 1) * 0.35 }] : [];
  }).sort((a, b) => b.score - a.score).slice(0, 12).map(({ id, shared }) => ({ id, shared }));

  return { market, genre, mix, reading, basis, pros, cons, similar };
}

/** Jogos que já usam o nome pensado ou parte marcante dele. */
export function nameClashes(rows: readonly GameRow[], name: string): GameRow[] {
  const query = normalizeText(name);
  if (query.length < 3) return [];
  return rows.map((r) => ({ r, s: textScore(r, query) })).filter((x) => x.s >= 40).sort((a, b) => b.s - a.s || (b.r.ccu ?? 0) - (a.r.ccu ?? 0)).slice(0, 6).map((x) => x.r);
}

export interface Pairing {
  tag: string;
  label: string;
  scope: Scope;
  /** Taxa de estreias que vingam puxada para a do gênero quando há poucos exemplos. */
  score: number;
}

/** Temas que aparecem junto do gênero, dos que mais sustentam estreias aos que menos sustentam. */
export function themePairings(rows: readonly GameRow[], genre: string): Pairing[] {
  const inside = rows.filter((r) => inGenre(r, genre));
  const base = measure(inside).entrantRate ?? measure(rows).entrantRate ?? 0.3;
  const weight = 8;
  return THEMES.map((t) => {
    const scope = measure(inside.filter((r) => r.themes.includes(t.id)));
    return { tag: t.id, label: t.label, scope, score: (scope.entrantsOk + weight * base) / (scope.entrants + weight) };
  }).filter((p) => p.scope.games >= 3).sort((a, b) => b.score - a.score || b.scope.games - a.scope.games);
}

export interface MechanicLift {
  tag: string;
  label: string;
  winners: number;
  others: number;
  diff: number;
  lo: number;
  hi: number;
  sure: boolean;
}

/** Idades comparáveis: jogo velho só é comparado com jogo velho. */
const AGES = [90, 365, 1095, Infinity];

/** Os 25% maiores de cada faixa de idade, dentro do gênero, contra o resto da mesma faixa. */
export function winnersOf(rows: readonly GameRow[], genre: string): { winners: GameRow[]; others: GameRow[] } {
  const active = rows.filter((r) => inGenre(r, genre) && (r.ccu ?? 0) >= ACTIVE && r.ageDays >= 14);
  const winners: GameRow[] = [];
  const others: GameRow[] = [];
  let from = 0;
  for (const to of AGES) {
    const band = active.filter((r) => r.ageDays >= from && r.ageDays < to).sort((a, b) => ccu(b) - ccu(a));
    const cut = Math.round(band.length / 4);
    winners.push(...band.slice(0, cut));
    others.push(...band.slice(cut));
    from = to;
  }
  return { winners, others };
}

export function mechanicLifts(rows: readonly GameRow[], genre: string): MechanicLift[] {
  const { winners, others } = winnersOf(rows, genre);
  if (winners.length < 8) return [];
  return MECHANICS.map((m) => {
    const w = winners.filter((r) => r.mechanics.includes(m.id)).length;
    const o = others.filter((r) => r.mechanics.includes(m.id)).length;
    const d = proportionDiff(w, winners.length, o, others.length);
    return { tag: m.id, label: m.label, winners: w / winners.length, others: o / Math.max(others.length, 1), ...d, sure: d.lo > 0 || d.hi < 0, n: w + o };
  }).filter((m) => m.n >= 5).sort((a, b) => b.diff - a.diff).map(({ n: _n, ...m }) => m);
}

export interface Standing {
  key: string;
  label: string;
  value: number;
  median: number;
  /** Posição de 0 a 1 entre os jogos comparados. */
  p: number;
  unit: "jogadores" | "%" | "min" | "x" | "crescimento" | "dias" | "por mil";
}
export interface Checkup {
  /** Gênero ou família usada na comparação. */
  scope: string;
  peers: number;
  standings: Standing[];
}

/** Onde o jogo está dentro do próprio gênero, medida por medida. */
export function checkup(rows: readonly GameRow[], row: GameRow, now: number): Checkup | null {
  if (!row.genre) return null;
  const pool = (tag: string) => rows.filter((r) => inGenre(r, tag) && (r.ccu ?? 0) >= ACTIVE);
  const own = pool(row.genre);
  const scope = own.length >= 12 || isFamily(row.genre) ? row.genre : familyOf(row.genre);
  const peers = scope === row.genre ? own : pool(scope);
  if (peers.length < 12) return null;
  const measures: [string, string, Standing["unit"], (r: GameRow) => number | null, boolean?][] = [
    ["publico", "Jogadores", "jogadores", (r) => r.avg24 ?? r.ccu],
    ["crescimento", "Crescimento em 7 dias", "crescimento", (r) => r.g7 ?? r.g24],
    ["aprovacao", "Aprovação", "%", (r) => r.likePct],
    ["favoritos", "Favoritos por mil visitas", "por mil", (r) => (r.favorites != null && r.visits != null && r.visits >= 1000 ? (r.favorites / r.visits) * 1000 : null)],
    ["sessao", "Tempo por visita", "min", (r) => r.session],
    ["ritmo", "Visitas de hoje contra a média da vida", "x", (r) => r.accel],
    ["atualizacao", "Dias desde a última atualização", "dias", (r) => (now - r.updated) / DAY, true],
  ];
  const standings = measures.flatMap(([key, label, unit, pick, lower]) => {
    const value = pick(row);
    if (value == null) return [];
    const known = peers.flatMap((r) => pick(r) ?? []);
    if (known.length < 12) return [];
    const p = percentileRanker(known)(value);
    return [{ key, label, unit, value, median: median(known)!, p: lower ? 1 - p : p }];
  });
  return { scope, peers: peers.length, standings };
}
