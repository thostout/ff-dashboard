// index.ts — the Express server. It defines the routes the React app calls.
import express from "express";
import cors from "cors";
import { fetchLeague, fetchMatchup } from "./espn.js";
import { extractRosterNames } from "./roster.js";
import { extractMatchup } from "./matchup.js";

const app = express();

// Lets the React dev server (a different port) call this server.
// Without it, the browser blocks the requests (CORS).
app.use(cors());

// Route 1: health check. Proves the server is up.
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", time: new Date().toISOString() });
});

// Route 2: returns { players: ["Puka Nacua", ...] } for your team.
// `async` because we await the network call to ESPN.
// This route only handles HTTP (status codes, JSON replies). Reading ESPN's
// data is done by extractRosterNames in roster.ts.
app.get("/api/roster", async (_req, res) => {
  try {
    const data = await fetchLeague();

    // .env values are always strings, but ESPN's team ids are numbers,
    // so convert. ("12" === 12 is false in JS.)
    const myTeamId = Number(process.env.ESPN_TEAM_ID);

    const players = extractRosterNames(data, myTeamId);

    // null = your team id isn't in the league. That's a setup mistake on our
    // side, so 500 ("server error") with a hint about where to look.
    if (players === null) {
      res.status(500).json({ error: "Team not found in league. Check ESPN_TEAM_ID in server/.env" });
      return;
    }

    res.json({ players });
  } catch (err) {
    // Anything that threw (ESPN down, timeout, bad cookies, broken data) lands
    // here. Full details go to the server log; the browser only gets a vague
    // message so internals (and secrets) never leak.
    // 502 "Bad Gateway" means "the service I depend on (ESPN) failed",
    // which tells you the problem is upstream, not in our code.
    console.error(err);
    res.status(502).json({ error: "Couldn't get roster from ESPN" });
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
