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
//   loadSleeper()     -> matchTrending()     (Step 7.5; optional too)
//      (espn.ts,          (parsers)            (store.ts)
//       sleeper.ts)
import type { DatabaseSync } from "node:sqlite";
import { fetchAllRosters, fetchFreeAgents, fetchProTeams } from "./espn.js";
import { extractFreeAgents, extractLeague, type FreeAgentList } from "./league.js";
import { extractProTeams, extractProGames } from "./proTeams.js";
import { saveLeague, recordRefreshFailure, getSleeperCache, saveSleeperCache } from "./store.js";
import { fetchSleeperPlayers, fetchTrending } from "./sleeper.js";
import {
  extractSleeperPlayers,
  extractTrending,
  matchTrending,
  type SleeperPlayer,
  type Trend,
  type TrendingRow,
} from "./sleeperMatch.js";
import { isStale } from "./freshness.js";

// Re-download Sleeper's 14 MB player list only when our copy is older than
// this. Sleeper asks apps to fetch it at most once a day.
export const SLEEPER_CACHE_HOURS = 24;

// What a successful refresh saved, for the log line / the button's reply.
export type RefreshSummary = {
  teams: number;
  players: number;
  stats: number;
  proTeams: number;
  proGames: number;
  freeAgents: number | null; // null = the free-agent request failed (rest still saved)
  trending: number | null; // players with trend data; null = Sleeper failed (rest still saved)
  sleeperListDownloaded: boolean; // true = fetched the 14 MB list this time, false = used the cache
  week: number | null;
  seconds: number;
};

// Fetch, parse, save. On failure the error is recorded in the `refreshes`
// table and THROWN again, so the caller decides how to report it (print it,
// or send it to the browser). The database keeps the last good data either
// way, because saveLeague is one all-or-nothing transaction.
// Everything from Sleeper that matching needs.
type SleeperInputs = { adds: Trend[]; drops: Trend[]; players: SleeperPlayer[]; downloaded: boolean };

// Get today's trending lists, plus Sleeper's player list: from our cache if
// it's fresh, otherwise downloaded (and the cache updated). If the download
// fails but we have an older copy, use the older copy: a player list that's
// a few days old still matches nearly everyone. Throws only when there's no
// usable data at all; refreshFromEspn turns that into "trending unavailable".
async function loadSleeper(db: DatabaseSync): Promise<SleeperInputs> {
  const cache = getSleeperCache(db);
  const needList =
    cache.fetchedAt === null || cache.players.length === 0 || isStale(cache.fetchedAt, new Date(), SLEEPER_CACHE_HOURS);

  const [addData, dropData, listData] = await Promise.all([
    fetchTrending("add"),
    fetchTrending("drop"),
    // `cond ? a : b` is Python's `a if cond else b`. No download needed ->
    // null right away. A failed download with a cache to fall back on -> null too.
    needList
      ? fetchSleeperPlayers().catch((err: unknown) => {
          if (cache.players.length === 0) throw err; // nothing to fall back on
          console.error("Sleeper player list unavailable, using the cached copy:", err instanceof Error ? err.message : err);
          return null;
        })
      : null,
  ]);

  let players = cache.players;
  if (listData !== null) {
    players = extractSleeperPlayers(listData);
    saveSleeperCache(db, players, new Date());
  }
  return {
    adds: extractTrending(addData),
    drops: extractTrending(dropData),
    players,
    downloaded: listData !== null,
  };
}

export async function refreshFromEspn(db: DatabaseSync): Promise<RefreshSummary> {
  const startedAt = new Date();
  try {
    // All four downloads start at once. The free-agent and Sleeper ones get
    // their own .catch() that turns a failure into `null` instead of an
    // error, so a broken extra can't block your roster and injury updates.
    // Python analogy: asyncio.gather(..., return_exceptions=True) for those.
    const [rosterData, scheduleData, faData, sleeper] = await Promise.all([
      fetchAllRosters(),
      fetchProTeams(),
      fetchFreeAgents().catch((err: unknown) => {
        console.error("Free agents unavailable:", err instanceof Error ? err.message : err);
        return null;
      }),
      loadSleeper(db).catch((err: unknown) => {
        console.error("Trending unavailable:", err instanceof Error ? err.message : err);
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
    // Step 7.5: match Sleeper's trends to every ESPN player we're about to
    // store (rostered + free agents). undefined = Sleeper failed, which
    // saveLeague records differently from "nobody trending" ([]).
    let trending: TrendingRow[] | undefined;
    if (sleeper !== null) {
      const espnPlayers = [...league.players, ...(freeAgents?.players ?? [])];
      trending = matchTrending(sleeper.adds, sleeper.drops, sleeper.players, espnPlayers, proTeams);
    }
    saveLeague(db, { league, proTeams, proGames, freeAgents, trending }, startedAt);

    return {
      teams: league.teams.length,
      players: league.players.length,
      stats: league.stats.length,
      proTeams: proTeams.length,
      proGames: proGames.length,
      freeAgents: freeAgents ? freeAgents.freeAgents.length : null,
      trending: trending ? trending.length : null,
      sleeperListDownloaded: sleeper?.downloaded ?? false,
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
