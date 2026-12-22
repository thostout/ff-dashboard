// league.ts — turns ESPN's all-rosters JSON into three flat lists that match
// our database tables: teams, players, and rosterSlots (who's on which team).
//
// Pure function (no network, no database), like matchup.ts. Tested in
// league.test.ts. store.ts takes this output and saves it.
//
// Why flatten? ESPN nests players inside rosters inside teams. A database
// stores flat rows in separate tables, linked by ids. So we turn
//   team -> roster -> entries -> player
// into separate lists where each roster slot just says (teamId, playerId).
import { isObject, numberOrNull } from "./json.js";

// One type per table. Each field becomes a column.
export type Team = { id: number; name: string; abbrev: string | null };
export type Player = {
  id: number;
  fullName: string;
  position: string | null; // "QB", "RB", ... or null if ESPN uses an id we don't know
  proTeamId: number | null; // real NFL team, needed for bye weeks (Step 5)
  injuryStatus: string | null; // "ACTIVE", "QUESTIONABLE", "OUT", ... (Step 5.5)
};
export type RosterSlot = { teamId: number; playerId: number; lineupSlotId: number | null };
// Step 6: the numbers the valuation needs, one row per player. Any field can
// be null when ESPN didn't send it (real data has gaps).
export type PlayerStats = {
  playerId: number;
  seasonPoints: number | null; // actual fantasy points this season
  gamesPlayed: number | null; // games that produced those points
  rosProjected: number | null; // ESPN's projected points for the REST of the season
  weekProjected: number | null; // ESPN's projection for the current week
};
// How many of each lineup slot every team has, e.g. { slotId: 2, count: 2 } = 2 RBs.
export type LineupSlotCount = { slotId: number; count: number };
export type League = {
  season: number | null; // e.g. 2026 (Step 7: the free-agent parser needs it)
  scoringPeriod: number | null; // the current week
  teams: Team[]; // `Team[]` = "a list of Team" (Python: list[Team])
  players: Player[];
  rosterSlots: RosterSlot[];
  stats: PlayerStats[]; // Step 6
  lineupSlots: LineupSlotCount[]; // Step 6; [] if settings weren't sent
  tradeDeadline: string | null; // Step 8: ISO time trades close; null = not sent / no deadline
};

// Step 7: one free agent (or player on waivers) in YOUR league.
// Their name/position/stats go in the same Player and PlayerStats lists as
// rostered players; this adds what only free agents have.
export type FreeAgent = {
  playerId: number;
  status: "FREEAGENT" | "WAIVERS"; // WAIVERS = recently dropped, claimable after waiverDate
  waiverDate: string | null; // ISO time waivers clear, or null
  percentOwned: number | null; // % of ESPN leagues that roster him (popularity)
};
export type FreeAgentList = { players: Player[]; stats: PlayerStats[]; freeAgents: FreeAgent[] };

// ESPN stores positions as numbers. This "lookup table" translates them.
// Python analogy: a dict {1: "QB", 2: "RB", ...}
const POSITIONS: Record<number, string> = {
  1: "QB",
  2: "RB",
  3: "WR",
  4: "TE",
  5: "K",
  16: "D/ST",
};

// Returns s if it's a non-empty string, else null.
// (ESPN sometimes sends "" for "no injury status".)
const textOrNull = (s: unknown): string | null => (typeof s === "string" && s !== "" ? s : null);

// One ESPN player object -> our Player row. Shared by rostered players and
// free agents (Step 7), so both are read exactly the same way.
function toPlayer(playerId: number, fullName: string, p: Record<string, unknown>): Player {
  const positionId = numberOrNull(p.defaultPositionId);
  return {
    id: playerId,
    fullName,
    position: positionId === null ? null : (POSITIONS[positionId] ?? null),
    proTeamId: numberOrNull(p.proTeamId),
    // Use the PLAYER's status. (The roster entry also has an injuryStatus
    // field, but in real data it's always "NORMAL", so it's useless.)
    injuryStatus: textOrNull(p.injuryStatus),
  };
}

