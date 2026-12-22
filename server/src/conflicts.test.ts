// conflicts.test.ts — tests for findByeConflicts (in conflicts.ts).
// Each test builds a tiny roster by hand, so the rule being tested is easy to see.
import { describe, it, expect } from "vitest";
import { findByeConflicts } from "./conflicts.js";
import type { RosterRow } from "./store.js";

// Fixture builder: one roster row. Defaults to a starting RB with bye week 10.
function p(name: string, extra: Partial<RosterRow> = {}): RosterRow {
  // Partial<RosterRow> = "a RosterRow where every field is optional",
  // so a test passes only the fields it cares about.
  return {
    playerId: 0, // these tests don't look at ids
    lineupSlotId: null, // or at exact slots / projections (Step 7)
    weekProjected: null,
    adds: null,
    drops: null,
    name,
    position: "RB",
    nflTeam: "KC",
    byeWeek: 10,
    slot: "starter",
    injuryStatus: "ACTIVE",
    opponent: null,
    isHome: null,
    kickoff: null,
    ...extra,
  };
}

describe("findByeConflicts", () => {
  it("flags a starter on bye whose position has no backup (the real week-14 case)", () => {
    const roster = [
      p("Trey McBride", { position: "TE", nflTeam: "ARI", byeWeek: 14 }),
      p("Some Back", { byeWeek: 7 }),
    ];
    expect(findByeConflicts(roster, 13)).toEqual([
      {
        week: 14,
        onBye: [roster[0]],
        startersOnBye: [roster[0]],
        uncoveredPositions: ["TE"],
      },
    ]);
  });

  it("does not mark a position uncovered when a backup isn't on bye", () => {
    const starter = p("Starter TE", { position: "TE", byeWeek: 14 });
    const backup = p("Backup TE", { position: "TE", byeWeek: 9, slot: "bench" });
    const [week14] = findByeConflicts([starter, backup], 13);
    expect(week14.startersOnBye).toEqual([starter]); // still a starter on bye...
    expect(week14.uncoveredPositions).toEqual([]); // ...but you can swap in the backup
  });

  // Regression test: an injured backup can't fill in, so it must not count as cover.
  it("does not count a player on IR as a backup", () => {
    const starter = p("Starter WR", { position: "WR", byeWeek: 14 });
    const injured = p("Injured WR", { position: "WR", byeWeek: 11, slot: "ir" });
    const [week14] = findByeConflicts([starter, injured], 13);
    expect(week14.uncoveredPositions).toEqual(["WR"]);
  });

  it("lists bench players on bye without flagging them", () => {
    const bench = p("Bench Guy", { byeWeek: 14, slot: "bench" });
    const other = p("Other RB", { byeWeek: 9 });
    const [week14] = findByeConflicts([bench, other], 13);
    expect(week14.onBye).toEqual([bench]);
    expect(week14.startersOnBye).toEqual([]);
    expect(week14.uncoveredPositions).toEqual([]); // the other RB covers it
  });

  it("marks a position uncovered even if only bench players are there", () => {
    // Two kickers, both on bye week 11: nobody can kick that week.
    const roster = [
      p("K One", { position: "K", byeWeek: 11 }),
      p("K Two", { position: "K", byeWeek: 11, slot: "bench" }),
    ];
    expect(findByeConflicts(roster, 5)[0].uncoveredPositions).toEqual(["K"]);
  });

  it("includes the current week, ignores past weeks", () => {
    const roster = [p("Past", { byeWeek: 12 }), p("Now", { byeWeek: 13 }), p("Later", { byeWeek: 14 })];
    expect(findByeConflicts(roster, 13).map((w) => w.week)).toEqual([13, 14]);
  });

  it("sorts weeks as numbers, not text (9 before 10)", () => {
    const roster = [p("A", { byeWeek: 10 }), p("B", { byeWeek: 9 })];
    expect(findByeConflicts(roster, 1).map((w) => w.week)).toEqual([9, 10]);
  });

  it("groups several players with the same bye into one week", () => {
    const roster = [p("A", { byeWeek: 11 }), p("B", { position: "WR", byeWeek: 11 }), p("C", { byeWeek: 5 })];
    const result = findByeConflicts(roster, 1);
    expect(result.map((w) => w.week)).toEqual([5, 11]);
    expect(result[1].onBye.map((x) => x.name)).toEqual(["A", "B"]);
  });

  it("ignores players with no bye week (e.g. released free agents)", () => {
    const roster = [p("Free Agent", { nflTeam: null, byeWeek: null })];
    expect(findByeConflicts(roster, 1)).toEqual([]);
  });

  // Empty states -----------------------------------------------------------
  it("returns [] when all byes are in the past (late season)", () => {
    expect(findByeConflicts([p("A", { byeWeek: 5 })], 15)).toEqual([]);
  });

  it("returns [] for an empty roster", () => {
    expect(findByeConflicts([], 1)).toEqual([]);
  });
});
