// lineupAdvice.ts — "who should I start THIS week?" (Step 7)
// Pure function: your roster + the current time in, start/sit swaps out.
// Tested in lineupAdvice.test.ts. ADVICE ONLY: you make the change on ESPN.
//
// Different from waivers.ts on purpose: waivers look at the REST OF THE
// SEASON (expected ppg), but start/sit is about this one game, so it uses
// ESPN's projection for THIS week. That number already includes matchup,
// injuries (OUT = 0) and byes (0).
//
// Each suggestion is a one-for-one swap you could make in ESPN's lineup
// screen: "move bench player B into starter A's slot, A to the bench".
//
// Questionable players: the projection doesn't know whether a Q/D player
// will be cleared, so a swap that STARTS one is marked `uncertain` (the page
// says "only if he's cleared to play" with his kickoff as the deadline). And
// because the greedy pick goes by projection alone, a questionable player
// can hide a healthy bench option that is ALSO an upgrade: that one is
// returned as the swap's `fallback` ("if not, start Y instead").
import { SLOT_POSITIONS } from "./valuation.js";
import { isLocked, mightNotPlay } from "./lineupCheck.js";
import type { RosterRow } from "./store.js";

// A swap must gain at least this many projected points this week.
export const MIN_SWAP_GAIN = 1.0;
const EPSILON = 1e-9; // floating-point safety margin (see waivers.ts)

// The fields we need. Pick<> lets tests build small fake rows.
type Row = Pick<
  RosterRow,
  "playerId" | "name" | "position" | "slot" | "lineupSlotId" | "weekProjected" | "kickoff" | "injuryStatus"
>;

// One suggestion: put `start` in, take `sit` out, gaining `gain` points.
export type LineupSwap = {
  start: Row; // a bench player
  sit: Row; // a starter
  slotId: number; // the lineup slot they trade (e.g. 23 = FLEX)
  gain: number; // start.weekProjected - sit.weekProjected
  uncertain: boolean; // `start` is questionable (Q/D): only if he's cleared to play
  // Only for uncertain swaps: the best HEALTHY bench player (not used in any
  // other swap) who also beats `sit` by MIN_SWAP_GAIN+. null = none.
  fallback: { start: Row; gain: number } | null;
};

export function suggestSwaps(roster: Row[], now: Date): LineupSwap[] {
  // 1. Who can move? Anyone whose game hasn't started yet. A player on bye
  //    has no kickoff, so he's never locked (you can always bench him).
  //    Players with no projection are skipped: we don't advise on guesses.
  const movable = (p: Row) => !isLocked(p, now) && p.weekProjected !== null;
  const starters = roster.filter((p) => p.slot === "starter" && p.lineupSlotId !== null && movable(p));
  const bench = roster.filter((p) => p.slot === "bench" && p.position !== null && movable(p));
  // (IR players are neither: ESPN won't let them start.)

  // 2. Every legal pair: the bench player's position must be allowed in the
  //    starter's slot (FLEX 23 takes RB, WR or TE; slot 2 only RB; ...).
  const pairs: LineupSwap[] = [];
  for (const sit of starters) {
    // `!` = "trust me, not null": both were checked in step 1.
    const allowed = SLOT_POSITIONS[sit.lineupSlotId!] ?? []; // unknown slot -> nothing fits
    for (const start of bench) {
      if (!allowed.includes(start.position!)) continue;
      const gain = start.weekProjected! - sit.weekProjected!;
      if (gain >= MIN_SWAP_GAIN - EPSILON) {
        pairs.push({ start, sit, slotId: sit.lineupSlotId!, gain, uncertain: false, fallback: null });
      }
    }
  }

  // 3. Greedy: biggest gain first, each player used at most once. (After
  //    "start Nabers over Godwin", Nabers can't also replace Rice.)
  //    Ties: lower ids first, so the order never depends on the input.
  pairs.sort((a, b) => b.gain - a.gain || a.sit.playerId - b.sit.playerId || a.start.playerId - b.start.playerId);
  const used = new Set<number>();
  const swaps: LineupSwap[] = [];
  for (const pair of pairs) {
    if (used.has(pair.start.playerId) || used.has(pair.sit.playerId)) continue;
    swaps.push(pair);
    used.add(pair.start.playerId);
    used.add(pair.sit.playerId);
  }

  // 4. Questionable starts: mark them, and look for a healthy fallback among
  //    the pairs we already built (same sit, healthy start, not used by any
  //    swap). `pairs` is sorted best gain first, so the first match is the
  //    best one. Each fallback is offered once.
  for (const swap of swaps) {
    swap.uncertain = mightNotPlay(swap.start.injuryStatus);
    if (!swap.uncertain) continue;
    const alt = pairs.find(
      (q) =>
        q.sit.playerId === swap.sit.playerId && !used.has(q.start.playerId) && !mightNotPlay(q.start.injuryStatus),
    );
    if (alt) {
      swap.fallback = { start: alt.start, gain: alt.gain };
      used.add(alt.start.playerId);
    }
  }
  return swaps;
}
