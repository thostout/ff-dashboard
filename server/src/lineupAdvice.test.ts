// lineupAdvice.test.ts — tests for suggestSwaps (in lineupAdvice.ts).
// Every test passes its own `now`, so results never depend on the clock.
import { describe, it, expect } from "vitest";
import { suggestSwaps } from "./lineupAdvice.js";

// Saturday before a Sunday 1 PM Eastern kickoff.
const SATURDAY = new Date("2026-12-12T15:00:00Z");
const SUNDAY = "2026-12-13T18:00:00.000Z";
const THURSDAY_NIGHT = "2026-12-11T01:15:00.000Z"; // already played by Saturday

// Fixture builder: id, position, lineup slot (20 = bench), weekly projection.
let nextId = 1;
function p(position: string, lineupSlotId: number, weekProjected: number | null, extra = {}) {
  return {
    playerId: nextId++,
    name: `${position}${weekProjected}`,
    position,
    slot: lineupSlotId === 20 ? ("bench" as const) : lineupSlotId === 21 ? ("ir" as const) : ("starter" as const),
    lineupSlotId,
    weekProjected,
    kickoff: SUNDAY,
    injuryStatus: "ACTIVE",
    ...extra,
  };
}
// Shorthand: just [start name, sit name, gain] for each swap.
const run = (roster: ReturnType<typeof p>[], now = SATURDAY) =>
  suggestSwaps(roster, now).map((s) => [s.start.name, s.sit.name, s.gain]);

describe("suggestSwaps", () => {
  it("starts the better bench player at the same position", () => {
    // Like this week: Butker (K, 0) starting, Santos (K, 9.5) on the bench.
    expect(run([p("K", 17, 0), p("K", 20, 9.5)])).toEqual([["K9.5", "K0", 9.5]]);
  });

  it("needs a gain of at least 1.0", () => {
    expect(run([p("WR", 4, 10), p("WR", 20, 10.9)])).toEqual([]);
    expect(run([p("WR", 4, 10), p("WR", 20, 11)])).toEqual([["WR11", "WR10", 1]]);
  });

  it("only swaps positions the slot allows (FLEX takes RB/WR/TE, RB slot only RB)", () => {
    const roster = [p("RB", 2, 5), p("WR", 23, 6), p("WR", 20, 15)];
    // The bench WR can't go in the RB slot, but can replace the FLEX WR.
    expect(run(roster)).toEqual([["WR15", "WR6", 9]]);
    // A QB on the bench never goes into FLEX.
    expect(run([p("RB", 23, 2), p("QB", 20, 25)])).toEqual([]);
  });

  it("uses each player once, biggest gain first", () => {
    // Two weak WR starters, one strong bench WR: he replaces the WORSE one.
    const roster = [p("WR", 4, 8), p("WR", 4, 5), p("WR", 20, 14), p("RB", 2, 3), p("RB", 20, 10)];
    expect(run(roster)).toEqual([
      ["WR14", "WR5", 9],
      ["RB10", "RB3", 7],
    ]);
  });

  it("skips anyone whose game already started (locked)", () => {
    // The starter played Thursday night: can't be benched now.
    expect(run([p("RB", 2, 3, { kickoff: THURSDAY_NIGHT }), p("RB", 20, 12)])).toEqual([]);
    // The bench player played Thursday: can't be moved in either.
    expect(run([p("RB", 2, 3), p("RB", 20, 12, { kickoff: THURSDAY_NIGHT })])).toEqual([]);
  });

  it("benches a starter on bye (no kickoff, projected 0)", () => {
    // Bye: no game this week, so no kickoff, and never "locked".
    expect(run([p("TE", 6, 0, { kickoff: null }), p("TE", 20, 7)])).toEqual([["TE7", "TE0", 7]]);
  });

  it("ignores IR, players with no projection, and unknown slots", () => {
    expect(run([p("RB", 2, 3), p("RB", 21, 20)])).toEqual([]); // IR can't start
    expect(run([p("RB", 2, null), p("RB", 20, 20)])).toEqual([]); // starter unknown
    expect(run([p("RB", 2, 3), p("RB", 20, null)])).toEqual([]); // bench unknown
    expect(run([p("RB", 99, 3), p("RB", 20, 20)])).toEqual([]); // slot id we don't know
  });

  it("returns [] for an empty roster or an already-best lineup", () => {
    expect(run([])).toEqual([]);
    expect(run([p("QB", 0, 25), p("QB", 20, 20)])).toEqual([]);
  });
});
