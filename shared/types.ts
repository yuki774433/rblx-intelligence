/** Contratos de dados compartilhados entre servidor, exportador estático e interface. */

/**
 * Origem de cada número mostrado na plataforma.
 * - verified: lido diretamente da API pública do Roblox.
 * - calculated: conta determinística feita sobre dados verificados.
 * - analysis: texto ou conclusão gerada automaticamente (regras ou IA).
 * - hypothesis: previsão ou aposta; pode estar errada.
 * - imported: medição real feita por terceiros e importada com crédito.
 */
export type Provenance = "verified" | "calculated" | "analysis" | "hypothesis" | "imported";

export type Stage = "nascente" | "ascendente" | "pico" | "estavel" | "queda" | "consolidado" | "indefinido";

/** Linha do catálogo em memória: tudo que é preciso para buscar, filtrar e ordenar. */
export interface GameRow {
  id: number;
  placeId: number;
  name: string;
  creator: string;
  creatorId: number;
  creatorType: "User" | "Group";
  verified: boolean;
  icon: string | null;
  /** Gênero principal na taxonomia da plataforma (calculado). */
  genre: string | null;
  /** Família do gênero principal. */
  family: string | null;
  genres: string[];
  themes: string[];
  mechanics: string[];
  /** Gênero e subgênero oficiais do Roblox (verificados). */
  og1: string | null;
  og2: string | null;
  created: number;
  updated: number;
  maxPlayers: number | null;
  price: number | null;

  ccu: number | null;
  visits: number | null;
  favorites: number | null;
  up: number | null;
  down: number | null;
  likePct: number | null;
  /** Maior CCU observado pela nossa coleta. */
  peak: number | null;
  peakAt: number | null;
  /** Maior média ou pico diário em histórico importado de terceiros. */
  importedPeak: number | null;
  importedPeakDay: number | null;

  ageDays: number;
  /** Média de CCU nas últimas 24 h. */
  avg24: number | null;
  /** Crescimento em horas pareadas: últimas 24 h contra as 24 h anteriores. */
  g24: number | null;
  /** Últimos 7 dias contra os 7 dias anteriores. */
  g7: number | null;
  g30: number | null;
  /** Variação desde a primeira leitura, usada enquanto não há 24 h de histórico. */
  gFirst: number | null;
  gFirstHours: number | null;
  visits24: number | null;
  visits7: number | null;
  /** Visitas por dia na vida inteira do jogo. */
  vpd: number | null;
  /** Aceleração: ritmo atual de visitas dividido pelo ritmo médio da vida do jogo. */
  accel: number | null;
  /** Minutos médios por visita, estimados pela Lei de Little. */
  session: number | null;
  /** Calor: percentil (0 a 100) de jogadores agora em relação às visitas diárias da vida toda. */
  heat: number | null;
  /** Pontuação composta de tração, 0 a 100. */
  momentum: number | null;
  stage: Stage;
  /** Em quantas listas oficiais de descoberta o jogo apareceu na última coleta. */
  charts: number;
  spark: number[] | null;
  firstSeen: number;
  lastAt: number | null;
  historySource: "own" | "own+imported" | "none";
  /** O crescimento mostrado usa o histórico importado porque o próprio ainda é curto. */
  gImported: boolean;
}

export interface HistoryPoint {
  t: number;
  avg: number;
  min: number | null;
  max: number | null;
  visits: number | null;
  favorites?: number | null;
  /** Só nos resumos diários: leituras do dia no histórico importado, horas com leitura no nosso. */
  readings?: number;
}

export interface GameHistory {
  id: number;
  range: string;
  resolution: "raw" | "hour" | "day";
  own: HistoryPoint[];
  imported: { source: string; url: string; points: HistoryPoint[] } | null;
}

export interface Insight {
  kind: "forca" | "risco" | "contexto" | "hipotese";
  title: string;
  detail: string;
  provenance: Provenance;
}

export interface ChangeEvent {
  t: number;
  field: string;
  from: string | null;
  to: string | null;
}

export interface TagEvidence {
  tag: string;
  kind: "genre" | "theme" | "mechanic";
  score: number;
  evidence: string;
}

/** Leitura avulsa feita antes de esta coleta existir. */
export interface EarlierReading {
  t: number;
  ccu: number;
  visits: number;
  favorites: number;
  up: number;
  down: number;
}

