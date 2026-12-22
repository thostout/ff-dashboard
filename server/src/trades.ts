// trades.ts — "which trades would help BOTH me and the other team?" (Step 8)
// Pure functions, tested in trades.test.ts. ADVICE ONLY: nothing here
// proposes anything on ESPN; you decide whether to message the other manager.
//
// Same idea as waivers.ts: judge a trade by SIMULATING it, for both teams.
//   my gain    = my best lineup's ppg after the trade - before
//   their gain = the same for the other team
// We only suggest WIN-WIN trades (both gains >= MIN_TRADE_GAIN), because a
// trade that only helps you won't be accepted, and fleecing a friend isn't
// the point. Shapes: 1-for-1, 1-for-2 and 2-for-1 (e.g. give one star, get
// two starters who fill holes on your roster).
//
// Roster spots: we assume every roster is full (the usual case mid-season).
// So the team that RECEIVES an extra player must drop someone: we drop their
// least valuable player (lowest VOR) who isn't part of the trade, and show it.
//
// Known limit: only STARTING lineups score, so bench depth for byes and
// injuries counts as 0. A trade that empties your bench looks free here;
// the page says so.
import { bestLineupPpg, type MoveSide } from "./waivers.js";
import type { LeagueTeam } from "./store.js";
import type { LineupSlotCount } from "./league.js";

// Both teams must improve by at least this many points per game.
export const MIN_TRADE_GAIN = 1.0;
// How many ideas to show in total, and at most how many with one partner
// (so one team with a great roster doesn't fill the whole list).
export const MAX_IDEAS = 6;
export const MAX_PER_PARTNER = 2;
const EPSILON = 1e-9; // decimal safety margin, as in waivers.ts

type Values = Map<number, { ppg: number; vor: number }>;

export type TradeIdea = {
  partnerTeamId: number;
  partnerName: string;
  give: MoveSide[]; // your players going to them
  get: MoveSide[]; // their players coming to you
  myDrop: MoveSide | null; // who YOU'd drop to make room (1-for-2 only)
  theirDrop: MoveSide | null; // who THEY'd drop (2-for-1 only)
  myGain: number; // ppg your best lineup goes up
  theirGain: number; // ppg theirs goes up
};

// --- Block 1: small helpers -----------------------------------------------------

// A team's tradeable players: valued, with a position, and not on IR (an IR
// player can't play now, and moving him frees no roster spot).
function tradeable(team: LeagueTeam, values: Values): MoveSide[] {
  const sides: MoveSide[] = [];
  for (const p of team.players) {
    const v = values.get(p.playerId);
    if (p.slot === "ir" || !v || p.position === null) continue;
    sides.push({ playerId: p.playerId, name: p.name, position: p.position, ppg: v.ppg, vor: v.vor });
  }
  return sides;
}

// Every group of 1 or 2 players from a list. Python: [(a,) for a in xs] +
// list(itertools.combinations(xs, 2)).
function groupsOf1Or2(xs: MoveSide[]): MoveSide[][] {
  const groups: MoveSide[][] = xs.map((x) => [x]);
  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) groups.push([xs[i], xs[j]]);
  }
  return groups;
}

// One team's side of a trade: remove `out`, add `incoming`, and if that
// leaves them with MORE players than before, drop their lowest-VOR player
// who isn't arriving in this trade. Returns the new lineup ppg and the drop.
export function simulateSide(
  team: MoveSide[],
  out: MoveSide[],
  incoming: MoveSide[],
  lineupSlots: LineupSlotCount[],
): { ppg: number; drop: MoveSide | null } {
  const outIds = new Set(out.map((p) => p.playerId));
  let after = team.filter((p) => !outIds.has(p.playerId)).concat(incoming);
  let drop: MoveSide | null = null;
  if (incoming.length > out.length) {
    const inIds = new Set(incoming.map((p) => p.playerId));
    for (const p of after) {
      if (inIds.has(p.playerId)) continue; // don't drop who you just got
      if (drop === null || p.vor < drop.vor) drop = p;
    }
    // `const d = drop` so the callback sees a value TypeScript knows isn't null.
    const d = drop;
    if (d !== null) after = after.filter((p) => p.playerId !== d.playerId);
  }
  return { ppg: bestLineupPpg(after, lineupSlots), drop };
}

