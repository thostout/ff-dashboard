// trades.test.ts — tests for the trade finder (trades.ts). Run with: npm test
// Every number below is worked out by hand in the comments, so a failure
// tells you which rule broke.
import { describe, it, expect } from "vitest";
import { findTrades, simulateSide, MAX_IDEAS, MAX_PER_PARTNER } from "./trades.js";
import type { LeagueTeam } from "./store.js";

// A tiny league that starts one QB, one RB and one WR.
const SLOTS = [
  { slotId: 0, count: 1 }, // QB
  { slotId: 2, count: 1 }, // RB
  { slotId: 4, count: 1 }, // WR
];

// Test player: id, position, ppg. VOR = ppg - 10 (any fixed rule works).
type Spec = { id: number; pos: string; ppg: number; slot?: "starter" | "bench" | "ir" };

function league(teams: { id: number; players: Spec[] }[]) {
  const values = new Map<number, { ppg: number; vor: number }>();
  const leagueTeams: LeagueTeam[] = teams.map((t) => ({
    teamId: t.id,
    name: `Team ${t.id}`,
    players: t.players.map((s) => {
      values.set(s.id, { ppg: s.ppg, vor: s.ppg - 10 });
      return { playerId: s.id, name: `P${s.id}`, position: s.pos, slot: s.slot ?? "bench" };
    }),
  }));
  return { teams: leagueTeams, values };
}

// Shorthand: [give ids, get ids, myGain, theirGain] for each idea.
function summary(ideas: ReturnType<typeof findTrades>) {
  return ideas.map((i) => [i.give.map((p) => p.playerId), i.get.map((p) => p.playerId), i.myGain, i.theirGain]);
}

// You: two good QBs, weak RB and WR. Lineup now: 20 + 5 + 6 = 31.
const ME = [
  { id: 1, pos: "QB", ppg: 20 },
  { id: 2, pos: "QB", ppg: 19 },
  { id: 3, pos: "RB", ppg: 5 },
  { id: 4, pos: "WR", ppg: 6 },
];
// Them: a weak QB, deep at RB and WR. Lineup now: 8 + 14 + 13 = 35.
const DEEP = [
  { id: 11, pos: "QB", ppg: 8 },
  { id: 12, pos: "RB", ppg: 14 },
  { id: 13, pos: "RB", ppg: 12 },
  { id: 14, pos: "WR", ppg: 13 },
  { id: 15, pos: "WR", ppg: 11 },
];

