// roster.test.ts — unit tests for extractRosterNames (in roster.ts).
//
// A unit test runs one small piece of code with inputs we choose and checks
// the output. These use FAKE data shaped like ESPN's, so they never touch the
// network or need your cookies. That's why CI can run them.
// Run with: npm test   (Python analogy: pytest)
import { describe, it, expect } from "vitest";
import { extractRosterNames } from "./roster.js";

// A "fixture": fake input data for tests. It only includes the fields our
// code reads, nested the same way ESPN nests them. Names are made up.
function makeLeague(teamId: number, names: string[]) {
  return {
    teams: [
      { id: 99, roster: { entries: [] } }, // someone else's team
      {
        id: teamId,
        roster: {
          entries: names.map((n) => ({ playerPoolEntry: { player: { fullName: n } } })),
        },
      },
    ],
  };
}

// describe = a group of related tests. it = one test case.
// expect(x).toEqual(y) is an "assertion", like Python's `assert x == y`.
describe("extractRosterNames", () => {
  // The normal case (the "happy path").
  it("returns player names for my team", () => {
    const data = makeLeague(7, ["Alpha Back", "Bravo Receiver"]);
    expect(extractRosterNames(data, 7)).toEqual(["Alpha Back", "Bravo Receiver"]);
  });

  // Edge case: the team id isn't in the league (e.g. a typo in .env).
  it("returns null when my team isn't in the league", () => {
    const data = makeLeague(7, ["Alpha Back"]);
    expect(extractRosterNames(data, 12345)).toBeNull();
  });

  // Edge case: team exists but has nobody on it. Empty list, not an error.
  it("returns an empty list for an empty roster", () => {
    expect(extractRosterNames(makeLeague(7, []), 7)).toEqual([]);
  });

  // Bad input: these should throw errors. We wrap the call in () => ...
  // so expect() can call it and catch the error itself
  // (Python: with pytest.raises(...)).
  it("throws when the response has no teams list", () => {
    expect(() => extractRosterNames({}, 7)).toThrow("no teams list");
    expect(() => extractRosterNames(null, 7)).toThrow("no teams list");
  });

  it("throws when my team has no roster", () => {
    const data = { teams: [{ id: 7 }] };
    expect(() => extractRosterNames(data, 7)).toThrow("has no roster");
  });

  it("throws when a roster entry is missing the player name", () => {
    const data = { teams: [{ id: 7, roster: { entries: [{ playerPoolEntry: {} }] } }] };
    expect(() => extractRosterNames(data, 7)).toThrow("no player name");
  });
});
