// index.ts — the Express server. It defines the routes the React app calls.
import express from "express";
import type { Response } from "express";
import cors from "cors";
import { fetchMatchup } from "./espn.js";
import { extractMatchup, extractLeagueScoreboard } from "./matchup.js";
import { extractStandings } from "./standings.js";
import { openDb } from "./db.js";
import {
  getFreeAgents,
  getLastRefresh,
  getLeagueRosters,
  getMyRoster,
  getNewsUpdatedAt,
  getRosterNews,
  getTradeDeadline,
  getTrendingUpdatedAt,
  getValuationInputs,
} from "./store.js";
import { valuePlayers } from "./valuation.js";
import { refreshFromEspn } from "./refreshData.js";
import { suggestMoves } from "./waivers.js";
import { suggestSwaps } from "./lineupAdvice.js";
import { findTrades } from "./trades.js";
import { recentNews } from "./news.js";
import { findByeConflicts } from "./conflicts.js";
import { checkLineup } from "./lineupCheck.js";
import { isStale } from "./freshness.js";

const app = express();

// Open the database ONCE when the server starts, and reuse it for every
// request. Opening a file per request would be slow and wasteful.
// (If DB_PATH isn't set, openDb uses the default server/data/ff.sqlite.)
const db = openDb(process.env.DB_PATH);

// Lets the React dev server (a different port) call this server.
// Without it, the browser blocks the requests (CORS).
app.use(cors());

// Route 1: health check. Proves the server is up.
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", time: new Date().toISOString() });
});

// Shared first steps for routes that read your roster from the DATABASE
// (filled by `npm run refresh`). Returns the data, or sends an error reply
// and returns null, so a route can just do `if (!loaded) return;`.
function loadMyRoster(res: Response) {
  // Has `npm run refresh` ever succeeded? If not, the database is empty.
  // 503 "Service Unavailable" = "I'm running, but can't answer yet".
  // The message tells you exactly how to fix it.
  const last = getLastRefresh(db);
  if (last === null) {
    res.status(503).json({ error: "No data yet. Run `npm run refresh` in server/" });
    return null;
  }

  // .env values are always strings, but ESPN's team ids are numbers,
  // so convert. ("12" === 12 is false in JS.)
  // Passing the refresh's week adds each player's game that week.
  const roster = getMyRoster(db, Number(process.env.ESPN_TEAM_ID), last.scoringPeriod);

  // null = your team id isn't in the league. That's a setup mistake on our
  // side, so 500 ("server error") with a hint about where to look.
  if (roster === null) {
    res.status(500).json({ error: "Team not found in league. Check ESPN_TEAM_ID in server/.env" });
    return null;
  }
  return { roster, last };
}

// The current week (= the week of the last refresh), or null after sending an
// error. Without it we can't tell which games/byes are ahead, so we say so
// instead of guessing. Used by the routes that need "this week".
function requireWeek(last: { scoringPeriod: number | null }, res: Response): number | null {
  if (last.scoringPeriod === null) {
    res.status(500).json({ error: "Current week unknown. Try `npm run refresh` again" });
  }
  return last.scoringPeriod;
}

// Route 2: your roster, one row per player:
//   { players: [{ name, position, nflTeam, byeWeek, slot, injuryStatus,
//                 opponent, isHome, kickoff, value }, ...], currentWeek, lastRefreshed }
// `value` (Step 6) is { ppg, vor, posRank }, or null when we can't value
// the player (unknown week, no position, no league settings yet).
// No `async`: node:sqlite is synchronous (no waiting on a network).
app.get("/api/roster", (_req, res) => {
  try {
    const loaded = loadMyRoster(res);
    if (!loaded) return; // error reply already sent

    // currentWeek lets the page highlight players on bye this week.
    // lastRefreshed lets the page show how old the data is.
    // Value every rostered player in the league (pure math on the database,
    // no ESPN call), then attach each of OUR players' values to their row.
    // Without a current week we can't count games left, so no values.
    const week = loaded.last.scoringPeriod;
    const values = week === null ? new Map() : valuePlayers(getValuationInputs(db), week).values;
    const players = loaded.roster.map((p) => {
      const v = values.get(p.playerId);
      // `...p` copies every field of the row (like Python's {**p, "value": ...}).
      // We send only what the page shows, not overallRank.
      return { ...p, value: v ? { ppg: v.ppg, vor: v.vor, posRank: v.posRank } : null };
    });

    res.json({
      players,
      currentWeek: week,
      lastRefreshed: loaded.last.finishedAt,
    });
  } catch (err) {
    // A database error (e.g. the file is corrupted). Details to the server
    // log only, a generic message to the browser.
    console.error(err);
    res.status(500).json({ error: "Couldn't read roster from the database" });
  }
});

