// matchup.test.ts — unit tests for extractMatchup (in matchup.ts).
// Fake data only (shaped like the real ESPN response we inspected), so no
// network or cookies needed. Run with: npm test
import { describe, it, expect } from "vitest";
import { extractMatchup, extractLeagueScoreboard } from "./matchup.js";

const ME = 7;
const THEM = 3;

// --- Fixture builders ---------------------------------------------------
// Small functions that build fake ESPN data, so each test only spells out
// what's different about it. (Like a pytest fixture or factory function.)

// One side of a game. `extra` lets a test override or add fields.
// `...extra` is "spread": copy all of extra's fields in (Python: {**extra}).
function side(teamId: number, extra: Record<string, unknown> = {}) {
  return { teamId, totalPointsLive: 50, totalPoints: 40, totalProjectedPointsLive: 100, ...extra };
}

// A game in week `week`. away = null means a bye (no away team).
function game(week: number, home: object, away: object | null, extra: Record<string, unknown> = {}) {
  return {
    matchupPeriodId: week,
    home,
    ...(away ? { away } : {}), // only include `away` if there is one
    winner: "UNDECIDED",
    playoffTierType: "NONE",
    ...extra,
  };
}

// The whole league response: current week, games, and two named teams.
function league(week: number, schedule: object[]) {
  return {
    status: { currentMatchupPeriod: week },
    schedule,
    teams: [
      { id: ME, name: "My Team", abbrev: "ME" },
      { id: THEM, name: "Rival Team", abbrev: "RIV" },
    ],
  };
}

// --- Tests --------------------------------------------------------------
describe("extractMatchup", () => {
  it("finds my game this week when I'm home (happy path)", () => {
    const data = league(13, [
      game(12, side(ME), side(THEM)), // last week: should be ignored
      game(13, side(ME, { totalPointsLive: 9.2 }), side(THEM, { totalPointsLive: 0 })),
    ]);
    // toEqual compares the whole object field by field.
    expect(extractMatchup(data, ME)).toEqual({
      week: 13,
      isPlayoff: false,
      me: { name: "My Team", points: 9.2, projected: 100 },
      opponent: { name: "Rival Team", points: 0, projected: 100 },
      status: "in_progress",
    });
  });

  it("finds my game when I'm the away team", () => {
    const data = league(13, [game(13, side(THEM, { totalPointsLive: 80 }), side(ME, { totalPointsLive: 70 }))]);
    const m = extractMatchup(data, ME);
    // `?.` because m could be null; the test fails clearly if it is.
    expect(m?.me).toEqual({ name: "My Team", points: 70, projected: 100 });
    expect(m?.opponent?.name).toBe("Rival Team");
  });

  // it.each runs the same test once per row (like @pytest.mark.parametrize).
  it.each([
    // [ESPN winner, am I home?, expected status]
    ["HOME", true, "won"],
    ["HOME", false, "lost"],
    ["AWAY", true, "lost"],
    ["AWAY", false, "won"],
    ["TIE", true, "tie"],
    ["UNDECIDED", true, "in_progress"],
    ["SOMETHING_NEW", true, "in_progress"], // unknown value: don't crash
  ])("winner=%s, iAmHome=%s -> %s", (winner, iAmHome, expected) => {
    const g = iAmHome
      ? game(13, side(ME), side(THEM), { winner })
      : game(13, side(THEM), side(ME), { winner });
    expect(extractMatchup(league(13, [g]), ME)?.status).toBe(expected);
  });

  it("marks playoff games", () => {
    const data = league(15, [game(15, side(ME), side(THEM), { playoffTierType: "WINNERS_BRACKET" })]);
    expect(extractMatchup(data, ME)?.isPlayoff).toBe(true);
  });

  // Edge cases --------------------------------------------------------------
  it("returns null when I have no game this week (e.g. playoffs not scheduled yet)", () => {
    const data = league(15, [game(13, side(ME), side(THEM)), game(14, side(ME), side(THEM))]);
    expect(extractMatchup(data, ME)).toBeNull();
  });

  it("returns opponent: null on a bye (game with no away team)", () => {
    const m = extractMatchup(league(15, [game(15, side(ME), null)]), ME);
    expect(m?.opponent).toBeNull();
    expect(m?.me.name).toBe("My Team");
  });

  it("falls back to totalPoints, then 0, when live points are missing", () => {
    const data = league(13, [
      game(13, side(ME, { totalPointsLive: undefined }), side(THEM, { totalPointsLive: undefined, totalPoints: undefined })),
    ]);
    const m = extractMatchup(data, ME);
    expect(m?.me.points).toBe(40);
    expect(m?.opponent?.points).toBe(0);
  });

  it("falls back to abbrev, then 'Team <id>', when names are missing", () => {
    const data = {
      ...league(13, [game(13, side(ME), side(99))]),
      teams: [{ id: ME, abbrev: "ME" }], // no full name; team 99 not listed
    };
    const m = extractMatchup(data, ME);
    expect(m?.me.name).toBe("ME");
    expect(m?.opponent?.name).toBe("Team 99");
  });

  // Invalid input ---------------------------------------------------------
  it("throws when schedule or teams are missing", () => {
    expect(() => extractMatchup({}, ME)).toThrow("no schedule/teams");
    expect(() => extractMatchup(null, ME)).toThrow("no schedule/teams");
  });

  it("throws when the current week is missing", () => {
    const data = { schedule: [], teams: [], status: {} };
    expect(() => extractMatchup(data, ME)).toThrow("no current week");
  });
});

