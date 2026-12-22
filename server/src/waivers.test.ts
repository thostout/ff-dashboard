// waivers.test.ts — tests for the add/drop suggestions in waivers.ts.
// Small made-up leagues, so the right answer can be worked out by hand.
import { describe, it, expect } from "vitest";
import { bestLineupPpg, suggestMoves, MAX_MOVES } from "./waivers.js";

// --- Fixtures -------------------------------------------------------------
// Lineup: 1 RB, 1 WR, 1 FLEX (RB/WR/TE), 1 K. Slot ids are ESPN's.
const SLOTS = [
  { slotId: 2, count: 1 }, // RB
  { slotId: 4, count: 1 }, // WR
  { slotId: 23, count: 1 }, // FLEX
  { slotId: 17, count: 1 }, // K
];

// Builds a test player. Every player gets a value entry in `values`, so a
// test only says name, position and ppg. vor defaults to ppg - 10.
// adds = Sleeper trending adds (Step 7.5), only meaningful for free agents.
type Spec = { id: number; pos: string; ppg: number; vor?: number; slot?: "starter" | "bench" | "ir"; adds?: number };
function setup(mine: Spec[], available: Spec[]) {
  const values = new Map<number, { ppg: number; vor: number }>();
  for (const s of [...mine, ...available]) values.set(s.id, { ppg: s.ppg, vor: s.vor ?? s.ppg - 10 });
  const myRoster = mine.map((s) => ({ playerId: s.id, name: `P${s.id}`, position: s.pos, slot: s.slot ?? "bench" }));
  const freeAgents = available.map((s) => ({
    playerId: s.id,
    name: `FA${s.id}`,
    position: s.pos,
    status: "FREEAGENT" as const, // `as const` = this exact text, not just any string
    waiverDate: null,
    adds: s.adds ?? null,
  }));
  return { myRoster, freeAgents, values };
}

// Shorthand: run suggestMoves and keep just [added id, dropped id, gain].
function run(mine: Spec[], available: Spec[]) {
  const { myRoster, freeAgents, values } = setup(mine, available);
  return suggestMoves(myRoster, freeAgents, values, SLOTS).map((m) => [m.add.playerId, m.drop.playerId, m.gain]);
}

// A full-strength roster: RB 15, WR 12, RB 11 (flex), K 8, bench WR 5.
// Best lineup = 15 + 12 + 11 + 8 = 46.
const ROSTER: Spec[] = [
  { id: 1, pos: "RB", ppg: 15 },
  { id: 2, pos: "WR", ppg: 12 },
  { id: 3, pos: "RB", ppg: 11 },
  { id: 4, pos: "K", ppg: 8 },
  { id: 5, pos: "WR", ppg: 5 },
];

// --- bestLineupPpg ----------------------------------------------------------
describe("bestLineupPpg", () => {
  const rated = (s: Spec[]) => s.map((x) => ({ playerId: x.id, position: x.pos, ppg: x.ppg }));

  it("adds up the best lineup; bench players don't count", () => {
    expect(bestLineupPpg(rated(ROSTER), SLOTS)).toBe(46);
  });

  it("FLEX takes the best leftover RB/WR/TE, whatever the position", () => {
    // Leftovers after RB 15 and WR 12: RB 11 and WR 13 -> WR 13 gets FLEX.
    const roster = [...ROSTER, { id: 6, pos: "WR", ppg: 13 }];
    expect(bestLineupPpg(rated(roster), SLOTS)).toBe(15 + 13 + 12 + 8);
  });

  it("an empty slot counts as 0", () => {
    const noKicker = ROSTER.filter((p) => p.pos !== "K");
    expect(bestLineupPpg(rated(noKicker), SLOTS)).toBe(38);
    expect(bestLineupPpg([], SLOTS)).toBe(0);
  });
});

