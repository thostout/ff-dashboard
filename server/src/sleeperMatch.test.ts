// sleeperMatch.test.ts — tests for matching Sleeper's trending lists to ESPN
// players (sleeperMatch.ts). Run with: npm test
import { describe, it, expect } from "vitest";
import {
  extractSleeperPlayers,
  extractTrending,
  matchTrending,
  normalizeName,
  type SleeperPlayer,
} from "./sleeperMatch.js";
import type { Player } from "./league.js";
import type { ProTeam } from "./proTeams.js";

// --- Fixture builders -----------------------------------------------------------

// Two NFL teams, using ESPN's spelling (Washington is "WSH" on ESPN).
const proTeams: ProTeam[] = [
  { id: 1, abbrev: "WSH", name: "Commanders", byeWeek: 12 },
  { id: 2, abbrev: "TB", name: "Buccaneers", byeWeek: 9 },
];

function espn(id: number, fullName: string, position: string, proTeamId: number | null = 2): Player {
  return { id, fullName, position, proTeamId, injuryStatus: "ACTIVE" };
}

function sleeper(sleeperId: string, nameKey: string, position: string, team: string | null = "TB"): SleeperPlayer {
  return { sleeperId, nameKey, position, team };
}

// --- normalizeName ----------------------------------------------------------------

describe("normalizeName", () => {
  it("drops suffixes, punctuation and accents so both sites agree", () => {
    expect(normalizeName("Marvin Harrison Jr.")).toBe("marvin harrison");
    expect(normalizeName("Ted Hurst III")).toBe("ted hurst");
    expect(normalizeName("Ja'Marr Chase")).toBe("jamarr chase");
    expect(normalizeName("Amon-Ra St. Brown")).toBe("amonra st brown");
    expect(normalizeName("José Núñez")).toBe("jose nunez");
  });

  it("only removes suffixes when they are whole words", () => {
    // "v" inside "Vance" or "Davis" must survive; \b makes that work.
    expect(normalizeName("Vance Davis")).toBe("vance davis");
  });
});

// --- extractSleeperPlayers ----------------------------------------------------------

describe("extractSleeperPlayers", () => {
  it("keeps fantasy positions, converting to ESPN's spelling", () => {
    const players = extractSleeperPlayers({
      "12472": { first_name: "Raheim", last_name: "Sanders", position: "RB", team: "CLE" },
      WAS: { first_name: "Washington", last_name: "Commanders", position: "DEF", team: "WAS" },
    });
    expect(players).toEqual([
      { sleeperId: "12472", nameKey: "raheim sanders", position: "RB", team: "CLE" },
      // DEF -> D/ST, WAS -> WSH, and the team is the name
      { sleeperId: "WAS", nameKey: "wsh", position: "D/ST", team: "WSH" },
    ]);
  });

  it("skips non-fantasy positions and malformed entries", () => {
    const players = extractSleeperPlayers({
      "1": { first_name: "Some", last_name: "Linebacker", position: "LB", team: "TB" },
      "2": "not an object",
      "3": { first_name: "", last_name: "", position: "WR", team: "TB" }, // no name
      "4": { last_name: "Nobody", position: "DEF", team: null }, // defense without a team
      "5": { first_name: "Free", last_name: "Agent", position: "WR", team: null },
    });
    // Only the team-less WR survives: a player with no team is still a player.
    expect(players).toEqual([{ sleeperId: "5", nameKey: "free agent", position: "WR", team: null }]);
  });

  it("throws when the response is not an object", () => {
    expect(() => extractSleeperPlayers([])).toThrow("Sleeper player list was not an object");
    expect(() => extractSleeperPlayers(null)).toThrow();
  });
});

// --- extractTrending ------------------------------------------------------------------

describe("extractTrending", () => {
  it("reads the list and skips bad entries", () => {
    const trends = extractTrending([
      { player_id: "12472", count: 402928 },
      { player_id: 7694, count: 5 }, // id must be a string
      { player_id: "9506" }, // no count
      "junk",
    ]);
    expect(trends).toEqual([{ sleeperId: "12472", count: 402928 }]);
  });

  it("returns an empty list for an empty response, but throws on a non-list", () => {
    expect(extractTrending([])).toEqual([]);
    expect(() => extractTrending({})).toThrow("Sleeper trending response was not a list");
  });
});

// --- matchTrending ----------------------------------------------------------------------

describe("matchTrending", () => {
  it("matches by cleaned name + position and combines adds and drops", () => {
    const rows = matchTrending(
      [{ sleeperId: "s1", count: 500 }],
      [{ sleeperId: "s1", count: 20 }],
      [sleeper("s1", "ted hurst", "WR")],
      [espn(101, "Ted Hurst III", "WR")], // suffix only on the ESPN side
      proTeams,
    );
    expect(rows).toEqual([{ playerId: 101, adds: 500, drops: 20 }]);
  });

  it("matches defenses by team, including Washington's different spelling", () => {
    const sleeperPlayers = extractSleeperPlayers({
      WAS: { first_name: "Washington", last_name: "Commanders", position: "DEF", team: "WAS" },
    });
    const rows = matchTrending(
      [{ sleeperId: "WAS", count: 300 }],
      [],
      sleeperPlayers,
      [espn(-16028, "Commanders D/ST", "D/ST", 1)], // team 1 = WSH on ESPN
      proTeams,
    );
    expect(rows).toEqual([{ playerId: -16028, adds: 300, drops: 0 }]);
  });

  it("does not match the same name at a different position", () => {
    const rows = matchTrending(
      [{ sleeperId: "s1", count: 100 }],
      [],
      [sleeper("s1", "josh allen", "QB")],
      [espn(101, "Josh Allen", "WR")],
      proTeams,
    );
    expect(rows).toEqual([]);
  });

  it("uses the team to pick between two ESPN players with the same name", () => {
    const rows = matchTrending(
      [{ sleeperId: "s1", count: 100 }],
      [],
      [sleeper("s1", "josh williams", "RB", "TB")],
      [espn(101, "Josh Williams", "RB", 1), espn(102, "Josh Williams", "RB", 2)], // WSH, TB
      proTeams,
    );
    expect(rows).toEqual([{ playerId: 102, adds: 100, drops: 0 }]);
  });

  it("skips a tie the team can't break, rather than guessing", () => {
    const rows = matchTrending(
      [{ sleeperId: "s1", count: 100 }],
      [],
      [sleeper("s1", "josh williams", "RB", null)], // Sleeper doesn't know his team
      [espn(101, "Josh Williams", "RB", 1), espn(102, "Josh Williams", "RB", 2)],
      proTeams,
    );
    expect(rows).toEqual([]);
  });

  it("accepts a single name match even if the teams differ (recent trade)", () => {
    const rows = matchTrending(
      [{ sleeperId: "s1", count: 100 }],
      [],
      [sleeper("s1", "geno smith", "QB", "NYJ")],
      [espn(101, "Geno Smith", "QB", 2)], // ESPN still says TB
      proTeams,
    );
    expect(rows).toEqual([{ playerId: 101, adds: 100, drops: 0 }]);
  });

  it("skips Sleeper ids missing from the player list", () => {
    const rows = matchTrending([{ sleeperId: "unknown", count: 100 }], [], [], [espn(101, "A B", "RB")], proTeams);
    expect(rows).toEqual([]);
  });

  it("returns nothing when there is nothing to match", () => {
    expect(matchTrending([], [], [], [], [])).toEqual([]);
  });
});
