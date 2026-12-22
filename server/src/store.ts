// store.ts — every read and write to the database goes through this file.
// Routes and the refresh script call these functions and never write SQL
// themselves, the same way only espn.ts talks to ESPN.
//
// Tested in store.test.ts with an in-memory database.
import type { DatabaseSync } from "node:sqlite";
import type { FreeAgentList, League, LineupSlotCount } from "./league.js";
import type { ProTeam, ProGame } from "./proTeams.js";
import type { SleeperPlayer, TrendingRow } from "./sleeperMatch.js";
import type { NewsItem } from "./news.js";

// Everything one `npm run refresh` saves, bundled into one object so callers
// name each part (Python analogy: keyword arguments) instead of relying on
// the order of a long argument list.
export type Snapshot = {
  league: League;
  proTeams: ProTeam[];
  proGames: ProGame[];
  // Step 7. Optional: if ESPN's free-agent request failed, the refresh still
  // saves everything else and simply stores no free agents.
  freeAgents?: FreeAgentList;
  // Step 7.5. Optional too: undefined = Sleeper couldn't be reached, which is
  // different from [] = Sleeper answered but nobody we know is trending.
  trending?: TrendingRow[];
  // Step 9. undefined = the news feed couldn't be reached at all.
  news?: NewsItem[];
};

// Where a player sits on your fantasy roster.
export type Slot = "starter" | "bench" | "ir";

// ESPN lineup slot ids -> Slot. Confirmed against a real roster:
// 9 starters + 7 on slot 20 = the 16 roster spots, + 1 on slot 21 = the IR spot.
//   20 = bench, 21 = IR (injured reserve). Every other id (QB=0, RB=2, WR=4,
//   TE=6, D/ST=16, K=17, FLEX=23, ...) is a starting lineup slot.
function slotKind(lineupSlotId: unknown): Slot {
  if (lineupSlotId === 21) return "ir";
  if (lineupSlotId === 20 || lineupSlotId === null) return "bench";
  return "starter";
}

// Sort order for display: starters, then bench, then IR.
const SLOT_ORDER: Record<Slot, number> = { starter: 0, bench: 1, ir: 2 };

// One player on your roster, with everything Steps 5 and 5.5 need.
export type RosterRow = {
  playerId: number; // ESPN's player id (Step 6: used to attach each player's value)
  name: string;
  position: string | null;
  nflTeam: string | null; // "ARI", or null if we don't know their NFL team
  byeWeek: number | null;
  slot: Slot;
  injuryStatus: string | null; // "ACTIVE", "QUESTIONABLE", "OUT", ... (null for D/ST)
  // This week's game. All null if no game (bye) or week unknown.
  opponent: string | null; // "SEA"
  isHome: boolean | null;
  kickoff: string | null; // ISO time
  // Step 7 (start/sit advice):
  lineupSlotId: number | null; // ESPN's exact slot: 0 QB, 2 RB, 4 WR, 23 FLEX, 20 bench...
  weekProjected: number | null; // ESPN's projected points THIS week (null = unknown)
  // Step 7.5: Sleeper adds/drops in the last 24h. null = not trending (or no data).
  adds: number | null;
  drops: number | null;
};

// Runs `fn` inside a TRANSACTION: either ALL of its writes are saved, or
// NONE are. If anything throws halfway, ROLLBACK undoes the partial work,
// so the database is never left half-updated.
// Python analogy: `with conn:` in sqlite3 does the same commit/rollback.
function inTransaction(db: DatabaseSync, fn: () => void): void {
  db.exec("BEGIN");
  try {
    fn();
    db.exec("COMMIT"); // make the changes permanent
  } catch (err) {
    db.exec("ROLLBACK"); // undo everything since BEGIN
    throw err; // re-raise so the caller still sees the error (Python: `raise`)
  }
}

