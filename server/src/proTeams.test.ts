// proTeams.test.ts — unit tests for extractProTeams (in proTeams.ts).
// Fake data shaped like ESPN's public schedule response. Run with: npm test
import { describe, it, expect } from "vitest";
import { extractProTeams, extractProGames } from "./proTeams.js";

// Fixture builder: wraps a list of teams the way ESPN does.
const schedule = (proTeams: unknown[]) => ({ settings: { proTeams } });

describe("extractProTeams", () => {
  it("returns NFL teams with their bye weeks (happy path)", () => {
    const data = schedule([
      { id: 22, abbrev: "ARI", name: "Cardinals", byeWeek: 14, proGamesByScoringPeriod: {} },
      { id: 12, abbrev: "KC", name: "Chiefs", byeWeek: 5 },
    ]);
    expect(extractProTeams(data)).toEqual([
      { id: 22, abbrev: "ARI", name: "Cardinals", byeWeek: 14 },
      { id: 12, abbrev: "KC", name: "Chiefs", byeWeek: 5 },
    ]);
  });

  it("skips the id-0 'free agent' placeholder team", () => {
    const data = schedule([
      { id: 0, abbrev: "FA", name: "FA", byeWeek: 0 },
      { id: 22, abbrev: "ARI", name: "Cardinals", byeWeek: 14 },
    ]);
    expect(extractProTeams(data).map((t) => t.abbrev)).toEqual(["ARI"]);
  });

  it("uses null for a missing bye week, and fallbacks for missing names", () => {
    const [team] = extractProTeams(schedule([{ id: 5 }])); // `[team] = list` takes the first item, like Python unpacking
    expect(team).toEqual({ id: 5, abbrev: "T5", name: "T5", byeWeek: null });
  });

  // Invalid input ---------------------------------------------------------
  it("throws when there's no settings.proTeams list", () => {
    expect(() => extractProTeams({})).toThrow("no settings.proTeams");
    expect(() => extractProTeams({ settings: {} })).toThrow("no settings.proTeams");
    expect(() => extractProTeams(null)).toThrow("no settings.proTeams");
  });

  it("throws when a team has no id", () => {
    expect(() => extractProTeams(schedule([{ abbrev: "ARI" }]))).toThrow("NFL team 0 has no id");
  });

  it("throws when there are no real teams (only the placeholder, or none)", () => {
    expect(() => extractProTeams(schedule([]))).toThrow("no NFL teams");
    expect(() => extractProTeams(schedule([{ id: 0, abbrev: "FA" }]))).toThrow("no NFL teams");
  });
});

// --- extractProGames (Step 5.5) ----------------------------------------

describe("extractProGames", () => {
  // Kickoff Sun Dec 6 2026, 1:00 PM Eastern = 18:00 UTC.
  const SUNDAY_1PM = Date.UTC(2026, 11, 6, 18, 0); // months count from 0, so 11 = December

  it("returns one game per team per week, with the right opponent (home and away)", () => {
    const game = { date: SUNDAY_1PM, homeProTeamId: 22, awayProTeamId: 25 };
    const data = schedule([
      { id: 22, abbrev: "ARI", proGamesByScoringPeriod: { "13": [game] } },
      { id: 25, abbrev: "SF", proGamesByScoringPeriod: { "13": [game] } },
    ]);
    expect(extractProGames(data)).toEqual([
      { proTeamId: 22, week: 13, opponentId: 25, isHome: true, kickoff: "2026-12-06T18:00:00.000Z" },
      { proTeamId: 25, week: 13, opponentId: 22, isHome: false, kickoff: "2026-12-06T18:00:00.000Z" },
    ]);
  });

  it("has no row for a bye week (the week is just missing)", () => {
    const data = schedule([
      {
        id: 22,
        proGamesByScoringPeriod: { "13": [{ date: SUNDAY_1PM, homeProTeamId: 22, awayProTeamId: 25 }] },
      },
    ]);
    expect(extractProGames(data).map((g) => g.week)).toEqual([13]); // no week 14 = bye
  });

  it("skips the free-agent placeholder, teams with no schedule, and malformed games", () => {
    const data = schedule([
      { id: 0, proGamesByScoringPeriod: { "13": [{ date: SUNDAY_1PM, homeProTeamId: 0, awayProTeamId: 1 }] } },
      { id: 5 }, // no proGamesByScoringPeriod
      { id: 6, proGamesByScoringPeriod: { "13": [{ homeProTeamId: 6, awayProTeamId: 7 }] } }, // no date
      { id: 8, proGamesByScoringPeriod: { "13": [] } }, // empty week
    ]);
    expect(extractProGames(data)).toEqual([]);
  });

  it("throws when there's no settings.proTeams list", () => {
    expect(() => extractProGames({})).toThrow("no settings.proTeams");
  });
});
