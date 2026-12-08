// standings.test.ts — unit tests for extractStandings (in standings.ts).
// Fake data shaped like ESPN's teams + settings. Run with: npm test
import { describe, it, expect } from "vitest";
import { extractStandings } from "./standings.js";

const ME = 7;

// Fixture builder: one team with a seed and a record.
function team(id: number, seed: number | undefined, wins: number, losses: number, pointsFor = 1000) {
  return { id, name: `Team ${id} name`, playoffSeed: seed, record: { overall: { wins, losses, ties: 0, pointsFor } } };
}

// The whole response: teams plus the playoff team count (omit to leave it out).
function league(teams: object[], playoffTeamCount?: number) {
  return {
    teams,
    settings: playoffTeamCount === undefined ? {} : { scheduleSettings: { playoffTeamCount } },
  };
}

describe("extractStandings", () => {
  it("ranks teams by playoff seed and marks playoff spots and my team", () => {
    const data = league([team(3, 3, 8, 5), team(ME, 1, 10, 3, 1666.62), team(5, 2, 9, 4)], 2);
    const s = extractStandings(data, ME);
    expect(s.playoffTeams).toBe(2);
    expect(s.teams.map((t) => [t.rank, t.name, t.inPlayoffs, t.isMe])).toEqual([
      [1, "Team 7 name", true, true],
      [2, "Team 5 name", true, false],
      [3, "Team 3 name", false, false],
    ]);
    expect(s.teams[0]).toMatchObject({ wins: 10, losses: 3, ties: 0, pointsFor: 1666.62 });
  });

  it("puts unseeded teams last, ordered by wins then points", () => {
    const data = league([team(1, 0, 5, 8, 900), team(2, undefined, 5, 8, 950), team(3, 1, 9, 4)], 1);
    expect(extractStandings(data, ME).teams.map((t) => t.name)).toEqual([
      "Team 3 name",
      "Team 2 name", // same wins as team 1, more points
      "Team 1 name",
    ]);
  });

  it("marks nobody in the playoffs when the cutoff is unknown", () => {
    const s = extractStandings(league([team(1, 1, 9, 4)]), ME);
    expect(s.playoffTeams).toBeNull();
    expect(s.teams[0].inPlayoffs).toBe(false);
  });

  it("treats a missing record as 0-0 with 0 points instead of crashing", () => {
    const s = extractStandings(league([{ id: 1, abbrev: "ONE", playoffSeed: 1 }], 6), ME);
    expect(s.teams[0]).toMatchObject({ name: "ONE", wins: 0, losses: 0, ties: 0, pointsFor: 0 });
  });

  it("returns an empty table for an empty league, and throws on bad data", () => {
    expect(extractStandings(league([], 6), ME).teams).toEqual([]);
    expect(() => extractStandings({}, ME)).toThrow("no teams list");
  });
});