// Replaces the stored league, NFL teams, and NFL games with a fresh snapshot,
// and logs a successful refresh. All in one transaction, so they always agree.
export function saveLeague(db: DatabaseSync, snapshot: Snapshot, startedAt: Date): void {
  // "Destructuring": pull the three parts out into their own variables.
  // Python analogy: league, pro_teams, pro_games = s.league, s.pro_teams, s.pro_games
  const { league, proTeams, proGames } = snapshot;
  const fa = snapshot.freeAgents ?? { players: [], stats: [], freeAgents: [] };

  // "Prepared statements": SQL with ? placeholders, filled in by .run(...).
  // NEVER build SQL by gluing strings together (`"... VALUES ('" + name + "')"`):
  // a name containing a quote would break the SQL, or worse, change what it
  // does ("SQL injection"). Placeholders keep data and code separate.
  // Python sqlite3 uses the exact same ? style.
  const insertTeam = db.prepare("INSERT INTO teams (id, name, abbrev) VALUES (?, ?, ?)");
  const insertPlayer = db.prepare(
    "INSERT INTO players (id, full_name, position, pro_team_id, injury_status) VALUES (?, ?, ?, ?, ?)",
  );
  const insertSlot = db.prepare(
    "INSERT INTO roster_slots (team_id, player_id, lineup_slot_id) VALUES (?, ?, ?)",
  );
  const insertProTeam = db.prepare(
    "INSERT INTO pro_teams (id, abbrev, name, bye_week) VALUES (?, ?, ?, ?)",
  );
  const insertProGame = db.prepare(
    "INSERT INTO pro_games (pro_team_id, week, opponent_id, is_home, kickoff) VALUES (?, ?, ?, ?, ?)",
  );
  const insertStats = db.prepare(
    "INSERT INTO player_stats (player_id, season_points, games_played, ros_projected, week_projected) VALUES (?, ?, ?, ?, ?)",
  );
  const insertLineupSlot = db.prepare("INSERT INTO lineup_slots (slot_id, count) VALUES (?, ?)");
  const insertFreeAgent = db.prepare(
    "INSERT INTO free_agents (player_id, status, waiver_date, percent_owned) VALUES (?, ?, ?, ?)",
  );
  const insertTrending = db.prepare("INSERT INTO trending (player_id, adds, drops) VALUES (?, ?, ?)");
  // OR IGNORE: if the same (article, player) pair comes twice, keep the first
  // instead of failing the whole refresh on the PRIMARY KEY.
  const insertNews = db.prepare(
    "INSERT OR IGNORE INTO player_news (id, player_id, kind, headline, published, url) VALUES (?, ?, ?, ?, ?, ?)",
  );

  inTransaction(db, () => {
    // Full replace: wipe the old snapshot, insert the new one.
    // Order matters because of the foreign keys: delete rows that POINT AT
    // other rows first (roster_slots -> players/teams, pro_games -> pro_teams).
    // (player_stats points at players too, so it goes before players.)
    db.exec(
      "DELETE FROM player_news; DELETE FROM trending; DELETE FROM roster_slots; DELETE FROM free_agents; DELETE FROM player_stats; DELETE FROM players; DELETE FROM teams;" +
        " DELETE FROM pro_games; DELETE FROM pro_teams; DELETE FROM lineup_slots;",
    );

    // Insert in the opposite order: rows being pointed AT go in first.
    for (const pt of proTeams) insertProTeam.run(pt.id, pt.abbrev, pt.name, pt.byeWeek);
    for (const g of proGames) {
      insertProGame.run(g.proTeamId, g.week, g.opponentId, g.isHome ? 1 : 0, g.kickoff);
    }

    for (const t of league.teams) insertTeam.run(t.id, t.name, t.abbrev);
    for (const p of league.players) {
      insertPlayer.run(p.id, p.fullName, p.position, p.proTeamId, p.injuryStatus);
    }
    for (const s of league.rosterSlots) insertSlot.run(s.teamId, s.playerId, s.lineupSlotId);

    // Step 6: stats (after players, since they point at players) and slot counts.
    for (const st of league.stats) {
      insertStats.run(st.playerId, st.seasonPoints, st.gamesPlayed, st.rosProjected, st.weekProjected);
    }
    for (const ls of league.lineupSlots) insertLineupSlot.run(ls.slotId, ls.count);

    // Step 7: free agents. The roster and free-agent lists are two separate
    // ESPN requests, so a player added in between could appear in BOTH.
    // The roster wins: skip any free agent we already stored as rostered
    // (inserting him twice would break the players PRIMARY KEY anyway).
    const rostered = new Set(league.players.map((p) => p.id));
    const available = fa.freeAgents.filter((f) => !rostered.has(f.playerId));
    const keep = new Set(available.map((f) => f.playerId));
    for (const p of fa.players) {
      if (keep.has(p.id)) insertPlayer.run(p.id, p.fullName, p.position, p.proTeamId, p.injuryStatus);
    }
    for (const st of fa.stats) {
      if (keep.has(st.playerId)) {
        insertStats.run(st.playerId, st.seasonPoints, st.gamesPlayed, st.rosProjected, st.weekProjected);
      }
    }
    for (const f of available) insertFreeAgent.run(f.playerId, f.status, f.waiverDate, f.percentOwned);

    // Step 7.5: trending, last, because it points at players. Only players we
    // actually stored above (the matcher saw the free-agent list before the
    // "roster wins" filter, so this re-checks rather than trusting it).
    if (snapshot.trending !== undefined) {
      const stored = new Set([...rostered, ...keep]); // Python: rostered | keep
      for (const t of snapshot.trending) {
        if (stored.has(t.playerId)) insertTrending.run(t.playerId, t.adds, t.drops);
      }
      setMeta(db, "trending_updated_at", new Date().toISOString());
    } else {
      // Sleeper failed this time: forget the old timestamp, so the page can
      // say "trend data unavailable" instead of pretending it's current.
      db.prepare("DELETE FROM meta WHERE key = ?").run("trending_updated_at");
    }

    // Step 9: news, for stored players only (it points at players). Same
    // "unreachable vs nothing new" distinction as trending.
    if (snapshot.news !== undefined) {
      const stored = new Set([...rostered, ...keep]);
      for (const n of snapshot.news) {
        if (stored.has(n.playerId)) insertNews.run(n.id, n.playerId, n.kind, n.headline, n.published, n.url);
      }
      setMeta(db, "news_updated_at", new Date().toISOString());
    } else {
      db.prepare("DELETE FROM meta WHERE key = ?").run("news_updated_at");
    }

    // Step 8: the trade deadline, a single fact, so it goes in meta too.
    if (league.tradeDeadline !== null) setMeta(db, "trade_deadline", league.tradeDeadline);
    else db.prepare("DELETE FROM meta WHERE key = ?").run("trade_deadline");

    db.prepare(
      "INSERT INTO refreshes (started_at, finished_at, ok, scoring_period) VALUES (?, ?, 1, ?)",
    ).run(startedAt.toISOString(), new Date().toISOString(), league.scoringPeriod);
  });
}

