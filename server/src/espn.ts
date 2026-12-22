// espn.ts — the ONLY file that knows how to talk to ESPN.
// Other files call fetchAllRosters() / fetchMatchup() and never touch ESPN
// details directly. (Python analogy: a helper module you `from espn import ...`.)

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

// Base URL for the season. The backticks make a template string
// (Python f-string): ${x} inserts x.
const SEASON_URL = `https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/${SEASON}`;

// Lowest-level helper: GET a URL and return its JSON, with a timeout and a
// status check. Every ESPN request ends up here. Not exported.
//
// Return type `Promise<unknown>`: "eventually gives back something whose
// shape we haven't checked yet". The parsers (league.ts, matchup.ts, ...) check it.
async function getJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  // `signal` cancels the request if ESPN takes longer than TIMEOUT_MS.
  // Without it, a hung ESPN would hang our code forever. Like Python's
  // requests.get(url, timeout=10). A timeout throws, and callers'
  // try/catch already handles thrown errors.
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });

  // IMPORTANT: unlike Python's requests, fetch does NOT raise on 4xx/5xx.
  // res.ok is true only for 2xx, so we check it ourselves.
  // We put the status in the message but never the URL or cookies (secrets).
  if (!res.ok) {
    throw new Error(`ESPN request failed with status ${res.status}`);
  }

  return await res.json();
}

// YOUR private league's data. Needs your login cookies.
// `query` is the part of the URL after the `?`, which picks the "views"
// (which slices of data ESPN sends back). `extraHeaders` is optional (only
// the free-agent request needs one).
async function fetchEspn(query: string, extraHeaders: Record<string, string> = {}): Promise<unknown> {
  // Config comes from server/.env (loaded by the --env-file flag in `npm run dev`).
  const leagueId = requireEnv("ESPN_LEAGUE_ID");
  const swid = requireEnv("ESPN_SWID");
  const s2 = requireEnv("ESPN_S2");

  // The two cookies are how ESPN knows the request is from you.
  return getJson(`${SEASON_URL}/segments/0/leagues/${leagueId}?${query}`, {
    ...extraHeaders,
    Cookie: `SWID=${swid}; espn_s2=${s2}`,
  });
}

// `export` lets other files import these. `async` means they wait on the
// network and return a promise, so callers must `await` them.

// EVERY team's roster, for the database refresh (scripts/refresh.ts).
// mRoster = players on each roster (with their stats), mTeam = team
// names/records, mSettings = lineup slot counts (Step 6 valuation).
// We checked: this returns all 12 teams' players in one request.
export async function fetchAllRosters() {
  return fetchEspn("view=mRoster&view=mTeam&view=mSettings");
}

// The real NFL teams with their bye weeks (and game schedule). This is
// PUBLIC data, the same for everyone, so we deliberately send NO cookies.
// (Never send secrets where they aren't needed.)
export async function fetchProTeams() {
  return getJson(`${SEASON_URL}?view=proTeamSchedules_wl`);
}

// Matchup data: mMatchupScore + mScoreboard = this week's games and scores,
// mTeam = team names, records and playoff seeds (for standings),
// mSettings = league settings, including how many teams make the playoffs.
export async function fetchMatchup() {
  return fetchEspn("view=mMatchupScore&view=mScoreboard&view=mTeam&view=mSettings");
}

// Step 7: free agents and players on waivers in YOUR league (who you could
// pick up), with the same stats as rostered players.
// ESPN takes the search options as JSON in an "X-Fantasy-Filter" HEADER
// (not in the URL). Checked on real data. We ask for:
//   - only players nobody in your league has (FREEAGENT or WAIVERS)
//   - only positions you can start (QB 0, RB 2, WR 4, TE 6, D/ST 16, K 17, FLEX 23)
//   - the 250 most-owned across ESPN, so obscure players don't flood the list
export const FREE_AGENT_LIMIT = 250;
export async function fetchFreeAgents() {
  const filter = {
    players: {
      filterStatus: { value: ["FREEAGENT", "WAIVERS"] },
      filterSlotIds: { value: [0, 2, 4, 6, 16, 17, 23] },
      limit: FREE_AGENT_LIMIT,
      sortPercOwned: { sortPriority: 1, sortAsc: false }, // most owned first
    },
  };
  // JSON.stringify = Python's json.dumps
  return fetchEspn("view=kona_player_info", { "X-Fantasy-Filter": JSON.stringify(filter) });
}

// Step 9: recent news about ONE player (ESPN articles, videos, and RotoWire
// injury/status notes), newest first. Public, so NO cookies (like
// fetchProTeams). Checked on real data: the ids are the same player ids we
// store, and asking for several players in one request is rejected (400),
// so refreshData.ts calls this once per player on your roster.
export const NEWS_PER_PLAYER = 10;
export async function fetchPlayerNews(playerId: number) {
  return getJson(
    `https://site.api.espn.com/apis/fantasy/v2/games/ffl/news/players?playerId=${playerId}&limit=${NEWS_PER_PLAYER}`,
  );
}
