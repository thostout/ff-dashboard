// roster.ts — turns ESPN's raw league JSON into a plain list of player names.
//
// This is a "pure function": no network, no .env, no Express. Data in, data out.
// That makes it easy to test with fake data (see roster.test.ts), and it keeps
// index.ts focused on HTTP.
//
// Why so many checks? ESPN's JSON is outside our control. Expired cookies or an
// ESPN API change can return a 200 with fields missing. Without checks we'd get
// a confusing "Cannot read properties of undefined" crash. With them, we get
// an error that says what was missing.

// Small helper: is `x` a plain object (dict-like), not null or an array?
// Python analogy: isinstance(x, dict).
// The `x is Record<string, unknown>` return type is a "type guard": when it
// returns true, TypeScript then treats x as an object we can read keys from.
function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

// `data: unknown` is deliberate. `unknown` means "could be anything; prove
// what it is before using it". That forces the checks below. (The old code
// used `any`, which turns type checking off.)
//
// Returns the names, or `null` if your team isn't in the league data
// (usually a wrong ESPN_TEAM_ID). That's like Python's
// next((...), None). Truly malformed data throws instead.
export function extractRosterNames(data: unknown, teamId: number): string[] | null {
  if (!isObject(data) || !Array.isArray(data.teams)) {
    throw new Error("ESPN response had no teams list (cookies may be expired)");
  }

  // Find your team by id. `.find` returns undefined if nothing matches.
  const team = data.teams.find((t) => isObject(t) && t.id === teamId);
  if (team === undefined) return null;

  // Walk down team.roster.entries, checking each level exists.
  const roster = isObject(team) ? team.roster : undefined;
  if (!isObject(roster) || !Array.isArray(roster.entries)) {
    throw new Error(`Team ${teamId} has no roster in ESPN response`);
  }

  // Same path as before: entry -> playerPoolEntry -> player -> fullName.
  // `?.` ("optional chaining") stops and gives undefined if a level is missing,
  // instead of crashing.
  return roster.entries.map((entry, i) => {
    const name = entry?.playerPoolEntry?.player?.fullName;
    if (typeof name !== "string") {
      throw new Error(`Roster entry ${i} has no player name`);
    }
    return name;
  });
}