export interface GameDetail {
  row: GameRow;
  description: string;
  thumbs: string[];
  tags: TagEvidence[];
  insights: Insight[];
  similar: number[];
  sameCreator: number[];
  changes: ChangeEvent[];
  chartHistory: { sort: string; label: string; bestRank: number; lastRank: number; firstSeen: number; lastSeen: number }[];
  genreRank: { tag: string; rank: number; total: number } | null;
  passes: { count: number; median: number | null; min: number | null; max: number | null; checkedAt: number } | null;
  hourly: (number | null)[] | null;
  earlier: EarlierReading | null;
}

export interface GenreStats {
  tag: string;
  parent: string | null;
  label: string;
  description: string;
  games: number;
  active: number;
  ccu: number;
  share: number;
  medianCcu: number | null;
  p75Ccu: number | null;
  p90Ccu: number | null;
  top1Share: number | null;
  top3Share: number | null;
  /** Número efetivo de concorrentes (1 / HHI). */
  effective: number | null;
  likePct: number | null;
  session: number | null;
  g24: number | null;
  g7: number | null;
  panel24: number;
  panel7: number;
  new90: number;
  new90Share: number | null;
  /** Fração dos jogos criados nos últimos 180 dias que passaram do corte de tração. */
  entrantSuccess: number | null;
  entrantCount: number;
  /** Parte do CCU em jogos com menos de 90 dias dividida pela parte no mercado todo. */
  novelty: number | null;
  /** Parte do CCU em jogos com mais de 1 ano. */
  durability: number | null;
  medianAgeTop: number | null;
  saturation: number | null;
  opportunity: number | null;
  components: { demand: number; entry: number; openness: number; growth: number; engagement: number } | null;
  verdict: "oportunidade" | "aquecido" | "disputado" | "saturado" | "nicho" | "amostra-pequena";
  confidence: "alta" | "media" | "baixa";
  top: number[];
}

export interface TagLift {
  tag: string;
  kind: "genre" | "theme" | "mechanic" | "trait";
  label: string;
  winners: number;
  losers: number;
  pWin: number;
  pLose: number;
  /** Diferença em pontos percentuais e intervalo de 95%. */
  diff: number;
  lo: number;
  hi: number;
  significant: boolean;
}

export interface Combo {
  parts: string[];
  games: number;
  ccu: number;
  medianCcu: number;
  winRate: number;
  lift: number;
  top: number[];
}

export interface NamePattern {
  pattern: string;
  example: string;
  games: number;
  creators: number;
  ccu: number;
  medianCcu: number;
  medianAgeDays: number;
  newShare: number;
  lift: number;
  firstCreated: number;
  byMonth: { m: string; n: number }[];
  leader: number;
  leaderShare: number;
  phase: "surgindo" | "acelerando" | "lotado" | "esfriando";
  top: number[];
}

export interface GapCell {
  genre: string;
  theme: string;
  games: number;
  ccu: number;
  medianCcu: number | null;
  best: number | null;
}

export interface Opportunity {
  id: string;
  title: string;
  tag: string;
  theme: string | null;
  score: number;
  why: string[];
  risks: string[];
  confidence: "alta" | "media" | "baixa";
  examples: number[];
}

export interface TrendEpisode {
  tag: string;
  label: string;
  started: number;
  peakDay: number;
  ended: number | null;
  days: number;
  peakGrowth: number;
}

export interface Overview {
  generatedAt: number;
  totals: { games: number; active: number; ccu: number; visits24: number | null; newGames7: number; creators: number; genres: number };
  /** Soma de jogadores de uma cesta fixa de jogos, hora a hora. */
  market: { t: number; ccu: number }[];
  marketPanel: number;
  /** Mesma ideia, dia a dia, usando o histórico importado de terceiros. */
  marketLong: { t: number; ccu: number }[];
  marketLongPanel: number;
  g24: number | null;
  g7: number | null;
  panel24: number;
  panel7: number;
  gainers: number[];
  losers: number[];
  emerging: number[];
  spikes: { id: number; ratio: number; now: number; usual: number; at: number }[];
  concentration: { top10: number; top50: number; top100: number; rest: number };
  ageMix: { bucket: string; games: number; ccu: number }[];
  ccuBuckets: { label: string; games: number; ccu: number }[];
  hourOfDay: { h: number; ratio: number }[] | null;
}

