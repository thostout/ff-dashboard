// sleeper.ts — the ONLY file that talks to Sleeper (Step 7.5).
// Sleeper is another fantasy site with a free public API: no key, no login,
// no cookies, so nothing secret is involved here (unlike espn.ts).
//
// We use two endpoints:
//   /players/nfl/trending/add|drop  who people added/dropped in the last 24h
//   /players/nfl                    every NFL player Sleeper knows (~14 MB),
//                                   needed to turn Sleeper's ids into names.
//                                   Sleeper asks apps to fetch this at most
//                                   once a day, so refreshData.ts caches it.
//
// Like espn.ts, these return `unknown`: the parsers in sleeperMatch.ts check
// the shape. (Python analogy: requests.get(...).json(), then validate.)

const BASE_URL = "https://api.sleeper.app/v1";

// The trending lists are tiny, but the full player list is 14 MB, so it gets
// a longer timeout. Both in milliseconds.
const TIMEOUT_MS = 10_000;
const PLAYERS_TIMEOUT_MS = 30_000;

// How many hours back "trending" looks, and how many players per list.
// 24h = "what people did today"; 100 covers every player anyone cares about.
export const TRENDING_HOURS = 24;
export const TRENDING_LIMIT = 100;

// GET a Sleeper URL and return its JSON. Same shape as espn.ts's getJson
// (timeout + status check), kept separate so each file's error messages say
// which site failed ("Sleeper request failed..." vs "ESPN request failed...").
async function getJson(path: string, timeoutMs: number): Promise<unknown> {
  const res = await fetch(`${BASE_URL}${path}`, { signal: AbortSignal.timeout(timeoutMs) });
  // fetch does NOT throw on 4xx/5xx (unlike Python's raise_for_status), so check.
  if (!res.ok) {
    throw new Error(`Sleeper request failed with status ${res.status}`);
  }
  return await res.json();
}

// The top TRENDING_LIMIT players by adds (or drops) in the last TRENDING_HOURS.
// Real response: [{ "player_id": "12472", "count": 402928 }, ...]
export async function fetchTrending(kind: "add" | "drop"): Promise<unknown> {
  return getJson(
    `/players/nfl/trending/${kind}?lookback_hours=${TRENDING_HOURS}&limit=${TRENDING_LIMIT}`,
    TIMEOUT_MS,
  );
}

// Every NFL player Sleeper knows, as one big object keyed by Sleeper id:
// { "12472": { first_name, last_name, position, team, ... }, "GB": {...}, ... }
export async function fetchSleeperPlayers(): Promise<unknown> {
  return getJson("/players/nfl", PLAYERS_TIMEOUT_MS);
}