// Logs a FAILED refresh. The league data itself is untouched, so the site
// keeps showing the last good snapshot.
export function recordRefreshFailure(db: DatabaseSync, startedAt: Date, error: string): void {
  db.prepare(
    "INSERT INTO refreshes (started_at, finished_at, ok, error) VALUES (?, ?, 0, ?)",
  ).run(startedAt.toISOString(), new Date().toISOString(), error.slice(0, 500)); // cap the length
}

// The most recent SUCCESSFUL refresh, or null if there's never been one.
export function getLastRefresh(db: DatabaseSync): { finishedAt: string; scoringPeriod: number | null } | null {
  // ORDER BY id DESC = newest first; LIMIT 1 = just that one row.
  // .get() returns one row as an object (or undefined if there are none).
  const row = db
    .prepare("SELECT finished_at, scoring_period FROM refreshes WHERE ok = 1 ORDER BY id DESC LIMIT 1")
    .get();
  if (row === undefined) return null;
  return {
    finishedAt: String(row.finished_at),
    scoringPeriod: typeof row.scoring_period === "number" ? row.scoring_period : null,
  };
}

// Your roster with NFL team, bye week, slot (starter/bench/IR), injury status,
// and `week`'s game (opponent + kickoff) for each player.
// Starters first, then bench, then IR; A-Z within each group.
// Returns null if the team doesn't exist. If `week` is null (unknown), the
// game fields are all null.
export function getMyRoster(db: DatabaseSync, teamId: number, week: number | null = null): RosterRow[] | null {
  const team = db.prepare("SELECT id FROM teams WHERE id = ?").get(teamId);
  if (team === undefined) return null;

  // JOINs across five table "copies":
  //   roster_slots -> players -> pt  (the player's NFL team)
  //                             -> g   (that team's game this week)
  //                                  -> opp (the opponent's NFL team)
  // pro_teams appears TWICE (pt and opp), so each copy gets a short ALIAS
  // (`pro_teams AS pt`) to say which one we mean.
  // All LEFT JOINs: keep the player even when there's no match. A team on bye
  // has no pro_games row for this week, so g.* and opp.* come back NULL.
  // The game is matched on BOTH team and week (two conditions joined by AND).
  const rows = db
    .prepare(
      `SELECT players.id AS player_id,
              players.full_name AS name,
              players.position,
              players.injury_status,
              pt.abbrev   AS nfl_team,
              pt.bye_week,
              roster_slots.lineup_slot_id,
              opp.abbrev  AS opponent,
              g.is_home,
              g.kickoff,
              s.week_projected,
              tr.adds,
              tr.drops
         FROM roster_slots
         JOIN players                ON players.id = roster_slots.player_id
         LEFT JOIN player_stats AS s ON s.player_id = players.id
         LEFT JOIN trending AS tr    ON tr.player_id = players.id
         LEFT JOIN pro_teams AS pt   ON pt.id = players.pro_team_id
         LEFT JOIN pro_games AS g    ON g.pro_team_id = players.pro_team_id AND g.week = ?
         LEFT JOIN pro_teams AS opp  ON opp.id = g.opponent_id
        WHERE roster_slots.team_id = ?
        ORDER BY players.full_name`,
    )
    .all(week, teamId); // placeholders are filled in order: first ? = week, second ? = teamId

  // Convert database rows (snake_case, raw slot ids, 0/1) into our RosterRow type.
  const roster: RosterRow[] = rows.map((r) => ({
    playerId: Number(r.player_id),
    name: String(r.name),
    position: typeof r.position === "string" ? r.position : null,
    nflTeam: typeof r.nfl_team === "string" ? r.nfl_team : null,
    byeWeek: typeof r.bye_week === "number" ? r.bye_week : null,
    slot: slotKind(r.lineup_slot_id),
    injuryStatus: typeof r.injury_status === "string" ? r.injury_status : null,
    opponent: typeof r.opponent === "string" ? r.opponent : null,
    isHome: typeof r.is_home === "number" ? r.is_home === 1 : null,
    kickoff: typeof r.kickoff === "string" ? r.kickoff : null,
    lineupSlotId: num(r.lineup_slot_id),
    weekProjected: num(r.week_projected),
    adds: num(r.adds),
    drops: num(r.drops),
  }));

  // Group by slot. JS's sort is "stable": rows that tie keep their A-Z order
  // from the SQL. (Python's sorted() is stable too.)
  return roster.sort((a, b) => SLOT_ORDER[a.slot] - SLOT_ORDER[b.slot]);
}