// --- Stats (Step 6) -------------------------------------------------------
// Each player has a `stats` list mixing several kinds of numbers. Two codes
// tell them apart (confirmed on real data):
//   statSourceId:    0 = actual points, 1 = ESPN's projection
//   statSplitTypeId: 0 = whole season,  1 = one week (scoringPeriodId says which)
// Each entry also has a seasonId, and last season's numbers are in there
// too, so we must filter by the current season.
const ACTUAL = 0;
const PROJECTED = 1;
const SEASON = 0;
const WEEK = 1;

function extractStats(playerId: number, p: Record<string, unknown>, season: number | null, week: number | null): PlayerStats {
  // Keep only well-formed entries from this season.
  const list = Array.isArray(p.stats) ? p.stats.filter(isObject).filter((s) => season !== null && s.seasonId === season) : [];
  // Finds the first entry with the given source and split (and week, if given).
  const find = (source: number, split: number, period?: number | null) =>
    list.find(
      (s) =>
        s.statSourceId === source &&
        s.statSplitTypeId === split &&
        (period === undefined || s.scoringPeriodId === period),
    );

  const actual = find(ACTUAL, SEASON);
  const total = numberOrNull(actual?.appliedTotal);
  const average = numberOrNull(actual?.appliedAverage);
  // ESPN gives total and per-game average but not the game count, so we
  // work it out: total / average, rounded (e.g. 308.5 / 28.05 = 11 games).
  let gamesPlayed: number | null = null;
  if (total !== null) gamesPlayed = average !== null && average > 0 ? Math.round(total / average) : 0;

  return {
    playerId,
    seasonPoints: total,
    gamesPlayed,
    rosProjected: numberOrNull(find(PROJECTED, SEASON)?.appliedTotal),
    weekProjected: week === null ? null : numberOrNull(find(PROJECTED, WEEK, week)?.appliedTotal),
  };
}

// settings.rosterSettings.lineupSlotCounts looks like { "0": 1, "2": 2, "20": 7, ... }
// (slot id -> how many). We keep the slots that actually exist (count > 0).
function extractLineupSlots(data: Record<string, unknown>): LineupSlotCount[] {
  const settings = isObject(data.settings) ? data.settings : {};
  const counts = isObject(settings.rosterSettings) ? settings.rosterSettings.lineupSlotCounts : undefined;
  if (!isObject(counts)) return []; // settings not sent: no valuation, but not an error
  const slots: LineupSlotCount[] = [];
  for (const [key, value] of Object.entries(counts)) {
    const slotId = Number(key);
    const count = numberOrNull(value);
    if (!Number.isNaN(slotId) && count !== null && count > 0) slots.push({ slotId, count });
  }
  return slots;
}

// Step 8: when trading closes. ESPN sends settings.tradeSettings.deadlineDate
// in milliseconds since 1970 (real value: 1796230800000 = Dec 2, 2026 noon ET).
// Missing or not a positive number = we don't know, which is not an error.
export function extractTradeDeadline(data: Record<string, unknown>): string | null {
  const settings = isObject(data.settings) ? data.settings : {};
  const trade = isObject(settings.tradeSettings) ? settings.tradeSettings : {};
  const ms = numberOrNull(trade.deadlineDate);
  return ms !== null && ms > 0 ? new Date(ms).toISOString() : null;
}

