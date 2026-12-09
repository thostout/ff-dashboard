// matchup.ts — turns ESPN's raw matchup JSON into small, simple objects:
//   extractMatchup          -> YOUR game this week (the big scoreboard card)
//   extractLeagueScoreboard -> everyone ELSE's games this week (Step 5.75)
// Pure functions: data in, data out, no network. Tested in matchup.test.ts.
//
// Field names below were confirmed against a real ESPN response:
//   status.currentMatchupPeriod  -> this week's number
//   schedule[]                   -> every game; each has matchupPeriodId,
//                                   home/away { teamId, totalPointsLive, ... },
//                                   winner ("UNDECIDED" | "HOME" | "AWAY" | "TIE")
//   teams[]                      -> { id, name, abbrev, ... }
import { isObject, numberOrNull } from "./json.js";

// `type` describes the shape of our OUTPUT. Unlike ESPN's data, we control
// this, so we can trust it. (Python analogy: a dataclass or TypedDict.)
export type TeamScore = {
  name: string;
  points: number; // live score right now
  projected: number | null; // ESPN's projected final score, if it sent one
};

export type Matchup = {
  week: number;
  isPlayoff: boolean;
  me: TeamScore;
  opponent: TeamScore | null; // null = bye week (no opponent)
  // A "union type": status can only be one of these four exact strings.
  // (Python analogy: Literal["in_progress", "won", "lost", "tie"].)
  status: "in_progress" | "won" | "lost" | "tie";
};

// One game between two OTHER teams, for the "Around the league" card.
// Uses neutral home/away words because neither side is "you".
export type LeagueGame = {
  home: TeamScore;
  away: TeamScore | null; // null = that team has a bye
  winner: "home" | "away" | "tie" | null; // null = still being played
};

// --- Shared helpers (used by both extract functions) ----------------------

// A checked ESPN game object. ESPN data is `unknown` until we check it;
// this alias just names "an object we've confirmed is an object".
type RawGame = Record<string, unknown>;

// Validates the response and returns this week's number, its games, and the
// team list. Both extract functions start here, so the checks live in ONE
// place. (Python analogy: a shared `_parse_common(data)` helper.)
function thisWeek(data: unknown): { week: number; games: RawGame[]; teams: unknown[] } {
  if (!isObject(data) || !Array.isArray(data.schedule) || !Array.isArray(data.teams)) {
    throw new Error("ESPN response had no schedule/teams (cookies may be expired)");
  }
  // `as` would just tell TypeScript to trust us. Instead we check, so a
  // missing week number becomes a clear error rather than a silent bug.
  const week = isObject(data.status) ? numberOrNull(data.status.currentMatchupPeriod) : null;
  if (week === null) {
    throw new Error("ESPN response had no current week (status.currentMatchupPeriod)");
  }
  // .filter keeps only items that pass the test, like a Python list
  // comprehension with an `if`. `g is RawGame` (a "type predicate") tells
  // TypeScript that everything left is a checked object.
  const games = data.schedule.filter(
    (g): g is RawGame => isObject(g) && g.matchupPeriodId === week,
  );
  return { week, games, teams: data.teams };
}

// Turns one side of a game ({ teamId, totalPointsLive, ... }) into a
// TeamScore with a readable team name. Returns null for a missing side (bye).
function toTeamScore(side: unknown, teams: unknown[]): TeamScore | null {
  if (!isObject(side)) return null; // missing side = bye
  const id = side.teamId;
  const team = teams.find((t) => isObject(t) && t.id === id);
  return {
    name: teamName(team, id),
    // `??` = "if the left is null, use the right": live points, else
    // regular points, else 0 (week hasn't started).
    points: numberOrNull(side.totalPointsLive) ?? numberOrNull(side.totalPoints) ?? 0,
    projected: numberOrNull(side.totalProjectedPointsLive),
  };
}

// A team's display name. Fallbacks: full name, then short name, then
// "Team 7". `||` picks the first "truthy" value, like Python's `or`.
// Exported because standings.ts needs the same rule.
export function teamName(team: unknown, id: unknown): string {
  return (
    (isObject(team) && typeof team.name === "string" && team.name) ||
    (isObject(team) && typeof team.abbrev === "string" && team.abbrev) ||
    `Team ${id}`
  );
}

// True if `teamId` plays on either side of this game.
function involves(g: RawGame, teamId: number): boolean {
  return (isObject(g.home) && g.home.teamId === teamId) || (isObject(g.away) && g.away.teamId === teamId);
}

// --- Your game -------------------------------------------------------------

// Returns your matchup for the current week, or null if you don't have a game
// (e.g. the playoff schedule isn't set yet, or you've been eliminated).
// Malformed data throws, same as league.ts.
export function extractMatchup(data: unknown, teamId: number): Matchup | null {
  const { week, games, teams } = thisWeek(data);

  // Find the game this week that includes your team, on either side.
  const game = games.find((g) => involves(g, teamId));
  if (game === undefined) return null; // no game this week: an expected state, not an error

  // Figure out which side is you. Because of the .find check above, at least
  // one side has your teamId.
  const iAmHome = isObject(game.home) && game.home.teamId === teamId;
  const me = toTeamScore(iAmHome ? game.home : game.away, teams);
  if (me === null) throw new Error("Your side of the matchup was malformed");

  return {
    week,
    // ESPN marks regular-season games with playoffTierType "NONE".
    isPlayoff: typeof game.playoffTierType === "string" && game.playoffTierType !== "NONE",
    me,
    opponent: toTeamScore(iAmHome ? game.away : game.home, teams),
    status: resultFor(game.winner, iAmHome),
  };
}

// Converts ESPN's winner ("HOME"/"AWAY"/"TIE"/"UNDECIDED") into a result from
// YOUR point of view. Anything unexpected counts as still in progress.
function resultFor(winner: unknown, iAmHome: boolean): Matchup["status"] {
  if (winner === "TIE") return "tie";
  if (winner === "HOME") return iAmHome ? "won" : "lost";
  if (winner === "AWAY") return iAmHome ? "lost" : "won";
  return "in_progress";
}

// --- Everyone else's games (Step 5.75) ------------------------------------

// Every game this week EXCEPT yours (yours has its own card). Returns [] when
// there are no other games, e.g. late playoff weeks. A game with no usable
// home side is skipped rather than crashing the whole card.
export function extractLeagueScoreboard(data: unknown, myTeamId: number): LeagueGame[] {
  const { games, teams } = thisWeek(data);

  const result: LeagueGame[] = [];
  for (const g of games) {
    if (involves(g, myTeamId)) continue; // skip your own game
    const home = toTeamScore(g.home, teams);
    if (home === null) continue; // malformed game: skip it
    result.push({ home, away: toTeamScore(g.away, teams), winner: winnerOf(g.winner) });
  }
  return result;
}

// ESPN's winner in neutral words. Anything unexpected = still being played.
function winnerOf(winner: unknown): LeagueGame["winner"] {
  if (winner === "HOME") return "home";
  if (winner === "AWAY") return "away";
  if (winner === "TIE") return "tie";
  return null;
}