// --- Block 2: the search ------------------------------------------------------------

export function findTrades(
  myTeamId: number,
  teams: LeagueTeam[],
  values: Values,
  lineupSlots: LineupSlotCount[],
): TradeIdea[] {
  const me = teams.find((t) => t.teamId === myTeamId);
  if (me === undefined) return [];
  const mine = tradeable(me, values);
  const myBefore = bestLineupPpg(mine, lineupSlots);
  const myGroups = groupsOf1Or2(mine);

  const all: TradeIdea[] = [];
  for (const partner of teams) {
    if (partner.teamId === myTeamId) continue;
    const theirs = tradeable(partner, values);
    const theirBefore = bestLineupPpg(theirs, lineupSlots);
    const theirGroups = groupsOf1Or2(theirs);

    // Which 1-for-1 trades with this partner are already win-win, and how
    // much each gives you. Used to skip "throw-ins": if A-for-B works,
    // A-for-(B + C) is only worth listing if C makes it clearly better for
    // you (by MIN_TRADE_GAIN or more). Python: a dict of key -> my_gain.
    const oneForOneWins = new Map<string, number>();
    const key = (give: MoveSide, get: MoveSide) => `${give.playerId}>${get.playerId}`;

    // 1-for-1 first (groups of size 1 come first in each list), so the set
    // above is complete before any bigger trade checks it.
    const shapes: [MoveSide[], MoveSide[]][] = [];
    for (const give of myGroups) {
      for (const get of theirGroups) {
        if (give.length === 2 && get.length === 2) continue; // no 2-for-2
        shapes.push([give, get]);
      }
    }
    shapes.sort((a, b) => a[0].length + a[1].length - (b[0].length + b[1].length));

    for (const [give, get] of shapes) {
      // My side first: most trades are bad for me, and then there's no need
      // to simulate theirs (this halves the work).
      const mySide = simulateSide(mine, give, get, lineupSlots);
      const myGain = mySide.ppg - myBefore;
      if (myGain < MIN_TRADE_GAIN - EPSILON) continue;
      const theirSide = simulateSide(theirs, get, give, lineupSlots);
      const theirGain = theirSide.ppg - theirBefore;
      if (theirGain < MIN_TRADE_GAIN - EPSILON) continue;

      if (give.length === 1 && get.length === 1) {
        oneForOneWins.set(key(give[0], get[0]), myGain);
      } else {
        // The best 1-for-1 hidden inside this bigger trade (-Infinity = none).
        let inner = -Infinity;
        for (const g of give) {
          for (const t of get) inner = Math.max(inner, oneForOneWins.get(key(g, t)) ?? -Infinity);
        }
        if (myGain < inner + MIN_TRADE_GAIN - EPSILON) continue; // the extra player adds too little
      }

      all.push({
        partnerTeamId: partner.teamId,
        partnerName: partner.name,
        give,
        get,
        myDrop: mySide.drop,
        theirDrop: theirSide.drop,
        myGain,
        theirGain,
      });
    }
  }

  // Best for you first; then the one that helps them more (easier to sell);
  // then fewer players (simpler); then ids, so the order never depends on
  // list order.
  const ids = (t: TradeIdea) => [...t.give, ...t.get].map((p) => p.playerId).join(",");
  all.sort(
    (a, b) =>
      (Math.abs(b.myGain - a.myGain) > EPSILON ? b.myGain - a.myGain : 0) ||
      (Math.abs(b.theirGain - a.theirGain) > EPSILON ? b.theirGain - a.theirGain : 0) ||
      a.give.length + a.get.length - (b.give.length + b.get.length) ||
      ids(a).localeCompare(ids(b)),
  );

  // Take the top ideas, at most MAX_PER_PARTNER per team.
  const picked: TradeIdea[] = [];
  const perPartner = new Map<number, number>();
  for (const idea of all) {
    if (picked.length >= MAX_IDEAS) break;
    const n = perPartner.get(idea.partnerTeamId) ?? 0;
    if (n >= MAX_PER_PARTNER) continue;
    perPartner.set(idea.partnerTeamId, n + 1);
    picked.push(idea);
  }
  return picked;
}
