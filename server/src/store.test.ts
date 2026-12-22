// store.test.ts — tests for the database functions in store.ts.
//
// Each test opens a brand-new IN-MEMORY database (":memory:"): real SQLite,
// real tables, real SQL, but it lives only in RAM and vanishes when the test
// ends. Fast, no files left behind, and CI can run it.
import { describe, it, expect, beforeEach } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { openDb } from "./db.js";
import {
  saveLeague,
  recordRefreshFailure,
  getLastRefresh,
  getMyRoster,
  getValuationInputs,
  getFreeAgents,
  getTrendingUpdatedAt,
  getSleeperCache,
  saveSleeperCache,
  getTradeDeadline,
  getLeagueRosters,
  getNewsUpdatedAt,
  getRosterNews,
} from "./store.js";
import type { FreeAgentList, League, Player } from "./league.js";
import type { ProTeam, ProGame } from "./proTeams.js";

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
    season: 2026,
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
    // Step 6: Zed has full stats, Amy has gaps (nulls), Bo has none at all.
    stats: [
      { playerId: 100, seasonPoints: 120, gamesPlayed: 10, rosProjected: 60, weekProjected: 12.5 },
      { playerId: 101, seasonPoints: null, gamesPlayed: null, rosProjected: 40, weekProjected: null },
    ],
    lineupSlots: [
      { slotId: 2, count: 2 }, // RB
      { slotId: 23, count: 1 }, // FLEX
    ],
    tradeDeadline: "2026-12-02T17:00:00.000Z", // Step 8
  };
}

// Two NFL teams. Every sample player above is on team 12 (KC).
const PRO_TEAMS: ProTeam[] = [
  { id: 12, abbrev: "KC", name: "Chiefs", byeWeek: 5 },
  { id: 22, abbrev: "ARI", name: "Cardinals", byeWeek: 14 },
];

// Week 13: KC hosts ARI, Sunday 1 PM Eastern. (No week-14 rows: ARI's bye.)
const KICKOFF = "2026-12-06T18:00:00.000Z";
const PRO_GAMES: ProGame[] = [
  { proTeamId: 12, week: 13, opponentId: 22, isHome: true, kickoff: KICKOFF },
  { proTeamId: 22, week: 13, opponentId: 12, isHome: false, kickoff: KICKOFF },
];

// Bundles a league with the NFL teams and games above into a Snapshot.
const snap = (league: League) => ({ league, proTeams: PRO_TEAMS, proGames: PRO_GAMES });

const START = new Date("2026-12-06T20:00:00Z");

