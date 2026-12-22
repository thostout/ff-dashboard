// db.ts — opens the SQLite database and makes sure our tables exist.
//
// SQLite = a whole database stored in ONE file (server/data/ff.sqlite).
// No separate database server to install or run. Node has it built in
// (`node:sqlite`), just like Python's built-in `import sqlite3`.
//
// The table design ("schema") mirrors the types in league.ts:
//   teams        one row per fantasy team
//   players      one row per NFL player on any roster
//   roster_slots one row per (team, player) pair: "player X is on team Y"
//   pro_teams    one row per real NFL team, with its bye week
//   pro_games    one row per NFL team per week: opponent + kickoff time
//   refreshes    a log of every `npm run refresh`, success or failure
//   (Steps 6-7.5 add player_stats, lineup_slots, free_agents, trending,
//    sleeper_players, meta and player_news; each is explained where it's created.)
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Default location: server/data/ff.sqlite. `import.meta.url` is THIS file's
// location (server/src/db.ts), so "../data/..." is resolved from here, no
// matter which folder you run the command from.
// (Python analogy: Path(__file__).parent / "../data/ff.sqlite")
export const DEFAULT_DB_PATH = fileURLToPath(new URL("../data/ff.sqlite", import.meta.url));

// The schema, written in SQL (the language databases use).
// `CREATE TABLE IF NOT EXISTS` makes this safe to run every time we open
// the database: it only creates tables that are missing.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS teams (
    id     INTEGER PRIMARY KEY,   -- ESPN's team id; PRIMARY KEY = unique, one row per id
    name   TEXT NOT NULL,         -- NOT NULL = this column must always have a value
    abbrev TEXT
  );

  CREATE TABLE IF NOT EXISTS players (
    id            INTEGER PRIMARY KEY,  -- ESPN's player id
    full_name     TEXT NOT NULL,
    position      TEXT,                 -- "QB", "RB", ... (NULL if unknown)
    pro_team_id   INTEGER,              -- real NFL team, for bye weeks (Step 5)
    injury_status TEXT                  -- "ACTIVE", "OUT", ... (Step 5.5)
  );

  CREATE TABLE IF NOT EXISTS roster_slots (
    -- REFERENCES = "foreign key": must match an existing teams.id / players.id.
    -- The database itself rejects a slot pointing at a team that doesn't exist.
    team_id        INTEGER NOT NULL REFERENCES teams(id),
    player_id      INTEGER NOT NULL REFERENCES players(id),
    lineup_slot_id INTEGER,            -- ESPN's lineup slot (starter/bench/IR...)
    -- A pair as the primary key: the same player can't be on the same team twice.
    PRIMARY KEY (team_id, player_id)
  );

  -- Real NFL teams ("pro teams" in ESPN's terms), added in Step 5.
  -- players.pro_team_id matches pro_teams.id, so a JOIN gives each
  -- player's NFL team and bye week.
  CREATE TABLE IF NOT EXISTS pro_teams (
    id       INTEGER PRIMARY KEY,  -- ESPN's NFL team id (e.g. 22)
    abbrev   TEXT NOT NULL,        -- "ARI"
    name     TEXT NOT NULL,        -- "Cardinals"
    bye_week INTEGER               -- NULL if unknown
  );

  -- Every NFL game, one row per team per week (Step 5.5). No row for a
  -- (team, week) = that team is on bye that week.
  CREATE TABLE IF NOT EXISTS pro_games (
    pro_team_id INTEGER NOT NULL REFERENCES pro_teams(id),
    week        INTEGER NOT NULL,
    opponent_id INTEGER NOT NULL REFERENCES pro_teams(id),
    is_home     INTEGER NOT NULL,  -- 1 = home, 0 = away (SQLite has no true/false)
    kickoff     TEXT NOT NULL,     -- ISO time, e.g. "2026-12-06T18:00:00.000Z"
    PRIMARY KEY (pro_team_id, week)
  );

  -- Step 6: the numbers the valuation needs, one row per player.
  -- A SEPARATE table instead of new columns on players: CREATE TABLE IF NOT
  -- EXISTS can add a missing table to your existing database file, but it
  -- can't add columns to a table that's already there. So no "migration"
  -- step is needed. REAL = a decimal number (SQLite's float).
  CREATE TABLE IF NOT EXISTS player_stats (
    player_id      INTEGER PRIMARY KEY REFERENCES players(id),  -- one row per player
    season_points  REAL,     -- actual fantasy points this season (NULL = unknown)
    games_played   INTEGER,
    ros_projected  REAL,     -- ESPN's projection for the rest of the season
    week_projected REAL      -- ESPN's projection for the current week
  );

  -- How many of each lineup slot every team starts with (Step 6), e.g.
  -- slot 2 (RB) -> 2, slot 23 (FLEX) -> 1. Same for every team in the league.
  CREATE TABLE IF NOT EXISTS lineup_slots (
    slot_id INTEGER PRIMARY KEY,
    count   INTEGER NOT NULL
  );

  -- Step 7: players you could pick up. Their name/position live in players
  -- and their numbers in player_stats, like everyone else; this table only
  -- marks WHO is available. (Rostered players are in roster_slots instead.)
  CREATE TABLE IF NOT EXISTS free_agents (
    player_id     INTEGER PRIMARY KEY REFERENCES players(id),
    status        TEXT NOT NULL,   -- "FREEAGENT" (add now) or "WAIVERS" (claim, clears later)
    waiver_date   TEXT,            -- ISO time waivers clear, NULL for free agents
    percent_owned REAL             -- % of ESPN leagues that roster him
  );

  -- Step 7.5: the crowd signal. How many people on Sleeper (another fantasy
  -- site) added / dropped each player in the last 24 hours. Keyed by OUR
  -- (ESPN) player id: sleeperMatch.ts already translated Sleeper's ids.
  -- Rebuilt on every refresh, like free_agents.
  CREATE TABLE IF NOT EXISTS trending (
    player_id INTEGER PRIMARY KEY REFERENCES players(id),
    adds      INTEGER NOT NULL,  -- 0 = not on the top-adds list
    drops     INTEGER NOT NULL   -- 0 = not on the top-drops list
  );

  -- Step 7.5: our cached copy of Sleeper's player list, slimmed down to what
  -- matching needs. Sleeper's full list is 14 MB and they ask apps to fetch it
  -- at most once a day, so refreshData.ts reuses this copy for 24 hours.
  -- Deliberately NOT linked to players: it's Sleeper's data, kept separately.
  CREATE TABLE IF NOT EXISTS sleeper_players (
    sleeper_id TEXT PRIMARY KEY,  -- "12472", or "GB" for a defense
    name_key   TEXT NOT NULL,     -- cleaned name, e.g. "raheim sanders"
    position   TEXT NOT NULL,     -- ESPN spelling: "RB", "D/ST", ...
    team       TEXT               -- ESPN spelling: "CLE", "WSH"; NULL = no team
  );

  -- Step 7.5: a tiny key -> value store for single facts that don't deserve a
  -- whole table. (Python analogy: a dict saved to disk.) Keys used:
  --   sleeper_players_fetched_at  when sleeper_players was last downloaded
  --   trending_updated_at         when trending last updated OK (missing = the
  --                               last refresh couldn't reach Sleeper)
  CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  -- Step 9: recent news about the players on YOUR roster (ESPN's free feed).
  -- Headlines and links only, never article text. One article can be about
  -- two players, so the key is the PAIR (article, player). Rebuilt on every
  -- refresh, like trending.
  CREATE TABLE IF NOT EXISTS player_news (
    id        INTEGER NOT NULL,                      -- ESPN's article id
    player_id INTEGER NOT NULL REFERENCES players(id),
    kind      TEXT NOT NULL,                         -- "ESPN", "RotoWire" or "Video"
    headline  TEXT NOT NULL,
    published TEXT NOT NULL,                         -- ISO time
    url       TEXT NOT NULL,                         -- article, or the player's ESPN page
    PRIMARY KEY (id, player_id)
  );

  CREATE TABLE IF NOT EXISTS refreshes (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,  -- 1, 2, 3... assigned automatically
    started_at     TEXT NOT NULL,     -- ISO time string, e.g. "2026-12-06T20:15:00.000Z"
    finished_at    TEXT,
    ok             INTEGER NOT NULL,  -- SQLite has no true/false: 1 = success, 0 = failure
    error          TEXT,              -- what went wrong, if ok = 0
    scoring_period INTEGER            -- which NFL week the data was from
  );
`;

// Opens (or creates) the database at `path` and ensures the tables exist.
// Pass ":memory:" for a throwaway database that lives only in RAM; the tests
// use that so they never touch your real file.
export function openDb(path: string = DEFAULT_DB_PATH): DatabaseSync {
  if (path !== ":memory:") {
    // Create server/data/ if it doesn't exist yet (like `mkdir -p`,
    // or Python's os.makedirs(..., exist_ok=True)).
    mkdirSync(dirname(path), { recursive: true });
  }

  const db = new DatabaseSync(path);

  // PRAGMA = a SQLite settings command.
  // foreign_keys: SQLite only enforces REFERENCES if you turn this on.
  db.exec("PRAGMA foreign_keys = ON;");
  // WAL ("write-ahead log") mode lets the web server read while the refresh
  // script is writing, instead of one blocking the other.
  db.exec("PRAGMA journal_mode = WAL;");

  db.exec(SCHEMA);
  return db;
}
