// index.ts — the Express server. It defines the routes the React app calls.
import express from "express";
import type { Response } from "express";
import cors from "cors";
import { fetchMatchup } from "./espn.js";
import { extractMatchup } from "./matchup.js";
import { openDb } from "./db.js";
import { getLastRefresh, getMyRoster } from "./store.js";
import { findByeConflicts } from "./conflicts.js";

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
  const roster = getMyRoster(db, Number(process.env.ESPN_TEAM_ID));

  // null = your team id isn't in the league. That's a setup mistake on our
  // side, so 500 ("server error") with a hint about where to look.
  if (roster === null) {
    res.status(500).json({ error: "Team not found in league. Check ESPN_TEAM_ID in server/.env" });
    return null;
  }
  return { roster, last };
}

// Route 2: your roster, one row per player:
//   { players: [{ name, position, nflTeam, byeWeek, slot }, ...], currentWeek, lastRefreshed }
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

// Route 4: bye-week problems for this week and later.
//   { currentWeek: 13, weeks: [{ week, onBye, startersOnBye, uncoveredPositions }] }
// weeks: [] is the normal "no problems" answer, not an error.
app.get("/api/byes", (_req, res) => {
  try {
    const loaded = loadMyRoster(res);
    if (!loaded) return;

    // "Current week" = the week of the last refresh. If ESPN didn't tell us,
    // we can't know which byes are still ahead, so say so instead of guessing.
    const currentWeek = loaded.last.scoringPeriod;
    if (currentWeek === null) {
      res.status(500).json({ error: "Current week unknown. Try `npm run refresh` again" });
      return;
    }

    res.json({ currentWeek, weeks: findByeConflicts(loaded.roster, currentWeek) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Couldn't read bye weeks from the database" });
  }
});

// Route 3: your matchup this week.
// Returns { matchup: {...} }, or { matchup: null } when you have no game
// (playoffs not scheduled yet, eliminated, season over). "No game" is a
// normal answer, so it's a 200 (success), not an error.
// Same structure as /api/roster: fetch, parse, reply, catch failures.
app.get("/api/matchup", async (_req, res) => {
  try {
    const data = await fetchMatchup();
    const myTeamId = Number(process.env.ESPN_TEAM_ID);
    const matchup = extractMatchup(data, myTeamId);

    // Wrapping it in { matchup } (not sending the object or null bare) means
    // the reply is always an object with the same key. The web app checks
    // body.matchup either way, and we can add fields later without breaking it.
    res.json({ matchup });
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