/** Movimento de um gênero, tema ou mecânica, sempre sobre a mesma cesta de jogos. */
export interface TagMove {
  tag: string;
  kind: "genre" | "theme" | "mechanic";
  label: string;
  games: number;
  ccu: number;
  medianCcu: number;
  g24: number | null;
  g7: number | null;
  panel: number;
  novelty: number | null;
  new90: number;
  entrantSuccess: number | null;
  /** Nota de 0 a 100 usada só para ordenar o que está subindo. */
  heat: number;
  top: number[];
}

export interface Trends {
  generatedAt: number;
  emerging: number[];
  moves: TagMove[];
  patterns: NamePattern[];
  episodes: TrendEpisode[];
  lifetimes: { tag: string; label: string; medianDaysAboveHalf: number | null; finished: number; games: number; durability: number | null; medianAgeTop: number | null }[];
  creationWaves: { tag: string; label: string; months: { m: string; n: number }[] }[];
  tagSeries: { tag: string; label: string; games: number; points: [number, number][] }[];
  /** Ganho de visitas desde as leituras antigas guardadas no repositório. */
  since: { from: number; games: number; gained: VisitGain[]; growth: VisitGain[] } | null;
}

export interface VisitGain {
  id: number;
  from: number;
  gained: number;
  perDay: number;
  growth: number;
}

export interface MarketReport {
  generatedAt: number;
  cohort: { winners: number; losers: number; rule: string; minAgeDays: number };
  lifts: TagLift[];
  combos: Combo[];
  gaps: { genres: string[]; themes: string[]; cells: GapCell[] };
  opportunities: Opportunity[];
  underserved: string[];
  saturated: string[];
  updateCadence: { bucket: string; games: number; medianCcu: number | null; winRate: number | null }[];
  serverSize: { bucket: string; games: number; medianCcu: number | null; winRate: number | null }[];
  creatorType: { bucket: string; games: number; medianCcu: number | null; winRate: number | null }[];
  pricing: { bucket: string; games: number; medianCcu: number | null; winRate: number | null }[];
  likeBuckets: { bucket: string; games: number; medianCcu: number | null; winRate: number | null }[];
  topCreators: { id: number; type: "User" | "Group"; name: string; games: number; ccu: number; hits: number; top: number[] }[];
}

export interface AiReport {
  id: string;
  createdAt: number;
  model: string;
  title: string;
  basedOn: string;
  sections: { heading: string; body: string; provenance: Provenance }[];
}

export interface RunInfo {
  id: number;
  kind: string;
  startedAt: number;
  finishedAt: number | null;
  status: "running" | "ok" | "partial" | "failed";
  requests: number;
  errors: number;
  throttled: number;
  items: number;
  note: string | null;
}

export interface Meta {
  name: string;
  version: string;
  mode: "live" | "static";
  /** true somente no banco de testes; a interface mostra um aviso fixo. */
  synthetic: boolean;
  now: number;
  lastSnapshotAt: number | null;
  firstSnapshotAt: number | null;
  analysisAt: number | null;
  coverageHours: number;
  coverageDays: number;
  games: number;
  activeGames: number;
  snapshots: number;
  daily: number;
  importedDays: number;
  importedGames: number;
  dbBytes: number;
  sources: { id: string; label: string; url: string; role: string; provenance: Provenance }[];
  tiers: { tier: number; label: string; everyMinutes: number; games: number; overdue: number }[];
  runs: RunInfo[];
  growthReady: { h24: boolean; d7: boolean; d30: boolean };
  staleAfterMinutes: number;
}

export type SortKey =
  | "ccu" | "avg24" | "g24" | "g7" | "g30" | "visits" | "visits24" | "vpd" | "favorites"
  | "likePct" | "momentum" | "heat" | "peak" | "created" | "updated" | "ageDays" | "session" | "accel" | "name";

export interface GameQuery {
  q?: string;
  genre?: string;
  /** Inclui jogos em que o gênero é secundário. */
  wide?: boolean;
  theme?: string;
  mechanic?: string;
  og1?: string;
  stage?: string;
  creator?: number;
  minCcu?: number;
  maxCcu?: number;
  maxAge?: number;
  minAge?: number;
  minLike?: number;
  ids?: number[];
  sort?: SortKey;
  dir?: "asc" | "desc";
  page?: number;
  size?: number;
}

export interface GamePage {
  total: number;
  page: number;
  size: number;
  rows: GameRow[];
  sumCcu: number;
}
