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
export type League = {
  scoringPeriod: number | null; // the current week
  teams: Team[]; // `Team[]` = "a list of Team" (Python: list[Team])
  players: Player[];
  rosterSlots: RosterSlot[];
};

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

export function extractLeague(data: unknown): League {
  if (!isObject(data) || !Array.isArray(data.teams)) {
    throw new Error("ESPN response had no teams list (cookies may be expired)");
  }

  const teams: Team[] = [];
  // A Map is a dict keyed by player id. If the same player somehow showed up
  // twice, the second one just overwrites the first: no duplicate rows.
  const players = new Map<number, Player>();
  const rosterSlots: RosterSlot[] = [];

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

      const positionId = numberOrNull(p.defaultPositionId);
      players.set(playerId, {
        id: playerId,
        fullName: p.fullName,
        position: positionId === null ? null : (POSITIONS[positionId] ?? null),
        proTeamId: numberOrNull(p.proTeamId),
        // Use the PLAYER's status. (The roster entry also has an injuryStatus
        // field, but in real data it's always "NORMAL", so it's useless.)
        injuryStatus: textOrNull(p.injuryStatus),
      });
      rosterSlots.push({ teamId, playerId, lineupSlotId: numberOrNull(entry.lineupSlotId) });
    }
  }

  // Sanity check: mid-season, a league with zero rostered players means
  // something went wrong. Saving it would empty the database, so stop here.
  if (rosterSlots.length === 0) {
    throw new Error("ESPN response had teams but no rostered players");
  }

  return {
    scoringPeriod: numberOrNull(data.scoringPeriodId),
    teams,
    players: [...players.values()], // Map -> plain list (Python: list(d.values()))
    rosterSlots,
  };
}
