// index.ts — the Express server. It defines the routes the React app calls.
import express from "express";
import cors from "cors";
import { fetchMatchup } from "./espn.js";
import { extractMatchup } from "./matchup.js";
import { openDb } from "./db.js";
import { getLastRefresh, getRosterNames } from "./store.js";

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

// Route 2: returns { players: ["Puka Nacua", ...], lastRefreshed: "<time>" }.
// Reads from the DATABASE (filled by `npm run refresh`), not from ESPN.
// No `async` anymore: node:sqlite is synchronous (no waiting on a network),
// so there's nothing to await.
app.get("/api/roster", (_req, res) => {
  try {
    // Has `npm run refresh` ever succeeded? If not, the database is empty.
    // 503 "Service Unavailable" = "I'm running, but can't answer yet".
    // The message tells you exactly how to fix it.
    const last = getLastRefresh(db);
    if (last === null) {
      res.status(503).json({ error: "No data yet. Run `npm run refresh` in server/" });
      return;
    }

    // .env values are always strings, but ESPN's team ids are numbers,
    // so convert. ("12" === 12 is false in JS.)
    const myTeamId = Number(process.env.ESPN_TEAM_ID);
    const players = getRosterNames(db, myTeamId);

    // null = your team id isn't in the league. That's a setup mistake on our
    // side, so 500 ("server error") with a hint about where to look.
    if (players === null) {
      res.status(500).json({ error: "Team not found in league. Check ESPN_TEAM_ID in server/.env" });
      return;
    }

    // lastRefreshed lets the page show how old the data is.
    res.json({ players, lastRefreshed: last.finishedAt });
  } catch (err) {
    // A database error (e.g. the file is corrupted). Details to the server
    // log only, a generic message to the browser.
    console.error(err);
    res.status(500).json({ error: "Couldn't read roster from the database" });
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