// Route 4: bye-week problems for UPCOMING weeks (next week and later).
// This week's byes are covered by /api/lineup-check, so they aren't repeated here.
//   { currentWeek: 13, weeks: [{ week, onBye, startersOnBye, uncoveredPositions }] }
// weeks: [] is the normal "no problems" answer, not an error.
app.get("/api/byes", (_req, res) => {
  try {
    const loaded = loadMyRoster(res);
    if (!loaded) return;
    const currentWeek = requireWeek(loaded.last, res);
    if (currentWeek === null) return;

    res.json({ currentWeek, weeks: findByeConflicts(loaded.roster, currentWeek + 1) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Couldn't read bye weeks from the database" });
  }
});

// Route 5: the "Saturday check" for THIS week (Step 5.5).
//   { week, flags: [{ player, reason, label }], uncoveredPositions, lastRefreshed, stale }
// flags: [] = every starter is set to play. `stale: true` = the data is over
// 12 hours old, so injury news may have changed since.
app.get("/api/lineup-check", (_req, res) => {
  try {
    const loaded = loadMyRoster(res);
    if (!loaded) return;
    const week = requireWeek(loaded.last, res);
    if (week === null) return;

    // The ROUTE reads the real clock and hands it to the pure functions.
    // Keeping `new Date()` out here at the edge is what lets checkLineup and
    // isStale be tested with any pretend time.
    const now = new Date();
    res.json({
      ...checkLineup(loaded.roster, week, now), // week, flags, uncoveredPositions
      lastRefreshed: loaded.last.finishedAt,
      stale: isStale(loaded.last.finishedAt, now),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Couldn't run the lineup check" });
  }
});

// Route 7 (Step 7): the waiver wire.
//   { freeAgents: [{ playerId, name, position, nflTeam, byeWeek, injuryStatus,
//                    status, waiverDate, percentOwned, value }],   <- all, best value first
//     suggestions: [{ add, drop, gain }], lastRefreshed }
// freeAgents: [] = none stored (or the free-agent request failed at refresh).
// suggestions: [] = nothing beats your roster by 1+ ppg. Both are normal answers.
// The page decides whether to SHOW suggestions (the ADVICE switch); the
// server always works them out, since it's cheap (~15 ms).
// ALL free agents are sent (~250, ~50 KB): the page filters by position.
// (Top 25 overall would be almost all kickers and defenses, hiding the best
// available RBs and WRs.)
app.get("/api/waivers", (_req, res) => {
  try {
    const loaded = loadMyRoster(res);
    if (!loaded) return;
    const week = requireWeek(loaded.last, res);
    if (week === null) return;

    // One valuation of everyone (rostered + free agents), used for both
    // the list and the suggestions, so they always agree.
    const inputs = getValuationInputs(db);
    const { values } = valuePlayers(inputs, week);
    const freeAgents = getFreeAgents(db);

    // Best value first. Players we couldn't value sink to the bottom.
    // `-Infinity` = "smaller than any number" (Python: float("-inf")).
    const vorOf = (id: number) => values.get(id)?.vor ?? -Infinity;
    const ranked = [...freeAgents].sort((a, b) => vorOf(b.playerId) - vorOf(a.playerId));

    res.json({
      freeAgents: ranked.map((f) => {
        const v = values.get(f.playerId);
        return { ...f, value: v ? { ppg: v.ppg, vor: v.vor, posRank: v.posRank } : null };
      }),
      suggestions: suggestMoves(loaded.roster, freeAgents, values, inputs.lineupSlots),
      // Step 7.5: false = the last refresh couldn't reach Sleeper, so the
      // page says "trend data unavailable" instead of showing no trends.
      trendingAvailable: getTrendingUpdatedAt(db) !== null,
      lastRefreshed: loaded.last.finishedAt,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Couldn't build the waiver wire" });
  }
});

// Route 8 (Step 7): start/sit swaps for THIS week, from ESPN's weekly
// projections. { week, swaps: [{ start, sit, slotId, gain }] }
// swaps: [] = your lineup is already the best one (normal answer).
app.get("/api/lineup-advice", (_req, res) => {
  try {
    const loaded = loadMyRoster(res);
    if (!loaded) return;
    const week = requireWeek(loaded.last, res);
    if (week === null) return;
    // Real clock at the edge, pure function inside (same as lineup-check).
    res.json({ week, swaps: suggestSwaps(loaded.roster, new Date()) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Couldn't work out lineup advice" });
  }
});

// Route 10 (Step 9): recent news about YOUR players (free ESPN feed).
//   { available, updatedAt, players: [{ playerId, name, position, injuryStatus, items: [{ id, kind, headline, published, url }] }] }
// Last 7 days, at most 3 items per player; players with the newest news first.
// players: [] = nothing new (normal). available: false = the last refresh
// couldn't reach the news feed.
app.get("/api/news", (_req, res) => {
  try {
    const last = getLastRefresh(db);
    if (last === null) {
      res.status(503).json({ error: "No data yet. Run `npm run refresh` in server/" });
      return;
    }
    const rows = getRosterNews(db, Number(process.env.ESPN_TEAM_ID));
    const recent = recentNews(rows, new Date()) as typeof rows; // same rows, filtered

    // Group by player, keeping the newest-first order. A Map remembers
    // insertion order (like a Python 3.7+ dict), so the player whose news is
    // newest comes first.
    type NewsPlayer = { playerId: number; name: string; position: string | null; injuryStatus: string | null; items: object[] };
    const players = new Map<number, NewsPlayer>();
    for (const r of recent) {
      const p = players.get(r.playerId) ?? {
        playerId: r.playerId,
        name: r.name,
        position: r.position,
        injuryStatus: r.injuryStatus,
        items: [],
      };
      p.items.push({ id: r.id, kind: r.kind, headline: r.headline, published: r.published, url: r.url });
      players.set(r.playerId, p);
    }
    const updatedAt = getNewsUpdatedAt(db);
    res.json({ available: updatedAt !== null, updatedAt, players: [...players.values()] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Couldn't read news from the database" });
  }
});

// Route 9 (Step 8): win-win trade ideas with other teams in your league.
//   { deadline, deadlinePassed, ideas: [{ partnerName, give, get, myDrop, theirDrop, myGain, theirGain }] }
// ideas: [] = no trade helps both sides (normal answer). Ideas are still
// worked out after the deadline (deadlinePassed: true), so the page can say
// "for reference only" instead of hiding them. Reads only the database.
app.get("/api/trades", (_req, res) => {
  try {
    const loaded = loadMyRoster(res);
    if (!loaded) return;
    const week = requireWeek(loaded.last, res);
    if (week === null) return;

    const inputs = getValuationInputs(db);
    const { values } = valuePlayers(inputs, week);
    const ideas = findTrades(Number(process.env.ESPN_TEAM_ID), getLeagueRosters(db), values, inputs.lineupSlots);
    const deadline = getTradeDeadline(db);
    res.json({
      deadline,
      deadlinePassed: deadline !== null && new Date(deadline).getTime() < Date.now(),
      ideas,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Couldn't work out trade ideas" });
  }
});

// Route 3: your matchup this week, plus everyone else's games and the
// league standings (Step 5.75). Returns { matchup: {...}, league: [...], standings: {...} }, or { matchup: null, ... } when you have no game
// (playoffs not scheduled yet, eliminated, season over). "No game" is a
// normal answer, so it's a 200 (success), not an error.
// Same structure as /api/roster: fetch, parse, reply, catch failures.
app.get("/api/matchup", async (_req, res) => {
  try {
    const data = await fetchMatchup();
    const myTeamId = Number(process.env.ESPN_TEAM_ID);
    const matchup = extractMatchup(data, myTeamId);
    // Same ESPN response, so the other games cost no extra request.
    const league = extractLeagueScoreboard(data, myTeamId);
    const standings = extractStandings(data, myTeamId);

    // Wrapping it in { matchup } (not sending the object or null bare) means
    // the reply is always an object with the same key. The web app checks
    // body.matchup either way, and we can add fields later without breaking it
    // (which is exactly what `league` and `standings` are: fields added in Step 5.75).
    res.json({ matchup, league, standings });
  } catch (err) {
    // ESPN down, timeout, bad cookies, or malformed data. Details go to the
    // server log only; the browser gets a generic message.
    console.error(err);
    res.status(502).json({ error: "Couldn't get matchup from ESPN" });
  }
});

// Route 6: the page's REFRESH button. Runs the same code as `npm run refresh`
// (so you don't need a terminal, or to be in the right folder).
// POST, not GET: it CHANGES data. GET is for reading only; browsers and tools
// may re-send or prefetch a GET, which must never trigger a write.
//   200 { ok: true, week, players, finishedAt }  |  409 already running  |  502 ESPN failed
let refreshing = false; // a simple lock: one refresh at a time
app.post("/api/refresh", async (_req, res) => {
  // A double-click would otherwise start two ESPN downloads that race to
  // write the database. 409 "Conflict" = "busy, try again in a moment".
  if (refreshing) {
    res.status(409).json({ error: "A refresh is already running" });
    return;
  }
  refreshing = true;
  try {
    const s = await refreshFromEspn(db);
    res.json({ ok: true, week: s.week, players: s.players, finishedAt: new Date().toISOString() });
  } catch (err) {
    // Already recorded in the refreshes table. The message is our own
    // wording (no URL, no cookies), so it's safe to show on the page;
    // usually "ESPN rejected the cookies" or a timeout.
    console.error(err);
    const message = err instanceof Error ? err.message : String(err);
    res.status(502).json({ error: `Refresh failed: ${message}` });
  } finally {
    refreshing = false; // always unlock, even after a failure
  }
});

// Start listening last, after all routes are registered.
const PORT = 3001;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
