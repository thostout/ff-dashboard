// proTeams.test.ts — unit tests for extractProTeams (in proTeams.ts).
// Fake data shaped like ESPN's public schedule response. Run with: npm test
import { describe, it, expect } from "vitest";
import { extractProTeams } from "./proTeams.js";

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
