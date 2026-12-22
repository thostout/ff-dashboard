// waivers.ts — "who should I pick up, and who should I drop for him?" (Step 7)
// Pure functions: lists in, suggestions out, no database or network.
// Tested in waivers.test.ts. ADVICE ONLY: nothing here touches ESPN; you
// decide and make every move yourself.
//
// The core idea: judge a move by SIMULATING it.
//   1. Build your best possible starting lineup now, and add up its
//      expected points per game.
//   2. Pretend you made the swap (drop one player, add one free agent) and
//      build the best lineup again.
//   3. gain = (lineup after) - (lineup before).
// This one rule handles three things at once, with no special cases:
//   - A free agent who wouldn't start for you adds 0: no point adding a
//     second D/ST that would only sit on your bench.
//   - Dropping a starter costs his points (the next man up replaces him),
//     and dropping your ONLY kicker leaves the K slot empty, which counts
//     as 0, so that move scores badly by itself. That's "position safety".
//   - Upgrades at different positions compare fairly, because everything is
//     measured in the same unit: points per game for YOUR lineup.
import { pickStarters, type Rated } from "./valuation.js";
import type { FreeAgentRow, RosterRow } from "./store.js";
import type { LineupSlotCount } from "./league.js";

// A suggestion must improve your lineup by at least this many points per
// game. Smaller "gains" are within the noise of projections, and every
// move has a cost (a waiver priority, a player you might want back).
export const MIN_GAIN = 1.0;
// Suggest at most this many moves.
export const MAX_MOVES = 5;
// Floating-point safety margin: 0.1 + 0.2 is 0.30000000000000004 in JS (and
// in Python), so "is a >= b?" on decimals must allow a tiny error.
const EPSILON = 1e-9;

// --- Block 1: inputs and outputs ---------------------------------------------

// The few fields we need from each list. Pick<> = "only these fields", so
// tests can build small fake players (same trick as in valuation.ts).
type MyPlayer = Pick<RosterRow, "playerId" | "name" | "position" | "slot">;
type FreeAgent = Pick<FreeAgentRow, "playerId" | "name" | "position" | "status" | "waiverDate" | "adds">;
// From valuation.ts's valuePlayers: expected ppg and value over replacement.
type Values = Map<number, { ppg: number; vor: number }>;

// One side of a suggested move, with the numbers the page shows.
export type MoveSide = { playerId: number; name: string; position: string; ppg: number; vor: number };
// One suggestion: add `add`, drop `drop`, your lineup gains `gain` ppg.
export type WaiverMove = {
  // adds (Step 7.5): Sleeper adds in the last 24h, null = not trending.
  add: MoveSide & { status: FreeAgentRow["status"]; waiverDate: string | null; adds: number | null };
  drop: MoveSide;
  gain: number;
};

// --- Block 2: how good is a lineup? -------------------------------------------

// Expected points per game of the best lineup you can set from `players`
// (one team, so teamCount = 1). An empty slot adds nothing (0).
// Python analogy: sum(p.ppg for p in players if p.id in starters)
export function bestLineupPpg(players: Rated[], lineupSlots: LineupSlotCount[]): number {
  const starters = pickStarters(players, lineupSlots, 1);
  // reduce = fold a list into one value; here, a running total.
  return players.reduce((sum, p) => (starters.has(p.playerId) ? sum + p.ppg : sum), 0);
}

// --- Block 3: tie-breaking ---------------------------------------------------

type Candidate = { add: WaiverMove["add"]; drop: MoveSide; gain: number };

// Is candidate `a` a better suggestion than `b`? Biggest gain wins. When
// gains tie (very common: dropping ANY bench player costs your lineup 0),
// prefer to drop your LEAST valuable player (lowest VOR, so you keep trade
// chips and bye-week depth), then (Step 7.5) to add the player the crowd is
// adding more, then the MORE valuable free agent, then lowest ids, so the
// answer never depends on list order. The crowd only ever breaks ties: it
// can't create a suggestion that doesn't clear MIN_GAIN on its own.
function isBetter(a: Candidate, b: Candidate): boolean {
  if (Math.abs(a.gain - b.gain) > EPSILON) return a.gain > b.gain;
  if (a.drop.vor !== b.drop.vor) return a.drop.vor < b.drop.vor;
  const aAdds = a.add.adds ?? 0; // not trending counts as 0 adds
  const bAdds = b.add.adds ?? 0;
  if (aAdds !== bAdds) return aAdds > bAdds;
  if (a.add.vor !== b.add.vor) return a.add.vor > b.add.vor;
  if (a.add.playerId !== b.add.playerId) return a.add.playerId < b.add.playerId;
  return a.drop.playerId < b.drop.playerId;
}

// --- Block 4: the search --------------------------------------------------------

export function suggestMoves(
  myRoster: MyPlayer[],
  freeAgents: FreeAgent[],
  values: Values,
  lineupSlots: LineupSlotCount[],
): WaiverMove[] {
  // 4a. Attach numbers to everyone. A player without a value or position
  // (unknown data) is left out: we never advise on guesses. IR players are
  // left out too: they don't use a roster spot, so dropping one wouldn't
  // make room, and they can't play anyway.
  const toSide = (p: { playerId: number; name: string; position: string | null }): MoveSide | null => {
    const v = values.get(p.playerId);
    if (!v || p.position === null) return null;
    return { playerId: p.playerId, name: p.name, position: p.position, ppg: v.ppg, vor: v.vor };
  };
  let team: MoveSide[] = [];
  for (const p of myRoster) {
    const side = p.slot === "ir" ? null : toSide(p);
    if (side) team.push(side);
  }
  const pool: WaiverMove["add"][] = [];
  for (const f of freeAgents) {
    const side = toSide(f);
    if (side) pool.push({ ...side, status: f.status, waiverDate: f.waiverDate, adds: f.adds });
  }

  const moves: WaiverMove[] = [];
  const added = new Set<number>(); // free agents already suggested
  const addedToTeam = new Set<number>(); // ...who must not be suggested as drops later

  // 4b. GREEDY rounds. Each round tries EVERY (free agent, my player) pair,
  // keeps the single best one, then "makes" that move on our pretend roster
  // before the next round. Applying it matters: after "add Sanders, drop
  // Dobbins", a second kicker would no longer improve your lineup, and the
  // next round sees that. ("Greedy" = always take the best option right
  // now, without planning combinations. Simple, fast, and good enough here.)
  while (moves.length < MAX_MOVES) {
    const before = bestLineupPpg(team, lineupSlots);
    let best: Candidate | null = null;

    for (const add of pool) {
      if (added.has(add.playerId)) continue;
      for (const drop of team) {
        if (addedToTeam.has(drop.playerId)) continue; // don't undo our own advice
        // The roster after this swap: everyone except `drop`, plus `add`.
        const after = team.filter((p) => p.playerId !== drop.playerId);
        after.push(add);
        const gain = bestLineupPpg(after, lineupSlots) - before;
        if (gain < MIN_GAIN - EPSILON) continue; // not worth it
        const candidate: Candidate = { add, drop, gain };
        if (best === null || isBetter(candidate, best)) best = candidate;
      }
    }

    if (best === null) break; // nothing left that clears MIN_GAIN: done
    moves.push(best);
    added.add(best.add.playerId);
    addedToTeam.add(best.add.playerId);
    // `const b = best` gives the callback below a variable TypeScript knows
    // can't be null (it can't follow `best`'s changes inside a callback).
    const b = best;
    team = team.filter((p) => p.playerId !== b.drop.playerId).concat(b.add);
  }
  return moves;
}