// --- Valuation inputs (Step 6) --------------------------------------------

// One rostered player with everything the valuation needs.
export type ValuationPlayer = {
  playerId: number;
  position: string | null;
  byeWeek: number | null;
  seasonPoints: number | null;
  gamesPlayed: number | null;
  rosProjected: number | null;
};

// Everything valuation.ts needs, read from the database in one go.
export type ValuationInputs = {
  players: ValuationPlayer[];
  lineupSlots: LineupSlotCount[];
  teamCount: number; // how many fantasy teams are in the league
};

// Small helper: a database value as a number, or null.
const num = (x: unknown): number | null => (typeof x === "number" ? x : null);

// Every player on ANY fantasy roster in the league (not just yours) PLUS
// every free agent (Step 7), with position, bye week, and stats. Including
// free agents makes "replacement level" mean what it should: the best player
// you could actually go and get. A player with no player_stats row still
// appears, with null stats (LEFT JOIN), so nobody silently disappears.
export function getValuationInputs(db: DatabaseSync): ValuationInputs {
  const rows = db
    .prepare(
      `SELECT players.id AS player_id,
              players.position,
              pt.bye_week,
              s.season_points,
              s.games_played,
              s.ros_projected
         FROM players
         LEFT JOIN pro_teams AS pt  ON pt.id = players.pro_team_id
         LEFT JOIN player_stats AS s ON s.player_id = players.id
        -- UNION combines two lists of ids into one, dropping duplicates
        -- (Python: set(a) | set(b)). "IN (...)" keeps only those players.
        WHERE players.id IN (SELECT player_id FROM roster_slots
                             UNION
                             SELECT player_id FROM free_agents)
        ORDER BY players.id`,
    )
    .all();

  const slots = db.prepare("SELECT slot_id, count FROM lineup_slots ORDER BY slot_id").all();
  // COUNT(*) counts rows. `AS n` names the result column so we can read it.
  const teams = db.prepare("SELECT COUNT(*) AS n FROM teams").get();

  return {
    players: rows.map((r) => ({
      playerId: Number(r.player_id),
      position: typeof r.position === "string" ? r.position : null,
      byeWeek: num(r.bye_week),
      seasonPoints: num(r.season_points),
      gamesPlayed: num(r.games_played),
      rosProjected: num(r.ros_projected),
    })),
    lineupSlots: slots.map((r) => ({ slotId: Number(r.slot_id), count: Number(r.count) })),
    teamCount: Number(teams?.n ?? 0),
  };
}