describe("findTrades", () => {
  it("finds win-win trades, best for you first, including 1-for-2", () => {
    const { teams, values } = league([
      { id: 1, players: ME },
      { id: 2, players: DEEP },
    ]);
    const ideas = findTrades(1, teams, values, SLOTS);
    // Best: give QB 19, get RB 14 + WR 13.
    //   You: QB 20 + RB 14 + WR 13 = 47 (drop RB 5 to make room), +16.
    //   Them: QB 19 + RB 12 + WR 11 = 42, +7.
    // Next: the same with your QB 20: you 19 + 14 + 13 = 46 (+15), them 20 + 12 + 11 = 43 (+8).
    expect(summary(ideas)).toEqual([
      [[2], [12, 14], 16, 7],
      [[1], [12, 14], 15, 8],
    ]);
    expect(ideas[0].myDrop?.playerId).toBe(3); // RB 5: your lowest value
    expect(ideas[0].theirDrop).toBeNull(); // they receive fewer, nobody to drop
    expect(ideas[0].partnerName).toBe("Team 2");
  });

  it("never suggests a trade that only helps you", () => {
    // Each of your players is worse than their starter at his position (QB
    // 20/18 < 25, RB 5 < 15, WR 11 < 12), so nothing you send can improve
    // their lineup: every trade gives them +0 or worse, however good it is
    // for you (their RB 14 would be +9 for you).
    const { teams, values } = league([
      { id: 1, players: [{ id: 1, pos: "QB", ppg: 20 }, { id: 2, pos: "QB", ppg: 18 }, { id: 3, pos: "RB", ppg: 5 }, { id: 4, pos: "WR", ppg: 11 }] },
      { id: 2, players: [{ id: 11, pos: "QB", ppg: 25 }, { id: 12, pos: "RB", ppg: 15 }, { id: 13, pos: "RB", ppg: 14 }, { id: 14, pos: "WR", ppg: 12 }] },
    ]);
    expect(findTrades(1, teams, values, SLOTS)).toEqual([]);
  });

  it("skips throw-ins: a bigger trade must beat its 1-for-1 by 1+ ppg", () => {
    // Their RB 2 never starts for you, so adding him to any trade gains you
    // nothing (and costs you a drop). He must never appear.
    const { teams, values } = league([
      { id: 1, players: [{ id: 1, pos: "QB", ppg: 20 }, { id: 2, pos: "QB", ppg: 18 }, { id: 3, pos: "RB", ppg: 5 }, { id: 4, pos: "WR", ppg: 15 }] },
      { id: 2, players: [{ id: 11, pos: "QB", ppg: 10 }, { id: 12, pos: "RB", ppg: 15 }, { id: 13, pos: "RB", ppg: 14 }, { id: 14, pos: "WR", ppg: 12 }, { id: 16, pos: "RB", ppg: 2 }] },
    ]);
    const ideas = findTrades(1, teams, values, SLOTS);
    expect(ideas.length).toBeGreaterThan(0);
    for (const idea of ideas) expect(idea.get.map((p) => p.playerId)).not.toContain(16);
  });

  it(`caps ideas at ${MAX_PER_PARTNER} per team and ${MAX_IDEAS} in total`, () => {
    // Eight identical deep teams: plenty of ideas, but only 2 each, 6 total.
    const others = [2, 3, 4, 5, 6, 7, 8, 9].map((id) => ({
      id,
      players: DEEP.map((p) => ({ ...p, id: p.id + id * 100 })),
    }));
    const { teams, values } = league([{ id: 1, players: ME }, ...others]);
    const ideas = findTrades(1, teams, values, SLOTS);
    expect(ideas).toHaveLength(MAX_IDEAS);
    const perTeam = new Map<number, number>();
    for (const i of ideas) perTeam.set(i.partnerTeamId, (perTeam.get(i.partnerTeamId) ?? 0) + 1);
    expect(Math.max(...perTeam.values())).toBeLessThanOrEqual(MAX_PER_PARTNER);
  });

  it("ignores IR players and players without a value", () => {
    const { teams, values } = league([
      { id: 1, players: ME },
      { id: 2, players: [...DEEP, { id: 20, pos: "RB", ppg: 40, slot: "ir" }, { id: 21, pos: "WR", ppg: 30 }] },
    ]);
    values.delete(21); // no value for WR 21
    for (const idea of findTrades(1, teams, values, SLOTS)) {
      expect(idea.get.map((p) => p.playerId)).not.toContain(20);
      expect(idea.get.map((p) => p.playerId)).not.toContain(21);
    }
  });

  it("returns [] for an unknown team or a league of one", () => {
    const { teams, values } = league([{ id: 1, players: ME }]);
    expect(findTrades(99, teams, values, SLOTS)).toEqual([]);
    expect(findTrades(1, teams, values, SLOTS)).toEqual([]);
  });
});

describe("simulateSide", () => {
  const side = (id: number, position: string, ppg: number) => ({ playerId: id, name: `P${id}`, position, ppg, vor: ppg - 10 });

  it("receiving an extra player drops the lowest-value player not in the trade", () => {
    // Team: QB 8, RB 14, WR 13. Give QB 8, get QB 19 + RB 3 (a 2-for-1 from
    // the other side). RB 3 is the lowest value, but he just ARRIVED, so the
    // drop is the lowest of the rest: QB 8 is gone, so it's WR 13 vs RB 14 -> WR 13.
    const team = [side(1, "QB", 8), side(2, "RB", 14), side(3, "WR", 13)];
    const r = simulateSide(team, [team[0]], [side(9, "QB", 19), side(10, "RB", 3)], SLOTS);
    expect(r.drop?.playerId).toBe(3);
    expect(r.ppg).toBe(19 + 14); // WR slot now empty: 0
  });

  it("an even swap drops nobody", () => {
    const team = [side(1, "QB", 8), side(2, "RB", 14)];
    const r = simulateSide(team, [team[0]], [side(9, "QB", 19)], SLOTS);
    expect(r).toEqual({ ppg: 33, drop: null });
  });
});