// --- extractLeagueScoreboard (Step 5.75) ------------------------------------
// Two more teams, so there's a game that doesn't involve me.
const A = 1;
const B = 2;

describe("extractLeagueScoreboard", () => {
  it("returns this week's OTHER games, not mine and not other weeks", () => {
    const data = league(13, [
      game(12, side(A), side(B)), // last week: ignored
      game(13, side(ME), side(THEM)), // my game: has its own card
      game(13, side(A, { totalPointsLive: 98.2 }), side(B, { totalPointsLive: 104.6 })),
    ]);
    expect(extractLeagueScoreboard(data, ME)).toEqual([
      {
        // A and B aren't in league()'s team list, so they get "Team <id>".
        home: { name: "Team 1", points: 98.2, projected: 100 },
        away: { name: "Team 2", points: 104.6, projected: 100 },
        winner: null,
      },
    ]);
  });

  it.each([
    ["HOME", "home"],
    ["AWAY", "away"],
    ["TIE", "tie"],
    ["UNDECIDED", null],
    ["SOMETHING_NEW", null], // unknown value: treat as still playing
  ])("winner=%s -> %s", (winner, expected) => {
    const data = league(13, [game(13, side(A), side(B), { winner })]);
    expect(extractLeagueScoreboard(data, ME)[0].winner).toBe(expected);
  });

  it("shows another team's bye as away: null", () => {
    const data = league(15, [game(15, side(A), null)]);
    expect(extractLeagueScoreboard(data, ME)[0].away).toBeNull();
  });

  it("returns [] when the only game is mine, or there are no games", () => {
    expect(extractLeagueScoreboard(league(13, [game(13, side(ME), side(THEM))]), ME)).toEqual([]);
    expect(extractLeagueScoreboard(league(13, []), ME)).toEqual([]);
  });

  it("skips a game with no home side instead of crashing", () => {
    const data = league(13, [{ matchupPeriodId: 13, away: side(B) }, game(13, side(A), side(B))]);
    expect(extractLeagueScoreboard(data, ME)).toHaveLength(1);
  });

  it("throws on bad data, same as extractMatchup", () => {
    expect(() => extractLeagueScoreboard({}, ME)).toThrow("no schedule/teams");
    expect(() => extractLeagueScoreboard({ schedule: [], teams: [], status: {} }, ME)).toThrow("no current week");
  });
});