// --- suggestMoves -------------------------------------------------------------
describe("suggestMoves", () => {
  it("suggests a clear upgrade and drops your least valuable bench player", () => {
    // FA kicker 11 beats K 8 -> lineup +3. Every bench drop costs 0, so the
    // tie goes to the lowest-VOR player: WR 5 (vor -5).
    expect(run(ROSTER, [{ id: 50, pos: "K", ppg: 11 }])).toEqual([[50, 5, 3]]);
  });

  it("drops the replaced starter when the bench player is worth more", () => {
    // Same upgrade, but now the bench WR has a high value (a trade chip):
    // dropping the old K (vor -2) also costs the lineup 0 and is cheaper.
    const roster = ROSTER.map((p) => (p.id === 5 ? { ...p, vor: 4 } : p));
    expect(run(roster, [{ id: 50, pos: "K", ppg: 11 }])).toEqual([[50, 4, 3]]);
  });

  it("ignores gains below 1.0 ppg (projection noise)", () => {
    expect(run(ROSTER, [{ id: 50, pos: "K", ppg: 8.9 }])).toEqual([]);
    // Exactly 1.0 counts.
    expect(run(ROSTER, [{ id: 50, pos: "K", ppg: 9 }])).toEqual([[50, 5, 1]]);
  });

  it("a free agent who wouldn't start for you gains nothing", () => {
    // A 10-ppg WR is better than the bench WR 5, but wouldn't crack the
    // lineup (WR 12, FLEX RB 11), so the lineup doesn't change.
    expect(run(ROSTER, [{ id: 50, pos: "WR", ppg: 10 }])).toEqual([]);
  });

  it("charges the full cost of emptying a starting slot (position safety)", () => {
    // No bench: RB 15, WR 12, FLEX RB 11, K 8 = 46. A great FA RB (20) shows up.
    const full: Spec[] = [
      { id: 1, pos: "RB", ppg: 15 },
      { id: 2, pos: "WR", ppg: 12 },
      { id: 3, pos: "RB", ppg: 11 },
      { id: 4, pos: "K", ppg: 8 },
    ];
    // Worked out by hand, with each possible drop:
    //   drop RB 11: RB 20 + WR 12 + FLEX RB 15 + K 8  = 55  (+9)  <- best
    //   drop K 8:   RB 20 + WR 12 + FLEX RB 15 + K -- = 47  (+1)  K slot empty = 0
    //   drop WR 12: RB 20 + WR -- + FLEX RB 15 + K 8  = 43  (-3)  WR slot empty = 0
    //   drop RB 15: RB 20 + WR 12 + FLEX RB 11 + K 8  = 51  (+5)
    // An emptied slot scores 0, so dropping your only K or WR is never free.
    expect(run(full, [{ id: 50, pos: "RB", ppg: 20 }])).toEqual([[50, 3, 9]]);
  });

  it("checks each move on the roster AFTER the earlier ones (no double kicker)", () => {
    // Two FA kickers both beat K 8, but you start only one kicker. After
    // "add K 12", the K 11 no longer helps, so only one suggestion.
    const moves = run(ROSTER, [
      { id: 50, pos: "K", ppg: 11 },
      { id: 51, pos: "K", ppg: 12 },
    ]);
    expect(moves).toEqual([[51, 5, 4]]);
  });

  it("uses each player once, and never drops a player it just suggested adding", () => {
    // Two upgrades at different spots: K 12 (+4) and RB 18 (+3, over RB 15
    // which moves to FLEX, bumping RB 11). Both drops must differ, and the
    // second move must not drop the kicker from the first.
    const moves = run(ROSTER, [
      { id: 50, pos: "K", ppg: 12 },
      { id: 51, pos: "RB", ppg: 18 },
    ]);
    expect(moves.map((m) => m[0])).toEqual([51, 50]); // biggest gain first
    const drops = moves.map((m) => m[1]);
    expect(new Set(drops).size).toBe(2); // two different drops
    expect(drops).not.toContain(50);
    expect(drops).not.toContain(51);
  });

  it("never drops an IR player and doesn't count them", () => {
    // The IR RB (40 ppg, but injured) has the lowest value; still not dropped.
    const roster = [...ROSTER, { id: 9, pos: "RB", ppg: 40, vor: -50, slot: "ir" as const }];
    expect(run(roster, [{ id: 50, pos: "K", ppg: 11 }])).toEqual([[50, 5, 3]]);
  });

  it("skips players with no value or no position", () => {
    const { myRoster, freeAgents, values } = setup(ROSTER, [{ id: 50, pos: "K", ppg: 11 }]);
    values.delete(50); // the free agent has no value
    expect(suggestMoves(myRoster, freeAgents, values, SLOTS)).toEqual([]);
    const noPos = freeAgents.map((f) => ({ ...f, position: null }));
    expect(suggestMoves(myRoster, noPos, setup(ROSTER, [{ id: 50, pos: "K", ppg: 11 }]).values, SLOTS)).toEqual([]);
  });

  it(`stops at ${MAX_MOVES} suggestions`, () => {
    // A league that starts 8 RBs; you have 8 RBs projected 0, and 8 FA RBs
    // each worth 10. Every swap is +10, so all 8 would qualify: capped at 5.
    const eightRbs = [{ slotId: 2, count: 8 }];
    const mine: Spec[] = [];
    const fas: Spec[] = [];
    for (let i = 0; i < 8; i++) {
      mine.push({ id: 1 + i, pos: "RB", ppg: 0 });
      fas.push({ id: 100 + i, pos: "RB", ppg: 10 });
    }
    const { myRoster, freeAgents, values } = setup(mine, fas);
    expect(suggestMoves(myRoster, freeAgents, values, eightRbs)).toHaveLength(MAX_MOVES);
  });

  it("passes the waiver status through and handles empty inputs", () => {
    const { myRoster, values } = setup(ROSTER, [{ id: 50, pos: "K", ppg: 11 }]);
    const waived = [
      {
        playerId: 50,
        name: "FA50",
        position: "K",
        status: "WAIVERS" as const,
        waiverDate: "2026-12-16T08:00:00.000Z",
        adds: null,
      },
    ];
    const [move] = suggestMoves(myRoster, waived, values, SLOTS);
    expect(move.add.status).toBe("WAIVERS");
    expect(move.add.waiverDate).toBe("2026-12-16T08:00:00.000Z");
    expect(suggestMoves([], [], new Map(), SLOTS)).toEqual([]);
    expect(suggestMoves(myRoster, [], values, SLOTS)).toEqual([]);
  });

  it("breaks a tie with the crowd: the more-added free agent wins", () => {
    // Two identical 11-ppg kickers. Without trends, the lower id (50) wins the
    // tie; with the crowd adding 51, 51 is suggested instead. Either way the
    // drop is bench WR 5 (lowest value, costs the lineup nothing): +3.
    expect(run(ROSTER, [{ id: 50, pos: "K", ppg: 11 }, { id: 51, pos: "K", ppg: 11 }])[0]).toEqual([50, 5, 3]);
    expect(
      run(ROSTER, [
        { id: 50, pos: "K", ppg: 11 },
        { id: 51, pos: "K", ppg: 11, adds: 9000 },
      ])[0],
    ).toEqual([51, 5, 3]);
  });

  it("never suggests a move just because the crowd likes the player", () => {
    // +0.5 is below MIN_GAIN, no matter how many people are adding him.
    expect(run(ROSTER, [{ id: 50, pos: "K", ppg: 8.5, adds: 400000 }])).toEqual([]);
  });
});
