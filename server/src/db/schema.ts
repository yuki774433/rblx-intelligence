/**
 * Migrações em ordem. Nunca edite uma migração já publicada: acrescente outra no fim.
 * Todos os horários são segundos Unix (UTC). Contadores ausentes ficam NULL, nunca zero.
 */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE games (
    universe_id     INTEGER PRIMARY KEY,
    root_place_id   INTEGER NOT NULL,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    creator_id      INTEGER,
    creator_name    TEXT NOT NULL DEFAULT '',
    creator_type    TEXT NOT NULL DEFAULT 'User',
    creator_verified INTEGER NOT NULL DEFAULT 0,
    genre_l1        TEXT,
    genre_l2        TEXT,
    max_players     INTEGER,
    price           INTEGER,
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL,
    icon_url        TEXT,
    thumbs          TEXT NOT NULL DEFAULT '[]',
    media_at        INTEGER,
    playing         INTEGER,
    visits          INTEGER,
    favorites       INTEGER,
    up_votes        INTEGER,
    down_votes      INTEGER,
    votes_at        INTEGER,
    peak_playing    INTEGER,
    peak_at         INTEGER,
    pass_count      INTEGER,
    pass_median     INTEGER,
    pass_min        INTEGER,
    pass_max        INTEGER,
    passes_at       INTEGER,
    tier            INTEGER NOT NULL DEFAULT 1,
    next_due_at     INTEGER NOT NULL DEFAULT 0,
    misses          INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'active',
    discovered_via  TEXT NOT NULL DEFAULT '',
    first_seen_at   INTEGER NOT NULL,
    first_playing   INTEGER,
    last_snapshot_at INTEGER,
    recs_at         INTEGER,
    classified_hash TEXT
  );
  CREATE INDEX games_due ON games(status, next_due_at);
  CREATE INDEX games_creator ON games(creator_type, creator_id);

  CREATE TABLE candidates (
    universe_id   INTEGER PRIMARY KEY,
    via           TEXT NOT NULL,
    found_at      INTEGER NOT NULL,
    hint_playing  INTEGER,
    attempts      INTEGER NOT NULL DEFAULT 0,
    rejected_at   INTEGER
  );

  CREATE TABLE snapshots (
    universe_id INTEGER NOT NULL,
    ts          INTEGER NOT NULL,
    playing     INTEGER NOT NULL,
    visits      INTEGER,
    favorites   INTEGER,
    up_votes    INTEGER,
    down_votes  INTEGER,
    PRIMARY KEY (universe_id, ts)
  ) WITHOUT ROWID;
  CREATE INDEX snapshots_ts ON snapshots(ts);

  CREATE TABLE hourly (
    universe_id INTEGER NOT NULL,
    hour        INTEGER NOT NULL,
    n           INTEGER NOT NULL,
    avg         REAL NOT NULL,
    min         INTEGER NOT NULL,
    max         INTEGER NOT NULL,
    visits      INTEGER,
    favorites   INTEGER,
    PRIMARY KEY (universe_id, hour)
  ) WITHOUT ROWID;
  CREATE INDEX hourly_hour ON hourly(hour);

  CREATE TABLE daily (
    universe_id INTEGER NOT NULL,
    day         INTEGER NOT NULL,
    hours       INTEGER NOT NULL,
    avg         REAL NOT NULL,
    min         INTEGER NOT NULL,
    max         INTEGER NOT NULL,
    visits      INTEGER,
    favorites   INTEGER,
    up_votes    INTEGER,
    down_votes  INTEGER,
    PRIMARY KEY (universe_id, day)
  ) WITHOUT ROWID;
  CREATE INDEX daily_day ON daily(day);

  CREATE TABLE imported_daily (
    source      TEXT NOT NULL,
    universe_id INTEGER NOT NULL,
    day         INTEGER NOT NULL,
    readings    INTEGER NOT NULL,
    avg         REAL NOT NULL,
    min         INTEGER,
    max         INTEGER,
    visits      INTEGER,
    PRIMARY KEY (universe_id, day, source)
  ) WITHOUT ROWID;
  CREATE TABLE imported_files (
    source     TEXT NOT NULL,
    day        INTEGER NOT NULL,
    fetched_at INTEGER NOT NULL,
    rows       INTEGER NOT NULL,
    PRIMARY KEY (source, day)
  ) WITHOUT ROWID;

  CREATE TABLE tags (
    universe_id INTEGER NOT NULL,
    tag         TEXT NOT NULL,
    kind        TEXT NOT NULL,
    score       REAL NOT NULL,
    evidence    TEXT NOT NULL,
    PRIMARY KEY (universe_id, kind, tag)
  ) WITHOUT ROWID;
  CREATE INDEX tags_tag ON tags(kind, tag);
  CREATE TABLE primary_genre (
    universe_id INTEGER PRIMARY KEY,
    tag         TEXT NOT NULL
  );

  CREATE TABLE charts (
    sort_id     TEXT PRIMARY KEY,
    label       TEXT NOT NULL,
    last_seen   INTEGER NOT NULL
  );
  CREATE TABLE chart_ranks (
    sort_id     TEXT NOT NULL,
    universe_id INTEGER NOT NULL,
    first_seen  INTEGER NOT NULL,
    last_seen   INTEGER NOT NULL,
    best_rank   INTEGER NOT NULL,
    last_rank   INTEGER NOT NULL,
    sightings   INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (sort_id, universe_id)
  ) WITHOUT ROWID;
  CREATE INDEX chart_ranks_game ON chart_ranks(universe_id);

  CREATE TABLE changes (
    id          INTEGER PRIMARY KEY,
    universe_id INTEGER NOT NULL,
    ts          INTEGER NOT NULL,
    field       TEXT NOT NULL,
    old         TEXT,
    new         TEXT
  );
  CREATE INDEX changes_game ON changes(universe_id, ts);

  CREATE TABLE tag_daily (
    day         INTEGER NOT NULL,
    tag         TEXT NOT NULL,
    games       INTEGER NOT NULL,
    ccu         REAL NOT NULL,
    growth      REAL,
    share       REAL,
    saturation  REAL,
    opportunity REAL,
    PRIMARY KEY (tag, day)
  ) WITHOUT ROWID;

  CREATE TABLE keyword_log (
    keyword     TEXT PRIMARY KEY,
    last_run    INTEGER NOT NULL,
    found       INTEGER NOT NULL,
    fresh       INTEGER NOT NULL
  ) WITHOUT ROWID;

  CREATE TABLE creators (
    creator_type TEXT NOT NULL,
    creator_id   INTEGER NOT NULL,
    checked_at   INTEGER NOT NULL,
    PRIMARY KEY (creator_type, creator_id)
  ) WITHOUT ROWID;

  CREATE TABLE runs (
    id          INTEGER PRIMARY KEY,
    kind        TEXT NOT NULL,
    started_at  INTEGER NOT NULL,
    finished_at INTEGER,
    status      TEXT NOT NULL,
    requests    INTEGER NOT NULL DEFAULT 0,
    errors      INTEGER NOT NULL DEFAULT 0,
    throttled   INTEGER NOT NULL DEFAULT 0,
    items       INTEGER NOT NULL DEFAULT 0,
    note        TEXT
  );

  CREATE TABLE documents (
    key         TEXT PRIMARY KEY,
    built_at    INTEGER NOT NULL,
    json        TEXT NOT NULL
  );
  CREATE TABLE meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
];
