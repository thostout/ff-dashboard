// league.test.ts — unit tests for extractLeague (in league.ts).
// Fake data shaped like the real ESPN all-rosters response. Run with: npm test
import { describe, it, expect } from "vitest";
import { extractLeague } from "./league.js";

// --- Fixture builders ---------------------------------------------------

// One roster entry. `player` overrides let a test change a single field.
function entry(id: number, player: Record<string, unknown> = {}, lineupSlotId = 2) {
  return {
    playerId: id,
    lineupSlotId,
    injuryStatus: "NORMAL", // real ESPN always sends this here; the parser must ignore it
    playerPoolEntry: {
      player: {
        id,
        fullName: `Player ${id}`,
        defaultPositionId: 2, // RB
        proTeamId: 12,
        injuryStatus: "ACTIVE",
        ...player,
      },
    },
  };
}

// One team with the given roster entries.
function team(id: number, entries: object[], extra: Record<string, unknown> = {}) {
  return { id, name: `Team Name ${id}`, abbrev: `T${id}`, roster: { entries }, ...extra };
}

// The whole response.
const league = (teams: object[]) => ({ scoringPeriodId: 13, teams });

// --- Tests --------------------------------------------------------------
describe("extractLeague", () => {
  it("flattens teams, players, and roster slots (happy path)", () => {
    const result = extractLeague(league([team(1, [entry(100), entry(101, {}, 20)]), team(2, [entry(200)])]));

    expect(result.scoringPeriod).toBe(13);
    expect(result.teams).toEqual([
      { id: 1, name: "Team Name 1", abbrev: "T1" },
      { id: 2, name: "Team Name 2", abbrev: "T2" },
    ]);
    expect(result.players).toHaveLength(3); // toHaveLength = assert len(x) == 3
    expect(result.players[0]).toEqual({
      id: 100,
      fullName: "Player 100",
      position: "RB",
      proTeamId: 12,
      injuryStatus: "ACTIVE",
    });
    expect(result.rosterSlots).toEqual([
      { teamId: 1, playerId: 100, lineupSlotId: 2 },
      { teamId: 1, playerId: 101, lineupSlotId: 20 },
      { teamId: 2, playerId: 200, lineupSlotId: 2 },
    ]);
  });

  // Parameterized: every position id we know, plus one we don't.
  it.each([
    [1, "QB"],
    [2, "RB"],
    [3, "WR"],
    [4, "TE"],
    [5, "K"],
    [16, "D/ST"],
    [99, null], // unknown id -> null, not a crash
  ])("maps position id %s -> %s", (positionId, expected) => {
    const result = extractLeague(league([team(1, [entry(100, { defaultPositionId: positionId })])]));
    expect(result.players[0].position).toBe(expected);
  });

  // This is the bug we caught with real data: the entry says "NORMAL",
  // the player says the real status. The player's must win.
  it("uses the player's injury status, not the roster entry's", () => {
    const result = extractLeague(league([team(1, [entry(100, { injuryStatus: "OUT" })])]));
    expect(result.players[0].injuryStatus).toBe("OUT");
  });

  it("treats a missing or empty injury status as null (e.g. D/ST)", () => {
    const result = extractLeague(
      league([team(1, [entry(100, { injuryStatus: undefined }), entry(101, { injuryStatus: "" })])]),
    );
    expect(result.players.map((p) => p.injuryStatus)).toEqual([null, null]);
  });

  it("falls back to abbrev, then 'Team <id>', for team names", () => {
    const result = extractLeague(
      league([team(1, [entry(100)], { name: undefined }), team(2, [entry(200)], { name: "", abbrev: undefined })]),
    );
    expect(result.teams.map((t) => t.name)).toEqual(["T1", "Team 2"]);
  });

  it("allows one team with an empty roster", () => {
    const result = extractLeague(league([team(1, [entry(100)]), team(2, [])]));
    expect(result.teams).toHaveLength(2);
    expect(result.rosterSlots).toHaveLength(1);
  });

  // Invalid input ---------------------------------------------------------
  it("throws when there's no teams list", () => {
    expect(() => extractLeague({})).toThrow("no teams list");
    expect(() => extractLeague(null)).toThrow("no teams list");
  });

  it("throws when a team has no id", () => {
    expect(() => extractLeague(league([{ roster: { entries: [] } }]))).toThrow("Team 0 has no id");
  });

  it("throws when a team has no roster (instead of saving an empty team)", () => {
    expect(() => extractLeague(league([team(1, [entry(100)]), { id: 2, name: "No Roster" }]))).toThrow(
      "Team 2 has no roster",
    );
  });

  it("throws when a player is missing an id or name", () => {
    const noName = league([team(1, [entry(100, { fullName: undefined })])]);
    expect(() => extractLeague(noName)).toThrow("Team 1, roster entry 0: missing player id or name");
  });

  // The fail-safe check: never return "zero players" for the database to save.
  it("throws when no team has any players", () => {
    expect(() => extractLeague(league([team(1, []), team(2, [])]))).toThrow("no rostered players");
  });
});
