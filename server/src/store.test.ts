// store.test.ts — tests for the database functions in store.ts.
//
// Each test opens a brand-new IN-MEMORY database (":memory:"): real SQLite,
// real tables, real SQL, but it lives only in RAM and vanishes when the test
// ends. Fast, no files left behind, and CI can run it.
import { describe, it, expect, beforeEach } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { openDb } from "./db.js";
import { saveLeague, recordRefreshFailure, getLastRefresh, getRosterNames } from "./store.js";
import type { League, Player } from "./league.js";

// --- Fixtures -----------------------------------------------------------
const player = (id: number, fullName: string): Player => ({
  id,
  fullName,
  position: "RB",
  proTeamId: 12,
  injuryStatus: "ACTIVE",
});

// Two teams: team 1 has Zed and Amy, team 2 has Bo. Team 3 exists but is empty.
function sampleLeague(): League {
  return {
    scoringPeriod: 13,
    teams: [
      { id: 1, name: "Team One", abbrev: "ONE" },
      { id: 2, name: "Team Two", abbrev: "TWO" },
      { id: 3, name: "Empty Team", abbrev: null },
    ],
    players: [player(100, "Zed Back"), player(101, "Amy Receiver"), player(200, "Bo Kicker")],
    rosterSlots: [
      { teamId: 1, playerId: 100, lineupSlotId: 2 },
      { teamId: 1, playerId: 101, lineupSlotId: 4 },
      { teamId: 2, playerId: 200, lineupSlotId: 17 },
    ],
  };
}

const START = new Date("2026-12-06T20:00:00Z");

// Counts rows in a table, so tests can check nothing was duplicated.
const count = (db: DatabaseSync, table: string) =>
  Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n);

// --- Tests --------------------------------------------------------------
describe("store", () => {
  let db: DatabaseSync;

  // beforeEach runs before EVERY test, so each one starts with an empty
  // database. (Like a pytest fixture or unittest's setUp.)
  beforeEach(() => {
    db = openDb(":memory:");
  });

  it("saves a league and reads a roster back, sorted A-Z", () => {
    saveLeague(db, sampleLeague(), START);
    expect(getRosterNames(db, 1)).toEqual(["Amy Receiver", "Zed Back"]);
    expect(getRosterNames(db, 2)).toEqual(["Bo Kicker"]);
  });

  it("returns null for an unknown team and [] for an empty one", () => {
    saveLeague(db, sampleLeague(), START);
    expect(getRosterNames(db, 999)).toBeNull();
    expect(getRosterNames(db, 3)).toEqual([]);
  });

  it("returns null roster for every team before the first refresh", () => {
    expect(getRosterNames(db, 1)).toBeNull();
  });

  it("replaces the snapshot on each save (no duplicates, dropped players gone)", () => {
    saveLeague(db, sampleLeague(), START);

    // Second refresh: team 1 dropped Zed.
    const next = sampleLeague();
    next.players = next.players.filter((p) => p.id !== 100);
    next.rosterSlots = next.rosterSlots.filter((s) => s.playerId !== 100);
    saveLeague(db, next, START);

    expect(getRosterNames(db, 1)).toEqual(["Amy Receiver"]);
    expect(count(db, "teams")).toBe(3);
    expect(count(db, "players")).toBe(2);
    expect(count(db, "roster_slots")).toBe(2);
  });

  // The most important test: proves the transaction protects good data.
  it("rolls back a failed save, keeping the old data untouched", () => {
    saveLeague(db, sampleLeague(), START);

    // A broken snapshot: a roster slot pointing at player 999, who isn't in
    // the players list. The foreign key makes that insert fail AFTER the
    // DELETEs already ran, the exact "halfway" failure a transaction handles.
    //
    // The bad slot goes FIRST (unshift = add to the front). If it went last,
    // every good row would be re-inserted before the failure, and this test
    // would pass even WITHOUT a transaction. (We checked: it did.) Failing
    // first leaves the roster empty unless the rollback works.
    const broken = sampleLeague();
    broken.rosterSlots.unshift({ teamId: 1, playerId: 999, lineupSlotId: 2 });

    expect(() => saveLeague(db, broken, START)).toThrow("FOREIGN KEY");

    // Old data is all still there, and no new "success" log row was added.
    expect(getRosterNames(db, 1)).toEqual(["Amy Receiver", "Zed Back"]);
    expect(count(db, "players")).toBe(3);
    expect(count(db, "refreshes")).toBe(1);
  });

  it("getLastRefresh: null before any refresh, then the latest success", () => {
    expect(getLastRefresh(db)).toBeNull();

    saveLeague(db, sampleLeague(), START);
    const last = getLastRefresh(db);
    expect(last?.scoringPeriod).toBe(13);
    // toMatch checks a string against a regex: here, "looks like an ISO date".
    expect(last?.finishedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("logs failures without touching data, and ignores them in getLastRefresh", () => {
    saveLeague(db, sampleLeague(), START);
    const before = getLastRefresh(db);

    recordRefreshFailure(db, START, "ESPN request failed with status 401");

    expect(getLastRefresh(db)).toEqual(before); // still the earlier success
    expect(getRosterNames(db, 1)).toEqual(["Amy Receiver", "Zed Back"]);
    const failure = db.prepare("SELECT ok, error FROM refreshes ORDER BY id DESC LIMIT 1").get();
    expect(failure).toEqual({ ok: 0, error: "ESPN request failed with status 401" });
  });

  it("stores names with quote marks safely (placeholders, not string-gluing)", () => {
    const league = sampleLeague();
    league.players[0] = player(100, "D'Andre O'Malley");
    saveLeague(db, league, START);
    expect(getRosterNames(db, 1)).toContain("D'Andre O'Malley");
  });
});
