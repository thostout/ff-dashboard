// standings.ts — the league table: every team ranked, with record, total
// points, and whether they're currently in a playoff spot. Pure function,
// tested in standings.test.ts.
//
// Field names confirmed against a real ESPN response (mTeam + mSettings views):
//   teams[].playoffSeed                       -> 1, 2, 3 ... = current rank
//   teams[].record.overall { wins, losses, ties, pointsFor }
//   settings.scheduleSettings.playoffTeamCount -> 6 in our league
import { isObject, numberOrNull } from "./json.js";
import { teamName } from "./matchup.js";

export type Standing = {
  rank: number; // 1 = first place
  name: string;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number; // total points scored this season
  isMe: boolean;
  inPlayoffs: boolean; // currently holds a playoff spot
};

export type Standings = {
  playoffTeams: number | null; // how many make the playoffs; null = unknown
  teams: Standing[]; // sorted, first place first
};

export function extractStandings(data: unknown, myTeamId: number): Standings {
  if (!isObject(data) || !Array.isArray(data.teams)) {
    throw new Error("ESPN response had no teams list");
  }

  // `?.`-style digging without crashing: settings and scheduleSettings may
  // be missing. Then the cutoff is unknown (null) and nobody gets marked.
  const schedule = isObject(data.settings) ? data.settings.scheduleSettings : undefined;
  const playoffTeams = isObject(schedule) ? numberOrNull(schedule.playoffTeamCount) : null;

  // First pass: pull out the numbers we need from each team.
  const rows = data.teams.filter(isObject).map((t) => {
    const overall = isObject(t.record) && isObject(t.record.overall) ? t.record.overall : {};
    return {
      seed: numberOrNull(t.playoffSeed),
      name: teamName(t, t.id),
      wins: numberOrNull(overall.wins) ?? 0,
      losses: numberOrNull(overall.losses) ?? 0,
      ties: numberOrNull(overall.ties) ?? 0,
      pointsFor: numberOrNull(overall.pointsFor) ?? 0,
      isMe: t.id === myTeamId,
    };
  });

  // Sort by ESPN's seed (it already applies the league's tiebreakers).
  // A team with no seed (missing or 0) goes after the seeded ones, ordered
  // by wins, then points. Python analogy: sorted(rows, key=lambda r: (...)).
  const seedOf = (s: number | null) => (s !== null && s > 0 ? s : Infinity);
  rows.sort((a, b) => seedOf(a.seed) - seedOf(b.seed) || b.wins - a.wins || b.pointsFor - a.pointsFor);

  // Second pass: rank = position after sorting (1-based). The `seed` field
  // was only for sorting, so it's left out of the result.
  const teams = rows.map(({ seed: _seed, ...r }, i) => ({
    ...r,
    rank: i + 1,
    inPlayoffs: playoffTeams !== null && i < playoffTeams,
  }));
  return { playoffTeams, teams };
}
