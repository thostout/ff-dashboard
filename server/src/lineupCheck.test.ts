// lineupCheck.test.ts — tests for checkLineup (in lineupCheck.ts) and
// isStale (in freshness.ts).
// Every test passes its own `now`, so results never depend on when the tests run.
import { describe, it, expect } from "vitest";
import { checkLineup } from "./lineupCheck.js";
import { isStale, ageInHours } from "./freshness.js";
import type { RosterRow } from "./store.js";

const WEEK = 13;
// Times in UTC. Kickoff = Sunday 1 PM Eastern.
const SATURDAY = new Date("2026-12-05T15:00:00Z");
const KICKOFF = "2026-12-06T18:00:00.000Z";
const SUNDAY_AFTER_KICKOFF = new Date("2026-12-06T19:00:00Z");

// Fixture builder: a healthy starting RB on KC, bye week 5, playing Sunday.
function p(name: string, extra: Partial<RosterRow> = {}): RosterRow {
  return {
    playerId: 0, // these tests don't look at ids
    lineupSlotId: null, // or at exact slots / projections (Step 7)
    weekProjected: null,
    adds: null,
    drops: null,
    name,
    position: "RB",
    nflTeam: "KC",
    byeWeek: 5,
    slot: "starter",
    injuryStatus: "ACTIVE",
    opponent: "ARI",
    isHome: true,
    kickoff: KICKOFF,
    ...extra,
  };
}

// Just the (name, label) pairs, to keep expectations short.
const labels = (roster: RosterRow[], now = SATURDAY) =>
  checkLineup(roster, WEEK, now).flags.map((f) => [f.player.name, f.label]);

describe("checkLineup", () => {
  it("returns no flags when every starter is healthy (the happy path)", () => {
    expect(checkLineup([p("A"), p("B")], WEEK, SATURDAY)).toEqual({
      week: WEEK,
      flags: [],
      uncoveredPositions: [],
    });
  });

  // One row per rule in the plan's table.
  it.each([
    ["on bye this week", { byeWeek: WEEK, kickoff: null }, "bye", "BYE"],
    ["OUT", { injuryStatus: "OUT" }, "out", "OUT"],
    ["on injured reserve", { injuryStatus: "INJURY_RESERVE" }, "out", "IR"],
    ["suspended", { injuryStatus: "SUSPENSION" }, "out", "SUSP"],
    ["released (no NFL team)", { nflTeam: null, kickoff: null }, "out", "FA"],
    ["QUESTIONABLE", { injuryStatus: "QUESTIONABLE" }, "questionable", "Q"],
    ["DOUBTFUL", { injuryStatus: "DOUBTFUL" }, "questionable", "D"],
    ["an unknown status", { injuryStatus: "DAY_TO_DAY" }, "questionable", "DAY_TO_DAY"],
  ] as const)("flags a starter who is %s", (_desc, extra, reason, label) => {
    const [flag] = checkLineup([p("Starter", extra)], WEEK, SATURDAY).flags;
    expect(flag).toMatchObject({ reason, label });
  });

  it("does not flag healthy statuses or a missing status (D/ST)", () => {
    const roster = [p("Normal", { injuryStatus: "NORMAL" }), p("Defense", { position: "D/ST", injuryStatus: null })];
    expect(labels(roster)).toEqual([]);
  });

  it("ignores bench and IR players, even if injured", () => {
    const roster = [p("Bench", { slot: "bench", injuryStatus: "OUT" }), p("Hurt", { slot: "ir", injuryStatus: "OUT" })];
    expect(labels(roster)).toEqual([]);
  });

  it("skips starters whose game already started (locked)", () => {
    const roster = [p("Played Thu", { injuryStatus: "QUESTIONABLE" })];
    expect(labels(roster, SATURDAY)).toEqual([["Played Thu", "Q"]]); // before kickoff: flagged
    expect(labels(roster, SUNDAY_AFTER_KICKOFF)).toEqual([]); // after kickoff: locked
  });

  it("lists won't-play flags before might-not-play flags", () => {
    const roster = [p("Q Guy", { injuryStatus: "QUESTIONABLE" }), p("Bye Guy", { byeWeek: WEEK }), p("Out Guy", { injuryStatus: "OUT" })];
    expect(labels(roster)).toEqual([
      ["Bye Guy", "BYE"],
      ["Out Guy", "OUT"],
      ["Q Guy", "Q"],
    ]);
  });

  // Uncovered positions ------------------------------------------------------
  it("marks a flagged position uncovered when nobody healthy can swap in", () => {
    const roster = [
      p("Starting TE", { position: "TE", injuryStatus: "OUT" }),
      p("Bench TE on bye", { position: "TE", slot: "bench", byeWeek: WEEK }),
      p("IR TE", { position: "TE", slot: "ir" }), // IR can't swap in
    ];
    expect(checkLineup(roster, WEEK, SATURDAY).uncoveredPositions).toEqual(["TE"]);
  });

  it("does not mark it uncovered when a healthy bench player can swap in", () => {
    const roster = [p("Starting TE", { position: "TE", injuryStatus: "OUT" }), p("Backup TE", { position: "TE", slot: "bench" })];
    expect(checkLineup(roster, WEEK, SATURDAY).uncoveredPositions).toEqual([]);
  });

  it("does not count a bench player whose game already started as a swap-in", () => {
    const roster = [
      p("Starting WR", { position: "WR", injuryStatus: "QUESTIONABLE", kickoff: "2026-12-07T01:20:00.000Z" }), // Sun night
      p("Bench WR", { position: "WR", slot: "bench" }), // played Sun 1 PM, already locked
    ];
    expect(checkLineup(roster, WEEK, SUNDAY_AFTER_KICKOFF).uncoveredPositions).toEqual(["WR"]);
  });

  it("only reports uncovered positions that have a flagged starter", () => {
    // Only one kicker and he's healthy: nothing to report.
    expect(checkLineup([p("Kicker", { position: "K" })], WEEK, SATURDAY).uncoveredPositions).toEqual([]);
  });

  it("handles an empty roster", () => {
    expect(checkLineup([], WEEK, SATURDAY)).toEqual({ week: WEEK, flags: [], uncoveredPositions: [] });
  });
});

describe("isStale / ageInHours", () => {
  const now = new Date("2026-12-07T12:00:00Z");

  it("computes age in hours", () => {
    expect(ageInHours("2026-12-07T09:00:00Z", now)).toBe(3);
  });

  it("is fresh within 12 hours, stale after", () => {
    expect(isStale("2026-12-07T01:00:00Z", now)).toBe(false); // 11 hours
    expect(isStale("2026-12-06T23:00:00Z", now)).toBe(true); // 13 hours
  });

  it("accepts a custom limit", () => {
    expect(isStale("2026-12-07T09:00:00Z", now, 2)).toBe(true); // 3 hours > 2
  });

  it("treats an unreadable timestamp as stale (safe default)", () => {
    expect(isStale("not a date", now)).toBe(true);
  });
});
