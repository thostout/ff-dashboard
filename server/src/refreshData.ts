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
//   fetchFreeAgents() -> extractFreeAgents() (Step 7; optional, see below)
//      (espn.ts)          (parsers)            (store.ts)
import type { DatabaseSync } from "node:sqlite";
import { fetchAllRosters, fetchFreeAgents, fetchProTeams } from "./espn.js";
import { extractFreeAgents, extractLeague, type FreeAgentList } from "./league.js";
import { extractProTeams, extractProGames } from "./proTeams.js";
import { saveLeague, recordRefreshFailure } from "./store.js";

// What a successful refresh saved, for the log line / the button's reply.
export type RefreshSummary = {
  teams: number;
  players: number;
  stats: number;
  proTeams: number;
  proGames: number;
  freeAgents: number | null; // null = the free-agent request failed (rest still saved)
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
    // All three downloads start at once. The free-agent one gets its own
    // .catch() that turns a failure into `null` instead of an error, so a
    // broken free-agent list can't block your roster and injury updates.
    // Python analogy: asyncio.gather(..., return_exceptions=True) for that one.
    const [rosterData, scheduleData, faData] = await Promise.all([
      fetchAllRosters(),
      fetchProTeams(),
      fetchFreeAgents().catch((err: unknown) => {
        console.error("Free agents unavailable:", err instanceof Error ? err.message : err);
        return null;
      }),
    ]);

    // The parsers throw on malformed data, BEFORE touching the database.
    const league = extractLeague(rosterData);
    const proTeams = extractProTeams(scheduleData);
    const proGames = extractProGames(scheduleData);
    let freeAgents: FreeAgentList | undefined;
    if (faData !== null) {
      try {
        freeAgents = extractFreeAgents(faData, league.season, league.scoringPeriod);
      } catch (err) {
        console.error("Free agents unreadable:", err instanceof Error ? err.message : err);
      }
    }
    saveLeague(db, { league, proTeams, proGames, freeAgents }, startedAt);

    return {
      teams: league.teams.length,
      players: league.players.length,
      stats: league.stats.length,
      proTeams: proTeams.length,
      proGames: proGames.length,
      freeAgents: freeAgents ? freeAgents.freeAgents.length : null,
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