// --- Free agents (Step 7) --------------------------------------------------

// One player you could pick up, for the waiver wire.
export type FreeAgentRow = {
  playerId: number;
  name: string;
  position: string | null;
  nflTeam: string | null;
  byeWeek: number | null;
  injuryStatus: string | null;
  status: "FREEAGENT" | "WAIVERS";
  waiverDate: string | null; // ISO time waivers clear (WAIVERS only)
  percentOwned: number | null;
  adds: number | null; // Step 7.5, same as RosterRow
  drops: number | null;
};

// Every stored free agent, most-owned first (ESPN's own popularity order).
// [] before the first refresh, or if the last free-agent request failed.
export function getFreeAgents(db: DatabaseSync): FreeAgentRow[] {
  const rows = db
    .prepare(
      `SELECT players.id AS player_id,
              players.full_name AS name,
              players.position,
              players.injury_status,
              pt.abbrev AS nfl_team,
              pt.bye_week,
              f.status,
              f.waiver_date,
              f.percent_owned,
              tr.adds,
              tr.drops
         FROM free_agents AS f
         JOIN players              ON players.id = f.player_id
         LEFT JOIN pro_teams AS pt ON pt.id = players.pro_team_id
         LEFT JOIN trending AS tr  ON tr.player_id = players.id
        ORDER BY f.percent_owned DESC, players.id`,
    )
    .all();
  return rows.map((r) => ({
    playerId: Number(r.player_id),
    name: String(r.name),
    position: typeof r.position === "string" ? r.position : null,
    nflTeam: typeof r.nfl_team === "string" ? r.nfl_team : null,
    byeWeek: num(r.bye_week),
    injuryStatus: typeof r.injury_status === "string" ? r.injury_status : null,
    // Anything unexpected is treated as WAIVERS: the cautious choice
    // ("you might not get him right away") rather than promising he's free.
    status: r.status === "FREEAGENT" ? "FREEAGENT" : "WAIVERS",
    waiverDate: typeof r.waiver_date === "string" ? r.waiver_date : null,
    percentOwned: num(r.percent_owned),
    adds: num(r.adds),
    drops: num(r.drops),
  }));
}

// --- Sleeper cache and the meta table (Step 7.5) -------------------------------

// Write one fact to the meta table. "INSERT ... ON CONFLICT DO UPDATE" is an
// "upsert": insert the key, or overwrite its value if the key already exists.
// (Python analogy: meta[key] = value.)
function setMeta(db: DatabaseSync, key: string, value: string): void {
  db.prepare(
    "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(key, value);
}

// Read one fact, or null if it isn't there. (Python: meta.get(key).)
function getMeta(db: DatabaseSync, key: string): string | null {
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key);
  return row === undefined ? null : String(row.value);
}

// When trends last updated OK, or null if the latest refresh couldn't reach
// Sleeper (or there has never been one).
export function getTrendingUpdatedAt(db: DatabaseSync): string | null {
  return getMeta(db, "trending_updated_at");
}

// Step 9: when news last updated OK, or null if the latest refresh couldn't
// reach the news feed.
export function getNewsUpdatedAt(db: DatabaseSync): string | null {
  return getMeta(db, "news_updated_at");
}

