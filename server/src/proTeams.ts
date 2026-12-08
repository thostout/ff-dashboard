// proTeams.ts — turns ESPN's public NFL schedule JSON into a simple list of
// the 32 real NFL teams and their bye weeks. Pure function, like league.ts.
// Tested in proTeams.test.ts.
//
// Real response shape (checked): { settings: { proTeams: [
//   { id: 22, abbrev: "ARI", name: "Cardinals", byeWeek: 14, ... }, ... ] } }
// It also includes a fake team with id 0 ("FA" = free agent), which we skip.
import { isObject, numberOrNull } from "./json.js";

// "NFL team" is called a "pro team" in ESPN's data, to tell it apart from
// the fantasy teams in your league.
export type ProTeam = {
  id: number; // matches players.pro_team_id
  abbrev: string; // "ARI"
  name: string; // "Cardinals"
  byeWeek: number | null; // null if ESPN doesn't say
};

export function extractProTeams(data: unknown): ProTeam[] {
  const list = isObject(data) && isObject(data.settings) ? data.settings.proTeams : undefined;
  if (!Array.isArray(list)) {
    throw new Error("ESPN schedule response had no settings.proTeams list");
  }

  const teams: ProTeam[] = [];
  for (const [i, t] of list.entries()) {
    const id = isObject(t) ? numberOrNull(t.id) : null;
    if (!isObject(t) || id === null) throw new Error(`NFL team ${i} has no id`);
    if (id === 0) continue; // the "free agent" placeholder; `continue` = skip to the next loop item, same as Python

    const abbrev = typeof t.abbrev === "string" ? t.abbrev : `T${id}`;
    teams.push({
      id,
      abbrev,
      name: typeof t.name === "string" ? t.name : abbrev,
      byeWeek: numberOrNull(t.byeWeek),
    });
  }

  // Sanity check, same idea as league.ts: the NFL has 32 teams. A response
  // with none means something's wrong; don't save it over good data.
  if (teams.length === 0) throw new Error("ESPN schedule response had no NFL teams");
  return teams;
}

// --- Games (Step 5.5) -----------------------------------------------------
// The same response also lists every NFL game, per team, per week:
//   proTeams[i].proGamesByScoringPeriod = {
//     "13": [{ date: 1796580000000, homeProTeamId: 19, awayProTeamId: 25, ... }],
//     ...
//   }
// `date` is a timestamp in MILLISECONDS since Jan 1 1970 (how JS stores time;
// Python's time.time() is the same idea in seconds).

// One NFL team's game in one week.
export type ProGame = {
  proTeamId: number;
  week: number;
  opponentId: number;
  isHome: boolean; // true = home game ("vs SEA"), false = away ("@ SEA")
  kickoff: string; // ISO time, e.g. "2026-12-06T18:00:00.000Z"
};

// Returns one row per (team, week) that has a game. A week with no row for a
// team = that team is on bye. Unlike extractProTeams, a single bad game is
// skipped instead of throwing: game times are extra info, and one odd entry
// shouldn't block the whole refresh.
export function extractProGames(data: unknown): ProGame[] {
  const list = isObject(data) && isObject(data.settings) ? data.settings.proTeams : undefined;
  if (!Array.isArray(list)) {
    throw new Error("ESPN schedule response had no settings.proTeams list");
  }

  const games: ProGame[] = [];
  for (const t of list) {
    const teamId = isObject(t) ? numberOrNull(t.id) : null;
    if (!isObject(t) || teamId === null || teamId === 0) continue;
    if (!isObject(t.proGamesByScoringPeriod)) continue; // no schedule for this team

    // Object.entries turns { "13": [...] } into [["13", [...]]],
    // like Python's dict.items().
    for (const [weekKey, weekGames] of Object.entries(t.proGamesByScoringPeriod)) {
      const week = Number(weekKey);
      // Only the first game counts (NFL teams play at most once a week).
      const g = Array.isArray(weekGames) ? weekGames[0] : undefined;
      if (!isObject(g) || Number.isNaN(week)) continue;

      const date = numberOrNull(g.date);
      const home = numberOrNull(g.homeProTeamId);
      const away = numberOrNull(g.awayProTeamId);
      if (date === null || home === null || away === null) continue; // skip malformed

      games.push({
        proTeamId: teamId,
        week,
        // If we're the home team, the opponent is the away team, and vice versa.
        opponentId: home === teamId ? away : home,
        isHome: home === teamId,
        kickoff: new Date(date).toISOString(),
      });
    }
  }
  return games;
}