// Counts rows in a table, so tests can check nothing was duplicated.
// Just the player names from getMyRoster (or null if the team doesn't exist),
// for tests that only care who's on the team.
const names = (db: DatabaseSync, teamId: number) => getMyRoster(db, teamId)?.map((r) => r.name) ?? null;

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
    saveLeague(db, snap(sampleLeague()), START);
    expect(names(db, 1)).toEqual(["Amy Receiver", "Zed Back"]);
    expect(names(db, 2)).toEqual(["Bo Kicker"]);
  });

  it("returns null for an unknown team and [] for an empty one", () => {
    saveLeague(db, snap(sampleLeague()), START);
    expect(names(db, 999)).toBeNull();
    expect(names(db, 3)).toEqual([]);
  });

  it("returns null roster for every team before the first refresh", () => {
    expect(names(db, 1)).toBeNull();
  });

  it("replaces the snapshot on each save (no duplicates, dropped players gone)", () => {
    saveLeague(db, snap(sampleLeague()), START);

    // Second refresh: team 1 dropped Zed.
    const next = sampleLeague();
    next.players = next.players.filter((p) => p.id !== 100);
    next.rosterSlots = next.rosterSlots.filter((s) => s.playerId !== 100);
    next.stats = next.stats.filter((s) => s.playerId !== 100); // his stats go too
    saveLeague(db, snap(next), START);

    expect(names(db, 1)).toEqual(["Amy Receiver"]);
    expect(count(db, "teams")).toBe(3);
    expect(count(db, "players")).toBe(2);
    expect(count(db, "roster_slots")).toBe(2);
  });

  // The most important test: proves the transaction protects good data.
  it("rolls back a failed save, keeping the old data untouched", () => {
    saveLeague(db, snap(sampleLeague()), START);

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

    expect(() => saveLeague(db, snap(broken), START)).toThrow("FOREIGN KEY");

    // Old data is all still there, and no new "success" log row was added.
    expect(names(db, 1)).toEqual(["Amy Receiver", "Zed Back"]);
    expect(count(db, "players")).toBe(3);
    expect(count(db, "refreshes")).toBe(1);
  });

  it("getLastRefresh: null before any refresh, then the latest success", () => {
    expect(getLastRefresh(db)).toBeNull();

    saveLeague(db, snap(sampleLeague()), START);
    const last = getLastRefresh(db);
    expect(last?.scoringPeriod).toBe(13);
    // toMatch checks a string against a regex: here, "looks like an ISO date".
    expect(last?.finishedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("logs failures without touching data, and ignores them in getLastRefresh", () => {
    saveLeague(db, snap(sampleLeague()), START);
    const before = getLastRefresh(db);

    recordRefreshFailure(db, START, "ESPN request failed with status 401");

    expect(getLastRefresh(db)).toEqual(before); // still the earlier success
    expect(names(db, 1)).toEqual(["Amy Receiver", "Zed Back"]);
    const failure = db.prepare("SELECT ok, error FROM refreshes ORDER BY id DESC LIMIT 1").get();
    expect(failure).toEqual({ ok: 0, error: "ESPN request failed with status 401" });
  });

  it("stores names with quote marks safely (placeholders, not string-gluing)", () => {
    const league = sampleLeague();
    league.players[0] = player(100, "D'Andre O'Malley");
    saveLeague(db, snap(league), START);
    expect(names(db, 1)).toContain("D'Andre O'Malley");
  });

  // --- getMyRoster (Step 5) ---------------------------------------------
  describe("getMyRoster", () => {
    // Team 1 gets a mix: two starters, one bench, one IR, one with an NFL
    // team we don't know about (id 99, not in PRO_TEAMS).
    function mixedLeague(): League {
      const league = sampleLeague();
      league.players.push(
        { ...player(102, "Ben Bench"), position: "TE", proTeamId: 22 },
        { ...player(103, "Ivy Injured"), proTeamId: 22, injuryStatus: "OUT" },
        { ...player(104, "Una Known"), proTeamId: 99 },
      );
      league.rosterSlots.push(
        { teamId: 1, playerId: 102, lineupSlotId: 20 }, // bench
        { teamId: 1, playerId: 103, lineupSlotId: 21 }, // IR
        { teamId: 1, playerId: 104, lineupSlotId: 23 }, // FLEX = starter
      );
      return league;
    }

    // Game fields when no week is given (or the team doesn't play).
    const NO_GAME = { opponent: null, isHome: null, kickoff: null };
    // Step 7 fields: the exact lineup slot and this week's projection. Only
    // Zed (100) has a weekly projection in sampleLeague's stats (12.5).
    // (adds/drops are Step 7.5's trending numbers: null = no trend data saved here.)
    const slot = (lineupSlotId: number, weekProjected: number | null = null) => ({
      lineupSlotId,
      weekProjected,
      adds: null,
      drops: null,
    });

    it("joins each player to their NFL team, bye week, and injury; starters, bench, IR, then A-Z", () => {
      saveLeague(db, snap(mixedLeague()), START);
      // No week passed -> game fields are null. `...NO_GAME` copies them in.
      expect(getMyRoster(db, 1)).toEqual([
        { playerId: 101, name: "Amy Receiver", position: "RB", nflTeam: "KC", byeWeek: 5, slot: "starter", injuryStatus: "ACTIVE", ...NO_GAME, ...slot(4) },
        { playerId: 104, name: "Una Known", position: "RB", nflTeam: null, byeWeek: null, slot: "starter", injuryStatus: "ACTIVE", ...NO_GAME, ...slot(23) },
        { playerId: 100, name: "Zed Back", position: "RB", nflTeam: "KC", byeWeek: 5, slot: "starter", injuryStatus: "ACTIVE", ...NO_GAME, ...slot(2, 12.5) },
        { playerId: 102, name: "Ben Bench", position: "TE", nflTeam: "ARI", byeWeek: 14, slot: "bench", injuryStatus: "ACTIVE", ...NO_GAME, ...slot(20) },
        { playerId: 103, name: "Ivy Injured", position: "RB", nflTeam: "ARI", byeWeek: 14, slot: "ir", injuryStatus: "OUT", ...NO_GAME, ...slot(21) },
      ]);
    });

    it("adds the week's game: opponent, home/away, kickoff", () => {
      saveLeague(db, snap(mixedLeague()), START);
      const roster = getMyRoster(db, 1, 13);
      // Small helper: find one player's row by name.
      const row = (name: string) => roster?.find((r) => r.name === name);

      expect(row("Amy Receiver")).toMatchObject({ opponent: "ARI", isHome: true, kickoff: KICKOFF });
      expect(row("Ben Bench")).toMatchObject({ opponent: "KC", isHome: false, kickoff: KICKOFF });
      // NFL team unknown -> no game info, but the player is still listed (LEFT JOIN).
      expect(row("Una Known")).toMatchObject(NO_GAME);
    });

    it("has no game info for a team on bye that week", () => {
      saveLeague(db, snap(mixedLeague()), START);
      // Week 14: ARI's bye, and there are no week-14 rows at all in PRO_GAMES.
      const ben = getMyRoster(db, 1, 14)?.find((r) => r.name === "Ben Bench");
      expect(ben).toMatchObject({ byeWeek: 14, ...NO_GAME });
    });

    it("returns null for an unknown team and [] for an empty one", () => {
      saveLeague(db, snap(mixedLeague()), START);
      expect(getMyRoster(db, 999)).toBeNull();
      expect(getMyRoster(db, 3)).toEqual([]);
    });

    it("replaces NFL teams and games on each save (no duplicates)", () => {
      saveLeague(db, snap(sampleLeague()), START);
      saveLeague(db, snap(sampleLeague()), START);
      expect(count(db, "pro_teams")).toBe(2);
      expect(count(db, "pro_games")).toBe(2);
    });
  });

  // --- getValuationInputs (Step 6) ---------------------------------------
  describe("getValuationInputs", () => {
    it("returns every rostered player in the league with stats, slots, and team count", () => {
      // (No free agents in this snapshot, so only rostered players.)
      saveLeague(db, snap(sampleLeague()), START);
      const inputs = getValuationInputs(db);

      expect(inputs.teamCount).toBe(3);
      expect(inputs.lineupSlots).toEqual([
        { slotId: 2, count: 2 },
        { slotId: 23, count: 1 },
      ]);
      // All 3 rostered players from BOTH teams (sorted by id), not just team 1.
      expect(inputs.players).toEqual([
        { playerId: 100, position: "RB", byeWeek: 5, seasonPoints: 120, gamesPlayed: 10, rosProjected: 60 },
        // Gaps in ESPN data stay null.
        { playerId: 101, position: "RB", byeWeek: 5, seasonPoints: null, gamesPlayed: null, rosProjected: 40 },
        // No stats row at all: still listed (LEFT JOIN), with null stats.
        { playerId: 200, position: "RB", byeWeek: 5, seasonPoints: null, gamesPlayed: null, rosProjected: null },
      ]);
    });

    it("is empty before the first refresh", () => {
      expect(getValuationInputs(db)).toEqual({ players: [], lineupSlots: [], teamCount: 0 });
    });

    it("replaces stats and slots on each save (no duplicates)", () => {
      saveLeague(db, snap(sampleLeague()), START);
      saveLeague(db, snap(sampleLeague()), START);
      expect(count(db, "player_stats")).toBe(2);
      expect(count(db, "lineup_slots")).toBe(2);
    });
  });

  // Step 7: free agents are stored next to the league in the same save.
  describe("free agents", () => {
    // Cy is a free agent; Wes is on waivers. Zed (100) is ALSO listed, as if
    // he was picked up between the two ESPN requests: the roster must win.
    const freeAgents = (): FreeAgentList => ({
      players: [player(300, "Cy Freeman"), player(301, "Wes Waiver"), player(100, "Zed Back")],
      stats: [
        { playerId: 300, seasonPoints: 50, gamesPlayed: 5, rosProjected: 30, weekProjected: 8 },
        { playerId: 100, seasonPoints: 1, gamesPlayed: 1, rosProjected: 1, weekProjected: 1 },
      ],
      freeAgents: [
        { playerId: 300, status: "FREEAGENT", waiverDate: null, percentOwned: 40.5 },
        { playerId: 301, status: "WAIVERS", waiverDate: "2026-12-09T08:00:00.000Z", percentOwned: 12 },
        { playerId: 100, status: "FREEAGENT", waiverDate: null, percentOwned: 90 },
      ],
    });

    it("saves free agents, skipping anyone who is also rostered", () => {
      saveLeague(db, { ...snap(sampleLeague()), freeAgents: freeAgents() }, START);
      expect(count(db, "free_agents")).toBe(2); // Cy + Wes, not Zed
      expect(count(db, "players")).toBe(5); // 3 rostered + 2 free agents
      // Zed's stats are his ROSTER stats (120 points), not the free-agent copy.
      const zed = db.prepare("SELECT season_points AS pts FROM player_stats WHERE player_id = 100").get();
      expect(zed?.pts).toBe(120);
      // Free agents don't show up on anyone's roster.
      expect(names(db, 1)).toEqual(["Amy Receiver", "Zed Back"]);
    });

    it("stores none when the free-agent list is missing, and clears old ones", () => {
      saveLeague(db, { ...snap(sampleLeague()), freeAgents: freeAgents() }, START);
      saveLeague(db, snap(sampleLeague()), START); // next refresh: free-agent request failed
      expect(count(db, "free_agents")).toBe(0);
      expect(count(db, "players")).toBe(3);
    });

    it("getFreeAgents: most-owned first, with NFL team and status", () => {
      saveLeague(db, { ...snap(sampleLeague()), freeAgents: freeAgents() }, START);
      expect(getFreeAgents(db)).toEqual([
        {
          playerId: 300, name: "Cy Freeman", position: "RB", nflTeam: "KC", byeWeek: 5,
          injuryStatus: "ACTIVE", status: "FREEAGENT", waiverDate: null, percentOwned: 40.5,
          adds: null, drops: null,
        },
        {
          playerId: 301, name: "Wes Waiver", position: "RB", nflTeam: "KC", byeWeek: 5,
          injuryStatus: "ACTIVE", status: "WAIVERS", waiverDate: "2026-12-09T08:00:00.000Z", percentOwned: 12,
          adds: null, drops: null,
        },
      ]);
    });

    it("getFreeAgents: [] before any refresh", () => {
      expect(getFreeAgents(db)).toEqual([]);
    });

    it("getValuationInputs includes free agents in the pool, once each", () => {
      saveLeague(db, { ...snap(sampleLeague()), freeAgents: freeAgents() }, START);
      // 3 rostered + Cy + Wes. Wes has no stats row: still in, with nulls.
      expect(getValuationInputs(db).players.map((p) => [p.playerId, p.seasonPoints])).toEqual([
        [100, 120],
        [101, null],
        [200, null],
        [300, 50],
        [301, null],
      ]);
    });
  });
  describe("trending and the Sleeper cache (Step 7.5)", () => {
    // Zed (100) is rostered, Cy (300) is a free agent, 999 isn't stored at all.
    const trending = [
      { playerId: 100, adds: 0, drops: 5000 },
      { playerId: 300, adds: 40000, drops: 0 },
      { playerId: 999, adds: 7, drops: 0 },
    ];
    const cyFreeAgent = (): FreeAgentList => ({
      players: [player(300, "Cy Freeman")],
      stats: [],
      freeAgents: [{ playerId: 300, status: "FREEAGENT", waiverDate: null, percentOwned: 40.5 }],
    });

    it("saves trends for stored players only and shows them on roster and free-agent rows", () => {
      saveLeague(db, { ...snap(sampleLeague()), freeAgents: cyFreeAgent(), trending }, START);
      expect(count(db, "trending")).toBe(2); // 999 skipped: no such player
      const zed = getMyRoster(db, 1)?.find((p) => p.playerId === 100);
      expect([zed?.adds, zed?.drops]).toEqual([0, 5000]);
      expect(getFreeAgents(db).map((f) => [f.playerId, f.adds, f.drops])).toEqual([[300, 40000, 0]]);
      expect(getTrendingUpdatedAt(db)).not.toBeNull();
    });

    it("a second refresh replaces the trends (delete order respects the foreign key)", () => {
      saveLeague(db, { ...snap(sampleLeague()), freeAgents: cyFreeAgent(), trending }, START);
      // If trending were deleted AFTER players, PRAGMA foreign_keys would throw here.
      saveLeague(db, { ...snap(sampleLeague()), trending: [{ playerId: 101, adds: 3, drops: 0 }] }, START);
      expect(db.prepare("SELECT player_id, adds FROM trending").all()).toEqual([{ player_id: 101, adds: 3 }]);
    });

    it("Sleeper unreachable (undefined): clears trends and the timestamp", () => {
      saveLeague(db, { ...snap(sampleLeague()), trending }, START);
      saveLeague(db, snap(sampleLeague()), START);
      expect(count(db, "trending")).toBe(0);
      expect(getTrendingUpdatedAt(db)).toBeNull();
    });

    it("Sleeper answered with nobody we know ([]): no rows, but the timestamp says it worked", () => {
      saveLeague(db, { ...snap(sampleLeague()), trending: [] }, START);
      expect(count(db, "trending")).toBe(0);
      expect(getTrendingUpdatedAt(db)).not.toBeNull();
    });

    it("Sleeper cache: empty at first, then saved, replaced, and kept across league refreshes", () => {
      expect(getSleeperCache(db)).toEqual({ players: [], fetchedAt: null });
      const first = new Date("2026-12-10T10:00:00.000Z");
      saveSleeperCache(db, [{ sleeperId: "1", nameKey: "a b", position: "RB", team: "KC" }], first);
      const second = new Date("2026-12-11T10:00:00.000Z");
      const players = [
        { sleeperId: "GB", nameKey: "gb", position: "D/ST", team: "GB" },
        { sleeperId: "2", nameKey: "c d", position: "WR", team: null },
      ];
      saveSleeperCache(db, players, second);
      saveLeague(db, snap(sampleLeague()), START); // must not touch the cache
      const cache = getSleeperCache(db);
      expect(cache.fetchedAt).toBe(second.toISOString());
      // Order isn't promised, so compare sorted by id.
      expect(cache.players.sort((a, b) => a.sleeperId.localeCompare(b.sleeperId))).toEqual(
        players.sort((a, b) => a.sleeperId.localeCompare(b.sleeperId)),
      );
    });
  });

  describe("trade finder inputs (Step 8)", () => {
    it("stores the trade deadline, and forgets it when ESPN stops sending it", () => {
      expect(getTradeDeadline(db)).toBeNull();
      saveLeague(db, snap(sampleLeague()), START);
      expect(getTradeDeadline(db)).toBe("2026-12-02T17:00:00.000Z");
      saveLeague(db, snap({ ...sampleLeague(), tradeDeadline: null }), START);
      expect(getTradeDeadline(db)).toBeNull();
    });

    it("getLeagueRosters: every team with its players, empty teams included", () => {
      saveLeague(db, snap(sampleLeague()), START);
      const teams = getLeagueRosters(db);
      expect(teams.map((t) => [t.teamId, t.players.map((p) => p.name)])).toEqual([
        [1, ["Amy Receiver", "Zed Back"]],
        [2, ["Bo Kicker"]],
        [3, []],
      ]);
      expect(getLeagueRosters(openDb(":memory:"))).toEqual([]);
    });
  });

  describe("news (Step 9)", () => {
    const news = (id: number, playerId: number, published: string) => ({
      id,
      playerId,
      kind: "RotoWire" as const,
      headline: `H${id}`,
      published,
      url: "https://www.espn.com/nfl/player/_/id/" + playerId,
    });

    it("saves news for stored players and reads YOUR roster's, newest first", () => {
      const items = [
        news(1, 100, "2026-12-20T10:00:00.000Z"), // Zed, team 1
        news(2, 101, "2026-12-21T10:00:00.000Z"), // Amy, team 1
        news(2, 100, "2026-12-21T10:00:00.000Z"), // same article, also about Zed
        news(2, 100, "2026-12-21T10:00:00.000Z"), // exact duplicate: ignored
        news(3, 200, "2026-12-22T10:00:00.000Z"), // Bo, team 2
        news(4, 999, "2026-12-22T10:00:00.000Z"), // unknown player: skipped
      ];
      saveLeague(db, { ...snap(sampleLeague()), news: items }, START);
      expect(count(db, "player_news")).toBe(4);
      expect(getRosterNews(db, 1).map((r) => [r.id, r.name])).toEqual([
        [2, "Amy Receiver"],
        [2, "Zed Back"],
        [1, "Zed Back"],
      ]);
      expect(getNewsUpdatedAt(db)).not.toBeNull();
      expect(getRosterNews(db, 1)[0].injuryStatus).toBe("ACTIVE"); // Step 10: for "key news"
    });

    it("feed unreachable: clears old news and the timestamp; next refresh works (delete order)", () => {
      saveLeague(db, { ...snap(sampleLeague()), news: [news(1, 100, "2026-12-20T10:00:00.000Z")] }, START);
      saveLeague(db, snap(sampleLeague()), START);
      expect(count(db, "player_news")).toBe(0);
      expect(getNewsUpdatedAt(db)).toBeNull();
      expect(getRosterNews(db, 1)).toEqual([]);
    });
  });
});