// Step 9: every stored news item about a player on `teamId`'s roster, with
// the player's name and position, newest first.
// injuryStatus (Step 10): lets the page pick out "key news" about injured players.
export type RosterNewsRow = NewsItem & { name: string; position: string | null; injuryStatus: string | null };
export function getRosterNews(db: DatabaseSync, teamId: number): RosterNewsRow[] {
  const rows = db
    .prepare(
      `SELECT n.id, n.player_id, n.kind, n.headline, n.published, n.url,
              players.full_name AS name, players.position, players.injury_status
         FROM player_news AS n
         JOIN roster_slots ON roster_slots.player_id = n.player_id AND roster_slots.team_id = ?
         JOIN players      ON players.id = n.player_id
        ORDER BY n.published DESC, n.id, players.full_name  -- last two: a fixed order for ties
`,
    )
    .all(teamId);
  return rows.map((r) => ({
    id: Number(r.id),
    playerId: Number(r.player_id),
    // The table only ever holds our three labels; anything else reads as ESPN.
    kind: r.kind === "RotoWire" || r.kind === "Video" ? r.kind : "ESPN",
    headline: String(r.headline),
    published: String(r.published),
    url: String(r.url),
    name: String(r.name),
    position: typeof r.position === "string" ? r.position : null,
    injuryStatus: typeof r.injury_status === "string" ? r.injury_status : null,
  }));
}

// Step 8: when trades close (ISO time), or null if ESPN didn't say.
export function getTradeDeadline(db: DatabaseSync): string | null {
  return getMeta(db, "trade_deadline");
}

// The cached Sleeper player list and when it was downloaded.
// fetchedAt null = never downloaded, so refreshData.ts must download it.
export function getSleeperCache(db: DatabaseSync): { players: SleeperPlayer[]; fetchedAt: string | null } {
  const rows = db.prepare("SELECT sleeper_id, name_key, position, team FROM sleeper_players").all();
  return {
    players: rows.map((r) => ({
      sleeperId: String(r.sleeper_id),
      nameKey: String(r.name_key),
      position: String(r.position),
      team: typeof r.team === "string" ? r.team : null,
    })),
    fetchedAt: getMeta(db, "sleeper_players_fetched_at"),
  };
}

// Replace the cached Sleeper player list. Its own transaction, separate from
// saveLeague: the cache doesn't depend on ESPN data, so a failed ESPN refresh
// shouldn't throw away a good 14 MB download.
export function saveSleeperCache(db: DatabaseSync, players: SleeperPlayer[], fetchedAt: Date): void {
  const insert = db.prepare(
    "INSERT INTO sleeper_players (sleeper_id, name_key, position, team) VALUES (?, ?, ?, ?)",
  );
  inTransaction(db, () => {
    db.exec("DELETE FROM sleeper_players");
    for (const p of players) insert.run(p.sleeperId, p.nameKey, p.position, p.team);
    setMeta(db, "sleeper_players_fetched_at", fetchedAt.toISOString());
  });
}

// --- Every team's roster (Step 8, trade finder) -----------------------------

// One fantasy team with the few fields the trade finder needs per player.
export type LeagueTeam = {
  teamId: number;
  name: string;
  players: { playerId: number; name: string; position: string | null; slot: Slot }[];
};

// All teams in the league, each with its players (A-Z). Teams with nobody
// on them still appear, with players: [].
export function getLeagueRosters(db: DatabaseSync): LeagueTeam[] {
  const teams = db.prepare("SELECT id, name FROM teams ORDER BY id").all();
  const rows = db
    .prepare(
      `SELECT roster_slots.team_id, players.id AS player_id, players.full_name AS name,
              players.position, roster_slots.lineup_slot_id
         FROM roster_slots
         JOIN players ON players.id = roster_slots.player_id
        ORDER BY players.full_name`,
    )
    .all();
  // Build the teams first, then drop each player into his team's list.
  // (Python: {t.id: LeagueTeam(...) for t in teams}, then append.)
  const byId = new Map<number, LeagueTeam>();
  for (const t of teams) {
    byId.set(Number(t.id), { teamId: Number(t.id), name: String(t.name), players: [] });
  }
  for (const r of rows) {
    byId.get(Number(r.team_id))?.players.push({
      playerId: Number(r.player_id),
      name: String(r.name),
      position: typeof r.position === "string" ? r.position : null,
      slot: slotKind(r.lineup_slot_id),
    });
  }
  return [...byId.values()];
}
