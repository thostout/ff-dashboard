// league.test.ts — unit tests for extractLeague (in league.ts).
// Fake data shaped like the real ESPN all-rosters response. Run with: npm test
import { describe, it, expect } from "vitest";
import { extractFreeAgents, extractLeague, extractTradeDeadline } from "./league.js";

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

// The whole response. seasonId matters for stats (Step 6): only this
// season's numbers count.
const league = (teams: object[], extra: Record<string, unknown> = {}) => ({
  seasonId: 2026,
  scoringPeriodId: 13,
  teams,
  ...extra,
});

// One entry of a player's `stats` list. source 0 = actual, 1 = projected;
// split 0 = season, 1 = one week.
function stat(source: number, split: number, appliedTotal: number, extra: Record<string, unknown> = {}) {
  return { seasonId: 2026, statSourceId: source, statSplitTypeId: split, scoringPeriodId: 0, appliedTotal, ...extra };
}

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

  // --- Stats and lineup slots (Step 6) -------------------------------------
  it("reads this season's actual, rest-of-season, and this week's numbers", () => {
    const stats = [
      stat(0, 0, 308.5, { appliedAverage: 28.05 }), // actual season: 11 games
      stat(1, 0, 135.9), // projected rest of season
      stat(1, 1, 23.8, { scoringPeriodId: 13 }), // projected THIS week
      stat(1, 1, 99, { scoringPeriodId: 12 }), // last week's projection: ignored
      stat(0, 0, 999, { seasonId: 2025, appliedAverage: 50 }), // LAST season: ignored
    ];
    const result = extractLeague(league([team(1, [entry(100, { stats })])]));
    expect(result.stats).toEqual([
      { playerId: 100, seasonPoints: 308.5, gamesPlayed: 11, rosProjected: 135.9, weekProjected: 23.8 },
    ]);
  });

  it("uses nulls for missing stats, and 0 games when the average is 0", () => {
    const result = extractLeague(
      league([team(1, [entry(100), entry(101, { stats: [stat(0, 0, 0, { appliedAverage: 0 })] })])]),
    );
    expect(result.stats).toEqual([
      { playerId: 100, seasonPoints: null, gamesPlayed: null, rosProjected: null, weekProjected: null },
      { playerId: 101, seasonPoints: 0, gamesPlayed: 0, rosProjected: null, weekProjected: null },
    ]);
  });

  it("ignores all stats when the response has no seasonId (can't tell which season)", () => {
    const data = { ...league([team(1, [entry(100, { stats: [stat(1, 0, 50)] })])]), seasonId: undefined };
    expect(extractLeague(data).stats[0].rosProjected).toBeNull();
  });

  it("reads lineup slot counts, keeping only slots that exist", () => {
    const settings = { rosterSettings: { lineupSlotCounts: { "0": 1, "2": 2, "3": 0, "23": 1, "20": 7 } } };
    expect(extractLeague(league([team(1, [entry(100)])], { settings })).lineupSlots).toEqual([
      { slotId: 0, count: 1 },
      { slotId: 2, count: 2 },
      { slotId: 20, count: 7 },
      { slotId: 23, count: 1 },
    ]);
  });

  it("returns no lineup slots (not an error) when settings are missing", () => {
    expect(extractLeague(league([team(1, [entry(100)])])).lineupSlots).toEqual([]);
  });
});

// --- Free agents (Step 7) -------------------------------------------------
// Shaped like ESPN's kona_player_info response: { players: [{ status, player, ... }] }
function fa(id: number, status = "FREEAGENT", extra: Record<string, unknown> = {}, player: Record<string, unknown> = {}) {
  return {
    id,
    status,
    waiverProcessDate: 0,
    onTeamId: 0,
    ...extra,
    player: {
      id,
      fullName: `FA ${id}`,
      defaultPositionId: 4, // TE
      proTeamId: 12,
      injuryStatus: "ACTIVE",
      ownership: { percentOwned: 47.8 },
      stats: [stat(0, 0, 104.4, { appliedAverage: 8.7 }), stat(1, 0, 35.7), stat(1, 1, 7.1, { scoringPeriodId: 13 })],
      ...player,
    },
  };
}

describe("extractFreeAgents", () => {
  it("parses players, stats, and free-agent details (happy path)", () => {
    const result = extractFreeAgents({ players: [fa(500)] }, 2026, 13);
    expect(result.players).toEqual([
      { id: 500, fullName: "FA 500", position: "TE", proTeamId: 12, injuryStatus: "ACTIVE" },
    ]);
    // Same stats parser as rostered players: 104.4 / 8.7 = 12 games.
    expect(result.stats).toEqual([
      { playerId: 500, seasonPoints: 104.4, gamesPlayed: 12, rosProjected: 35.7, weekProjected: 7.1 },
    ]);
    expect(result.freeAgents).toEqual([{ playerId: 500, status: "FREEAGENT", waiverDate: null, percentOwned: 47.8 }]);
  });

  it("turns a waiver date (milliseconds) into ISO time, only for WAIVERS", () => {
    const ms = Date.UTC(2026, 11, 9, 8); // Dec 9, 08:00 UTC (months count from 0!)
    const result = extractFreeAgents(
      { players: [fa(1, "WAIVERS", { waiverProcessDate: ms }), fa(2, "FREEAGENT", { waiverProcessDate: ms })] },
      2026,
      13,
    );
    expect(result.freeAgents.map((f) => f.waiverDate)).toEqual(["2026-12-09T08:00:00.000Z", null]);
  });

  it("skips bad entries instead of failing the whole list", () => {
    const players = [
      fa(1),
      null, // not an object
      { status: "FREEAGENT" }, // no player
      fa(2, "FREEAGENT", {}, { fullName: undefined }), // no name
      fa(3, "ONTEAM"), // not available
      fa(1), // duplicate
      fa(4, "WAIVERS", {}, { ownership: undefined }), // no ownership: fine, null
    ];
    const result = extractFreeAgents({ players }, 2026, 13);
    expect(result.freeAgents.map((f) => f.playerId)).toEqual([1, 4]);
    expect(result.freeAgents[1].percentOwned).toBeNull();
    expect(result.players).toHaveLength(2);
  });

  it("returns empty lists for an empty response, and throws with no players list", () => {
    expect(extractFreeAgents({ players: [] }, 2026, 13)).toEqual({ players: [], stats: [], freeAgents: [] });
    expect(() => extractFreeAgents({ error: "nope" }, 2026, 13)).toThrow("no players list");
    expect(() => extractFreeAgents(null, 2026, 13)).toThrow("no players list");
  });
});

// --- Step 8: trade deadline -------------------------------------------------------
describe("extractTradeDeadline", () => {
  it("turns ESPN's milliseconds into an ISO time", () => {
    // The real value from our league: Dec 2, 2026, noon Eastern.
    const data = { settings: { tradeSettings: { deadlineDate: 1796230800000 } } };
    expect(extractTradeDeadline(data)).toBe("2026-12-02T17:00:00.000Z");
  });

  it("returns null when it's missing, zero, or not a number", () => {
    expect(extractTradeDeadline({})).toBeNull();
    expect(extractTradeDeadline({ settings: { tradeSettings: { deadlineDate: 0 } } })).toBeNull();
    expect(extractTradeDeadline({ settings: { tradeSettings: { deadlineDate: "soon" } } })).toBeNull();
  });
});
