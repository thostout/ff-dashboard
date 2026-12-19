// valuation.ts — how much is each player worth? (Step 6)
// Pure functions: numbers in, numbers out, no database or network. Steps 7
// (waivers) and 8 (trades) reuse this. Tested in valuation.test.ts.
//
// The idea is "value over replacement" (VOR). Raw points mislead: 15 points
// a game from a TE is rarer than 15 from a WR, because good TEs are scarce.
// So a player's value = how many MORE points per game he gives than the
// best player at his position that nobody needs to start (the "replacement").
//
//   1. expectedPpg:       points per game we expect from each player
//   2. replacementLevels: per position, the ppg you could get "for free"
//   3. valuePlayers:      VOR = expected ppg - replacement level, plus ranks
import type { ValuationInputs, ValuationPlayer } from "./store.js";

// The NFL regular season ends in week 18.
export const NFL_LAST_WEEK = 18;
// How much the actual season average counts vs ESPN's projection.
// 0.5 = half each. Raise it to trust what's happened more.
export const ACTUAL_WEIGHT = 0.5;

// Which positions can fill each ESPN lineup slot. A slot with several
// positions is a FLEX-type slot. Bench (20) and IR (21) aren't starting
// slots, so they're not here and get ignored.
export const SLOT_POSITIONS: Record<number, string[]> = {
  0: ["QB"],
  2: ["RB"],
  4: ["WR"],
  6: ["TE"],
  16: ["D/ST"],
  17: ["K"],
  3: ["RB", "WR"], // RB/WR flex (some leagues)
  5: ["WR", "TE"], // WR/TE flex (some leagues)
  23: ["RB", "WR", "TE"], // the usual FLEX (ours)
};

// --- 1. Expected points per game -------------------------------------------

// Games a player still has: NFL weeks left (counting this one), minus his
// bye if it hasn't happened yet. Week 14 with a week-14 bye -> 5 - 1 = 4.
export function gamesLeft(currentWeek: number, byeWeek: number | null): number {
  const weeks = Math.max(0, NFL_LAST_WEEK - currentWeek + 1);
  const byeAhead = byeWeek !== null && byeWeek >= currentWeek && byeWeek <= NFL_LAST_WEEK;
  return Math.max(0, weeks - (byeAhead ? 1 : 0));
}

// Blends what a player HAS done (actual average) with what ESPN EXPECTS
// (rest-of-season projection, per game). Rules, in order:
//   - projection is exactly 0     -> 0 (ESPN expects no more games: IR, out for season)
//   - both numbers known          -> ACTUAL_WEIGHT * actual + the rest * projected
//   - only one known              -> that one
//   - neither                     -> 0 (no evidence he'll score)
export function expectedPpg(
  p: Pick<ValuationPlayer, "seasonPoints" | "gamesPlayed" | "rosProjected" | "byeWeek">,
  currentWeek: number,
): number {
  // Pick<T, "a" | "b"> = only those fields of T, so tests can pass less.
  if (p.rosProjected === 0) return 0;

  const actual =
    p.seasonPoints !== null && p.gamesPlayed !== null && p.gamesPlayed > 0 ? p.seasonPoints / p.gamesPlayed : null;
  const left = gamesLeft(currentWeek, p.byeWeek);
  const projected = p.rosProjected !== null && left > 0 ? p.rosProjected / left : null;

  if (actual !== null && projected !== null) return ACTUAL_WEIGHT * actual + (1 - ACTUAL_WEIGHT) * projected;
  return actual ?? projected ?? 0; // `??` picks the first non-null, like a chain of Python `or`s
}

// --- 2. Replacement levels --------------------------------------------------

// A player with his expected ppg attached, used while filling lineups.
export type Rated = { playerId: number; position: string; ppg: number };

