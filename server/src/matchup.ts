// matchup.ts — turns ESPN's raw matchup JSON into a small, simple object
// describing YOUR game this week. Pure function, like roster.ts: data in,
// data out, no network. Tested in matchup.test.ts.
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

// Returns your matchup for the current week, or null if you don't have a game
// (e.g. the playoff schedule isn't set yet, or you've been eliminated).
// Malformed data throws, same as roster.ts.
export function extractMatchup(data: unknown, teamId: number): Matchup | null {
  if (!isObject(data) || !Array.isArray(data.schedule) || !Array.isArray(data.teams)) {
    throw new Error("ESPN response had no schedule/teams (cookies may be expired)");
  }
  // Save the checked list in a const. TypeScript forgets checks on
  // `data.teams` inside the inner function below (it could run later, after
  // data changed), but a const can never change, so its type sticks.
  const teams = data.teams;

  // `as` would just tell TypeScript to trust us. Instead we check, so a
  // missing week number becomes a clear error rather than a silent bug.
  const week = isObject(data.status) ? numberOrNull(data.status.currentMatchupPeriod) : null;
  if (week === null) {
    throw new Error("ESPN response had no current week (status.currentMatchupPeriod)");
  }

  // Find the game this week that includes your team, on either side.
  const game = data.schedule.find(
    (g) =>
      isObject(g) &&
      g.matchupPeriodId === week &&
      ((isObject(g.home) && g.home.teamId === teamId) ||
        (isObject(g.away) && g.away.teamId === teamId)),
  );
  if (game === undefined) return null; // no game this week: an expected state, not an error

  // Figure out which side is you. Because of the .find check above, at least
  // one side has your teamId.
  const iAmHome = isObject(game.home) && game.home.teamId === teamId;
  const mySide = iAmHome ? game.home : game.away;
  const theirSide = iAmHome ? game.away : game.home;

  // Inner helper (a function defined inside a function). It has access to
  // `teams`, so it can look up team names. Python allows the same thing.
  const toTeamScore = (side: unknown): TeamScore | null => {
    if (!isObject(side)) return null; // missing side = bye
    const id = side.teamId;
    const team = teams.find((t) => isObject(t) && t.id === id);
    // Name fallbacks: full name, then short name, then "Team 7".
    // `||` picks the first "truthy" value, like Python's `or`.
    const name =
      (isObject(team) && typeof team.name === "string" && team.name) ||
      (isObject(team) && typeof team.abbrev === "string" && team.abbrev) ||
      `Team ${id}`;
    return {
      name,
      // `??` = "if the left is null, use the right": live points, else
      // regular points, else 0 (week hasn't started).
      points: numberOrNull(side.totalPointsLive) ?? numberOrNull(side.totalPoints) ?? 0,
      projected: numberOrNull(side.totalProjectedPointsLive),
    };
  };

  const me = toTeamScore(mySide);
  if (me === null) throw new Error("Your side of the matchup was malformed");

  return {
    week,
    // ESPN marks regular-season games with playoffTierType "NONE".
    isPlayoff: typeof game.playoffTierType === "string" && game.playoffTierType !== "NONE",
    me,
    opponent: toTeamScore(theirSide),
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
