// espn.ts — the ONLY file that knows how to talk to ESPN.
// Routes in index.ts call fetchLeague() and never touch ESPN details directly.
// (Python analogy: a helper module you `from espn import fetch_league`.)

// Reads one environment variable and crashes loudly if it's missing.
// Without this, a typo gives `undefined`, which silently ends up in the URL
// (that's the 400 error we hit earlier). Python analogy: os.environ[name]
// raises KeyError, whereas process.env[name] quietly returns undefined.
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    // `throw` is Python's `raise`. The caller decides how to handle it.
    throw new Error(`Missing environment variable: ${name}`);
  }
  return value;
}

// The NFL season to read. Optional ESPN_SEASON in .env overrides it, so next
// year you change one line in .env instead of hunting through code.
// `??` means "use the right side if the left is null/undefined"
// (Python: os.environ.get("ESPN_SEASON") or "2026").
const SEASON = process.env.ESPN_SEASON ?? "2026";

// How long to wait for ESPN before giving up (milliseconds).
// The _ in 10_000 is just a digit separator, same as Python's 10_000.
const TIMEOUT_MS = 10_000;

// The shared helper every ESPN request goes through. Not exported, so only
// this file can call it. `query` is the part of the URL after the `?`,
// which picks the "views" (which slices of data ESPN sends back).
//
// Return type `Promise<unknown>`: "eventually gives back something whose
// shape we haven't checked yet". The parsers (roster.ts, matchup.ts) check it.
async function fetchEspn(query: string): Promise<unknown> {
  // Config comes from server/.env (loaded by the --env-file flag in `npm run dev`).
  const leagueId = requireEnv("ESPN_LEAGUE_ID");
  const swid = requireEnv("ESPN_SWID");
  const s2 = requireEnv("ESPN_S2");

  // The backticks make a template string (Python f-string): ${x} inserts x.
  const url =
    `https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/${SEASON}` +
    `/segments/0/leagues/${leagueId}?${query}`;

  // The two cookies are how ESPN knows the request is from you.
  // `signal` cancels the request if ESPN takes longer than TIMEOUT_MS.
  // Without it, a hung ESPN would hang our route forever. Like Python's
  // requests.get(url, timeout=10). A timeout throws, and the route's
  // try/catch already handles thrown errors.
  const res = await fetch(url, {
    headers: { Cookie: `SWID=${swid}; espn_s2=${s2}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  // IMPORTANT: unlike Python's requests, fetch does NOT raise on 4xx/5xx.
  // res.ok is true only for 2xx, so we check it ourselves.
  // We put the status in the message but never the URL or cookies (secrets).
  if (!res.ok) {
    throw new Error(`ESPN request failed with status ${res.status}`);
  }

  return await res.json();
}

// `export` lets other files import these. `async` means they wait on the
// network and return a promise, so callers must `await` them.

// Roster data: mRoster = players on each roster, mTeam = team names/records.
// rosterForTeamId asks ESPN to attach the full roster to YOUR team.
export async function fetchLeague() {
  const teamId = requireEnv("ESPN_TEAM_ID");
  return fetchEspn(`rosterForTeamId=${teamId}&view=mRoster&view=mTeam`);
}

// Matchup data: mMatchupScore + mScoreboard = this week's games and scores,
// mTeam = team names so we can show who you're playing.
export async function fetchMatchup() {
  return fetchEspn("view=mMatchupScore&view=mScoreboard&view=mTeam");
}