// Who starts? Fills `teamCount` teams' lineups from `players`, best first:
//   a) each single-position slot (QB, RB, ...) with the best at that
//      position: 12 teams x 2 RB slots = the top 24 RBs, and so on.
//   b) THEN each FLEX-type slot with the best player left from any eligible
//      position. This is how FLEX "decides" whether the 25th RB or the 25th
//      WR is the better starter: whoever scores more gets it.
// Returns the ids of everyone picked. Shared by replacementLevels (all 12
// teams) and waivers.ts (Step 7: just YOUR team, teamCount = 1).
export function pickStarters(
  players: Rated[],
  lineupSlots: { slotId: number; count: number }[],
  teamCount: number,
): Set<number> {
  // Best first. Ties broken by id so the result never depends on input order.
  const sorted = [...players].sort((a, b) => b.ppg - a.ppg || a.playerId - b.playerId);
  const starters = new Set<number>(); // player ids already in a lineup

  // Takes the best `n` not-yet-starters whose position is in `positions`.
  const fill = (positions: string[], n: number) => {
    for (const p of sorted) {
      if (n === 0) break;
      if (!starters.has(p.playerId) && positions.includes(p.position)) {
        starters.add(p.playerId);
        n--;
      }
    }
  };

  // Split our league's slots into single-position ones and flex ones.
  const known = lineupSlots.filter((s) => SLOT_POSITIONS[s.slotId] !== undefined);
  const single = known.filter((s) => SLOT_POSITIONS[s.slotId].length === 1);
  const flex = known.filter((s) => SLOT_POSITIONS[s.slotId].length > 1);
  for (const s of single) fill(SLOT_POSITIONS[s.slotId], s.count * teamCount); // a)
  for (const s of flex) fill(SLOT_POSITIONS[s.slotId], s.count * teamCount); // b)
  return starters;
}

// Pretend every team sets its best lineup from the player pool (pickStarters).
// Everyone picked is a "starter". The replacement level at a position is
// the ppg of the BEST player there who did NOT get picked: someone nobody
// needs, so he's basically free. If every player at a position got picked
// (pool too small), the replacement level is 0.
export function replacementLevels(
  players: Rated[],
  lineupSlots: { slotId: number; count: number }[],
  teamCount: number,
): Record<string, number> {
  const starters = pickStarters(players, lineupSlots, teamCount);
  // Sorted best first, to find the best non-starter at each position below.
  const sorted = [...players].sort((a, b) => b.ppg - a.ppg || a.playerId - b.playerId);
  const known = lineupSlots.filter((s) => SLOT_POSITIONS[s.slotId] !== undefined);

  // Every position that can start somewhere gets a level (default 0).
  const levels: Record<string, number> = {};
  for (const s of known) for (const pos of SLOT_POSITIONS[s.slotId]) levels[pos] = 0;
  // First non-starter we meet at each position is the best one (list is sorted).
  const seen = new Set<string>();
  for (const p of sorted) {
    if (!starters.has(p.playerId) && p.position in levels && !seen.has(p.position)) {
      levels[p.position] = p.ppg;
      seen.add(p.position);
    }
  }
  return levels;
}

// --- 3. Values ----------------------------------------------------------------

export type PlayerValue = {
  ppg: number; // expected points per game
  vor: number; // ppg minus the replacement level at his position
  posRank: number; // 1 = best at his position, by ppg
  overallRank: number; // 1 = highest VOR in the whole pool
};

export type Valuation = {
  values: Map<number, PlayerValue>; // keyed by player id
  replacement: Record<string, number>; // position -> replacement ppg
};

// Values every player in `inputs` for the rest of the season. Players with
// an unknown position, or a league with no lineup settings stored, get no
// value (missing from the map) instead of a made-up one.
export function valuePlayers(inputs: ValuationInputs, currentWeek: number): Valuation {
  if (inputs.lineupSlots.length === 0 || inputs.teamCount === 0) {
    return { values: new Map(), replacement: {} };
  }

  const rated: Rated[] = [];
  for (const p of inputs.players) {
    if (p.position === null) continue;
    rated.push({ playerId: p.playerId, position: p.position, ppg: expectedPpg(p, currentWeek) });
  }

  const replacement = replacementLevels(rated, inputs.lineupSlots, inputs.teamCount);
  // Positions that never start (none in our league) get level 0, so their
  // VOR is just their ppg. `?? 0` handles that.
  const withVor = rated.map((r) => ({ ...r, vor: r.ppg - (replacement[r.position] ?? 0) }));

  // Position rank: sort by ppg within each position and count up.
  const posRank = new Map<number, number>();
  const byPpg = [...withVor].sort((a, b) => b.ppg - a.ppg || a.playerId - b.playerId);
  const counters: Record<string, number> = {};
  for (const r of byPpg) {
    counters[r.position] = (counters[r.position] ?? 0) + 1; // Python: counters[pos] = counters.get(pos, 0) + 1
    posRank.set(r.playerId, counters[r.position]);
  }

  // Overall rank: by VOR across every position.
  const byVor = [...withVor].sort((a, b) => b.vor - a.vor || a.playerId - b.playerId);
  const values = new Map<number, PlayerValue>();
  byVor.forEach((r, i) => {
    values.set(r.playerId, { ppg: r.ppg, vor: r.vor, posRank: posRank.get(r.playerId) ?? 0, overallRank: i + 1 });
  });
  return { values, replacement };
}
