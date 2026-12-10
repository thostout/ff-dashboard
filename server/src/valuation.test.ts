// valuation.test.ts — unit tests for valuation.ts. Small made-up leagues
// where the right answer is easy to work out by hand. Run with: npm test
import { describe, it, expect } from "vitest";
import { expectedPpg, gamesLeft, replacementLevels, valuePlayers } from "./valuation.js";
import type { ValuationInputs, ValuationPlayer } from "./store.js";

const WEEK = 14; // weeks 14..18 left = 5 weeks

// A player with 10 games at 20 ppg and 100 projected over 5 games (20 ppg).
// Tests override only what they care about.
function stats(extra: Partial<ValuationPlayer> = {}) {
  return { seasonPoints: 200, gamesPlayed: 10, rosProjected: 100, byeWeek: 5, ...extra };
}

describe("gamesLeft", () => {
  it.each([
    // [current week, bye week, expected]
    [14, 5, 5], // bye already passed: weeks 14-18 = 5
    [14, 14, 4], // bye THIS week: 4
    [14, 16, 4], // bye still ahead: 4
    [14, null, 5], // unknown bye: assume none
    [18, null, 1], // last week
    [19, null, 0], // season over: never negative
  ])("week %s, bye %s -> %s games", (week, bye, expected) => {
    expect(gamesLeft(week, bye)).toBe(expected);
  });
});

describe("expectedPpg", () => {
  it("blends the actual average and the projection half and half", () => {
    // actual 300/10 = 30, projected 50/5 = 10 -> (30 + 10) / 2 = 20
    expect(expectedPpg(stats({ seasonPoints: 300, rosProjected: 50 }), WEEK)).toBe(20);
  });

  it("returns 0 when ESPN projects 0 for the rest of the season (IR / out)", () => {
    expect(expectedPpg(stats({ seasonPoints: 248, gamesPlayed: 10, rosProjected: 0 }), WEEK)).toBe(0);
  });

  it("uses only the projection when he hasn't played (or has no actual points)", () => {
    expect(expectedPpg(stats({ gamesPlayed: 0, rosProjected: 60 }), WEEK)).toBe(12);
    expect(expectedPpg(stats({ seasonPoints: null, gamesPlayed: null, rosProjected: 60 }), WEEK)).toBe(12);
  });

  it("uses only the actual average when there's no projection", () => {
    expect(expectedPpg(stats({ rosProjected: null }), WEEK)).toBe(20);
  });

  it("divides the projection by fewer games when his bye is still ahead", () => {
    // 80 projected over 4 games (bye in week 16) = 20, not 80 / 5 = 16
    expect(expectedPpg(stats({ seasonPoints: null, gamesPlayed: null, rosProjected: 80, byeWeek: 16 }), WEEK)).toBe(20);
  });

  it("returns 0 with no information at all", () => {
    expect(expectedPpg({ seasonPoints: null, gamesPlayed: null, rosProjected: null, byeWeek: null }, WEEK)).toBe(0);
  });
});

