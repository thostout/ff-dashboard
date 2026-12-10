// refreshData.ts — copy ESPN league data into the database, as ONE function.
// Used in two places:
//   - scripts/refresh.ts   (`npm run refresh` in a terminal)
//   - POST /api/refresh    (the REFRESH button on the page)
// Keeping the steps here means both always do exactly the same thing.
//
// The pipeline, reusing pieces we already built and tested:
//   fetchAllRosters() -> extractLeague()   \
//   fetchProTeams()   -> extractProTeams() -> saveLeague()
//                     \-> extractProGames()  /
//      (espn.ts)          (parsers)            (store.ts)
import type { DatabaseSync } from "node:sqlite";
import { fetchAllRosters, fetchProTeams } from "./espn.js";
import { extractLeague } from "./league.js";
import { extractProTeams, extractProGames } from "./proTeams.js";
import { saveLeague, recordRefreshFailure } from "./store.js";

// What a successful refresh saved, for the log line / the button's reply.
export type RefreshSummary = {
  teams: number;
  players: number;
  stats: number;
  proTeams: number;
  proGames: number;
  week: number | null;
  seconds: number;
};

// Fetch, parse, save. On failure the error is recorded in the `refreshes`
// table and THROWN again, so the caller decides how to report it (print it,
// or send it to the browser). The database keeps the last good data either
// way, because saveLeague is one all-or-nothing transaction.
export async function refreshFromEspn(db: DatabaseSync): Promise<RefreshSummary> {
  const startedAt = new Date();
  try {
    // Promise.all starts both downloads at once and waits for both.
    // Python analogy: await asyncio.gather(fetch_rosters(), fetch_pro_teams())
    const [rosterData, scheduleData] = await Promise.all([fetchAllRosters(), fetchProTeams()]);

    // The parsers throw on malformed data, BEFORE touching the database.
    const league = extractLeague(rosterData);
    const proTeams = extractProTeams(scheduleData);
    const proGames = extractProGames(scheduleData);
    saveLeague(db, { league, proTeams, proGames }, startedAt);

    return {
      teams: league.teams.length,
      players: league.players.length,
      stats: league.stats.length,
      proTeams: proTeams.length,
      proGames: proGames.length,
      week: league.scoringPeriod,
      seconds: (Date.now() - startedAt.getTime()) / 1000,
    };
  } catch (err) {
    // Only the message is kept, never the full error object. Our own error
    // messages are written to never include the URL or cookies.
    const message = err instanceof Error ? err.message : String(err);
    recordRefreshFailure(db, startedAt, message);
    throw new Error(message);
  }
}