export function extractLeague(data: unknown): League {
  if (!isObject(data) || !Array.isArray(data.teams)) {
    throw new Error("ESPN response had no teams list (cookies may be expired)");
  }

  const teams: Team[] = [];
  // A Map is a dict keyed by player id. If the same player somehow showed up
  // twice, the second one just overwrites the first: no duplicate rows.
  const players = new Map<number, Player>();
  const rosterSlots: RosterSlot[] = [];
  const stats = new Map<number, PlayerStats>(); // keyed by player id, like `players`
  const season = numberOrNull(data.seasonId);
  const week = numberOrNull(data.scoringPeriodId);

  // `for (const x of list)` is Python's `for x in list:`.
  // `.entries()` gives (index, value) pairs, like Python's enumerate().
  for (const [ti, t] of data.teams.entries()) {
    const teamId = isObject(t) ? numberOrNull(t.id) : null;
    if (!isObject(t) || teamId === null) throw new Error(`Team ${ti} has no id`);

    const abbrev = textOrNull(t.abbrev);
    teams.push({ id: teamId, name: textOrNull(t.name) ?? abbrev ?? `Team ${teamId}`, abbrev });

    // A missing roster here means ESPN didn't send roster data at all.
    // We throw instead of saving an empty team, which would wipe its
    // players from the database.
    if (!isObject(t.roster) || !Array.isArray(t.roster.entries)) {
      throw new Error(`Team ${teamId} has no roster in ESPN response`);
    }

    for (const [ei, entry] of t.roster.entries.entries()) {
      const p = entry?.playerPoolEntry?.player;
      const playerId = isObject(p) ? numberOrNull(p.id) : null;
      if (!isObject(p) || playerId === null || typeof p.fullName !== "string") {
        throw new Error(`Team ${teamId}, roster entry ${ei}: missing player id or name`);
      }

      players.set(playerId, toPlayer(playerId, p.fullName, p));
      stats.set(playerId, extractStats(playerId, p, season, week));
      rosterSlots.push({ teamId, playerId, lineupSlotId: numberOrNull(entry.lineupSlotId) });
    }
  }

  // Sanity check: mid-season, a league with zero rostered players means
  // something went wrong. Saving it would empty the database, so stop here.
  if (rosterSlots.length === 0) {
    throw new Error("ESPN response had teams but no rostered players");
  }

  return {
    season,
    scoringPeriod: week,
    teams,
    players: [...players.values()], // Map -> plain list (Python: list(d.values()))
    rosterSlots,
    stats: [...stats.values()],
    lineupSlots: extractLineupSlots(data),
    tradeDeadline: extractTradeDeadline(data),
  };
}

// --- Free agents (Step 7) --------------------------------------------------
// Parses ESPN's free-agent list (view=kona_player_info). It has no seasonId
// of its own, so the caller passes the season and week from the roster data.
//
// Unlike extractLeague, a bad ENTRY is skipped, not fatal: one odd free
// agent shouldn't cost us the other 249. Only a response with no players
// list at all throws (that means the request itself went wrong).
export function extractFreeAgents(data: unknown, season: number | null, week: number | null): FreeAgentList {
  if (!isObject(data) || !Array.isArray(data.players)) {
    throw new Error("ESPN free-agent response had no players list");
  }
  const result: FreeAgentList = { players: [], stats: [], freeAgents: [] };
  const seen = new Set<number>(); // skip duplicates (a Set = Python set)

  for (const entry of data.players) {
    if (!isObject(entry)) continue; // `continue` = skip to the next one, as in Python
    const p = entry.player;
    const playerId = isObject(p) ? numberOrNull(p.id) : null;
    if (!isObject(p) || playerId === null || typeof p.fullName !== "string" || seen.has(playerId)) continue;
    // Only these two statuses are actually pick-up-able.
    if (entry.status !== "FREEAGENT" && entry.status !== "WAIVERS") continue;
    seen.add(playerId);

    // waiverProcessDate is milliseconds since 1970 (a "Unix timestamp");
    // turn it into the same ISO text we store everywhere else.
    const waiverMs = numberOrNull(entry.waiverProcessDate);
    const ownership = isObject(p.ownership) ? p.ownership : {};

    result.players.push(toPlayer(playerId, p.fullName, p));
    result.stats.push(extractStats(playerId, p, season, week));
    result.freeAgents.push({
      playerId,
      status: entry.status,
      waiverDate: entry.status === "WAIVERS" && waiverMs !== null && waiverMs > 0 ? new Date(waiverMs).toISOString() : null,
      percentOwned: numberOrNull(ownership.percentOwned),
    });
  }
  return result;
}