describe("replacementLevels", () => {
  // Fixture: player `id` at `position` scoring `ppg`.
  const r = (playerId: number, position: string, ppg: number) => ({ playerId, position, ppg });

  it("is the best player at each position who didn't make a starting lineup", () => {
    // 2 teams x 1 QB = 2 QB starters. QBs: 25, 20, 15, 10 -> 15 is the best leftover.
    const players = [r(1, "QB", 25), r(2, "QB", 20), r(3, "QB", 15), r(4, "QB", 10)];
    expect(replacementLevels(players, [{ slotId: 0, count: 1 }], 2)).toEqual({ QB: 15 });
  });

  it("gives the FLEX spot to the best leftover RB/WR/TE, whatever the position", () => {
    // 1 team: 1 RB, 1 WR, 1 FLEX.
    // RB slot takes RB 20, WR slot takes WR 18. Leftovers: RB 16, WR 12.
    // FLEX takes the better leftover, RB 16. Now every RB is starting, so the
    // RB replacement level is 0; the WR replacement is the unpicked WR 12.
    // TE can fill FLEX, so it gets a level too (0: there are no TEs).
    const players = [r(1, "RB", 20), r(2, "RB", 16), r(3, "WR", 18), r(4, "WR", 12)];
    const slots = [
      { slotId: 2, count: 1 }, // RB
      { slotId: 4, count: 1 }, // WR
      { slotId: 23, count: 1 }, // FLEX
    ];
    expect(replacementLevels(players, slots, 1)).toEqual({ RB: 0, WR: 12, TE: 0 });
  });

  it("FLEX makes the deeper position's replacement level higher", () => {
    // Same league, but a 3rd RB (10) exists. FLEX still takes RB 16 (the best
    // leftover), so RB replacement = 10 and WR replacement = 12.
    const players = [r(1, "RB", 20), r(2, "RB", 16), r(5, "RB", 10), r(3, "WR", 18), r(4, "WR", 12)];
    const slots = [
      { slotId: 2, count: 1 },
      { slotId: 4, count: 1 },
      { slotId: 23, count: 1 },
    ];
    expect(replacementLevels(players, slots, 1)).toEqual({ RB: 10, WR: 12, TE: 0 });
  });

  it("ignores bench, IR, and unknown slots", () => {
    const players = [r(1, "QB", 25), r(2, "QB", 20)];
    const slots = [
      { slotId: 0, count: 1 },
      { slotId: 20, count: 7 }, // bench
      { slotId: 21, count: 1 }, // IR
      { slotId: 99, count: 3 }, // something ESPN might add
    ];
    expect(replacementLevels(players, slots, 1)).toEqual({ QB: 20 });
  });
});

describe("valuePlayers", () => {
  // A tiny 2-team league: 1 QB and 1 TE each. Each player's stats are set so
  // his expected ppg is easy: actual average = projection per game = `ppg`.
  function player(playerId: number, position: string | null, ppg: number): ValuationPlayer {
    return { playerId, position, byeWeek: 5, seasonPoints: ppg * 10, gamesPlayed: 10, rosProjected: ppg * 5 };
  }
  const inputs = (players: ValuationPlayer[]): ValuationInputs => ({
    players,
    lineupSlots: [
      { slotId: 0, count: 1 }, // QB
      { slotId: 6, count: 1 }, // TE
    ],
    teamCount: 2,
  });

  it("scores value over replacement, with position and overall ranks", () => {
    const { values, replacement } = valuePlayers(
      inputs([
        player(1, "QB", 25),
        player(2, "QB", 22),
        player(3, "QB", 20), // replacement QB (3rd best, 2 starters)
        player(4, "TE", 16),
        player(5, "TE", 9),
        player(6, "TE", 6), // replacement TE
      ]),
      WEEK,
    );
    expect(replacement).toEqual({ QB: 20, TE: 6 });
    // The TE scoring 16 is worth MORE than the QB scoring 25: 10 above his
    // replacement vs 5 above. That's the whole point of VOR.
    expect(values.get(4)).toEqual({ ppg: 16, vor: 10, posRank: 1, overallRank: 1 });
    expect(values.get(1)).toEqual({ ppg: 25, vor: 5, posRank: 1, overallRank: 2 });
    expect(values.get(3)).toMatchObject({ vor: 0, posRank: 3 });
  });

  it("gives a negative value to players below replacement", () => {
    const { values } = valuePlayers(inputs([player(1, "QB", 25), player(2, "QB", 22), player(3, "QB", 20), player(4, "QB", 12)]), WEEK);
    expect(values.get(4)?.vor).toBe(-8);
  });

  it("skips players with an unknown position", () => {
    const { values } = valuePlayers(inputs([player(1, "QB", 25), player(2, null, 30)]), WEEK);
    expect(values.has(2)).toBe(false);
    expect(values.size).toBe(1);
  });

  it("returns no values without lineup settings or teams (instead of guessing)", () => {
    const players = [player(1, "QB", 25)];
    expect(valuePlayers({ players, lineupSlots: [], teamCount: 2 }, WEEK).values.size).toBe(0);
    expect(valuePlayers({ ...inputs(players), teamCount: 0 }, WEEK).values.size).toBe(0);
  });

  it("handles an empty player pool", () => {
    expect(valuePlayers(inputs([]), WEEK)).toEqual({ values: new Map(), replacement: { QB: 0, TE: 0 } });
  });
});
