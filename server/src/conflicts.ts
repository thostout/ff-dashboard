// conflicts.ts — finds bye-week problems on your roster. This is the core
// logic of Step 5.
//
// Pure function, like the parsers: a roster list in, a list of problem
// weeks out. No database, no network, so it's easy to test every rule in
// conflicts.test.ts.
//
// The rules (from the Step 5 plan):
//   1. Starter on bye: someone in your starting lineup has no NFL game.
//   2. Uncovered position: EVERY healthy player you have at a position is on
//      bye, so nobody on your bench can fill that slot. Players on IR don't
//      count as cover: they're injured and can't play.
//   3. Bench players on bye are listed, but aren't a problem by themselves.
// Only the current week and later are checked; past byes don't matter.
import type { RosterRow } from "./store.js";

export type ByeWeek = {
  week: number;
  onBye: RosterRow[]; // everyone on bye this week (starters and bench)
  startersOnBye: RosterRow[]; // rule 1
  uncoveredPositions: string[]; // rule 2, e.g. ["TE"]
};

// Display order for positions, so results come out in a predictable order.
const POSITION_ORDER = ["QB", "RB", "WR", "TE", "K", "D/ST"];

export function findByeConflicts(roster: RosterRow[], currentWeek: number): ByeWeek[] {
  // Step 1: which upcoming weeks have at least one of your players on bye?
  // A Set keeps only unique values (Python: set()). Then sort numerically.
  // (JS's default sort compares as TEXT, so [10, 9].sort() gives [10, 9]!
  //  Passing (a, b) => a - b makes it compare as numbers.)
  const weeks = [
    ...new Set(
      roster
        .map((p) => p.byeWeek)
        .filter((w): w is number => w !== null && w >= currentWeek),
    ),
  ].sort((a, b) => a - b);

  // Step 2: for each of those weeks, apply the rules.
  return weeks.map((week) => {
    const onBye = roster.filter((p) => p.byeWeek === week);

    // Rule 2: for each position you have, is EVERY non-IR player at it on bye?
    // `.every(...)` = Python's all(...).
    const uncoveredPositions = POSITION_ORDER.filter((pos) => {
      const available = roster.filter((p) => p.position === pos && p.slot !== "ir");
      return available.length > 0 && available.every((p) => p.byeWeek === week);
    });

    return {
      week,
      onBye,
      startersOnBye: onBye.filter((p) => p.slot === "starter"), // rule 1
      uncoveredPositions,
    };
  });
}
