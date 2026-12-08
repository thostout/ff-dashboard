// index.ts — the Express server. It defines the routes the React app calls.
import express from "express";
import type { Response } from "express";
import cors from "cors";
import { fetchMatchup } from "./espn.js";
import { extractMatchup, extractLeagueScoreboard } from "./matchup.js";
import { extractStandings } from "./standings.js";
import { openDb } from "./db.js";
import { getLastRefresh, getMyRoster } from "./store.js";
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
//                 opponent, isHome, kickoff }, ...], currentWeek, lastRefreshed }
// No `async`: node:sqlite is synchronous (no waiting on a network).
app.get("/api/roster", (_req, res) => {
  try {
    const loaded = loadMyRoster(res);
    if (!loaded) return; // error reply already sent

    // currentWeek lets the page highlight players on bye this week.
    // lastRefreshed lets the page show how old the data is.
    res.json({
      players: loaded.roster,
      currentWeek: loaded.last.scoringPeriod,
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

// Start listening last, after all routes are registered.
const PORT = 3001;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
